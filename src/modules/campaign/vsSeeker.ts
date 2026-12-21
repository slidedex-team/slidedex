import type { Rng } from "../../domain/pokemon/types.js";
import { randomCall } from "../../domain/pokemon/rng.js";
import { REMATCHES } from "./rematches.js";
import { currentMap, hasFlag, objectPosition, objectVisible, scriptTrainer, trainerFlag, type ScriptHost } from "./script.js";
import type { CampaignState } from "./state.js";
import type { World, WorldMap } from "./world.js";

/** Passos para carregar a bateria do VS Seeker e para as revanches pararem de valer. */
export const VS_SEEKER_STEPS = 100;
const MAX_REMATCH_PARTIES = 6;

/** TryGetRematchTrainerIdGivenGameState: cada fase de revanche só abre depois deste ponto do jogo. */
const TIER_GATES = ["", "FLAG_GOT_VS_SEEKER", "FLAG_WORLD_MAP_CELADON_CITY", "FLAG_WORLD_MAP_FUCHSIA_CITY", "FLAG_SYS_GAME_CLEAR", "FLAG_SYS_CAN_LINK_WITH_RS"];

function entryOf(base: string) {
  return REMATCHES.find((entry) => entry.trainers[0] === base);
}

/** Este treinador tem revanches na tabela (GetRematchIdx). */
export function hasRematches(base: string): boolean {
  return entryOf(base) !== undefined;
}

/** GetNextAvailableRematchTrainer: a próxima fase ainda não enfrentada (0 = nenhuma). */
export function nextRematchTier(state: CampaignState, base: string): number {
  const entry = entryOf(base);
  if (!entry) return 0;
  for (let tier = 1; tier < MAX_REMATCH_PARTIES; tier++) {
    const trainer = entry.trainers[tier];
    if (trainer === undefined) return tier - 1;
    if (trainer === null || hasFlag(state, trainerFlag(trainer))) continue;
    return tier;
  }
  return MAX_REMATCH_PARTIES - 1;
}

/** GetRematchTrainerId: o time da revanche, voltando para uma fase anterior se o jogo ainda não chegou nesta. */
export function rematchTrainer(state: CampaignState, base: string): string | undefined {
  const entry = entryOf(base);
  let tier = nextRematchTier(state, base);
  if (!entry || tier === 0) return undefined;
  const gate = TIER_GATES[tier];
  if (gate && !hasFlag(state, gate)) {
    let lower = tier;
    tier = 0;
    while (--lower !== 0) {
      if (entry.trainers[lower] !== null) {
        tier = lower;
        break;
      }
    }
  }
  return entry.trainers[tier] ?? undefined;
}

/** IsThisTrainerRematchable: o VS Seeker marcou este personagem para a revanche. */
export function wantsRematch(state: CampaignState, objectId: string | number | undefined): boolean {
  return objectId !== undefined && Boolean(state.session.rematches?.[String(objectId)]);
}

interface NearbyTrainer {
  id: string;
  trainer: string;
  x: number;
  y: number;
}

/** GatherNearbyTrainerInfo + IsTrainerVisibleOnScreen: treinadores do mapa a até 7 blocos de lado e 5 de altura. */
function nearbyTrainers(world: World, state: CampaignState): NearbyTrainer[] {
  const map = currentMap({ world, state });
  const result: NearbyTrainer[] = [];
  for (const object of map.objects) {
    if (object.trainerType !== "TRAINER_TYPE_NORMAL" && object.trainerType !== "TRAINER_TYPE_BURIED") continue;
    if (!objectVisible(state, object)) continue;
    const first = world.scripts.scripts[object.script]?.[0]?.[0];
    if (!first?.startsWith("trainerbattle")) continue;
    const trainer = scriptTrainer(world, object.script) ?? world.scripts.scripts[object.script]?.[0]?.[1];
    if (!trainer) continue;
    const position = objectPosition(state, object);
    if (Math.abs(position.x - state.player.x) > 7 || Math.abs(position.y - state.player.y) > 5) continue;
    result.push({ id: object.id, trainer, x: position.x, y: position.y });
  }
  return result;
}

export function trainerDisplayName(trainer: string): string {
  return trainer
    .replace(/^TRAINER_/, "")
    .replace(/_\d+$/, "")
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export type VsSeekerResult =
  | { kind: "not-here" }
  | { kind: "not-charged"; steps: number }
  | { kind: "no-one" }
  | { kind: "not-ready" }
  | { kind: "unfought"; trainers: string[] }
  | { kind: "rematch"; trainers: string[] };

/** Mapas de rota, cidade ou vila em que FieldUseFunc_VsSeeker mesmo assim diz que não é hora de usar. */
const VS_SEEKER_BLOCKED = new Set(["MAP_VIRIDIAN_FOREST", "MAP_MT_EMBER_EXTERIOR", "MAP_THREE_ISLAND_BERRY_FOREST", "MAP_SIX_ISLAND_PATTERN_BUSH"]);

/** FieldUseFunc_VsSeeker: só nas rotas, cidades e vilas (fora a Viridian Forest, o Mt. Ember, a Berry Forest e o Pattern Bush). */
export function vsSeekerUsable(map: Pick<WorldMap, "id" | "type">): boolean {
  return (map.type === "MAP_TYPE_ROUTE" || map.type === "MAP_TYPE_TOWN" || map.type === "MAP_TYPE_CITY") && !VS_SEEKER_BLOCKED.has(map.id);
}

/** Task_VsSeeker_0 / GetVsSeekerResponseInArea: liga o VS Seeker e vê quem quer revanche (70% cada). */
export function useVsSeeker(host: Pick<ScriptHost, "world" | "state">, rng: Rng): VsSeekerResult {
  const { world, state } = host;
  if (!vsSeekerUsable(currentMap(host))) return { kind: "not-here" };
  const charged = state.vsSeekerSteps ?? 0;
  if (charged < VS_SEEKER_STEPS) return { kind: "not-charged", steps: VS_SEEKER_STEPS - charged };
  const near = nearbyTrainers(world, state);
  if (!near.some((entry) => !hasFlag(state, trainerFlag(entry.trainer)) || nextRematchTier(state, entry.trainer) !== 0)) return { kind: "no-one" };
  state.vsSeekerSteps = 0;
  const wanting: NearbyTrainer[] = [];
  const unfought: NearbyTrainer[] = [];
  near.forEach((entry, index) => {
    if (!hasFlag(state, trainerFlag(entry.trainer))) {
      unfought.push(entry);
      return;
    }
    if (nextRematchTier(state, entry.trainer) === 0) return;
    let roll = randomCall(rng) % 100;
    // GetCurVsSeekerResponse: outro personagem com o mesmo treinador já respondeu antes
    const earlier = near.slice(0, index).find((other) => other.trainer === entry.trainer);
    if (earlier) roll = wanting.some((other) => other.trainer === entry.trainer) ? 100 : 0;
    if (roll >= 30) wanting.push(entry);
  });
  if (wanting.length) {
    // FLAG_SYS_VS_SEEKER_CHARGING: as revanches valem até o jogador andar mais 100 passos ou sair do mapa
    state.session.vsCharge = 0;
    const rematches = (state.session.rematches ??= {});
    for (const entry of near) {
      if (wanting.some((other) => other.trainer === entry.trainer)) rematches[entry.id] = nextRematchTier(state, entry.trainer);
    }
    return { kind: "rematch", trainers: [...new Set(wanting.map((entry) => trainerDisplayName(entry.trainer)))] };
  }
  if (unfought.length) return { kind: "unfought", trainers: [...new Set(unfought.map((entry) => trainerDisplayName(entry.trainer)))] };
  return { kind: "not-ready" };
}

/** UpdateVsSeekerStepCounter: carrega a bateria e conta os passos até as revanches pararem de valer. */
export function vsSeekerStep(state: CampaignState, hasVsSeeker: boolean): boolean {
  if (hasVsSeeker && (state.vsSeekerSteps ?? 0) < VS_SEEKER_STEPS) state.vsSeekerSteps = (state.vsSeekerSteps ?? 0) + 1;
  if (state.session.vsCharge === undefined) return false;
  if (state.session.vsCharge < VS_SEEKER_STEPS) state.session.vsCharge++;
  if (state.session.vsCharge < VS_SEEKER_STEPS) return false;
  delete state.session.vsCharge;
  delete state.session.rematches;
  return true;
}

/** Texto do VS Seeker (data/text/trainers.inc). */
export function vsSeekerText(result: VsSeekerResult): string {
  switch (result.kind) {
    case "not-here":
      return "O Professor Oak avisa: não é hora de usar isso!";
    case "not-charged":
      return "A bateria não está carregada o bastante. Passos que faltam para carregar: " + result.steps + ".";
    case "no-one":
      return "Não há Treinadores por perto que possam batalhar… O VS Seeker foi desligado.";
    case "not-ready":
      return "Os outros Treinadores não parecem prontos para batalhar. Vamos esperar um pouco.";
    case "unfought":
      return "❗ " + result.trainers.join(", ") + (result.trainers.length > 1 ? " ainda não batalharam" : " ainda não batalhou") + " com você.";
    case "rematch":
      return "‼️ O VS Seeker apitou! " + result.trainers.join(", ") + (result.trainers.length > 1 ? " querem" : " quer") + " revanche. Fale com quem levantou a mão.";
  }
}
