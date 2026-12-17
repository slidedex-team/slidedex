import type { RgbaImage } from "../battle-render/image.js";
import { existsSync, readFileSync } from "node:fs";
import { paths } from "../../shared/paths.js";

/**
 * O visual do personagem (customização do site): cada parte troca as cores do sprite do Red ou da Leaf por outra
 * paleta de 3 tons no estilo do GBA. 0 é a cor original. O código tem um caractere (base 36) por parte.
 */
export const LOOK_PARTS = ["hat", "hair", "top", "bottom", "skin", "bag", "shoes"] as const;
export type LookPart = (typeof LOOK_PARTS)[number];
export type Look = Record<LookPart, number>;

/** Tons claro, médio e escuro. */
type Ramp = [number, number, number];

export interface Swatch {
  name: string;
  ramp: Ramp | null;
}

const ORIGINAL: Swatch = { name: "Original", ramp: null };

const COLORS: Swatch[] = [
  ORIGINAL,
  { name: "Vermelho", ramp: [0xff6a4a, 0xc53939, 0x6a2929] },
  { name: "Laranja", ramp: [0xffac5a, 0xe66a18, 0x833910] },
  { name: "Amarelo", ramp: [0xffe66a, 0xd5b429, 0x7b6218] },
  { name: "Verde", ramp: [0x8be66a, 0x39a441, 0x1d5a29] },
  { name: "Verde-água", ramp: [0x6ae6d5, 0x29a49c, 0x105a5a] },
  { name: "Azul", ramp: [0x7bb4ff, 0x3973de, 0x203a7b] },
  { name: "Marinho", ramp: [0x6a7bc5, 0x39397b, 0x18183a] },
  { name: "Roxo", ramp: [0xc58bff, 0x8b41d5, 0x4a2083] },
  { name: "Rosa", ramp: [0xff9cc5, 0xde5a94, 0x7b2952] },
  { name: "Marrom", ramp: [0xc59462, 0x8b5a31, 0x4a2918] },
  { name: "Cinza", ramp: [0xc5c5cd, 0x8b8b9c, 0x4a4a5a] },
  { name: "Preto", ramp: [0x6a6a7b, 0x39394a, 0x18181f] },
  { name: "Branco", ramp: [0xffffff, 0xd5d5e6, 0x8b8ba4] },
];

const HAIR: Swatch[] = [
  ORIGINAL,
  { name: "Preto", ramp: [0x5a5a6a, 0x29293a, 0x101018] },
  { name: "Castanho", ramp: [0xc5834a, 0x8b5229, 0x4a2910] },
  { name: "Ruivo", ramp: [0xff8b4a, 0xcd4a20, 0x6a2010] },
  { name: "Loiro", ramp: [0xffee8b, 0xe6c54a, 0x8b6a20] },
  { name: "Grisalho", ramp: [0xe6e6ee, 0xacacbd, 0x5a5a6a] },
  { name: "Azul", ramp: [0x8bc5ff, 0x4a83de, 0x203a7b] },
  { name: "Verde", ramp: [0x9ce67b, 0x4aa441, 0x1d5a29] },
  { name: "Rosa", ramp: [0xffacd5, 0xe66aa4, 0x7b2952] },
  { name: "Roxo", ramp: [0xcd9cff, 0x9452de, 0x4a2083] },
];

const SKIN: Swatch[] = [
  ORIGINAL,
  { name: "Clara", ramp: [0xffded5, 0xeeac94, 0x8b5a4a] },
  { name: "Morena", ramp: [0xe6ac7b, 0xbd7b4a, 0x6a3920] },
  { name: "Parda", ramp: [0xcd8b5a, 0x9c6239, 0x5a3118] },
  { name: "Negra", ramp: [0x9c6a4a, 0x6a4129, 0x3a2010] },
];

export const SWATCHES: Record<LookPart, Swatch[]> = { hat: COLORS, hair: HAIR, top: COLORS, bottom: COLORS, skin: SKIN, bag: COLORS, shoes: COLORS };

/** O nome de cada parte (o chapéu da Leaf é chapéu, o do Red é boné). */
export function partLabel(part: LookPart, female: boolean): string {
  return { hat: female ? "Chapéu" : "Boné", hair: "Cabelo", top: female ? "Blusa" : "Jaqueta", bottom: female ? "Saia" : "Calça", skin: "Pele", bag: female ? "Bolsa" : "Mochila", shoes: "Sapatos" }[part];
}

export const DEFAULT_LOOK: Look = { hat: 0, hair: 0, top: 0, bottom: 0, skin: 0, bag: 0, shoes: 0 };

export function encodeLook(look: Look): string {
  return LOOK_PARTS.map((part) => look[part].toString(36)).join("");
}

/** O código do visual (7 caracteres; os de 6, de antes dos sapatos, continuam valendo), ou undefined se não vale. */
export function decodeLook(code: unknown): Look | undefined {
  if (typeof code !== "string" || (code.length !== LOOK_PARTS.length && code.length !== LOOK_PARTS.length - 1) || !/^[0-9a-z]+$/.test(code)) return undefined;
  const look = { ...DEFAULT_LOOK };
  for (const [index, part] of LOOK_PARTS.entries()) {
    const value = parseInt(code[index] ?? "0", 36);
    if (!(value < SWATCHES[part].length)) return undefined;
    look[part] = value;
  }
  return look;
}

/** Só o código que muda alguma coisa (tudo original não precisa de código). */
export function lookCode(look: Look | undefined): string | undefined {
  if (!look) return undefined;
  const code = encodeLook(look);
  return /^0+$/.test(code) ? undefined : code;
}

/**
 * Onde cada parte fica em cada folha do jogador, pixel a pixel: data/look/<folha>.txt tem uma letra por pixel
 * (h boné ou chapéu, a cabelo, t jaqueta ou blusa, b calça ou saia, s pele, g mochila ou bolsa, f sapatos; "-" fica
 * como está, "." é transparente) e, em cima, o tom de cada cor original em cada parte (0 claro, 1 médio, 2 escuro).
 * Os quadros ficam lado a lado (no mapa) ou um embaixo do outro (de costas na batalha), na ordem da folha.
 */
export const LOOK_SHEETS = ["red_normal", "red_bike", "red_surf", "green_normal", "green_bike", "green_surf", "red_front", "leaf_front", "red_back", "leaf_back"] as const;
export type LookSheet = (typeof LOOK_SHEETS)[number];

const LETTERS: Record<string, LookPart> = { h: "hat", a: "hair", t: "top", b: "bottom", s: "skin", g: "bag", f: "shoes" };

interface LookMask {
  rows: string[];
  tones: Map<string, Map<number, 0 | 1 | 2>>;
}

const masks = new Map<LookSheet, LookMask | null>();

export function lookMask(sheet: LookSheet): LookMask | null {
  if (!masks.has(sheet)) {
    const file = paths.resolve("data/look/" + sheet + ".txt");
    if (!existsSync(file)) masks.set(sheet, null);
    else {
      const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith("#"));
      const tones = new Map<string, Map<number, 0 | 1 | 2>>();
      for (const line of lines.filter((entry) => entry.startsWith("tons "))) {
        const [, letter, ...pairs] = line.split(" ");
        tones.set(letter!, new Map(pairs.map((pair) => [parseInt(pair.split("=")[0]!, 16), Number(pair.split("=")[1]) as 0 | 1 | 2])));
      }
      masks.set(sheet, { rows: lines.filter((line) => !line.startsWith("tons ")), tones });
    }
  }
  return masks.get(sheet)!;
}

/** A folha do boneco do mapa ("OBJ_EVENT_GFX_GREEN_BIKE" → green_bike), se for o jogador. */
export function overworldSheet(gfx: string): LookSheet | undefined {
  const match = /^OBJ_EVENT_GFX_(RED|GREEN)_(NORMAL|BIKE|SURF)$/.exec(gfx);
  return match ? ((match[1]!.toLowerCase() + "_" + match[2]!.toLowerCase()) as LookSheet) : undefined;
}

/**
 * As fotos do jogador que aceitam o visual: o arquivo diz qual é (de costas na batalha ou de frente) e se é a Leaf.
 * "arquivo.png@código" é como os renderizadores pedem a foto com as cores trocadas.
 */
export function lookTarget(file: string): { sheet: LookSheet; frameHeight?: number } | undefined {
  const name = file.replace(/\\/g, "/");
  if (/trainers\/(red|leaf)-back\.png$/.test(name)) return { sheet: name.endsWith("leaf-back.png") ? "leaf_back" : "red_back", frameHeight: 64 };
  if (/trainers\/front\/(red|leaf)\.png$/.test(name)) return { sheet: name.endsWith("leaf.png") ? "leaf_front" : "red_front" };
  // a foto do cartão de treinador é a mesma de frente, pixel a pixel
  if (/trainer-card\/firered-leafgreen\/trainer-(male|female)\.png$/.test(name)) return { sheet: name.endsWith("female.png") ? "leaf_front" : "red_front" };
  return undefined;
}

/** Pinta a foto inteira (cada quadro de costas por conta própria). */
export function applyLookSheet(image: RgbaImage, target: { sheet: LookSheet; frameHeight?: number }, look: Look): RgbaImage {
  const height = target.frameHeight ?? image.height;
  if (height >= image.height) return applyLook(image, target.sheet, look);
  const data = new Uint8Array(image.data);
  for (let top = 0; top < image.height; top += height) {
    const rows = Math.min(height, image.height - top);
    const frame = { width: image.width, height: rows, data: image.data.slice(top * image.width * 4, (top + rows) * image.width * 4) };
    data.set(applyLook(frame, target.sheet, look, top / height).data, top * image.width * 4);
  }
  return { width: image.width, height: image.height, data };
}

/** Pinta um quadro do jogador (no mapa, de frente ou de costas) com o visual, pela máscara da folha. Devolve uma cópia. */
export function applyLook(frame: RgbaImage, sheet: LookSheet, look: Look, frameIndex = 0): RgbaImage {
  if (!LOOK_PARTS.some((part) => SWATCHES[part][look[part]]?.ramp)) return frame;
  const mask = lookMask(sheet);
  if (!mask) return frame;
  // os quadros do mapa ficam lado a lado na máscara; os de costas, um embaixo do outro
  const across = (mask.rows[0]?.length ?? 0) > frame.width;
  const ox = across ? frameIndex * frame.width : 0;
  const oy = across ? 0 : frameIndex * frame.height;
  const data = new Uint8Array(frame.data);
  for (let y = 0; y < frame.height; y++) {
    const row = mask.rows[oy + y];
    if (!row) continue;
    for (let x = 0; x < frame.width; x++) {
      const part = LETTERS[row[ox + x] ?? ""];
      const i = (y * frame.width + x) * 4;
      if (!part || data[i + 3] === 0) continue;
      const ramp = SWATCHES[part][look[part]]?.ramp;
      if (!ramp) continue;
      const tone = mask.tones.get(row[ox + x]!)?.get((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
      if (tone === undefined) continue;
      const value = ramp[tone];
      data[i] = (value >> 16) & 0xff;
      data[i + 1] = (value >> 8) & 0xff;
      data[i + 2] = value & 0xff;
    }
  }
  return { width: frame.width, height: frame.height, data };
}
