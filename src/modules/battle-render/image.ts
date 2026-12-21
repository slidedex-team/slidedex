import sharp from "sharp";
import UPNG from "upng-js";

export type Rgb = readonly [number, number, number];

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface IndexedImage {
  width: number;
  height: number;
  indices: Uint8Array;
}

export function createImage(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export async function decodeRgba(buffer: Uint8Array): Promise<RgbaImage> {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

export function decodeIndexed(buffer: Uint8Array): IndexedImage {
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  if (png.ctype !== 3) throw new Error(`PNG não indexado (ctype ${png.ctype})`);
  const raw = new Uint8Array(png.data);
  const { width, height, depth } = png;
  const stride = Math.ceil((width * depth) / 8);
  const perByte = 8 / depth;
  const mask = (1 << depth) - 1;
  const indices = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const byte = raw[y * stride + Math.floor(x / perByte)]!;
      indices[y * width + x] = (byte >> (8 - depth * ((x % perByte) + 1))) & mask;
    }
  }
  return { width, height, indices };
}

export interface BlitOptions {
  sx?: number;
  sy?: number;
  width?: number;
  height?: number;
  clip?: { x: number; y: number; width: number; height: number };
}

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** Os pixels como palavras de 32 bits (um pixel por vez em vez de quatro bytes), quando o buffer permite. */
function pixelWords(data: Uint8Array): Uint32Array | undefined {
  return LITTLE_ENDIAN && data.byteOffset % 4 === 0 && data.byteLength % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2) : undefined;
}

export function blit(target: RgbaImage, source: RgbaImage, dx: number, dy: number, options: BlitOptions = {}): void {
  const sx = options.sx ?? 0;
  const sy = options.sy ?? 0;
  const width = options.width ?? source.width - sx;
  const height = options.height ?? source.height - sy;
  const clip = options.clip ?? { x: 0, y: 0, width: target.width, height: target.height };
  const x0 = Math.max(dx, clip.x, 0);
  const y0 = Math.max(dy, clip.y, 0);
  const x1 = Math.min(dx + width, clip.x + clip.width, target.width);
  const y1 = Math.min(dy + height, clip.y + clip.height, target.height);
  const from = pixelWords(source.data);
  const to = pixelWords(target.data);
  if (from && to) {
    for (let y = y0; y < y1; y++) {
      const row = (sy + y - dy) * source.width + sx - dx;
      const out = y * target.width;
      for (let x = x0; x < x1; x++) {
        const pixel = from[row + x]!;
        if (pixel >>> 24 === 0) continue;
        to[out + x] = pixel | 0xff000000;
      }
    }
    return;
  }
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const src = ((sy + y - dy) * source.width + sx + x - dx) * 4;
      if (source.data[src + 3] === 0) continue;
      const out = (y * target.width + x) * 4;
      target.data[out] = source.data[src]!;
      target.data[out + 1] = source.data[src + 1]!;
      target.data[out + 2] = source.data[src + 2]!;
      target.data[out + 3] = 255;
    }
  }
}

export function fillRect(target: RgbaImage, x: number, y: number, width: number, height: number, color: Rgb | null): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(target.width, x + width);
  const y1 = Math.min(target.height, y + height);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const out = (py * target.width + px) * 4;
      if (color) {
        target.data[out] = color[0];
        target.data[out + 1] = color[1];
        target.data[out + 2] = color[2];
        target.data[out + 3] = 255;
      } else {
        target.data[out + 3] = 0;
      }
    }
  }
}

export function setPixel(target: RgbaImage, x: number, y: number, color: Rgb): void {
  if (x < 0 || y < 0 || x >= target.width || y >= target.height) return;
  const out = (y * target.width + x) * 4;
  target.data[out] = color[0];
  target.data[out + 1] = color[1];
  target.data[out + 2] = color[2];
  target.data[out + 3] = 255;
}

export function cloneImage(image: RgbaImage): RgbaImage {
  return { width: image.width, height: image.height, data: new Uint8Array(image.data) };
}

export function cropImage(image: RgbaImage, x: number, y: number, width: number, height: number): RgbaImage {
  const out = createImage(width, height);
  blit(out, image, -x, -y);
  return out;
}

// hFlip do OAM: espelha a imagem na horizontal.
export function flipHorizontal(image: RgbaImage): RgbaImage {
  const out = createImage(image.width, image.height);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const src = (y * image.width + x) * 4;
      out.data.set(image.data.subarray(src, src + 4), (y * image.width + image.width - 1 - x) * 4);
    }
  }
  return out;
}

// Rotação afim do OAM (amostragem inversa, vizinho mais próximo) ao redor do centro, como no modo affine double-size.
export function rotateImage(image: RgbaImage, angle256: number): RgbaImage {
  const size = Math.max(image.width, image.height) * 2;
  const out = createImage(size, size);
  const theta = (angle256 * Math.PI * 2) / 256;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const cx = image.width / 2;
  const cy = image.height / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - size / 2 + 0.5;
      const dy = y - size / 2 + 0.5;
      const sx = Math.floor(cos * dx - sin * dy + cx);
      const sy = Math.floor(sin * dx + cos * dy + cy);
      if (sx < 0 || sy < 0 || sx >= image.width || sy >= image.height) continue;
      const src = (sy * image.width + sx) * 4;
      if (image.data[src + 3] === 0) continue;
      out.data.set(image.data.subarray(src, src + 4), (y * size + x) * 4);
    }
  }
  return out;
}

export function upscale(image: RgbaImage, scale: number): RgbaImage {
  if (scale === 1) return image;
  const out = createImage(image.width * scale, image.height * scale);
  const aligned = image.data.byteOffset % 4 === 0 ? image.data : new Uint8Array(image.data);
  const src32 = new Uint32Array(aligned.buffer, aligned.byteOffset, image.width * image.height);
  const dst32 = new Uint32Array(out.data.buffer);
  for (let y = 0; y < image.height; y++) {
    // a primeira linha de cada bloco pixel a pixel; as outras scale - 1 são cópia dela
    const first = y * scale * out.width;
    let at = first;
    for (let x = 0; x < image.width; x++) {
      const pixel = src32[y * image.width + x]!;
      for (let k = 0; k < scale; k++) dst32[at++] = pixel;
    }
    for (let k = 1; k < scale; k++) dst32.copyWithin(first + k * out.width, first, first + out.width);
  }
  return out;
}

export async function encodePng(image: RgbaImage, scale = 1): Promise<Buffer> {
  const scaled = upscale(image, scale);
  return sharp(Buffer.from(scaled.data.buffer, scaled.data.byteOffset, scaled.data.byteLength), {
    raw: { width: scaled.width, height: scaled.height, channels: 4 },
  })
    .png({ compressionLevel: 3, adaptiveFiltering: false })
    .toBuffer();
}
