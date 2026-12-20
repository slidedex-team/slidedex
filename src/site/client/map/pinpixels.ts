/**
 * O balão do evento no mapa de Kanto, no estilo do GBA: um círculo de pixels (contorno escuro, anel colorido com
 * sombra embaixo e o miolo claro), o ícone do Pokémon recortado e centralizado nele e, na aparição, a barra de HP
 * como a do FireRed. Tudo em pixels de verdade, desenhado num canvas e ampliado sem borrar.
 */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const PIN_SIZE = 44;
const CENTER = PIN_SIZE / 2;
const BAR_GAP = 2;
const BAR_HEIGHT = 5;
const BAR_WIDTH = 36;

type Rgb = [number, number, number];
const hex = (value: string): Rgb => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
const OUTLINE = hex("#303030");
const FILL = hex("#f8f8f0");
const FILL_SHADE = hex("#e0e0d0");
const RING: Record<"evento" | "aparicao", [Rgb, Rgb]> = { evento: [hex("#f8e070"), hex("#c8a020")], aparicao: [hex("#f8a848"), hex("#c86818")] };
const HP: [number, Rgb, Rgb][] = [
  [50, hex("#70f8a8"), hex("#58d080")],
  [20, hex("#f8e038"), hex("#c8a808")],
  [0, hex("#f85838"), hex("#a84048")],
];
const EMPTY: [Rgb, Rgb] = [hex("#686868"), hex("#484848")];

/** A altura do balão: só o círculo, ou o círculo e a barra de HP. */
export function pinHeight(hp?: number): number {
  return hp === undefined ? PIN_SIZE : PIN_SIZE + BAR_GAP + BAR_HEIGHT;
}

/** O retângulo do que não é transparente no ícone (os ícones da Gen 3 ficam no pé do quadro, não no meio). */
export function opaqueBox(sprite: Pixels): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = sprite.width, y0 = sprite.height, x1 = -1, y1 = -1;
  for (let y = 0; y < sprite.height; y++)
    for (let x = 0; x < sprite.width; x++)
      if (sprite.data[(y * sprite.width + x) * 4 + 3]! > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Os pixels do balão inteiro. */
export function composePin(tom: "evento" | "aparicao", sprite?: Pixels | null, hp?: number): Pixels {
  const width = PIN_SIZE;
  const height = pinHeight(hp);
  const data = new Uint8ClampedArray(width * height * 4);
  const put = (x: number, y: number, [r, g, b]: Rgb) => {
    const at = (y * width + x) * 4;
    data[at] = r;
    data[at + 1] = g;
    data[at + 2] = b;
    data[at + 3] = 255;
  };
  const [light, shade] = RING[tom];
  for (let y = 0; y < PIN_SIZE; y++)
    for (let x = 0; x < PIN_SIZE; x++) {
      const r = Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER);
      if (r > CENTER) continue;
      if (r > CENTER - 1.1) put(x, y, OUTLINE);
      else if (r > CENTER - 3.6) put(x, y, y + x * 0.3 >= CENTER * 1.45 ? shade : light);
      else if (r > CENTER - 4.6) put(x, y, OUTLINE);
      else put(x, y, y >= CENTER + 10 ? FILL_SHADE : FILL);
    }
  const box = sprite && opaqueBox(sprite);
  if (sprite && box) {
    const dx = Math.round(CENTER - (box.x0 + box.x1 + 1) / 2);
    const dy = Math.round(CENTER - (box.y0 + box.y1 + 1) / 2);
    for (let y = box.y0; y <= box.y1; y++)
      for (let x = box.x0; x <= box.x1; x++) {
        const from = (y * sprite.width + x) * 4;
        if (sprite.data[from + 3]! < 128) continue;
        const tx = x + dx, ty = y + dy;
        if (Math.hypot(tx + 0.5 - CENTER, ty + 0.5 - CENTER) > CENTER - 3.6) continue;
        put(tx, ty, [sprite.data[from]!, sprite.data[from + 1]!, sprite.data[from + 2]!]);
      }
  }
  if (hp !== undefined) {
    const top = PIN_SIZE + BAR_GAP;
    const left = (PIN_SIZE - BAR_WIDTH) / 2;
    const inner = BAR_WIDTH - 2;
    const filled = hp <= 0 ? 0 : Math.max(1, Math.round((inner * Math.min(100, hp)) / 100));
    const [, hl, main] = HP.find(([limit]) => hp > limit) ?? HP[HP.length - 1]!;
    for (let y = 0; y < BAR_HEIGHT; y++)
      for (let x = 0; x < BAR_WIDTH; x++) {
        const edge = y === 0 || y === BAR_HEIGHT - 1 || x === 0 || x === BAR_WIDTH - 1;
        if (edge) put(left + x, top + y, OUTLINE);
        else put(left + x, top + y, x - 1 < filled ? (y === 1 ? hl : main) : y === 1 ? EMPTY[0] : EMPTY[1]);
      }
  }
  return { data, width, height };
}

/**
 * Onde cada balão de um mesmo lugar fica (em balões, a partir do centro): lado a lado, até 3 por linha, as linhas
 * centralizadas. Um só fica no centro.
 */
export function spread(index: number, total: number): [number, number] {
  const cols = Math.min(Math.max(total, 1), 3);
  const rows = Math.ceil(total / cols);
  const row = Math.floor(index / cols);
  const inRow = Math.min(total - row * cols, cols);
  return [index % cols - (inRow - 1) / 2, row - (rows - 1) / 2];
}
