import { createHash, randomUUID } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import type { Container } from "../../core/container.js";
import { playerQueue } from "../../core/playerQueue.js";
import { atomic } from "../../db/atomic.js";
import { gameOf, regionOf } from "../../db/saves.js";
import { withCampaignLocks } from "../../modules/campaign/lock.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { settledIn } from "../../domain/pokemon/create.js";
import { SPECIES_DEOXYS, type PokemonInstance } from "../../domain/pokemon/types.js";
import { canOffer, receiveTraded, type TradeCheck } from "../../domain/trade/trade.js";
import { moveMailWithTrade } from "../../modules/mail/mail.js";
import { inBattle } from "../../modules/battle/BattleService.js";
import { activeTeamBattle } from "../../modules/multibattle/MultiBattleService.js";
import { evolvesFreely, nationalDexEnabled } from "../../modules/pokedex/dex.js";
import { pokemonName, spriteFor } from "../../modules/pokemon/presentPokemon.js";
import { monMention } from "../../modules/pokemon/monEmoji.js";
import { stampOriginalTrainer } from "../../modules/pokemon/originalTrainer.js";
import { rememberMoveFlow } from "../../modules/items/itemFlow.js";
import { renderTradeScreen, TRADE_TEXT, type TradeMon, type TradeSideScreen } from "../../modules/trade-render/index.js";
import { partyScreenMon } from "../../modules/trainers/presentParty.js";
import { incrementGameStat } from "../../modules/campaign/gameStats.js";
import { pauseBlock } from "../../modules/ops/pause.js";
import { dexLink, linkRow } from "../../modules/ui/siteLink.js";
import { attachment, COLORS, componentEmoji, errorNotice, gallery, section, text, v2, type V2Payload, ephemeral } from "../../modules/ui/v2.js";
import { newReplayId, renderEvolutionClip, replayButton, replayIdOf, scheduleEvolutionStill, storeEvolutionReplay } from "../../modules/evolution/evolutionClip.js";

const PREFIX = "troca";
const TTL_MS = 10 * 60_000;

interface Side {
  userId: string;
  name: string;
  offer?: number;
  ready: boolean;
  /** As duas ofertas como estavam na tela em que ele confirmou (offerKey). */
  saw?: string;
}

interface TradeSession {
  id: string;
  sides: [Side, Side];
  accepted: boolean;
  expiresAt: number;
  busy: boolean;
  /** Aberta na Union Room: conta em UNION TRADES & BATTLES, não em POKéMON TRADES. */
  union?: true;
}

const sessions = new Map<string, TradeSession>();
/** Um clique por vez em cada troca, dos dois lados. */
const withTradeLock = playerQueue();

// A troca fica também no banco (container.rooms): se o bot reiniciar no meio, os botões continuam valendo.
async function loadTrade(container: Container, id: string): Promise<TradeSession | undefined> {
  const cached = sessions.get(id);
  if (cached) return cached;
  const stored = await container.rooms?.get<TradeSession>("trade", id).catch(() => undefined);
  if (!stored) return undefined;
  const session = { ...stored, busy: false };
  sessions.set(id, session);
  return session;
}

async function saveTrade(container: Container, session: TradeSession): Promise<void> {
  sessions.set(session.id, session);
  const { busy: _busy, ...data } = session;
  await container.rooms?.save("trade", session.id, data, session.expiresAt).catch((error: unknown) => container.logger?.warn("Não consegui guardar a troca", error));
}

async function dropTrade(container: Container, id: string): Promise<void> {
  sessions.delete(id);
  await container.rooms?.delete("trade", id).catch(() => undefined);
}

/** A moderação soltou o jogador (.adm soltar): as trocas dele acabam sem ninguém trocar nada. Devolve quantas havia. */
export async function dropTradesOf(container: Container, userId: string): Promise<number> {
  const stored = (await container.rooms?.list<TradeSession>("trade")) ?? [];
  const ids = new Set([...sessions.values(), ...stored].filter((session) => session.sides.some((side) => side.userId === userId)).map((session) => session.id));
  for (const id of ids) await withTradeLock(id, () => dropTrade(container, id));
  return ids.size;
}

const CHECK_TEXT: Record<Exclude<TradeCheck, "ok">, string> = {
  "party-too-small": "Para trocar, é preciso ter pelo menos dois Pokémon com você.",
  "not-in-party": "Esse Pokémon não está mais na sua equipe.",
  "last-healthy": "Se você trocar esse Pokémon, não vai sobrar nenhum que aguente batalhar.",
  "cant-trade": "Esse Pokémon não pode ser trocado agora (sem a National Dex só passam os da Pokédex da região).",
  "egg-cant-trade": "Um Ovo não pode ser trocado agora (o outro treinador ainda não tem a National Dex).",
};

/** A National Dex de quem oferece e de quem recebe (CanTradeSelectedMon). */
async function tradeDex(container: Container, userId: string, partnerId: string) {
  const hoennDex = (id: string) => (regionOf(id) === "hoenn" ? (species: number) => Boolean(container.gameData.species(species)?.pokedex.hoenn) : undefined);
  const [inDex, partnerInDex] = [hoennDex(userId), hoennDex(partnerId)];
  return { nationalDex: await nationalDexEnabled(container, userId), partnerNationalDex: await nationalDexEnabled(container, partnerId), ...(inDex ? { inDex } : {}), ...(partnerInDex ? { partnerInDex } : {}) };
}

/** GetGameProgressForLinkTrade: entre o FRLG e o Emerald, o de Kanto já ligou a máquina do Celio com Hoenn e o de Hoenn já venceu a Liga. */
async function linkProblem(container: Container, session: TradeSession): Promise<string | undefined> {
  if (new Set(session.sides.map((side) => regionOf(side.userId))).size < 2) return undefined;
  for (const side of session.sides) {
    const flags = (await container.campaigns?.get(side.userId))?.state.flags ?? [];
    if (regionOf(side.userId) === "kanto" && !flags.includes("FLAG_SYS_CAN_LINK_WITH_RS")) return "Para trocar com quem joga em Hoenn, **" + side.name + "** precisa entregar o Ruby e a Sapphire ao Celio, em One Island.";
    if (regionOf(side.userId) === "hoenn" && !flags.includes("FLAG_SYS_GAME_CLEAR")) return "Para trocar com quem joga em Kanto, **" + side.name + "** precisa vencer a Liga Pokémon de Hoenn.";
  }
  return undefined;
}

/** A forma do Deoxys é a do jogo em que ele está. */
async function arrivedIn(container: Container, userId: string, received: ReturnType<typeof receiveTraded>): Promise<ReturnType<typeof receiveTraded>> {
  if (received.pokemon.species !== SPECIES_DEOXYS) return received;
  const edition = (await container.campaigns?.get(userId))?.state.edition;
  return { ...received, pokemon: settledIn(received.pokemon, container.gameData.species(SPECIES_DEOXYS)!, gameOf(userId), edition) };
}

function prune(container: Container): void {
  const now = Date.now();
  for (const [id, session] of sessions) if (session.expiresAt < now) sessions.delete(id);
  void container.rooms?.prune(now).catch(() => undefined);
}


function row(...components: (ButtonBuilder | StringSelectMenuBuilder)[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

function monLabel(container: Container, owned: OwnedPokemon): string {
  const species = container.gameData.species(owned.data.species);
  const name = pokemonName(container, owned.data);
  return (name + (owned.data.nickname && species ? " (" + species.displayName + ")" : "") + " Nv. " + owned.data.level).slice(0, 100);
}

function monDetails(container: Container, owned: OwnedPokemon): string {
  const data = owned.data;
  const item = data.heldItem ? container.gameData.item(data.heldItem) : undefined;
  const moves = data.moves.map((slot) => container.gameData.move(slot.move)?.displayName ?? slot.move).join(", ");
  return [
    "### " + container.emojis.pokemon(data.species) + " " + monLabel(container, owned) + (data.shiny ? " ✨" : ""),
    "-# Golpes: " + (moves || "nenhum"),
    "-# Item: " + (item ? item.displayName : "nenhum") + " · treinador original: " + String(data.otId & 0xffff).padStart(5, "0"),
  ].join("\n");
}

async function partyOf(container: Container, userId: string): Promise<OwnedPokemon[]> {
  return container.pokemon.party(userId);
}

/** O Pokémon como aparece na tela de troca do jogo (ícone, nível, gênero, item e golpes). */
function tradeMon(container: Container, owned: OwnedPokemon): TradeMon {
  const { species, name, level, gender, heldItem, icon } = partyScreenMon(container, owned.data);
  return { species, name, level, gender, heldItem: heldItem ?? null, ...(icon ? { icon } : {}), moves: owned.data.moves.map((slot) => container.gameData.move(slot.move)?.displayName ?? slot.move) };
}

/**
 * O que a tela mostra das duas ofertas, num código curto que vai no Confirmar: no jogo ninguém mexe na equipe com a troca
 * na mesa (trade.c, CB_HANDLE_TRADE_CANCELED volta para a escolha), aqui dá. Se a oferta mudou, a confirmação não vale.
 */
function offerKey(session: TradeSession, parties: readonly OwnedPokemon[][]): string {
  const offers = session.sides.map((side, index) => {
    const owned = parties[index]!.find((member) => member.id === side.offer);
    return owned && [owned.id, owned.data.species, owned.data.level, owned.data.heldItem, owned.data.nickname, owned.data.moves.map((slot) => slot.move)];
  });
  return createHash("sha1").update(JSON.stringify(offers)).digest("hex").slice(0, 8);
}

const partiesOf = (container: Container, session: TradeSession) => Promise.all(session.sides.map((side) => partyOf(container, side.userId)));

async function boardCard(container: Container, session: TradeSession, notice?: string): Promise<V2Payload> {
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files = [];
  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  const parties = await partiesOf(container, session);
  const both = session.sides.every((side, index) => parties[index]!.some((owned) => owned.id === side.offer));
  card.addTextDisplayComponents(text("## 🔁 Troca: " + session.sides[0].name + " e " + session.sides[1].name));
  // a tela do Trade Center: cada lado com a equipe; quem já escolheu mostra o Pokémon com os golpes
  const png = await renderTradeScreen({
    versionGroup: gameOf(session.sides[0].userId),
    sides: session.sides.map((side, index) => {
      const party = parties[index]!;
      const selected = party.findIndex((owned) => owned.id === side.offer);
      return { name: side.name, party: party.map((owned) => tradeMon(container, owned)), ...(selected >= 0 ? { selected } : {}) };
    }) as [TradeSideScreen, TradeSideScreen],
    message: both ? TRADE_TEXT.confirm : TRADE_TEXT.chooseMon,
  }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a tela de troca", error);
    return undefined;
  });
  if (png) {
    const image = attachment(png, "troca.png");
    files.push(image.file);
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Troca entre " + session.sides[0].name + " e " + session.sides[1].name }));
  }
  const lines = session.sides.map((side, index) => {
    const offered = parties[index]!.find((owned) => owned.id === side.offer);
    if (!offered) return "⏳ **" + side.name + "** ainda está escolhendo.";
    const item = offered.data.heldItem ? " · segurando " + (container.gameData.item(offered.data.heldItem)?.displayName ?? offered.data.heldItem) : "";
    return (side.ready ? "✅" : "🔸") + " **" + side.name + "** oferece " + container.emojis.pokemon(offered.data.species) + " **" + monLabel(container, offered) + "**" + (offered.data.shiny ? " ✨" : "") + item + (side.ready ? " (confirmou)" : "");
  });
  card.addTextDisplayComponents(text(...lines, png ? null : session.sides.map((side, index) => {
    const offered = parties[index]!.find((owned) => owned.id === side.offer);
    return offered ? monDetails(container, offered) : null;
  }).filter(Boolean).join("\n") || null));
  for (const [index, side] of session.sides.entries()) {
    const party = parties[index]!;
    const select = new StringSelectMenuBuilder()
      .setCustomId(customId(PREFIX, session.id, "pick", index))
      .setPlaceholder((side.name + ": escolha o Pokémon para trocar").slice(0, 150))
      .addOptions(
        party.map((owned) => {
          const emoji = componentEmoji(container.emojis.pokemon(owned.data.species));
          return {
            label: monLabel(container, owned),
            value: String(owned.id),
            description: ((owned.data.hp ?? 1) <= 0 ? "Desmaiado · " : "") + (owned.data.heldItem ? "Segurando " + (container.gameData.item(owned.data.heldItem)?.displayName ?? owned.data.heldItem) : "Sem item"),
            default: owned.id === side.offer,
            ...(emoji ? { emoji } : {}),
          };
        }),
      );
    rows.push(row(select));
  }
  if (notice) card.addTextDisplayComponents(text("-# " + notice));
  rows.push(
    row(
      new ButtonBuilder().setCustomId(customId(PREFIX, session.id, "ok", offerKey(session, parties))).setLabel("Confirmar troca").setStyle(ButtonStyle.Success).setEmoji("🔁").setDisabled(!both),
      new ButtonBuilder().setCustomId(customId(PREFIX, session.id, "cancel")).setLabel("Desistir da troca").setStyle(ButtonStyle.Secondary),
    ),
  );
  return v2([card, ...rows], files);
}

function inviteCard(session: TradeSession): V2Payload {
  const [a, b] = session.sides;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("## 🔁 Pedido de troca", "<@" + b.userId + ">, **" + a.name + "** quer trocar Pokémon com você!", "-# O pedido vale por 10 minutos."));
  return {
    ...v2([
      card,
      row(
        new ButtonBuilder().setCustomId(customId(PREFIX, session.id, "accept")).setLabel("Aceitar").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(customId(PREFIX, session.id, "cancel")).setLabel("Recusar").setStyle(ButtonStyle.Danger),
      ),
    ]),
    allowedMentions: { users: [b.userId] },
  } as unknown as V2Payload;
}

function closedCard(message: string, color: number = COLORS.neutral): V2Payload {
  return v2(new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(text(message)));
}

/** Requisitos do Trade Center para os dois lados. */
async function blocker(container: Container, session: TradeSession): Promise<string | undefined> {
  for (const side of session.sides) {
    if (await inBattle(container, side.userId)) return "**" + side.name + "** está numa batalha agora.";
    if (container.teamBattles && (await activeTeamBattle(container, side.userId))) return "**" + side.name + "** está numa sala ou batalha do Colosseum agora.";
    if (await container.campaigns?.isTraveling(side.userId)) return "**" + side.name + "** está viajando agora.";
    const party = await partyOf(container, side.userId);
    if (party.length < 2) return "**" + side.name + "**: " + CHECK_TEXT["party-too-small"];
  }
  return linkProblem(container, session);
}

interface TradeResult {
  sentA: OwnedPokemon;
  sentB: OwnedPokemon;
  toA: ReturnType<typeof receiveTraded>;
  toB: ReturnType<typeof receiveTraded>;
}

/**
 * A troca em si, na vez dos dois jogadores e dentro de atomic: os dois Pokémon, as cartas e o fim da sala valem juntos.
 * Devolve o aviso se ela não pode sair.
 */
async function settleTrade(container: Container, session: TradeSession): Promise<TradeResult | string> {
  const [a, b] = session.sides;
  const partyA = await partyOf(container, a.userId);
  const partyB = await partyOf(container, b.userId);
  for (const [side, party, partner] of [[a, partyA, b], [b, partyB, a]] as const) {
    const check = canOffer(party, side.offer!, await tradeDex(container, side.userId, partner.userId));
    if (check !== "ok") return side.name + ": " + CHECK_TEXT[check];
  }
  const sentA = partyA.find((owned) => owned.id === a.offer)!;
  const sentB = partyB.find((owned) => owned.id === b.offer)!;
  // o OT (MON_DATA_OT_NAME/OT_GENDER) viaja com o Pokémon: quem ainda não tinha o nome guardado leva o de quem manda
  const [trainerA, trainerB] = await Promise.all([container.trainers.find(a.userId), container.trainers.find(b.userId)]);
  const stamp = (data: PokemonInstance, name: string, trainer: typeof trainerA) => (trainer ? stampOriginalTrainer(data, { name, gender: trainer.gender === "female" ? "female" : "male", otId: container.game.otId(trainer) }) : data);
  const toB = await arrivedIn(container, b.userId, receiveTraded(container.gameData, stamp(sentA.data, a.name, trainerA), await evolvesFreely(container, b.userId)));
  const toA = await arrivedIn(container, a.userId, receiveTraded(container.gameData, stamp(sentB.data, b.name, trainerB), await evolvesFreely(container, a.userId)));
  const ok = await container.pokemon.trade(
    { id: sentA.id, ownerId: a.userId, newIndex: await container.trainers.reserveIndex(b.userId), data: toB.pokemon },
    { id: sentB.id, ownerId: b.userId, newIndex: await container.trainers.reserveIndex(a.userId), data: toA.pokemon },
  );
  if (!ok) return "Um dos Pokémon mudou de lugar antes da troca. Escolham de novo.";
  // a carta presa em quem foi trocado vai junto (trade_scene.c, GiveMailToMon2 com a gLinkPartnerMail)
  await moveMailWithTrade(container, a.userId, b.userId, sentA.id);
  await moveMailWithTrade(container, b.userId, a.userId, sentB.id);
  for (const [side, sent, received] of [[a, sentA, sentB], [b, sentB, sentA]] as const) {
    const trainer = await container.trainers.find(side.userId);
    if (trainer?.selectedPokemonId === sent.id) await container.trainers.select(side.userId, received.id);
  }
  await container.rooms?.delete("trade", session.id);
  return { sentA, sentB, toA, toB };
}

/** Os dois confirmaram: faz a troca (ou devolve a mesa com o motivo de não ter saído) e monta a tela dela. */
async function execute(container: Container, session: TradeSession): Promise<V2Payload> {
  const [a, b] = session.sides;
  const result = await withCampaignLocks([a.userId, b.userId], async () => {
    const problem = await blocker(container, session);
    if (problem) return problem;
    const key = offerKey(session, await partiesOf(container, session));
    if (session.sides.some((side) => side.saw !== key)) return OFFER_CHANGED;
    return atomic(container, () => settleTrade(container, session));
  });
  if (typeof result === "string") {
    a.ready = b.ready = false;
    return boardCard(container, session, result);
  }
  const { sentA, sentB, toA, toB } = result;
  sessions.delete(session.id);
  // GAME_STAT_POKEMON_TRADES (trade_scene.c:2606) só fora da Union Room; lá conta GAME_STAT_NUM_UNION_ROOM_BATTLES (union_room.c:1727)
  await incrementGameStat(container, [a.userId, b.userId], session.union ? "SLIDEDEX_STAT_UNION_ROOM" : "SLIDEDEX_STAT_POKEMON_TRADES");
  // trade_scene.c (FLAG_SET_SEEN e FLAG_SET_CAUGHT de quem chega) e Task_TradeEvolutionScene (o mesmo da espécie evoluída)
  for (const [receiver, sent, result] of [[b, sentA, toB], [a, sentB, toA]] as const) {
    // HandleSetPokedexFlag(FLAG_SET_CAUGHT, personality) do recebido (trade_scene.c:1042); a evolução da troca não passa personalidade
    if (!sent.data.isEgg) await container.pokedex?.markCaught(receiver.userId, [{ species: sent.data.species, personality: sent.data.personality }, result.pokemon.species]);
  }
  container.activity?.({ kind: "traded", a: { userId: a.userId, pokemon: sentA.data }, b: { userId: b.userId, pokemon: sentB.data } });
  for (const [receiver, sent, result] of [[b, sentA, toB], [a, sentB, toA]] as const) {
    if (result.evolvedFrom !== undefined) container.activity?.({ kind: "evolved", userId: receiver.userId, from: sent.data, to: result.pokemon });
  }
  const lines = ["## 🔁 Troca feita!"];
  const files = [];
  const card = new ContainerBuilder().setAccentColor(COLORS.success);
  for (const [index, [receiver, sender, sent, result]] of ([[b, a, sentA, toB], [a, b, sentB, toA]] as const).entries()) {
    const before = pokemonName(container, sent.data);
    const parts = ["**" + sender.name + "** enviou " + container.emojis.pokemon(sent.data.species) + " **" + before + "**. Cuide bem dele, **" + receiver.name + "**!"];
    if (result.evolvedFrom !== undefined) {
      const target = container.gameData.species(result.pokemon.species);
      parts.push("🎉 " + monMention(container, sent.data.species, before) + " evoluiu para " + monMention(container, result.pokemon.species, target?.displayName ?? "") + "!");
      for (const move of result.learnedMoves) parts.push(pokemonName(container, result.pokemon) + " aprendeu " + (container.gameData.move(move)?.displayName ?? move) + "!");
      // T_EVOSTATE_REPLACE_MOVE: o golpe que não coube espera quem recebeu escolher o que esquecer
      const [move] = result.pendingMoves;
      if (move) parts.push(monMention(container, result.pokemon.species, pokemonName(container, result.pokemon)) + " está tentando aprender **" + (container.gameData.move(move)?.displayName ?? move) + "**, mas já conhece quatro golpes.");
    } else if (result.evolutionStopped) parts.push("O quê? " + monMention(container, sent.data.species, before) + " está evoluindo!", "……?");
    const image = await spriteFor(container, result.pokemon, 2);
    if (image) {
      const name = "trocado-" + index + "-" + result.pokemon.species + ".png";
      image.file.setName(name);
      files.push(image.file);
      card.addSectionComponents(section(text(...(index === 0 ? [lines[0]!] : []), ...parts), "attachment://" + name));
    } else card.addTextDisplayComponents(text(...(index === 0 ? [lines[0]!] : []), ...parts));
  }
  for (const [receiver, sent, result] of [[b, sentA, toB], [a, sentB, toA]] as const) {
    if (!result.pendingMoves.length) continue;
    rememberMoveFlow(receiver.userId, sent.id, result.pendingMoves);
    card.addActionRowComponents(row(new ButtonBuilder().setCustomId(customId("learnopen", receiver.userId, sent.id)).setLabel(("Escolher o golpe de " + pokemonName(container, result.pokemon)).slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji("📝")));
  }
  card.addTextDisplayComponents(text("-# Pokémon recebido em troca ganha mais EXP, mas acima do nível 10 pode desobedecer sem insígnias (o limite sobe para 30 com a 2ª, 50 com a 4ª e 70 com a 6ª; com a 8ª obedece sempre)."));
  const received = [...new Set([toA, toB].filter(({ pokemon }) => !pokemon.isEgg).map(({ pokemon }) => pokemon.species))].flatMap((species) => dexLink(container, species));
  if (received.length) card.addActionRowComponents(linkRow(container, ...received));
  // TradeEvolutionScene: quem chega e evolui por troca passa pela tela de evolução
  const evolving = ([[sentA, toB], [sentB, toA]] as const).filter(([, result]) => result.evolvedFrom !== undefined);
  const clips = (await Promise.all(evolving.map(([sent, result]) => renderEvolutionClip(container, sent.data, result.pokemon)))).filter((clip) => clip !== undefined);
  if (!clips.length) return v2(card, files);
  const gifs = clips.map((clip, index) => attachment(clip.gif, "evolucao-" + index + ".gif"));
  const pngs = clips.map((clip, index) => attachment(clip.png, "evolucao-" + index + ".png"));
  const replayId = newReplayId();
  const evolution = (media: ReturnType<typeof attachment>[]) => new ContainerBuilder().setAccentColor(COLORS.shiny).addMediaGalleryComponents(gallery(...media.map((item) => ({ url: item.url, description: "Evolução" }))));
  const animated = v2([card, evolution(gifs)], [...files, ...gifs.map((gif) => gif.file)]);
  const still = v2([card, evolution(pngs).addActionRowComponents(replayButton(replayId))], [...files, ...pngs.map((png) => png.file)]);
  storeEvolutionReplay(replayId, {
    key: "troca:" + session.id,
    users: [a.userId, b.userId],
    animated,
    still,
    durationMs: Math.max(...clips.map((clip) => clip.durationMs)),
    bytes: Math.max(...clips.map((clip) => clip.gif.length)),
  });
  return animated;
}

const TRADE_BUSY = "Espere um instante, a troca está sendo feita.";
const OFFER_CHANGED = "⚠️ A oferta mudou depois da confirmação. Confiram de novo antes de confirmar.";

async function handle(interaction: ComponentInteraction, args: string[], container: Container): Promise<void> {
  prune(container);
  const [id = ""] = args;
  if (sessions.get(id)?.busy) {
    await interaction.reply(ephemeral(errorNotice(TRADE_BUSY)));
    return;
  }
  await withTradeLock(id, () => handleTurn(interaction, args, container));
}

async function handleTurn(interaction: ComponentInteraction, args: string[], container: Container): Promise<void> {
  const [id, action, extra] = args;
  const session = await loadTrade(container, id ?? "");
  if (!session) {
    await interaction.reply(ephemeral(errorNotice("Essa troca já acabou ou expirou. Fale com o treinador de novo no mapa do `.jogar` ou no Trade Center.")));
    return;
  }
  const userIndex = session.sides.findIndex((side) => side.userId === interaction.user.id);
  if (userIndex < 0) {
    await interaction.reply(ephemeral(errorNotice("Essa troca não é sua.")));
    return;
  }
  const me = session.sides[userIndex]!;
  session.expiresAt = Date.now() + TTL_MS;
  try {
    await handleAction(interaction, container, session, userIndex, me, action, extra);
  } finally {
    if (sessions.get(session.id) === session) await saveTrade(container, session);
  }
}

async function handleAction(interaction: ComponentInteraction, container: Container, session: TradeSession, userIndex: number, me: Side, action: string | undefined, extra: string | undefined): Promise<void> {
  const paused = action === "cancel" ? undefined : await pauseBlock(container, "trocas", me.userId);
  if (paused) {
    await interaction.reply(ephemeral(errorNotice(paused)));
    return;
  }
  switch (action) {
    case "cancel":
      await dropTrade(container, session.id);
      await interaction.update({ ...closedCard("🔁 **" + me.name + "** cancelou a troca."), attachments: [] });
      return;
    case "accept": {
      if (userIndex !== 1) {
        await interaction.reply(ephemeral(errorNotice("Só quem foi convidado pode aceitar.")));
        return;
      }
      const problem = await blocker(container, session);
      if (problem) {
        await dropTrade(container, session.id);
        await interaction.update({ ...closedCard("🔁 A troca não pode começar: " + problem, COLORS.error), attachments: [] });
        return;
      }
      session.accepted = true;
      await interaction.update({ ...(await boardCard(container, session)), attachments: [] });
      return;
    }
    case "pick": {
      if (!interaction.isStringSelectMenu()) return;
      if (Number(extra) !== userIndex) {
        await interaction.reply(ephemeral(errorNotice("Esse menu é do outro treinador. Use o seu.")));
        return;
      }
      const chosen = Number(interaction.values[0]);
      const partner = session.sides[1 - userIndex]!;
      const check = canOffer(await partyOf(container, me.userId), chosen, await tradeDex(container, me.userId, partner.userId));
      if (check !== "ok") {
        await interaction.reply(ephemeral(errorNotice(CHECK_TEXT[check])));
        return;
      }
      me.offer = chosen;
      for (const side of session.sides) side.ready = false;
      await interaction.update({ ...(await boardCard(container, session)), attachments: [] });
      return;
    }
    case "ok": {
      if (!session.accepted || session.sides.some((side) => side.offer === undefined)) {
        await interaction.reply(ephemeral(errorNotice("Os dois precisam escolher um Pokémon antes.")));
        return;
      }
      const key = offerKey(session, await partiesOf(container, session));
      // o Confirmar das mensagens de antes do código não o leva: vale a oferta de agora
      if (extra !== undefined && extra !== key) {
        for (const side of session.sides) side.ready = false;
        await interaction.update({ ...(await boardCard(container, session, OFFER_CHANGED)), attachments: [] });
        return;
      }
      me.ready = true;
      me.saw = key;
      const partner = session.sides[1 - userIndex]!;
      const stale = partner.ready && partner.saw !== key;
      if (stale) partner.ready = false;
      if (!partner.ready) {
        await interaction.update({ ...(await boardCard(container, session, stale ? OFFER_CHANGED : undefined)), attachments: [] });
        return;
      }
      // os dois confirmaram: daqui em diante outro clique (o Confirmar de novo) espera a troca acabar
      session.busy = true;
      try {
        await interaction.deferUpdate();
        const payload = await execute(container, session);
        await interaction.editReply({ ...payload, attachments: [] });
        const replayId = replayIdOf(payload);
        if (replayId) scheduleEvolutionStill(replayId, payload, (still) => interaction.editReply(still));
      } finally {
        session.busy = false;
      }
      return;
    }
  }
}

export const tradeButton = defineButton({ prefix: PREFIX, execute: handle });

/**
 * O convite de troca entre dois treinadores (o mapa do site e o Trade Center do Cable Club): confere cadastro, quem já
 * está numa troca e as regras, e devolve o cartão do convite para mandar no canal. Se o cartão não puder sair, quem chama
 * fecha a troca (close): sem a mensagem ninguém consegue clicar, e ela prenderia os dois até vencer.
 */
export async function openTradeInvite(
  container: Container,
  prefix: string,
  from: { userId: string; name: string },
  to: { userId: string; name: string; bot?: boolean },
  /** Trade Center do Cable Club: os dois já sentaram à mesa, então a troca abre direto (Task_StartWiredTrade), sem convite. */
  options: { seated?: boolean; union?: boolean } = {},
): Promise<{ error: string } | { payload: V2Payload; close: () => Promise<void> }> {
  prune(container);
  if (to.bot || to.userId === from.userId) return { error: "Escolha outro treinador para trocar." };
  const paused = await pauseBlock(container, "trocas", from.userId);
  if (paused) return { error: paused };
  const [mine, theirs] = await Promise.all([container.trainers.find(from.userId), container.trainers.find(to.userId)]);
  if (!mine) return { error: "Você ainda não começou! Use `" + prefix + "cadastro`." };
  if (!theirs) return { error: "**" + to.name + "** ainda não começou a jogar." };
  if (await container.campaigns?.isTraveling(to.userId)) return { error: "**" + to.name + "** está viajando agora. A troca fica para quando a viagem parar." };
  const busy = (open: Iterable<TradeSession>) => [...open].some((session) => session.expiresAt > Date.now() && session.sides.some((side) => side.userId === from.userId || side.userId === to.userId));
  const BUSY = "Um de vocês já está numa troca. Termine ou cancele ela antes.";
  const stored = (await container.rooms?.list<TradeSession>("trade").catch(() => [])) ?? [];
  if (busy(new Map<string, TradeSession>([...stored.map((entry) => [entry.id, entry] as const), ...sessions]).values())) return { error: BUSY };
  const session: TradeSession = {
    id: randomUUID().slice(0, 8),
    sides: [
      { userId: from.userId, name: from.name, ready: false },
      { userId: to.userId, name: to.name, ready: false },
    ],
    accepted: false,
    expiresAt: Date.now() + TTL_MS,
    busy: false,
    ...(options.union ? { union: true as const } : {}),
  };
  const problem = await blocker(container, session);
  if (problem) return { error: problem };
  // o outro convidou ao mesmo tempo (enquanto as regras eram conferidas): vale a troca que abriu primeiro
  if (busy(sessions.values())) return { error: BUSY };
  const close = () => dropTrade(container, session.id);
  if (options.seated) {
    session.accepted = true;
    await saveTrade(container, session);
    return { payload: await boardCard(container, session), close };
  }
  await saveTrade(container, session);
  return { payload: inviteCard(session), close };
}
