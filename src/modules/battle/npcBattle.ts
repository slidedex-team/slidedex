import { expMultiplier } from "../events/service.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { gameOf, regionOf, saveIn } from "../../db/saves.js";
import type { BattleRow } from "../../db/schema.js";
import { BattleError, NpcBattle, type TrainerBattleView, type TrainerTurnResult, type TrainerView } from "../../domain/battle/index.js";
import { MULTI_PARTY_SIZE, type AnyBattleState, type FrontierFacility, type PyramidRules } from "../../domain/battle/state.js";
import { battleReport, type BattleReport } from "../../domain/battle/results.js";
import { adjustFriendship, isLeagueTrainerClass } from "../../domain/battle/friendship.js";
import type { BattleField, BattleView, BattlerId, BattlerView, FieldEvent } from "../../domain/battle/types.js";
import { isRubySapphire, type EditionId, type SpriteVersionGroup } from "../../domain/games.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { cryptoRng, lcgRng } from "../../domain/pokemon/rng.js";
import { createPokemon, movePp, withPersonality } from "../../domain/pokemon/create.js";
import { maxPp } from "../trainers/TrainerService.js";
import { NOTABLE_TRAINER } from "../activity/activity.js";
import { hoennTrainerEmojiName } from "../campaign/hoennPeople.js";
import { trainerEmojiName } from "../campaign/overworldEmojis.js";
import type { VisitingTrainer } from "../campaign/script.js";
import type { FrontierBattle } from "../campaign/emerald/frontier.js";
import type { HillBattle } from "../campaign/emerald/trainerHill.js";
import { frontierData, titleName } from "../campaign/emerald/frontierData.js";
import type { PartnerTrainer } from "../battle-render/trainer.js";
import type { TowerBattle, TowerMon } from "../campaign/trainerTower.js";
import {
  createTrainerParty,
  loadTrainerCatalog,
  prizeMoney,
  trainerLastMonLevel,
  type TrainerCatalog,
  type TrainerData,
  type TrainerSet,
  type TrainerVersionGroup,
} from "../../domain/trainers/index.js";
import { afterIntro, battleLines, viewSpecies, type TextContext } from "./battleText.js";
import { leveledUp, rememberLevelUps } from "../evolution/afterBattle.js";
import { highlightNames } from "../presentation/highlightNames.js";

/** Dados do bot guardados junto do estado do motor (o JSON do motor preserva campos extras). */
export interface NpcMeta {
  trainerId: string;
  versionGroup: TrainerVersionGroup;
  /** O conjunto do treinador, quando não é o do jogo da batalha (Ruby e Sapphire). */
  trainerSet?: TrainerSet;
  /** "Líder Brock" */
  name: string;
  pic: string | null;
  /** Fundo da cena (assets/battle/<vg>/backgrounds). */
  background: string;
  /** Mochila no começo, para descontar o que foi gasto. */
  startBag: Record<string, number>;
  /** Abertura ainda na tela (treinador de frente e as Poké Balls das equipes). */
  intro: boolean;
  /** Eventos do começo (quem cada lado mandou, habilidades de entrada), para animar a abertura. */
  introEvents?: FieldEvent[];
  playerName: string;
  /** trainerbattle_earlyrival: perder não tira dinheiro nem leva ao Centro Pokémon (o script segue). */
  early?: boolean;
  /** BATTLE_TYPE_TRAINER_TOWER: sem dinheiro nem Centro Pokémon; as falas de vitória e derrota de cada treinador. */
  tower?: { playerWon: string[]; playerLost: string[] };
  /** SPECIAL_BATTLE_SECRET_BASE: há EXP e prêmio, e os itens da equipe voltam como eram antes da batalha. */
  secretBase?: true;
  /** BATTLE_TYPE_FRONTIER: luta a equipe do desafio, que volta para o save da campanha, e dá para desistir. O prédio diz as regras. */
  frontier?: FrontierFacility;
  /** BATTLE_TYPE_TRAINER_HILL: a equipe e a mochila de verdade, sem EXP nem dinheiro, e dá para desistir. */
  hill?: true;
  /** gTrainerBattleOpponent_B (Emerald, BATTLE_TYPE_TWO_OPPONENTS). */
  trainer2?: { id: string; name: string; pic: string | null; trainerSet?: TrainerSet };
  /** gPartnerTrainerId (Emerald): o nome e o treinador de costas. */
  partner?: { name: string; back: PartnerTrainer };
}

/** BATTLE_TYPE_FRONTIER | BATTLE_TYPE_TRAINER_HILL: Fugir vira desistir, e quem aparece não entra na Pokédex. */
export const inFacility = (meta: Pick<NpcMeta, "frontier" | "hill">): boolean => Boolean(meta.frontier ?? meta.hill);

/** Contra dois treinadores, a Trainer Tower e o Battle Frontier juntam as falas; no Trainer Hill, sem ponto no fim, cada uma fica na sua linha. */
function facilitySpeeches(meta: Pick<NpcMeta, "hill">, speeches: string[]): string[] {
  const said = speeches.filter(Boolean);
  return meta.hill || !said.length ? said : [said.join(" ")];
}

/** "Líder Magma Maxie e Admin. Magma Tabitha" */
export function foeTitle(meta: Pick<NpcMeta, "name" | "trainer2">): string {
  return meta.trainer2 ? meta.name + " e " + meta.trainer2.name : meta.name;
}

/** "X quer batalhar!" / "X e Y querem batalhar!" (Gêmeas "Eli & Anne" são duas no nome). */
export function challengeText(meta: Pick<NpcMeta, "name" | "trainer2">): string {
  return foeTitle(meta) + (meta.trainer2 || meta.name.includes("&") ? " querem batalhar!" : " quer batalhar!");
}

/** Fotos de frente dos treinadores do oponente. */
export function foeFronts(meta: Pick<NpcMeta, "pic" | "trainer2">): { pic: string }[] {
  return [meta.pic, meta.trainer2?.pic].filter((pic): pic is string => Boolean(pic)).map((pic) => ({ pic }));
}

const META_KEY = "slidedex";
const WHITE_OUT_MULTIPLIERS = [2, 4, 6, 9, 12, 16, 20, 25, 30];

let catalog: Promise<TrainerCatalog> | undefined;

export function trainerCatalog(): Promise<TrainerCatalog> {
  catalog ??= loadTrainerCatalog();
  catalog.catch(() => (catalog = undefined));
  return catalog;
}

export function trainerVersionGroup(versionGroup: SpriteVersionGroup): TrainerVersionGroup {
  return versionGroup === "firered-leafgreen" ? "firered-leafgreen" : "emerald";
}

export function isNpcState(state: string): boolean {
  const parsed = JSON.parse(state) as { kind?: string; npc?: unknown };
  return parsed.kind === "trainer" && Boolean(parsed.npc);
}

export function npcMeta(state: string): NpcMeta {
  return (JSON.parse(state) as Record<string, NpcMeta>)[META_KEY]!;
}

/** O gRngValue em que a batalha terminou, para a campanha continuar dele. */
export function battleRng(state: string): { rng?: number } {
  const value = (JSON.parse(state) as { rng?: unknown }).rng;
  return typeof value === "number" ? { rng: value } : {};
}

/** gBattleResults (só no Emerald). */
export function reportOf(state: string): { report?: BattleReport } {
  const report = battleReport(JSON.parse(state) as AnyBattleState);
  return report ? { report } : {};
}

export function serializeNpc(battle: NpcBattle, meta: NpcMeta): string {
  const state = JSON.parse(battle.serialize()) as Record<string, unknown>;
  state[META_KEY] = meta;
  return JSON.stringify(state);
}

export function restoreNpc(container: Container, state: string): NpcBattle {
  return NpcBattle.restore(container.gameData, state);
}

/** Perda de dinheiro ao desmaiar todos (FRLG: nível mais alto x 4 x multiplicador das insígnias; Emerald: metade). */
export function whiteOutLoss(versionGroup: SpriteVersionGroup, money: number, party: PokemonInstance[], badges = 0): number {
  const topLevel = Math.max(1, ...party.map((member) => member.level));
  return versionGroup === "firered-leafgreen" ? Math.min(money, topLevel * 4 * WHITE_OUT_MULTIPLIERS[Math.min(badges, 8)]!) : Math.floor(money / 2);
}

/** STRINGID_PLAYERWHITEOUT e STRINGID_PLAYERWHITEOUT2 (Emerald): os mesmos contra selvagem e contra treinador. */
export const WHITE_OUT_TEXT = "Você não tem mais Pokémon em condição de lutar! Você apagou!";

export function whiteOutMoneyLine(loss: number): string {
  return "-# 💰 Você perdeu ₽" + loss.toLocaleString("pt-BR") + ".";
}

/** Fundo da cena conforme a classe e o lugar do treinador. */
export function backgroundFor(versionGroup: TrainerVersionGroup, trainer: TrainerData): string {
  const cls = trainer.trainerClass;
  const name = trainer.name.toLowerCase();
  if (versionGroup === "firered-leafgreen") {
    if (cls === "TRAINER_CLASS_LEADER") return "leader";
    if (cls === "TRAINER_CLASS_ELITE_FOUR" && ["lorelei", "bruno", "agatha", "lance"].includes(name)) return name;
    if (cls === "TRAINER_CLASS_CHAMPION") return "champion";
  } else {
    if (cls === "TRAINER_CLASS_LEADER") return "leader";
    if (cls === "TRAINER_CLASS_ELITE_FOUR" && ["sidney", "phoebe", "glacia", "drake"].includes(name)) return "stadium-" + name;
    if (cls === "TRAINER_CLASS_CHAMPION") return "stadium-wallace";
  }
  const place = trainer.locations[0]?.name ?? "";
  if (/gym/i.test(place)) return "gym";
  if (/cave|tunnel|mt\.|mt |moon|cavern|rock|victory road|seafloor|granite|meteor/i.test(place)) return "cave";
  return "grass";
}

function environmentFor(background: string): "grass" | "building" | "cave" {
  if (background === "grass") return "grass";
  if (background === "cave") return "cave";
  return "building";
}

/** Texto do treinador (intro/derrota) em uma linha, com {PLAYER} trocado pelo nome. */
export function trainerSpeech(text: string | undefined, playerName: string): string | null {
  if (!text) return null;
  return text
    // "{RIVAL}: Ei, …" (o nome de quem fala, no Campeão): a fala da batalha já é dele
    .replace(/^\{RIVAL\}:\s*/, "")
    .replace(/\{PLAYER\}/g, playerName)
    .replace(/\{RIVAL\}/g, RIVAL_NAME)
    .replace(/\{STR_VAR_\d\}/g, "")
    .replace(/\\[npl]|\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const RIVAL_NAME = "Blue";

/** Nome do treinador; o rival do FRLG tem o nome provisório "TERRY" no decomp e o jogo usa o nome escolhido (aqui, BLUE). */
export function trainerName(versionGroup: TrainerVersionGroup, trainer: TrainerData): string {
  const rival = versionGroup === "firered-leafgreen" && /^TRAINER_CLASS_(RIVAL_EARLY|RIVAL_LATE|CHAMPION)$/.test(trainer.trainerClass);
  return rival ? RIVAL_NAME : trainer.displayName;
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Procura um treinador pelo id (TRAINER_*) ou pelo nome; sem revanches quando houver o original. */
export async function findTrainers(versionGroup: TrainerVersionGroup, query: string): Promise<TrainerData[]> {
  const cat = await trainerCatalog();
  const exact = cat.trainer(versionGroup, query.toUpperCase()) ?? cat.trainer(versionGroup, "TRAINER_" + query.toUpperCase().replace(/[\s-]+/g, "_"));
  if (exact) return [exact];
  const wanted = normalize(query);
  const trainers = cat.version(versionGroup).trainers.filter((trainer) => trainer.party.length > 0);
  const name = (trainer: TrainerData) => trainerName(versionGroup, trainer);
  const named = trainers.filter((trainer) => normalize(name(trainer)) === wanted || normalize(cat.className(versionGroup, trainer) + name(trainer)) === wanted);
  const pool = named.length ? named : trainers.filter((trainer) => normalize(name(trainer)).includes(wanted));
  const originals = pool.filter((trainer) => !trainer.rematch || trainer.rematch.tier === 0);
  return (originals.length ? originals : pool).sort((a, b) => a.index - b.index);
}

// O rival escolhe o inicial com vantagem sobre o seu (Oak's Lab): Bulbasaur -> Charmander -> Squirtle -> Bulbasaur.
const RIVAL_STARTER: Record<number, string> = { 1: "CHARMANDER", 4: "SQUIRTLE", 7: "BULBASAUR" };

/**
 * Entre várias versões do mesmo treinador, prefere a primeira luta (sem _REMATCH_) e, no rival do FRLG,
 * a equipe que corresponde ao inicial do jogador (o Pokémon #1 dele).
 */
export async function pickTrainerVariant(container: Container, userId: string, trainers: TrainerData[]): Promise<TrainerData> {
  const first = trainers.filter((trainer) => !trainer.id.includes("_REMATCH"));
  const pool = first.length ? first : trainers;
  const starter = await container.pokemon.findByIndex(userId, 1);
  const base = starter ? Math.floor((starter.data.species - 1) / 3) * 3 + 1 : 0;
  const rival = starter && starter.data.species <= 9 ? RIVAL_STARTER[base] : undefined;
  return (rival && pool.find((trainer) => trainer.id.endsWith("_" + rival))) || pool[0]!;
}

export async function trainerTitle(versionGroup: TrainerVersionGroup, trainer: TrainerData): Promise<string> {
  const cat = await trainerCatalog();
  // TEAM ROCKET GRUNT: o "Grunt" é o nome do treinador; em português é o Recruta da Equipe Rocket, como no mapa
  if (trainer.trainerClass === "TRAINER_CLASS_TEAM_ROCKET" && trainer.displayName === "Grunt") return "Recruta da " + cat.className(versionGroup, trainer);
  return (cat.className(versionGroup, trainer) + " " + trainerName(versionGroup, trainer)).trim();
}

function placeholder(side: BattlerId): BattlerView {
  return {
    side: side === "foe" || side === "foe2" ? "foe" : "player",
    partyIndex: 0,
    species: 0,
    form: "normal",
    name: "",
    level: 1,
    gender: "genderless",
    shiny: false,
    types: [],
    hp: 0,
    maxHp: 1,
    status: null,
    statStages: { attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0, accuracy: 0, evasion: 0 },
    confused: false,
    experience: 0,
    moves: [],
  };
}

/** Espaço da barra de Poké Balls (null = vazio). */
type PartyBall = { hp: number; status: BattleView["player"]["status"] } | null;

/** Quando dois treinadores dividem o lado, cada um ocupa três espaços (gPlayerParty/gEnemyParty). */
function sideBalls(trainers: readonly TrainerView[], ball: (member: TrainerView["party"][number]) => PartyBall): PartyBall[] {
  if (trainers.length < 2) return trainers.flatMap((trainer) => trainer.party.map(ball));
  return trainers.flatMap((trainer) => Array.from({ length: MULTI_PARTY_SIZE }, (_, i) => (trainer.party[i] ? ball(trainer.party[i]) : null)));
}

export interface NpcCardInfo {
  meta: NpcMeta;
  /** Pergunta "vai trocar?" (awaiting shift). */
  shift: { name: string } | null;
  foeAbsent: boolean;
  playerAbsent: boolean;
  victory: boolean | null;
  /** Bolas das duas equipes (abertura). */
  playerBalls: PartyBall[];
  foeBalls: PartyBall[];
  /** Batalha dupla: a visão do motor e a posição do jogador que está escolhendo (view.player é o Pokémon dela). */
  double: NpcDoubleInfo | null;
}

export interface NpcDoubleInfo {
  view: TrainerBattleView;
  acting: BattlerId | null;
  /** O 1º Pokémon já escolheu e o 2º pode voltar para mudar a escolha (botão B do jogo). */
  canUndo: boolean;
  /** Os Pokémon do jogador caíram e o parceiro luta sozinho: só resta ver o próximo turno. */
  watching: boolean;
}

/** Posição do jogador que precisa escolher agora (ação ou troca); na dupla, a da esquerda primeiro. */
export function actingPosition(view: TrainerBattleView, userId: string): BattlerId | null {
  return view.requests.find((request) => request.trainer === userId)?.position ?? null;
}

/** A batalha contra NPC (simples) vista como a batalha selvagem, para reaproveitar as telas. */
export function npcBattleView(battle: NpcBattle, state: string): { view: BattleView; info: NpcCardInfo } {
  const tv = battle.view();
  const meta = npcMeta(state);
  const me = tv.trainers.find((trainer) => trainer.side === "player")!;
  const partner = tv.trainers.find((trainer) => trainer.id === tv.npc?.partner);
  const party = me.party.map((member) => ({
    partyIndex: member.partyIndex,
    species: member.species ?? 0,
    name: member.name ?? "?",
    level: member.level ?? 1,
    hp: member.hp ?? 0,
    maxHp: member.maxHp ?? 1,
    status: member.status,
    active: member.active,
    fainted: member.fainted,
  }));
  const learning = tv.npc?.pendingMove;
  const learner = learning && learning.partyIndex >= MULTI_PARTY_SIZE ? partner?.party[learning.partyIndex - MULTI_PARTY_SIZE]?.name : undefined;
  const acting = tv.format !== "single" ? actingPosition(tv, me.id) : null;
  const shown = acting ?? "player";
  const player = tv.positions[shown] ? ({ ...tv.positions[shown], side: "player" } as BattlerView) : placeholder("player");
  const foeView = tv.positions.foe ? ({ ...tv.positions.foe, side: "foe" } as BattlerView) : placeholder("foe");
  const view: BattleView = {
    turn: tv.turn,
    player,
    foe: foeView,
    party,
    weather: tv.weather,
    bag: me.bag ?? {},
    awaiting: tv.awaiting === "shift" ? "switch" : (tv.awaiting as BattleView["awaiting"]),
    ...(tv.npc?.pyramid ? { battleBag: tv.npc.pyramid.open ? ("open" as const) : ("50" as const) } : {}),
    ...(learning ? { pendingMoveLearn: { ...learning, ...(learner ? { name: learner } : {}) } } : {}),
  };
  return {
    view,
    info: {
      meta,
      shift: tv.npc?.shift ? { name: tv.npc.shift.name } : null,
      foeAbsent: !tv.positions.foe || tv.positions.foe.hp <= 0,
      playerAbsent: !tv.positions.player || tv.positions.player.hp <= 0,
      victory: tv.npc?.result ? tv.npc.result.victory : null,
      playerBalls: sideBalls(tv.trainers.filter((trainer) => trainer.side === "player"), (member) => ({ hp: member.hp ?? 0, status: member.status })),
      foeBalls: sideBalls(tv.trainers.filter((trainer) => trainer.side === "foe"), (member) => ({ hp: member.fainted ? 0 : 1, status: member.status })),
      double:
        tv.format !== "single"
          ? { view: tv, acting, canUndo: acting === "player2" && tv.awaiting === "action" && (JSON.parse(state) as { choices?: Record<string, unknown> }).choices?.player !== undefined, watching: tv.awaiting === "action" && !acting }
          : null,
    },
  };
}

/** opening: os eventos são os da abertura (sText_InGamePartnerSentOutZGoN diz o nome do parceiro; depois, só "Vai! X!"). */
export function npcTextContext(view: TrainerBattleView, meta: NpcMeta, opening = false): TextContext {
  const me = view.trainers.find((trainer) => trainer.side === "player");
  const partner = view.trainers.find((trainer) => trainer.id === view.npc?.partner);
  const partyNames = (me?.party ?? []).map((member) => member.name ?? "");
  if (partner) for (const member of partner.party) partyNames[MULTI_PARTY_SIZE + member.partyIndex] = member.name ?? "";
  const names: Partial<Record<BattlerId, string>> = {};
  const suffix: Partial<Record<BattlerId, string>> = { foe: " inimigo", foe2: " inimigo" };
  for (const position of ["player", "player2", "foe", "foe2"] as const) {
    const mon = view.positions[position];
    if (mon) names[position] = mon.name + (suffix[position] ?? "");
  }
  return {
    playerName: names.player ?? "",
    foeName: names.foe ?? "",
    partyNames,
    field: {
      names,
      trainers: { foe: meta.name, foe2: meta.trainer2?.name ?? meta.name, ...(opening && meta.partner ? { player2: meta.partner.name } : {}) },
      ...(meta.trainer2 ? { foeSpeaker: meta.name } : {}),
      trainerNames: me ? { [me.id]: meta.playerName } : {},
      suffix,
    },
    species: viewSpecies(view),
    trainerEmojis: npcTrainerEmojis(meta),
  };
}

/** O emoji do treinador (o sprite dele no mapa) pelo nome, para o registro e os textos da batalha. */
export function npcTrainerEmojis(meta: Pick<NpcMeta, "name" | "pic" | "trainer2"> & Partial<Pick<NpcMeta, "versionGroup">>): Record<string, string> {
  const emojis: Record<string, string> = {};
  for (const trainer of [meta, meta.trainer2]) {
    const emoji = trainer && (meta.versionGroup === "emerald" ? hoennTrainerEmojiName : trainerEmojiName)(trainer.pic);
    if (emoji) emojis[trainer.name] = emoji;
  }
  return emojis;
}

export type NpcCommand =
  | { kind: "move"; index: number; target?: BattlerId }
  | { kind: "switch"; partyIndex: number }
  | { kind: "send"; partyIndex: number }
  | { kind: "noshift" }
  | { kind: "undo" }
  | { kind: "watch" }
  | { kind: "item"; item: string; partyIndex?: number; moveIndex?: number }
  | { kind: "run" }
  | { kind: "learn"; slot: number | null }
  | { kind: "forfeit" };

/** Parceiro do jogo (BATTLE_TYPE_INGAME_PARTNER). */
export interface NpcPartner {
  id: string;
  name: string;
  /** Treinador de costas (assets/battle/emerald/trainers). */
  back: string;
  party: PokemonInstance[];
}

/** STEVEN_OTID (battle_tower.c:2957) */
const STEVEN_OT_ID = 61226;

/** sStevenMons (battle_tower.c:772). EVs na ordem HP, Ataque, Defesa, Velocidade, Ataque Especial, Defesa Especial. */
const STEVEN_MONS = [
  { species: 375, level: 42, evs: [0, 252, 252, 0, 6, 0], moves: ["light-screen", "psychic", "reflect", "metal-claw"] },
  { species: 227, level: 43, evs: [252, 0, 0, 0, 6, 252], moves: ["toxic", "aerial-ace", "protect", "steel-wing"] },
  { species: 306, level: 44, evs: [0, 252, 0, 0, 252, 6], moves: ["thunder", "protect", "solar-beam", "dragon-claw"] },
] as const;

/**
 * FillPartnerParty(TRAINER_STEVEN_PARTNER): o parceiro do Centro Espacial de Mossdeep. Sem o BUGFIX, a personalidade é o
 * índice do Pokémon (0, 1 e 2), então as naturezas saem Hardy, Lonely e Brave, e não as da tabela.
 */
export function stevenPartner(container: Container): NpcPartner {
  const party = STEVEN_MONS.map((entry, index) =>
    towerPokemon(
      container,
      { species: entry.species, heldItem: null, moves: [...entry.moves], evs: [...entry.evs], ivs: [31, 31, 31, 31, 31, 31], abilityNum: index & 1, personality: index, otId: STEVEN_OT_ID, nickname: "", friendship: container.gameData.species(entry.species)!.baseFriendship },
      entry.level,
      "emerald",
    ),
  );
  return { id: "TRAINER_STEVEN_PARTNER", name: "Steven", back: "steven", party };
}

/**
 * Começa a batalha contra um treinador do jogo. No Emerald, trainer2 é o segundo treinador que viu o jogador
 * (gTrainerBattleOpponent_B) e partner o Steven; com ele, members são os Pokémon escolhidos (até três), na ordem.
 */
export async function startNpcBattle(
  container: Container,
  input: { trainer2?: TrainerData; partner?: NpcPartner; members?: number[]; userId: string; playerName: string; guildId: string; channelId: string; versionGroup: SpriteVersionGroup; /** a versão do save */ edition?: EditionId | undefined; trainer: TrainerData; title?: string; early?: boolean; /** gRngValue do jogador: a equipe e a batalha saem dele */ seed?: number; /** OPTION: "set" não pergunta se quer trocar */ battleStyle?: "shift" | "set"; /** de onde a batalha começou: o terreno (efeitos) e o fundo do mapa */ field?: BattleField; /** GetCurrentRegionMapSectionId: o lugar da batalha (amizade) */ location?: string },
): Promise<{ error: string } | { row: BattleRow }> {
  const vg = trainerVersionGroup(input.versionGroup);
  const { trainer, trainer2, partner } = input;
  const able = (await container.game.party(input.userId)).filter((member) => !member.data.isEgg);
  const chosen = input.members?.flatMap((id) => able.find((member) => member.id === id) ?? []) ?? able;
  const owned = partner ? chosen.slice(0, MULTI_PARTY_SIZE) : chosen;
  if (!owned.length) return { error: "Você não tem Pokémon na equipe." };
  const double = trainer.doubleBattle || Boolean(trainer2);
  // Os scripts de treinador de dupla (trainerbattle_double) recusam quem só tem um Pokémon em condição de lutar.
  if (double && !partner && owned.filter((member) => (member.data.hp ?? 1) > 0).length < 2) {
    return { error: "Para uma batalha dupla você precisa de pelo menos 2 Pokémon em condição de lutar." };
  }
  const player = (await container.trainers.find(input.userId))!;
  const bag = await container.bag.get(input.userId);
  const cat = await trainerCatalog();
  const title = input.title ?? (await trainerTitle(vg, trainer));
  const rng = input.seed === undefined ? undefined : lcgRng(input.seed);
  const learnset = (entry: TrainerData) => ({ learnset: cat.setOf(vg, entry) });
  const ownSet = (entry: TrainerData) => (cat.setOf(vg, entry) === vg ? {} : { trainerSet: cat.setOf(vg, entry) });
  const party = createTrainerParty(container.gameData, trainer, vg, learnset(trainer), rng ?? cryptoRng);
  const second = trainer2 && { id: trainer2.id, name: await trainerTitle(vg, trainer2), pic: trainer2.picFile, party: createTrainerParty(container.gameData, trainer2, vg, learnset(trainer2), rng ?? cryptoRng) };
  // GetTrainerMoneyToGive: contra dois treinadores, a soma dos dois, cada um sem o dobro da dupla
  const prizeOf = (entry: TrainerData) => prizeMoney(entry, trainerLastMonLevel(entry), vg, { doubleBattle: entry.doubleBattle, twoOpponents: Boolean(trainer2) });
  // GetBattleTerrainOverride: Líder e Campeão têm fundo próprio; o resto usa o do mapa (Ginásio, Elite Four) ou o do chão
  const byClass = backgroundFor(vg, trainer);
  const own = trainer.trainerClass === "TRAINER_CLASS_LEADER" || trainer.trainerClass === "TRAINER_CLASS_CHAMPION";
  const background = input.field && !own ? input.field.background : byClass;
  const playerParty = owned.map((member) => ({ ...member.data }));
  // BattleIntroGetMonsData (battle_main.c:711-713): FRIENDSHIP_EVENT_LEAGUE_BATTLE para a equipe toda ao começar
  if (isLeagueTrainerClass(trainer.trainerClass)) for (const mon of playerParty) adjustFriendship(container.gameData, mon, "league-battle", input.location);
  const { battle, result } = NpcBattle.create(container.gameData, {
    format: double ? "double" : "single",
    ...(second && trainer2 ? { trainer2: { id: second.id, name: second.name, party: second.party, aiFlags: trainer2.aiFlags } } : {}),
    ...(partner ? { partner: { id: partner.id, name: partner.name, party: partner.party } } : {}),
    player: { id: input.userId, name: input.playerName, party: playerParty, bag, otId: container.game.otId(player), ...(container.campaigns ? { badges: await container.campaigns.badges(input.userId) } : {}) },
    trainer: { id: trainer.id, name: title, party, aiFlags: trainer.aiFlags, items: trainer.items },
    versionGroup: vg,
    ...(isRubySapphire(input.edition) ? { rubySapphire: true } : {}),
    environment: input.field?.environment ?? environmentFor(background),
    ...(input.field?.weather ? { weather: input.field.weather } : {}),
    prizeMoney: prizeOf(trainer) + (trainer2 ? prizeOf(trainer2) : 0),
    ...(input.battleStyle ? { battleStyle: input.battleStyle } : {}),
    ...(rng ? { seed: rng.state } : {}),
    expBonus: expMultiplier(),
    ...(input.location ? { location: input.location } : {}),
  });
  const meta: NpcMeta = { trainerId: trainer.id, versionGroup: vg, name: title, pic: trainer.picFile, background, startBag: bag, intro: true, playerName: input.playerName, introEvents: result.events as FieldEvent[],
    ...ownSet(trainer),
    ...(second && trainer2 ? { trainer2: { id: second.id, name: second.name, pic: second.pic, ...ownSet(trainer2) } } : {}),
    ...(partner ? { partner: { name: partner.name, back: partner.back } } : {}),
    ...(input.early ? { early: true } : {}),
  };
  // cada um diz a sua ao chegar perto (ShowTrainerIntroSpeech); no Centro Espacial a conversa já foi no script
  const intros = partner ? [] : [trainer, trainer2].map((entry) => entry && trainerSpeech(cat.text(vg, entry, "intro"), input.playerName));
  const log = [...intros.flatMap((intro) => (intro ? ["*“" + highlightNames(container, intro) + "”*"] : [])), ...battleLines(container, result.events as FieldEvent[], npcTextContext(result.view, meta, true))];
  const row: BattleRow = {
    userId: input.userId,
    guildId: input.guildId,
    channelId: input.channelId,
    messageId: null,
    partyIds: owned.map((member) => member.id),
    state: serializeNpc(battle, meta),
    log,
    updatedAt: new Date(),
  };
  await container.battles.save(row);
  return { row };
}

/** CreateBattleTowerMon: espécie, nível, golpes, item, amizade, EVs, IVs, habilidade, personalidade e OT do andar. */
export function towerPokemon(container: Container, mon: TowerMon, level: number, versionGroup: SpriteVersionGroup = "firered-leafgreen"): PokemonInstance {
  const species = container.gameData.species(mon.species);
  if (!species) throw new Error("Trainer Tower: espécie #" + mon.species + " não existe nos dados da Gen 3.");
  const created = withPersonality(createPokemon(container.gameData, { species: mon.species, level, versionGroup, otId: mon.otId, shiny: "personality" }), species, mon.personality >>> 0);
  const [hp = 0, attack = 0, defense = 0, speed = 0, spAttack = 0, spDefense = 0] = mon.evs;
  const [ivHp = 0, ivAttack = 0, ivDefense = 0, ivSpeed = 0, ivSpAttack = 0, ivSpDefense = 0] = mon.ivs;
  const otId = mon.otId >>> 0;
  const personality = mon.personality >>> 0;
  const shinyValue = (otId >>> 16) ^ (otId & 0xffff) ^ (personality >>> 16) ^ (personality & 0xffff);
  return {
    ...created,
    otId,
    shiny: shinyValue < 8,
    ivs: { hp: ivHp, attack: ivAttack, defense: ivDefense, speed: ivSpeed, spAttack: ivSpAttack, spDefense: ivSpDefense },
    evs: { hp, attack, defense, speed, spAttack, spDefense },
    abilitySlot: species.abilities.length > 1 && mon.abilityNum ? 1 : 0,
    moves: mon.moves.slice(0, 4).map((move, index) => {
      const pp = movePp(container.gameData, move);
      const ppUps = mon.ppUps?.[index] ?? 0;
      return { move, pp: pp + Math.floor((pp * ppUps) / 5), ppUps };
    }),
    heldItem: mon.heldItem,
    friendship: mon.friendship,
  };
}

/** DoTrainerTowerBattle: a batalha do andar, com a equipe no nível mais alto da equipe do jogador e o fundo de link. */
export async function startTowerBattle(
  container: Container,
  input: { userId: string; playerName: string; guildId: string; channelId: string; battle: TowerBattle; seed?: number; battleStyle?: "shift" | "set" },
): Promise<{ error: string } | { row: BattleRow }> {
  const { battle: tower } = input;
  const owned = (await container.game.party(input.userId)).filter((member) => !member.data.isEgg);
  if (!owned.length) return { error: "Você não tem Pokémon na equipe." };
  if (tower.double && owned.filter((member) => (member.data.hp ?? 1) > 0).length < 2) return { error: "Para uma batalha dupla você precisa de pelo menos 2 Pokémon em condição de lutar." };
  const player = (await container.trainers.find(input.userId))!;
  const bag = await container.bag.get(input.userId);
  const cat = await trainerCatalog();
  const className = cat.className("firered-leafgreen", { trainerClass: tower.trainer.trainerClass, className: "" } as TrainerData);
  const title = (className + " " + titleName(tower.trainer.name)).trim();
  const party = tower.mons.map((mon) => towerPokemon(container, mon, tower.level));
  const rng = input.seed === undefined ? undefined : lcgRng(input.seed);
  const background = "link";
  const { battle, result } = NpcBattle.create(container.gameData, {
    format: tower.double ? "double" : "single",
    player: { id: input.userId, name: input.playerName, party: owned.map((member) => member.data), bag, otId: container.game.otId(player), ...(container.campaigns ? { badges: await container.campaigns.badges(input.userId) } : {}) },
    // BattleAI_SetupAIData: na Trainer Tower a IA é CHECK_BAD_MOVE | TRY_TO_FAINT | CHECK_VIABILITY e não usa itens
    trainer: { id: "TRAINER_TOWER", name: title, party, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"], items: [] },
    versionGroup: "firered-leafgreen",
    environment: environmentFor(background),
    prizeMoney: 0,
    trainerTower: true,
    ...(input.battleStyle ? { battleStyle: input.battleStyle } : {}),
    ...(rng ? { seed: rng.state } : {}),
  });
  const meta: NpcMeta = { trainerId: "TRAINER_TOWER", versionGroup: "firered-leafgreen", name: title, pic: tower.trainer.pic, background, startBag: bag, intro: true, playerName: input.playerName, introEvents: result.events as FieldEvent[], tower: { playerWon: tower.playerWon, playerLost: tower.playerLost } };
  const log = battleLines(container, result.events as FieldEvent[], npcTextContext(result.view, meta));
  const row: BattleRow = { userId: input.userId, guildId: input.guildId, channelId: input.channelId, messageId: null, partyIds: owned.map((member) => member.id), state: serializeNpc(battle, meta), log, updatedAt: new Date() };
  await container.battles.save(row);
  return { row };
}

/**
 * StartSpecialBattle (VAR_0x8004 = 2): o treinador do e-Reader de Seven Island. Ele traz os 3 primeiros Pokémon da
 * equipe (CreateBattleTowerMon: cheios de PS e PP, sem status) e o jogador luta com os 3 que escolheu; nada de EXP,
 * dinheiro nem item gasto, como na Trainer Tower.
 */
export async function startEReaderBattle(
  container: Container,
  input: { userId: string; playerName: string; guildId: string; channelId: string; visitor: VisitingTrainer; partyIds: number[]; seed?: number; battleStyle?: "shift" | "set" },
): Promise<{ error: string } | { row: BattleRow }> {
  const { visitor } = input;
  const party = await container.game.party(input.userId);
  const chosen = input.partyIds.map((id) => party.find((owned) => owned.id === id && !owned.data.isEgg)).filter((owned) => owned !== undefined);
  if (!chosen.length) return { error: "Escolha os Pokémon da batalha de novo." };
  const foes = (await container.pokemon.party(saveIn(visitor.userId, regionOf(input.userId)))).filter((owned) => !owned.data.isEgg).slice(0, 3);
  if (!foes.length) return { error: visitor.name + " não está mais com a equipe aqui." };
  const player = (await container.trainers.find(input.userId))!;
  const bag = await container.bag.get(input.userId);
  const foeParty = foes.map((owned) => ({
    ...owned.data,
    hp: null,
    status: null,
    moves: owned.data.moves.map((slot) => ({ ...slot, pp: maxPp(container.gameData, slot.move, slot.ppUps ?? 0) })),
  }));
  const rng = input.seed === undefined ? undefined : lcgRng(input.seed);
  const versionGroup = gameOf(input.userId);
  const emerald = versionGroup === "emerald";
  // battle_bg.c: no Emerald a batalha do e-Reader usa o fundo do Battle Frontier
  const background = "link";
  const visitorClass = emerald ? frontierData().classes[visitor.facilityClass ?? ""] : undefined;
  const name = visitorClass ? (await trainerCatalog()).className(versionGroup, { trainerClass: visitorClass.trainerClass, className: "" } as TrainerData) + " " + visitor.name : visitor.name;
  const { battle, result } = NpcBattle.create(container.gameData, {
    format: "single",
    player: { id: input.userId, name: input.playerName, party: chosen.map((owned) => owned.data), bag, otId: container.game.otId(player), ...(container.campaigns ? { badges: await container.campaigns.badges(input.userId) } : {}) },
    trainer: { id: "EREADER", name, party: foeParty, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"], items: [] },
    versionGroup,
    environment: environmentFor(background),
    prizeMoney: 0,
    trainerTower: true,
    eReader: true,
    ...(input.battleStyle ? { battleStyle: input.battleStyle } : {}),
    ...(rng ? { seed: rng.state } : {}),
  });
  const meta: NpcMeta = { trainerId: "EREADER", versionGroup, name, pic: emerald ? (visitorClass?.pic ?? null) : visitor.female ? "leaf" : "red", background, startBag: bag, intro: true, playerName: input.playerName, introEvents: result.events as FieldEvent[], tower: { playerWon: [visitor.won.replace(/\\n/g, " ")], playerLost: [visitor.lost.replace(/\\n/g, " ")] } };
  const log = battleLines(container, result.events as FieldEvent[], npcTextContext(result.view, meta));
  const row: BattleRow = { userId: input.userId, guildId: input.guildId, channelId: input.channelId, messageId: null, partyIds: chosen.map((owned) => owned.id), state: serializeNpc(battle, meta), log, updatedAt: new Date() };
  await container.battles.save(row);
  return { row };
}

/** sSecretBaseFacilityClasses: a classe e a foto do dono da base (GetSecretBaseTrainerClass), pelo jeito dele (0 a 9). */
const SECRET_BASE_CLASSES = [
  ["YOUNGSTER", "youngster"], ["BUG_CATCHER", "bug-catcher"], ["RICH_BOY", "rich-boy"], ["CAMPER", "camper"], ["COOLTRAINER", "cooltrainer-m"],
  ["LASS", "lass"], ["SCHOOL_KID", "school-kid-f"], ["LADY", "lady"], ["PICNICKER", "picnicker"], ["COOLTRAINER", "cooltrainer-f"],
] as const;

/**
 * CreateSecretBaseEnemyParty: a equipe do dono (com IVs 15, sem ser shiny e cheia de PS e PP). O jogo guarda os EVs dele
 * depois de calcular os atributos e não os recalcula, então eles não contam.
 */
function secretBaseParty(container: Container, party: readonly PokemonInstance[]): PokemonInstance[] {
  const data = container.gameData;
  return party.filter((mon) => !mon.isEgg).map((mon) => ({
    ...withPersonality(createPokemon(data, { species: mon.species, level: mon.level, versionGroup: "emerald", otId: 0, shiny: false, fixedIv: 15, heldItem: mon.heldItem ?? null }), data.species(mon.species)!, (mon.personality ?? 0) >>> 0),
    moves: mon.moves.map(({ move }) => ({ move, pp: movePp(data, move), ppUps: 0 })),
  }));
}

/** DoSpecialTrainerBattle com SPECIAL_BATTLE_SECRET_BASE: o dono da base, com a equipe que ele tem em Hoenn. */
export async function startSecretBaseBattle(
  container: Container,
  input: { userId: string; playerName: string; guildId: string; channelId: string; owner: { userId: string; name: string; type: number }; defeat: string; seed?: number; battleStyle?: "shift" | "set"; field: BattleField; location?: string },
): Promise<{ error: string } | { row: BattleRow }> {
  const { owner, field } = input;
  const owned = (await container.game.party(input.userId)).filter((member) => !member.data.isEgg);
  if (!owned.length) return { error: "Você não tem Pokémon na equipe." };
  const foes = secretBaseParty(container, (await container.pokemon.party(saveIn(owner.userId, "hoenn"))).map((member) => member.data));
  if (!foes.length) return { error: owner.name + " não está mais com a equipe aqui." };
  const player = (await container.trainers.find(input.userId))!;
  const bag = await container.bag.get(input.userId);
  const [trainerClass, pic] = SECRET_BASE_CLASSES[owner.type] ?? SECRET_BASE_CLASSES[0];
  const title = (await trainerCatalog()).className("emerald", { trainerClass: "TRAINER_CLASS_" + trainerClass, className: "" } as TrainerData) + " " + owner.name;
  const rng = input.seed === undefined ? undefined : lcgRng(input.seed);
  const { battle, result } = NpcBattle.create(container.gameData, {
    format: "single",
    player: { id: input.userId, name: input.playerName, party: owned.map((member) => member.data), bag, otId: container.game.otId(player), ...(container.campaigns ? { badges: await container.campaigns.badges(input.userId) } : {}) },
    trainer: { id: "TRAINER_SECRET_BASE", name: title, party: foes, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"], items: [] },
    versionGroup: "emerald",
    environment: field.environment,
    // GetTrainerMoneyToGive: 20 x o nível do primeiro Pokémon do dono
    prizeMoney: 20 * foes[0]!.level,
    secretBase: true,
    expBonus: expMultiplier(),
    ...(input.battleStyle ? { battleStyle: input.battleStyle } : {}),
    ...(rng ? { seed: rng.state } : {}),
    ...(input.location ? { location: input.location } : {}),
  });
  const meta: NpcMeta = { trainerId: "TRAINER_SECRET_BASE", versionGroup: "emerald", name: title, pic, background: field.background, startBag: bag, intro: true, playerName: input.playerName, introEvents: result.events as FieldEvent[], tower: { playerWon: [input.defeat], playerLost: [] }, secretBase: true };
  const log = battleLines(container, result.events as FieldEvent[], npcTextContext(result.view, meta));
  const row: BattleRow = { userId: input.userId, guildId: input.guildId, channelId: input.channelId, messageId: null, partyIds: owned.map((member) => member.id), state: serializeNpc(battle, meta), log, updatedAt: new Date() };
  await container.battles.save(row);
  return { row };
}

/** CreateBattleTowerMon_HandleLevel: o Pokémon de outro jogador vem com o apelido e, no nível 50, com o nível que tem. */
const facilityPokemon = (container: Container, mon: TowerMon, level: number): PokemonInstance => ({ ...towerPokemon(container, mon, mon.level ?? level, "emerald"), nickname: mon.nickname || null });

/** Os adversários do Battle Frontier e do Trainer Hill, com o nome da classe e a equipe no nível do desafio. */
async function facilityFoes(container: Container, battle: HillBattle, id: string) {
  const versionGroup = "emerald";
  const cat = await trainerCatalog();
  return battle.foes.map((foe, index) => {
    const brain = foe.brain ? cat.trainer(versionGroup, foe.brain) : undefined;
    const data = brain ?? ({ trainerClass: foe.trainerClass, className: "" } as TrainerData);
    return {
      id: foe.brain ?? (index ? id + "_2" : id),
      name: (cat.className(versionGroup, data) + " " + titleName(foe.name)).trim(),
      pic: brain?.picFile ?? foe.pic,
      party: foe.party.map((mon) => facilityPokemon(container, mon, battle.level)),
      // BattleAI_SetupFlags: aqui a IA é sempre esta (menos na Factory), e ninguém tem itens
      aiFlags: battle.aiFlags ?? ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"],
    };
  });
}

/** BATTLE_TYPE_TRAINER_HILL: a equipe e a mochila do jogador contra um treinador do andar, ou os dois juntos. */
export async function startHillBattle(
  container: Container,
  input: { userId: string; playerName: string; guildId: string; channelId: string; battle: HillBattle; seed?: number; battleStyle?: "shift" | "set"; field: BattleField; location?: string },
): Promise<{ error: string } | { row: BattleRow }> {
  const { battle: hill, field } = input;
  const owned = (await container.game.party(input.userId)).filter((member) => !member.data.isEgg);
  const [first, second] = await facilityFoes(container, hill, "TRAINER_HILL");
  if (!owned.length || !first) return { error: "Você não tem Pokémon na equipe." };
  const player = (await container.trainers.find(input.userId))!;
  const bag = await container.bag.get(input.userId);
  const { battle, result } = NpcBattle.create(container.gameData, {
    format: second ? "double" : "single",
    player: { id: input.userId, name: input.playerName, party: owned.map((member) => member.data), bag, otId: container.game.otId(player), ...(container.campaigns ? { badges: await container.campaigns.badges(input.userId) } : {}) },
    trainer: { ...first, items: [] },
    ...(second ? { trainer2: second } : {}),
    versionGroup: "emerald",
    environment: field.environment,
    prizeMoney: 0,
    trainerTower: true,
    ...(input.battleStyle ? { battleStyle: input.battleStyle } : {}),
    ...(input.seed === undefined ? {} : { seed: lcgRng(input.seed).state }),
    ...(input.location ? { location: input.location } : {}),
  });
  const meta: NpcMeta = {
    trainerId: first.id,
    versionGroup: "emerald",
    name: first.name,
    pic: first.pic,
    background: field.background,
    startBag: bag,
    intro: true,
    playerName: input.playerName,
    introEvents: result.events as FieldEvent[],
    tower: { playerWon: hill.playerWon, playerLost: hill.playerLost },
    hill: true,
    ...(second ? { trainer2: { id: second.id, name: second.name, pic: second.pic } } : {}),
  };
  const log = battleLines(container, result.events as FieldEvent[], npcTextContext(result.view, meta));
  const row: BattleRow = { userId: input.userId, guildId: input.guildId, channelId: input.channelId, messageId: null, partyIds: owned.map((member) => member.id), state: serializeNpc(battle, meta), log, updatedAt: new Date() };
  await container.battles.save(row);
  return { row };
}

/** DoSpecialTrainerBattle: a batalha do Battle Frontier, com a equipe do desafio e a do adversário já sorteada. */
export async function startFrontierBattle(
  container: Container,
  input: { userId: string; playerName: string; guildId: string; channelId: string; battle: FrontierBattle; team: PokemonInstance[]; /** a Battle Bag da Battle Pyramid */ bag?: Record<string, number>; pyramid?: PyramidRules; seed?: number },
): Promise<{ error: string } | { row: BattleRow }> {
  const { battle: frontier, team } = input;
  if (!team.length) return { error: "Os Pokémon do desafio não estão mais com você." };
  const versionGroup = "emerald";
  const player = (await container.trainers.find(input.userId))!;
  const cat = await trainerCatalog();
  const [first, second] = await facilityFoes(container, frontier, "FRONTIER");
  if (!first) return { error: "O adversário não apareceu." };
  const partner = frontier.partner && {
    id: "FRONTIER_PARTNER",
    name: (cat.className(versionGroup, { trainerClass: frontier.partner.trainerClass, className: "" } as TrainerData) + " " + titleName(frontier.partner.name)).trim(),
    party: frontier.partner.party.map((mon) => facilityPokemon(container, mon, frontier.level)),
  };
  // DrawMainBattleBackground: BATTLE_TYPE_FRONTIER é o prédio com a paleta do Battle Frontier, sem olhar o mapa
  const background = "link";
  const { battle, result } = NpcBattle.create(container.gameData, {
    format: frontier.double || second ? "double" : "single",
    // ShouldGetStatBadgeBoost e IsMonDisobedient: as insígnias não contam, e todos obedecem
    player: { id: input.userId, name: input.playerName, party: team.map((mon) => ({ ...mon })), bag: input.bag ?? {}, otId: container.game.otId(player) },
    trainer: { ...first, items: [] },
    ...(second ? { trainer2: second } : {}),
    ...(partner ? { partner } : {}),
    versionGroup,
    environment: environmentFor(background),
    prizeMoney: 0,
    frontier: frontier.facility,
    ...(input.pyramid ? { pyramid: input.pyramid } : {}),
    ...(input.seed === undefined ? {} : { seed: lcgRng(input.seed).state }),
  });
  const meta: NpcMeta = {
    trainerId: first.id,
    versionGroup,
    name: first.name,
    pic: first.pic,
    background,
    startBag: input.bag ?? {},
    intro: true,
    playerName: input.playerName,
    introEvents: result.events as FieldEvent[],
    tower: { playerWon: frontier.playerWon, playerLost: frontier.playerLost },
    frontier: frontier.facility,
    ...(second ? { trainer2: { id: second.id, name: second.name, pic: second.pic } } : {}),
    ...(partner ? { partner: { name: partner.name, back: { front: frontier.partner!.pic! } } } : {}),
  };
  const log = battleLines(container, result.events as FieldEvent[], npcTextContext(result.view, meta));
  const row: BattleRow = { userId: input.userId, guildId: input.guildId, channelId: input.channelId, messageId: null, partyIds: [], state: serializeNpc(battle, meta), log, updatedAt: new Date() };
  await container.battles.save(row);
  return { row };
}

/** Tira a abertura da tela. */
export async function dismissIntro(container: Container, row: BattleRow): Promise<BattleRow> {
  const meta = npcMeta(row.state);
  if (!meta.intro) return row;
  const { introEvents: _, ...rest } = meta;
  const updated = { ...row, state: serializeNpc(restoreNpc(container, row.state), { ...rest, intro: false }), log: afterIntro(row.log), updatedAt: new Date() };
  await container.battles.save(updated);
  return updated;
}

export interface NpcActionResult {
  /** null = a ação não valia (o estado não mudou). */
  row: BattleRow | null;
  battle: NpcBattle;
  state: string;
  log: string[];
  finished: boolean;
  /** Eventos do turno (para a animação). */
  events: FieldEvent[];
}

export async function npcAction(container: Container, row: BattleRow, command: NpcCommand): Promise<NpcActionResult> {
  const { introEvents: _, ...kept } = npcMeta(row.state);
  const meta = { ...kept, intro: false };
  const battle = restoreNpc(container, row.state);
  const before = battle.view();
  const userId = row.userId;
  const position = actingPosition(before, userId) ?? "player";
  let result: TrainerTurnResult;
  try {
    switch (command.kind) {
      case "move":
        result = battle.submit(position, { type: "move", moveIndex: command.index, ...(command.target ? { target: command.target } : {}) }, userId);
        break;
      case "switch":
        result = battle.submit(position, { type: "switch", partyIndex: command.partyIndex }, userId);
        break;
      case "send":
        result = before.awaiting === "shift" ? battle.answerShift(command.partyIndex, userId) : battle.chooseSwitch(position, command.partyIndex, userId);
        break;
      case "noshift":
        result = battle.answerShift(null, userId);
        break;
      case "undo":
        result = battle.cancel("player", userId);
        break;
      case "watch":
        result = battle.watch();
        break;
      case "item":
        result = battle.submit(position, { type: "item", item: command.item, ...(command.partyIndex !== undefined ? { partyIndex: command.partyIndex } : {}), ...(command.moveIndex !== undefined ? { moveIndex: command.moveIndex } : {}) }, userId);
        break;
      case "run":
        // B_OUTCOME_FORFEITED: no Battle Frontier, desistir (já confirmado na tela) acaba a batalha na hora
        result = inFacility(meta) ? battle.forfeit(userId) : battle.submit(position, { type: "forfeit" }, userId);
        break;
      case "learn":
        result = battle.resolveMoveLearn(command.slot, userId);
        break;
      case "forfeit":
        result = battle.forfeit(userId);
        break;
    }
  } catch (error) {
    if (error instanceof BattleError) return { row: null, battle: restoreNpc(container, row.state), state: row.state, log: row.log, finished: false, events: [] };
    throw error;
  }
  const lines = battleLines(container, result.events as FieldEvent[], npcTextContext(before, meta));
  const cat = await trainerCatalog();
  const trainer = cat.trainer(meta.trainerSet ?? meta.versionGroup, meta.trainerId);
  // Vitória: a fala de derrota do treinador entra logo depois de "Você derrotou..." (BattleScript_LocalTrainerBattleWon).
  const defeated = lines.findIndex((line) => line.startsWith("Você derrotou"));
  if (defeated >= 0 && (trainer || meta.tower)) {
    // GetTrainerTowerOpponentLoseText: na dupla, as falas dos dois treinadores
    const trainer2 = meta.trainer2 && cat.trainer(meta.trainer2.trainerSet ?? meta.versionGroup, meta.trainer2.id);
    // STRINGID_TRAINER1LOSETEXT e, contra dois treinadores, STRINGID_TRAINER2LOSETEXT
    const speeches = meta.tower ? facilitySpeeches(meta, meta.tower.playerWon) : [trainer, trainer2].map((entry) => entry && trainerSpeech(cat.text(meta.versionGroup, entry, "defeat"), meta.playerName));
    lines.splice(defeated + 1, lines.length - defeated - 1, ...lines.slice(defeated + 1).map((line) => "-# 💰 " + line), ...[]);
    lines.splice(defeated + 1, 0, ...speeches.flatMap((speech) => (speech ? ["*“" + highlightNames(container, speech) + "”*"] : [])));
  }
  // depois da troca obrigatória, da troca do Shift ou do golpe novo, só o que aconteceu agora (o turno anterior já foi mostrado)
  const log = lines.length ? lines : row.log;
  const state = serializeNpc(battle, meta);
  const finished = battle.awaiting === "finished";
  const events = result.events as FieldEvent[];
  if (finished) return { row: { ...row, state, log }, battle, state, log: await finalizeNpc(container, { ...row, state }, battle, log), finished, events };
  const updated = { ...row, state, log, updatedAt: new Date() };
  await container.battles.save(updated);
  return { row: updated, battle, state, log, finished, events };
}

/** Fim: equipe e mochila de volta, prêmio na vitória, perda de dinheiro e Centro Pokémon na derrota. */
export async function finalizeNpc(container: Container, row: BattleRow, battle: NpcBattle, log: string[]): Promise<string[]> {
  const meta = npcMeta(row.state);
  // tudo junto, como no fim da batalha selvagem: se o bot cai no meio, o prêmio não é pago duas vezes nem se perde
  const extra = await atomic(container, () => settleNpc(container, row, battle, meta));
  const result = battle.npcResult;
  if (result?.victory) extra.push(...((await container.progress?.({ kind: "trainer-win", userId: row.userId })) ?? []));
  if (result && !result.drew && (!result.victory || NOTABLE_TRAINER.test(meta.trainerId))) {
    container.activity?.({ kind: "trainer-battle", userId: row.userId, trainer: meta.name, victory: result.victory, ...(/^TRAINER_/.test(meta.trainerId) ? { trainerId: meta.trainerId } : {}), ...(meta.tower && !meta.secretBase ? { tower: true } : {}), ...(trainerEmojiName(meta.pic) ? { emoji: trainerEmojiName(meta.pic)! } : {}) });
  }
  return [...log, ...extra];
}

async function settleNpc(container: Container, row: BattleRow, battle: NpcBattle, meta: ReturnType<typeof npcMeta>): Promise<string[]> {
  const tv = battle.view();
  const party = battle.parties()[row.userId] ?? [];
  const levelsBefore = await Promise.all(row.partyIds.map(async (id) => (await container.pokemon.findById(id))?.data.level));
  rememberLevelUps(row.userId, battle.npcResult?.victory ? leveledUp(levelsBefore, party).map((index) => row.partyIds[index]!) : []);
  for (const [index, id] of row.partyIds.entries()) {
    const data = party[index];
    if (!data) continue;
    // HandleSpecialTrainerBattleEnd: cada um volta com o item que segurava antes (gSaveBlock1Ptr->playerParty)
    const before = meta.secretBase ? (await container.pokemon.findById(id))?.data : undefined;
    await container.pokemon.update(id, before ? { ...data, heldItem: before.heldItem } : data);
  }
  const finalBag = tv.trainers.find((trainer) => trainer.side === "player")?.bag ?? meta.startBag;
  const consumed: Record<string, number> = {};
  for (const [item, quantity] of Object.entries(meta.startBag)) {
    const spent = quantity - (finalBag[item] ?? 0);
    if (spent > 0) consumed[item] = spent;
  }
  if (!meta.frontier) await container.bag.consume(row.userId, consumed);
  const extra: string[] = [];
  const result = battle.npcResult;
  const forfeited = Boolean(inFacility(meta) && tv.outcome?.type === "won" && tv.outcome.reason === "forfeit");
  if (result?.victory) {
    const money = result.prizeMoney + result.paydayMoney;
    if (money > 0) await container.trainers.earn(row.userId, money);
  } else if (meta.tower) {
    // a Trainer Tower não tira dinheiro: o script cura a equipe e leva de volta à recepção
    if (!forfeited) extra.push(...facilitySpeeches(meta, meta.tower.playerLost).map((speech) => "*“" + highlightNames(container, speech) + "”*"));
  } else if (meta.early) {
    await container.game.healParty(row.userId);
  } else {
    const trainer = await container.trainers.find(row.userId);
    const badges = ((await container.campaigns?.badges(row.userId)) ?? []).filter(Boolean).length;
    const loss = whiteOutLoss(meta.versionGroup, trainer?.money ?? 0, party, badges);
    if (loss > 0) await container.trainers.spend(row.userId, loss);
    await container.game.healParty(row.userId);
    extra.push(
      // BattleScript_LocalBattleLostEnd: perdeu para o treinador, pagou o prêmio (sem dinheiro, só o "apagou!")
      meta.versionGroup === "firered-leafgreen"
        ? "Você perdeu para " + meta.name + "! " + (loss > 0 ? "Você pagou ₽" + loss.toLocaleString("pt-BR") + " ao vencedor… … … … " : "") + "Você apagou!"
        : "Você apagou!",
      ...(meta.versionGroup !== "firered-leafgreen" && loss > 0 ? [whiteOutMoneyLine(loss)] : []),
    );
  }
  await container.battles.delete(row.userId);
  // B_OUTCOME_WON (1), B_OUTCOME_LOST (2), B_OUTCOME_DREW (3) ou B_OUTCOME_FORFEITED (9): o script decide pelo resultado
  const outcome = result?.victory ? 1 : result?.drew ? 3 : forfeited ? 9 : 2;
  await container.campaigns?.noteBattle(row.userId, { victory: Boolean(result?.victory), blackout: !result?.victory && !meta.early && !meta.tower, outcome, ...(meta.frontier ? { team: party, used: consumed } : {}), ...(meta.frontier === "dome" ? { lastMoves: battle.lastUsedMoves } : {}), ...(meta.frontier === "tower" ? { lastSpecies: battle.lastSpecies } : {}), ...battleRng(row.state), ...(meta.tower && !meta.secretBase && !meta.hill ? {} : reportOf(row.state)) });
  return extra;
}
