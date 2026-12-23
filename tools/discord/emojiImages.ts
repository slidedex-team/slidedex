import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { ItemData } from "../../src/domain/gamedata.js";
import { POKEMON_TYPES } from "../../src/domain/types.js";
import { loadDefaultBattleAssets } from "../../src/modules/battle-render/scene.js";
import { STATUS_PT } from "../../src/modules/battle-render/localize.js";
import { hoennNpcEmojis } from "../../src/modules/campaign/hoennPeople.js";
import { BADGE_COUNT, NPC_EMOJI_GFX, PLACE_EMOJIS, badgeEmojiName, npcEmojiName, placeEmojiName } from "../../src/modules/campaign/overworldEmojis.js";
import { CONTEST_EMOJIS, itemEmojiName, pokemonEmojiName, statusEmojiName, typeEmojiName, contestEmojiName, type EmojiLayout } from "../../src/modules/emojis/EmojiRegistry.js";
import { allHpBarEmojis } from "../../src/modules/emojis/hpBarEmojis.js";
import { translateTypeIcon } from "../../src/modules/summary-render/ptLabels.js";
import { paths } from "../../src/shared/paths.js";
import { DECOMP_COMMITS } from "../scraper/battle/scrapeBattleAssets.js";
import { decodeIndexedPng, parseJascPalette, renderSprite, type IndexedImage } from "../scraper/battle/gba.js";
import { DecompSource } from "../scraper/decomp/source.js";
import { pixelEmojiImages } from "./pixelEmojis.js";

/** Imagem crua (RGBA). */
export interface Raw {
  width: number;
  height: number;
  data: Uint8Array;
}

/** O maior lado de um emoji no Discord (ele guarda até 128 px). */
export const EMOJI_SIZE = 128;

/** Recorta as bordas transparentes. */
export function trim(image: Raw): Raw {
  let [left, top, right, bottom] = [image.width, image.height, -1, -1];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return image;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) data.set(image.data.subarray(((top + y) * image.width + left) * 4, ((top + y) * image.width + left + width) * 4), y * width * 4);
  return { width, height, data };
}

/** Amplia sem borrar (pixel art), no maior múltiplo inteiro que cabe em 128 px. */
export async function pixelPng(image: Raw): Promise<Buffer> {
  const scale = Math.max(1, Math.floor(EMOJI_SIZE / Math.max(image.width, image.height)));
  return sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels: 4 } })
    .resize(image.width * scale, image.height * scale, { kernel: "nearest" })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Centraliza num quadrado (embaixo, para personagens e Pokémon ficarem de pé) e amplia sem borrar. */
export async function squarePng(image: Raw, anchor: "center" | "bottom" = "center"): Promise<Buffer> {
  const side = Math.max(image.width, image.height);
  const data = new Uint8Array(side * side * 4);
  const dx = Math.floor((side - image.width) / 2);
  const dy = anchor === "bottom" ? side - image.height : Math.floor((side - image.height) / 2);
  for (let y = 0; y < image.height; y++) data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), ((dy + y) * side + dx) * 4);
  return pixelPng({ width: side, height: side, data });
}

async function load(file: string, region?: { left: number; top: number; width: number; height: number }): Promise<Raw> {
  let image = sharp(paths.resolve(file)).ensureAlpha();
  if (region) image = image.extract(region);
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

function crop(image: Raw, x: number, y: number, width: number, height: number): Raw {
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) data.set(image.data.subarray(((y + row) * image.width + x) * 4, ((y + row) * image.width + x + width) * 4), row * width * 4);
  return { width, height, data };
}

function blit(target: Raw, source: Raw, sx: number, sy: number, width: number, height: number, dx: number, dy: number, flip = false): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((sy + y) * source.width + sx + (flip ? width - 1 - x : x)) * 4;
      if (source.data[from + 3] === 0) continue;
      target.data.set(source.data.subarray(from, from + 4), ((dy + y) * target.width + dx + x) * 4);
    }
  }
}

// --- Itens: o ícone da mochila do FireRed (o do Emerald só para o que o FireRed não tem) ---

export function parseItemIconTable(itemsHeader: string, iconTable: string): Map<string, { icon: string; palette: string }> {
  const files = new Map<string, string>();
  for (const [, symbol, file] of itemsHeader.matchAll(/(gItemIcon(?:Palette)?_\w+)\[\]\s*=\s*INC(?:GFX|BIN)_U32\(\s*"([^"]+)"/g)) {
    files.set(symbol!, file!.replace(/\.4bpp(\.lz)?$/, ".png").replace(/\.gbapal(\.lz)?$/, ".pal"));
  }
  const table = new Map<string, { icon: string; palette: string }>();
  for (const [, constant, icon, palette] of iconTable.matchAll(/\[(ITEM_\w+)\]\s*=\s*\{\s*(\w+)\s*,\s*(\w+)\s*\}/g)) {
    const iconFile = files.get(icon!);
    const paletteFile = files.get(palette!);
    if (iconFile && paletteFile && !/question_mark/.test(iconFile)) table.set(constant!, { icon: iconFile, palette: paletteFile });
  }
  return table;
}

/** Os discos de TM e HM são o mesmo desenho com a paleta do tipo: um emoji por tipo ("i_tm_fire"). */
export function sharedItemEmojiName(palette: string): string | undefined {
  const match = /([a-z]+)_tm_hm\.pal$/.exec(palette);
  return match ? "i_tm_" + match[1] : undefined;
}

/**
 * O disco de TM/HM tem o contorno de fora com cantos em cinza claro (cores 11 e 15 da paleta), que viram um halo no
 * fundo escuro do Discord: no contorno de fora, o cinza claro some e o cinza médio vira o escuro (cor 1). O furo do
 * meio fica como está.
 */
export function cleanDiscOutline(image: IndexedImage): IndexedImage {
  const { width, height, indices } = image;
  const outside = new Uint8Array(width * height);
  const queue: number[] = [];
  for (let x = 0; x < width; x++) queue.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) queue.push(y * width, y * width + width - 1);
  while (queue.length) {
    const at = queue.pop()!;
    if (outside[at] || indices[at] !== 0) continue;
    outside[at] = 1;
    const x = at % width;
    if (x > 0) queue.push(at - 1);
    if (x < width - 1) queue.push(at + 1);
    if (at >= width) queue.push(at - width);
    if (at < width * (height - 1)) queue.push(at + width);
  }
  const next = Uint8Array.from(indices);
  const touchesOutside = (at: number) => {
    const x = at % width;
    return (x > 0 && outside[at - 1]) || (x < width - 1 && outside[at + 1]) || (at >= width && outside[at - width]) || (at < width * (height - 1) && outside[at + width]);
  };
  for (let at = 0; at < indices.length; at++) {
    if (!touchesOutside(at)) continue;
    if (indices[at] === 11) next[at] = 0;
    else if (indices[at] === 15) next[at] = 1;
  }
  return { ...image, indices: next };
}

async function itemImages(images: Map<string, Buffer>, layout: EmojiLayout, log: (line: string) => void): Promise<void> {
  const items = JSON.parse(await readFile(path.join(paths.gen3Data, "items.json"), "utf8")) as ItemData[];
  const sources = await Promise.all(
    (["pokefirered", "pokeemerald"] as const).map(async (repo) => {
      const source = await DecompSource.open(repo, path.join(paths.cache, "decomp"), DECOMP_COMMITS[repo]);
      return { source, table: parseItemIconTable(await source.read("src/data/graphics/items.h"), await source.read("src/data/item_icon_table.h")) };
    }),
  );
  for (const item of items) {
    const found = sources.map(({ source, table }) => ({ source, entry: table.get(item.constant) })).find(({ entry }) => entry);
    if (!found?.entry) {
      log("Sem ícone no decomp: " + item.name + " (" + item.constant + ")");
      continue;
    }
    const name = sharedItemEmojiName(found.entry.palette) ?? itemEmojiName(item.name);
    layout.items[item.name] = name;
    if (images.has(name)) continue;
    const decoded = decodeIndexedPng(await found.source.readBinary(found.entry.icon));
    const png = sharedItemEmojiName(found.entry.palette) ? cleanDiscOutline(decoded) : decoded;
    const palette = parseJascPalette(await found.source.read(found.entry.palette))[0]!;
    images.set(name, await squarePng(trim(renderSprite(png, palette))));
  }
}

// --- Tipos, categorias de concurso e problemas de status: os do jogo, escritos em português ---

async function labelImages(images: Map<string, Buffer>, layout: EmojiLayout): Promise<void> {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("firered-leafgreen");
  for (const type of POKEMON_TYPES) {
    const file = "assets/summary/firered-leafgreen/type-" + type + ".png";
    const icon = translateTypeIcon({ fonts }, type, await battle.image(file));
    images.set(typeEmojiName(type), await pixelPng(trim(icon)));
    layout.types[type] = typeEmojiName(type);
  }
  for (const contest of CONTEST_EMOJIS) {
    const icon = translateTypeIcon({ fonts: await battle.fontSet("emerald") }, contest, await battle.image("assets/summary/emerald/type-" + contest + ".png"));
    images.set(contestEmojiName(contest), await pixelPng(trim(icon)));
    layout.contest[contest] = contestEmojiName(contest);
  }
  // status-icons.png: PSN, PAR, SLP, FRZ, BRN, PKRS, FNT, um embaixo do outro (8 px cada); o render já escreve em português
  const sheet = await battle.image("assets/party/firered-leafgreen/status-icons.png");
  const frames = ["psn", "par", "slp", "frz", "brn", null, "fnt"] as const;
  for (const [frame, key] of frames.entries()) {
    if (!key || (frame + 1) * 8 > sheet.height) continue;
    const icon = crop({ width: sheet.width, height: sheet.height, data: sheet.data }, 0, frame * 8, sheet.width, 8);
    images.set(statusEmojiName(key), await pixelPng(trim(icon)));
    layout.status[key] = statusEmojiName(key);
  }
}

// --- Barra de HP (rótulo, pontas e o meio em 3 cores) ---

async function hpImages(images: Map<string, Buffer>, layout: EmojiLayout): Promise<void> {
  const ui = "assets/battle/firered-leafgreen/ui/";
  const size = 16;
  const barY = 4;
  const label = await load(ui + "hp-label.png");
  const border = await load(ui + "hp-left-border.png");
  const bars = { green: await load(ui + "hp-bar-green.png"), yellow: await load(ui + "hp-bar-yellow.png"), red: await load(ui + "hp-bar-red.png") };
  // hp-bar-*.png: 9 blocos de 8x8, o bloco n tem n pixels preenchidos (0 = vazio)
  const tile = (target: Raw, color: keyof typeof bars, level: number, dx: number) => blit(target, bars[color], level * 8, 0, 8, 8, dx, barY);
  for (const emoji of allHpBarEmojis()) {
    const image: Raw = { width: size, height: size, data: new Uint8Array(size * size * 4) };
    const color = emoji.color ?? "green";
    if (emoji.key === "label") blit(image, label, 0, 0, 16, 8, 0, barY);
    if (emoji.key === "a") {
      blit(image, border, 0, 0, 8, 8, 0, barY);
      tile(image, color, emoji.level, 8);
    }
    if (emoji.key === "b") {
      tile(image, color, Math.min(8, emoji.level), 0);
      tile(image, color, Math.max(0, emoji.level - 8), 8);
    }
    if (emoji.key === "c") {
      tile(image, color, emoji.level, 0);
      blit(image, border, 0, 0, 8, 8, 8, barY, true);
    }
    images.set(emoji.name, await pixelPng(image));
    layout.ui.push(emoji.name);
  }
}

// --- Personagens, prédios e insígnias do mapa ---

interface Graphic {
  file: string;
  width: number;
  height: number;
}

interface MapData {
  below: string;
  above: string;
  warps: { x: number; y: number; dest: string }[];
}

type Sides = { top: boolean; bottom: boolean; left: boolean; right: boolean };

/**
 * O chão em volta do prédio vira transparente: as cores da borda do recorte, a partir das bordas, até bater no contorno.
 * Bordas cortadas pelo fim do mapa (o prédio encostado nele) ficam de fora. Sobra só o maior pedaço (o prédio).
 */
function clearGround(image: Raw, sides: Sides, door: { x: number; y: number }): Raw {
  const key = (i: number) => image.data[i]! * 65536 + image.data[i + 1]! * 256 + image.data[i + 2]!;
  const seeds: number[] = [];
  for (let x = 0; x < image.width; x++) {
    if (sides.top) seeds.push(x);
    if (sides.bottom) seeds.push((image.height - 1) * image.width + x);
  }
  for (let y = 0; y < image.height; y++) {
    if (sides.left) seeds.push(y * image.width);
    if (sides.right) seeds.push(y * image.width + image.width - 1);
  }
  const ground = new Set(seeds.map((p) => key(p * 4)));
  const data = new Uint8Array(image.data);
  const seen = new Uint8Array(image.width * image.height);
  // a porta é do prédio, mesmo com as cores do chão
  for (let y = door.y; y < door.y + 16; y++) for (let x = door.x; x < door.x + 16; x++) seen[y * image.width + x] = 1;
  const queue = [...seeds];
  while (queue.length) {
    const p = queue.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    if (!ground.has(key(p * 4))) continue;
    data[p * 4 + 3] = 0;
    const x = p % image.width;
    if (x > 0) queue.push(p - 1);
    if (x < image.width - 1) queue.push(p + 1);
    if (p >= image.width) queue.push(p - image.width);
    if (p + image.width < image.width * image.height) queue.push(p + image.width);
  }
  return largestPiece({ ...image, data });
}

/** Mantém os pedaços opacos grandes (8 vizinhos): somem tufos de grama e placas soltas em volta. */
function largestPiece(image: Raw): Raw {
  const label = new Int32Array(image.width * image.height).fill(-1);
  const sizes: number[] = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== -1 || image.data[start * 4 + 3] === 0) continue;
    const id = sizes.length;
    let size = 0;
    const stack = [start];
    label[start] = id;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % image.width;
      const y = Math.floor(p / image.width);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height) continue;
          const q = ny * image.width + nx;
          if (label[q] !== -1 || image.data[q * 4 + 3] === 0) continue;
          label[q] = id;
          stack.push(q);
        }
      }
    }
    sizes.push(size);
  }
  const biggest = Math.max(...sizes);
  const data = new Uint8Array(image.data);
  for (let p = 0; p < label.length; p++) if (label[p]! >= 0 && sizes[label[p]!]! * 8 < biggest) data[p * 4 + 3] = 0;
  return { ...image, data };
}

/** As insígnias de Kanto coloridas do PokeAPI/sprites (no cartão de treinador do FRLG elas são cinza). */
const badgeUrl = (badge: number) => "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/" + badge + ".png";

async function badgeImage(badge: number): Promise<Buffer> {
  const response = await fetch(badgeUrl(badge));
  if (!response.ok) throw new Error("Insígnia " + badge + ": HTTP " + response.status);
  const { data, info } = await sharp(Buffer.from(await response.arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return squarePng(trim({ width: info.width, height: info.height, data: new Uint8Array(data) }));
}

async function placeImage(map: MapData, door: { x: number; y: number }, box: readonly [number, number, number, number]): Promise<Buffer> {
  const [l, t, r, b] = box;
  const { width = 0, height = 0 } = await sharp(paths.resolve(map.below)).metadata();
  const left = Math.max(0, (door.x + l) * 16);
  const top = Math.max(0, (door.y + t) * 16);
  const right = Math.min(width, (door.x + r + 1) * 16);
  const bottom = Math.min(height, (door.y + b + 1) * 16);
  const region = { left, top, width: right - left, height: bottom - top };
  const below = await load(map.below, region);
  const above = await load(map.above, region);
  for (let i = 0; i < above.data.length; i += 4) if (above.data[i + 3]) below.data.set(above.data.subarray(i, i + 4), i);
  const sides = { top: (door.y + t) * 16 >= 0, left: (door.x + l) * 16 >= 0, bottom: bottom === (door.y + b + 1) * 16, right: right === (door.x + r + 1) * 16 };
  return squarePng(trim(clearGround(below, sides, { x: door.x * 16 - left, y: door.y * 16 - top })));
}

async function overworldImages(images: Map<string, Buffer>, layout: EmojiLayout, log: (line: string) => void): Promise<void> {
  const world = JSON.parse(await readFile(paths.resolve("data/generated/overworld.json"), "utf8")) as { graphics: Record<string, Graphic>; maps: Record<string, MapData> };
  for (const gfx of NPC_EMOJI_GFX) {
    const graphic = world.graphics[gfx];
    if (!graphic) {
      log("Sem sprite: " + gfx);
      continue;
    }
    const name = npcEmojiName(gfx);
    images.set(name, await squarePng(trim(await load(graphic.file, { left: 0, top: 0, width: graphic.width, height: graphic.height })), "bottom"));
    layout.ui.push(name);
  }
  const hoenn = JSON.parse(await readFile(paths.resolve("data/generated/hoenn/overworld.json"), "utf8")) as { graphics: Record<string, Graphic> };
  for (const { name, gfx } of hoennNpcEmojis()) {
    const graphic = hoenn.graphics[gfx];
    if (!graphic) {
      log("Sem sprite de Hoenn: " + gfx);
      continue;
    }
    images.set(name, await squarePng(trim(await load(graphic.file, { left: 0, top: 0, width: graphic.width, height: graphic.height })), "bottom"));
    layout.ui.push(name);
  }
  for (const [place, { sprite: spec }] of Object.entries(PLACE_EMOJIS) as [string, { sprite?: { map: string; door: string; box: readonly [number, number, number, number] } }][]) {
    if (!spec) continue;
    const map = world.maps[spec.map];
    const door = map?.warps.find((warp) => warp.dest === spec.door);
    if (!map || !door) {
      log("Sem porta: " + place + " (" + spec.map + " -> " + spec.door + ")");
      continue;
    }
    images.set(placeEmojiName(place), await placeImage(map, door, spec.box));
    layout.ui.push(placeEmojiName(place));
  }
  for (let badge = 1; badge <= BADGE_COUNT; badge++) {
    images.set(badgeEmojiName(badge), await badgeImage(badge));
    layout.ui.push(badgeEmojiName(badge));
  }
}

// --- Pokémon: o ícone do menu (o primeiro quadro), de pé ---

async function pokemonImages(images: Map<string, Buffer>, layout: EmojiLayout, log: (line: string) => void): Promise<void> {
  const byDex = new Map<number, string>();
  for (const folder of await readdir(paths.resolve("assets/pokemon"))) {
    const dex = Number(folder.slice(0, 4));
    if (dex >= 1 && dex <= 386 && !byDex.has(dex)) byDex.set(dex, folder);
  }
  for (let dex = 1; dex <= 386; dex++) {
    const folder = byDex.get(dex);
    if (!folder) {
      log("Sem ícone: Pokémon " + dex);
      continue;
    }
    // a forma padrão (Unown A e Deoxys Normal não têm a pasta "default")
    const forms = await readdir(paths.resolve("assets/pokemon/" + folder));
    const form = ["default", "normal", "a"].find((name) => forms.includes(name)) ?? forms.sort()[0];
    const icon = form ? await load("assets/pokemon/" + folder + "/" + form + "/icon.png").catch(() => undefined) : undefined;
    if (!icon) {
      log("Sem ícone: " + folder);
      continue;
    }
    // o ícone tem 2 quadros (32x32 cada) em alguns jogos: o primeiro é o parado
    const first = icon.height > icon.width ? crop(icon, 0, 0, icon.width, icon.width) : icon;
    images.set(pokemonEmojiName(dex), await squarePng(trim(first), "bottom"));
    layout.pokemon[dex] = pokemonEmojiName(dex);
  }
}

/** Todos os emojis do bot: a imagem de cada nome e onde cada um é usado. */
export async function buildEmojiSet(options: { only?: Set<string>; log?: (line: string) => void } = {}): Promise<{ images: Map<string, Buffer>; layout: EmojiLayout }> {
  const log = options.log ?? console.log;
  const images = new Map<string, Buffer>();
  const layout: EmojiLayout = { pokemon: {}, items: {}, types: {}, contest: {}, status: {}, ui: [] };
  const groups: [string, () => Promise<void>][] = [
    ["pokemon", () => pokemonImages(images, layout, log)],
    ["items", () => itemImages(images, layout, log)],
    ["labels", () => labelImages(images, layout)],
    ["hp", () => hpImages(images, layout)],
    ["overworld", () => overworldImages(images, layout, log)],
    ["pixel", async () => {
      for (const [name, image] of await pixelEmojiImages(log)) {
        images.set(name, await squarePng(image));
        layout.ui.push(name);
      }
    }],
  ];
  for (const [group, build] of groups) if (!options.only || options.only.has(group)) await build();
  return { images, layout };
}

/** Impressão digital dos pixels (o PNG que o Discord devolve é recomprimido, os pixels não mudam). */
export async function pixelHash(png: Buffer): Promise<string> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // pixels transparentes contam todos iguais (a cor deles some no Discord)
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) data.fill(0, i, i + 4);
  return createHash("sha256").update(info.width + "x" + info.height).update(data).digest("hex");
}
