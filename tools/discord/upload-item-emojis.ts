import path from "node:path";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { REST, Routes } from "discord.js";
import sharp from "sharp";
import { loadConfig } from "../../src/config/env.js";
import type { ItemData } from "../../src/domain/gamedata.js";
import { paths } from "../../src/shared/paths.js";
import { DECOMP_COMMITS } from "../scraper/battle/scrapeBattleAssets.js";
import { decodeIndexedPng, parseJascPalette, renderSprite, type RgbaImage } from "../scraper/battle/gba.js";
import { DecompSource } from "../scraper/decomp/source.js";
import { writeFileAtomic } from "../scraper/lib/fs.js";
import { ITEM_EMOJI_ALIASES } from "./emojiNames.js";

const HOST_GUILD_PATTERN = /slidedex emojis host/i;
const STATIC_EMOJI_LIMIT = [50, 100, 150, 250];
const EMOJI_SIZE = 128;

interface ApiEmoji {
  id: string;
  name: string;
  animated?: boolean;
}

export function parseItemIconTable(itemsHeader: string, iconTable: string): Map<string, { icon: string; palette: string }> {
  const files = new Map<string, string>();
  for (const [, symbol, file] of itemsHeader.matchAll(/(gItemIcon(?:Palette)?_\w+)\[\]\s*=\s*INC(?:GFX|BIN)_U32\(\s*"([^"]+)"/g)) {
    files.set(symbol!, file!.replace(/\.4bpp(\.lz)?$/, ".png").replace(/\.gbapal(\.lz)?$/, ".pal"));
  }
  const table = new Map<string, { icon: string; palette: string }>();
  for (const [, constant, icon, palette] of iconTable.matchAll(/\[(ITEM_\w+)\]\s*=\s*\{\s*(\w+)\s*,\s*(\w+)\s*\}/g)) {
    const iconFile = files.get(icon!);
    const paletteFile = files.get(palette!);
    if (iconFile && paletteFile) table.set(constant!, { icon: iconFile, palette: paletteFile });
  }
  return table;
}

export function emojiNameFor(item: string): string {
  return ITEM_EMOJI_ALIASES[item] ?? item.replace(/-/g, "");
}

function trim(image: RgbaImage): RgbaImage {
  let [minX, minY, maxX, maxY] = [image.width, image.height, -1, -1];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return image;
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) data.set(image.data.subarray(((minY + y) * image.width + minX) * 4, ((minY + y) * image.width + maxX + 1) * 4), y * width * 4);
  return { width, height, data };
}

export async function emojiPng(icon: RgbaImage): Promise<Buffer> {
  const trimmed = trim(icon);
  const scale = Math.max(1, Math.floor(EMOJI_SIZE / Math.max(trimmed.width, trimmed.height)));
  return sharp(Buffer.from(trimmed.data), { raw: { width: trimmed.width, height: trimmed.height, channels: 4 } })
    .resize(trimmed.width * scale, trimmed.height * scale, { kernel: "nearest" })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function main() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false }, preview: { type: "string" } } });
  const config = loadConfig();
  const rest = new REST().setToken(config.discord.token);
  const items = JSON.parse(await readFile(path.join(paths.gen3Data, "items.json"), "utf8")) as ItemData[];

  const guilds = (await rest.get(Routes.userGuilds())) as { id: string; name: string }[];
  const hosts = guilds.filter((guild) => HOST_GUILD_PATTERN.test(guild.name)).sort((a, b) => a.name.localeCompare(b.name));
  const existing = new Set<string>();
  const capacity: { id: string; name: string; free: number }[] = [];
  for (const guild of hosts) {
    const info = (await rest.get(Routes.guild(guild.id))) as { premium_tier: number };
    const emojis = (await rest.get(Routes.guildEmojis(guild.id))) as ApiEmoji[];
    for (const emoji of emojis) existing.add(emoji.name);
    const used = emojis.filter((emoji) => !emoji.animated).length;
    capacity.push({ id: guild.id, name: guild.name, free: STATIC_EMOJI_LIMIT[info.premium_tier]! - used });
  }

  const missing = items.filter((item) => !existing.has(emojiNameFor(item.name)) && !item.name.startsWith("tm") && !item.name.startsWith("hm"));
  if (!missing.length) {
    console.log("Nenhum item sem emoji.");
    return;
  }

  const source = await DecompSource.open("pokeemerald", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokeemerald);
  const table = parseItemIconTable(await source.read("src/data/graphics/items.h"), await source.read("src/data/item_icon_table.h"));

  let uploaded = 0;
  for (const item of missing) {
    const entry = table.get(item.constant);
    if (!entry) {
      console.log(`Sem ícone no decomp: ${item.name} (${item.constant})`);
      continue;
    }
    const host = capacity.filter((guild) => guild.free > 0).sort((a, b) => b.free - a.free)[0];
    if (!host) {
      console.log("Sem vagas de emoji nos servidores host.");
      break;
    }
    const png = decodeIndexedPng(await source.readBinary(entry.icon));
    const palette = parseJascPalette(await source.read(entry.palette))[0]!;
    const image = await emojiPng(renderSprite(png, palette));
    const name = emojiNameFor(item.name);
    if (values.preview) await writeFileAtomic(path.join(values.preview, `${name}.png`), image);
    if (values["dry-run"]) {
      console.log(`[dry-run] ${name} <- ${entry.icon} + ${entry.palette} -> ${host.name}`);
      continue;
    }
    await rest.post(Routes.guildEmojis(host.id), { body: { name, image: `data:image/png;base64,${image.toString("base64")}` }, reason: "SlideDex: ícone de item da Gen 3" });
    host.free--;
    uploaded++;
    console.log(`+ :${name}: em ${host.name}`);
  }
  console.log(`${uploaded} emojis enviados. Rode npm run emojis:sync para atualizar o manifesto.`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
