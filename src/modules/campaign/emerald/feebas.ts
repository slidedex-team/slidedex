import type { ScriptHost } from "../script.js";
import { cellAt, cellBehavior, isSurfable, type WorldMap } from "../world.js";
import { random16 } from "./random.js";
import { trendsOf } from "./trend.js";

/** CheckFeebas (wild_encounter.c): os 6 pontos da água da Route 119 em que o Feebas morde, sorteados pela moda de Dewford. */

const FEEBAS_MAP = "MAP_ROUTE119";
const FEEBAS_SPOTS = 6;
/** NUM_FISHING_SPOTS: os 131, 167 e 149 pontos de cada terço do mapa. */
const FISHING_SPOTS = 447;

/** GetFeebasFishingSpotId: o número do bloco, contando a água (menos as cachoeiras) linha por linha. */
export function fishingSpot(world: ScriptHost["world"], map: WorldMap, x: number, y: number): number | undefined {
  let spot = 0;
  for (let row = 0; row < map.height; row++) {
    for (let column = 0; column < map.width; column++) {
      const cell = cellAt(map, column, row)!;
      if (!isSurfable(world, cell) || cellBehavior(cell) === world.behaviors.MB_WATERFALL) continue;
      spot++;
      if (column === x && row === y) return spot;
    }
  }
  return undefined;
}

/** FeebasSeedRng e FeebasRandom: os pontos 1 a 3 ficam no alto do mapa, onde não se chega, e são sorteados de novo. */
export function feebasSpots(seed: number): number[] {
  const spots: number[] = [];
  let value = seed;
  while (spots.length < FEEBAS_SPOTS) {
    value = (Math.imul(1103515245, value) + 12345) >>> 0;
    const spot = (value >>> 16) % FISHING_SPOTS || FISHING_SPOTS;
    if (spot >= 4) spots.push(spot);
  }
  return spots;
}

const AHEAD = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] } as const;

/** O Feebas (sWildFeebas, níveis 20 a 25), se mordeu ali. */
export function feebasBite(host: Pick<ScriptHost, "state" | "rng" | "world">, map: WorldMap): { species: string; level: number } | undefined {
  if (map.id !== FEEBAS_MAP || random16(host) % 100 > 49) return undefined;
  const { x, y, facing } = host.state.player;
  const spot = fishingSpot(host.world, map, x + AHEAD[facing][0], y + AHEAD[facing][1]);
  if (spot === undefined || !feebasSpots(trendsOf(host)[0]!.rand).includes(spot)) return undefined;
  return { species: "SPECIES_FEEBAS", level: 20 + (random16(host) % 6) };
}
