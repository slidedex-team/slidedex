import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { randomBytes } from "node:crypto";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { customId } from "../../core/interactions/types.js";
import type { MinigameKind, MinigameRecords } from "../campaign/state.js";
import { withCampaignLocks } from "../campaign/lock.js";
import { incrementGameStat, lockedCampaign } from "../campaign/gameStats.js";
import { giveBerryPowder, berryPowderOf } from "../campaign/script.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { renderPokemonJump, VINE_HIGHEST, VINE_LOWEST, type JumpScreen } from "../minigame-render/pokemonJump.js";
import { renderBerryCrush, type CrushScreen } from "../minigame-render/berryCrush.js";
import { renderBerryBlender, type BlenderScreen } from "../minigame-render/berryBlender.js";
import { dodrioX, EAT_FALL_DIST, renderDodrio, type DodrioScreen } from "../minigame-render/dodrio.js";
import * as crush from "./berryCrush.js";
import * as jump from "./pokemonJump.js";
import * as dodrio from "./dodrio.js";
import * as blender from "./berryBlender.js";
import { LIMITS, TITLES } from "./info.js";
import { addBagItem, canAddBagItem } from "../items/bagSpace.js";
import { clip } from "../../shared/text.js";
import { regionOf } from "../../db/saves.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { addPokeblock, FLAVOR_NAMES, freePokeblockSlot, madePokeblock } from "../campaign/emerald/pokeblockData.js";
import { berries } from "../campaign/emerald/berryData.js";
import { CONTEST_NAMES, contestMon, contestRibbons, saveLinkContest } from "../campaign/emerald/contest.js";
import { moveChoice } from "../campaign/emerald/contestScreens.js";
import { canAppeal } from "../campaign/emerald/contestRules.js";
import { loadWorld } from "../campaign/world.js";
import { playerGraphics } from "../campaign/render.js";
import { lookSuffix } from "../look/catalog.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import * as link from "./linkContest.js";
import { televiseBlend } from "../campaign/emerald/tvEvents.js";
import type { Pokeblock } from "../../domain/battle/types.js";
import { pauseBlock } from "../ops/pause.js";

export { LIMITS, TITLES };

export const PREFIX = "mg";
/** A sala some se ninguém começar em 10 minutos (como a do Colosseum). */
export const LOBBY_IDLE_MS = 10 * 60_000;
/** A contagem 3, 2, 1 do minigame_countdown.c. */
export const COUNTDOWN_MS = 3000;
/** Intervalo mínimo entre edições da mensagem do jogo (o Discord limita as edições). */
export const EDIT_MS = 1200;

/** A cabeça pronta de cada Dodrio. */
const HEADS = ["◀️ esquerda", "⏺️ meio", "▶️ direita"];
const ICONS: Record<MinigameKind, string> = { "berry-crush": "🫐", "pokemon-jump": "🌿", dodrio: "🐦", "berry-blender": "🌀", contest: "🎀" };
/** Os que gastam uma Berry de cada um quando a partida começa. */
const USES_BERRY: ReadonlySet<MinigameKind> = new Set(["berry-crush", "berry-blender"]);
/** No Berry Blender só entre pessoas, a barra não anda sem ninguém apertar: a sala fecha depois destas voltas. */
const BLENDER_IDLE_TURNS = 20;

export interface RoomPlayer {
  userId: string;
  name: string;
  ready: boolean;
  /** Berry Crush e Berry Blender: a Berry escolhida. */
  berry?: string;
  /** Pokémon Jump, Dodrio e Concurso: o Pokémon que entra. */
  pokemonId?: number;
  species?: number;
  jumpType?: jump.JumpType;
  /** Dodrio: o escolhido é shiny (a paleta shiny.pal na tela). */
  shiny?: boolean;
}

export interface MinigameRoom {
  id: string;
  kind: MinigameKind;
  guildId: string;
  channelId: string;
  messageId?: string;
  players: RoomPlayer[];
  status: "lobby" | "countdown" | "playing" | "over" | "closed";
  createdAt: number;
  startsAt?: number;
  crush?: crush.CrushGame;
  jump?: jump.JumpGame;
  dodrio?: dodrio.DodrioGame;
  /** Berry Blender: a partida; depois do resultado ela fica até a próxima mistura. */
  blender?: blender.BlenderGame;
  /** Berry Blender do saguão do Contest Hall: os NPCs da mesa. */
  npcs?: blender.BlenderNpc[];
  /** Concurso em grupo: CONTEST_CATEGORY_* e, no Modo G, só com os quatro. */
  category?: number;
  full?: true;
  contest?: link.LinkContestGame;
  /** A tela mudou desde a última edição. */
  dirty: boolean;
  /** Mudou de fase (a janela do pulo abriu, por exemplo): edita na hora. */
  urgent: boolean;
  lastEdit: number;
  results?: string[];
  notice?: string;
  /** Dodrio: quando a árvore deu o último passo. */
  lastTick?: number;
}

const rooms = new Map<string, MinigameRoom>();

export function getRoom(id: string): MinigameRoom | undefined {
  return rooms.get(id);
}

// ---------------------------------------------------------------------------
// A sala no banco (container.rooms): a espera, quem entrou e o que escolheu. O jogo em si (a cada 100 ms) não é
// guardado: se o bot reiniciar no meio, a sala volta para a espera e as Berries do Berry Crush voltam para a mochila.

/** Quanto tempo uma sala guardada vale no banco (a espera fecha em 10 minutos e uma partida dura poucos minutos). */
const STORED_ROOM_MS = 30 * 60_000;

type StoredRoom = Pick<MinigameRoom, "id" | "kind" | "guildId" | "channelId" | "messageId" | "players" | "status" | "createdAt" | "npcs" | "category" | "full">;

export function persistRoom(container: Container, room: MinigameRoom, now = Date.now()): void {
  void storeRoom(container, room, now).catch((error: unknown) => container.logger?.warn("Não consegui guardar a sala do minijogo", error));
}

async function storeRoom(container: Container, room: MinigameRoom, now: number): Promise<void> {
  const store = container.rooms;
  if (!store) return;
  // o Concurso já decidido não volta para a espera: as colocações de todos já estão gravadas
  if (room.status === "over" || room.status === "closed" || contestDecided(room)) return store.delete("minigame", room.id);
  const { id, kind, guildId, channelId, messageId, players, status, createdAt, npcs, category, full } = room;
  const data: StoredRoom = { id, kind, guildId, channelId, ...(messageId ? { messageId } : {}), players, status, createdAt, ...(npcs ? { npcs } : {}), ...(category === undefined ? {} : { category }), ...(full ? { full } : {}) };
  await store.save("minigame", room.id, data, now + STORED_ROOM_MS);
}

/**
 * Depois de um reinício: as salas do banco voltam para a memória. Quem estava jogando volta para a espera (todos
 * escolhem de novo) e, no Berry Crush, recebe de volta a Berry que tinha sido usada.
 */
export async function restoreRooms(container: Container, now = Date.now()): Promise<MinigameRoom[]> {
  const stored = (await container.rooms?.list<StoredRoom>("minigame", now).catch(() => [])) ?? [];
  const restored: MinigameRoom[] = [];
  for (const data of stored) {
    if (rooms.has(data.id) || data.players.some((player) => activeRoomOf(player.userId))) continue;
    const room: MinigameRoom = { ...data, players: data.players.map((player) => ({ ...player })), dirty: true, urgent: true, lastEdit: 0 };
    if (room.status === "countdown" || room.status === "playing") {
      const berries = USES_BERRY.has(room.kind) ? room.players.flatMap((player) => (player.berry ? [{ userId: player.userId, berry: player.berry }] : [])) : [];
      for (const player of room.players) {
        player.ready = false;
        delete player.berry;
      }
      room.status = "lobby";
      room.createdAt = now;
      // a sala de volta na espera e as Berries devolvidas valem juntas: outro reinício aqui não devolve de novo
      await atomic(container, async () => {
        await storeRoom(container, room, now);
        for (const { userId, berry } of berries) await container.bag.add(userId, berry, 1);
      });
      room.notice = "⚠️ O bot reiniciou no meio da partida" + (USES_BERRY.has(room.kind) ? " e as Berries voltaram para a mochila" : "") + ". Entrem de novo para recomeçar.";
    }
    rooms.set(room.id, room);
    persistRoom(container, room, now);
    restored.push(room);
  }
  return restored;
}

const contestDecided = (room: MinigameRoom): boolean => Boolean(room.contest && link.contestOf(room.contest).standings);

const mention = (userId: string) => "<@" + userId + ">";

function button(id: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string, disabled = false): ButtonBuilder {
  const builder = new ButtonBuilder().setCustomId(customId(PREFIX, id, ...args)).setLabel(label.slice(0, 80)).setStyle(style).setDisabled(disabled);
  const parsed = componentEmoji(emoji);
  return parsed ? builder.setEmoji(parsed) : builder;
}

function row(...components: MessageActionRowComponentBuilder[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

export interface RoomInput {
  kind: MinigameKind;
  guildId: string;
  channelId: string;
  /** Quem já escolheu antes da sala abrir: a Berry (o Berry Blender com os NPCs) ou o Pokémon inscrito no balcão do Concurso. */
  players: { userId: string; name: string; berry?: string; pokemonId?: number }[];
  npcs?: blender.BlenderNpc[];
  category?: number;
  full?: true;
}

/** O líder chamou os outros treinadores: a sala abre no canal e cada um entra escolhendo a Berry ou o Pokémon. */
export async function createRoom(
  container: Container,
  input: RoomInput,
  now = Date.now(),
): Promise<{ error: string } | { room: MinigameRoom }> {
  const prefix = container.config.discord.prefix;
  const { min, max } = LIMITS[input.kind];
  if (new Set(input.players.map((player) => player.userId)).size !== input.players.length) return { error: "Escolha treinadores diferentes." };
  const seats = input.players.length + (input.npcs?.length ?? 0);
  if (input.full && seats !== max) return { error: "O Modo G é só para " + max + " treinadores, contando com você." };
  if (seats < min || seats > max) return { error: TITLES[input.kind] + " é de " + min + " a " + max + " treinadores, contando com você." };
  const paused = await pauseBlock(container, "minijogos", input.players[0]?.userId);
  if (paused) return { error: paused };
  for (const player of input.players) {
    if (!(await container.trainers.find(player.userId))) return { error: mention(player.userId) + " ainda não tem cadastro (`" + prefix + "cadastro`)." };
    if (activeRoomOf(player.userId)) return { error: mention(player.userId) + " já está em outra sala de minijogo." };
    if (input.kind === "berry-blender" && regionOf(player.userId) !== "hoenn") return { error: mention(player.userId) + " não está em Hoenn: o Berry Blender fica em Lilycove." };
    if (input.kind === "contest" && regionOf(player.userId) !== "hoenn") return { error: mention(player.userId) + " não está em Hoenn: os Concursos são em Lilycove." };
  }
  const room: MinigameRoom = {
    id: randomBytes(5).toString("hex"),
    kind: input.kind,
    guildId: input.guildId,
    channelId: input.channelId,
    players: input.players.map((player) => ({ ...player, ready: player.berry !== undefined })),
    ...(input.npcs ? { npcs: input.npcs } : {}),
    ...(input.category === undefined ? {} : { category: input.category }),
    ...(input.full ? { full: input.full } : {}),
    status: "lobby",
    createdAt: now,
    dirty: false,
    urgent: false,
    lastEdit: 0,
  };
  rooms.set(room.id, room);
  persistRoom(container, room, now);
  for (const { userId, pokemonId } of input.players) if (pokemonId !== undefined) await choose(container, room, userId, String(pokemonId));
  return { room };
}

export function activeRoomOf(userId: string): MinigameRoom | undefined {
  for (const room of rooms.values()) if (room.status !== "over" && room.status !== "closed" && room.players.some((player) => player.userId === userId)) return room;
  return undefined;
}

export function closeRoom(room: MinigameRoom, notice: string): void {
  room.status = "closed";
  room.notice = notice;
  room.dirty = true;
  room.urgent = true;
}

export function forgetRoom(room: MinigameRoom, container?: Container): void {
  rooms.delete(room.id);
  void container?.rooms?.delete("minigame", room.id).catch(() => undefined);
}

export function playerIndex(room: MinigameRoom, userId: string): number {
  return room.players.findIndex((player) => player.userId === userId);
}

// ---------------------------------------------------------------------------
// Entrar: a Berry do Berry Crush, o Pokémon do Pokémon Jump, o Dodrio

const flavorLine = (flavors: readonly number[]): string => FLAVOR_NAMES.flatMap((name, flavor) => (flavors[flavor] ? [name + " " + flavors[flavor]] : [])).join(" · ") || "Sem sabor";

/** Por que o jogador não pode usar o Berry Blender (berry_blender.inc e CB2_CheckPlayAgainLocal). */
async function blenderBlocker(container: Container, userId: string): Promise<string | undefined> {
  const bag = await container.bag.get(userId);
  if (!bag["pokeblock-case"]) return "Você não tem um Pokéblock Case. Não dá para usar o Berry Blender.";
  const state = (await container.campaigns.get(userId))?.state;
  if (!state || freePokeblockSlot(state) < 0) return "O seu Pokéblock Case está cheio. Não dá para usar o Berry Blender.";
  if (!berries().some(({ item }) => bag[item])) return "Você não tem Berries. Não dá para usar o Berry Blender.";
  return undefined;
}

/** Por que o jogador não pode entrar no Concurso agora. */
async function contestBlocker(container: Container, userId: string): Promise<string | undefined> {
  const state = (await container.campaigns.get(userId))?.state;
  if (!state) return "Você ainda não começou a sua jornada em Hoenn.";
  // o Concurso contra os NPCs guarda o dele no mesmo lugar do save
  return state.map.startsWith("MAP_CONTEST_HALL") ? "Termine primeiro o Concurso em que você está." : undefined;
}

const blockerOf = async (container: Container, room: MinigameRoom, userId: string): Promise<string | undefined> => (room.kind === "berry-blender" ? blenderBlocker(container, userId) : room.kind === "contest" ? contestBlocker(container, userId) : undefined);

/** GetContestEntryEligibility no rank mais baixo: só o Ovo e o desmaiado ficam de fora. */
const entersContest = ({ data }: OwnedPokemon): boolean => !data.isEgg && data.hp !== 0;

/** O que cada um pode levar: as Berries da mochila, os Pokémon pequenos da equipe, o Dodrio ou quem pode ir ao palco. */
export async function joinOptions(container: Container, room: MinigameRoom, userId: string): Promise<{ label: string; value: string; emoji?: string; description?: string }[]> {
  if (room.kind === "berry-crush") {
    const bag = await container.bag.get(userId);
    return Object.entries(bag)
      .filter(([item, quantity]) => quantity > 0 && crush.BERRY_CRUSH_DATA[item])
      .map(([item, quantity]) => ({ label: ((container.gameData.item(item)?.displayName ?? item) + " ×" + quantity).slice(0, 100), value: item, emoji: container.emojis.item(item), description: "Dificuldade " + crush.BERRY_CRUSH_DATA[item]!.difficulty + " · rende " + crush.BERRY_CRUSH_DATA[item]!.powder + " de pó" }));
  }
  if (room.kind === "berry-blender") {
    const bag = await container.bag.get(userId);
    return berries().flatMap(({ item, flavors }) => (bag[item] ? [{ label: ((container.gameData.item(item)?.displayName ?? item) + " ×" + bag[item]).slice(0, 100), value: item, emoji: container.emojis.item(item), description: flavorLine(flavors) }] : []));
  }
  const party = await container.game.party(userId);
  return party
    .filter((owned) => (room.kind === "contest" ? entersContest(owned) : !owned.data.isEgg && (room.kind === "dodrio" ? container.gameData.species(owned.data.species)?.name === "dodrio" : jumpTypeOf(container, owned.data.species) !== undefined)))
    .map((owned) => ({ label: (pokemonName(container, owned.data) + " Nv. " + owned.data.level).slice(0, 100), value: String(owned.id), emoji: container.emojis.pokemon(owned.data.species) }));
}

export function jumpTypeOf(container: Container, species: number): jump.JumpType | undefined {
  const name = container.gameData.species(species)?.name;
  return name ? jump.POKEMON_JUMP_SPECIES[name] : undefined;
}

/** Escolheu: a Berry ou o Pokémon ficam marcados e o jogador está pronto. */
export async function choose(container: Container, room: MinigameRoom, userId: string, value: string): Promise<string | undefined> {
  const player = room.players[playerIndex(room, userId)];
  if (!player || room.status !== "lobby") return "A sala já começou.";
  const options = await joinOptions(container, room, userId);
  if (!options.some((option) => option.value === value)) return USES_BERRY.has(room.kind) ? "Você não tem essa Berry." : "Esse Pokémon não pode entrar.";
  const blocked = await blockerOf(container, room, userId);
  if (blocked) return blocked;
  if (USES_BERRY.has(room.kind)) player.berry = value;
  else {
    const owned = (await container.game.party(userId)).find((mon) => String(mon.id) === value);
    if (!owned) return "Esse Pokémon não está na equipe.";
    player.pokemonId = owned.id;
    player.species = owned.data.species;
    if (owned.data.shiny) player.shiny = true;
    else delete player.shiny;
    const type = jumpTypeOf(container, owned.data.species);
    if (type) player.jumpType = type;
  }
  player.ready = true;
  room.dirty = true;
  room.urgent = true;
  persistRoom(container, room);
  return undefined;
}

export function leave(room: MinigameRoom, userId: string): void {
  const player = room.players[playerIndex(room, userId)];
  if (!player || contestDecided(room)) return;
  if (room.results) return closeRoom(room, "O Berry Blender parou.");
  // "A member dropped out. The game will be canceled."
  closeRoom(room, (room.status === "lobby" ? "**" + player.name + "** saiu da sala." : "**" + player.name + "** saiu do jogo.") + " O jogo foi cancelado.");
}

/** A sala do Berry Blender fechou no meio da mistura: as Berries voltam (no jogo elas só saem depois do resultado). */
export async function refundBerries(container: Container, room: MinigameRoom): Promise<void> {
  if (!room.blender || room.results) return;
  for (const { userId, berry } of room.players) if (berry) await container.bag.add(userId, berry, 1);
}

/** Todos prontos: o Berry Crush tira a Berry de cada um da mochila e começa a contagem. */
export async function startIfReady(container: Container, room: MinigameRoom, now = Date.now()): Promise<void> {
  if (room.status !== "lobby" || room.players.some((player) => !player.ready)) return;
  if (room.kind === "contest") return startLinkContest(container, room, now);
  // a sala sai da espera antes de qualquer gravação: outro clique no mesmo instante não tira as Berries de novo
  room.status = "countdown";
  room.startsAt = now + COUNTDOWN_MS;
  delete room.results;
  delete room.blender;
  if (USES_BERRY.has(room.kind)) {
    const berries = room.players.map((player) => ({ player, berry: player.berry! }));
    const giveBack = async (taken: typeof berries) => {
      for (const { player, berry } of taken) await container.bag.add(player.userId, berry, 1);
    };
    // as Berries saem junto com a sala guardada como começada: se o bot cai depois disso, restoreRooms devolve
    const missing = await atomic(container, async () => {
      for (const [index, { player, berry }] of berries.entries()) {
        if (await container.bag.take(player.userId, berry, 1)) continue;
        await giveBack(berries.slice(0, index));
        return player;
      }
      await storeRoom(container, room, now);
      return undefined;
    }).catch((error: unknown) => {
      if (room.status === "countdown") room.status = "lobby";
      throw error;
    });
    if (room.status !== "countdown") {
      // alguém saiu enquanto as Berries eram tiradas: o jogo nem começou
      await atomic(container, async () => {
        await storeRoom(container, room, now);
        if (!missing) await giveBack(berries);
      });
      return;
    }
    if (missing) {
      room.status = "lobby";
      delete room.startsAt;
      missing.ready = false;
      delete missing.berry;
      room.notice = "**" + missing.name + "** não tem mais essa Berry. Escolha outra.";
      room.dirty = true;
      persistRoom(container, room, now);
      return;
    }
    // ResetGame (berry_crush.c:2428): cada partida soma 1 em GAME_STAT_BERRY_CRUSH_POINTS (o BERRY CRUSH do cartão)
    if (room.kind === "berry-crush") await incrementGameStat(container, room.players.map((player) => player.userId), "SLIDEDEX_STAT_BERRY_CRUSH");
  }
  room.notice = undefined;
  room.dirty = true;
  room.urgent = true;
  persistRoom(container, room, now);
}

/** ContestLinkTransfer: os Pokémon de todos vão para o palco, e os NPCs completam os quatro. */
async function startLinkContest(container: Container, room: MinigameRoom, now: number): Promise<void> {
  // outro clique no mesmo instante não começa de novo
  room.status = "countdown";
  const back = (notice?: string) => {
    if (room.status !== "countdown") return;
    room.status = "lobby";
    if (notice) room.notice = notice;
    room.dirty = true;
  };
  const category = room.category!;
  try {
    const players: link.LinkContestPlayer[] = [];
    for (const player of room.players) {
      const owned = (await container.game.party(player.userId)).find((mon) => mon.id === player.pokemonId);
      if (!owned || !entersContest(owned)) {
        player.ready = false;
        delete player.pokemonId;
        return back("O Pokémon de **" + player.name + "** não pode mais participar. Escolha outro.");
      }
      const { data } = owned;
      const female = (await container.trainers.find(player.userId))?.gender === "female";
      const state = (await container.campaigns.get(player.userId))?.state;
      const flags = state?.flags ?? [];
      const member = { id: owned.id, dex: data.species, name: pokemonName(container, data), moves: data.moves.map((slot) => slot.move), heldItem: data.heldItem ?? null, personality: data.personality, shiny: data.shiny, ...(data.form ? { form: data.form } : {}), ...(data.condition ? { condition: data.condition } : {}) };
      players.push({ mon: contestMon(member, player.name, playerGraphics(female) + lookSuffix(female, state?.look)), ribbons: contestRibbons(data, category), champion: flags.includes("FLAG_SYS_GAME_CLEAR") });
    }
    const game = await link.newLinkContest(category, players, cryptoRng);
    // alguém saiu enquanto o palco era montado
    if (room.status !== "countdown") return;
    room.contest = game;
  } catch (error) {
    back();
    throw error;
  }
  room.status = "playing";
  room.notice = undefined;
  room.dirty = true;
  room.urgent = true;
  persistRoom(container, room, now);
}

// ---------------------------------------------------------------------------
// O relógio de cada sala

/** O relógio do Concurso em grupo; true na hora de gravar as colocações, quando o resultado vai aparecer. */
export async function tickContest(room: MinigameRoom, now: number, rng: Rng = cryptoRng): Promise<boolean> {
  const game = room.contest;
  if (!game || room.status !== "playing") return false;
  const { changed, late } = await link.tickLinkContest(game, now, rng);
  if (room.status !== "playing") return false;
  if (late) {
    closeRoom(room, late.map((who) => "**" + room.players[who]!.name + "**").join(", ") + (late.length > 1 ? " não escolheram o golpe" : " não escolheu o golpe") + " a tempo. O Concurso foi cancelado.");
    return false;
  }
  if (!changed) return false;
  if (game.phase === "over") room.status = "over";
  room.dirty = true;
  room.urgent = true;
  return game.phase === "results" || (game.phase === "over" && !room.results);
}

/** A mensagem com a tela de agora chegou ao canal. */
export function roomShown(room: MinigameRoom, now = Date.now()): void {
  if (room.contest) link.linkContestShown(room.contest, now);
}

/** Anda o jogo; quando acaba devolve true para aplicar os resultados (uma vez). */
export function tickRoom(room: MinigameRoom, now: number, random: () => number = Math.random): boolean {
  if (room.status === "lobby" && now - room.createdAt > LOBBY_IDLE_MS) {
    closeRoom(room, "Ninguém começou em 10 minutos e a sala fechou.");
    return false;
  }
  if (room.kind === "contest") return false;
  if (room.status === "countdown" && now >= (room.startsAt ?? now)) {
    room.status = "playing";
    if (room.kind === "berry-crush") room.crush = crush.newCrushGame(room.players.map((player) => ({ userId: player.userId, name: player.name, berry: player.berry! })), now);
    else if (room.kind === "pokemon-jump") room.jump = jump.newJumpGame(room.players.map((player) => ({ userId: player.userId, name: player.name, species: player.species ?? 0, jumpType: player.jumpType ?? "normal" })), now, random);
    else if (room.kind === "berry-blender") room.blender = newBlend(room, now);
    else room.dodrio = dodrio.newDodrioGame(room.players.map((player) => ({ userId: player.userId, name: player.name })), random);
    room.lastTick = now;
    room.dirty = true;
    room.urgent = true;
    return false;
  }
  if (room.status !== "playing") return false;
  if (room.crush) {
    const before = room.crush.total;
    crush.tickCrush(room.crush, now);
    if (room.crush.total !== before) room.dirty = true;
    if (room.crush.endedAt !== undefined) return finishPlaying(room);
  } else if (room.jump) {
    const phase = room.jump.phase;
    const score = room.jump.score;
    jump.tickJump(room.jump, now, random);
    if (room.jump.phase !== phase || room.jump.score !== score) {
      room.dirty = true;
      room.urgent = true;
    }
    if (room.jump.phase === "over") return finishPlaying(room);
  } else if (room.dodrio) {
    while (now - (room.lastTick ?? now) >= dodrio.TICK_MS && !room.dodrio.over) {
      room.lastTick = (room.lastTick ?? now) + dodrio.TICK_MS;
      dodrio.tickDodrio(room.dodrio, random);
      room.dirty = true;
      room.urgent = true;
    }
    if (room.dodrio.over) return finishPlaying(room);
  } else if (room.blender) {
    const { phase } = room.blender;
    blender.tickBlender(room.blender, now, rngOf(random));
    if (blenderOver(room.blender)) return finishPlaying(room);
    if (room.blender.phase !== phase) {
      room.dirty = true;
      room.urgent = true;
    }
    if (!room.npcs && room.blender.idle >= BLENDER_IDLE_TURNS) closeRoom(room, "Ninguém apertou mais o botão e o Berry Blender parou. As Berries voltaram para a mochila.");
  }
  return false;
}

const blenderOver = (game: blender.BlenderGame): boolean => game.phase === "over";
const rngOf = (random: () => number): Rng => ({ next32: () => Math.floor(random() * 0x1_0000_0000) });

/** SetPlayerBerryData e SetOpponentsBerryData. */
function newBlend(room: MinigameRoom, now: number): blender.BlenderGame {
  const npcs = room.npcs ?? [];
  const theirs = blender.opponentBerries(room.players[0]!.berry!, npcs);
  return blender.newBlenderGame([...room.players.map(({ userId, name, berry }) => ({ userId, name, berry: berry! })), ...npcs.map((npc, index) => ({ npc, name: blender.BLENDER_NPC_NAMES[npc], berry: theirs[index]! }))], now);
}

function finishPlaying(room: MinigameRoom): boolean {
  room.status = "over";
  room.dirty = true;
  room.urgent = true;
  return true;
}

/** Um aperto: Esmagar, Pular ou virar a cabeça do Dodrio. */
export function press(room: MinigameRoom, userId: string, verb: string, args: string[], now = Date.now()): void {
  const index = playerIndex(room, userId);
  if (index < 0 || room.status !== "playing") return;
  if (verb === "crush" && room.crush) {
    crush.pressCrush(room.crush, index, now);
    room.dirty = true;
  } else if (verb === "jump" && room.jump) {
    jump.pressJump(room.jump, index, now);
    room.dirty = true;
    if (room.jump.phase === "over") room.urgent = true;
  } else if (verb === "head" && room.dodrio) {
    const head = Number(args[0]);
    if (head === 0 || head === 1 || head === 2) dodrio.setHead(room.dodrio, index, head);
    room.dirty = true;
  } else if (verb === "blend" && room.blender) {
    blender.pressBlender(room.blender, index, now);
    room.dirty = true;
  }
}

// ---------------------------------------------------------------------------
// Resultados: pó, recordes e prêmios na campanha de cada um

/** Quem chama já está na vez de todos os jogadores e dentro de atomic. */
async function updateCampaign(container: Container, userId: string, change: (records: MinigameRecords, state: Parameters<typeof giveBerryPowder>[0]) => void): Promise<void> {
  const row = await lockedCampaign(container, userId);
  if (!row) return;
  const state = row.state;
  state.minigames ??= {};
  change(state.minigames, state);
  await container.campaigns.save(userId, state);
}

function seconds(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  const rest = ((ms % 60000) / 1000).toFixed(2);
  return (minutes ? minutes + " min " : "") + rest + " s";
}

/**
 * Fim do jogo: grava o que cada um ganhou e monta as linhas da tela de resultados. O prêmio de todos e o fim da sala
 * valem juntos: se o bot cai no meio, ninguém fica com o pó e a Berry de volta.
 */
export async function applyResults(container: Container, room: MinigameRoom, random: () => number = Math.random): Promise<void> {
  const userIds = room.players.map((player) => player.userId);
  const lines = await withCampaignLocks(userIds, () =>
    atomic(container, async () => {
      await storeRoom(container, room, Date.now());
      return grantResults(container, room, random);
    }),
  );
  container.activity?.({ kind: "minigame", game: TITLES[room.kind], userIds, summary: lines });
  room.results = lines;
  if (room.blender) {
    // sText_WouldLikeToBlendAnotherBerry: a mesma sala espera a próxima Berry de cada um
    room.status = "lobby";
    room.createdAt = Date.now();
    for (const player of room.players) {
      player.ready = false;
      delete player.berry;
    }
    persistRoom(container, room);
  }
  room.dirty = true;
  room.urgent = true;
}

const FLAVORS = ["spicy", "dry", "sweet", "bitter", "sour"] as const;
/** GetPokeblocksFlavor: o sabor mais forte. */
const blockFlavor = (block: Pokeblock): number => FLAVORS.reduce((best, flavor, index) => (block[flavor] > block[FLAVORS[best]!] ? index : best), 0);
/** O brilho que a TV comenta: dez vezes o sabor mais forte dividido pela textura. */
const blockSheen = (block: Pokeblock): number => Math.floor((Math.max(...FLAVORS.map((flavor) => block[flavor])) * 10) / Math.max(1, Math.min(99, block.feel)));

/** De quem o programa fala: o último, quando o jogador ficou em primeiro com um Pokéblock bom; o primeiro, quando ele ficou em último com um ruim. */
function blenderRival(places: readonly number[], seat: number, block: Pokeblock): number | undefined {
  if (places[0] === seat && blockSheen(block) > 20) return places.at(-1);
  return places.at(-1) === seat && blockSheen(block) <= 20 ? places[0] : undefined;
}

async function grantResults(container: Container, room: MinigameRoom, random: () => number): Promise<string[]> {
  const lines: string[] = [];
  if (room.crush) {
    const results = crush.crushResults(room.crush);
    const count = room.players.length;
    if (room.crush.timeUp) lines.push("⏱️ O tempo acabou. Não deu para fazer um bom Berry Powder…");
    lines.push("**Tempo:** " + seconds(results.timeMs) + " · **Velocidade:** " + crush.pressingSpeedText(results.pressingSpeed) + " vezes/s · **Maciez:** " + results.silkiness + "%");
    lines.push("**Apertos:** " + results.ranking.map((entry, place) => place + 1 + ". " + entry.name + " " + entry.presses).join(" · "));
    for (const player of room.players) {
      let total = 0;
      await updateCampaign(container, player.userId, (records, state) => {
        if (results.powder) giveBerryPowder(state, results.powder);
        total = berryPowderOf(state);
        const speeds = records.berryCrush ?? [0, 0, 0, 0];
        speeds[count - 2] = Math.max(speeds[count - 2] ?? 0, results.pressingSpeed);
        records.berryCrush = speeds;
      });
      if (results.powder) lines.push("🫙 " + player.name + " ganhou **" + results.powder + "** de Berry Powder bem macio (total: " + total + ").");
    }
  } else if (room.jump) {
    const game = room.jump;
    const tripped = game.players.filter((player) => player.hit).map((player) => player.name);
    if (tripped.length) lines.push("💥 " + tripped.join(", ") + (tripped.length > 1 ? " tropeçaram" : " tropeçou") + " no cipó.");
    lines.push("**Pontos:** " + game.score + " · **Pulos seguidos:** " + game.jumpsInRow + " · **Excelentes seguidos:** " + game.excellentsRecord);
    const prize = jump.jumpPrize(game.score, random);
    const full: string[] = [];
    for (const player of room.players) {
      await updateCampaign(container, player.userId, (records) => {
        const best = records.pokemonJump ?? { jumpsInRow: 0, bestScore: 0, excellentsInRow: 0 };
        records.pokemonJump = { jumpsInRow: Math.max(best.jumpsInRow, game.jumpsInRow), bestScore: Math.max(best.bestScore, game.score), excellentsInRow: Math.max(best.excellentsInRow, game.excellentsRecord) };
      });
      if (!prize) continue;
      // GetQuantityLimitedByBag (pokemon_jump.c:2654): só entra o que cabe; sem espaço nenhum, "You can't hold any more!"
      const bag = await container.bag.get(player.userId);
      let quantity = prize.quantity;
      while (quantity && !canAddBagItem(container.gameData, bag, prize.item, quantity)) quantity--;
      if (quantity) await addBagItem(container, player.userId, prize.item, quantity);
      if (quantity < prize.quantity) full.push(player.name);
    }
    if (prize) lines.push("🎁 Todos ganharam " + prize.quantity + " " + container.emojis.item(prize.item) + " **" + (container.gameData.item(prize.item)?.displayName ?? prize.item) + "**.");
    if (full.length) lines.push("🎒 " + full.join(", ") + ": não dá para carregar mais!");
    else lines.push("-# Com 5000 pontos ou mais cada um ganha Berries.");
  } else if (room.dodrio) {
    const game = room.dodrio;
    const ranked = game.players.map((player, index) => ({ player, index, score: dodrio.dodrioScore(player) })).sort((a, b) => b.score - a.score);
    for (const [place, entry] of ranked.entries()) lines.push(place + 1 + ". **" + entry.player.name + "** " + entry.score + " pts · 🔵" + entry.player.picked[0] + " 🟢" + entry.player.picked[1] + " 🟡" + entry.player.picked[2] + " · perdidas " + entry.player.missed);
    const prize = dodrio.dodrioPrize(game, random);
    const full: string[] = [];
    for (const [index, player] of game.players.entries()) {
      await updateCampaign(container, player.userId, (records) => {
        const best = records.dodrio ?? { berriesPicked: 0, bestScore: 0, berriesPickedInRow: 0 };
        records.dodrio = { berriesPicked: Math.max(best.berriesPicked, dodrio.berriesPicked(player)), bestScore: Math.max(best.bestScore, dodrio.dodrioScore(player)), berriesPickedInRow: Math.max(best.berriesPickedInRow, dodrio.berriesPickedInRow(game)) };
      });
      // TryGivePrize (dodrio_berry_picking.c:2881): sem espaço, PRIZE_NO_ROOM e nada entra
      if (prize?.winners.includes(index) && !(await addBagItem(container, player.userId, prize.item, 1))) full.push(player.name);
    }
    if (prize) lines.push("🎁 " + prize.winners.map((index) => game.players[index]!.name).join(", ") + " ganhou 1 " + container.emojis.item(prize.item) + " **" + (container.gameData.item(prize.item)?.displayName ?? prize.item) + "**.");
    if (full.length) lines.push("🎒 " + full.join(", ") + ": não dá para carregar mais!");
    else lines.push("-# Quem fizer mais pontos, com 3000 ou mais, ganha uma Berry.");
  } else if (room.blender) {
    const game = room.blender;
    const items = game.players.map((player) => player.berry);
    const stat = "SLIDEDEX_STAT_POKEBLOCKS" + (room.npcs ? "" : "_WITH_FRIENDS");
    const places = blender.blenderPlaces(game);
    for (const [seat, player] of room.players.entries()) {
      const pokeblock = blender.makePokeblock(items, game.maxRpm, rngOf(random));
      const trainerId = room.npcs ? undefined : (await container.trainers.find(player.userId))?.trainerId;
      await updateCampaign(container, player.userId, (records, state) => {
        addPokeblock(state, pokeblock);
        // TryAddContestLinkTvShow
        const worst = blenderRival(places, seat, pokeblock);
        if (trainerId !== undefined && worst !== undefined) televiseBlend({ state, playerName: player.name, trainerId }, game.players[worst]!.name, blockFlavor(pokeblock), blockSheen(pokeblock));
        // IncrementDailyBerryBlender, TryUpdateBerryBlenderRecord e IncrementGameStat
        state.vars.VAR_DAILY_BLENDER = (Number(state.vars.VAR_DAILY_BLENDER ?? 0) || 0) + 1;
        state.vars[stat] = Math.min(0xffffff, (Number(state.vars[stat] ?? 0) || 0) + 1);
        const best = (records.berryBlender ??= [0, 0, 0]);
        best[game.players.length - 2] = Math.max(best[game.players.length - 2]!, game.maxRpm);
      });
      lines.push("🍬 " + (room.players.length > 1 ? "**" + player.name + "**: " : "") + madePokeblock(pokeblock));
    }
  } else if (room.contest) {
    const contest = link.contestOf(room.contest);
    for (const [me, player] of room.players.entries()) {
      const trainerId = (await container.trainers.find(player.userId))?.trainerId ?? 0;
      await updateCampaign(container, player.userId, (_records, state) => saveLinkContest({ state, playerName: player.name, trainerId, rng: rngOf(random) }, { ...structuredClone(contest), me }));
    }
    for (const [place, who] of [0, 1, 2, 3].sort((a, b) => contest.standings![a]! - contest.standings![b]!).entries()) lines.push(place + 1 + "º **" + contest.mons[who]!.name + "** (" + contest.mons[who]!.trainer + ")");
  }
  return lines;
}

// ---------------------------------------------------------------------------
// A mensagem da sala

const BERRY_ICONS = ["🔵", "🟢", "🟡"];
const NUMBERS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

/** Quanto tempo os impactos e o pó do último aperto ficam na tela do Berry Crush. */
const CRUSH_EFFECT_MS = 1500;

/** A tela do GBA do Berry Crush em andamento: o esmagador descendo, quem apertou, o pó e o cronômetro. */
export function crushSceneOf(room: MinigameRoom, now = Date.now()): CrushScreen | undefined {
  const game = room.crush;
  if (!game || (room.status !== "playing" && room.status !== "over")) return undefined;
  const last = room.status === "playing" && game.last && now - game.last.at < CRUSH_EFFECT_MS ? game.last : undefined;
  return {
    players: game.players.map((player) => ({ name: player.name })),
    depth: crush.crushDepth(game),
    pressed: last?.pressers ?? [],
    synced: (last?.pressers.length ?? 0) > 1,
    ...(last ? { sparkle: game.sparkle.amount ?? 0, bigSparkle: Boolean(game.sparkle.bigNow) } : {}),
    elapsedMs: Math.max(0, (game.endedAt ?? now) - game.startedAt),
  };
}

/** A tela do GBA do Dodrio Berry Picking: as Berries caindo, as comidas e amassadas do último passo, os Dodrios e a barra. */
export function dodrioSceneOf(room: MinigameRoom): DodrioScreen | undefined {
  const game = room.dodrio;
  if (!game || (room.status !== "playing" && room.status !== "over")) return undefined;
  const berries: DodrioScreen["berries"] = [];
  for (const [key, column] of Object.entries(game.columns)) {
    // fileira 0 no alto, LEVELS - 1 na altura das cabeças (EAT_FALL_DIST)
    if (column.berry !== undefined) berries.push({ column: Number(key), kind: column.berry, fall: 1 + Math.round((column.level * (EAT_FALL_DIST - 1)) / Math.max(1, dodrio.LEVELS - 1)) });
  }
  for (const event of game.events) berries.push({ column: event.column, kind: event.berry, fall: EAT_FALL_DIST, result: event.player === undefined ? "missed" : "eaten" });
  return {
    players: game.players.map((player, index) => ({ name: player.name, head: player.head, ...(room.players[index]?.shiny ? { shiny: true } : {}), ...(game.over ? { down: true } : {}) })),
    berries,
    gray: game.gray,
    names: true,
  };
}

/** A tela do GBA do Pokémon Jump em andamento. */
export function sceneOf(room: MinigameRoom, now = Date.now()): JumpScreen | undefined {
  const game = room.jump;
  if (!game || (room.status !== "playing" && room.status !== "over")) return undefined;
  const bonus = game.phase === "swing" ? game.lastBonus : undefined;
  return {
    // o cipó no alto enquanto sobe e passa por cima; embaixo (na frente dos Pokémon) quando é hora de pular
    vine: game.phase === "swing" ? (game.opensAt - now > 900 ? VINE_HIGHEST : 2) : VINE_LOWEST,
    players: game.players.map((player) => ({
      name: player.name,
      species: player.species,
      jumping: game.phase === "window" && player.pressedAt !== undefined,
      hit: Boolean(player.hit),
      star: bonus !== undefined && bonus === game.players.length,
    })),
    score: game.score,
    jumpsInRow: game.jumpsInRow,
    ...(bonus ? { bonus } : {}),
    names: room.status === "over",
  };
}

const berryLabel = (item: string): string => item.split("-").map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");

/** As telas do GBA do Berry Blender: a contagem, a mesa girando e, no fim, as janelas RANKING e RESULTADO DA MISTURA. */
export function blenderScenesOf(room: MinigameRoom, now = Date.now()): BlenderScreen[] {
  if (room.kind !== "berry-blender") return [];
  if (room.status === "countdown") {
    const names = [...room.players.map((player) => player.name), ...(room.npcs ?? []).map((npc) => blender.BLENDER_NPC_NAMES[npc])];
    const left = Math.ceil(((room.startsAt ?? now) - now) / 1000);
    return [{ seats: names.map((name, index) => ({ name, own: Boolean(room.npcs) && !index })), arrow: blender.startPos(names.length), rpm: 0, progress: 0, countdown: Math.max(0, Math.min(3, left)) }];
  }
  const game = room.blender;
  if (!game) return [];
  const over = game.phase === "over";
  const base: BlenderScreen = {
    seats: game.players.map((player, index) => {
      const score = game.phase === "spin" ? game.shown[index] : undefined;
      return { name: player.name, own: Boolean(room.npcs) && !index, pressed: Boolean(game.pressed[index]), ...(score ? { score } : {}) };
    }),
    arrow: over ? game.arrow : blender.shownArrow(game),
    rpm: over ? 0 : blender.rpmOf(game.speed),
    progress: game.bar,
  };
  if (!over) return [base];
  const ranked = blender.blenderPlaces(game).map((index) => game.players[index]!);
  return [
    { ...base, ranking: ranked.map(({ name, best, good, miss }) => ({ name, best, good, miss })) },
    { ...base, results: { rows: ranked.map(({ name, berry }) => ({ name, berry: berryLabel(berry) })), maxRpm: game.maxRpm, frames: game.frames } },
  ];
}

/** A mensagem da sala com a imagem do jogo (Pokémon Jump, Berry Crush, Dodrio Berry Picking e Berry Blender). */
export async function roomMessage(container: Container, room: MinigameRoom, now = Date.now()): Promise<V2Payload> {
  if (room.contest && (room.status === "playing" || room.status === "over")) return contestCard(container, room, room.contest, now);
  const jumpScene = sceneOf(room, now);
  if (jumpScene) return roomCard(container, room, now, attachment(await renderPokemonJump(jumpScene), "pokemon-jump.png"));
  const crushScene = crushSceneOf(room, now);
  if (crushScene) return roomCard(container, room, now, attachment(await renderBerryCrush(crushScene), "berry-crush.png"));
  const dodrioScene = dodrioSceneOf(room);
  if (dodrioScene) return roomCard(container, room, now, attachment(await renderDodrio(dodrioScene), "dodrio.png"));
  const [blend, ...more] = await Promise.all(blenderScenesOf(room, now).map(async (screen, index) => attachment(await renderBerryBlender(screen), "berry-blender-" + index + ".png")));
  return roomCard(container, room, now, blend, more);
}

/** A tela do Concurso em grupo, a mesma para todos; o golpe cada um escolhe numa mensagem só sua. */
async function contestCard(container: Container, room: MinigameRoom, game: link.LinkContestGame, now: number): Promise<V2Payload> {
  const { text: body, image } = await link.linkContestView(container, game);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### " + ICONS.contest + " " + TITLES.contest, body));
  const shot = image && attachment(image.png, image.name);
  if (shot) card.addMediaGalleryComponents(gallery({ url: shot.url, description: image.description }));
  if (game.phase === "choose") {
    const contest = link.contestOf(game);
    const waiting = link.choosing(game);
    const until = Math.round((game.until ?? now + link.CHOICE_MS) / 1000);
    const line = (player: RoomPlayer, who: number) => (!canAppeal(contest, who) ? "✖️ " + mention(player.userId) + " · não se apresenta desta vez" : waiting.includes(who) ? "⏳ " + mention(player.userId) + " · escolhendo o golpe..." : "✅ " + mention(player.userId) + " · pronto");
    card.addTextDisplayComponents(text(...room.players.map(line), "-# Quem não escolher até <t:" + until + ":R> derruba a conexão e o Concurso é cancelado."));
    card.addActionRowComponents(row(button(room.id, "Escolher o golpe", ["appeal"], ButtonStyle.Success, "🎀"), button(room.id, "Sair", ["leave"], ButtonStyle.Danger, "✖️")));
  }
  return v2(card, shot ? [shot.file] : []);
}

/** Task_ShowMoveSelectScreen: o menu (efêmero) dos golpes de quem clicou, com o que está marcado. */
export async function moveMenu(container: Container, room: MinigameRoom, userId: string, picked = 0): Promise<V2Payload | string> {
  const game = room.contest;
  const me = playerIndex(room, userId);
  if (!game || game.phase !== "choose") return "Espere a hora de escolher o golpe.";
  const contest = { ...link.contestOf(game), me };
  if (!canAppeal(contest, me)) return "O seu Pokémon não pode se apresentar desta vez.";
  if (!link.choosing(game).includes(me)) return "Você já escolheu o golpe desta apresentação.";
  const view = await moveChoice({ container, host: { world: loadWorld("hoenn") } }, contest, picked, { select: customId(PREFIX, room.id, "move"), use: (cursor) => customId(PREFIX, room.id, "use", contest.appeal, cursor) });
  const shot = view.image && attachment(view.image.png, view.image.name);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(view.text));
  if (shot) card.addMediaGalleryComponents(gallery({ url: shot.url, description: view.image!.description }));
  return v2(card.addActionRowComponents(...view.rows), shot ? [shot.file] : []);
}

/** O golpe escolhido; devolve o nome dele, ou nada se o botão é de uma apresentação que já passou. */
export function useMove(container: Container, room: MinigameRoom, userId: string, appeal: number, move: number): string | undefined {
  const me = playerIndex(room, userId);
  if (!room.contest || room.status !== "playing" || !link.chooseMove(room.contest, me, appeal, move)) return undefined;
  room.dirty = true;
  return link.chosenMove(container, room.contest, me, move);
}

export function roomCard(container: Container, room: MinigameRoom, now = Date.now(), scene?: ReturnType<typeof attachment>, more: ReturnType<typeof attachment>[] = []): V2Payload {
  const card = new ContainerBuilder().setAccentColor(room.status === "closed" ? COLORS.neutral : COLORS.brand).addTextDisplayComponents(text("### " + ICONS[room.kind] + " " + TITLES[room.kind]));
  const shots = scene ? [scene, ...more] : [];
  const files = shots.map((shot) => shot.file);
  if (room.kind === "berry-blender" && shots.length && room.status !== "playing") card.addMediaGalleryComponents(gallery(...shots.map((shot) => ({ url: shot.url, description: "Berry Blender" }))));
  if (room.status === "closed") {
    card.addTextDisplayComponents(text(...(room.results ?? []), room.notice ?? "A sala fechou."));
    return v2(card, files);
  }
  if (room.status === "lobby") return lobbyCard(container, room, card, files);
  if (room.status === "countdown" && (shots.length || room.kind === "contest")) {
    card.addTextDisplayComponents(text(playerLine(container, room)));
    return v2(card, files);
  }
  if (room.status === "countdown") {
    const left = Math.max(1, Math.ceil(((room.startsAt ?? now) - now) / 1000));
    card.addTextDisplayComponents(text(playerLine(container, room), "", "## " + ["", "1…", "2…", "3…"][Math.min(3, left)]));
    return v2(card);
  }
  if (room.crush) crushCard(container, room, room.crush, card, now, scene);
  else if (room.jump) jumpCard(container, room, room.jump, card, scene);
  else if (room.dodrio) dodrioCard(room, room.dodrio, card, scene);
  else if (room.blender) blenderCard(container, room, room.blender, card, scene);
  if (room.status === "over") {
    card.addSeparatorComponents(separator()).addTextDisplayComponents(text("**Resultado**", ...(room.results ?? ["Gravando os resultados…"])));
  }
  return v2(card, scene ? [scene.file] : []);
}

function playerLine(container: Container, room: MinigameRoom): string {
  return room.players.map((player) => (USES_BERRY.has(room.kind) ? container.emojis.item(player.berry ?? "") : container.emojis.pokemon(player.species ?? 0)) + " " + player.name).join(" · ");
}

const RULES: Record<MinigameKind, string> = {
  "berry-crush": "Cada um escolhe uma Berry da mochila para esmagar (ela é gasta). Quando começar, todos apertam **Esmagar!** o mais rápido que der: apertar junto com os outros dá bônus e deixa o pó mais macio. Todos ganham Berry Powder para trocar com o homem de Cerulean.",
  "pokemon-jump": "Cada um leva um Pokémon pequeno que sabe pular. Quando a mensagem disser **PULE AGORA!**, aperte **Pular!**: cedo demais ou tarde demais, o Pokémon tropeça e o jogo acaba. Pular junto dá bônus. Com 5000 pontos todos ganham Berries.",
  dodrio: "Cada um leva um Dodrio, que alcança 3 colunas com as 3 cabeças. Escolha a cabeça que fica pronta (**Esquerda**, **Meio** ou **Direita**) e pegue as Berries que chegam embaixo: 🔵 10, 🟢 30 e 🟡 50 pontos. Cada Berry que cai no chão pinta um quadrado e tira 50 pontos; com 10 quadrados o jogo acaba.",
  "berry-blender": "Cada um põe uma Berry no Berry Blender (ela é gasta). Quando a seta chegar à sua marca, a mensagem avisa: aperte **Apertar!** o mais rápido que der. Quanto mais gente acerta, mais rápido ele gira e melhor fica o Pokéblock de todos.",
  contest: "Cada um leva um Pokémon da equipe, e Treinadores do salão completam os quatro participantes. A plateia avalia a condição de cada um; depois são cinco apresentações, e em cada uma todos escolhem um golpe em segredo. Vence quem somar mais pontos.",
};

function lobbyCard(container: Container, room: MinigameRoom, card: ContainerBuilder, files: ReturnType<typeof attachment>["file"][]): V2Payload {
  const what = (player: RoomPlayer) =>
    USES_BERRY.has(room.kind)
      ? container.emojis.item(player.berry ?? "") + " " + (container.gameData.item(player.berry ?? "")?.displayName ?? "")
      : container.emojis.pokemon(player.species ?? 0);
  card.addTextDisplayComponents(
    text(
      ...(room.results ? [...room.results, "", "**Quer misturar outra Berry?**"] : [mention(room.players[0]!.userId) + " chamou " + room.players.slice(1).map((player) => mention(player.userId)).join(", ") + (room.kind === "contest" ? " para o **" + CONTEST_NAMES[room.category!] + "**!" : " para jogar!"), ""]),
      ...room.players.map((player) => (player.ready ? "✅ " + mention(player.userId) + " " + what(player) : "⏳ " + mention(player.userId) + " · escolhendo...")),
    ),
  );
  if (room.notice) card.addTextDisplayComponents(text("⚠️ " + room.notice));
  if (room.results) {
    card.addActionRowComponents(row(button(room.id, "Misturar outra", ["join"], ButtonStyle.Success, "🌀"), button(room.id, "Parar", ["leave"])));
    return v2(card, files);
  }
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text("-# " + RULES[room.kind], "-# Todos clicam em **Entrar**; quando todos estiverem prontos o jogo começa. A sala some em 10 min."));
  card.addActionRowComponents(row(button(room.id, "Entrar", ["join"], ButtonStyle.Success, "✅"), button(room.id, "Sair", ["leave"], ButtonStyle.Danger, "✖️")));
  return v2(card, files);
}

function bar(value: number, max: number, size = 16): string {
  const filled = Math.round((Math.min(value, max) / Math.max(1, max)) * size);
  return "▰".repeat(filled) + "▱".repeat(size - filled);
}

function crushCard(container: Container, room: MinigameRoom, game: crush.CrushGame, card: ContainerBuilder, now: number, scene?: ReturnType<typeof attachment>): void {
  const elapsed = (game.endedAt ?? now) - game.startedAt;
  if (scene) {
    // a tela do GBA mostra o esmagador, o pó e o cronômetro; embaixo, a Berry e os apertos de cada um
    const players = game.players.map((player) => container.emojis.item(player.berry) + " " + player.name + " **" + player.presses + "**").join(" · ");
    card.addMediaGalleryComponents(gallery({ url: scene.url, description: "Berry Crush" })).addTextDisplayComponents(text("-# " + players));
    if (room.status === "playing") card.addActionRowComponents(row(button(room.id, "Esmagar!", ["crush"], ButtonStyle.Primary, "💥")));
    return;
  }
  card.addTextDisplayComponents(
    text(
      game.players.map((player) => container.emojis.item(player.berry) + " " + player.name + " **" + player.presses + "**").join(" · "),
      "",
      "Esmagador " + bar(crush.crushDepth(game), crush.MAX_DEPTH) + " " + Math.floor((crush.crushDepth(game) * 100) / crush.MAX_DEPTH) + "%",
      "⏱️ " + seconds(elapsed),
    ),
  );
  if (room.status === "playing") card.addActionRowComponents(row(button(room.id, "Esmagar!", ["crush"], ButtonStyle.Primary, "💥")));
}

function jumpCard(container: Container, room: MinigameRoom, game: jump.JumpGame, card: ContainerBuilder, scene?: ReturnType<typeof attachment>): void {
  const status = game.phase === "window" ? "## ⬇️ PULE AGORA!" : game.phase === "swing" ? "### 🌿 O cipó está subindo… espere" : "### 💥 Tropeçou!";
  const players = game.players.map((player) => container.emojis.pokemon(player.species) + " " + player.name + (player.hit ? " 💥" : game.phase === "window" && player.pressedAt !== undefined ? " ⤴️" : "")).join(" · ");
  if (scene) {
    // a tela do GBA já mostra os pontos e os pulos; embaixo, quem é quem (da esquerda para a direita)
    card.addTextDisplayComponents(text(status)).addMediaGalleryComponents(gallery({ url: scene.url, description: "Pokémon Jump" })).addTextDisplayComponents(text("-# " + players));
  } else {
    card.addTextDisplayComponents(
      text("**Pontos:** " + game.score + " · **Pulos seguidos:** " + game.jumpsInRow + (game.lastBonus ? " · ✨ " + game.lastBonus + " juntos!" : ""), "", status, "", players),
    );
  }
  if (room.status === "playing") card.addActionRowComponents(row(button(room.id, "Pular!", ["jump"], ButtonStyle.Primary, "⤴️")));
}

function blenderCard(container: Container, room: MinigameRoom, game: blender.BlenderGame, card: ContainerBuilder, scene?: ReturnType<typeof attachment>): void {
  const now = game.phase === "now";
  if (room.status === "playing") card.addTextDisplayComponents(text(now ? "## 🔴 APERTE AGORA!" : "### 🌀 A seta está girando… espere"));
  if (room.status === "playing" && scene) card.addMediaGalleryComponents(gallery({ url: scene.url, description: "Berry Blender" }));
  card.addTextDisplayComponents(text("-# " + game.players.map((player, index) => (container.emojis.item(player.berry) + " " + player.name + (game.pressed[index] ? " ✅" : "")).trim()).join(" · ")));
  if (room.status === "playing") card.addActionRowComponents(row(button(room.id, "Apertar!", ["blend"], now ? ButtonStyle.Success : ButtonStyle.Primary, "🔴")));
}

function dodrioCard(room: MinigameRoom, game: dodrio.DodrioGame, card: ContainerBuilder, scene?: ReturnType<typeof attachment>): void {
  const columns = dodrio.ACTIVE_COLUMNS[game.players.length] ?? [];
  if (scene) {
    // a tela do GBA mostra a árvore, os Dodrios e a barra; embaixo, os pontos (da esquerda para a direita na tela)
    const order = game.players.map((player, index) => ({ player, index })).sort((a, b) => dodrioX(a.index, game.players.length) - dodrioX(b.index, game.players.length));
    card
      .addMediaGalleryComponents(gallery({ url: scene.url, description: "Dodrio Berry Picking" }))
      .addTextDisplayComponents(text(...order.map(({ player }) => "**" + player.name + "** · " + HEADS[player.head] + " · **" + dodrio.dodrioScore(player) + "** pts (🔵" + player.picked[0] + " 🟢" + player.picked[1] + " 🟡" + player.picked[2] + ")")));
    if (room.status === "playing") {
      card.addActionRowComponents(row(button(room.id, "Esquerda", ["head", 0], ButtonStyle.Secondary, "◀️"), button(room.id, "Meio", ["head", 1], ButtonStyle.Primary, "⏺️"), button(room.id, "Direita", ["head", 2], ButtonStyle.Secondary, "▶️")));
    }
    return;
  }
  const lines: string[] = [];
  for (let level = 0; level < dodrio.LEVELS; level++) {
    lines.push(columns.map((column) => { const cell = game.columns[column]; return cell?.berry !== undefined && cell.level === level ? BERRY_ICONS[cell.berry] : "⬛"; }).join(""));
  }
  lines.push(columns.map((column) => { const aimer = game.players.findIndex((_, index) => dodrio.aimedColumn(game, index) === column); return aimer >= 0 ? NUMBERS[aimer] : "▪️"; }).join(""));
  const status = "🟩".repeat(dodrio.STATUS_SQUARES - game.gray) + "⬜".repeat(game.gray);
  card.addTextDisplayComponents(
    text(
      status,
      "",
      ...lines,
      "",
      // as 3 colunas que o Dodrio de cada um alcança (🟪 a cabeça pronta)
      ...game.players.map((player, index) => NUMBERS[index] + " " + columns.map((column) => (dodrio.aimedColumn(game, index) === column ? "🟪" : dodrio.headColumns(game, index).includes(column) ? "🟦" : "▫️")).join("") + " " + player.name + " · **" + dodrio.dodrioScore(player) + "** pts (🔵" + player.picked[0] + " 🟢" + player.picked[1] + " 🟡" + player.picked[2] + ")"),
    ),
  );
  if (room.status === "playing") {
    card.addActionRowComponents(row(button(room.id, "Esquerda", ["head", 0], ButtonStyle.Secondary, "◀️"), button(room.id, "Meio", ["head", 1], ButtonStyle.Primary, "⏺️"), button(room.id, "Direita", ["head", 2], ButtonStyle.Secondary, "▶️")));
  }
}

/** O menu (efêmero) de quem clicou Entrar. */
export async function joinMenu(container: Container, room: MinigameRoom, userId: string): Promise<V2Payload | string> {
  const blocked = await blockerOf(container, room, userId);
  if (blocked) return blocked;
  const options = await joinOptions(container, room, userId);
  if (!options.length) return room.kind === "berry-crush" ? "Você não tem nenhuma Berry para esmagar." : room.kind === "dodrio" ? "Você precisa de um Dodrio na equipe." : room.kind === "contest" ? "Nenhum Pokémon da sua equipe pode participar do Concurso." : "Nenhum Pokémon da sua equipe pode pular a corda (só os pequenos que sabem pular).";
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(room.kind === "berry-crush" ? "🫐 Qual Berry você vai esmagar? Ela é gasta quando o jogo começar." : room.kind === "berry-blender" ? "🌀 Escolha uma Berry da mochila para pôr no Berry Blender." : room.kind === "contest" ? "🎀 Qual Pokémon vai participar do **" + CONTEST_NAMES[room.category!] + "**?" : "Quem vai entrar?"));
  const menu = (start: number) =>
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId(PREFIX, room.id, "pick", ...(start ? [start] : [])))
        .setPlaceholder((USES_BERRY.has(room.kind) ? "Escolha a Berry" : "Escolha o Pokémon") + (start ? " (mais)" : ""))
        .addOptions(options.slice(start, start + 25).map((option) => ({ label: option.label, value: option.value, ...(option.description ? { description: clip(option.description) } : {}), ...(componentEmoji(option.emoji) ? { emoji: componentEmoji(option.emoji)! } : {}) }))),
    );
  card.addActionRowComponents(menu(0), ...(options.length > 25 ? [menu(25)] : []));
  return v2(card);
}
