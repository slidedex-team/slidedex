import path from "node:path";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { REST, Routes } from "discord.js";
import sharp from "sharp";
import { loadConfig } from "../../src/config/env.js";
import { BADGE_COUNT, NPC_EMOJI_GFX, PLACE_EMOJIS, badgeEmojiName, npcEmojiName, placeEmojiName } from "../../src/modules/campaign/overworldEmojis.js";
import { paths } from "../../src/shared/paths.js";
import { writeFileAtomic } from "../scraper/lib/fs.js";

interface Raw {
  width: number;
  height: number;
  data: Uint8Array;
}

interface Graphic {
  file: string;
  width: number;
  height: number;
  frames: number;
}

interface MapData {
  below: string;
  above: string;
  warps: { x: number; y: number; dest: string }[];
}

const SIZE = 128;

async function load(file: string, region?: { left: number; top: number; width: number; height: number }): Promise<Raw> {
  let image = sharp(paths.resolve(file)).ensureAlpha();
  if (region) image = image.extract(region);
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

/** Recorta as bordas transparentes. */
function trim(image: Raw): Raw {
  let left = image.width;
  let top = image.height;
  let right = -1;
  let bottom = -1;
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

/** Centraliza num quadrado (embaixo, para os personagens ficarem de pé) e amplia sem borrar. */
async function square(image: Raw, anchor: "center" | "bottom"): Promise<Buffer> {
  const side = Math.max(image.width, image.height);
  const canvas = new Uint8Array(side * side * 4);
  const dx = Math.floor((side - image.width) / 2);
  const dy = anchor === "bottom" ? side - image.height : Math.floor((side - image.height) / 2);
  for (let y = 0; y < image.height; y++) canvas.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), ((dy + y) * side + dx) * 4);
  const scale = Math.max(1, Math.floor(SIZE / side));
  return sharp(Buffer.from(canvas), { raw: { width: side, height: side, channels: 4 } })
    .resize(side * scale, side * scale, { kernel: "nearest" })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** As insígnias de Kanto coloridas do PokeAPI/sprites (no cartão de treinador do FRLG elas são cinza). */
const badgeUrl = (badge: number) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/${badge}.png`;

async function badgeImage(badge: number): Promise<Buffer> {
  const response = await fetch(badgeUrl(badge));
  if (!response.ok) throw new Error(`Insígnia ${badge}: HTTP ${response.status}`);
  const { data, info } = await sharp(Buffer.from(await response.arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return square(trim({ width: info.width, height: info.height, data: new Uint8Array(data) }), "center");
}

async function npcImage(graphic: Graphic): Promise<Buffer> {
  const frame = await load(graphic.file, { left: 0, top: 0, width: graphic.width, height: graphic.height });
  return square(trim(frame), "bottom");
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
  return square(trim(clearGround(below, sides, { x: door.x * 16 - left, y: door.y * 16 - top })), "center");
}

async function main() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false }, preview: { type: "string" }, replace: { type: "boolean", default: false } } });
  const world = JSON.parse(await readFile(paths.resolve("data/generated/overworld.json"), "utf8")) as { graphics: Record<string, Graphic>; maps: Record<string, MapData> };

  const images = new Map<string, Buffer>();
  for (const gfx of NPC_EMOJI_GFX) {
    const graphic = world.graphics[gfx];
    if (!graphic) {
      console.log(`Sem sprite: ${gfx}`);
      continue;
    }
    images.set(npcEmojiName(gfx), await npcImage(graphic));
  }
  for (const [place, { sprite: spec }] of Object.entries(PLACE_EMOJIS) as [string, { sprite?: { map: string; door: string; box: readonly [number, number, number, number] } }][]) {
    if (!spec) continue;
    const map = world.maps[spec.map];
    const door = map?.warps.find((warp) => warp.dest === spec.door);
    if (!map || !door) {
      console.log(`Sem porta: ${place} (${spec.map} -> ${spec.door})`);
      continue;
    }
    images.set(placeEmojiName(place), await placeImage(map, door, spec.box));
  }
  for (let badge = 1; badge <= BADGE_COUNT; badge++) images.set(badgeEmojiName(badge), await badgeImage(badge));
  if (values.preview) for (const [name, png] of images) await writeFileAtomic(path.join(values.preview, `${name}.png`), png);
  console.log(`${images.size} emojis de personagens, lugares e insígnias gerados.`);
  if (values["dry-run"]) return;

  const config = loadConfig();
  const rest = new REST().setToken(config.discord.token);
  const route = Routes.applicationEmojis(config.discord.clientId);
  const existing = new Map(((await rest.get(route)) as { items: { id: string; name: string }[] }).items.map((emoji) => [emoji.name, emoji.id]));
  let uploaded = 0;
  for (const [name, png] of images) {
    const id = existing.get(name);
    if (id && !values.replace) continue;
    if (id) await rest.delete(Routes.applicationEmoji(config.discord.clientId, id));
    await rest.post(route, { body: { name, image: `data:image/png;base64,${png.toString("base64")}` } });
    uploaded++;
  }
  console.log(`${uploaded} emojis enviados para o app. Rode npm run emojis:sync para atualizar o manifesto.`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
