/**
 * A caverna escura sem Flash (Rock Tunnel) como a tela do bot: tudo preto fora de um círculo em volta do jogador
 * (render.ts darken, com o raio DARK_RADIUS) e só o que está a até DARK_SIGHT blocos dele à vista (service.ts
 * visibleRoutes). Os números vêm do servidor (darknessOf); aqui só a conta, sem nada da página (os testes usam também).
 */
export interface Darkness {
  /** Raio do círculo aceso, em pixels do mapa. */
  raio: number;
  /** Até quantos blocos (andando, sem diagonal) dá para ver as coisas. */
  alcance: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * O quadrado de (2·raio + 1)² pixels em volta do meio do bloco do jogador: 1 onde fica aceso. A mesma conta do bot
 * ((x − cx)² + (y − cy)² ≤ raio², pixel a pixel), então o círculo tem o mesmo serrilhado da tela do jogo.
 */
export function litPixels(raio: number): Uint8Array {
  const size = 2 * raio + 1;
  const lit = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if ((x - raio) ** 2 + (y - raio) ** 2 <= raio ** 2) lit[y * size + x] = 1;
  return lit;
}

/**
 * As quatro faixas pretas em volta do quadrado do círculo, dentro da vista (w × h pixels). cx, cy: o meio do bloco do
 * jogador (o canto do bloco + 8). As faixas e o quadrado cobrem a vista inteira sem se sobrepor.
 */
export function darkBands(w: number, h: number, cx: number, cy: number, raio: number): Rect[] {
  const left = cx - raio;
  const top = cy - raio;
  const size = 2 * raio + 1;
  const bands: Rect[] = [
    { x: 0, y: 0, w, h: top },
    { x: 0, y: top + size, w, h: h - top - size },
    { x: 0, y: top, w: left, h: size },
    { x: left + size, y: top, w: w - left - size, h: size },
  ];
  return bands.map((band) => ({ x: Math.max(0, band.x), y: Math.max(0, band.y), w: Math.max(0, band.w + Math.min(0, band.x)), h: Math.max(0, band.h + Math.min(0, band.y)) })).filter((band) => band.w > 0 && band.h > 0);
}

/**
 * A coisa (em pixels da vista, blocos de 16) está a até `alcance` blocos do jogador (o canto do bloco dele)? Uma porta
 * larga conta pelo bloco dela mais perto.
 */
export function seenInDark(rect: Rect, player: { x: number; y: number }, alcance: number): boolean {
  const dx = Math.max(0, rect.x - player.x, player.x - (rect.x + rect.w - 16));
  const dy = Math.max(0, rect.y - player.y, player.y - (rect.y + rect.h - 16));
  return Math.round((dx + dy) / 16) <= alcance;
}
