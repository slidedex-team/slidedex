import type { RgbaImage } from "../battle-render/image.js";
import { existsSync, readFileSync } from "node:fs";
import { paths } from "../../shared/paths.js";

/**
 * O visual do personagem (customização do site): cada parte troca as cores do sprite do Red ou da Leaf por outra
 * paleta de 3 tons no estilo do GBA, e a cabeça e a roupa podem vir de outro personagem do jogo (como os cosméticos do
 * PokeMMO). 0 é o original. O código tem um caractere (base 36) por parte.
 */
export const LOOK_PARTS = ["hat", "hair", "top", "bottom", "skin", "bag", "shoes", "head", "body", "cap"] as const;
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

/**
 * Os estilos de cabelo e de roupa: personagens do FireRed com o mesmo boneco de 9 quadros do jogador (16×32, parado e
 * os dois passos de cada lado). Do cabelo vem só o cabelo (o rosto continua o do jogador, e quem usava chapéu fica sem
 * ele; ver lookStyles.ts) e a roupa vem das linhas de baixo do boneco.
 */
export const LOOK_STYLES: { name: string; gfx: string | null }[] = [
  { name: "Original", gfx: null },
  ...(
    [
      ["Red", "RED_NORMAL"],
      ["Leaf", "GREEN_NORMAL"],
      ["Blue", "BLUE"],
      ["Poké Dude", "TEACHY_TV_HOST"],
      ["Youngster", "YOUNGSTER"],
      ["Bug Catcher", "BUG_CATCHER"],
      ["Camper", "CAMPER"],
      ["Picnicker", "PICNICKER"],
      ["Lass", "LASS"],
      ["Beauty", "BEAUTY"],
      ["Cooltrainer ♂", "COOLTRAINER_M"],
      ["Cooltrainer ♀", "COOLTRAINER_F"],
      ["Hiker", "HIKER"],
      ["Sailor", "SAILOR"],
      ["Black Belt", "BLACK_BELT"],
      ["Rocker", "ROCKER"],
      ["Super Nerd", "POKE_MANIAC"],
      ["Scientist", "SCIENTIST"],
      ["Gentleman", "GENTLEMAN"],
      ["Fisherman", "FISHER"],
      ["Channeler", "CHANNELER"],
      ["Crush Girl", "CRUSH_GIRL"],
      ["Swimmer ♂", "SWIMMER_M_LAND"],
      ["Swimmer ♀", "SWIMMER_F_LAND"],
      ["Team Rocket ♂", "ROCKET_M"],
      ["Team Rocket ♀", "ROCKET_F"],
      ["Giovanni", "GIOVANNI"],
      ["Lorelei", "LORELEI"],
      ["Prof. Oak", "PROF_OAK"],
      ["Bill", "BILL"],
      ["Daisy", "DAISY"],
      ["Chef", "CHEF"],
      ["Capitão", "CAPTAIN"],
      ["Policial", "POLICEMAN"],
    ] as const
  ).map(([name, gfx]) => ({ name, gfx: "OBJ_EVENT_GFX_" + gfx })),
];

/** Os chapéus: o do próprio jogador (Original), nenhum, e os dos personagens que usam um. */
export const LOOK_HATS: { name: string; gfx: string | null }[] = [
  { name: "Original", gfx: null },
  { name: "Nenhum", gfx: null },
  ...(
    [
      ["Boné do Red", "RED_NORMAL"],
      ["Chapéu da Leaf", "GREEN_NORMAL"],
      ["Youngster", "YOUNGSTER"],
      ["Bug Catcher", "BUG_CATCHER"],
      ["Camper", "CAMPER"],
      ["Picnicker", "PICNICKER"],
      ["Hiker", "HIKER"],
      ["Sailor", "SAILOR"],
      ["Gentleman", "GENTLEMAN"],
      ["Fisherman", "FISHER"],
      ["Swimmer", "SWIMMER_M_LAND"],
      ["Team Rocket ♂", "ROCKET_M"],
      ["Team Rocket ♀", "ROCKET_F"],
      ["Chef", "CHEF"],
      ["Capitão", "CAPTAIN"],
      ["Policial", "POLICEMAN"],
    ] as const
  ).map(([name, gfx]) => ({ name, gfx: "OBJ_EVENT_GFX_" + gfx })),
];

const STYLES: Swatch[] = LOOK_STYLES.map((style) => ({ name: style.name, ramp: null }));

export const SWATCHES: Record<LookPart, Swatch[]> = {
  hat: COLORS,
  hair: HAIR,
  top: COLORS,
  bottom: COLORS,
  skin: SKIN,
  bag: COLORS,
  shoes: COLORS,
  head: STYLES,
  body: STYLES,
  cap: LOOK_HATS.map((hat) => ({ name: hat.name, ramp: null })),
};

/** O nome de cada parte (o chapéu da Leaf é chapéu, o do Red é boné). */
export function partLabel(part: LookPart, female: boolean): string {
  return {
    hat: female ? "Cor do chapéu" : "Cor do boné",
    hair: "Cor do cabelo",
    top: female ? "Blusa" : "Jaqueta",
    bottom: female ? "Saia" : "Calça",
    skin: "Pele",
    bag: female ? "Bolsa" : "Mochila",
    shoes: "Sapatos",
    head: "Cabelo",
    body: "Roupa",
    cap: "Chapéu",
  }[part];
}

export const DEFAULT_LOOK: Look = { hat: 0, hair: 0, top: 0, bottom: 0, skin: 0, bag: 0, shoes: 0, head: 0, body: 0, cap: 0 };

/** A linha do boneco do mapa onde a cabeça acaba e a roupa começa, e onde começam as pernas. */
export const STYLE_NECK = 22;
const STYLE_LEGS = 27;

/** O personagem de onde vem a cabeça ou a roupa (undefined: a do próprio jogador). */
export function styleGfx(look: Look, part: "head" | "body"): string | undefined {
  return LOOK_STYLES[look[part]]?.gfx ?? undefined;
}

const OUTLINE = new Set([0x000000, 0x7b4141]);
// as cores de pele que os personagens do FireRed usam (clara e sombra)
const SKIN_TONES = new Map<number, 0 | 1>([
  [0xffc594, 0],
  [0xffd5b4, 0],
  [0xf6bd94, 0],
  [0xde9473, 1],
]);

/**
 * Pinta as linhas [from, to) que vieram de outro personagem: a pele com a cor da pele, e o resto com a cor da parte
 * (na cabeça, a do boné ou chapéu; na roupa, a jaqueta em cima, a calça nas pernas e o sapato no pé). Sem máscara: os
 * tons saem da claridade de cada cor (a mais clara vira o tom claro, a mais escura, o escuro).
 */
export function paintStyle(frame: RgbaImage, from: number, to: number, look: Look, region: "head" | "body"): RgbaImage {
  const data = new Uint8Array(frame.data);
  const colorAt = (x: number, y: number) => {
    const i = (y * frame.width + x) * 4;
    return data[i + 3] === 0 ? -1 : (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
  };
  const lowest = (x: number) => {
    for (let y = frame.height - 1; y >= 0; y--) {
      const color = colorAt(x, y);
      if (color >= 0 && !OUTLINE.has(color)) return y;
    }
    return -1;
  };
  // na cabeça vale a cor do boné ou chapéu; sem ela, a do cabelo (estilo que é só cabelo, como o da Beauty)
  const headPart: LookPart = !look.hat && look.hair ? "hair" : "hat";
  const partOf = (x: number, y: number): LookPart => (region === "head" ? headPart : y >= lowest(x) && y >= STYLE_LEGS ? "shoes" : y >= STYLE_LEGS ? "bottom" : "top");
  const groups = new Map<LookPart, Set<number>>();
  for (let y = from; y < to; y++)
    for (let x = 0; x < frame.width; x++) {
      const color = colorAt(x, y);
      if (color < 0 || OUTLINE.has(color) || SKIN_TONES.has(color)) continue;
      const part = partOf(x, y);
      if (!groups.has(part)) groups.set(part, new Set());
      groups.get(part)!.add(color);
    }
  const light = (color: number) => ((color >> 16) & 0xff) * 3 + ((color >> 8) & 0xff) * 6 + (color & 0xff);
  const tones = new Map<LookPart, Map<number, 0 | 1 | 2>>();
  for (const [part, colors] of groups) {
    const sorted = [...colors].sort((a, b) => light(b) - light(a));
    tones.set(part, new Map(sorted.map((color, index) => [color, (sorted.length === 1 ? 1 : Math.min(2, Math.floor((index * 3) / sorted.length))) as 0 | 1 | 2])));
  }
  for (let y = from; y < to; y++)
    for (let x = 0; x < frame.width; x++) {
      const color = colorAt(x, y);
      if (color < 0 || OUTLINE.has(color)) continue;
      const skin = SKIN_TONES.get(color);
      const part = skin !== undefined ? "skin" : partOf(x, y);
      const ramp = SWATCHES[part][look[part]]?.ramp;
      const tone = skin ?? tones.get(part)?.get(color);
      if (!ramp || tone === undefined) continue;
      const i = (y * frame.width + x) * 4;
      data[i] = (ramp[tone] >> 16) & 0xff;
      data[i + 1] = (ramp[tone] >> 8) & 0xff;
      data[i + 2] = ramp[tone] & 0xff;
    }
  return { width: frame.width, height: frame.height, data };
}

export function encodeLook(look: Look): string {
  return LOOK_PARTS.map((part) => look[part].toString(36)).join("");
}

/** O código do visual (10 caracteres; os de 6, 7 e 9, de antes dos sapatos, dos estilos e do chapéu, continuam valendo), ou undefined se não vale. */
export function decodeLook(code: unknown): Look | undefined {
  if (typeof code !== "string" || ![6, 7, 9, LOOK_PARTS.length].includes(code.length) || !/^[0-9a-z]+$/.test(code)) return undefined;
  const look = { ...DEFAULT_LOOK };
  for (const [index, part] of LOOK_PARTS.entries()) {
    let value = parseInt(code[index] ?? "0", 36);
    // um cabelo ou roupa que saiu da lista (o Velho) volta ao original, sem perder o resto do visual
    if ((part === "head" || part === "body") && value >= SWATCHES[part].length) value = 0;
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
export function applyLookSheet(image: RgbaImage, target: { sheet: LookSheet; frameHeight?: number }, look: Look, extra?: Partial<Record<LookPart, readonly number[]>>): RgbaImage {
  const height = target.frameHeight ?? image.height;
  if (height >= image.height) return applyLook(image, target.sheet, look, 0, extra);
  const data = new Uint8Array(image.data);
  for (let top = 0; top < image.height; top += height) {
    const rows = Math.min(height, image.height - top);
    const frame = { width: image.width, height: rows, data: image.data.slice(top * image.width * 4, (top + rows) * image.width * 4) };
    data.set(applyLook(frame, target.sheet, look, top / height, extra).data, top * image.width * 4);
  }
  return { width: image.width, height: image.height, data };
}

/**
 * Pinta um quadro do jogador (no mapa, de frente ou de costas) com o visual, pela máscara da folha. Devolve uma cópia.
 * extra: os tons de cada parte que ficou com a cor original (as cores do cabelo, chapéu e roupa de outro personagem).
 */
export const COLOR_PARTS = ["hat", "hair", "top", "bottom", "skin", "bag", "shoes"] as const;
/** O visual sem as cores escolhidas (só o cabelo, o chapéu e a roupa). */
export const UNCOLORED = Object.fromEntries(COLOR_PARTS.map((part) => [part, 0])) as Pick<Look, (typeof COLOR_PARTS)[number]>;
const blend = (color: number, other: number, amount: number) =>
  [16, 8, 0].reduce((sum, shift) => sum | (Math.round(((color >> shift) & 0xff) * (1 - amount) + ((other >> shift) & 0xff) * amount) << shift), 0);
const shine = (color: number) => ((color >> 16) & 0xff) * 3 + ((color >> 8) & 0xff) * 6 + (color & 0xff);
/** Um tom puxado para perto do médio até no máximo `most` vezes mais claro (ou mais escuro) que ele. */
function nearTone(main: number, tone: number, most: number): number {
  const ratio = shine(tone) > shine(main) ? shine(tone) / Math.max(1, shine(main)) : shine(main) / Math.max(1, shine(tone));
  if (ratio <= most) return tone;
  const target = shine(tone) > shine(main) ? shine(main) * most : shine(main) / most;
  return blend(main, tone, (target - shine(main)) / (shine(tone) - shine(main)));
}
const lightness = (data: Uint8Array, i: number) => data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;

/**
 * Com uma cor escolhida, a beira do boneco (e das fotos) continua escura onde era escura nas cores do jogo: o tom do
 * cabelo, do chapéu ou do sapato que fazia as vezes de contorno não vira um pixel claro sem contorno no fundo (o cabelo
 * loiro, o chapéu branco). `plain` é o mesmo desenho sem as cores escolhidas.
 */
export function keepEdges(frame: RgbaImage, plain: RgbaImage): RgbaImage {
  if (plain.width !== frame.width || plain.height !== frame.height) return frame;
  const data = new Uint8Array(frame.data);
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < frame.width && y < frame.height && frame.data[(y * frame.width + x) * 4 + 3]! > 0;
  for (let y = 0; y < frame.height; y++)
    for (let x = 0; x < frame.width; x++) {
      const i = (y * frame.width + x) * 4;
      if (!frame.data[i + 3] || !plain.data[i + 3] || [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => opaque(x + dx!, y + dy!))) continue;
      const now = lightness(frame.data, i), before = lightness(plain.data, i);
      if (now <= 110 || before > 110) continue;
      const scale = Math.max(before, 40) / now;
      for (let k = 0; k < 3; k++) data[i + k] = Math.round(frame.data[i + k]! * scale);
    }
  return { width: frame.width, height: frame.height, data };
}

export function applyLook(frame: RgbaImage, sheet: LookSheet, look: Look, frameIndex = 0, extra?: Partial<Record<LookPart, readonly number[]>>): RgbaImage {
  const rampOf = (part: LookPart) => SWATCHES[part][look[part]]?.ramp ?? extra?.[part];
  if (!LOOK_PARTS.some(rampOf)) return frame;
  const mask = lookMask(sheet);
  if (!mask) return frame;
  // os quadros do mapa ficam lado a lado na máscara; os de costas, um embaixo do outro
  const across = (mask.rows[0]?.length ?? 0) > frame.width;
  const ox = across ? frameIndex * frame.width : 0;
  const oy = across ? 0 : frameIndex * frame.height;
  const data = new Uint8Array(frame.data);
  const photo = sheet.endsWith("_front") || sheet.endsWith("_back");
  for (let y = 0; y < frame.height; y++) {
    const row = mask.rows[oy + y];
    if (!row) continue;
    for (let x = 0; x < frame.width; x++) {
      const part = LETTERS[row[ox + x] ?? ""];
      const i = (y * frame.width + x) * 4;
      if (!part || data[i + 3] === 0) continue;
      const ramp = rampOf(part);
      if (!ramp) continue;
      const tones = mask.tones.get(row[ox + x]!);
      const tone = tones?.get((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
      if (tone === undefined) continue;
      // o tom mais escuro da peça na beira do boneco faz as vezes de contorno: fica no tom mais escuro da cor nova (a calça
      // branca não deixa um pixel cinza-claro sem contorno na beira)
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nx = x + dx!, ny = y + dy!;
        return nx < 0 || ny < 0 || nx >= frame.width || ny >= frame.height || frame.data[(ny * frame.width + nx) * 4 + 3] === 0;
      });
      const darkest = tone === Math.max(...tones!.values());
      let value = edge && darkest ? ramp[ramp.length - 1]! : (ramp[tone] ?? ramp[ramp.length - 1]!);
      // nas fotos, o tom escuro da pele cobre braços e pernas inteiros (não só a sombra, como no mapa): fica entre o médio e
      // o escuro da cor escolhida, e o braço da Pokébola não vira quase contorno com a pele escura
      if (photo && part === "skin" && tone === 2 && !(edge && darkest) && ramp.length > 2) value = blend(ramp[1]!, ramp[2]!, 0.45);
      // nas fotos, a jaqueta e a calça escolhidas ficam com os tons perto do médio, como no FireRed (cerca de 1,4× de
      // claridade entre um tom e o outro): com o Marinho ou o Preto, uma perna não fica clara e a outra quase preta
      if (photo && (part === "top" || part === "bottom") && tone !== 1 && !(edge && darkest) && ramp.length > 2 && SWATCHES[part][look[part]]?.ramp) value = nearTone(ramp[1]!, value, 1.45);
      // se até o tom mais escuro da cor nova for claro (as botas brancas da Team Rocket), a beira escurece
      const light = (((value >> 16) & 0xff) * 30 + ((value >> 8) & 0xff) * 59 + (value & 0xff) * 11) / 100;
      if (edge && darkest && light > 110) value = [16, 8, 0].reduce((color, shift) => color | (Math.round(((value >> shift) & 0xff) * 0.55) << shift), 0);
      data[i] = (value >> 16) & 0xff;
      data[i + 1] = (value >> 8) & 0xff;
      data[i + 2] = value & 0xff;
    }
  }
  return { width: frame.width, height: frame.height, data };
}
