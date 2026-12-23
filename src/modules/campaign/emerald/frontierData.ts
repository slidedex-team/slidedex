import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../shared/paths.js";

/** data/generated/hoenn/frontier.json: src/data/battle_frontier e as tabelas do frontier_util.c e do battle_tower.c. */

export interface FacilityMon {
  species: number;
  moves: string[];
  item: string | null;
  /** F_EV_SPREAD_*: um bit por atributo (HP, Ataque, Defesa, Velocidade, Ataque Especial, Defesa Especial). */
  evs: number;
  nature: number;
}

export interface FacilityTrainer {
  name: string;
  facilityClass: string;
  /** speechBefore, speechWin e speechLose. */
  speech: [string, string, string];
  /** Índice em monSets. */
  set: number;
}

export interface BrainMon {
  species: number;
  item: string | null;
  iv: number;
  nature: number;
  evs: number[];
  moves: string[];
}

export interface FrontierBrain {
  trainer: string;
  gfx: string;
  female: boolean;
  /** sFrontierBrainStreakAppearances: prata, ouro, de quantas em quantas depois e o que soma à sequência. */
  streaks: [number, number, number, number];
  /** Os três do símbolo de prata e os três do de ouro. */
  mons: [BrainMon[], BrainMon[]];
}

export interface PikeData {
  /** sWildMons: [nível][faixa da sequência], os três de cada faixa. */
  wild: { species: number; levelDelta: number; moves: string[] }[][][];
  /** gBattlePikeWildMonHeaders: qual dos três está em cada espaço do mato. */
  slots: number[][];
  /** sNPCTable: quem está na sala e o que diz no começo, no meio e no fim do desafio. */
  npcs: { gfx: string; speech: string[] }[];
}

export interface DomeData {
  /** sBattleStyleMovePoints: as características (MOVE_POINTS_*) de cada golpe. */
  styles: Record<string, number[]>;
  /** sBattleStyleThresholds: o mínimo de cada característica, por estilo. */
  thresholds: [number, number][][];
  /** sTourneyTreeLineSections: [treinador][rodada], a coluna, a linha e o tile. */
  lines: [number, number, number][][][];
}

export interface PyramidData {
  /** sLevel50WildMonPointers e sOpenLevelWildMonPointers: os selvagens de cada rodada; ability null é sorteada. */
  level50: { species: number; level: number; ability: number | null; moves: string[] }[][];
  open: { species: number; level: number; ability: number | null; moves: string[] }[][];
  /** sPyramidFloorTemplates: quantos itens e treinadores, como se espalham (OBJ_POSITIONS_*), a fuga e os pedaços do andar. */
  templates: { items: number; trainers: number; itemPositions: number; trainerPositions: number; run: number; squares: number[] }[];
  /** sPyramidFloorTemplateOptions: [até quanto em 100, modelo], a partir do optionOffsets do andar. */
  options: number[][];
  optionOffsets: number[];
  /** sBorderedSquareIds: os pedaços vizinhos de cada um. */
  bordered: number[][];
  /** sPickupItemsLvl50 e sPickupItemsLvlOpen: [nível][rodada], e os espaços e chances de cada andar e da habilidade Pickup. */
  pickup: string[][][];
  pickupSlots: number[][];
  pickupOffsets: number[];
  pickupChances: number[];
  /** sTrainerTextGroups, sHintTextTypes e sPostBattleTexts: [grupo][dica]. */
  textGroups: Record<string, number>;
  hints: number[];
  hintTexts: string[][][];
  /** gBattlePyramidWildMonHeaders: a taxa e o que está em cada espaço do mato, por andar. */
  wildRates: number[];
  wildSlots: number[][];
}

/** g*BattleTentTrainers e g*BattleTentMons; o set dos treinadores também é um índice em monSets, e lá os números são destes mons. */
export interface TentData {
  mons: FacilityMon[];
  trainers: FacilityTrainer[];
}

interface FrontierData {
  mons: FacilityMon[];
  monSets: number[][];
  trainers: FacilityTrainer[];
  classes: Record<string, { trainerClass: string; pic: string | null; gfx: string | null }>;
  /** gTowerMaleFacilityClasses e gTowerFemaleFacilityClasses. */
  towerClasses: { male: string[]; female: string[] };
  trainerRanges: [number, number][];
  trainerRangesHard: [number, number][];
  brains: FrontierBrain[];
  battlePoints: number[][][];
  banned: number[];
  pike: PikeData;
  dome: DomeData;
  pyramid: PyramidData;
  /** sPartnerTrainerTextTables: o nome da classe nos textos da sala dos parceiros. */
  partnerTexts: Record<string, string>;
  /** gApprentices */
  apprentices: { name: string; otId: number; facilityClass: string; species: number[]; speechLost: string }[];
  /** sValidApprenticeMoves */
  apprenticeMoves: string[];
  tents: Record<"slateport" | "verdanturf" | "fallarbor", TentData>;
}

let data: FrontierData | undefined;
let speeches: Record<string, string> | undefined;

export function frontierData(): FrontierData {
  data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "hoenn", "frontier.json"), "utf8")) as FrontierData;
  return data;
}

/** "ALBERTO" -> "Alberto"; o nome de outro jogador fica como ele escreveu. */
export function titleName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s&.-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/** A fala do Easy Chat em português; sem tradução fica a original. */
export function frontierSpeech(text: string): string {
  if (!speeches) {
    try {
      speeches = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "hoenn-easy-chat.json"), "utf8")) as Record<string, string>;
    } catch {
      speeches = {};
    }
  }
  return speeches[text] ?? text;
}
