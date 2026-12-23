import { getVar, hasFlag, setFlag, trainerFlag, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { MATCH_CALL, type Rematch } from "./matchCallData.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { gameStat } from "./tv.js";

/** As revanches do Emerald (battle_setup.c e gym_leader_rematch.c): quem quer outra batalha e com qual equipe. */

export interface MatchCallState {
  /** trainerRematches: quem quer revanche (REMATCH_*) e a fase dela. */
  wants: Record<string, number>;
  /** trainerRematchStepCounter: com 255 passos, os treinadores do próximo mapa podem querer revanche. */
  steps: number;
  /** sMatchCallState: os passos até a próxima ligação possível e o minuto da última. */
  callSteps: number;
  minutes?: number;
}

type Host = Pick<ScriptHost, "state" | "rng">;

const STEP_COUNTER_MAX = 255;
/** REMATCH_SPECIAL_TRAINER_START: antes dele vêm os treinadores das rotas; depois, os líderes e a Elite Four. */
const WALLY = "REMATCH_WALLY_VR";
const ELITE_FOUR = "REMATCH_SIDNEY";
const LEADERS = ["ROXANNE", "BRAWLY", "WATTSON", "FLANNERY", "NORMAN", "WINONA", "TATE_AND_LIZA", "JUAN"].map((name) => "REMATCH_" + name);

export const matchCallOf = (state: CampaignState): MatchCallState => (state.matchCall ??= { wants: {}, steps: 0, callSteps: 0 });
export const wantsRematch = (state: Pick<CampaignState, "matchCall">, id: string): boolean => Boolean(state.matchCall?.wants[id]);

const indexOf = (id: string) => MATCH_CALL.rematches.findIndex((entry) => entry.id === id);
/** Os treinadores das rotas, que ligam sozinhos: sem o Wally, os líderes e a Elite Four. */
export const routeTrainers = (): Rematch[] => MATCH_CALL.rematches.slice(0, indexOf(WALLY));
export const rematchOf = (id: string): Rematch | undefined => MATCH_CALL.rematches.find((entry) => entry.id === id);
/** FirstBattleTrainerIdToRematchTableId */
export const rematchByTrainer = (trainer: string): Rematch | undefined => MATCH_CALL.rematches.find((entry) => entry.trainers[0] === trainer);
/** TrainerIdToRematchTableId: qualquer uma das equipes dele. */
const rematchByTeam = (trainer: string) => MATCH_CALL.rematches.find((entry) => entry.trainers.includes(trainer));

export const hasFought = (state: CampaignState, trainer: string): boolean => hasFlag(state, trainerFlag(trainer));

/** TRAINER_REGISTERED_FLAGS_START + a posição na tabela. */
export const registeredFlag = (trainer: string): string => "FLAG_SLIDEDEX_MATCH_CALL_" + trainer.replace(/^TRAINER_/, "");
export const isRegistered = (state: CampaignState, entry: Rematch): boolean => hasFlag(state, registeredFlag(entry.trainers[0]!));

const hasFiveBadges = (state: CampaignState) => Array.from({ length: 8 }, (_, index) => "FLAG_BADGE0" + (index + 1) + "_GET").filter((flag) => hasFlag(state, flag)).length >= 5;

/** A primeira equipe ainda não vencida a partir de uma posição (o tamanho da tabela quando venceu todas). */
function nextTeam(state: CampaignState, entry: Rematch, from: number): number {
  const next = entry.trainers.findIndex((trainer, index) => index >= from && !hasFought(state, trainer));
  return next < 0 ? entry.trainers.length : next;
}

/** UpdateRematchIfDefeated: quem ligou pedindo batalha passa a querer revanche. */
export function askIfDefeated(state: CampaignState, entry: Rematch): void {
  if (hasFought(state, entry.trainers[0]!)) matchCallOf(state).wants[entry.id] = nextTeam(state, entry, 1);
}

/** GetRematchTrainerIdFromTable: a equipe da próxima revanche; vencidas todas, a última de novo. */
export function rematchTeam(state: CampaignState, base: string): string | undefined {
  const entry = rematchByTrainer(base);
  return entry && (entry.trainers[nextTeam(state, entry, 1)] ?? entry.trainers.at(-1));
}

/** GetLastBeatenRematchTrainerId: a equipe mais forte que o jogador já venceu. */
export function lastBeatenTeam(state: CampaignState, entry: Rematch): string {
  return entry.trainers[nextTeam(state, entry, 1) - 1]!;
}

/** CountBattledRematchTeams: quantas equipes já foram vencidas, contando a da primeira batalha. */
export const battledTeams = (state: CampaignState, entry: Rematch): number => nextTeam(state, entry, 0);

/** IncrementRematchStepCounter */
export function countRematchStep(state: CampaignState, steps: number): void {
  if (hasFiveBadges(state)) matchCallOf(state).steps = Math.min(STEP_COUNTER_MAX, matchCallOf(state).steps + steps);
}

/** TryUpdateRandomTrainerRematches: ao entrar no mapa, cada registrado dali tem 31% de chance de querer revanche. */
export function updateRematchesOnMap(host: Host, map: string): void {
  const { state } = host;
  if (!hasFiveBadges(state) || matchCallOf(state).steps < STEP_COUNTER_MAX) return;
  let updated = false;
  for (const entry of MATCH_CALL.rematches.slice(0, indexOf(WALLY) + 1)) {
    if (entry.map !== map || (entry.id === WALLY && !hasFlag(state, "FLAG_DEFEATED_WALLY_VICTORY_ROAD"))) continue;
    if (wantsRematch(state, entry.id)) updated = true;
    else if (isRegistered(state, entry) && random16(host) % 100 <= 30) {
      matchCallOf(state).wants[entry.id] = nextTeam(state, entry, 1);
      updated = true;
    }
  }
  if (updated) matchCallOf(state).steps = 0;
}

/** UpdateGymLeaderRematch: depois da Liga, 31% das vezes um dos líderes com menos revanches vencidas quer outra batalha. */
function updateLeaderRematches(host: Host): void {
  const { state } = host;
  if (!hasFlag(state, "FLAG_SYS_GAME_CLEAR") || random16(host) % 100 > 30) return;
  const wattson = hasFlag(state, "FLAG_WATTSON_REMATCH_AVAILABLE");
  const free = LEADERS.flatMap((id) => {
    const entry = wattson || id !== "REMATCH_WATTSON" ? rematchOf(id) : undefined;
    return entry && !wantsRematch(state, id) ? [{ id, team: battledTeams(state, entry) }] : [];
  });
  const lowest = Math.min(5, ...free.map(({ team }) => team));
  const ready = free.filter(({ team }) => team === lowest);
  // antes de New Mauville só valem as primeiras revanches
  if (!ready.length || lowest > (wattson ? 5 : 1)) return;
  matchCallOf(state).wants[ready[random16(host) % ready.length]!.id] = lowest;
}

/** GAME_STAT_*_BATTLES: a cada 60 batalhas selvagens ou 20 contra treinadores, um líder pode querer revanche. */
export function countBattle(host: Host, kind: "WILD" | "TRAINER"): void {
  const { state } = host;
  for (const stat of ["TOTAL", kind]) state.vars["SLIDEDEX_STAT_" + stat + "_BATTLES"] = gameStat(state, stat + "_BATTLES") + 1;
  if (gameStat(state, kind + "_BATTLES") % (kind === "WILD" ? 60 : 20) === 0) updateLeaderRematches(host);
}

/** RegisterTrainerInMatchCall e HandleRematchVarsOnBattleEnd: quem perdeu entra no Match Call, e a revanche feita deixa de valer. */
export function afterTrainerWin(state: CampaignState, trainer: string): void {
  if (hasFlag(state, "FLAG_HAS_MATCH_CALL") && rematchByTrainer(trainer)) setFlag(state, registeredFlag(trainer));
  const entry = rematchByTeam(trainer);
  if (entry && state.matchCall && trainer !== entry.trainers[0]) delete state.matchCall.wants[entry.id];
}

/** REMATCH_ELITE_FOUR_ENTRIES: a Elite Four está na tabela, mas nunca pede revanche. */
export const canWantRematch = (id: string): boolean => indexOf(id) < indexOf(ELITE_FOUR);

/** ShouldTryRematchBattle: ele quer revanche, ou já perdeu uma e usa as falas de quem é rival de longa data. */
function triesRematch(state: CampaignState, base: string): boolean {
  const entry = rematchByTrainer(base);
  return Boolean(entry && (wantsRematch(state, entry.id) || hasFought(state, entry.trainers[1]!)));
}

/** IsTrainerReadyForRematch */
export function readyForRematch(state: CampaignState, trainer: string): boolean {
  const entry = rematchByTeam(trainer);
  return Boolean(entry && wantsRematch(state, entry.id));
}

export const REMATCH_PART: EmeraldPart = {
  async special({ state }, name, result) {
    const opponent = String(getVar(state, "TRAINER_BATTLE_OPPONENT_A"));
    if (name === "ShouldTryRematchBattle") result(triesRematch(state, opponent) ? 1 : 0);
    else if (name === "IsTrainerReadyForRematch") result(readyForRematch(state, opponent) ? 1 : 0);
    else return undefined;
    return "next";
  },
};
