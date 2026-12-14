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
  return (rng.next32() >>> 16) & 0xffff;
}

export function randomInt(rng: Rng, maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > U32_RANGE) {
    throw new RangeError(`randomInt: limite inválido ${maxExclusive}`);
  }
  const limit = U32_RANGE - (U32_RANGE % maxExclusive);
  let value: number;
  do value = rng.next32() >>> 0;
  while (value >= limit);
  return value % maxExclusive;
}

export function chance(rng: Rng, numerator: number, denominator: number): boolean {
  return randomInt(rng, denominator) < numerator;
}
