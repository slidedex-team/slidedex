import { randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import type { TowerMon } from "../trainerTower.js";
import { frontierData, type BrainMon } from "./frontierData.js";

/** O sorteio dos treinadores e das equipes do Battle Frontier (battle_tower.c e frontier_util.c), na ordem dos Random() do jogo. */

export const FRONTIER_LVL = { LEVEL_50: 0, OPEN: 1, TENT: 2 } as const;
export const FRONTIER_MODE = { SINGLES: 0, DOUBLES: 1, MULTIS: 2, LINK_MULTIS: 3 } as const;
export const FRONTIER_STAGES_PER_CHALLENGE = 7;
export const TRAINER_FRONTIER_BRAIN = 1022;
export const FRONTIER_MAX_LEVEL_50 = 50;
export const FRONTIER_MAX_LEVEL_OPEN = 100;
export const FRONTIER_MIN_LEVEL_OPEN = 60;
/** Acima dele, só no nível livre. */
export const FRONTIER_MONS_HIGH_TIER = 849;
const FRONTIER_BRAIN_OTID = 61226;
const MAX_FRIENDSHIP = 255;
const MAX_TOTAL_EVS = 510;

/** GetFrontierEnemyMonLevel: 50, ou o nível mais alto da equipe (no mínimo 60). */
export function frontierLevel(lvlMode: number, partyLevels: readonly number[]): number {
  return lvlMode === FRONTIER_LVL.OPEN ? Math.max(FRONTIER_MIN_LEVEL_OPEN, ...partyLevels) : FRONTIER_MAX_LEVEL_50;
}

/** GetRandomScaledFrontierTrainerId: a sétima batalha de cada desafio sai da faixa mais difícil. */
export function scaledTrainerId(rng: Rng, challengeNum: number, battleNum: number): number {
  const { trainerRanges, trainerRangesHard } = frontierData();
  const table = challengeNum <= 7 && battleNum === FRONTIER_STAGES_PER_CHALLENGE - 1 ? trainerRangesHard : trainerRanges;
  const [first, last] = table[Math.min(7, challengeNum)]!;
  return first + (randomCall(rng) % (last - first + 1));
}

/** GetFrontierTrainerFixedIvs. */
export function trainerIvs(trainerId: number): number {
  if (trainerId < 100) return 3;
  return trainerId < 220 ? 6 + 3 * Math.floor((trainerId - 100) / 20) : 31;
}

/** CreateMonWithEVSpread: os EVs divididos entre os atributos marcados, guardados em um byte (510 vira 254). */
export function spreadEvs(bits: number): number[] {
  const stats = [0, 1, 2, 3, 4, 5].map((stat) => (bits >> stat) & 1);
  const amount = Math.floor(MAX_TOTAL_EVS / stats.reduce((sum, stat) => sum + stat, 0)) & 0xff;
  return stats.map((stat) => stat * amount);
}

export function personalityFor(rng: Rng, accepts: (personality: number) => boolean): number {
  for (;;) {
    const personality = rng.next32() >>> 0;
    if (accepts(personality)) return personality;
  }
}

const isShiny = (otId: number, personality: number) => ((otId >>> 16) ^ (otId & 0xffff) ^ (personality >>> 16) ^ (personality & 0xffff)) < 8;

export const friendshipFor = (moves: readonly string[]) => (moves.includes("frustration") ? 0 : MAX_FRIENDSHIP);

/** CreateMonWithEVSpreadNatureOTID, com os golpes, o item e a amizade da tabela. */
export function facilityMon(rng: Rng, id: number, iv: number, otId: number): TowerMon {
  const mon = frontierData().mons[id]!;
  const personality = personalityFor(rng, (value) => value % 25 === mon.nature);
  return { species: mon.species, heldItem: mon.item, moves: mon.moves, evs: spreadEvs(mon.evs), ivs: Array<number>(6).fill(iv), abilityNum: personality & 1, personality, otId, nickname: "", friendship: friendshipFor(mon.moves) };
}

/** GetRandomFrontierMonFromSet */
export function randomSetMon(rng: Rng, trainerId: number, level50: boolean): number {
  const { monSets, trainers } = frontierData();
  const set = monSets[trainers[trainerId]!.set]!;
  let id: number;
  do id = set[randomCall(rng) % set.length]!;
  while (level50 && id > FRONTIER_MONS_HIGH_TIER);
  return id;
}

/**
 * FillTrainerParty: sorteia do conjunto do treinador sem repetir espécie nem item com quem já está em gEnemyParty (before).
 * setOf é gTrainerBattleOpponent_A: contra dois treinadores, o segundo também usa o conjunto do primeiro.
 */
export function fillTrainerParty(rng: Rng, input: { trainerId: number; setOf?: number; count: number; level: number; before?: readonly TowerMon[] }): TowerMon[] {
  const { mons, monSets, trainers } = frontierData();
  const set = monSets[trainers[input.setOf ?? input.trainerId]!.set]!;
  const iv = trainerIvs(input.trainerId);
  const otId = rng.next32() >>> 0;
  const party: TowerMon[] = [];
  while (party.length < input.count) {
    const id = set[randomCall(rng) % set.length]!;
    const mon = mons[id]!;
    if (input.level === FRONTIER_MAX_LEVEL_50 && id > FRONTIER_MONS_HIGH_TIER) continue;
    if ([...(input.before ?? []), ...party].some((other) => other.species === mon.species || (other.heldItem !== null && other.heldItem === mon.item))) continue;
    party.push(facilityMon(rng, id, iv, otId));
  }
  return party;
}

/** CreateFrontierBrainPokemon: os do símbolo que o jogador disputa, nunca brilhantes. */
export function brainParty(rng: Rng, mons: readonly BrainMon[]): TowerMon[] {
  return mons.map((mon) => {
    const personality = personalityFor(rng, (value) => !isShiny(FRONTIER_BRAIN_OTID, value) && value % 25 === mon.nature);
    return { species: mon.species, heldItem: mon.item, moves: mon.moves, evs: mon.evs, ivs: Array<number>(6).fill(mon.iv), abilityNum: personality & 1, personality, otId: FRONTIER_BRAIN_OTID, nickname: "", friendship: friendshipFor(mon.moves) };
  });
}
