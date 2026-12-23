/**
 * Chamadas de BIOS e DMA do GBA usadas pelo código transpilado (libagbsyscall: CpuSet, CpuFastSet, LZ77UnComp*,
 * ArcTan2, ObjAffineSet; macros DmaSet/DmaStop de include/gba/macro.h, que o transpilador deixa opacas).
 */
import { Memory, Ptr } from "./memory.js";

interface Bytes {
  u8: Uint8Array;
  off: number;
}

/** Bytes por trás de um ponteiro (TypedArray ou view de struct). */
export function bytesOf(p: unknown): Bytes | null {
  if (p instanceof Ptr) {
    const a = p.a as unknown;
    if (ArrayBuffer.isView(a)) {
      const t = a as Uint8Array;
      return { u8: new Uint8Array(t.buffer), off: t.byteOffset + p.o * t.BYTES_PER_ELEMENT };
    }
    // ponteiro para linha de matriz (R.grid): os bytes começam na linha apontada
    const row = Array.isArray(a) ? (a as unknown[])[p.o] : undefined;
    if (ArrayBuffer.isView(row)) return { u8: new Uint8Array(row.buffer), off: row.byteOffset };
    return null;
  }
  if (p && typeof p === "object" && "$buf" in (p as object)) {
    const v = p as { $buf: ArrayBuffer; $off: number };
    return { u8: new Uint8Array(v.$buf), off: v.$off };
  }
  return null;
}

/** Cópia/preenchimento genérico em unidades de 2 ou 4 bytes. */
function transfer(src: unknown, dest: unknown, units: number, unitSize: 2 | 4, srcFixed: boolean, destStep: 1 | 0 | -1 = 1): void {
  const s = bytesOf(src);
  const d = bytesOf(dest);
  if (s && d) {
    const tmp = new Uint8Array(unitSize);
    for (let i = 0; i < units; i++) {
      const so = s.off + (srcFixed ? 0 : i * unitSize);
      for (let k = 0; k < unitSize; k++) tmp[k] = s.u8[so + k] ?? 0;
      const doff = d.off + i * unitSize * destStep;
      if (doff < 0 || doff + unitSize > d.u8.length) continue;
      d.u8.set(tmp, doff);
    }
    return;
  }
  // fallback: arrays JS (sem bytes) copiados elemento a elemento
  if (src instanceof Ptr && dest instanceof Ptr) {
    for (let i = 0; i < units; i++) dest.a[dest.o + i * destStep] = src.a[src.o + (srcFixed ? 0 : i)];
    return;
  }
  throw new Error("CpuSet/DMA com ponteiro sem bytes");
}

const CPU_SET_SRC_FIXED = 1 << 24;
const CPU_SET_32BIT = 1 << 26;

export function CpuSet(src: unknown, dest: unknown, control: number): void {
  const count = control & 0x1fffff;
  transfer(src, dest, count, control & CPU_SET_32BIT ? 4 : 2, (control & CPU_SET_SRC_FIXED) !== 0);
}

export function CpuFastSet(src: unknown, dest: unknown, control: number): void {
  const count = control & 0x1fffff;
  // CpuFastSet arredonda para blocos de 8 palavras
  transfer(src, dest, Math.ceil(count / 8) * 8, 4, (control & CPU_SET_SRC_FIXED) !== 0);
}

/** Descompressão LZ77 (BIOS swi 0x11/0x12): cabeçalho 0x10 | tamanho << 8. */
export function LZ77UnComp(src: unknown, dest: unknown): void {
  const s = bytesOf(src);
  const d = bytesOf(dest);
  if (!s || !d) throw new Error("LZ77UnComp sem bytes");
  const inb = s.u8;
  let ip = s.off;
  const header = inb[ip]! | (inb[ip + 1]! << 8) | (inb[ip + 2]! << 16) | (inb[ip + 3]! << 24);
  ip += 4;
  const size = header >>> 8;
  const out = d.u8;
  let op = d.off;
  const end = d.off + size;
  while (op < end) {
    const flags = inb[ip++]!;
    for (let bit = 7; bit >= 0 && op < end; bit--) {
      if (flags & (1 << bit)) {
        const b1 = inb[ip++]!;
        const b2 = inb[ip++]!;
        const len = (b1 >> 4) + 3;
        const disp = (((b1 & 0xf) << 8) | b2) + 1;
        for (let k = 0; k < len && op < end; k++) {
          out[op] = out[op - disp]!;
          op++;
        }
      } else out[op++] = inb[ip++]!;
    }
  }
}

/** Monta um fluxo LZ77 válido só com literais (usado para os assets guardados descomprimidos). */
export function lz77Literal(data: Uint8Array): Uint8Array {
  const blocks = Math.ceil(data.length / 8);
  const out = new Uint8Array(4 + blocks * 9 + 3);
  out[0] = 0x10;
  out[1] = data.length & 0xff;
  out[2] = (data.length >> 8) & 0xff;
  out[3] = (data.length >> 16) & 0xff;
  let o = 4;
  for (let i = 0; i < data.length; i += 8) {
    out[o++] = 0;
    for (let k = 0; k < 8; k++) out[o++] = data[i + k] ?? 0;
  }
  return out.subarray(0, (o + 3) & ~3);
}

/** BIOS ArcTan (swi 0x09) — polinômio do BIOS. */
function arcTan(i: number): number {
  const a = -((i * i) >> 14);
  let b = ((0xa9 * a) >> 14) + 0x390;
  b = ((b * a) >> 14) + 0x91c;
  b = ((b * a) >> 14) + 0xfb6;
  b = ((b * a) >> 14) + 0x16aa;
  b = ((b * a) >> 14) + 0x2081;
  b = ((b * a) >> 14) + 0x3651;
  b = ((b * a) >> 14) + 0xa2f9;
  return (i * b) >> 16;
}

/** BIOS ArcTan2 (swi 0x0A): ângulo 0..0xFFFF de (x, y). */
export function ArcTan2(x: number, y: number): number {
  x = (x << 16) >> 16;
  y = (y << 16) >> 16;
  const div = (a: number, b: number) => Math.trunc(a / b);
  let r: number;
  if (y === 0) r = x >= 0 ? 0 : 0x8000;
  else if (x === 0) r = y >= 0 ? 0x4000 : 0xc000;
  else if (y >= 0) {
    if (x >= 0) r = x >= y ? arcTan(div(y << 14, x)) : 0x4000 - arcTan(div(x << 14, y));
    else r = -x >= y ? arcTan(div(y << 14, x)) + 0x8000 : 0x4000 - arcTan(div(x << 14, y));
  } else {
    if (x <= 0) r = -x > -y ? arcTan(div(y << 14, x)) + 0x8000 : 0xc000 - arcTan(div(x << 14, y));
    else r = x >= -y ? arcTan(div(y << 14, x)) + 0x10000 : 0xc000 - arcTan(div(x << 14, y));
  }
  return r & 0xffff;
}

/** BIOS ObjAffineSet (swi 0x0F): src = {xScale, yScale, rotation}, dest recebe pa, pb, pc, pd com passo offset bytes. */
export function ObjAffineSet(src: any, dest: any, count: number, offset: number): void {
  const srcs: any[] = [];
  for (let i = 0; i < count; i++) srcs.push(i === 0 ? (src instanceof Ptr ? src.a[src.o] : src) : src.$arr ? src.$arr[src.$i + i] : src);
  for (let i = 0; i < count; i++) {
    const s = srcs[i];
    const sx = s.xScale / 256;
    const sy = s.yScale / 256;
    const theta = ((s.rotation & 0xffff) >> 8) / 128 * Math.PI;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const values = [Math.trunc(cos * sx * 256), Math.trunc(-sin * sx * 256), Math.trunc(sin * sy * 256), Math.trunc(cos * sy * 256)].map((v) => (v << 16) >> 16);
    if (dest instanceof Ptr) {
      const step = offset / 2;
      for (let k = 0; k < 4; k++) dest.a[dest.o + (i * 4 + k) * step] = values[k];
    } else {
      const target = i === 0 ? dest : dest.$arr[dest.$i + i];
      [target.a, target.b, target.c, target.d] = values;
    }
  }
}

/** BIOS BgAffineSet (swi 0x0E): a matriz e o canto do BG para girar e escalar em volta de um ponto da tela. */
export function BgAffineSet(src: any, dest: any, count: number): void {
  for (let i = 0; i < count; i++) {
    const s = src instanceof Ptr ? src.a[src.o + i] : i ? src.$arr[src.$i + i] : src;
    const d = dest instanceof Ptr ? dest.a[dest.o + i] : i ? dest.$arr[dest.$i + i] : dest;
    const theta = ((s.alpha & 0xffff) >> 8) / 128 * Math.PI;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    [d.pa, d.pb, d.pc, d.pd] = [cos * s.sx, -sin * s.sx, sin * s.sy, cos * s.sy].map((v) => (Math.trunc(v) << 16) >> 16);
    d.dx = s.texX - (d.pa * s.scrX + d.pb * s.scrY);
    d.dy = s.texY - (d.pc * s.scrX + d.pd * s.scrY);
  }
}

/** Canal de DMA programado com início em HBlank (efeitos de scanline). */
export interface HBlankDma {
  src: unknown;
  srcIndex: number;
  dest: unknown;
  units: number;
  unitSize: 2 | 4;
  srcFixed: boolean;
}

export class DmaController {
  readonly hblank: (HBlankDma | null)[] = [null, null, null, null];
  constructor(private readonly mem: Memory) {}

  /** DmaSet(dmaNum, src, dest, control): control = (CNT_H << 16) | contagem. */
  set(num: number, src: unknown, dest: unknown, control: number): void {
    const cnt = (control >>> 16) & 0xffff;
    let units = control & 0xffff;
    if (units === 0) units = num === 3 ? 0x10000 : 0x4000;
    const unitSize: 2 | 4 = cnt & 0x0400 ? 4 : 2;
    const srcCtl = (cnt >> 7) & 3;
    const destCtl = (cnt >> 5) & 3;
    const timing = (cnt >> 12) & 3;
    if (!(cnt & 0x8000)) return;
    if (timing === 2) {
      this.hblank[num] = { src, srcIndex: 0, dest, units, unitSize, srcFixed: srcCtl === 2 };
      return;
    }
    // imediato (e VBlank, tratado como imediato)
    transfer(src, dest, units, unitSize, srcCtl === 2, destCtl === 2 ? 0 : destCtl === 1 ? -1 : 1);
    void this.mem;
  }

  stop(num: number): void {
    this.hblank[num] = null;
  }

  /** Todas as transferências de HBlank ativas escrevem só em buf (os registradores de IO). */
  hblankOnlyTo(buf: ArrayBuffer): boolean {
    return this.hblank.every((ch) => !ch || bytesOf(ch.dest)?.u8.buffer === buf);
  }

  /** Onde cada canal de HBlank está na fonte (para refazer as transferências de um quadro). */
  hblankPositions(): number[] {
    return this.hblank.map((ch) => ch?.srcIndex ?? 0);
  }

  seekHblank(positions: number[]): void {
    this.hblank.forEach((ch, index) => {
      if (ch) ch.srcIndex = positions[index] ?? 0;
    });
  }

  /** Executa as transferências de HBlank do fim de uma linha. */
  runHBlank(): void {
    for (const ch of this.hblank) {
      if (!ch) continue;
      const s = bytesOf(ch.src);
      if (!s) continue;
      const src = new Ptr(new Uint8Array(s.u8.buffer), s.off + (ch.srcFixed ? 0 : ch.srcIndex * ch.unitSize));
      transfer(src, ch.dest, ch.units, ch.unitSize, false);
      if (!ch.srcFixed) ch.srcIndex += ch.units;
    }
  }
}

export { transfer };
