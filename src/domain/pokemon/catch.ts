import type { PokemonType } from "../types.js";
import { random16 } from "./rng.js";
import type { MajorStatus, Rng } from "./types.js";

export const GEN3_BALLS = [
  "master-ball",
  "ultra-ball",
  "great-ball",
  "poke-ball",
  "safari-ball",
  "net-ball",
  "dive-ball",
  "nest-ball",
  "repeat-ball",
  "timer-ball",
  "luxury-ball",
  "premier-ball",
] as const;
export type Gen3Ball = (typeof GEN3_BALLS)[number];

export type { MajorStatus } from "./types.js";

export interface CatchContext {
  targetTypes: readonly PokemonType[];
  targetLevel: number;
  turn: number;
  underwater: boolean;
  alreadyCaught: boolean;
  safariCatchFactor?: number;
}

export interface CatchInput {
  catchRate: number;
  maxHp: number;
  hp: number;
  status: MajorStatus | null;
  ball: string;
  context: CatchContext;
}

export interface CatchOdds {
  guaranteed: boolean;
  ballMultiplier: number | null;
  a: number;
  b: number;
  shakeProbability: number;
  captureProbability: number;
}

export interface CatchResult {
  caught: boolean;
  shakes: 0 | 1 | 2 | 3;
}

const SHAKE_CHECKS = 4;
const ALWAYS = 0x10000;

export function isGen3Ball(ball: string): ball is Gen3Ball {
  return (GEN3_BALLS as readonly string[]).includes(ball);
}

export function ballMultiplier(ball: Gen3Ball, context: CatchContext): number | null {
  switch (ball) {
    case "master-ball":
      return null;
    case "ultra-ball":
      return 20;
    case "great-ball":
    case "safari-ball":
      return 15;
    case "poke-ball":
    case "luxury-ball":
    case "premier-ball":
      return 10;
    case "net-ball":
      return context.targetTypes.includes("water") || context.targetTypes.includes("bug") ? 30 : 10;
    case "dive-ball":
      return context.underwater ? 35 : 10;
    case "nest-ball":
      return context.targetLevel < 40 ? Math.max(40 - context.targetLevel, 10) : 10;
    case "repeat-ball":
      return context.alreadyCaught ? 30 : 10;
    case "timer-ball":
      return Math.min(((context.turn & 0xff) + 10) & 0xff, 40);
  }
}

export function safariCatchFactor(catchRate: number): number {
  return Math.floor((catchRate * 100) / 1275);
}

export function catchOdds(input: CatchInput): CatchOdds {
  const { catchRate, maxHp, hp, status, ball, context } = input;
  if (!isGen3Ball(ball)) throw new RangeError(`Ball desconhecida na Gen 3: "${ball}"`);
  if (!Number.isInteger(catchRate) || catchRate < 0 || catchRate > 255) throw new RangeError(`Taxa de captura inválida: ${catchRate}`);
  if (!Number.isInteger(maxHp) || maxHp < 1) throw new RangeError(`PS máximo inválido: ${maxHp}`);
  if (!Number.isInteger(hp) || hp < 0 || hp > maxHp) throw new RangeError(`PS inválido: ${hp}/${maxHp}`);

  const multiplier = ballMultiplier(ball, context);
  if (multiplier === null) {
    return { guaranteed: true, ballMultiplier: null, a: 255, b: ALWAYS, shakeProbability: 1, captureProbability: 1 };
  }

  const rate =
    ball === "safari-ball"
      ? Math.floor(((context.safariCatchFactor ?? safariCatchFactor(catchRate)) * 1275) / 100) & 0xff
      : catchRate;
  let a = Math.floor((Math.floor((rate * multiplier) / 10) * (maxHp * 3 - hp * 2)) / (3 * maxHp));
  if (status === "sleep" || status === "freeze") a *= 2;
  if (status === "poison" || status === "toxic" || status === "burn" || status === "paralysis") a = Math.floor((a * 15) / 10);

  if (a > 254) {
    return { guaranteed: true, ballMultiplier: multiplier, a, b: ALWAYS, shakeProbability: 1, captureProbability: 1 };
  }
  const b = a === 0 ? 0 : Math.floor(1048560 / isqrt(isqrt(Math.floor(16711680 / a))));
  const shakeProbability = Math.min(b, ALWAYS) / ALWAYS;
  return {
    guaranteed: false,
    ballMultiplier: multiplier,
    a,
    b,
    shakeProbability,
    captureProbability: shakeProbability ** SHAKE_CHECKS,
  };
}

export function attemptCatch(input: CatchInput, rng: Rng): CatchResult {
  const odds = catchOdds(input);
  if (odds.guaranteed) return { caught: true, shakes: 3 };
  let passed = 0;
  while (passed < SHAKE_CHECKS && random16(rng) < odds.b) passed++;
  return { caught: passed === SHAKE_CHECKS, shakes: Math.min(passed, 3) as CatchResult["shakes"] };
}

function isqrt(value: number): number {
  let root = Math.floor(Math.sqrt(value));
  while (root * root > value) root--;
  while ((root + 1) * (root + 1) <= value) root++;
  return root;
}
