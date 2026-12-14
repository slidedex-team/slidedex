import path from "node:path";
import { parseArgs } from "node:util";
import { REST, Routes } from "discord.js";
import sharp from "sharp";
import { loadConfig } from "../../src/config/env.js";
import { allHpBarEmojis } from "../../src/modules/emojis/hpBarEmojis.js";
import { paths } from "../../src/shared/paths.js";
import { writeFileAtomic } from "../scraper/lib/fs.js";

interface Raw {
  width: number;
  height: number;
  data: Uint8Array;
}

const UI = "assets/battle/firered-leafgreen/ui";
const SIZE = 16;
const BAR_Y = 4;
const SCALE = 8;

async function load(file: string): Promise<Raw> {
  const { data, info } = await sharp(paths.resolve(`${UI}/${file}`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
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

async function main() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false }, preview: { type: "string" } } });
  const label = await load("hp-label.png");
  const border = await load("hp-left-border.png");
  const bars = { green: await load("hp-bar-green.png"), yellow: await load("hp-bar-yellow.png"), red: await load("hp-bar-red.png") };
  // hp-bar-*.png: 9 tiles de 8x8, o tile n tem n pixels preenchidos (0 = vazio).
  const tile = (target: Raw, color: keyof typeof bars, level: number, dx: number) => blit(target, bars[color], level * 8, 0, 8, 8, dx, BAR_Y);

  const images = new Map<string, Buffer>();
  for (const emoji of allHpBarEmojis()) {
    const image: Raw = { width: SIZE, height: SIZE, data: new Uint8Array(SIZE * SIZE * 4) };
    const color = emoji.color ?? "green";
    if (emoji.key === "label") blit(image, label, 0, 0, 16, 8, 0, BAR_Y);
    if (emoji.key === "a") {
      blit(image, border, 0, 0, 8, 8, 0, BAR_Y);
      tile(image, color, emoji.level, 8);
    }
    if (emoji.key === "b") {
      tile(image, color, Math.min(8, emoji.level), 0);
      tile(image, color, Math.max(0, emoji.level - 8), 8);
    }
    if (emoji.key === "c") {
      tile(image, color, emoji.level, 0);
      blit(image, border, 0, 0, 8, 8, 8, BAR_Y, true);
    }
    const png = await sharp(Buffer.from(image.data), { raw: { width: SIZE, height: SIZE, channels: 4 } })
      .resize(SIZE * SCALE, SIZE * SCALE, { kernel: "nearest" })
      .png({ compressionLevel: 9 })
      .toBuffer();
    images.set(emoji.name, png);
    if (values.preview) await writeFileAtomic(path.join(values.preview, `${emoji.name}.png`), png);
  }
  console.log(`${images.size} emojis de barra de HP gerados.`);
  if (values["dry-run"]) return;

  const config = loadConfig();
  const rest = new REST().setToken(config.discord.token);
  const existing = new Set(((await rest.get(Routes.applicationEmojis(config.discord.clientId))) as { items: { name: string }[] }).items.map((emoji) => emoji.name));
  let uploaded = 0;
  for (const [name, png] of images) {
    if (existing.has(name)) continue;
    await rest.post(Routes.applicationEmojis(config.discord.clientId), { body: { name, image: `data:image/png;base64,${png.toString("base64")}` } });
    uploaded++;
  }
  console.log(`${uploaded} emojis enviados para o app. Rode npm run emojis:sync para atualizar o manifesto.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
