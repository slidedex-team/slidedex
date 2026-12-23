import type { BattleEnvironment, FieldWeather } from "../../domain/battle/types.js";
import type { Facing } from "./state.js";

/** Os blocos que só o Emerald usa (metatile_behavior.c): o motor pergunta pelo nome MB_*, e em Kanto nenhum mapa tem estes. */

/** IsWarpDoor, IsNonAnimDoor, IsMtPyreHole e as setas da Shoal Cave e do Abandoned Ship: onde um warp leva a algum lugar. */
export const HOENN_WARP_TILES = ["MB_ANIMATED_DOOR", "MB_NON_ANIMATED_DOOR", "MB_WATER_DOOR", "MB_MT_PYRE_HOLE", "MB_SHOAL_CAVE_ENTRANCE", "MB_STAIRS_OUTSIDE_ABANDONED_SHIP"];

/** Task_ExitDoor e Task_ExitNonAnimDoor: saindo por uma porta o jogador dá um passo para fora dela. */
export function doorExit(name: string | undefined): Facing | undefined {
  if (name === "MB_WARP_DOOR" || name === "MB_ANIMATED_DOOR" || name === "MB_PETALBURG_GYM_DOOR" || name === "MB_NON_ANIMATED_DOOR" || name === "MB_WATER_DOOR") return "down";
  return name === "MB_DEEP_SOUTH_WARP" ? "up" : undefined;
}

const BLOCKED: Record<string, readonly Facing[]> = {
  MB_IMPASSABLE_EAST: ["right"],
  MB_IMPASSABLE_WEST: ["left"],
  MB_IMPASSABLE_NORTH: ["up"],
  MB_IMPASSABLE_SOUTH: ["down"],
  MB_IMPASSABLE_NORTHEAST: ["up", "right"],
  MB_IMPASSABLE_NORTHWEST: ["up", "left"],
  MB_IMPASSABLE_SOUTHEAST: ["down", "right"],
  MB_IMPASSABLE_SOUTHWEST: ["down", "left"],
  MB_IMPASSABLE_WEST_AND_EAST: ["left", "right"],
  MB_IMPASSABLE_SOUTH_AND_NORTH: ["up", "down"],
  MB_SECRET_BASE_BREAKABLE_DOOR: ["left", "right"],
};
const OPPOSITE: Record<Facing, Facing> = { up: "down", down: "up", left: "right", right: "left" };

/** IsMetatileDirectionallyImpassable: o lado fechado do bloco de onde sai ou do bloco em que entra. */
export function sideBlocked(from: string | undefined, to: string | undefined, facing: Facing): boolean {
  return Boolean((from && BLOCKED[from]?.includes(facing)) || (to && BLOCKED[to]?.includes(OPPOSITE[facing])));
}

/** ForcedMovement_Slide*, _Walk* e _MuddySlope: o bloco empurra para um lado até o jogador sair dele (a rampa de lama só se sobe de Mach Bike). */
export const PUSHES: Record<string, Facing> = {
  MB_SLIDE_SOUTH: "down",
  MB_SLIDE_NORTH: "up",
  MB_SLIDE_WEST: "left",
  MB_SLIDE_EAST: "right",
  MB_WALK_SOUTH: "down",
  MB_WALK_NORTH: "up",
  MB_WALK_WEST: "left",
  MB_WALK_EAST: "right",
  MB_MUDDY_SLOPE: "down",
};

/** ForcedMovement_Slip: o gelo e o chão da sala 8 da Trick House. */
export const isSlippery = (name: string | undefined) => name === "MB_ICE" || name === "MB_TRICK_HOUSE_PUZZLE_8_FLOOR";

/** ForcedMovement_MatSpin: o tapete giratório roda o jogador e o devolve um bloco para trás, então ninguém o atravessa. */
export const isSpinMat = (name: string | undefined) => name === "MB_SECRET_BASE_SPIN_MAT";

/** BattleSetup_GetEnvironmentId: o que o Emerald tem a mais que o FireRed, antes do tipo do mapa. */
export function hoennTerrain(name: string | undefined): BattleEnvironment | undefined {
  return name === "MB_LONG_GRASS" ? "long-grass" : name === "MB_DEEP_SAND" ? "sand" : undefined;
}

/** MetatileBehavior_GetBridgeType e IsBridgeOverWater: surfando embaixo da ponte, o lago (Rota 120) ou o mar (Rotas 110 e 119). */
export function bridgeTerrain(name: string | undefined): BattleEnvironment | undefined {
  if (name?.startsWith("MB_BRIDGE_OVER_POND_")) return "pond";
  return name === "MB_BRIDGE_OVER_OCEAN" || name === "MB_UNUSED_BRIDGE" || name === "MB_BIKE_BRIDGE_OVER_BARRIER" ? "water" : undefined;
}

/** BattleSetup_StartLegendaryBattle: quem tem fundo só seu (BATTLE_TYPE_KYOGRE, GROUDON e RAYQUAZA), pelo número na Pokédex. */
const LEGENDARY_BACKGROUND: Record<number, string> = { 382: "kyogre", 383: "groudon", 384: "rayquaza" };

/** DrawMainBattleBackground: o lendário, depois o fundo do mapa (MAP_BATTLE_SCENE_*) e, sem ele, o do terreno. */
export function hoennBackground(scene: string | undefined, environment: BattleEnvironment, legendary?: number): string {
  const own = legendary === undefined ? undefined : LEGENDARY_BACKGROUND[legendary];
  if (own) return own;
  if (!scene) return environment;
  return scene === "gym" ? "gym" : scene === "frontier" ? "link" : "stadium-" + scene;
}

const FIELD_WEATHER: Record<string, FieldWeather> = { rain: "rain", "rain-thunderstorm": "rain", downpour: "rain", sandstorm: "sandstorm", drought: "sun" };

/** ABILITYEFFECT_SWITCH_IN_WEATHER: o clima do mapa que continua dentro da batalha. */
export const battleWeather = (weather: string | undefined): FieldWeather | undefined => (weather ? FIELD_WEATHER[weather] : undefined);
