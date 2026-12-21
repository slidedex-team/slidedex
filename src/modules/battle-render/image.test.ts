import assert from "node:assert/strict";
import { test } from "node:test";
import { blit, createImage, upscale, type RgbaImage } from "./image.js";

/** O blit de um byte por vez, como era: a referência do resultado. */
function reference(target: RgbaImage, source: RgbaImage, dx: number, dy: number, options: { sx?: number; sy?: number; width?: number; height?: number; clip?: { x: number; y: number; width: number; height: number } } = {}): void {
  const sx = options.sx ?? 0;
  const sy = options.sy ?? 0;
  const width = options.width ?? source.width - sx;
  const height = options.height ?? source.height - sy;
  const clip = options.clip ?? { x: 0, y: 0, width: target.width, height: target.height };
  for (let y = Math.max(dy, clip.y, 0); y < Math.min(dy + height, clip.y + clip.height, target.height); y++) {
    for (let x = Math.max(dx, clip.x, 0); x < Math.min(dx + width, clip.x + clip.width, target.width); x++) {
      const src = ((sy + y - dy) * source.width + sx + x - dx) * 4;
      if (source.data[src + 3] === 0) continue;
      const out = (y * target.width + x) * 4;
      target.data.set([source.data[src]!, source.data[src + 1]!, source.data[src + 2]!, 255], out);
    }
  }
}

function noisy(width: number, height: number, seed: number, offset = 0): RgbaImage {
  const buffer = new Uint8Array(width * height * 4 + offset);
  let state = seed;
  for (let i = 0; i < buffer.length; i++) {
    state = (state * 1103515245 + 12345) >>> 0;
    buffer[i] = state >>> 24;
  }
  // um quarto dos pixels transparentes, como os sprites
  for (let i = offset + 3; i < buffer.length; i += 16) buffer[i] = 0;
  return { width, height, data: buffer.subarray(offset) };
}

test("blit: copia como antes (transparente não pinta, o resto fica opaco), com recorte, origem e buffer desalinhado", () => {
  const cases: [number, number, Parameters<typeof blit>[4]?][] = [
    [0, 0],
    [-5, 7],
    [30, -3, { sx: 2, sy: 3, width: 10, height: 9 }],
    [4, 4, { clip: { x: 6, y: 5, width: 12, height: 8 } }],
    [38, 30],
  ];
  for (const offset of [0, 1, 4]) {
    const source = noisy(17, 13, 7 + offset, offset);
    for (const [dx, dy, options] of cases) {
      const fast = noisy(40, 32, 99);
      const slow = { ...fast, data: fast.data.slice() };
      blit(fast, source, dx, dy, options);
      reference(slow, source, dx, dy, options);
      assert.deepEqual(fast.data, slow.data, "deslocamento " + offset + " em " + dx + "," + dy);
    }
  }
  const blank = createImage(2, 2);
  blit(blank, { width: 1, height: 1, data: new Uint8Array([10, 20, 30, 1]) }, 1, 1);
  assert.deepEqual([...blank.data.slice(12)], [10, 20, 30, 255]);
});

test("upscale: cada pixel vira um bloco scale x scale, igual ao de antes (também com buffer desalinhado)", () => {
  for (const [offset, scale] of [[0, 2], [0, 3], [1, 3], [0, 1], [4, 4]] as const) {
    const source = noisy(13, 7, 5 + offset, offset);
    const big = upscale(source, scale);
    assert.deepEqual([big.width, big.height], [13 * scale, 7 * scale]);
    for (let y = 0; y < big.height; y++) {
      for (let x = 0; x < big.width; x++) {
        const out = (y * big.width + x) * 4;
        const src = (Math.floor(y / scale) * 13 + Math.floor(x / scale)) * 4;
        assert.deepEqual([...big.data.subarray(out, out + 4)], [...source.data.subarray(src, src + 4)], scale + " " + x + "," + y);
      }
    }
  }
});
