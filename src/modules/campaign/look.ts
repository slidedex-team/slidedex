import type { RgbaImage } from "../battle-render/image.js";

/**
 * O visual do personagem (customização do site): cada parte troca as cores do sprite do Red ou da Leaf por outra
 * paleta de 3 tons no estilo do GBA. 0 é a cor original. O código tem um caractere (base 36) por parte.
 */
export const LOOK_PARTS = ["hat", "hair", "top", "bottom", "skin", "bag"] as const;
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

export const SWATCHES: Record<LookPart, Swatch[]> = { hat: COLORS, hair: HAIR, top: COLORS, bottom: COLORS, skin: SKIN, bag: COLORS };

/** O nome de cada parte (o chapéu da Leaf é chapéu, o do Red é boné). */
export function partLabel(part: LookPart, female: boolean): string {
  return { hat: female ? "Chapéu" : "Boné", hair: "Cabelo", top: female ? "Blusa" : "Jaqueta", bottom: female ? "Saia" : "Calça", skin: "Pele", bag: female ? "Bolsa" : "Mochila" }[part];
}

export const DEFAULT_LOOK: Look = { hat: 0, hair: 0, top: 0, bottom: 0, skin: 0, bag: 0 };

export function encodeLook(look: Look): string {
  return LOOK_PARTS.map((part) => look[part].toString(36)).join("");
}

/** O código do visual (6 caracteres), ou undefined se não vale. */
export function decodeLook(code: unknown): Look | undefined {
  if (typeof code !== "string" || code.length !== LOOK_PARTS.length || !/^[0-9a-z]+$/.test(code)) return undefined;
  const look = { ...DEFAULT_LOOK };
  for (const [index, part] of LOOK_PARTS.entries()) {
    const value = parseInt(code[index]!, 36);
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
 * Onde cada cor da paleta do jogador entra (as duas personagens dividem a paleta, mas cada uma usa as cores em partes
 * diferentes). top/bottom são as linhas a partir do topo do boneco no quadro; o tom é 0 claro, 1 médio, 2 escuro.
 */
interface Rule {
  color: number;
  part: LookPart;
  tone: 0 | 1 | 2;
  from?: number;
  to?: number;
  /** Só nas colunas [left, right) do quadro (o cabelo da Leaf de frente divide a cor com o rosto). */
  left?: number;
  right?: number;
}

/** Onde o sprite aparece: no mapa (16×32), a foto de frente (cartão de treinador, 64×64) e de costas na batalha (64×64 por quadro). */
export type LookKind = "overworld" | "front" | "back";

const RED_RULES: Rule[] = [
  { color: 0xff6a4a, part: "hat", tone: 0, to: 9 },
  { color: 0xc53939, part: "hat", tone: 1, to: 9 },
  { color: 0x6a2929, part: "hat", tone: 2, to: 9 },
  { color: 0xff6a4a, part: "top", tone: 0, from: 9 },
  { color: 0xc53939, part: "top", tone: 1, from: 9 },
  { color: 0x6a2929, part: "top", tone: 2, from: 9 },
  { color: 0x39397b, part: "hair", tone: 1, to: 11 },
  { color: 0x39397b, part: "bottom", tone: 1, from: 15 },
  { color: 0x73a4c5, part: "bottom", tone: 0, from: 15 },
  { color: 0xffc594, part: "skin", tone: 0 },
  { color: 0xde9473, part: "skin", tone: 1 },
  { color: 0xffde5a, part: "bag", tone: 0 },
  { color: 0xbd9c39, part: "bag", tone: 1 },
];

const GREEN_RULES: Rule[] = [
  { color: 0xeeeeff, part: "hat", tone: 0, to: 9 },
  { color: 0xb4b4d5, part: "hat", tone: 1, to: 9 },
  { color: 0xac7b41, part: "hair", tone: 0 },
  { color: 0x7b4141, part: "hair", tone: 1 },
  { color: 0x4141d5, part: "top", tone: 0, from: 11 },
  { color: 0x39397b, part: "top", tone: 1, from: 11 },
  { color: 0xff6a4a, part: "bottom", tone: 0, from: 12 },
  { color: 0xc53939, part: "bottom", tone: 1, from: 12 },
  { color: 0x6a2929, part: "bottom", tone: 2, from: 12 },
  { color: 0xffc594, part: "skin", tone: 0 },
  { color: 0xde9473, part: "skin", tone: 1 },
  { color: 0xffde5a, part: "bag", tone: 0 },
  { color: 0xbd9c39, part: "bag", tone: 1 },
];

// trainer_pics/red_front_pic e leaf_front_pic: a paleta da foto é outra (mais tons), e o topo do boneco fica na linha 8
const RED_FRONT_RULES: Rule[] = [
  { color: 0xff625a, part: "hat", tone: 0, to: 9 },
  { color: 0xc54141, part: "hat", tone: 1, to: 9 },
  { color: 0xff625a, part: "top", tone: 0, from: 9 },
  { color: 0xc54141, part: "top", tone: 1, from: 9 },
  { color: 0x182952, part: "hair", tone: 1, from: 7, to: 16 },
  { color: 0x7bbdde, part: "bottom", tone: 0, from: 32 },
  { color: 0x528bb4, part: "bottom", tone: 1, from: 32 },
  { color: 0x316a8b, part: "bottom", tone: 2, from: 32 },
  { color: 0xffe6b4, part: "skin", tone: 0, from: 8 },
  { color: 0xe6bd9c, part: "skin", tone: 1, from: 8 },
  { color: 0xcd9473, part: "skin", tone: 2, from: 8 },
  { color: 0xffc55a, part: "bag", tone: 0 },
  { color: 0xbd9c5a, part: "bag", tone: 1 },
];

const GREEN_FRONT_RULES: Rule[] = [
  { color: 0xffffff, part: "hat", tone: 0, to: 10 },
  { color: 0xd5d5de, part: "hat", tone: 1, to: 10 },
  { color: 0x7b5a52, part: "hair", tone: 1, to: 12 },
  { color: 0x7b5a52, part: "hair", tone: 1, from: 12, to: 34, left: 36 },
  { color: 0xcd9473, part: "hair", tone: 0, from: 8, to: 34, left: 36 },
  { color: 0x7bbdde, part: "top", tone: 0, from: 12, to: 28 },
  { color: 0x528bb4, part: "top", tone: 1, from: 12, to: 28 },
  { color: 0x316a8b, part: "top", tone: 2, from: 12, to: 28 },
  { color: 0xff625a, part: "bottom", tone: 0, from: 28 },
  { color: 0xc54141, part: "bottom", tone: 1, from: 28 },
  { color: 0xffe6b4, part: "skin", tone: 0 },
  { color: 0xe6bd9c, part: "skin", tone: 1 },
  { color: 0xcd9473, part: "skin", tone: 2 },
  { color: 0xffc55a, part: "bag", tone: 1 },
];

// trainer_back_pics: 5 quadros de 64×64 (parado e o arremesso da Poké Ball); a mochila do Red ocupa as costas
const RED_BACK_RULES: Rule[] = [
  { color: 0xff735a, part: "hat", tone: 0, to: 13 },
  { color: 0xcd624a, part: "hat", tone: 1, to: 13 },
  { color: 0x5a4129, part: "hat", tone: 2, to: 13 },
  { color: 0xff735a, part: "top", tone: 0, from: 13 },
  { color: 0xcd624a, part: "top", tone: 1, from: 13 },
  { color: 0x8b624a, part: "hair", tone: 1, from: 12, to: 22 },
  { color: 0x5a4129, part: "hair", tone: 2, from: 13, to: 22 },
  { color: 0xffe6b4, part: "skin", tone: 0 },
  { color: 0xdebd9c, part: "skin", tone: 1 },
  { color: 0xffde6a, part: "bag", tone: 0 },
  { color: 0xdeb46a, part: "bag", tone: 1 },
  { color: 0x8b624a, part: "bag", tone: 2, from: 22 },
];

const GREEN_BACK_RULES: Rule[] = [
  { color: 0xeeeeff, part: "hat", tone: 0, to: 16 },
  { color: 0xc5c5de, part: "hat", tone: 1, to: 16 },
  { color: 0xb48341, part: "hair", tone: 0, from: 14 },
  { color: 0x8b624a, part: "hair", tone: 1, from: 14 },
  { color: 0x5a4129, part: "hair", tone: 2, from: 14 },
  { color: 0x73a4c5, part: "top", tone: 0, from: 20 },
  { color: 0x39397b, part: "top", tone: 1, from: 20 },
  { color: 0xffe6b4, part: "skin", tone: 0 },
  { color: 0xdebd9c, part: "skin", tone: 1 },
  { color: 0xffde6a, part: "bag", tone: 0 },
  { color: 0xdeb46a, part: "bag", tone: 1 },
];

const RULES: Record<LookKind, [Rule[], Rule[]]> = {
  overworld: [RED_RULES, GREEN_RULES],
  front: [RED_FRONT_RULES, GREEN_FRONT_RULES],
  back: [RED_BACK_RULES, GREEN_BACK_RULES],
};

/**
 * As fotos do jogador que aceitam o visual: o arquivo diz qual é (de costas na batalha ou de frente) e se é a Leaf.
 * "arquivo.png@código" é como os renderizadores pedem a foto com as cores trocadas.
 */
export function lookTarget(file: string): { kind: LookKind; female: boolean; frameHeight?: number } | undefined {
  const name = file.replace(/\\/g, "/");
  if (/trainers\/(red|leaf)-back\.png$/.test(name)) return { kind: "back", female: name.endsWith("leaf-back.png"), frameHeight: 64 };
  if (/trainers\/front\/(red|leaf)\.png$/.test(name)) return { kind: "front", female: name.endsWith("leaf.png") };
  // a foto do cartão de treinador é a mesma de frente
  if (/trainer-card\/firered-leafgreen\/trainer-(male|female)\.png$/.test(name)) return { kind: "front", female: name.endsWith("female.png") };
  return undefined;
}

/** Pinta a foto inteira (cada quadro de costas por conta própria). */
export function applyLookSheet(image: RgbaImage, target: { kind: LookKind; female: boolean; frameHeight?: number }, look: Look): RgbaImage {
  const height = target.frameHeight ?? image.height;
  if (height >= image.height) return applyLook(image, target.female, look, target.kind);
  const data = new Uint8Array(image.data);
  for (let top = 0; top < image.height; top += height) {
    const rows = Math.min(height, image.height - top);
    const frame = { width: image.width, height: rows, data: image.data.slice(top * image.width * 4, (top + rows) * image.width * 4) };
    data.set(applyLook(frame, target.female, look, target.kind).data, top * image.width * 4);
  }
  return { width: image.width, height: image.height, data };
}

/** Pinta um quadro do sprite do jogador (no mapa, de frente ou de costas) com o visual. Devolve uma cópia. */
export function applyLook(frame: RgbaImage, female: boolean, look: Look, kind: LookKind = "overworld"): RgbaImage {
  const rules = RULES[kind][female ? 1 : 0].filter((rule) => SWATCHES[rule.part][look[rule.part]]?.ramp);
  if (!rules.length) return frame;
  const data = new Uint8Array(frame.data);
  let top = 0;
  while (top < frame.height && !rowHasPixels(frame, top)) top++;
  for (let y = 0; y < frame.height; y++) {
    const row = y - top;
    for (let x = 0; x < frame.width; x++) {
      const i = (y * frame.width + x) * 4;
      if (data[i + 3] === 0) continue;
      const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      const rule = rules.find((entry) => entry.color === color && row >= (entry.from ?? -Infinity) && row < (entry.to ?? Infinity) && x >= (entry.left ?? 0) && x < (entry.right ?? Infinity));
      if (!rule) continue;
      const value = SWATCHES[rule.part][look[rule.part]]!.ramp![rule.tone];
      data[i] = (value >> 16) & 0xff;
      data[i + 1] = (value >> 8) & 0xff;
      data[i + 2] = value & 0xff;
    }
  }
  return { width: frame.width, height: frame.height, data };
}

function rowHasPixels(frame: RgbaImage, y: number): boolean {
  for (let x = 0; x < frame.width; x++) if (frame.data[(y * frame.width + x) * 4 + 3] !== 0) return true;
  return false;
}
