import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import { frameAt } from "./gameRng.js";
import type { CampaignState } from "./state.js";
import type { WorldMap } from "./world.js";

/**
 * Trainer Tower de Seven Island (src/trainer_tower.c, data/scripts/trainer_tower.inc): CallTrainerTowerFunc e os
 * ttower_*, com os andares de src/trainer_tower_sets.c (data/generated/trainer-tower.json) e as falas do Easy Chat
 * traduzidas (data/translations/pt-BR/trainer-tower.json).
 */

export const CHALLENGE_TYPE_SINGLE = 0;
export const CHALLENGE_TYPE_DOUBLE = 1;
export const CHALLENGE_TYPE_KNOCKOUT = 2;
export const NUM_TOWER_CHALLENGE_TYPES = 4;
/** TRAINER_TOWER_MAX_TIME: 60 * 60 * 60 - 1 quadros (59:59,99). */
export const TRAINER_TOWER_MAX_TIME = 215999;
const MAX_TRAINER_TOWER_FLOORS = 8;

export const TRAINER_TOWER_FUNCS = {
  INIT_FLOOR: 0,
  GET_SPEECH: 1,
  DO_BATTLE: 2,
  GET_CHALLENGE_TYPE: 3,
  CLEARED_FLOOR: 4,
  GET_FLOOR_CLEARED: 5,
  START_CHALLENGE: 6,
  GET_OWNER_STATE: 7,
  GIVE_PRIZE: 8,
  CHECK_FINAL_TIME: 9,
  RESUME_TIMER: 10,
  SET_LOST: 11,
  GET_CHALLENGE_STATUS: 12,
  GET_TIME: 13,
  SHOW_RESULTS: 14,
  CLOSE_RESULTS: 15,
  CHECK_DOUBLES: 16,
  GET_NUM_FLOORS: 17,
  SHOULD_WARP_TO_COUNTER: 18,
  ENCOUNTER_MUSIC: 19,
  GET_BEAT_CHALLENGE: 20,
} as const;

export const TRAINER_TOWER_TEXT = { INTRO: 2, PLAYER_LOST: 3, PLAYER_WON: 4, AFTER: 5 } as const;

/** Os macros de asm/macros/trainer_tower.inc: a função (VAR_0x8004) de cada ttower_*. */
export const TTOWER_OPS: Record<string, number> = {
  ttower_initfloor: TRAINER_TOWER_FUNCS.INIT_FLOOR,
  ttower_getspeech: TRAINER_TOWER_FUNCS.GET_SPEECH,
  ttower_dobattle: TRAINER_TOWER_FUNCS.DO_BATTLE,
  ttower_getchallengetype: TRAINER_TOWER_FUNCS.GET_CHALLENGE_TYPE,
  ttower_clearedfloor: TRAINER_TOWER_FUNCS.CLEARED_FLOOR,
  ttower_isfloorcleared: TRAINER_TOWER_FUNCS.GET_FLOOR_CLEARED,
  ttower_startchallenge: TRAINER_TOWER_FUNCS.START_CHALLENGE,
  ttower_getownerstate: TRAINER_TOWER_FUNCS.GET_OWNER_STATE,
  ttower_giveprize: TRAINER_TOWER_FUNCS.GIVE_PRIZE,
  ttower_checkfinaltime: TRAINER_TOWER_FUNCS.CHECK_FINAL_TIME,
  ttower_resumetimer: TRAINER_TOWER_FUNCS.RESUME_TIMER,
  ttower_setlost: TRAINER_TOWER_FUNCS.SET_LOST,
  ttower_getchallengestatus: TRAINER_TOWER_FUNCS.GET_CHALLENGE_STATUS,
  ttower_gettime: TRAINER_TOWER_FUNCS.GET_TIME,
  ttower_showresults: TRAINER_TOWER_FUNCS.SHOW_RESULTS,
  ttower_closeresults: TRAINER_TOWER_FUNCS.CLOSE_RESULTS,
  ttower_checkdoubles: TRAINER_TOWER_FUNCS.CHECK_DOUBLES,
  ttower_getnumfloors: TRAINER_TOWER_FUNCS.GET_NUM_FLOORS,
  ttower_shouldexit: TRAINER_TOWER_FUNCS.SHOULD_WARP_TO_COUNTER,
  ttower_encountermusic: TRAINER_TOWER_FUNCS.ENCOUNTER_MUSIC,
  ttower_getbeatchallenge: TRAINER_TOWER_FUNCS.GET_BEAT_CHALLENGE,
};

export interface TowerMon {
  species: number;
  heldItem: string | null;
  moves: string[];
  /** HP, Ataque, Defesa, Velocidade, Ataque Especial, Defesa Especial (a ordem da BattleTowerPokemon). */
  evs: number[];
  ivs: number[];
  abilityNum: number;
  personality: number;
  otId: number;
  nickname: string;
  friendship: number;
  /** Só os de outro jogador: o nível próprio (no nível 50) e os PP Up (ppBonuses). */
  level?: number;
  ppUps?: number[];
}

export interface TowerTrainer {
  name: string;
  facilityClass: string;
  trainerClass: string;
  pic: string | null;
  speech: { before: string; win: string; lose: string; after: string };
  mons: TowerMon[];
}

export interface TowerFloor {
  floorIdx: number;
  challengeType: number;
  prize: string;
  trainers: TowerTrainer[];
}

interface TowerData {
  prizes: string[];
  challenges: string[][];
  floors: Record<string, TowerFloor>;
  singles: Record<string, { gfx: string; female: boolean }>;
  doubles: Record<string, { gfx: [string, string]; female: [boolean, boolean] }>;
}

let data: TowerData | undefined;
let speeches: Record<string, string> | undefined;

export function towerData(): TowerData {
  data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "trainer-tower.json"), "utf8")) as TowerData;
  return data;
}

/** A fala do Easy Chat em português (a tradução por frase); sem tradução fica a original. */
export function towerSpeech(text: string): string {
  if (!speeches) {
    try {
      speeches = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "trainer-tower.json"), "utf8")) as Record<string, string>;
    } catch {
      speeches = {};
    }
  }
  return speeches[text] ?? text;
}

/** O relógio da Trainer Tower e do Trainer Hill. */
export interface TowerClock {
  /** Quadros contados até o momento em que o relógio parou (ou até startFrame, se está correndo). */
  timer: number;
  /** SetVBlankCounter1Ptr: o quadro em que o relógio voltou a correr; ausente = parado. */
  startFrame?: number;
}

/** gSaveBlock1Ptr->trainerTower[desafio]. */
export interface TowerRecord extends TowerClock {
  floorsCleared: number;
  spokeToOwner: boolean;
  checkedFinalTime: boolean;
  receivedPrize: boolean;
  hasLost: boolean;
  /** Melhor tempo (quadros); TRAINER_TOWER_MAX_TIME = sem recorde. */
  bestTime: number;
}

export interface TrainerTowerState {
  /** gSaveBlock1Ptr->towerChallengeId */
  challenge: number;
  records: TowerRecord[];
}

const freshRecord = (): TowerRecord => ({ floorsCleared: 0, timer: 0, spokeToOwner: false, checkedFinalTime: false, receivedPrize: false, hasLost: false, bestTime: TRAINER_TOWER_MAX_TIME });

/** O estado da Trainer Tower do jogador (ValidateOrResetCurTrainerTowerRecord: recorde zerado e prêmio liberado na primeira vez). */
export function towerState(state: CampaignState): TrainerTowerState {
  state.trainerTower ??= { challenge: 0, records: Array.from({ length: NUM_TOWER_CHALLENGE_TYPES }, freshRecord) };
  return state.trainerTower;
}

export function currentRecord(state: CampaignState): TowerRecord {
  const tower = towerState(state);
  return (tower.records[tower.challenge] ??= freshRecord());
}

/** O andar do mapa (gMapHeader.mapLayoutId - LAYOUT_TRAINER_TOWER_LOBBY): 1 a 8, ou 0 fora dos andares. */
export function towerFloorNumber(map: string): number {
  const match = /^MAP_TRAINER_TOWER_(\d)F$/.exec(map);
  return match ? Number(match[1]) : 0;
}

/** CURR_FLOOR: o andar deste mapa no desafio atual. */
export function currentFloor(state: CampaignState): TowerFloor | undefined {
  const tower = towerState(state);
  const number = towerFloorNumber(state.map);
  if (!number) return undefined;
  const all = towerData();
  const key = all.challenges[tower.challenge]?.[number - 1];
  return key ? all.floors[key] : undefined;
}

/** O relógio da subida em quadros (VBlank counter 1), parando no máximo. */
export function towerTimer(record: TowerClock, now: number): number {
  const running = record.startFrame === undefined ? 0 : Math.max(0, frameAt(now) - record.startFrame);
  return Math.min(TRAINER_TOWER_MAX_TIME, record.timer + running);
}

export function stopTimer(record: TowerClock, now: number): void {
  record.timer = towerTimer(record, now);
  delete record.startFrame;
}

export function startTimer(record: TowerClock, now: number): void {
  if (record.startFrame !== undefined) return;
  record.startFrame = frameAt(now);
}

/** PRINT_TOWER_TIME: minutos, segundos e centésimos (quadros * 168 / 100). */
export function towerTimeParts(frames: number): { minutes: number; seconds: number; centiseconds: number } {
  const minutes = Math.floor(frames / 3600);
  const rest = frames % 3600;
  return { minutes, seconds: Math.floor(rest / 60), centiseconds: Math.floor(((rest % 60) * 168) / 100) };
}

export function formatTowerTime(frames: number): string {
  const { minutes, seconds, centiseconds } = towerTimeParts(frames);
  return minutes + " min " + String(seconds).padStart(2, "0") + "," + String(centiseconds).padStart(2, "0") + " s";
}

export const TOWER_CHALLENGE_NAMES = ["Simples", "Dupla", "Eliminatória", "Mista"];

/** PrintTrainerTowerRecords: o quadro de tempos (ShowBattleRecords com VAR_0x8004 = 1). */
export function towerRecordsText(state: CampaignState): string {
  const tower = towerState(state);
  return (
    "QUADRO DE TEMPOS\n" +
    TOWER_CHALLENGE_NAMES.map((name, i) => {
      const best = tower.records[i]?.bestTime ?? TRAINER_TOWER_MAX_TIME;
      return name + ": " + formatTowerTime(best);
    }).join("\n")
  );
}

/** As classes do mapa (VAR_OBJ_GFX_ID_*) e os blocos do layout do tipo de desafio (InitTrainerTowerFloor). */
export function initTowerFloor(state: CampaignState, map: WorldMap): number {
  const floor = currentFloor(state);
  if (!floor) return 3;
  const number = towerFloorNumber(state.map);
  const layout = "LAYOUT_TRAINER_TOWER_" + number + "F" + (floor.challengeType === CHALLENGE_TYPE_DOUBLE ? "_DOUBLES" : floor.challengeType === CHALLENGE_TYPE_KNOCKOUT ? "_KNOCKOUT" : "");
  const tiles = (state.session.tiles ??= {});
  for (const change of map.layouts?.[layout] ?? []) tiles[change.x + "," + change.y] = { metatile: change.metatile, collision: change.collision };
  const { singles, doubles } = towerData();
  const single = (facilityClass: string | undefined) => (facilityClass && singles[facilityClass]?.gfx) || "OBJ_EVENT_GFX_YOUNGSTER";
  if (floor.challengeType === CHALLENGE_TYPE_SINGLE) state.vars.VAR_OBJ_GFX_ID_1 = single(floor.trainers[0]?.facilityClass);
  else if (floor.challengeType === CHALLENGE_TYPE_DOUBLE) {
    const pair = doubles[floor.trainers[0]?.facilityClass ?? ""]?.gfx ?? ["OBJ_EVENT_GFX_YOUNGSTER", "OBJ_EVENT_GFX_YOUNGSTER"];
    state.vars.VAR_OBJ_GFX_ID_0 = pair[0];
    state.vars.VAR_OBJ_GFX_ID_3 = pair[1];
  } else {
    state.vars.VAR_OBJ_GFX_ID_2 = single(floor.trainers[0]?.facilityClass);
    state.vars.VAR_OBJ_GFX_ID_0 = single(floor.trainers[1]?.facilityClass);
    state.vars.VAR_OBJ_GFX_ID_1 = single(floor.trainers[2]?.facilityClass);
  }
  return floor.challengeType;
}

/** BufferTowerOpponentSpeech: a fala (TRAINER_TOWER_TEXT_*) do treinador VAR_0x8006 do andar. */
export function towerSpeechOf(state: CampaignState, speech: number, trainer: number): string {
  const floor = currentFloor(state);
  const entry = floor?.trainers[trainer];
  if (!entry) return "";
  const text = speech === TRAINER_TOWER_TEXT.INTRO ? entry.speech.before : speech === TRAINER_TOWER_TEXT.PLAYER_LOST ? entry.speech.win : speech === TRAINER_TOWER_TEXT.PLAYER_WON ? entry.speech.lose : speech === TRAINER_TOWER_TEXT.AFTER ? entry.speech.after : "";
  return towerSpeech(text);
}

/** GetFloorAlreadyCleared: só o andar logo acima do último vencido tem treinadores esperando. */
export function towerFloorCleared(state: CampaignState): boolean {
  const number = towerFloorNumber(state.map);
  const floor = currentFloor(state);
  if (!number || !floor) return true;
  return !(number - 1 === currentRecord(state).floorsCleared && number <= floor.floorIdx);
}

export function startTowerChallenge(state: CampaignState, challenge: number, now: number): void {
  const tower = towerState(state);
  tower.challenge = challenge >= 0 && challenge < NUM_TOWER_CHALLENGE_TYPES ? challenge : 0;
  const record = currentRecord(state);
  record.floorsCleared = 0;
  record.timer = 0;
  record.startFrame = frameAt(now);
  record.spokeToOwner = false;
  record.checkedFinalTime = false;
}

/** GetOwnerState: 0 = acabou de chegar, 1 = já falou mas falta o prêmio ou o tempo, 2 = tudo feito; o relógio para. */
export function towerOwnerState(state: CampaignState, now: number): number {
  const record = currentRecord(state);
  stopTimer(record, now);
  const result = (record.spokeToOwner ? 1 : 0) + (record.receivedPrize && record.checkedFinalTime ? 1 : 0);
  record.spokeToOwner = true;
  return result;
}

/** O prêmio do desafio: sPrizeList[floors[0].prize] (o do primeiro andar). */
export function towerPrize(state: CampaignState): string {
  const tower = towerState(state);
  const all = towerData();
  return all.floors[all.challenges[tower.challenge]?.[0] ?? ""]?.prize ?? all.prizes[0]!;
}

/** CheckFinalTime: 0 = recorde novo, 1 = não bateu, 2 = já conferido. */
export function towerCheckFinalTime(state: CampaignState, now: number): number {
  const record = currentRecord(state);
  if (record.checkedFinalTime) return 2;
  const timer = towerTimer(record, now);
  record.checkedFinalTime = true;
  if (record.bestTime > timer) {
    record.bestTime = timer;
    return 0;
  }
  return 1;
}

/** TrainerTowerResumeTimer: volta a contar enquanto o jogador não chegou ao dono (e para no máximo). */
export function towerResumeTimer(state: CampaignState, now: number): void {
  const record = currentRecord(state);
  if (record.spokeToOwner) return;
  if (towerTimer(record, now) >= TRAINER_TOWER_MAX_TIME) {
    record.timer = TRAINER_TOWER_MAX_TIME;
    delete record.startFrame;
  } else startTimer(record, now);
}

/** GetTrainerTowerChallengeStatus: CHALLENGE_STATUS_LOST (0) uma vez depois de perder, senão NORMAL (2). */
export function towerChallengeStatus(state: CampaignState): number {
  const record = currentRecord(state);
  if (record.hasLost) {
    record.hasLost = false;
    return 0;
  }
  return 2;
}

/** TrainerTowerGetNumFloors: com os andares do jogo, todos os 8 são usados (FALSE). */
export function towerUsesFewerFloors(state: CampaignState): boolean {
  const tower = towerState(state);
  const all = towerData();
  const first = all.floors[all.challenges[tower.challenge]?.[0] ?? ""];
  return Boolean(first && first.floorIdx !== MAX_TRAINER_TOWER_FLOORS);
}

// O jogo usa 2 (simples), 1 de cada (dupla) ou 1 (eliminatória) dos 6 Pokémon de cada treinador, conforme o andar vencido
const SINGLE_MON_IDXS = [[0, 2], [1, 3], [2, 4], [3, 5], [4, 1], [5, 2], [0, 3], [1, 4]];
const DOUBLE_MON_IDXS = [[0, 1], [1, 3], [2, 0], [3, 4], [4, 2], [5, 2], [0, 3], [1, 5]];
const KNOCKOUT_MON_IDXS = [[0, 2, 4], [1, 3, 5], [2, 3, 1], [3, 4, 0], [4, 1, 2], [5, 0, 3], [0, 5, 2], [1, 4, 5]];

export interface TowerBattle {
  /** O treinador que aparece (trainers[VAR_TEMP_1], ou o primeiro na dupla). */
  trainer: TowerTrainer;
  double: boolean;
  /** BuildEnemyParty: os Pokémon no nível mais alto da equipe do jogador. */
  mons: TowerMon[];
  level: number;
  /** speechLose (o jogador venceu) e speechWin (o jogador perdeu) de cada treinador, já traduzidas. */
  playerWon: string[];
  playerLost: string[];
}

/** DoTrainerTowerBattle + BuildEnemyParty + InitTrainerTowerBattleStruct. */
export function towerBattle(state: CampaignState, partyMaxLevel: number): TowerBattle | undefined {
  const floor = currentFloor(state);
  if (!floor) return undefined;
  const index = Math.min(MAX_TRAINER_TOWER_FLOORS - 1, currentRecord(state).floorsCleared);
  const trainerIdx = Number(state.vars.VAR_TEMP_1 ?? 0) || 0;
  const level = Math.max(1, partyMaxLevel);
  if (floor.challengeType === CHALLENGE_TYPE_DOUBLE) {
    const [a, b] = DOUBLE_MON_IDXS[index]!;
    const first = floor.trainers[0]!;
    const second = floor.trainers[1]!;
    return {
      trainer: first,
      double: true,
      mons: [first.mons[a!]!, second.mons[b!]!],
      level,
      playerWon: [towerSpeech(first.speech.lose), towerSpeech(second.speech.lose)],
      playerLost: [towerSpeech(first.speech.win), towerSpeech(second.speech.win)],
    };
  }
  const trainer = floor.trainers[trainerIdx] ?? floor.trainers[0]!;
  const picks = floor.challengeType === CHALLENGE_TYPE_KNOCKOUT ? [KNOCKOUT_MON_IDXS[index]![trainerIdx] ?? 0] : SINGLE_MON_IDXS[index]!;
  return { trainer, double: false, mons: picks.map((pick) => trainer.mons[pick]!), level, playerWon: [towerSpeech(trainer.speech.lose)], playerLost: [towerSpeech(trainer.speech.win)] };
}
