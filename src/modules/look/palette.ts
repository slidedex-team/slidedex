import { colorDistance } from "./color.js";

/** Abaixo desta distância (colorDistance) duas bolinhas da tela Personagem parecem a mesma cor. */
export const TWIN_COLORS = 0.035;

/**
 * As cores que a tela Personagem mostra numa fileira, na ordem da lista: uma só de cada grupo quase igual (o Escarlate,
 * o Vermelho e o Carmim), sempre com as de `keep` (a escolhida e a da peça vestida). As listas continuam inteiras:
 * o código salvo é a posição nelas.
 */
export function distinctColors<T extends { id: string; cor: string }>(colors: T[], keep: readonly (string | undefined)[]): T[] {
  const value = (color: T) => parseInt(color.cor.slice(1), 16);
  const shown = new Set(colors.filter((color) => keep.includes(color.id)));
  for (const color of colors) if (![...shown].some((other) => colorDistance(value(color), value(other)) < TWIN_COLORS)) shown.add(color);
  return colors.filter((color) => shown.has(color));
}
