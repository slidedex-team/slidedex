/**
 * Codificador de GIF próprio para os quadros do GBA. A tela do jogo tem poucas cores (paletas de 15 bits), então cada
 * quadro vai com a paleta exata, sem quantização. Só o retângulo que mudou desde o quadro anterior é gravado, e dentro
 * dele os pixels que não mudaram ficam transparentes (o quadro anterior continua aparecendo por baixo).
 */
import type { RgbaImage } from "./runtime/ppu.js";

const WIDTH = 240;
const HEIGHT = 160;

/** delays em ms acumulando o arredondamento para centésimos (resolução do GIF) */
export function frameDelays(count: number, gameFramesPerImage: number[]): number[] {
  const delays: number[] = [];
  let elapsed = 0;
  let shown = 0;
  for (let i = 0; i < count; i++) {
    elapsed += (gameFramesPerImage[i] ?? 1) * (1000 / 60);
    const target = Math.round(elapsed / 10) * 10;
    // navegadores tocam delays de 10 ms como 100 ms, o que atrasaria o GIF em relação à duração calculada
    delays.push(Math.max(20, target - shown));
    shown += delays[i]!;
  }
  return delays;
}

/** Junta quadros consecutivos idênticos somando as durações. */
export function mergeRepeatedFrames(frames: RgbaImage[], durations: number[]): { frames: RgbaImage[]; durations: number[] } {
  const outFrames: RgbaImage[] = [];
  const outDurations: number[] = [];
  frames.forEach((frame, i) => {
    const last = outFrames[outFrames.length - 1];
    if (last && Buffer.compare(last.data, frame.data) === 0) outDurations[outDurations.length - 1]! += durations[i] ?? 1;
    else {
      outFrames.push(frame);
      outDurations.push(durations[i] ?? 1);
    }
  });
  return { frames: outFrames, durations: outDurations };
}

class ByteWriter {
  private buffer = new Uint8Array(1 << 16);
  length = 0;

  private ensure(extra: number): void {
    if (this.length + extra <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.length + extra) size *= 2;
    const grown = new Uint8Array(size);
    grown.set(this.buffer.subarray(0, this.length));
    this.buffer = grown;
  }

  byte(value: number): void {
    this.ensure(1);
    this.buffer[this.length++] = value;
  }

  word(value: number): void {
    this.ensure(2);
    this.buffer[this.length++] = value & 0xff;
    this.buffer[this.length++] = (value >> 8) & 0xff;
  }

  bytes(values: ArrayLike<number>): void {
    this.ensure(values.length);
    this.buffer.set(values, this.length);
    this.length += values.length;
  }

  result(): Buffer {
    return Buffer.from(this.buffer.buffer, this.buffer.byteOffset, this.length);
  }
}

/** Tabela do LZW com carimbo de geração: limpar o dicionário é só trocar de geração. */
const lzwCodes = new Int32Array(4096 * 256);
const lzwStamps = new Uint32Array(4096 * 256);
let lzwGeneration = 0;
const lzwOut = { bytes: new Uint8Array(1 << 18) };

/** LZW do GIF sobre os índices dados, já em sub-blocos de até 255 bytes. */
function writeLzw(out: ByteWriter, indices: Uint8Array, count: number, minCodeSize: number): void {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  if (lzwOut.bytes.length < count * 2 + 1024) lzwOut.bytes = new Uint8Array(count * 2 + 1024);
  const bytes = lzwOut.bytes;
  let length = 0;
  let bits = 0;
  let accumulator = 0;
  let codeSize = minCodeSize + 1;
  let next = end + 1;
  const emit = (code: number) => {
    accumulator |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes[length++] = accumulator & 0xff;
      accumulator >>>= 8;
      bits -= 8;
    }
  };
  lzwGeneration++;
  emit(clear);
  let prefix = indices[0]!;
  for (let i = 1; i < count; i++) {
    const k = indices[i]!;
    const key = (prefix << 8) | k;
    if (lzwStamps[key] === lzwGeneration) {
      prefix = lzwCodes[key]!;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      lzwStamps[key] = lzwGeneration;
      lzwCodes[key] = next;
      if (next === 1 << codeSize) codeSize++;
      next++;
    } else {
      emit(clear);
      lzwGeneration++;
      codeSize = minCodeSize + 1;
      next = end + 1;
    }
    prefix = k;
  }
  emit(prefix);
  if (next === 1 << codeSize && codeSize < 12) codeSize++;
  emit(end);
  if (bits > 0) bytes[length++] = accumulator & 0xff;
  out.byte(minCodeSize);
  for (let offset = 0; offset < length; offset += 255) {
    const size = Math.min(255, length - offset);
    out.byte(size);
    out.bytes(bytes.subarray(offset, offset + size));
  }
  out.byte(0);
}

/** Cor mais próxima de uma paleta (quadros com mais de 255 cores; raro na tela do GBA). */
function nearest(palette: number[], color: number): number {
  let best = 0;
  let bestDistance = Infinity;
  const r = color & 0xff;
  const g = (color >> 8) & 0xff;
  const b = (color >> 16) & 0xff;
  for (let i = 0; i < palette.length; i++) {
    const c = palette[i]!;
    const dr = (c & 0xff) - r;
    const dg = ((c >> 8) & 0xff) - g;
    const db = ((c >> 16) & 0xff) - b;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

let indexBuffer = new Uint8Array(0);

/**
 * Blocos dos quadros (extensão de controle + descritor + paleta local + LZW), sem cabeçalho nem trailer: assim
 * pedaços codificados em threads diferentes se juntam com gifContainer. O primeiro quadro do pedaço vai inteiro.
 */
export function encodeGifFrames(allFrames: RgbaImage[], allDurations: number[], scale: number): Buffer {
  const { frames, durations } = mergeRepeatedFrames(allFrames, allDurations);
  const delays = frameDelays(frames.length, durations);
  const out = new ByteWriter();
  let previous: Uint32Array | null = null;
  const counts = new Map<number, number>();
  const lookup = new Map<number, number>();
  for (let n = 0; n < frames.length; n++) {
    const frame = frames[n]!;
    const pixels = new Uint32Array(frame.data.buffer, frame.data.byteOffset, WIDTH * HEIGHT);
    let left = 0;
    let top = 0;
    let right = WIDTH - 1;
    let bottom = HEIGHT - 1;
    if (previous) {
      left = WIDTH;
      top = HEIGHT;
      right = -1;
      bottom = -1;
      for (let y = 0; y < HEIGHT; y++) {
        const row = y * WIDTH;
        for (let x = 0; x < WIDTH; x++) {
          if (((pixels[row + x]! ^ previous[row + x]!) & 0xffffff) === 0) continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          bottom = y;
        }
      }
      if (right < 0) {
        left = top = right = bottom = 0;
      }
    }
    const w = right - left + 1;
    const h = bottom - top + 1;
    // cores do retângulo; com quadro anterior, o índice 0 é o transparente (pixel que não mudou)
    counts.clear();
    const transparent = previous !== null;
    for (let y = top; y <= bottom; y++) {
      const row = y * WIDTH;
      for (let x = left; x <= right; x++) {
        const color = pixels[row + x]! & 0xffffff;
        if (transparent && color === (previous![row + x]! & 0xffffff)) continue;
        counts.set(color, (counts.get(color) ?? 0) + 1);
      }
    }
    const limit = transparent ? 255 : 256;
    let palette = [...counts.keys()];
    if (palette.length > limit) palette = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([color]) => color);
    const offset = transparent ? 1 : 0;
    lookup.clear();
    palette.forEach((color, i) => lookup.set(color, i + offset));
    const used = palette.length + offset;
    let tableBits = 1;
    while (1 << tableBits < used) tableBits++;
    const minCodeSize = Math.max(2, tableBits);
    // índices já ampliados: cada pixel scale vezes na linha, cada linha scale vezes
    const sw = w * scale;
    const sh = h * scale;
    if (indexBuffer.length < sw * sh) indexBuffer = new Uint8Array(sw * sh);
    let p = 0;
    for (let y = top; y <= bottom; y++) {
      const row = y * WIDTH;
      const start = p;
      for (let x = left; x <= right; x++) {
        const color = pixels[row + x]! & 0xffffff;
        let index: number;
        if (transparent && color === (previous![row + x]! & 0xffffff)) index = 0;
        else {
          let found = lookup.get(color);
          if (found === undefined) {
            found = nearest(palette, color) + offset;
            lookup.set(color, found);
          }
          index = found;
        }
        for (let k = 0; k < scale; k++) indexBuffer[p++] = index;
      }
      for (let k = 1; k < scale; k++) {
        indexBuffer.copyWithin(p, start, start + sw);
        p += sw;
      }
    }
    // Graphic Control Extension: disposal 1 (deixa o quadro), transparência no índice 0 quando há quadro anterior
    out.bytes([0x21, 0xf9, 4, (1 << 2) | (transparent ? 1 : 0)]);
    out.word(Math.round(delays[n]! / 10));
    out.byte(0);
    out.byte(0);
    out.byte(0x2c);
    out.word(left * scale);
    out.word(top * scale);
    out.word(sw);
    out.word(sh);
    out.byte(0x80 | (tableBits - 1));
    const table = new Uint8Array(3 << tableBits);
    palette.forEach((color, i) => {
      const at = (i + offset) * 3;
      table[at] = color & 0xff;
      table[at + 1] = (color >> 8) & 0xff;
      table[at + 2] = (color >> 16) & 0xff;
    });
    out.bytes(table);
    writeLzw(out, indexBuffer, sw * sh, minCodeSize);
    previous = pixels;
  }
  return out.result();
}

/** Cabeçalho (sem paleta global), NETSCAPE quando repete (loop 0 = sempre; 1 = toca uma vez), pedaços e trailer. */
export function gifContainer(bodies: Uint8Array[], scale: number, loop = 0): Buffer {
  const out = new ByteWriter();
  out.bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  out.word(WIDTH * scale);
  out.word(HEIGHT * scale);
  out.bytes([0, 0, 0]);
  if (loop !== 1) {
    out.bytes([0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0", "ascii"), 3, 1]);
    out.word(loop > 1 ? loop - 1 : 0);
    out.byte(0);
  }
  for (const body of bodies) out.bytes(body);
  out.byte(0x3b);
  return out.result();
}

export async function encodeGif(allFrames: RgbaImage[], allDurations: number[], scale: number, loop = 0): Promise<Buffer> {
  return gifContainer([encodeGifFrames(allFrames, allDurations, scale)], scale, loop);
}
