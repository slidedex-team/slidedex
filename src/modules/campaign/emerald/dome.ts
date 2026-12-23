import type { BattleDataSource } from "../../../domain/battle/data.js";
import { applyTypeCalc } from "../../../domain/battle/damage.js";
import type { SpeciesData } from "../../../domain/gamedata.js";
import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import { pokemonStats } from "../../../domain/pokemon/stats.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { NATURES, natureModifiers, STAT_KEYS, type Nature } from "../../../domain/stats.js";
import type { PokemonType } from "../../../domain/types.js";
import { getVar, halfPartyOf, pauseScript, scriptValue, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { brainParty, FRONTIER_LVL, FRONTIER_MAX_LEVEL_50, FRONTIER_MONS_HIGH_TIER, frontierLevel, friendshipFor, personalityFor, scaledTrainerId, spreadEvs, trainerIvs, TRAINER_FRONTIER_BRAIN } from "./frontierParty.js";
import { brainStatus, brainSymbol, CHALLENGE_STATUS, currentKey, facilityOf, frontierName, frontierState, modeOf, originals, trainerGfx, winStreak } from "./frontier.js";
import { frontierData, type BrainMon } from "./frontierData.js";
import type { EmeraldContext, EmeraldPart } from "./parts.js";

/** O Battle Dome (battle_dome.c): o torneio de 16, na ordem dos Random() do jogo e com os erros dele. */

export const TRAINER_PLAYER = 1023;
export const DOME_TRAINERS = 16;
export const DOME_BATTLE_PARTY_SIZE = 2;
const PARTY = 3;
const MOVES = 4;
export const DOME_FINAL = 3;
const ROUNDS = 4;
/** DOME_PLAYER_* */
const PLAYER_WON_MATCH = 1;
const PLAYER_RETIRED = 9;
const OUTCOME_FORFEITED = 9;
/** gRoundsStringTable */
export const ROUND_NAMES = ["1ª rodada", "2ª rodada", "Semifinal", "Final"];

/** sTourneyTreeTrainerIds: quem está em cada linha da chave, pela colocação no torneio. */
export const TREE_ORDER = [0, 8, 12, 4, 7, 15, 11, 3, 2, 10, 14, 6, 5, 13, 9, 1];
/** sTournamentIdToPairedTrainerIds: em que linha da chave está cada um. */
export const TREE_ROW = [0, 15, 8, 7, 3, 12, 11, 4, 1, 14, 9, 6, 2, 13, 10, 5];
/** sIdToOpponentId */
const OPPONENTS = [
  [8, 0, 4, 8],
  [9, 12, 8, 0],
  [10, 8, 12, 0],
  [11, 4, 0, 8],
  [12, 0, 4, 8],
  [13, 12, 8, 0],
  [14, 8, 12, 0],
  [15, 4, 0, 8],
  [0, 0, 4, 8],
  [1, 12, 8, 0],
  [2, 8, 12, 0],
  [3, 4, 0, 8],
  [4, 0, 4, 8],
  [5, 12, 8, 0],
  [6, 8, 12, 0],
  [7, 4, 0, 8],
];
/** sTourneyTreeTrainerOpponentIds */
const OPPONENT_ORDER = [0, 8, 4, 12, 7, 15, 3, 11, 2, 10, 6, 14, 5, 13, 1, 9];
/** A primeira partida de cada rodada, contando da primeira do torneio (sLastMatchCardNum + 1). */
export const ROUND_MATCHES = [0, 8, 12, 14, 15];

export interface DomeTrainer {
  id: number;
  /** eliminatedAt, só em quem já saiu (isEliminated). */
  out?: number;
  forfeited?: true;
}

export interface DomeState {
  /** domeLvlMode - 1 e domeBattleMode - 1. */
  lvl: number;
  mode: number;
  /** domeTrainers, na ordem da colocação. */
  trainers: DomeTrainer[];
  /** domeMonIds: as linhas de gBattleFrontierMons; o jogador e o Tucker guardam a espécie. */
  mons: number[][];
  /** domeWinningMoves: o golpe que tirou cada um do torneio. */
  moves: (string | null)[];
  /** domePlayerPartyData */
  player?: { moves: string[]; evs: number[]; nature: number }[];
  /** selectedPartyMons[3]: quais dos três lutam agora. */
  picks?: number[];
  /** gEnemyParty, montada pelo dome_initopponentparty. */
  foes?: TowerMon[];
  /** gBattleResults.lastUsedMovePlayer e lastUsedMoveOpponent */
  lastMoves?: { player?: string; foe?: string };
}

const rngOf = (host: ScriptHost): Rng => host.rng ?? cryptoRng;
const isOut = (trainer: DomeTrainer | undefined): boolean => trainer?.out !== undefined;
const idOf = (dome: DomeState, trainerId: number): number => dome.trainers.findIndex((trainer) => trainer.id === trainerId);

function speciesOf(data: BattleDataSource, dex: number): SpeciesData {
  const species = data.species(dex);
  if (!species) throw new Error("Battle Dome: espécie #" + dex + " sem dados.");
  return species;
}

function dataOf(host: ScriptHost): BattleDataSource {
  if (!host.gameData) throw new Error("O Battle Dome precisa dos dados das espécies e dos golpes.");
  return host.gameData;
}

/** GetFrontierBrainMonMove e companhia: a equipe do Tucker, pelo símbolo que o jogador disputa. */
export const tuckerMons = (state: CampaignState): BrainMon[] => frontierData().brains[1]!.mons[brainSymbol(state)]!;

/** Os três de um inscrito que não é o jogador. */
function movesOf(state: CampaignState, dome: DomeState, id: number): string[][] {
  if (dome.trainers[id]!.id === TRAINER_FRONTIER_BRAIN) return tuckerMons(state).map((mon) => mon.moves);
  return dome.mons[id]!.map((mon) => frontierData().mons[mon]!.moves);
}

/** O número de cada espécie dos três de um inscrito. */
export function speciesIn(dome: DomeState, id: number): number[] {
  const trainer = dome.trainers[id]!.id;
  return trainer === TRAINER_PLAYER || trainer === TRAINER_FRONTIER_BRAIN ? dome.mons[id]! : dome.mons[id]!.map((mon) => frontierData().mons[mon]!.species);
}

type Mode = "good" | "bad" | "ai";
/** GetTypeEffectivenessPoints: os pontos de cada "typePower" (0, 5, 10, 20, 40 e 80) e o do resto (default). */
const POINTS: Record<Mode, { by: Record<number, number>; other: number }> = {
  good: { by: { 20: 2, 40: 4, 80: 8 }, other: 0 },
  bad: { by: { 0: 8, 5: 4, 10: 2, 20: 0, 40: -2, 80: -4 }, other: 0 },
  ai: { by: { 0: -16, 5: -8, 10: 0, 20: 4, 40: 12, 80: 20 }, other: 0 },
};

/**
 * GetTypeEffectivenessPoints; sem espécie (o terceiro lugar vazio da equipe) vale a SPECIES_NONE, do tipo Normal. Contra
 * Levitate o jogo se perde: o 8 do modo "bad" cai no switch e vira 0. Com Wonder Guard nenhum golpe muda a conta.
 */
function effectivenessPoints(data: BattleDataSource, move: string, target: number | undefined, mode: Mode): number {
  const { power, type } = data.move(move)!;
  if (power === 0) return 0;
  const species = target === undefined ? undefined : speciesOf(data, target);
  const types: readonly PokemonType[] = species?.types ?? ["normal"];
  const ability = species?.abilities[0];
  let typePower = 20;
  if (ability === "levitate" && type === "ground") {
    if (mode === "bad") typePower = 8;
  } else if (ability !== "wonder-guard") {
    for (const entry of data.typeChart) {
      if (entry.attacker !== type) continue;
      for (const defender of new Set(types)) if (entry.defender === defender) typePower = Math.trunc((typePower * Math.round(entry.multiplier * 10)) / 10);
    }
  }
  return POINTS[mode].by[typePower] ?? POINTS[mode].other;
}

/** GetRandomFrontierMonFromSet */
function monFromSet(rng: Rng, trainerId: number, level: number): number {
  const { monSets, trainers } = frontierData();
  const set = monSets[trainers[trainerId]!.set]!;
  for (;;) {
    const id = set[randomCall(rng) % set.length]!;
    if (level !== FRONTIER_MAX_LEVEL_50 || id <= FRONTIER_MONS_HIGH_TIER) return id;
  }
}

/** Os três de um inscrito; species atravessa os treinadores, como no jogo, e o segundo também evita o segundo do anterior. */
function domeParty(rng: Rng, trainerId: number, level: number, species: number[]): number[] {
  const { mons } = frontierData();
  const party: number[] = [];
  while (party.length < PARTY) {
    const id = monFromSet(rng, trainerId, level);
    const mon = mons[id]!;
    if (party.some((other) => other === id || species[0] === mon.species || species[1] === mon.species || mons[other]!.item === mon.item)) continue;
    species[party.length] = mon.species;
    party.push(id);
  }
  return party;
}

/** ModifyStatByNature sobre a conta do CALC_STAT, guardada num byte. */
function domeStat(base: number, iv: number, level: number, change: number): number {
  const value = Math.trunc(((2 * base + iv) * level) / 100) + 5;
  return Math.trunc((value * (100 + change)) / 100) & 0xff;
}

/**
 * CalcDomeMonStats somado: por um erro do jogo o bit dos EVs já chegou a zero quando eles são lidos, então ninguém tem EVs,
 * e cada atributo passa por um u8.
 */
function domeMonScore(species: SpeciesData, level: number, iv: number, nature: number): number {
  const { increased, decreased } = natureModifiers(NATURES[nature]!);
  const { hp } = species.baseStats;
  const health = species.name === "shedinja" ? 1 : Math.trunc(((2 * hp + iv) * level) / 100) + level + 10;
  return STAT_KEYS.slice(1).reduce((sum, stat) => sum + domeStat(species.baseStats[stat], iv, level, stat === increased ? 10 : stat === decreased ? -10 : 0), health);
}

const typeBonus = (species: readonly SpeciesData[], level: number): number => Math.trunc((new Set(species.flatMap((entry) => entry.types)).size * level) / 20);

function trainerScore(data: BattleDataSource, trainerId: number, party: readonly number[], level: number): number {
  const mons = party.map((id) => frontierData().mons[id]!);
  const species = mons.map((mon) => speciesOf(data, mon.species));
  return mons.reduce((sum, mon, index) => sum + domeMonScore(species[index]!, level, trainerIvs(trainerId), mon.nature), typeBonus(species, level));
}

interface Entrant {
  id: number;
  mons: number[];
  score: number;
}

/** A colocação no torneio, com as trocas diretas do jogo; no empate vem antes o menor número. */
function seed(entrants: Entrant[]): void {
  for (let i = 0; i < entrants.length - 1; i++) {
    for (let j = i + 1; j < entrants.length; j++) {
      const [first, second] = [entrants[i]!, entrants[j]!];
      const tied = first.score === second.score && (second.id === TRAINER_PLAYER || first.id > second.id);
      if (first.score < second.score || tied) [entrants[i], entrants[j]] = [second, first];
    }
  }
}

const enrolled = (entrants: readonly Entrant[]): Pick<DomeState, "trainers" | "mons" | "moves"> => ({ trainers: entrants.map(({ id }) => ({ id })), mons: entrants.map(({ mons }) => mons), moves: entrants.map(() => null) });

/** InitDomeTrainers */
async function initTrainers(context: EmeraldContext): Promise<void> {
  const { host, state } = context;
  const data = dataOf(host);
  const rng = rngOf(host);
  const frontier = frontierState(state);
  // aqui gPlayerParty ainda é a equipe inteira: o nível livre segue o mais alto dos seis
  const party = (await host.partyPokemon?.()) ?? [];
  const level = frontierLevel(frontier.lvl, party.map((owned) => owned.data.level));
  const chosen = (await originals(context)).flatMap((mon) => mon ?? []);
  const species: number[] = [];
  const streak = winStreak(state);
  const entrants: Entrant[] = [];
  while (entrants.length < DOME_TRAINERS - 1) {
    // os cinco primeiros usam a faixa do torneio seguinte
    const challenge = (entrants.length < 5 ? streak + 1 : streak) & 0xff;
    let id: number;
    do id = scaledTrainerId(rng, challenge, 0);
    while (entrants.some((other) => other.id === id));
    const mons = domeParty(rng, id, level, species);
    entrants.push({ id, mons, score: trainerScore(data, id, mons, level) });
  }
  const own = chosen.map((mon) => speciesOf(data, mon.species));
  const score = chosen.reduce((sum, mon, index) => sum + Object.values(pokemonStats(mon, own[index]!)).reduce((total, stat) => total + stat, 0), typeBonus(own, level));
  entrants.unshift({ id: TRAINER_PLAYER, mons: chosen.map((mon) => mon.species), score });
  seed(entrants);
  const dome: DomeState = {
    lvl: frontier.lvl,
    mode: modeOf(state),
    ...enrolled(entrants),
    player: chosen.map((mon) => ({ moves: mon.moves.map((slot) => slot.move), evs: STAT_KEYS.map((stat) => mon.evs[stat]), nature: NATURES.indexOf(mon.nature) })),
  };
  if (brainStatus(state)) {
    // o Tucker toma o lugar do melhor colocado do outro lado da chave, e os dois só se encontram na final
    const seat = TREE_ROW[idOf(dome, TRAINER_PLAYER)]! >= DOME_TRAINERS / 2 ? 0 : 1;
    dome.trainers[seat] = { id: TRAINER_FRONTIER_BRAIN };
    dome.mons[seat] = tuckerMons(state).map((mon) => mon.species);
  }
  frontier.dome = dome;
}

/** InitRandomTourneyTreeResults: o torneio que o saguão mostra antes do primeiro do jogador, ou depois de sair sem salvar. */
function initResults(context: EmeraldContext): void {
  const { host, state } = context;
  const frontier = frontierState(state);
  if (frontier.dome && frontier.status !== CHALLENGE_STATUS.SAVING) return;
  const data = dataOf(host);
  const rng = rngOf(host);
  const species: number[] = [];
  const entrants: Entrant[] = [];
  while (entrants.length < DOME_TRAINERS) {
    const place = entrants.length;
    let id: number;
    do id = place < 5 ? randomCall(rng) % 10 : place < 15 ? (randomCall(rng) % 20) + 10 : (randomCall(rng) % 10) + 30;
    while (entrants.some((other) => other.id === id));
    const mons = domeParty(rng, id, FRONTIER_MAX_LEVEL_50, species);
    entrants.push({ id, mons, score: trainerScore(data, id, mons, FRONTIER_MAX_LEVEL_50) });
  }
  seed(entrants);
  frontier.dome = { lvl: FRONTIER_LVL.LEVEL_50, mode: 0, ...enrolled(entrants) };
  for (let round = 0; round < ROUNDS; round++) decideRound(host, frontier.dome, round);
}

/** TournamentIdOfOpponent; undefined (0xFF) = o oponente dele já saiu. */
export function opponentIn(dome: DomeState, round: number, id: number): number | undefined {
  const first = OPPONENTS[id]![round]!;
  if (round === 0) return isOut(dome.trainers[first]) ? undefined : first;
  return OPPONENT_ORDER.slice(first, first + (round === DOME_FINAL ? 8 : 4)).find((other) => other !== id && !isOut(dome.trainers[other]));
}

/** sCompetitorRangeByMatch: a rodada da partida e as linhas da chave que podem chegar nela. */
function matchRange(match: number): { round: number; rows: number[] } {
  const round = ROUND_MATCHES.findIndex((first) => match < first) - 1;
  const size = 2 << round;
  return { round, rows: TREE_ORDER.slice((match - ROUND_MATCHES[round]!) * size, (match - ROUND_MATCHES[round]! + 1) * size) };
}

export interface DomeMatch {
  /** Quem disputa: ainda no torneio primeiro, depois quem caiu nela ou mais adiante. */
  ids: number[];
  round: number;
  /** DOME_TEXT_* */
  text: number;
  winner?: number;
  move?: string | null;
}

/** BufferDomeWinString */
export function domeMatch(dome: DomeState, match: number): DomeMatch {
  const { round, rows } = matchRange(match);
  const ids = rows.filter((id) => !isOut(dome.trainers[id]));
  if (ids.length === 2) return { ids, round, text: 0 };
  let [winner] = ids;
  let move: string | null | undefined;
  let text = 0;
  for (const id of rows) {
    const { out, forfeited } = dome.trainers[id]!;
    if (out === undefined || out < round) continue;
    ids.push(id);
    if (out === round) {
      move = dome.moves[id];
      text = forfeited ? 2 : move ? 0 : 4;
    } else winner = id;
    if (ids.length === 2) break;
  }
  return { ids, round, text: text + (round === DOME_FINAL ? 2 : 1), ...(winner === undefined ? {} : { winner }), ...(move === undefined ? {} : { move }) };
}

/** GetOpposingNPCTournamentIdByRound */
function opposingIn(dome: DomeState, id: number, round: number): number {
  const { ids } = domeMatch(dome, matchOf(id, round));
  return id === ids[0] ? ids[1]! : ids[0]!;
}

/** sTrainerAndRoundToLastMatchCardNum: a partida que um inscrito disputa em cada rodada. */
export const matchOf = (id: number, round: number): number => ROUND_MATCHES[round]! + (TREE_ROW[id]! >> (round + 1));

/** GetWinningMove: o golpe que decidiu a partida entre dois inscritos. */
function winningMove(host: ScriptHost, dome: DomeState, winner: number, loser: number, round: number): string | null {
  const data = dataOf(host);
  const rng = rngOf(host);
  const { mons } = frontierData();
  const targets = dome.mons[loser]!.map((id) => mons[id]!);
  const names: (string | null)[] = [];
  const scores: number[] = [];
  let best = 0;
  let bestScore = 0;
  const moveId = (index: number): number => (names[index] ? data.move(names[index]!)!.id : 0);
  for (const known of movesOf(host.state, dome, winner)) {
    for (let slot = 0; slot < MOVES; slot++) {
      const name = known[slot] ?? null;
      const move = name === null ? { power: 0, type: "normal" as const } : data.move(name)!;
      const power = move.power === 0 ? 40 : move.power === 1 ? 60 : name === "self-destruct" || name === "explosion" ? Math.trunc(move.power / 2) : move.power;
      let score = 0;
      for (const target of targets) {
        const personality = personalityFor(rng, (value) => value % 25 === target.nature);
        const { types, abilities } = speciesOf(data, target.species);
        // abilities[1] é ABILITY_NONE em quem só tem uma: metade das vezes o jogo esquece a habilidade
        const ability = (personality & 1 ? abilities[1] : abilities[0]) ?? "none";
        const hit = applyTypeCalc(data.typeChart, 0, { types: [move.type, move.type] }, { types: [types[0]!, types[1] ?? types[0]!], ability }, move.type, move.power);
        if (hit.noEffect || hit.wonderGuard) continue;
        score += hit.superEffective ? power * 2 : hit.notVeryEffective ? Math.trunc(power / 2) : power;
      }
      const index = names.push(name) - 1;
      scores.push(score);
      if (bestScore < score) {
        best = index;
        bestScore = score;
      } else if (bestScore === score && moveId(best) < moveId(index)) best = index;
    }
  }
  // sem repetir o golpe das rodadas anteriores; por um erro do jogo a rodada logo antes desta não conta
  const previous = Array.from({ length: Math.max(0, round - 1) }, (_, earlier) => dome.moves[opposingIn(dome, winner, earlier)] ?? null);
  let index = best;
  while (round === 0 || previous.includes(names[index]!)) {
    scores[index] = 0;
    index = 0;
    if (!scores.some((score) => score > 0)) break;
    for (let other = 1; other < scores.length; other++) {
      if (scores[index]! < scores[other]! || (scores[index] === scores[other] && moveId(index) < moveId(other))) index = other;
    }
  }
  return names[scores[index] ? index : best]!;
}

function eliminate(host: ScriptHost, dome: DomeState, loser: number, winner: number, round: number): void {
  dome.trainers[loser]!.out = round;
  dome.moves[loser] = winningMove(host, dome, winner, loser, round);
}

/** DecideRoundWinners: as partidas sem o jogador. Os pontos não voltam a zero de uma partida para a outra (erro do jogo). */
export function decideRound(host: ScriptHost, dome: DomeState, round: number): void {
  const data = dataOf(host);
  const rng = rngOf(host);
  let points1 = 0;
  let points2 = 0;
  const strength = (id: number, other: number): number => {
    const targets = speciesIn(dome, other);
    const total = movesOf(host.state, dome, id).reduce((sum, moves, index) => {
      const hits = moves.reduce((points, move) => targets.reduce((each, target) => each + effectivenessPoints(data, move, target, "ai"), points), 0);
      return sum + hits + Math.trunc(Object.values(speciesOf(data, speciesIn(dome, id)[index]!).baseStats).reduce((base, stat) => base + stat, 0) / 10);
    }, 0);
    return total + (randomCall(rng) & 0x1f) + id;
  };
  for (const [id, trainer] of dome.trainers.entries()) {
    if (isOut(trainer) || trainer.id === TRAINER_PLAYER) continue;
    const other = opponentIn(dome, round, id);
    if (other === undefined) continue;
    if (trainer.id === TRAINER_FRONTIER_BRAIN) eliminate(host, dome, other, id, round);
    else if (dome.trainers[other]!.id === TRAINER_FRONTIER_BRAIN) eliminate(host, dome, id, other, round);
    else {
      points1 += strength(id, other);
      points2 += strength(other, id);
      if (points1 > points2 || (points1 === points2 && id > other)) eliminate(host, dome, other, id, round);
      else eliminate(host, dome, id, other, round);
    }
  }
}

/** ResolveDomeRoundWinners */
function resolveWinners(host: ScriptHost, result: number): void {
  const { state } = host;
  const frontier = frontierState(state);
  const dome = frontier.dome!;
  const won = result === PLAYER_WON_MATCH;
  const loser = idOf(dome, won ? frontier.opponent : TRAINER_PLAYER);
  dome.trainers[loser]!.out = frontier.battle;
  dome.moves[loser] = (won ? dome.lastMoves?.player : dome.lastMoves?.foe) ?? null;
  if (won) {
    if (frontier.battle < DOME_FINAL) decideRound(host, dome, frontier.battle);
    return;
  }
  if (Number(getVar(state, "SLIDEDEX_BATTLE_OUTCOME")) === OUTCOME_FORFEITED || result === PLAYER_RETIRED) dome.trainers[loser]!.forfeited = true;
  for (let round = frontier.battle; round < ROUNDS; round++) decideRound(host, dome, round);
}

/** SelectOpponentMons_Good e _Bad: os dois que mais (ou menos) acertam a equipe do jogador; undefined = empate dos três. */
function selectMons(host: ScriptHost, id: number, mode: "good" | "bad", allowRandom: boolean): number[] | undefined {
  const { state } = host;
  const { dome, team = [] } = frontierState(state);
  const data = dataOf(host);
  const rng = rngOf(host);
  const points = movesOf(state, dome!, id).map((moves) => moves.reduce((sum, move) => sum + [0, 1, 2].reduce((each, slot) => each + effectivenessPoints(data, move, team[slot]?.species, mode), 0), 0));
  if (points[0] === points[1] && points[0] === points[2]) {
    if (!allowRandom) return undefined;
    const chosen = new Set<number>();
    while (chosen.size < DOME_BATTLE_PARTY_SIZE) {
      const pick = randomCall(rng) & PARTY;
      if (pick !== PARTY) chosen.add(pick);
    }
    return [...chosen];
  }
  const order = [0, 1, 2];
  const swap = (i: number, j: number) => {
    [points[i], points[j]] = [points[j]!, points[i]!];
    [order[i], order[j]] = [order[j]!, order[i]!];
  };
  for (let i = 0; i < DOME_BATTLE_PARTY_SIZE; i++) {
    for (let j = i + 1; j < PARTY; j++) {
      if (points[i]! < points[j]!) swap(i, j);
      if (points[i] === points[j] && randomCall(rng) & 1) swap(i, j);
    }
  }
  return order.slice(0, DOME_BATTLE_PARTY_SIZE);
}

/** GetDomeTrainerSelectedMons: as posições dos dois que lutam, na ordem da equipe. */
function selectedMons(host: ScriptHost, id: number): number[] {
  const good = randomCall(rngOf(host)) & 1;
  const chosen = selectMons(host, id, good ? "good" : "bad", false) ?? selectMons(host, id, good ? "bad" : "good", true)!;
  return chosen.sort((a, b) => a - b);
}

/** CreateDomeOpponentMons. Os IVs saem da colocação no torneio, e não do treinador: por esse erro são sempre 3. */
function opponentMons(host: ScriptHost): TowerMon[] {
  const rng = rngOf(host);
  const { dome, opponent } = frontierState(host.state);
  const id = idOf(dome!, opponent);
  const chosen = selectedMons(host, id);
  const otId = rng.next32() >>> 0;
  if (randomCall(rng) % 10 <= 5) chosen.reverse();
  return chosen.map((slot) => {
    const mon = frontierData().mons[dome!.mons[id]![slot]!]!;
    const personality = personalityFor(rng, (value) => value % 25 === mon.nature);
    return { species: mon.species, heldItem: mon.item, moves: mon.moves, evs: spreadEvs(mon.evs), ivs: Array<number>(6).fill(trainerIvs(id)), abilityNum: personality & 1, personality, otId, nickname: "", friendship: friendshipFor(mon.moves) };
  });
}

/** A equipe da batalha: a que o script já montou ou, contra o Tucker, os dois que ele escolhe na hora. */
export function domeFoes(host: ScriptHost): TowerMon[] {
  const { state } = host;
  const { dome, opponent } = frontierState(state);
  if (opponent !== TRAINER_FRONTIER_BRAIN) return dome!.foes ?? opponentMons(host);
  const team = tuckerMons(state);
  return brainParty(rngOf(host), selectedMons(host, idOf(dome!, opponent)).map((slot) => team[slot]!));
}

/** Os dois que lutam, como estão na equipe de verdade. */
async function pickedOriginals(context: EmeraldContext) {
  const before = await originals(context);
  return (frontierState(context.state).dome?.picks ?? []).map((slot) => before[slot]);
}

const numberOf = (value: boolean | undefined): number => Number(value ?? false);

export const domePart: EmeraldPart = {
  async command(context, op, args) {
    if (!op.startsWith("dome_")) return undefined;
    const { host, state, run, collectText } = context;
    const { vars, strVars } = state;
    const frontier = frontierState(state);
    const { dome } = frontier;
    const record = (list: "domeAttempted" | "domeWon", key: string) => {
      const keys = (frontier[list] ?? []).filter((other) => other !== key);
      frontier[list] = Number(scriptValue(host, args[1])) ? [...keys, key] : keys;
    };
    switch (op) {
      case "dome_get":
        switch (args[0]) {
          case "DOME_DATA_ATTEMPTED_CHALLENGE":
            vars.VAR_RESULT = numberOf(frontier.domeAttempted?.includes(currentKey(state)));
            return "next";
          case "DOME_DATA_HAS_WON_CHALLENGE":
            vars.VAR_RESULT = numberOf(frontier.domeWon?.includes(currentKey(state)));
            return "next";
          case "DOME_DATA_PREV_TOURNEY_TYPE":
            vars.VAR_RESULT = dome ? dome.lvl * 2 + dome.mode : 0;
            return "next";
          default:
            return undefined;
        }
      case "dome_set":
        if (args[0] === "DOME_DATA_ATTEMPTED_CHALLENGE") record("domeAttempted", currentKey(state));
        else if (args[0] === "DOME_DATA_HAS_WON_CHALLENGE") record("domeWon", currentKey(state));
        else if (args[0] === "DOME_DATA_SELECTED_MONS") dome!.picks = halfPartyOf(state).map((id) => frontier.selected.indexOf(id)).filter((slot) => slot >= 0);
        else return undefined;
        return "next";
      case "dome_inittrainers":
        await initTrainers(context);
        return "next";
      case "dome_initresultstree":
        initResults(context);
        return "next";
      case "dome_settrainers":
        return "next";
      case "dome_getroundtext":
      case "dome_getopponentname":
        strVars.STR_VAR_1 = ROUND_NAMES[frontier.battle] ?? "";
        if (op === "dome_getopponentname") strVars.STR_VAR_2 = frontierName(frontier.opponent, facilityOf(state));
        return "next";
      case "dome_getwinnersname":
        strVars.STR_VAR_1 = dome ? domeName(host, dome, dome.trainers.findIndex((trainer) => !isOut(trainer))) : "";
        return "next";
      case "dome_setopponent": {
        const other = opponentIn(dome!, frontier.battle, idOf(dome!, TRAINER_PLAYER));
        frontier.opponent = dome!.trainers[other!]!.id;
        return "next";
      }
      case "dome_setopponentgfx":
        vars.VAR_OBJ_GFX_ID_0 = frontier.opponent === TRAINER_FRONTIER_BRAIN ? frontierData().brains[1]!.gfx : trainerGfx(frontier.opponent);
        return "next";
      case "dome_reduceparty":
        frontier.team = dome!.picks!.flatMap((slot) => frontier.team?.[slot] ?? []);
        return "next";
      case "dome_initopponentparty":
        dome!.foes = opponentMons(host);
        return "next";
      case "dome_restorehelditems": {
        const before = await pickedOriginals(context);
        frontier.team?.forEach((mon, index) => (mon.heldItem = before[index]?.heldItem ?? null));
        return "next";
      }
      case "dome_resetsketch": {
        const before = await pickedOriginals(context);
        frontier.team?.forEach((mon, index) => {
          const known = before[index]?.moves.map((slot) => slot.move);
          if (known) mon.moves = mon.moves.map((slot) => (known.includes(slot.move) ? slot : { move: "sketch", pp: 1, ppUps: 0 }));
        });
        return "next";
      }
      case "dome_resolvewinners":
        resolveWinners(host, Number(scriptValue(host, args[0])));
        delete dome!.foes;
        return "next";
      case "dome_compareseeds":
        vars.VAR_RESULT = idOf(dome!, frontier.opponent) > idOf(dome!, TRAINER_PLAYER) ? 1 : 2;
        return "next";
      case "dome_showopponentinfo":
        if (!collectText) return "next";
        return pauseScript(host, run, { kind: "frontier", screen: "dome", cursor: TREE_ROW[opponentIn(dome!, frontier.battle, idOf(dome!, TRAINER_PLAYER))!]!, card: "opponent" });
      case "dome_showtourneytree":
      case "dome_showstatictourneytree":
        if (!collectText) return "next";
        return pauseScript(host, run, { kind: "frontier", screen: "dome", cursor: 0, ...(op === "dome_showstatictourneytree" ? { still: true } : {}) });
      case "dome_showprevtourneytree":
        frontier.lvl = dome?.lvl ?? FRONTIER_LVL.LEVEL_50;
        frontier.battle = DOME_FINAL;
        if (!collectText) return "next";
        return pauseScript(host, run, { kind: "frontier", screen: "dome", cursor: 0, previous: true });
      default:
        return undefined;
    }
  },
  async special(_context, name) {
    return name === "DoDomeConfetti" ? "next" : undefined;
  },
};

/** CopyDomeTrainerName */
export function domeName(host: Pick<ScriptHost, "playerName">, dome: DomeState, id: number): string {
  const trainer = dome.trainers[id]?.id;
  if (trainer === undefined) return "";
  return trainer === TRAINER_PLAYER ? host.playerName : frontierName(trainer, 1);
}

/** O estilo de batalha pelas características dos golpes (sBattleStyleMovePoints e sBattleStyleThresholds): DOME_BATTLE_STYLE_*. */
export function battleStyleOf(moves: readonly string[]): number {
  const { styles, thresholds } = frontierData().dome;
  const points = Array<number>(16).fill(0);
  for (const move of moves) for (const point of styles[move] ?? []) points[point]!++;
  return thresholds.findIndex((limits) => limits.every(([point, least]) => points[point]! >= least));
}

/** sStatTextOffsets */
const STAT_TEXTS = [0, 5, 9, 12, 14];

/** O texto dos atributos (sBattleDomeOpponentStatsTexts) pelos EVs e pela natureza dos três, com as contas do jogo. */
export function statsTextOf(mons: readonly { evs: readonly number[]; nature: number }[]): number {
  const totals = Array<number>(6).fill(0);
  const lowered = Array<number>(6).fill(0);
  for (const { evs, nature } of mons) {
    const { increased, decreased } = natureModifiers(NATURES[nature] as Nature);
    for (const [index, stat] of STAT_KEYS.entries()) {
      const change = stat === increased ? 110 : stat === decreased ? 90 : 100;
      if (stat === decreased) lowered[index]!++;
      totals[index]! += Math.trunc((evs[index]! * change) / 100);
    }
  }
  const sum = totals.reduce((total, stat) => total + stat, 0);
  const percents = totals.map((stat) => (sum ? Math.trunc((stat * 100) / sum) : 0));
  let good: number[] = [];
  let bad: number[] = [];
  for (const [stat, percent] of percents.entries()) {
    if (percent > 29) {
      if (good.length < 2) good.push(stat);
      // aqui o jogo compara a porcentagem com o número do atributo, e não com a porcentagem dele
      else if (good[0]! < percent) good = good[1]! >= percent || good[0]! < good[1]! ? [good[1]!, stat] : [good[0]!, stat];
      else if (good[1]! < percent) good = [good[0]!, stat];
    }
    if (percent === 0) {
      if (bad.length < 2) bad.push(stat);
      else {
        const [first, second] = bad.map((other) => lowered[other]!) as [number, number];
        if (lowered[stat]! >= 2 || (lowered[stat] === 1 && first === 0)) bad = [bad[1]!, stat];
        else if (lowered[stat] === 1 && second === 0) bad = [bad[0]!, stat];
      }
    }
  }
  if (good.length === 2) return STAT_TEXTS[good[0]!]! + good[1]! - good[0]! - 1;
  if (good.length === 1) return 15 + good[0]!;
  if (bad.length === 2) return 21 + STAT_TEXTS[bad[0]!]! + bad[1]! - bad[0]! - 1;
  if (bad.length === 1) return 36 + bad[0]!;
  return 42;
}
