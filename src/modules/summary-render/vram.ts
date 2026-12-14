import { blit, createImage, flipHorizontal, type Rgb, type RgbaImage } from "../battle-render/image.js";

// Montagem da tela como o hardware do GBA faz: 4 BGs de tiles 8x8 (tilemaps de 32 colunas, entradas u16 com
// tile nos bits 0-9, hflip no bit 10, vflip no bit 11 e paleta nos bits 12-15), janelas de texto por cima dos
// tilemaps e sprites (OBJ) intercalados por prioridade.
export const SCREEN_WIDTH = 240;
export const SCREEN_HEIGHT = 160;
const MAP_COLUMNS = 32;

/** .4bpp do gbagfx (pixel da esquerda no nibble baixo) -> 64 índices por tile. */
export function decode4bpp(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length * 2);
  for (let i = 0; i < data.length; i++) {
    out[i * 2] = data[i]! & 0xf;
    out[i * 2 + 1] = data[i]! >> 4;
  }
  return out;
}

/** Tilemap .bin (u16 little-endian) -> entradas, sempre com 32 linhas de 32 colunas (o resto fica 0). */
export function readTilemap(bin: Uint8Array): Uint16Array {
  const map = new Uint16Array(MAP_COLUMNS * 32);
  for (let i = 0; i * 2 + 1 < bin.length && i < map.length; i++) map[i] = bin[i * 2]! | (bin[i * 2 + 1]! << 8);
  return map;
}

export interface TextWindow {
  /** Posição e tamanho em tiles (WindowTemplate.tilemapLeft/Top/width/height). */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Pixels da janela (PIXEL_FILL(0) = transparente). */
  pixels: RgbaImage;
}

export function createWindow(left: number, top: number, width: number, height: number): TextWindow {
  return { left, top, width, height, pixels: createImage(width * 8, height * 8) };
}

export interface Bg {
  /** null = BG só com janelas de texto (BG0: charblock 0, tiles das janelas). */
  map: Uint16Array | null;
  priority: number;
  /** Paletas (16 cores) por banco; a cor 0 de cada tile é transparente. */
  palettes: Rgb[][];
  /** PutWindowTilemap: a janela troca as entradas do tilemap no retângulo dela. */
  windows: TextWindow[];
}

export interface Obj {
  image: RgbaImage;
  /** Canto superior esquerdo (sprite.x/y + centerToCornerVec). */
  x: number;
  y: number;
  priority: number;
  hFlip?: boolean;
  /** Janela OBJ (WIN1 do FRLG): o sprite só aparece dentro deste retângulo. */
  clip?: { x: number; y: number; width: number; height: number };
}

/** FillBgTilemapBufferRect: entrada fixa (tile | paleta << 12) num retângulo em tiles. */
export function fillMapRect(map: Uint16Array, entry: number, left: number, top: number, width: number, height: number): void {
  for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) map[y * MAP_COLUMNS + x] = entry;
}

/** SetBgTilemapPalette: troca só a paleta das entradas do retângulo. */
export function setMapPalette(map: Uint16Array, left: number, top: number, width: number, height: number, palette: number): void {
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) map[y * MAP_COLUMNS + x] = (map[y * MAP_COLUMNS + x]! & 0x0fff) | (palette << 12);
  }
}

/** Copia um retângulo de entradas (src com srcWidth colunas) para o tilemap em (left, top). */
export function copyToMap(map: Uint16Array, src: ArrayLike<number>, srcWidth: number, left: number, top: number, width: number, height: number): void {
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) map[(top + y) * MAP_COLUMNS + left + x] = src[y * srcWidth + x]!;
}

function drawMap(target: RgbaImage, tiles: Uint8Array, bg: Bg): void {
  if (!bg.map) return;
  const tileCount = tiles.length / 64;
  for (let ty = 0; ty < SCREEN_HEIGHT / 8; ty++) {
    for (let tx = 0; tx < SCREEN_WIDTH / 8; tx++) {
      const entry = bg.map[ty * MAP_COLUMNS + tx]!;
      const tile = entry & 0x3ff;
      if (tile >= tileCount) continue;
      const hFlip = (entry & 0x400) !== 0;
      const vFlip = (entry & 0x800) !== 0;
      const palette = bg.palettes[entry >> 12];
      if (!palette) continue;
      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          const index = tiles[tile * 64 + (vFlip ? 7 - py : py) * 8 + (hFlip ? 7 - px : px)]!;
          if (index === 0) continue;
          const color = palette[index];
          if (!color) continue;
          const o = ((ty * 8 + py) * SCREEN_WIDTH + tx * 8 + px) * 4;
          target.data[o] = color[0];
          target.data[o + 1] = color[1];
          target.data[o + 2] = color[2];
          target.data[o + 3] = 255;
        }
      }
    }
  }
}

function clearRect(target: RgbaImage, x: number, y: number, width: number, height: number): void {
  for (let py = Math.max(0, y); py < Math.min(target.height, y + height); py++) {
    target.data.fill(0, (py * target.width + Math.max(0, x)) * 4, (py * target.width + Math.min(target.width, x + width)) * 4);
  }
}

function drawObj(target: RgbaImage, obj: Obj): void {
  blit(target, obj.hFlip ? flipHorizontal(obj.image) : obj.image, obj.x, obj.y, obj.clip ? { clip: obj.clip } : {});
}

/**
 * Compõe a tela: cor de fundo (cor 0 da paleta de BG 0), depois de prioridade 3 a 0 os BGs daquela prioridade
 * (BG de número maior por baixo) e os sprites dela por cima. Dentro de cada BG, as janelas substituem o tilemap
 * no retângulo delas (o que ficou transparente nelas mostra a camada de baixo).
 */
export function composeScreen(tiles: Uint8Array, backdrop: Rgb, bgs: (Bg | null)[], objs: Obj[]): RgbaImage {
  const screen = createImage(SCREEN_WIDTH, SCREEN_HEIGHT);
  for (let i = 0; i < screen.data.length; i += 4) {
    screen.data[i] = backdrop[0];
    screen.data[i + 1] = backdrop[1];
    screen.data[i + 2] = backdrop[2];
    screen.data[i + 3] = 255;
  }
  for (let priority = 3; priority >= 0; priority--) {
    for (let n = 3; n >= 0; n--) {
      const bg = bgs[n];
      if (!bg || bg.priority !== priority) continue;
      const layer = createImage(SCREEN_WIDTH, SCREEN_HEIGHT);
      drawMap(layer, tiles, bg);
      for (const window of bg.windows) {
        clearRect(layer, window.left * 8, window.top * 8, window.width * 8, window.height * 8);
        blit(layer, window.pixels, window.left * 8, window.top * 8);
      }
      blit(screen, layer, 0, 0);
    }
    for (const obj of objs) if (obj.priority === priority) drawObj(screen, obj);
  }
  return screen;
}
