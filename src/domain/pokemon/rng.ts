import type { Rng } from "./types.js";

const U32_RANGE = 2 ** 32;

export const cryptoRng: Rng = {
  next32: () => crypto.getRandomValues(new Uint32Array(1))[0]!,
};

export function seededRng(seed: number): Rng {
  let state = seed >>> 0;
  const random16 = (): number => {
    state = (Math.imul(state, 1103515245) + 24691) >>> 0;
    return state >>> 16;
  };
  return { next32: () => (random16() | (random16() << 16)) >>> 0 };
}

export function random16(rng: Rng): number {
  return rng.next16 ? rng.next16() : (rng.next32() >>> 16) & 0xffff;
}

/** Uma chamada de Random(): no LCG do jogo é um passo de 16 bits; nos outros geradores, 32 bits sorteados. */
export function randomCall(rng: Rng): number {
  return rng.next16 ? rng.next16() : rng.next32() >>> 0;
}

/** random.c: ISO_RANDOMIZE1, gRngValue = gRngValue * 0x41C64E6D + 0x6073. */
export const LCG_MULTIPLIER = 0x41c64e6d;
export const LCG_INCREMENT = 0x6073;

export interface GameRng extends Rng {
  next16(): number;
  /** gRngValue depois da última chamada. */
  readonly state: number;
}

/** O gerador do jogo: Random() é um passo e devolve os 16 bits de cima; Random32() é Random() | Random() << 16. */
export function lcgRng(seed: number): GameRng {
  let state = seed >>> 0;
  const next16 = (): number => {
    state = (Math.imul(state, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    return state >>> 16;
  };
  return {
    next16,
    next32: () => {
      const low = next16();
      return (low | (next16() << 16)) >>> 0;
    },
    get state() {
      return state;
    },
  };
}

/** Avança o LCG n passos de uma vez (compondo a transformação afim, como os saltos de RNG). */
export function lcgAdvance(seed: number, steps: number): number {
  let state = seed >>> 0;
  let multiplier = LCG_MULTIPLIER;
  let increment = LCG_INCREMENT;
  let left = Math.max(0, Math.floor(steps));
  while (left > 0) {
    if (left % 2 === 1) state = (Math.imul(state, multiplier) + increment) >>> 0;
    increment = (Math.imul(increment, multiplier) + increment) >>> 0;
    multiplier = Math.imul(multiplier, multiplier) >>> 0;
    left = Math.floor(left / 2);
  }
  return state;
}

export function randomInt(rng: Rng, maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > U32_RANGE) {
    throw new RangeError(`randomInt: limite inválido ${maxExclusive}`);
  }
  // no LCG do jogo é Random() % n, com o mesmo viés minúsculo do cartucho
  if (rng.next16 && maxExclusive <= 0x10000) return rng.next16() % maxExclusive;
  const limit = U32_RANGE - (U32_RANGE % maxExclusive);
  let value: number;
  do value = rng.next32() >>> 0;
  while (value >= limit);
  return value % maxExclusive;
}

export function chance(rng: Rng, numerator: number, denominator: number): boolean {
  return randomInt(rng, denominator) < numerator;
}
