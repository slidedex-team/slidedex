import UPNG from "upng-js";
import { SPECIES_SPINDA } from "../../domain/pokemon/types.js";
import { decodeIndexed, type RgbaImage } from "../battle-render/image.js";

interface SpindaSpot {
  x: number;
  y: number;
  /** 16 linhas de 16 bits; o bit 0 é a coluna da esquerda. */
  image: readonly number[];
}

/** sSpindaSpotGraphics (pokemon.c:1350): o canto de cada mancha e graphics/spinda_spots/spot_0.bin a spot_3.bin. */
export const SPINDA_SPOTS: readonly SpindaSpot[] = [
  { x: 16, y: 7, image: [0x70, 0x1fc, 0x3fe, 0x7fe, 0x7ff, 0xfff, 0xfff, 0xfff, 0x7fe, 0x7fe, 0x3fc, 0x1e0, 0, 0, 0, 0] },
  { x: 40, y: 8, image: [0x1e0, 0x3f8, 0x7fc, 0xffe, 0xffe, 0x1fff, 0x1fff, 0x1fff, 0xffe, 0xffe, 0x7fc, 0x7f8, 0xe0, 0, 0, 0] },
  { x: 22, y: 25, image: [0x1c, 0x3e, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x3e, 0x1c, 0, 0, 0, 0, 0, 0, 0] },
  { x: 34, y: 26, image: [0x3c, 0x7e, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7e, 0x3c, 0, 0, 0, 0, 0, 0, 0] },
];

const SPINDA_SPOT_SIZE = 16;
/** FIRST_SPOT_COLOR, LAST_SPOT_COLOR e SPOT_COLOR_ADJUSTMENT (pokemon.c:5246-5250): as cores 1 a 3 do corpo viram 5 a 7. */
const FIRST_SPOT_COLOR = 1;
const LAST_SPOT_COLOR = 3;
const SPOT_COLOR_ADJUSTMENT = 4;

/**
 * DRAW_SPINDA_SPOTS (pokemon.c:5276) sobre os índices de cor do pic de frente (64 de largura). Cada byte da
 * personalidade, do mais baixo para o mais alto, move uma mancha: o nibble de baixo no x e o de cima no y, de -8 a +7.
 * x e y são u8 como no C: com y 255 (a mancha 0 subindo 8) a linha cai fora do pic e não pinta nada nele.
 */
export function drawSpindaSpots(indices: Uint8Array, width: number, personality: number): Uint8Array {
  const out = indices.slice();
  const height = Math.floor(indices.length / width);
  let value = personality >>> 0;
  for (const spot of SPINDA_SPOTS) {
    const x = (spot.x + ((value & 0x0f) - 8)) & 0xff;
    let y = (spot.y + (((value & 0xf0) >> 4) - 8)) & 0xff;
    for (let row = 0; row < SPINDA_SPOT_SIZE; row++) {
      let bits = spot.image[row]!;
      for (let column = x; column < x + SPINDA_SPOT_SIZE; column++) {
        if (bits & 1 && column < width && y < height) {
          const at = y * width + column;
          const color = out[at]!;
          if (color >= FIRST_SPOT_COLOR && color <= LAST_SPOT_COLOR) out[at] = color + SPOT_COLOR_ADJUSTMENT;
        }
        bits >>= 1;
      }
      y = (y + 1) & 0xff;
    }
    value >>>= 8;
  }
  return out;
}

const SUFFIX = "#spinda=";

/**
 * DrawSpindaSpots (pokemon.c:5339): só o pic de frente do Spinda ganha manchas, pela personalidade. O caminho do sprite
 * ganha o sufixo "#spinda=<personalidade>" e o carregador de imagens desenha as manchas antes do resto da tela.
 */
export function spindaPic(file: string, mon: { species: number; personality?: number | undefined }, facing: "front" | "back"): string {
  if (mon.species !== SPECIES_SPINDA || facing !== "front" || mon.personality === undefined) return file;
  return file + SUFFIX + (mon.personality >>> 0).toString(16).padStart(8, "0");
}

/** O caminho do arquivo e a personalidade de um "#spinda=" (ou undefined se não for um). */
export function parseSpindaPic(file: string): { file: string; personality: number } | undefined {
  const at = file.lastIndexOf(SUFFIX);
  if (at < 0) return undefined;
  const hex = file.slice(at + SUFFIX.length);
  if (!/^[0-9a-f]{8}$/.test(hex)) return undefined;
  return { file: file.slice(0, at), personality: parseInt(hex, 16) >>> 0 };
}

/**
 * O pic já decodificado (RGBA) com as manchas: os índices e a paleta vêm do PNG indexado (4bpp, como no jogo); só os
 * pixels que mudaram de cor recebem a cor nova da paleta. PNG sem paleta fica como está.
 */
export function withSpindaSpots(image: RgbaImage, png: Uint8Array, personality: number): RgbaImage {
  const decoded = UPNG.decode(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer);
  const palette = decoded.tabs.PLTE as number[] | undefined;
  if (decoded.ctype !== 3 || !palette || decoded.width !== image.width || decoded.height !== image.height) return image;
  const { indices } = decodeIndexed(png);
  const spotted = drawSpindaSpots(indices, decoded.width, personality);
  const data = image.data.slice();
  for (let at = 0; at < spotted.length; at++) {
    const color = spotted[at]!;
    if (color === indices[at]) continue;
    data.set([palette[color * 3]!, palette[color * 3 + 1]!, palette[color * 3 + 2]!, 255], at * 4);
  }
  return { width: image.width, height: image.height, data };
}
