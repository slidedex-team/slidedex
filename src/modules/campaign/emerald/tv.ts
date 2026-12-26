import { getVar, hasFlag, setFlag, type ScriptHost } from "../script.js";
import type { TowerInterview } from "./interviews.js";
import type { BattleReport } from "../../../domain/battle/results.js";
import { editionOf } from "../../../domain/games.js";
import { editionDetails } from "../editionDetails.js";
import { chance, random16 } from "./random.js";
import type { Outbreak } from "../../events/rules.js";
import type { CampaignState } from "../state.js";
import { liveCell, cellElevation, type WorldMap } from "../world.js";
import { NUMBER_ONE, OUTBREAKS, POKENEWS, POKENEWS_LILYCOVE, POKENEWS_SLATEPORT, televisions, TV_ON } from "./tvData.js";
import { showSpecies, type ShowKind, type ShowOf, type TvShow } from "./tvShows.js";

/** tv.c: o que passa na TV. Os programas nascem do que o treinador faz e ficam no save até alguém assistir. */

/** tvShows: 5 programas normais e 19 que só passam na TV de outro treinador (mistura de registros). */
export const NORMAL_SLOTS = 5;
export const LAST_SLOT = 24;
/** POKE_NEWS_COUNT e POKENEWS_COUNTDOWN */
export const NEWS_COUNT = 16;
const NEWS_COUNTDOWN = 4;
/** No jogo um programa só sai do lugar numa mistura de registros; aqui o do jogador que já passou (ou que só passa na TV dos outros) fica estes dias. */
const SHOW_DAYS = 2;

export type NewsState = "inactive" | "upcoming" | "active";

export interface PokeNews {
  /** POKENEWS_* */
  kind: number;
  state: NewsState;
  days: number;
}

/** O surto que a TV anunciou (outbreakPokemon*). */
export interface MassOutbreak {
  species: string;
  map: string;
  level: number;
  moves: string[];
  days: number;
}

/** gabbyAndTyData: a última batalha contra a Gabby e o Ty e a entrevista. */
export interface GabbyAndTy {
  battles: number;
  mon1: number;
  mon2: number;
  move?: string;
  quote?: string;
  damaged: boolean;
  lostMon: boolean;
  healed: boolean;
  threwBall: boolean;
  onAir: boolean;
  map?: string;
  /** Os quatro de cima na hora da entrevista (os campos terminados em 2). */
  last?: { damaged: boolean; lostMon: boolean; healed: boolean; threwBall: boolean };
}

/** O programa montado aos poucos em tvShows[LAST_TVSHOW_IDX]: as capturas do dia ou o concurso que ainda não acabou. */
export type TvDraft = { kind: "WORLD_OF_MASTERS"; steps: number; caught: number; caughtSpecies: number; species: number; map: string } | { kind: "CONTEST_LIVE_UPDATES" | "BRAVO_TRAINER_POKEMON_PROFILE"; data: Record<string, unknown> };

export interface TvState {
  shows: (TvShow | null)[];
  news: PokeNews[];
  /** Quantos programas este treinador já fez (o número de cada um). */
  made: number;
  /** sTVShowState e sCurTVShowSlot */
  step?: number;
  slot?: number;
  draft?: TvDraft;
  /** As palavras da entrevista que ainda não acabou. */
  words?: string[];
  outbreak?: MassOutbreak;
  gabby?: GabbyAndTy;
  /** gBattleResults: a última batalha, com o B_OUTCOME_*. */
  battle?: BattleReport & { outcome: number };
  /** A captura da última batalha, até o jogador escolher o apelido dela. */
  today?: { id: number; species: number; balls: number; ball: string };
  /** sPokemonAnglerAttemptCounters e sPokemonAnglerSpecies */
  angler?: { bites: number; fails: number; species: number };
  /** gMartPurchaseHistory */
  purchases?: { item: string; quantity: number; price: number }[];
  /** towerInterview */
  tower?: TowerInterview;
  /** A última mistura com os outros treinadores do servidor (ms) e os programas que já vieram deles. */
  mixedAt?: number;
  received?: string[];
  /** sSafariZoneCaughtMons e sSafariZonePkblkUses */
  safari?: { caught: number; pokeblocks: number };
  /** sFindThatGamerWhichGame e sFindThatGamerCoinsSpent */
  gamer?: { game: "slots" | "roulette"; coins: number };
}

type Who = Pick<ScriptHost, "state" | "playerName" | "trainerId">;
type Roller = Pick<ScriptHost, "rng">;

export const gabbyOf = (state: CampaignState): GabbyAndTy => (tvOf(state).gabby ??= { battles: 0, mon1: 0, mon2: 0, damaged: false, lostMon: false, healed: false, threwBall: false, onAir: false });

export function tvOf(state: CampaignState): TvState {
  return (state.tv ??= { shows: Array.from({ length: LAST_SLOT }, () => null), news: [], made: 0 });
}

const lowId = (host: Pick<ScriptHost, "trainerId">) => (host.trainerId ?? 0) & 0xffff;

const freeSlot = (tv: TvState, from: number, to: number): number | undefined => {
  for (let i = from; i < to; i++) if (!tv.shows[i]) return i;
  return undefined;
};
/** FindFirstEmptyNormalTVShowSlot e FindFirstEmptyRecordMixTVShowSlot */
export const normalSlot = (tv: TvState): number | undefined => freeSlot(tv, 0, NORMAL_SLOTS);
export const recordMixSlot = (tv: TvState): number | undefined => freeSlot(tv, NORMAL_SLOTS, LAST_SLOT);

/** CompactTVShowArray: cada grupo fica sem buracos. */
export function compactShows(tv: TvState): void {
  const pack = (from: number, to: number) => {
    const kept = tv.shows.slice(from, to).filter((show) => show);
    return Array.from({ length: to - from }, (_, index) => kept[index] ?? null);
  };
  tv.shows = [...pack(0, NORMAL_SLOTS), ...pack(NORMAL_SLOTS, LAST_SLOT)];
}

/** IsRecordMixShowAlreadySpawned: o jogador já tem um programa desses esperando a TV dos outros. */
export function alreadySpawned(host: Who, kind: ShowKind, remove = false): boolean {
  const tv = tvOf(host.state);
  const at = tv.shows.findIndex((show, index) => index >= NORMAL_SLOTS && show?.kind === kind && show.trainerId === lowId(host));
  if (at < 0) return false;
  if (remove) {
    tv.shows[at] = null;
    compactShows(tv);
  }
  return true;
}

type Data<K extends ShowKind> = Omit<ShowOf<K>, "kind" | "active" | "name" | "trainerId" | "id">;

export function putShow<K extends ShowKind>(host: Who, slot: number, kind: K, data: Data<K>, active: boolean): void {
  const tv = tvOf(host.state);
  tv.shows[slot] = { ...data, kind, active, name: host.playerName, trainerId: lowId(host), id: String(++tv.made) } as unknown as TvShow;
}

/** TryPut*OnAir dos programas do Record Mix: nascem desligados, porque só passam na TV de outro treinador. */
export function putRecordMixShow<K extends ShowKind>(host: Who, kind: K, data: () => Data<K> | undefined, replace = false): boolean {
  if (replace) alreadySpawned(host, kind, true);
  const tv = tvOf(host.state);
  const slot = recordMixSlot(tv);
  if (slot === undefined || (!replace && alreadySpawned(host, kind))) return false;
  const made = data();
  if (made) putShow(host, slot, kind, made, false);
  return made !== undefined;
}

/** TryReplaceOldTVShowOfKind: TRUE em VAR_RESULT quando o programa antigo ainda não foi assistido ou não há espaço. */
export function replaceOldShow(state: CampaignState, kind: ShowKind): boolean {
  const tv = tvOf(state);
  const old = tv.shows.findIndex((show, index) => index < NORMAL_SLOTS && show?.kind === kind);
  if (old >= 0 && tv.shows[old]!.active) {
    state.vars.VAR_RESULT = 1;
    return false;
  }
  if (old >= 0) {
    tv.shows[old] = null;
    compactShows(tv);
  }
  const slot = normalSlot(tv);
  if (slot === undefined) delete tv.slot;
  else tv.slot = slot;
  state.vars.VAR_0x8006 = slot ?? 0xffff;
  state.vars.VAR_RESULT = slot === undefined ? 1 : 0;
  return slot !== undefined;
}

/** GetRandomActiveShowIdx: de um ponto sorteado para trás, o primeiro programa no ar (o surto só no dia dele). */
export function randomActiveShow(host: Pick<ScriptHost, "state" | "rng">): number | undefined {
  const { shows } = tvOf(host.state);
  const end = freeSlot(tvOf(host.state), NORMAL_SLOTS, LAST_SLOT) ?? LAST_SLOT;
  const first = random16(host) % end;
  let index = first;
  do {
    const show = shows[index];
    if (show?.active && (show.kind !== "MASS_OUTBREAK" || show.days === 0)) return index;
    index = index === 0 ? LAST_SLOT - 1 : index - 1;
  } while (index !== first);
  return undefined;
}

/** FindFirstActiveTVShowThatIsNotAMassOutbreak */
function firstActiveShow(state: CampaignState): number | undefined {
  const index = tvOf(state).shows.findIndex((show) => show?.active && show.kind !== "MASS_OUTBREAK");
  return index < 0 ? undefined : index;
}

/** Com um surto acontecendo, a notícia de outro surto dá lugar a outro programa. */
export const notAnotherOutbreak = (state: CampaignState, index: number | undefined): number | undefined =>
  index !== undefined && tvOf(state).outbreak && tvOf(state).shows[index]?.kind === "MASS_OUTBREAK" ? firstActiveShow(state) : index;

/** FindAnyPokeNewsOnTheAir: nada passa no primeiro dia. */
export const newsOnAir = (state: CampaignState): PokeNews | undefined => tvOf(state).news.find((news) => news.state === "upcoming" && news.days < NEWS_COUNTDOWN - 1);

/** CheckForPlayersHouseNews: PLAYERS_HOUSE_TV_NONE 0, LATI 1 e MOVIE 2. */
export function playersHouseNews({ state, female }: Pick<ScriptHost, "state" | "female">): 0 | 1 | 2 {
  if (state.map !== (female ? "MAP_LITTLEROOT_TOWN_MAYS_HOUSE_1F" : "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F")) return 0;
  return !hasFlag(state, "FLAG_SYS_TV_LATIAS_LATIOS") && hasFlag(state, "FLAG_SYS_TV_HOME") ? 2 : 1;
}

/** SetTVMetatilesOnMap: liga ou desliga todas as televisões do mapa. */
export function setTelevisions({ world, state }: Pick<ScriptHost, "world" | "state">, metatile: string): void {
  const map = world.maps[state.map]!;
  for (const key of televisions(world, map)) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    (state.session.tiles ??= {})[key] = { metatile, collision: 3, elevation: cellElevation(liveCell(map, state.session.tiles, x, y)!) };
  }
}

/** UpdateTVScreensOnMap: a tela já aparece ligada para quem entra e tem o que assistir. */
export function loadTelevisions(host: ScriptHost, map: WorldMap): void {
  const { state } = host;
  if (map.type !== "MAP_TYPE_INDOOR" && map.type !== "MAP_TYPE_SECRET_BASE") return;
  setFlag(state, "FLAG_SYS_TV_WATCH");
  const news = playersHouseNews(host);
  if (news === 1) return setTelevisions(host, TV_ON);
  if (news === 2) return;
  // na Cove Lily Motel sempre tem alguém assistindo
  if (map.id === "MAP_LILYCOVE_CITY_COVE_LILY_MOTEL_1F") return setTelevisions(host, TV_ON);
  if (!hasFlag(state, "FLAG_SYS_TV_START")) return;
  if (notAnotherOutbreak(state, randomActiveShow(host)) === undefined && !newsOnAir(state) && !tvOf(state).gabby?.onAir) return;
  setFlag(state, "FLAG_SYS_TV_WATCH", false);
  setTelevisions(host, TV_ON);
}

/** IsPokeNewsActive com o ShouldApplyPokeNewsEffect: a liquidação só vale no Energy Guru, e a do terraço só no terraço. */
export function pokeNewsActive({ state }: Pick<ScriptHost, "state">, kind: number): boolean {
  if (tvOf(state).news.find((news) => news.kind === kind)?.state !== "active") return false;
  if (kind === POKENEWS_SLATEPORT) return state.map === "MAP_SLATEPORT_CITY" && String(getVar(state, "VAR_LAST_TALKED")) === "LOCALID_SLATEPORT_ENERGY_GURU";
  if (kind === POKENEWS_LILYCOVE) return state.map === "MAP_LILYCOVE_CITY_DEPARTMENT_STORE_ROOFTOP";
  return true;
}

/** TryPutRandomPokeNewsOnAir: depois de zerar o jogo, 1 em 100 batalhas traz uma notícia. */
export function tryRandomNews(host: Pick<ScriptHost, "state" | "rng">): void {
  const { news } = tvOf(host.state);
  if (!hasFlag(host.state, "FLAG_SYS_GAME_CLEAR") || news.length >= NEWS_COUNT || !chance(host, 100)) return;
  const kind = (random16(host) % (POKENEWS.length - 1)) + 1;
  if (!news.some((entry) => entry.kind === kind)) news.push({ kind, days: NEWS_COUNTDOWN, state: "upcoming" });
}

/** TryStartRandomMassOutbreak: depois de zerar o jogo, 1 em 200 batalhas traz a notícia de um surto para amanhã. */
export function tryRandomOutbreak(host: Who & Roller): void {
  const tv = tvOf(host.state);
  if (!hasFlag(host.state, "FLAG_SYS_GAME_CLEAR") || tv.shows.some((show) => show?.kind === "MASS_OUTBREAK") || !chance(host, 200)) return;
  const slot = normalSlot(tv);
  if (slot === undefined) return;
  const list = editionDetails(editionOf(host.state))?.outbreaks ?? OUTBREAKS;
  const outbreak = list[random16(host) % list.length]!;
  putShow(host, slot, "MASS_OUTBREAK", { ...outbreak, days: 1 }, true);
}

/** O surto que a TV anunciou, para os encontros do mato (DoMassOutbreakEncounterTest: metade deles, outbreakPokemonProbability). */
export function televisedOutbreak({ tv }: Pick<CampaignState, "tv">): Outbreak | undefined {
  return tv?.outbreak && { map: tv.outbreak.map, species: tv.outbreak.species, min: tv.outbreak.level, max: tv.outbreak.level, moves: tv.outbreak.moves };
}

/** UpdateTVShowsPerDay: o que muda na TV quando o dia vira. */
export function updateTelevisionPerDay(host: Who, days: number): void {
  const { state } = host;
  const tv = tvOf(state);
  tv.shows = tv.shows.map((show) => {
    if (!show || show.active) return show;
    const age = (show.age ?? 0) + days;
    return age >= SHOW_DAYS ? null : { ...show, age };
  });
  compactShows(tv);
  // UpdateTimeBeforeMassOutbreak e TryEndMassOutbreak
  if (!tv.outbreak) {
    const upcoming = tv.shows.find((show) => show?.kind === "MASS_OUTBREAK" && show.active) as ShowOf<"MASS_OUTBREAK"> | undefined;
    if (upcoming) upcoming.days = Math.max(0, upcoming.days - days);
  } else if (tv.outbreak.days <= days) delete tv.outbreak;
  else tv.outbreak.days -= days;
  // UpdatePokeNewsCountdown
  const cleared = hasFlag(state, "FLAG_SYS_GAME_CLEAR");
  tv.news = tv.news.flatMap((news) => (news.days < days ? [] : [{ ...news, days: news.days - days, state: news.state === "inactive" && cleared ? "upcoming" : news.state }]));
  // ResolveWorldOfMastersShow: 20 capturas no dia
  if (tv.draft?.kind === "WORLD_OF_MASTERS") {
    const { kind, ...draft } = tv.draft;
    if (draft.caught >= 20) putRecordMixShow(host, kind, () => ({ ...draft, steps: gameStat(state, "STEPS") - draft.steps }));
    delete tv.draft;
  }
  // ResolveNumberOneShow
  const action = NUMBER_ONE.findIndex(([name, least]) => Number(getVar(state, name)) >= least);
  if (action >= 0) putRecordMixShow(host, "NUMBER_ONE", () => ({ action, count: Number(getVar(state, NUMBER_ONE[action]![0])) }), true);
  for (const [name] of NUMBER_ONE) state.vars[name] = 0;
}

export const gameStat = (state: CampaignState, name: string): number => Number(state.vars["SLIDEDEX_STAT_" + name]) || 0;

/** IncrementGameStat (só em Hoenn: é o que o Storyteller conta) */
export function countStat(state: CampaignState, name: string, delta = 1): void {
  if (state.region) state.vars["SLIDEDEX_STAT_" + name] = Math.min(0xffffff, gameStat(state, name) + delta);
}

/** IncrementDaily*: as contagens do dia para o programa dos números 1. */
export function countDaily(state: CampaignState, name: "SLOTS" | "ROULETTE" | "WILDS" | "BLENDER" | "BP", delta = 1): void {
  state.vars["VAR_DAILY_" + name] = (Number(state.vars["VAR_DAILY_" + name]) || 0) + delta;
}

/** GetRandomDifferentSpeciesSeenByPlayer: do número sorteado para trás, a primeira espécie já vista que não é a excluída. */
export function otherSeenSpecies(host: Pick<ScriptHost, "rng" | "speciesByGen3Index">, seen: ReadonlySet<number>, excluded: number): number {
  const LAST_SPECIES = 411;
  const start = (random16(host) % LAST_SPECIES) + 1;
  for (let step = 0; step < LAST_SPECIES; step++) {
    const index = ((start - 1 - step + LAST_SPECIES) % LAST_SPECIES) + 1;
    const dex = host.speciesByGen3Index?.(index);
    if (dex !== undefined && dex !== excluded && seen.has(dex)) return dex;
  }
  return excluded;
}

/** Programas de outros treinadores com uma espécie que o jogador nunca viu ficam fora do ar (DeactivateShowsWithUnseenSpecies). */
export function hideUnseen(state: CampaignState, seen: ReadonlySet<number>): void {
  const cleared = hasFlag(state, "FLAG_SYS_GAME_CLEAR");
  for (const show of tvOf(state).shows) {
    if (!show) continue;
    if (showSpecies(show).some((dex) => dex > 0 && !seen.has(dex))) show.active = false;
    // DeactivateGameCompleteShowsIfNotUnlocked
    if (!cleared && (show.kind === "MASS_OUTBREAK" || show.kind === "BRAVO_TRAINER_BATTLE_TOWER_PROFILE")) show.active = false;
  }
}
