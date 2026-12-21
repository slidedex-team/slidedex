import { readFile } from "node:fs/promises";
import sharp from "sharp";
import UPNG from "upng-js";
import { decodeRgba } from "../battle-render/image.js";
import { parseSpindaPic, withSpindaSpots } from "./spinda.js";

export interface RenderedSprite {
  buffer: Buffer;
  extension: "png" | "gif";
  width: number;
  height: number;
}

export interface SpriteRendererOptions {
  scale?: number;
  cacheSize?: number;
}

interface Frame {
  pixels: Buffer;
  delay: number;
}

function upscaleNearest(pixels: Buffer, width: number, height: number, scale: number): Buffer {
  if (scale === 1) return pixels;
  const outWidth = width * scale;
  const out = Buffer.allocUnsafe(outWidth * height * scale * 4);
  for (let y = 0; y < height; y++) {
    const row = Buffer.allocUnsafe(outWidth * 4);
    for (let x = 0; x < width; x++) {
      const pixel = pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
      for (let i = 0; i < scale; i++) pixel.copy(row, (x * scale + i) * 4);
    }
    for (let i = 0; i < scale; i++) row.copy(out, (y * scale + i) * outWidth * 4);
  }
  return out;
}

function decodeApngFrames(file: Buffer): { width: number; height: number; frames: Frame[] } {
  const image = UPNG.decode(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  const rgba = UPNG.toRGBA8(image);
  const frames: Frame[] = [];
  rgba.forEach((data, index) => {
    const pixels = Buffer.from(data);
    const delay = Math.max(image.frames[index]?.delay ?? 100, 10);
    const previous = frames.at(-1);
    if (previous?.pixels.equals(pixels)) previous.delay += delay;
    else frames.push({ pixels, delay });
  });
  return { width: image.width, height: image.height, frames };
}

/** O PNG do sprite; "#spinda=" desenha as manchas do Spinda antes de ampliar (DrawSpindaSpots). */
async function staticSource(filePath: string): Promise<ReturnType<typeof sharp>> {
  const spinda = parseSpindaPic(filePath);
  if (!spinda) return sharp(filePath);
  const png = new Uint8Array(await readFile(spinda.file));
  const image = withSpindaSpots(await decodeRgba(png), png, spinda.personality);
  return sharp(Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength), { raw: { width: image.width, height: image.height, channels: 4 } });
}

export class SpriteRenderer {
  private readonly scale: number;
  private readonly cacheSize: number;
  private readonly cache = new Map<string, Promise<RenderedSprite>>();

  constructor(options: SpriteRendererOptions = {}) {
    this.scale = options.scale ?? 3;
    this.cacheSize = options.cacheSize ?? 200;
  }

  render(filePath: string, options: { animated: boolean; scale?: number }): Promise<RenderedSprite> {
    const scale = options.scale ?? this.scale;
    const key = `${filePath}|${options.animated}|${scale}`;
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    const pending = (options.animated ? this.renderAnimated(filePath, scale) : this.renderStatic(filePath, scale)).catch(
      (error: unknown) => {
        this.cache.delete(key);
        throw error;
      },
    );
    this.cache.set(key, pending);
    if (this.cache.size > this.cacheSize) this.cache.delete(this.cache.keys().next().value!);
    return pending;
  }

  private async renderStatic(filePath: string, scale: number): Promise<RenderedSprite> {
    const input = await staticSource(filePath);
    const { width = 0, height = 0 } = await input.metadata();
    const buffer = await input
      .resize(width * scale, height * scale, { kernel: sharp.kernel.nearest })
      .png({ compressionLevel: 9, palette: true })
      .toBuffer();
    return { buffer, extension: "png", width: width * scale, height: height * scale };
  }

  private async renderAnimated(filePath: string, scale: number): Promise<RenderedSprite> {
    const { width, height, frames } = decodeApngFrames(await readFile(filePath));
    if (frames.length <= 1) return this.renderStatic(filePath, scale);
    const scaled = frames.map((frame) => upscaleNearest(frame.pixels, width, height, scale));
    const buffer = await sharp(scaled, {
      raw: { width: width * scale, height: height * scale, channels: 4 },
      join: { animated: true },
    })
      .gif({ delay: frames.map((frame) => frame.delay), loop: 0, dither: 0 })
      .toBuffer();
    return { buffer, extension: "gif", width: width * scale, height: height * scale };
  }
}
