import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { randomBytes } from "node:crypto";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { TeamBattlePlayer, TeamBattleRow } from "../../db/schema.js";
import { BattleError, TrainerBattle, type BattleRequest, type PositionView, type TrainerBattleOutcome, type TrainerBattleView, type TrainerTurnResult } from "../../domain/battle/index.js";
import type { BattlerId, FieldEvent, Side } from "../../domain/battle/types.js";
import { DEFAULT_REGION, REGIONS, type SpriteVersionGroup } from "../../domain/games.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { GameData } from "../gamedata/GameData.js";
import { battleLines, formatBattleLog, viewSpecies, type TextContext } from "../battle/battleText.js";
import { gifEnding, mirroredContext, mirroredEvents, renderTurnAnimation, type TurnAnimationInput } from "../battle/turnAnimation.js";
import { partyBallStatus, type BallStatus } from "../battle-render/trainer.js";
import { hpBar, hpOf, partyScreenMon, STATUS_LABELS, statusBadge } from "../trainers/presentParty.js";
import { healed } from "../trainers/TrainerService.js";
import { renderPartyScreen } from "../party-render/index.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import type { SceneTextbox } from "../battle-render/index.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { recordLinkBattle } from "./records.js";
import { incrementGameStat } from "../campaign/gameStats.js";
import { renderTeamScene, teamScene } from "./scene.js";
import { lookSuffix } from "../look/catalog.js";

export const LOBBY_IDLE_MS = 10 * 60_000;
export const TEAM_BATTLE_IDLE_MS = 30 * 60_000;
/** W.O.: quem já jogou pode cobrar depois de 3 min sem o outro lado escolher. */
export const TURN_IDLE_MS = 3 * 60_000;
/** Cable Club (Multi Battle): cada jogador leva 3 Pokémon. */
export const PICKS = 3;

/** Modos do Colosseum (USING_SINGLE_BATTLE, USING_DOUBLE_BATTLE, USING_MULTI_BATTLE). */
export type LinkFormat = "single" | "double" | "multi";

const FORMAT_TITLES: Record<LinkFormat, string> = { single: "Batalha Simples", double: "Batalha Dupla", multi: "Batalha Multi" };

export function teamFormat(battle: TeamBattleRow): LinkFormat {
  return battle.players.length === 4 ? "multi" : (battle.players[0]?.format ?? "single");
}

/** Na simples e na dupla vai a equipe inteira, como no link do GBA; na multi, 3 de cada. */
export function pickCount(battle: TeamBattleRow): number {
  return teamFormat(battle) === "multi" ? PICKS : 6;
}

/** Quem pode ir: todo Pokémon que não é ovo (HealPlayerParty cura a equipe antes de entrar no Colosseum). */
const eligibleOf = <T extends { data: { isEgg?: boolean } }>(party: T[]) => party.filter((owned) => !owned.data.isEgg);
const LOG_LIMIT = 20;
const POSITIONS: BattlerId[] = ["foe", "foe2", "player", "player2"];
const GENDER = { male: " ♂", female: " ♀", genderless: "" } as const;

export type ControllerMenu = { kind: "main" } | { kind: "fight" } | { kind: "target"; moveIndex: number } | { kind: "party" } | { kind: "run" };

export type TeamAction =
  | { kind: "move"; moveIndex: number; target?: BattlerId }
  | { kind: "switch"; partyIndex: number }
  | { kind: "forfeit" }
  | { kind: "undo" };

export interface TeamActionResult {
  row: TeamBattleRow;
  battle: TrainerBattle;
  /** O turno andou (ou a batalha acabou): a mensagem pública precisa ser redesenhada. */
  changed: boolean;
  finished: boolean;
  notice?: string;
  /** O que aconteceu, para o GIF do turno: estado de antes e os eventos. */
  turn?: TeamTurn;
}

export interface TeamTurn {
  before: string;
  events: FieldEvent[];
}

const row = (...components: (ButtonBuilder | StringSelectMenuBuilder)[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(components);

function button(id: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string, disabled = false): ButtonBuilder {
  const builder = new ButtonBuilder().setCustomId(customId("mb", id, ...args)).setLabel(label.slice(0, 80)).setStyle(style).setDisabled(disabled);
  const parsed = componentEmoji(emoji);
  return parsed ? builder.setEmoji(parsed) : builder;
}

const mention = (userId: string) => "<@" + userId + ">";

/** O relógio do W.O. e quem perdeu por ele ficam no JSON dos jogadores, para sobreviver a um reinício. */
type LinkPlayer = TeamBattlePlayer & { waitingSince?: number; walkover?: boolean; level?: typeof FLAT_LEVEL; /** a partida é do torneio do servidor (o id dele) */ torneio?: string };

/** Partida do torneio: simples e no nível 50, sem escolher formato nem nível. */
export function tournamentLobby(battle: TeamBattleRow): boolean {
  return Boolean((battle.players[0] as LinkPlayer | undefined)?.torneio);
}

/** Nível 50: todos lutam no mesmo nível (a sala de 2 jogadores escolhe; a opção fica no JSON dos jogadores). */
export const FLAT_LEVEL = 50;

export function flatLevel(battle: TeamBattleRow): boolean {
  return teamFormat(battle) !== "multi" && (battle.players[0] as LinkPlayer | undefined)?.level === FLAT_LEVEL;
}

/**
 * A cópia de um Pokémon no nível da sala: a EXP vai para o começo desse nível (GetLevelFromMonExp devolve o mesmo
 * nível) e os atributos saem de novo de IVs, EVs e natureza nesse nível, como em CalculateMonStats; HP cheio.
 */
export function atLevel(data: GameData, pokemon: PokemonInstance, level: number): PokemonInstance {
  const growth = data.species(pokemon.species)?.growthRate;
  return { ...pokemon, level, ...(growth ? { experience: data.experienceForLevel(growth, level) } : {}), hp: null, statEvs: null };
}

/** Desde quando o jogador deve a escolha atual: o começo do turno ou a última coisa que ele fez. */
function waitingSince(battle: TeamBattleRow, player: TeamBattlePlayer): number {
  return (player as LinkPlayer).waitingSince ?? battle.updatedAt.getTime();
}

function stampWaiting(players: TeamBattlePlayer[], now: number, only?: string): LinkPlayer[] {
  return players.map((player) => (only === undefined || player.userId === only ? { ...player, waitingSince: now } : player));
}

function teamOf(players: TeamBattlePlayer[], side: "player" | "foe"): TeamBattlePlayer[] {
  return players.filter((player) => player.side === side);
}

function teamNames(players: TeamBattlePlayer[], side: "player" | "foe", format: (player: TeamBattlePlayer) => string = (player) => mention(player.userId)): string {
  return teamOf(players, side).map(format).join(" e ");
}

export function teamVersionGroup(container: Container, region: string | undefined): SpriteVersionGroup {
  const id = region && region in REGIONS ? (region as keyof typeof REGIONS) : DEFAULT_REGION;
  return REGIONS[id].spritePriority[0];
}

export function isExpired(battle: TeamBattleRow, now = Date.now()): boolean {
  return now - battle.updatedAt.getTime() >= (battle.status === "lobby" ? LOBBY_IDLE_MS : TEAM_BATTLE_IDLE_MS);
}

/** Sala/batalha ativa do jogador (apaga as que expiraram). */
export async function activeTeamBattle(container: Container, userId: string): Promise<TeamBattleRow | undefined> {
  const found = await container.teamBattles.findByUser(userId);
  if (found && isExpired(found)) {
    await container.teamBattles.delete(found.id);
    return undefined;
  }
  return found;
}

// ---------------------------------------------------------------------------
// Sala de espera

type LobbyInput = { guildId: string; channelId: string; versionGroup: SpriteVersionGroup; players: { userId: string; name: string }[]; format?: LinkFormat; union?: boolean };

/** As salas abrem uma de cada vez: dois desafios ao mesmo tempo não colocam o mesmo treinador em duas salas. */
let opening: Promise<unknown> = Promise.resolve();

export function createLobby(container: Container, input: LobbyInput): Promise<{ error: string } | { row: TeamBattleRow }> {
  const next = opening.then(() => openLobby(container, input));
  opening = next.catch(() => undefined);
  return next;
}

async function openLobby(container: Container, input: LobbyInput): Promise<{ error: string } | { row: TeamBattleRow }> {
  const prefix = container.config.discord.prefix;
  const format = input.format ?? (input.players.length === 4 ? "multi" : "single");
  if (input.players.length !== (format === "multi" ? 4 : 2)) return { error: format === "multi" ? "A Batalha Multi precisa de 4 treinadores." : "Essa batalha é entre 2 treinadores." };
  if (new Set(input.players.map((player) => player.userId)).size !== input.players.length) return { error: "Escolha treinadores diferentes." };
  for (const player of input.players) {
    if (!(await container.trainers.find(player.userId))) return { error: mention(player.userId) + " ainda não tem cadastro (" + "\`" + prefix + "cadastro\`)." };
    if (await activeTeamBattle(container, player.userId)) return { error: mention(player.userId) + " já está em outra batalha no Colosseum." };
    if (await container.campaigns?.isTraveling(player.userId)) return { error: mention(player.userId) + " está viajando agora. A batalha fica para quando a viagem parar." };
    const usable = eligibleOf(await container.game.party(player.userId)).length;
    if (!usable) return { error: mention(player.userId) + " não tem nenhum Pokémon para lutar." };
    // CableClub_Text_NeedTwoMonsForDoubleBattle
    if (format === "double" && usable < 2) return { error: mention(player.userId) + " precisa de pelo menos 2 Pokémon para a Batalha Dupla." };
  }
  const battle: TeamBattleRow = {
    id: randomBytes(5).toString("hex"),
    guildId: input.guildId,
    channelId: input.channelId,
    messageId: null,
    status: "lobby",
    versionGroup: input.versionGroup,
    players: input.players.map((player, index) => ({
      ...player,
      side: (format === "multi" ? index < 2 : index === 0) ? "player" : "foe",
      picks: [],
      species: [],
      ...(format === "multi" ? {} : { format }),
      ...(input.union ? { union: true as const } : {}),
    })),
    state: null,
    log: [],
    updatedAt: new Date(),
  };
  await container.teamBattles.save(battle);
  return { row: battle };
}

export function lobbyCard(container: Container, battle: TeamBattleRow, footer?: string): V2Payload {
  const line = (player: TeamBattlePlayer) =>
    (player.picks.length ? "✅ " : "⏳ ") + mention(player.userId) + (player.picks.length ? " " + (player.species ?? []).map((species) => container.emojis.pokemon(species)).join("") : " · escolhendo...");
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        "### ⚔️ " + FORMAT_TITLES[teamFormat(battle)],
        teamNames(battle.players, "player") + (teamOf(battle.players, "player").length > 1 ? " desafiaram " : " desafiou ") + teamNames(battle.players, "foe") + "!",
        "",
        "**Time 1**",
        ...teamOf(battle.players, "player").map(line),
        "**Time 2**",
        ...teamOf(battle.players, "foe").map(line),
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        "-# " + (flatLevel(battle) ? RULES[teamFormat(battle)].replace("no nível de verdade", "todos no nível " + FLAT_LEVEL) : RULES[teamFormat(battle)]) + " Sem itens da mochila, sem EXP e sem dinheiro; a equipe entra curada e volta como estava no fim.",
        footer ? "-# " + footer : teamFormat(battle) === "multi" ? "-# Todos clicam em **Escolher Pokémon**. A sala some em 10 min." : tournamentLobby(battle) ? "-# Os dois clicam em **Estou pronto**. A sala some em 10 min." : "-# " + mention(battle.players[0]!.userId) + " escolhe o formato e o nível. Os dois clicam em **Estou pronto**. A sala some em 10 min.",
      ),
    );
  if (tournamentLobby(battle)) card.addTextDisplayComponents(text("🏆 **Partida do torneio:** 1 contra 1, todos os Pokémon no nível " + FLAT_LEVEL + "."));
  else if (teamFormat(battle) !== "multi") {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId("mb", battle.id, "format"))
          .setPlaceholder("Formato da batalha")
          .addOptions(
            (["single", "double"] as const).map((format) => ({
              label: FORMAT_TITLES[format],
              description: format === "single" ? "1 Pokémon em campo de cada lado" : "2 Pokémon em campo de cada lado",
              value: format,
              default: teamFormat(battle) === format,
            })),
          ),
      ),
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId("mb", battle.id, "level"))
          .setPlaceholder("Nível dos Pokémon")
          .addOptions(
            { label: "Nível: Normal", description: "Cada Pokémon luta no nível de verdade", value: "normal", default: !flatLevel(battle) },
            { label: "Nível " + FLAT_LEVEL, description: "Todos lutam no nível " + FLAT_LEVEL + ", com os atributos desse nível", value: String(FLAT_LEVEL), default: flatLevel(battle) },
          ),
      ),
    );
  }
  card.addActionRowComponents(
      row(
        teamFormat(battle) === "multi" ? button(battle.id, "Escolher Pokémon", ["pick"], ButtonStyle.Primary, "🎯") : button(battle.id, "Estou pronto", ["pick"], ButtonStyle.Success, "✅"),
        button(battle.id, "Sair", ["leave"], ButtonStyle.Danger, "✖️"),
      ),
    );
  return v2(card);
}

/** Simples ou dupla: só quem desafiou escolhe, antes de começar; quem já estava pronto confirma de novo. */
export async function setLobbyFormat(container: Container, battle: TeamBattleRow, userId: string, format: LinkFormat): Promise<{ error: string } | { row: TeamBattleRow }> {
  const current = teamFormat(battle);
  if (current === "multi" || format === "multi" || battle.status !== "lobby" || tournamentLobby(battle)) return { error: "O formato dessa batalha não muda." };
  if (battle.players[0]?.userId !== userId) return { error: "Só quem fez o desafio escolhe o formato." };
  if (format === current) return { row: battle };
  if (format === "double") {
    for (const player of battle.players) {
      // CableClub_Text_NeedTwoMonsForDoubleBattle
      if (eligibleOf(await container.game.party(player.userId)).length < 2) return { error: mention(player.userId) + " precisa de pelo menos 2 Pokémon para a Batalha Dupla." };
    }
  }
  const players = battle.players.map((player) => ({ ...player, format, picks: [], species: [] }));
  const updated: TeamBattleRow = { ...battle, players, updatedAt: new Date() };
  await container.teamBattles.save(updated);
  return { row: updated };
}

/** Normal ou nível 50: como o formato, só quem desafiou escolhe e quem já estava pronto confirma de novo. */
export async function setLobbyLevel(container: Container, battle: TeamBattleRow, userId: string, flat: boolean): Promise<{ error: string } | { row: TeamBattleRow }> {
  if (teamFormat(battle) === "multi" || battle.status !== "lobby" || tournamentLobby(battle)) return { error: "O nível dessa batalha não muda." };
  if (battle.players[0]?.userId !== userId) return { error: "Só quem fez o desafio escolhe o nível." };
  if (flat === flatLevel(battle)) return { row: battle };
  const players = battle.players.map((player): LinkPlayer => {
    const { level: _level, ...rest } = player as LinkPlayer;
    return { ...rest, picks: [], species: [], ...(flat ? { level: FLAT_LEVEL } : {}) };
  });
  const updated: TeamBattleRow = { ...battle, players, updatedAt: new Date() };
  await container.teamBattles.save(updated);
  return { row: updated };
}

const RULES: Record<LinkFormat, string> = {
  single: "Regras do Colosseum: cada um luta com a equipe inteira, no nível de verdade, 1 Pokémon em campo.",
  double: "Regras do Colosseum: cada um luta com a equipe inteira, no nível de verdade, 2 Pokémon em campo.",
  multi: "Regras do Cable Club: cada um leva até " + PICKS + " Pokémon com o nível de verdade e controla 1 em campo.",
};

export function closedCard(title: string, message: string): V2Payload {
  return v2(new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("### ⚔️ " + title, message)));
}

/** Menu (efêmero) para escolher os Pokémon da batalha. */
export async function pickMenu(container: Container, battle: TeamBattleRow, userId: string): Promise<V2Payload> {
  const player = battle.players.find((entry) => entry.userId === userId)!;
  const party = await container.game.party(userId);
  const eligible = eligibleOf(party);
  const count = Math.min(PICKS, eligible.length);
  const select = new StringSelectMenuBuilder()
    .setCustomId(customId("mb", battle.id, "picks"))
    .setPlaceholder("Escolha " + count + " Pokémon")
    .setMinValues(count)
    .setMaxValues(count)
    .addOptions(
      eligible.slice(0, 25).map((owned) => {
        const { hp, maxHp } = hpOf(container, owned.data);
        const name = owned.data.nickname || (container.gameData.species(owned.data.species)?.displayName ?? "?");
        const status = owned.data.status ? " · " + STATUS_LABELS[owned.data.status] : "";
        const emoji = componentEmoji(container.emojis.pokemon(owned.data.species));
        return {
          label: (name + " Nv. " + owned.data.level).slice(0, 100),
          description: ("HP " + hp + "/" + maxHp + status).slice(0, 100),
          value: String(owned.id),
          default: player.picks.includes(owned.id),
          ...(emoji ? { emoji } : {}),
        };
      }),
    );
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("Escolha **" + count + "** Pokémon para a batalha. Eles entram na ordem da sua equipe."))
    .addActionRowComponents(row(select));
  return v2(card);
}

export async function setPicks(container: Container, battle: TeamBattleRow, userId: string, ids: number[]): Promise<{ error: string } | { row: TeamBattleRow }> {
  const party = await container.game.party(userId);
  const eligible = eligibleOf(party);
  if (teamFormat(battle) === "double" && eligible.length < 2) return { error: "Você precisa de pelo menos 2 Pokémon para a Batalha Dupla." };
  // simples e dupla: a equipe inteira, na ordem dela
  const chosen = pickCount(battle) >= eligible.length ? eligible.slice(0, pickCount(battle)) : eligible.filter((owned) => ids.includes(owned.id));
  if (chosen.length !== Math.min(pickCount(battle), eligible.length)) return { error: "Escolha de novo: algum desses Pokémon não pode mais lutar." };
  const players = battle.players.map((player) =>
    player.userId === userId ? { ...player, picks: chosen.map((owned) => owned.id), species: chosen.map((owned) => owned.data.species) } : player,
  );
  const updated = { ...battle, players, updatedAt: new Date() };
  await container.teamBattles.save(updated);
  return { row: updated };
}

export function allReady(battle: TeamBattleRow): boolean {
  return battle.players.every((player) => player.picks.length > 0);
}

// ---------------------------------------------------------------------------
// Batalha

function controllerOf(view: TrainerBattleView, position: BattlerId): string | undefined {
  return view.trainers.find((trainer) => trainer.positions.includes(position))?.id;
}

export function textContext(battle: TeamBattleRow, view: TrainerBattleView): TextContext {
  const trainerNames = Object.fromEntries(battle.players.map((player) => [player.userId, player.name]));
  const trainers: Partial<Record<BattlerId, string>> = {};
  const names: Partial<Record<BattlerId, string>> = {};
  for (const position of POSITIONS) {
    const owner = controllerOf(view, position);
    if (owner) trainers[position] = trainerNames[owner];
    const mon = view.positions[position];
    if (!mon) continue;
    const clash = POSITIONS.some((other) => other !== position && view.positions[other]?.name === mon.name);
    names[position] = clash && owner ? mon.name + " de " + trainerNames[owner] : mon.name;
  }
  return { playerName: "", foeName: "", partyNames: [], field: { names, trainers, trainerNames }, species: viewSpecies(view) };
}

/** Os Pokémon do jogador na batalha, na ordem do motor (o índice é o partyIndex da visão, sem ovos). */
export async function battleParty(container: Container, battle: TeamBattleRow, userId: string) {
  const player = battle.players.find((entry) => entry.userId === userId);
  return eligibleOf(await container.game.party(userId)).filter((owned) => !!player?.picks.includes(owned.id));
}

export async function startTeamBattle(container: Container, battle: TeamBattleRow): Promise<{ error: string } | { row: TeamBattleRow; battle: TrainerBattle; turn: TeamTurn }> {
  const inputs = [];
  for (const player of battle.players) {
    const picked = await battleParty(container, battle, player.userId);
    if (!picked.length) return { error: mention(player.userId) + " não tem mais os Pokémon escolhidos." };
    const party = picked.map((owned) => healed(container.gameData, structuredClone(owned.data)));
    inputs.push({ id: player.userId, name: player.name, side: player.side, party: flatLevel(battle) ? party.map((mon) => atLevel(container.gameData, mon, FLAT_LEVEL)) : party });
  }
  const { battle: engine, result } = TrainerBattle.start(container.gameData, {
    format: teamFormat(battle),
    player: inputs.filter((input) => input.side === "player"),
    foe: inputs.filter((input) => input.side === "foe"),
    versionGroup: battle.versionGroup as SpriteVersionGroup,
    // Cable Club: cenário de prédio (BATTLE_TERRAIN_BUILDING / BATTLE_TERRAIN_LINK)
    environment: "building",
  });
  const log = battleLines(container, result.events, textContext(battle, result.view));
  const now = Date.now();
  const updated: TeamBattleRow = { ...battle, status: "active", players: stampWaiting(battle.players, now), state: engine.serialize(), log, updatedAt: new Date(now) };
  await container.teamBattles.save(updated);
  // union_room_battle.c:59: a batalha da Union Room conta em GAME_STAT_NUM_UNION_ROOM_BATTLES quando começa
  if (battle.players.some((player) => player.union)) await incrementGameStat(container, battle.players.map((player) => player.userId), "SLIDEDEX_STAT_UNION_ROOM");
  return { row: updated, battle: engine, turn: { before: updated.state!, events: result.events } };
}

/**
 * Abertura da multi como no Cable Club: o jogador (x 32) e o parceiro (x 90) de costas, os dois rivais de frente
 * (Red/Leaf no FRLG, Brendan/May no Emerald, como LinkOpponentHandleDrawTrainerPic) e as barras de Poké Balls com
 * os 3 de cada um, sem compactar (BATTLE_TYPE_MULTI). Do lado do Time 2 (perspective "foe"), os treinadores dele
 * ficam de costas e os do Time 1 de frente.
 */
export async function teamIntro(container: Container, battle: TeamBattleRow, view: TrainerBattleView, perspective: Side = "player"): Promise<NonNullable<TurnAnimationInput["intro"]>> {
  const kanto = battle.versionGroup === "firered-leafgreen";
  const female = async (id: string | undefined) => !!id && (await container.trainers.find(id))?.gender === "female";
  const at = (position: BattlerId) => view.trainers.find((trainer) => trainer.positions.includes(position));
  const back = async (position: BattlerId) => ((await female(at(position)?.id)) ? (kanto ? "leaf" : "may") : kanto ? "red" : "brendan");
  // de frente, a foto vem com o visual escolhido no site ("leaf@código", "red@código"); de costas fica o desenho do jogo
  const front = async (position: BattlerId) => {
    const id = at(position)?.id;
    const girl = await female(id);
    const look = kanto && id ? lookSuffix(girl, (await container.campaigns?.get(id).catch(() => undefined))?.state.look) : "";
    return (await back(position)) + look;
  };
  const balls = (position: BattlerId): BallStatus[] => {
    const party = (at(position)?.party ?? []).map((member) => partyBallStatus({ hp: member.fainted ? 0 : (member.hp ?? 1), status: member.status }));
    return Array.from({ length: pickCount(battle) }, (_, i) => party[i] ?? "empty");
  };
  const [own, own2, other, other2]: [BattlerId, BattlerId, BattlerId, BattlerId] = perspective === "player" ? ["player", "player2", "foe", "foe2"] : ["foe", "foe2", "player", "player2"];
  if (teamFormat(battle) !== "multi") {
    // simples e dupla: um treinador de cada lado, a barra com as 6 bolas
    return { back: await back(own), fronts: [{ pic: await front(other) }], partyStatus: { player: balls(own), foe: balls(other) }, slide: true };
  }
  return {
    back: await back(own),
    partner: await back(own2),
    // B_POSITION_OPPONENT_LEFT (x 200) e B_POSITION_OPPONENT_RIGHT (x 152), na ordem de placeFoeTrainers
    fronts: [{ pic: await front(other) }, { pic: await front(other2) }],
    partyStatus: { player: [...balls(own), ...balls(own2)], foe: [...balls(other), ...balls(other2)] },
    slide: true,
  };
}

export function restoreTeamBattle(container: Container, battle: TeamBattleRow): TrainerBattle {
  return TrainerBattle.restore(container.gameData, battle.state!);
}

function battlerBlock(container: Container, mon: PositionView | null, owner: string | undefined, showNumbers: boolean): string {
  if (!mon) return "-# (posição vazia)" + (owner ? " · " + mention(owner) : "");
  const status = statusBadge(container.emojis, mon.hp, mon.status);
  return [
    container.emojis.pokemon(mon.species) + " **" + mon.name + "**" + (mon.shiny ? " ✨" : "") + GENDER[mon.gender] + " · Nv. " + mon.level + status + (owner ? " · " + mention(owner) : ""),
    hpBar(container.emojis, mon.hp, mon.maxHp) + (showNumbers ? " \`" + mon.hp + "/" + mon.maxHp + "\`" : ""),
  ].join("\n");
}

function plain(line: string): string {
  return line.replace(/\*\*/g, "").replace(/<@!?\d+>/g, "").replace(/<a?:\w+:\d+>\s?/g, "").trim();
}

function lastMessage(log: string[]): string | undefined {
  return [...log].reverse().filter((line) => !line.startsWith("-# ")).map(plain).find((line) => line && !/^\.+$/.test(line));
}

function outcomeText(battle: TeamBattleRow, view: TrainerBattleView): string | null {
  const outcome = view.outcome;
  if (!outcome) return null;
  if (outcome.type === "draw") return "🤝 A batalha terminou empatada!";
  const walkover = teamOf(battle.players, outcome.winner === "player" ? "foe" : "player").some((player) => (player as LinkPlayer).walkover);
  return "🏆 " + teamNames(battle.players, outcome.winner) + (teamOf(battle.players, outcome.winner).length > 1 ? " venceram" : " venceu") + (walkover ? " por W.O.!" : " a batalha!");
}

function waitingFor(view: TrainerBattleView): string[] {
  return [...new Set(view.requests.map((request) => request.trainer))];
}

function publicTextbox(battle: TeamBattleRow): SceneTextbox {
  const last = lastMessage(battle.log);
  return last ? { mode: "message", text: last } : { mode: "empty" };
}

/** O GIF de um turno visto por um dos times e o último quadro dele (a imagem parada que entra quando ele acaba). */
export interface TeamTurnGif {
  gif: Buffer;
  png: Buffer;
  durationMs: number;
}

/** GIF do turno de cada lado, desenhado só quando alguém pede e uma vez só por lado. */
export type TeamTurnSides = (side: Side) => Promise<TeamTurnGif | undefined>;

/**
 * O que o GIF do turno anima, do ponto de vista de um time: para o Time 2 as cenas saem com o time dele de costas
 * (perspectiveSide, o SWAPPED de battle-render/view.ts) e os eventos e nomes trocam de posição junto.
 */
export function teamTurnInput(container: Container, battle: TeamBattleRow, engine: TrainerBattle, turn: TeamTurn, perspective: Side = "player", intro?: TurnAnimationInput["intro"]): TurnAnimationInput {
  const view = engine.view();
  const previous = TrainerBattle.restore(container.gameData, turn.before).view();
  const context = textContext(battle, previous);
  const mirror = perspective === "foe";
  const events = mirror ? mirroredEvents(turn.events) : turn.events;
  const sideContext = mirror ? mirroredContext(context) : context;
  // na abertura a ordem muda (o oponente manda primeiro): a última mensagem é a do próprio time
  const last = mirror ? lastMessage(battleLines(container, events, structuredClone(sideContext))) : undefined;
  return {
    container,
    before: teamScene(container, battle, previous, { textbox: { mode: "empty" }, perspectiveSide: perspective }),
    after: teamScene(container, battle, view, { textbox: last ? { mode: "message", text: last } : publicTextbox(battle), perspectiveSide: perspective }),
    roster: teamScene(container, battle, view, { perspectiveSide: perspective }, true),
    events,
    context: sideContext,
    ...(intro ? { intro } : {}),
  };
}

/** Os GIFs do turno (opening: a abertura do Cable Club vai junto). O do Time 2 só é desenhado se alguém for ver. */
export function teamTurnSides(container: Container, battle: TeamBattleRow, engine: TrainerBattle, turn: TeamTurn | undefined, opening = false): TeamTurnSides {
  const cache = new Map<Side, Promise<TeamTurnGif | undefined>>();
  const render = async (side: Side): Promise<TeamTurnGif | undefined> => {
    if (!turn?.events.length) return undefined;
    const intro = opening ? await teamIntro(container, battle, engine.view(), side) : undefined;
    const gif = await renderTurnAnimation(teamTurnInput(container, battle, engine, turn, side, intro)).catch((error: unknown) => {
      container.logger?.warn("Falha ao animar o turno da batalha multi", error);
      return undefined;
    });
    const ending = gif ? await gifEnding(gif).catch(() => undefined) : undefined;
    return gif && ending ? { gif, png: ending.png, durationMs: ending.durationMs } : undefined;
  };
  return (side) => {
    let found = cache.get(side);
    if (!found) cache.set(side, (found = render(side)));
    return found;
  };
}

export interface TeamTurnCards {
  /** Mensagem pública com o GIF do turno (ou a imagem parada, se não houve GIF). */
  animated: V2Payload;
  /** A mesma mensagem com o último quadro do GIF, para trocar quando a animação acabar. */
  still?: V2Payload;
  durationMs: number;
  bytes: number;
}

/** Mensagem pública depois de um turno: primeiro o GIF com tudo o que aconteceu, depois a imagem parada. */
export async function teamTurnCards(container: Container, battle: TeamBattleRow, engine: TrainerBattle, sides?: TeamTurnSides): Promise<TeamTurnCards> {
  const turn = await sides?.("player");
  if (!turn) return { animated: await teamBattleCard(container, battle, engine), durationMs: 0, bytes: 0 };
  return {
    animated: await teamBattleCard(container, battle, engine, undefined, { data: turn.gif, name: "multi.gif" }),
    still: await teamBattleCard(container, battle, engine, undefined, { data: turn.png, name: "multi.png" }),
    durationMs: turn.durationMs,
    bytes: turn.gif.length,
  };
}

/** Turno visto do lado de quem pediu (efêmero): o GIF e depois o último quadro dele. */
export function replayCard(battle: TeamBattleRow, side: Side, image: { data: Buffer; name: string }): V2Payload {
  const shown = attachment(image.data, image.name);
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addMediaGalleryComponents(gallery({ url: shown.url, description: "Último turno" }))
    .addTextDisplayComponents(text("-# Último turno visto do lado do " + (side === "player" ? "Time 1" : "Time 2") + "."));
  return v2(card, [shown.file]);
}

/** Mensagem pública da batalha (vista pelo Time 1). */
export async function teamBattleCard(container: Container, battle: TeamBattleRow, engine: TrainerBattle, footer?: string, image?: { data: Buffer; name: string }): Promise<V2Payload> {
  const view = engine.view();
  const finished = view.awaiting === "finished";
  const card = new ContainerBuilder()
    .setAccentColor(finished ? COLORS.neutral : COLORS.brand)
    .addTextDisplayComponents(text("### ⚔️ " + FORMAT_TITLES[teamFormat(battle)], "-# " + teamNames(battle.players, "player") + " contra " + teamNames(battle.players, "foe") + (finished ? "" : " · turno " + view.turn)));
  const files = [];
  const png = image?.data ?? (await renderTeamScene(container, battle, view, { textbox: publicTextbox(battle) }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a batalha multi", error);
    return undefined;
  }));
  if (png) {
    const shown = attachment(png, image?.name ?? "multi.png");
    files.push(shown.file);
    card.addMediaGalleryComponents(gallery({ url: shown.url, description: FORMAT_TITLES[teamFormat(battle)] }));
  } else {
    const block = (position: BattlerId) => battlerBlock(container, view.positions[position], controllerOf(view, position), false);
    card
      .addTextDisplayComponents(text(block("foe"), view.format === "single" ? null : block("foe2")))
      .addSeparatorComponents(separator({ divider: false }))
      .addTextDisplayComponents(text(block("player"), view.format === "single" ? null : block("player2")));
  }
  card.addSeparatorComponents(separator());
  const waiting = waitingFor(view);
  const result = outcomeText(battle, view);
  card.addTextDisplayComponents(
    text(
      formatBattleLog(battle.log, LOG_LIMIT),
      result ? "\n" + result : null,
      !finished && waiting.length ? "-# Esperando: " + waiting.map(mention).join(", ") : null,
      footer ? "-# " + footer : null,
    ),
  );
  if (!finished) {
    card.addActionRowComponents(
      row(
        button(battle.id, "Escolher ação", ["act"], ButtonStyle.Primary, "🎮"),
        button(battle.id, "Rever do meu lado", ["replay"], ButtonStyle.Secondary, "▶️"),
        button(battle.id, "Cobrar W.O.", ["wo"], ButtonStyle.Secondary, "⏱️"),
      ),
    );
  }
  return v2(card, files);
}

function ownPosition(view: TrainerBattleView, userId: string): BattlerId | undefined {
  return view.trainers.find((trainer) => trainer.id === userId)?.positions[0];
}

/** Tela de Pokémon (party menu) do jogador com o cursor em quem pode entrar. */
async function partyScreenPng(container: Container, battle: TeamBattleRow, userId: string, own: TrainerBattleView["trainers"][number], first: number | undefined): Promise<Buffer> {
  const real = await battleParty(container, battle, userId);
  const mons = own.party.map((member) => {
    const owned = real[member.partyIndex];
    const base = owned && owned.data.species === member.species ? partyScreenMon(container, owned.data) : { species: member.species ?? 0, name: member.name ?? "?", level: member.level ?? 1, gender: "genderless" as const, hp: 0, maxHp: 1, status: null };
    return { ...base, name: member.name ?? base.name, level: member.level ?? base.level, hp: member.hp ?? base.hp, maxHp: member.maxHp ?? base.maxHp, status: member.status };
  });
  const cursor = Math.max(0, own.party.findIndex((member) => member.partyIndex === first));
  return renderPartyScreen({ versionGroup: battleRenderVersionGroup(battle.versionGroup as SpriteVersionGroup), party: mons, cursor }, { scale: 3 });
}

/** Controle (efêmero) de um jogador: Lutar / Mochila / Pokémon / Fugir, golpes, alvos e trocas. */
export async function controllerCard(container: Container, battle: TeamBattleRow, engine: TrainerBattle, userId: string, menu: ControllerMenu, notice?: string, image?: { data: Buffer; name: string }): Promise<V2Payload> {
  const view = engine.view(userId);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const request: BattleRequest | undefined = view.requests[0];
  // na dupla o jogador tem duas posições: a que está escolhendo agora
  const position = request?.position ?? ownPosition(view, userId);
  const me = position ? view.positions[position] : null;
  const own = view.trainers.find((trainer) => trainer.id === userId);
  const files = [];
  const acting = request?.kind === "action" && position ? position : null;
  const textbox =
    acting && (menu.kind === "fight" || menu.kind === "target")
      ? ({ mode: "moves", position: acting, cursor: menu.kind === "target" ? Math.max(0, menu.moveIndex) : 0 } as const)
      : acting && me
        ? ({ mode: "action", cursor: menu.kind === "party" ? 2 : menu.kind === "run" ? 3 : 0, name: me.name } as const)
        : ({ mode: "empty" } as const);
  // escolher quem entra: a tela de Pokémon do jogo no lugar da cena
  const choosing = !!own?.party.length && (request?.kind === "switch" || (request?.kind === "action" && menu.kind === "party" && request.canSwitch));
  // image: o GIF do turno visto do lado do jogador, no lugar da cena (depois volta a imagem parada)
  const png = image?.data ?? await (choosing
    ? partyScreenPng(container, battle, userId, own!, request && "switchTo" in request ? request.switchTo[0] : undefined)
    : renderTeamScene(container, battle, view, { perspectiveSide: own?.side ?? "player", active: acting, textbox })
  ).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a batalha multi", error);
    return undefined;
  });
  if (png) {
    const shown = attachment(png, image?.name ?? (choosing ? "equipe.png" : "acao.png"));
    files.push(shown.file);
    card.addMediaGalleryComponents(gallery({ url: shown.url, description: image ? "Último turno" : choosing ? "Equipe" : "Sua vez" }));
  }
  const header = [
    position ? battlerBlock(container, me, undefined, true) : null,
    notice ? "\n" + notice : null,
  ];
  if (view.awaiting === "finished") {
    card.addTextDisplayComponents(text(...header, "\nA batalha acabou."));
    return v2(card, files);
  }
  if (!request) {
    const chosen = view.awaiting === "action" && me && me.hp > 0;
    card.addTextDisplayComponents(
      text(...header, chosen ? "\n✅ Escolha feita." : "\nNada para escolher agora.", "-# Esperando: " + (waitingFor(engine.view()).map(mention).join(", ") || "—")),
    );
    if (chosen) card.addActionRowComponents(row(button(battle.id, "Desfazer", ["undo"], ButtonStyle.Secondary, "↩️")));
    return v2(card, files);
  }
  const partyOptions = (indexes: number[]) =>
    (own?.party ?? [])
      .filter((member) => indexes.includes(member.partyIndex))
      .map((member) => {
        const emoji = member.species ? componentEmoji(container.emojis.pokemon(member.species)) : undefined;
        return {
          label: ((member.name ?? "?") + " Nv. " + (member.level ?? "?")).slice(0, 100),
          description: ("HP " + (member.hp ?? 0) + "/" + (member.maxHp ?? 0) + (member.status ? " · " + STATUS_LABELS[member.status] : "")).slice(0, 100),
          value: String(member.partyIndex),
          ...(emoji ? { emoji } : {}),
        };
      });
  if (request.kind === "switch") {
    card.addTextDisplayComponents(text(...header, "\nQuem vai entrar no lugar?"));
    const options = partyOptions(request.switchTo);
    if (options.length) card.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(customId("mb", battle.id, "switch")).setPlaceholder("Escolha um Pokémon").addOptions(options)));
    return v2(card, files);
  }
  const name = me?.name ?? "";
  const moveName = (move: string) => container.gameData.move(move)?.displayName ?? move;
  const moveEmoji = (move: string) => {
    const type = container.gameData.move(move)?.type;
    return (type && container.emojis.type(type, "")) || "⚔️";
  };
  switch (menu.kind) {
    case "fight": {
      card.addTextDisplayComponents(text(...header, "\nQual golpe **" + name + "** vai usar?"));
      card.addActionRowComponents(
        row(...request.moves.map((option) => button(battle.id, moveName(option.move) + " " + option.pp + "/" + option.maxPp, ["move", option.moveIndex], ButtonStyle.Primary, moveEmoji(option.move), !option.usable))),
        row(button(battle.id, "Voltar", ["menu", "main"])),
      );
      return v2(card, files);
    }
    case "target": {
      const option = request.moves.find((entry) => entry.moveIndex === menu.moveIndex);
      card.addTextDisplayComponents(text(...header, "\nEm quem **" + name + "** vai usar **" + moveName(option?.move ?? "") + "**?"));
      const targets = (option?.targets ?? []).map((target) => {
        const mon = view.positions[target];
        const ally = target === "player" || target === "player2" ? (position === "foe" || position === "foe2") : (position === "player" || position === "player2");
        const label = (mon?.name ?? "?") + (ally ? " (parceiro)" : "");
        return button(battle.id, label, ["target", menu.moveIndex, target], ally ? ButtonStyle.Secondary : ButtonStyle.Danger, mon ? container.emojis.pokemon(mon.species) : undefined);
      });
      card.addActionRowComponents(row(...targets), row(button(battle.id, "Voltar", ["menu", "fight"])));
      return v2(card, files);
    }
    case "party": {
      card.addTextDisplayComponents(text(...header, request.canSwitch ? "\nQuem vai entrar no lugar de **" + name + "**?" : "\n**" + name + "** não pode ser trocado!"));
      const options = request.canSwitch ? partyOptions(request.switchTo) : [];
      if (options.length) card.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(customId("mb", battle.id, "switch")).setPlaceholder("Escolha um Pokémon").addOptions(options)));
      else if (request.canSwitch) card.addTextDisplayComponents(text("-# Não há outro Pokémon para trocar."));
      card.addActionRowComponents(row(button(battle.id, "Voltar", ["menu", "main"])));
      return v2(card, files);
    }
    case "run":
      // Link battle: "Would you like to forfeit the match and quit now?"
      card.addTextDisplayComponents(text(...header, "\nQuer desistir da partida e sair agora? O seu time perde."));
      card.addActionRowComponents(row(button(battle.id, "Sim", ["ff"], ButtonStyle.Danger), button(battle.id, "Não", ["menu", "main"])));
      return v2(card, files);
    case "main":
      card.addTextDisplayComponents(text(...header, "\nO que **" + name + "** vai fazer?"));
      card.addActionRowComponents(
        row(
          button(battle.id, "Lutar", ["menu", "fight"], ButtonStyle.Danger, "⚔️"),
          button(battle.id, "Mochila", ["menu", "bag"], ButtonStyle.Primary, "🎒"),
          button(battle.id, "Pokémon", ["menu", "party"], ButtonStyle.Success, "🔄"),
          button(battle.id, "Fugir", ["menu", "run"], ButtonStyle.Secondary, "🏃"),
        ),
      );
      return v2(card, files);
  }
}

/** Golpe escolhido: pergunta o alvo quando há mais de um (MOVE_TARGET_SELECTED em dupla). */
export function needsTarget(engine: TrainerBattle, userId: string, moveIndex: number): boolean {
  const request = engine.requests(userId)[0];
  const option = request?.moves.find((entry) => entry.moveIndex === moveIndex);
  return Boolean(request?.kind === "action" && option?.usable && option.targets.length > 1);
}

export async function teamAction(container: Container, battle: TeamBattleRow, userId: string, action: TeamAction): Promise<TeamActionResult> {
  const engine = restoreTeamBattle(container, battle);
  const before = engine.view();
  const request = engine.requests(userId)[0];
  const position = request?.position ?? ownPosition(before, userId);
  let result: TrainerTurnResult;
  try {
    if (action.kind === "forfeit") result = engine.forfeit(userId);
    else if (action.kind === "undo") {
      if (!position || before.awaiting !== "action") return { row: battle, battle: engine, changed: false, finished: false, notice: "Não dá para desfazer agora." };
      result = engine.cancel(position, userId);
    } else if (!request) return { row: battle, battle: engine, changed: false, finished: false, notice: "Você não precisa escolher nada agora." };
    else if (request.kind === "switch") {
      if (action.kind !== "switch") return { row: battle, battle: engine, changed: false, finished: false, notice: "Escolha quem vai entrar." };
      result = engine.chooseSwitch(request.position, action.partyIndex, userId);
    } else if (action.kind === "move") {
      const option = request.moves.find((entry) => entry.moveIndex === action.moveIndex);
      const target = action.target ?? (option && option.targets.length === 1 ? option.targets[0] : undefined);
      result = engine.submit(request.position, { type: "move", moveIndex: action.moveIndex, ...(target ? { target } : {}) }, userId);
    } else result = engine.submit(request.position, { type: "switch", partyIndex: action.partyIndex }, userId);
  } catch (error) {
    if (error instanceof BattleError) return { row: battle, battle: engine, changed: false, finished: false, notice: "Essa ação não vale agora." };
    throw error;
  }
  const after = result.view;
  const moved = after.turn !== before.turn || after.awaiting !== before.awaiting || Boolean(result.outcome);
  const accepted =
    moved ||
    action.kind === "undo" ||
    !engine.requests(userId).some((entry) => entry.position === position) ||
    result.events.some((event) => event.type !== "message" && event.type !== "ability");
  const lines = battleLines(container, result.events, textContext(battle, before));
  if (!accepted) return { row: battle, battle: restoreTeamBattle(container, battle), changed: false, finished: false, notice: lines.join("\n") || "Essa ação não vale agora." };
  const progressed = moved || result.events.length > 0;
  const log = progressed ? (before.awaiting === "switch" ? [...battle.log, ...lines] : lines) : battle.log;
  const now = Date.now();
  // o turno andou: o relógio de todos recomeça; senão só o de quem jogou (a escolha de um não zera o do outro)
  const players = stampWaiting(battle.players, now, moved ? undefined : userId);
  const updated: TeamBattleRow = { ...battle, players, state: engine.serialize(), log, updatedAt: new Date(now) };
  const finished = after.awaiting === "finished";
  if (finished) await finishLinkBattle(container, updated, after.outcome);
  else await container.teamBattles.save(updated);
  return { row: updated, battle: engine, changed: true, finished, ...(progressed && battle.state ? { turn: { before: battle.state, events: result.events } } : {}) };
}

export type LinkBattleResult = Parameters<typeof recordLinkBattle>[1];

/** Gancho do fim da batalha (placar); os testes trocam por um espião. */
export const linkBattleHooks: { record: typeof recordLinkBattle; tournament?: (container: Container, battle: TeamBattleRow, result: LinkBattleResult) => Promise<void> } = { record: recordLinkBattle };

/** Fim da batalha: apaga a sala e registra o resultado. No empate, winners = Time 1 e losers = Time 2 (com draw). */
async function finishLinkBattle(container: Container, battle: TeamBattleRow, outcome: TrainerBattleOutcome | null): Promise<void> {
  await container.teamBattles.delete(battle.id);
  if (!outcome) return;
  const winner = outcome.type === "draw" ? "player" : outcome.winner;
  const ids = (side: "player" | "foe") => teamOf(battle.players, side).map((player) => player.userId);
  const result: LinkBattleResult = { winners: ids(winner), losers: ids(winner === "player" ? "foe" : "player"), draw: outcome.type === "draw", format: teamFormat(battle) };
  container.activity?.({ kind: "link-battle", format: FORMAT_TITLES[result.format], winners: result.winners, losers: result.losers, draw: result.draw });
  try {
    await linkBattleHooks.record(container, result, Object.fromEntries(battle.players.map((player) => [player.userId, player.name])));
  } catch (error) {
    container.logger?.warn("Falha ao registrar a batalha link", error);
  }
  try {
    await linkBattleHooks.tournament?.(container, battle, result);
  } catch (error) {
    container.logger?.warn("Falha ao registrar a partida do torneio", error);
  }
}

function duration(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return seconds + " s";
  return minutes + " min" + (seconds % 60 ? " " + (seconds % 60) + " s" : "");
}

/**
 * W.O.: quem já escolheu (ou espera o outro mandar alguém depois de um desmaio) cobra do lado parado há mais de
 * TURN_IDLE_MS; o parado desiste. O relógio de cada um fica salvo nos jogadores (waitingSince).
 */
export async function claimWalkover(container: Container, battle: TeamBattleRow, userId: string, now = Date.now()): Promise<TeamActionResult> {
  const engine = restoreTeamBattle(container, battle);
  const unchanged = (notice: string): TeamActionResult => ({ row: battle, battle: engine, changed: false, finished: false, notice });
  const me = battle.players.find((player) => player.userId === userId);
  if (!me) return unchanged("Você não está nessa batalha.");
  if (engine.view().awaiting === "finished") return unchanged("A batalha já acabou.");
  if (engine.requests(userId).length) return unchanged("Faça a sua escolha primeiro. Só quem já jogou pode cobrar W.O.");
  const pending = new Set(engine.requests().map((request) => request.trainer));
  const idle = battle.players
    .filter((player) => player.side !== me.side && pending.has(player.userId))
    .sort((a, b) => waitingSince(battle, a) - waitingSince(battle, b))[0];
  if (!idle) return unchanged("O outro time já escolheu. É só esperar o turno.");
  const left = TURN_IDLE_MS - (now - waitingSince(battle, idle));
  if (left > 0) return unchanged("⏱️ " + mention(idle.userId) + " ainda tem " + duration(left) + " para escolher. Depois disso, você pode cobrar o W.O.");
  const result = engine.forfeit(idle.userId);
  const players = battle.players.map((player): LinkPlayer => (player.userId === idle.userId ? { ...player, walkover: true } : player));
  const log = [...battle.log, "**" + idle.name + "** não jogou a tempo e perdeu por W.O.!"];
  const updated: TeamBattleRow = { ...battle, players, state: engine.serialize(), log, updatedAt: new Date(now) };
  await finishLinkBattle(container, updated, result.view.outcome);
  return { row: updated, battle: engine, changed: true, finished: true };
}
