import { random16 } from "./random.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import type { ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { APPRENTICE_SLOTS, type SavedApprentice } from "./apprentice.js";
import type { TrainerRecords } from "./tvMix.js";
import { visitorClass } from "./visitingHouse.js";

/**
 * A mistura de registros da Battle Tower (record_mixing.c e battle_tower.c): cada treinador leva a equipe e as frases do
 * último desafio dele, e os aprendizes que formou. Os recebidos aparecem como adversários e como parceiros do Multi.
 */

/** EmeraldBattleTowerRecord */
export interface TowerRecord {
  name: string;
  facilityClass: string;
  /** FRONTIER_LVL_* */
  lvl: number;
  /** winStreak: a sequência em que ele aparece. */
  streak: number;
  greeting: string;
  /** speechWon e speechLost */
  won: string;
  lost: string;
  party: (TowerMon & { level: number })[];
}

/** towerRecords: o de outro treinador, com o dono. */
export type TowerFriend = TowerRecord & { userId: string };

/** TRAINER_RECORD_MIXING_FRIEND */
export const FRIEND_TRAINER = 300;
/** BATTLE_TOWER_RECORD_COUNT */
const FRIEND_SLOTS = 5;
/** Os lugares dos aprendizes recebidos, depois do último formado. */
const MIXED_SLOTS = APPRENTICE_SLOTS - 1;
const SHARED_APPRENTICES = 2;

export type BattleWords = Record<"start" | "won" | "lost", string[]>;

/** sDefaultBattleStartWords, sDefaultBattleWonWords e sDefaultBattleLostWords, duas palavras por linha. */
const DEFAULT_WORDS: BattleWords = { start: ["Você está", "pronto?", "Aí vou eu!"], won: ["Oba! Oba!!", "Eu", "venci!!"], lost: ["Que pena…", "Nós", "perdemos…"] };

export const battleWords = (state: CampaignState): BattleWords => ({ ...DEFAULT_WORDS, ...state.battleWords });
const phrase = (lines: readonly string[]): string => lines.filter(Boolean).join(" ");

/** ConvertPokemonToBattleTowerPokemon */
function towerMon(mon: PokemonInstance): TowerRecord["party"][number] {
  const stats = ({ hp, attack, defense, speed, spAttack, spDefense }: PokemonInstance["evs"]): number[] => [hp, attack, defense, speed, spAttack, spDefense];
  return {
    species: mon.species,
    heldItem: mon.heldItem,
    moves: mon.moves.map(({ move }) => move),
    ppUps: mon.moves.map(({ ppUps }) => ppUps),
    level: mon.level,
    evs: stats(mon.evs),
    ivs: stats(mon.ivs),
    abilityNum: mon.abilitySlot,
    personality: mon.personality,
    otId: mon.otId,
    nickname: mon.nickname ?? "",
    friendship: mon.friendship,
  };
}

/** SaveBattleTowerRecord: os Pokémon são os de verdade, como estão no saguão. */
export function saveTowerRecord(host: ScriptHost, streak: number, team: readonly PokemonInstance[]): void {
  const { state } = host;
  const words = battleWords(state);
  const otId = host.otId ?? 0;
  state.frontier!.record = {
    name: host.playerName,
    facilityClass: visitorClass(host.female, otId & 0xffff, otId >>> 16),
    lvl: state.frontier!.lvl,
    streak,
    greeting: phrase(words.start),
    won: phrase(words.won),
    lost: phrase(words.lost),
    party: team.map(towerMon),
  };
}

export const towerFriend = (state: CampaignState, trainer: number): TowerFriend | undefined => state.frontier?.friends?.[trainer - FRIEND_TRAINER];

/** Os guardados deste nível, com o número de treinador deles e os lugares da equipe que podem lutar. */
export const towerFriends = (state: CampaignState, lvl: number, level: number): { trainer: number; friend: TowerFriend; members: number[] }[] =>
  (state.frontier?.friends ?? []).flatMap((friend, slot) => (friend.lvl === lvl ? [{ trainer: FRIEND_TRAINER + slot, friend, members: friend.party.flatMap((mon, member) => (mon.level <= level ? [member] : [])) }] : []));

/** PutNewBattleTowerRecord: no lugar do mesmo treinador, num vazio ou no de menor sequência. */
function putFriend(host: ScriptHost, friend: TowerFriend): void {
  const friends = (host.state.frontier!.friends ??= []);
  const same = friends.findIndex(({ userId }) => userId === friend.userId);
  if (same >= 0) friends[same] = friend;
  else if (friends.length < FRIEND_SLOTS) friends.push(friend);
  else {
    const lowest = Math.min(...friends.map(({ streak }) => streak));
    const slots = friends.flatMap(({ streak }, slot) => (streak === lowest ? [slot] : []));
    friends[slots[random16(host) % slots.length]!] = friend;
  }
}

/** GetSavedApprentices: o último formado e, de preferência, um que ele recebeu de outro treinador. */
function sharedApprentices(host: ScriptHost, { saved, slot }: NonNullable<TrainerRecords["apprentices"]>): SavedApprentice[] {
  const [last] = saved;
  const places = [0, 1].map((step) => ((step + slot) % MIXED_SLOTS) + 1);
  const mixed = places.filter((place) => saved[place] && saved[place]!.otId !== last?.otId);
  const ready = mixed.length ? mixed : places.filter((place) => saved[place]);
  // o jogo passa o primeiro lugar quatro vezes em cinco
  const other = ready.length === SHARED_APPRENTICES ? places[random16(host) > 0x3333 ? 0 : 1]! : ready[0];
  return [last, other === undefined ? undefined : saved[other]].flatMap((apprentice) => apprentice ?? []);
}

/** ReceiveApprenticeData */
function receiveApprentices(host: ScriptHost, offered: readonly SavedApprentice[]): void {
  const { state } = host;
  const saved = (state.apprentices ??= Array<null>(APPRENTICE_SLOTS).fill(null));
  const fresh = offered.filter(({ otId, number }) => !saved.some((mine) => mine?.otId === otId && mine.number === number));
  const slot = state.apprenticeSlot ?? 0;
  fresh.forEach((apprentice, index) => (saved[((fresh.length - 1 - index + slot) % MIXED_SLOTS) + 1] = structuredClone(apprentice)));
  if (fresh.length) state.apprenticeSlot = (slot + fresh.length) % MIXED_SLOTS;
}

/** ReceiveBattleTowerData e ReceiveApprenticeData, cada um de um treinador; no meio de um desafio os guardados não mudam. */
export function mixTower(host: ScriptHost, friends: readonly TrainerRecords[]): void {
  const { state } = host;
  if (state.frontier?.status || state.frontier?.team) return;
  const pick = <T>(list: readonly T[]): T | undefined => (list.length ? list[random16(host) % list.length] : undefined);
  const records = friends.flatMap(({ userId, name, tower }) => (tower?.streak ? [{ ...structuredClone(tower), userId, name }] : []));
  if (state.frontier && records.length) putFriend(host, pick(records)!);
  const apprentices = pick(friends.flatMap((friend) => (friend.apprentices?.saved.some(Boolean) ? [friend.apprentices] : [])));
  if (apprentices) receiveApprentices(host, sharedApprentices(host, apprentices));
}
