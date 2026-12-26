/** O nome (com o balão) de um jogador na tela: o meio embaixo dele e o tamanho, em pixels da tela. */
export interface NameTag {
  x: number;
  bottom: number;
  w: number;
  h: number;
  /** Quem aparece antes dos outros: 3 você, 2 o escolhido ou seguido, 1 quem já estava com o nome à vista, 0 o resto. */
  rank: number;
}

/**
 * Num lugar cheio, os nomes que aparecem sem um cobrir o outro. Quem já estava com o nome à vista continua, para eles não
 * ficarem trocando enquanto todo mundo anda.
 */
export function freeNames<T extends NameTag>(tags: T[]): Set<T> {
  const shown = new Set<T>();
  const CELL = 128;
  const grid = new Map<string, T[]>();
  const cells = (tag: T) => {
    const keys: string[] = [];
    for (let cx = Math.floor((tag.x - tag.w / 2) / CELL); cx <= Math.floor((tag.x + tag.w / 2) / CELL); cx++) for (let cy = Math.floor((tag.bottom - tag.h) / CELL); cy <= Math.floor(tag.bottom / CELL); cy++) keys.push(cx + "," + cy);
    return keys;
  };
  const hit = (a: T, b: T) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && a.bottom - a.h < b.bottom + 1 && b.bottom - b.h < a.bottom + 1;
  for (const tag of [...tags].sort((a, b) => b.rank - a.rank || a.bottom - b.bottom || a.x - b.x)) {
    const keys = cells(tag);
    if (keys.some((key) => grid.get(key)?.some((other) => hit(tag, other)))) continue;
    shown.add(tag);
    for (const key of keys) grid.set(key, [...(grid.get(key) ?? []), tag]);
  }
  return shown;
}
