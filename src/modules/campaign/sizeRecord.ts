import type { StatBlock } from "../../domain/stats.js";

/** pokemon_size_record.c: sBigMonSizeTable (escala em milésimos, peso da faixa, início da faixa). */
const SIZE_TABLE: readonly (readonly [number, number, number])[] = [
  [290, 1, 0],
  [300, 1, 10],
  [400, 2, 110],
  [500, 4, 310],
  [600, 20, 710],
  [700, 50, 2710],
  [800, 100, 7710],
  [900, 150, 17710],
  [1000, 150, 32710],
  [1100, 100, 47710],
  [1200, 50, 57710],
  [1300, 20, 62710],
  [1400, 5, 64710],
  [1500, 2, 65210],
  [1600, 1, 65410],
  [1700, 1, 65510],
];

/** GetMonSizeHash: 16 bits tirados da personalidade e dos 4 bits baixos dos IVs. */
export function monSizeHash(personality: number, ivs: StatBlock): number {
  const p = personality & 0xffff;
  const hi = (((ivs.attack & 0xf) ^ (ivs.defense & 0xf)) * (ivs.hp & 0xf)) ^ (p & 0xff);
  const lo = (((ivs.spAttack & 0xf) ^ (ivs.spDefense & 0xf)) * (ivs.speed & 0xf)) ^ (p >> 8);
  return ((hi << 8) + lo) & 0xffff;
}

/** GetMonSize: o tamanho em milímetros a partir da altura da Pokédex (decímetros). */
export function monSize(heightDm: number, hash: number): number {
  let index = 1;
  while (index < 15 && !(hash < SIZE_TABLE[index]![2])) index++;
  const [scale, weight, start] = SIZE_TABLE[index < 15 ? index - 1 : index]!;
  return Math.floor((heightDm * (scale + Math.floor((hash - start) / weight))) / 10);
}

/** FormatMonSizeRecord com UNITS_IMPERIAL: milímetros para polegadas com uma casa ("35,4"). */
export function formatInches(sizeMm: number): string {
  const tenths = Math.floor((sizeMm * 100) / 254);
  return Math.floor(tenths / 10) + "," + (tenths % 10);
}
