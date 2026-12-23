/**
 * Núcleo do runtime GBA usado pelo código transpilado (generated/*.ts): ponteiros, mapa de memória (IO, PLTT,
 * VRAM, OAM, ROM dos scripts) e as operações de struct/union que o transpilador emite (R.ptr, R.at, R.view...).
 * As convenções estão descritas em tools/scraper/battle-anim/c/transpile.ts.
 */

export interface LayoutDescriptor {
  tag: string;
  size: number;
  union: boolean;
  fields: LayoutField[];
}

export type LayoutField =
  | { name: string; kind: "int"; offset: number; size: number; signed: boolean }
  | { name: string; kind: "bits"; offset: number; size: number; signed: boolean; shift: number; bits: number }
  | { name: string; kind: "array"; offset: number; len: number; elem: LayoutField; elemSize: number }
  | { name: string; kind: "struct"; offset: number; layout: LayoutDescriptor }
  | { name: string; kind: "float"; offset: number }
  | { name: string; kind: "ptr"; offset: number; size: number };

type AnyArray = { [index: number]: any; length?: number };

/** Ponteiro para escalar: array (TypedArray, array JS ou acessor) + deslocamento em elementos. Imutável. */
export class Ptr {
  constructor(
    readonly a: AnyArray,
    readonly o: number,
  ) {}
}

export class Unsupported extends Error {
  constructor(readonly symbol: string) {
    super("Função do decomp não suportada pelo transpilador: " + symbol);
  }
}

type TypedArray = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array;

const VIEW_CTORS: Record<string, { new (buffer: ArrayBufferLike): TypedArray; BYTES_PER_ELEMENT: number }> = {
  u8: Uint8Array, s8: Int8Array, u16: Uint16Array, s16: Int16Array, u32: Uint32Array, s32: Int32Array,
};

function isTyped(a: unknown): a is TypedArray {
  return ArrayBuffer.isView(a) && !(a instanceof DataView);
}

/** Região mapeada no espaço de endereços do GBA. */
export interface Region {
  base: number;
  size: number;
  buffer: ArrayBuffer;
}

export const IO_BASE = 0x04000000;
export const PLTT_BASE = 0x05000000;
export const VRAM_BASE = 0x06000000;
export const OAM_BASE = 0x07000000;
/** Ponteiros para dentro do bytecode dos scripts de animação (ROM). */
export const SCRIPT_BASE = 0x08000000;
/** Símbolos referenciados pelos scripts (.4byte gTemplate, AnimTask_X): SYMBOL_BASE + índice. */
export const SYMBOL_BASE = 0x09000000;
/**
 * Ponteiros para objetos JS convertidos para inteiro (ex.: StoreSpriteCallbackInData6): ficam na faixa da EWRAM
 * (0x02000000-0x0203FFFF), então comparações como bg.c IsTileMapOutsideWram continuam corretas.
 */
const REGISTRY_BASE = 0x02000000;
const REGISTRY_END = 0x02040000;

export class Memory {
  readonly io = new ArrayBuffer(0x400);
  readonly pltt = new ArrayBuffer(0x400);
  readonly vram = new ArrayBuffer(0x18000);
  readonly oam = new ArrayBuffer(0x400);
  readonly regions: Region[];
  readonly io16 = new Uint16Array(this.io);
  readonly pltt16 = new Uint16Array(this.pltt);
  readonly vram8 = new Uint8Array(this.vram);
  readonly vram16 = new Uint16Array(this.vram);
  script: Uint8Array = new Uint8Array(0);
  symbols: unknown[] = [];

  private readonly views = new WeakMap<ArrayBufferLike, Map<string, TypedArray>>();
  private readonly registry: unknown[] = [];
  private readonly registryIds = new Map<unknown, number>();
  private readonly ptrIds = new WeakMap<object, Map<number, number>>();
  private readonly viewCache = new WeakMap<ArrayBufferLike, Map<string, unknown>>();

  constructor() {
    this.regions = [
      { base: IO_BASE, size: 0x400, buffer: this.io },
      { base: PLTT_BASE, size: 0x400, buffer: this.pltt },
      { base: VRAM_BASE, size: 0x18000, buffer: this.vram },
      { base: OAM_BASE, size: 0x400, buffer: this.oam },
    ];
  }

  view(buffer: ArrayBufferLike, kind: string): TypedArray {
    let map = this.views.get(buffer);
    if (!map) {
      map = new Map();
      this.views.set(buffer, map);
    }
    let v = map.get(kind);
    if (!v) {
      const ctor = VIEW_CTORS[kind] ?? Uint8Array;
      v = new ctor(buffer.byteLength % ctor.BYTES_PER_ELEMENT === 0 ? buffer : buffer.slice(0, buffer.byteLength - (buffer.byteLength % ctor.BYTES_PER_ELEMENT)));
      map.set(kind, v);
    }
    return v;
  }

  /** Converte endereço numérico em ponteiro do tipo apontado kind ("u16", "struct:Sprite", "func"...). */
  intToPtr(n: number, kind: string): unknown {
    n >>>= 0;
    if (n === 0) return null;
    for (const r of this.regions) {
      if (n >= r.base && n < r.base + r.size * 2) {
        // espelhos não são usados; aceita até 2x para tolerar cálculos de fim de região
        const elem = VIEW_CTORS[kind] ? kind : "u8";
        const v = this.view(r.buffer, elem);
        return new Ptr(v, ((n - r.base) % r.size) / v.BYTES_PER_ELEMENT);
      }
    }
    if (n >= SCRIPT_BASE && n < SYMBOL_BASE) return this.pcast(new Ptr(this.script, n - SCRIPT_BASE), kind);
    if (n >= SYMBOL_BASE && n < SYMBOL_BASE + 0x01000000) {
      const value = this.symbols[n - SYMBOL_BASE];
      return value instanceof Ptr ? this.pcast(value, kind) : value;
    }
    if (n >= REGISTRY_BASE && n < REGISTRY_END && n - REGISTRY_BASE < this.registry.length) {
      const value = this.registry[n - REGISTRY_BASE];
      return value instanceof Ptr ? this.pcast(value, kind) : value;
    }
    // endereço sem memória emulada (limites de WRAM em comparações): segue como número opaco
    return n;
  }

  ptrToInt(p: unknown): number {
    if (p === null || p === undefined) return 0;
    if (typeof p === "number") return p >>> 0;
    if (p instanceof Ptr) {
      const a = p.a;
      if (isTyped(a)) {
        for (const r of this.regions) if (a.buffer === r.buffer) return r.base + a.byteOffset + p.o * a.BYTES_PER_ELEMENT;
        if (a.buffer === this.script.buffer) return SCRIPT_BASE + a.byteOffset - this.script.byteOffset + p.o * a.BYTES_PER_ELEMENT;
      }
      let map = this.ptrIds.get(a as object);
      if (!map) {
        map = new Map();
        this.ptrIds.set(a as object, map);
      }
      let id = map.get(p.o);
      if (id === undefined) {
        id = this.registry.length;
        this.registry.push(p);
        map.set(p.o, id);
      }
      return REGISTRY_BASE + id;
    }
    let id = this.registryIds.get(p);
    if (id === undefined) {
      id = this.registry.length;
      this.registry.push(p);
      this.registryIds.set(p, id);
    }
    return REGISTRY_BASE + id;
  }

  /** (T *)p entre tipos escalares: reinterpreta os mesmos bytes. */
  pcast(p: unknown, kind: string): unknown {
    if (!(p instanceof Ptr)) return p;
    const a = p.a;
    if (!isTyped(a) || !VIEW_CTORS[kind]) return p;
    const byte = a.byteOffset + p.o * a.BYTES_PER_ELEMENT;
    const v = this.view(a.buffer, kind);
    if (v === a) return p;
    return new Ptr(v, Math.floor(byte / v.BYTES_PER_ELEMENT));
  }

  /** Struct sobreposta a bytes ((struct X *)ptrEscalar). */
  structView(p: unknown, layout: LayoutDescriptor): any {
    if (p instanceof Ptr && !isTyped(p.a)) return scalarView(this, p, layout);
    if (!(p instanceof Ptr) || !isTyped(p.a)) throw new Error("view de struct " + layout.tag + " sobre ponteiro sem bytes");
    const a = p.a;
    const byte = a.byteOffset + p.o * a.BYTES_PER_ELEMENT;
    let cache = this.viewCache.get(a.buffer);
    if (!cache) {
      cache = new Map();
      this.viewCache.set(a.buffer, cache);
    }
    const key = layout.tag + "@" + byte;
    let v = cache.get(key);
    if (!v) {
      v = makeView(this, a.buffer, byte, layout);
      Object.defineProperty(v, "$at", { value: (i: number) => this.structView(new Ptr(this.view(a.buffer, "u8"), byte + i * layout.size), layout), enumerable: false });
      cache.set(key, v);
    }
    return v;
  }
}

/**
 * ((struct X *)&escalar)->campo (ex.: SetAnimBgAttribute em battle_intro.c sobre u16 sBgCnt): os bytes vêm do
 * escalar a cada acesso e voltam para ele a cada escrita.
 */
function scalarView(mem: Memory, p: Ptr, layout: LayoutDescriptor): any {
  const buffer = new ArrayBuffer(Math.max(4, layout.size));
  const dv = new DataView(buffer);
  const size = layout.size >= 4 ? 4 : layout.size >= 2 ? 2 : 1;
  const pull = () => writeInt(dv, 0, size, Number(p.a[p.o] ?? 0));
  const push = () => (p.a[p.o] = readInt(dv, 0, size, false));
  const inner = makeView(mem, buffer, 0, layout);
  const obj: Record<string, unknown> = {};
  for (const f of layout.fields) {
    Object.defineProperty(obj, f.name, {
      enumerable: true,
      get: () => (pull(), inner[f.name]),
      set: (v: unknown) => {
        pull();
        inner[f.name] = v;
        push();
      },
    });
  }
  return obj;
}

function readInt(dv: DataView, offset: number, size: number, signed: boolean): number {
  if (offset + size > dv.byteLength) return 0;
  if (size === 1) return signed ? dv.getInt8(offset) : dv.getUint8(offset);
  if (size === 2) return signed ? dv.getInt16(offset, true) : dv.getUint16(offset, true);
  return signed ? dv.getInt32(offset, true) : dv.getUint32(offset, true);
}

function writeInt(dv: DataView, offset: number, size: number, value: number): void {
  if (offset + size > dv.byteLength) return;
  if (size === 1) dv.setUint8(offset, value & 0xff);
  else if (size === 2) dv.setUint16(offset, value & 0xffff, true);
  else dv.setUint32(offset, value >>> 0, true);
}

function makeView(mem: Memory, buffer: ArrayBufferLike, base: number, layout: LayoutDescriptor): any {
  const dv = new DataView(buffer);
  const obj: Record<string, unknown> = {};
  Object.defineProperty(obj, "$buf", { value: buffer, enumerable: false });
  Object.defineProperty(obj, "$off", { value: base, enumerable: false });
  for (const f of layout.fields) defineField(mem, obj, dv, buffer, base, f);
  return obj;
}

function defineField(mem: Memory, obj: Record<string, unknown>, dv: DataView, buffer: ArrayBufferLike, base: number, f: LayoutField): void {
  const at = base + f.offset;
  switch (f.kind) {
    case "int":
      Object.defineProperty(obj, f.name, { enumerable: true, get: () => readInt(dv, at, f.size, f.signed), set: (v: number) => writeInt(dv, at, f.size, v) });
      return;
    case "bits": {
      const mask = f.bits >= 32 ? 0xffffffff : (1 << f.bits) - 1;
      Object.defineProperty(obj, f.name, {
        enumerable: true,
        get: () => {
          let v = (readInt(dv, at, f.size, false) >>> f.shift) & mask;
          if (f.signed && v & (1 << (f.bits - 1))) v -= 1 << f.bits;
          return v;
        },
        set: (v: number) => {
          const old = readInt(dv, at, f.size, false);
          writeInt(dv, at, f.size, (old & ~(mask << f.shift)) | ((v & mask) << f.shift));
        },
      });
      return;
    }
    case "array": {
      let value: unknown;
      if (f.elem.kind === "int" && (at % f.elemSize === 0)) {
        const kind = (f.elem.signed ? "s" : "u") + f.elemSize * 8;
        const ctor = VIEW_CTORS[kind]!;
        value = new (ctor as unknown as new (b: ArrayBufferLike, o: number, l: number) => TypedArray)(buffer, at, f.len);
      } else {
        const list: unknown[] = [];
        for (let i = 0; i < f.len; i++) {
          const holder: Record<string, unknown> = {};
          defineField(mem, holder, dv, buffer, at + i * f.elemSize, { ...f.elem, name: "v", offset: 0 } as LayoutField);
          // struct e matriz são o próprio valor; ponteiros e bits leem e escrevem nos bytes a cada acesso
          if (f.elem.kind === "struct" || f.elem.kind === "array") list.push(holder.v);
          else Object.defineProperty(list, i, { enumerable: true, configurable: true, get: () => holder.v, set: (v: unknown) => (holder.v = v) });
        }
        value = f.elem.kind === "struct" ? sarr(list as object[]) : list;
      }
      Object.defineProperty(obj, f.name, { enumerable: true, value, writable: false });
      return;
    }
    case "struct": {
      const inner = makeView(mem, buffer, at, f.layout);
      Object.defineProperty(obj, f.name, { enumerable: true, value: inner, writable: false });
      return;
    }
    case "float":
      Object.defineProperty(obj, f.name, { enumerable: true, get: () => dv.getFloat32(at, true), set: (v: number) => dv.setFloat32(at, v, true) });
      return;
    case "ptr":
      Object.defineProperty(obj, f.name, {
        enumerable: true,
        get: () => mem.intToPtr(readInt(dv, at, 4, false), "void"),
        set: (v: unknown) => writeInt(dv, at, 4, mem.ptrToInt(v)),
      });
      return;
  }
}

/** Marca os elementos de um array de structs com $arr/$i (aritmética de ponteiro de struct). */
export function sarr<T extends object>(list: T[]): T[] {
  for (let i = 0; i < list.length; i++) {
    const el = list[i] as Record<string, unknown>;
    if (el && typeof el === "object") {
      Object.defineProperty(el, "$arr", { value: list, enumerable: false, configurable: true, writable: true });
      Object.defineProperty(el, "$i", { value: i, enumerable: false, configurable: true, writable: true });
    }
  }
  return list;
}

/** Cópia de struct por valor guiada pelo layout (structs embutidas são copiadas; ponteiros não). */
export function assignStruct(dst: any, src: any, layout: LayoutDescriptor | null): any {
  if (!dst || !src || dst === src) return dst;
  if (!layout) {
    for (const key of Object.keys(src)) dst[key] = src[key];
    return dst;
  }
  for (const f of layout.fields) {
    if (layout.union && f !== layout.fields[0]) continue;
    copyField(dst, src, f);
  }
  if ("$rgba" in src) dst.$rgba = src.$rgba;
  else if (dst.$rgba) delete dst.$rgba;
  return dst;
}

function copyField(dst: any, src: any, f: LayoutField): void {
  if (f.kind === "struct") {
    if (dst[f.name] && src[f.name]) assignStruct(dst[f.name], src[f.name], f.layout);
  } else if (f.kind === "array") {
    const d = dst[f.name];
    const s = src[f.name];
    if (!d || !s) return;
    if (f.elem.kind === "struct") for (let i = 0; i < f.len; i++) assignStruct(d[i], s[i], f.elem.layout);
    else if (f.elem.kind === "array") for (let i = 0; i < f.len; i++) copyField({ v: d[i] }, { v: s[i] }, { ...f.elem, name: "v" } as LayoutField);
    else for (let i = 0; i < f.len; i++) d[i] = s[i];
  } else dst[f.name] = src[f.name];
}

export function cloneStruct(src: any, layout: LayoutDescriptor | null): any {
  if (!src) return src;
  if (!layout) return { ...src };
  const out: any = {};
  for (const f of layout.fields) {
    if (f.kind === "struct") out[f.name] = cloneStruct(src[f.name], f.layout);
    else if (f.kind === "array") {
      const s = src[f.name];
      if (ArrayBuffer.isView(s)) out[f.name] = (s as Uint8Array).slice();
      else if (Array.isArray(s)) out[f.name] = f.elem.kind === "struct" ? sarr(s.map((x) => cloneStruct(x, (f.elem as { layout: LayoutDescriptor }).layout))) : s.slice();
      else out[f.name] = s;
    } else out[f.name] = src[f.name];
  }
  return out;
}

/** Valor de union inicializado por um membro: bytes reinterpretados para todos os membros (view sobre buffer próprio). */
export function unionFill(mem: Memory, layout: LayoutDescriptor, member: string, value: any): any {
  const buffer = new ArrayBuffer(Math.max(4, layout.size));
  const view = makeView(mem, buffer, 0, layout);
  const field = layout.fields.find((f) => f.name === member);
  if (field) {
    if (field.kind === "struct") assignStruct(view[member], value, field.layout);
    else if (field.kind === "array") copyField(view, { [member]: value }, field);
    else view[member] = value;
  }
  return view;
}

export function makeRef(get: () => any, set: (v: any) => void): Ptr {
  const holder = {} as AnyArray;
  Object.defineProperty(holder, 0, { get, set });
  return new Ptr(holder, 0);
}

/**
 * Struct lida fora do array (ex.: JumpToTopOfAnimLoop em sprite.c lê anims[n][-1] quando o loop está no
 * comando 0). No GBA é memória vizinha qualquer; aqui todo campo lê 0 e escritas são descartadas.
 */
/** void * + n bytes sobre um array JS (structs/ponteiros): o índice só se resolve no cast para struct. */
class ByteOffset {
  constructor(
    readonly base: Ptr,
    readonly bytes: number,
  ) {}
}

/** Quantas entradas além do fim uma tabela de ponteiros alcança na vizinha (R.overflow). */
const OVERFLOW_REACH = 8;

const OUT_OF_BOUNDS: object = new Proxy({}, { get: () => 0, set: () => true });

/** Operações de ponteiro/struct emitidas pelo transpilador. */
export function coreOps(mem: Memory) {
  return {
    Ptr,
    Unsupported,
    ptr: (a: AnyArray, o: number) => new Ptr(a, o),
    /**
     * a[a.length + k] lê b[k]: tabelas de ponteiros vizinhas na ROM (ver R.overflow no transpilador).
     * Ex.: AnimSludgeProjectile no FRLG faz StartSpriteAnim(sprite, 2) em sAnims_PoisonProjectile (1 entrada)
     * e cai em sAnims_SludgeBombHit[0], duas tabelas adiante.
     */
    overflow: (a: unknown, b: unknown) => {
      if (!Array.isArray(a) || !Array.isArray(b)) return;
      const len = a.length;
      for (let k = 0; k < OVERFLOW_REACH; k++) Object.defineProperty(a, len + k, { get: () => b[k], enumerable: false, configurable: true });
    },
    /** Matriz T[rows][cols] com as linhas contíguas num só ArrayBuffer. */
    grid: <A extends ArrayBufferView>(Ctor: new (buffer: ArrayBuffer, offset: number, length: number) => A, rows: number, cols: number): A[] => {
      const size = (Ctor as unknown as { BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT;
      const buffer = new ArrayBuffer(rows * cols * size);
      return Array.from({ length: rows }, (_, r) => new Ctor(buffer, r * cols * size, cols));
    },
    at: (p: any, i: number) => (p instanceof Ptr ? p.a[p.o + i] : p[i]) ?? 0,
    setAt: (p: any, i: number, v: any) => {
      if (p instanceof Ptr) p.a[p.o + i] = v;
      else p[i] = v;
      return v;
    },
    load: (p: any) => (p instanceof Ptr ? p.a[p.o] : p[0]),
    store: (p: any, v: any) => {
      if (p instanceof Ptr) p.a[p.o] = v;
      else p[0] = v;
      return v;
    },
    padd: (p: any, n: number) => {
      if (p instanceof Ptr) return new Ptr(p.a, p.o + n);
      if (p && typeof p === "object" && p.$arr) return p.$arr[p.$i + n];
      if (p && typeof p === "object" && p.$at) return p.$at(n);
      if (n === 0) return p;
      if (typeof p === "number") return p + n;
      throw new Error("Aritmética de ponteiro inválida");
    },
    pdiff: (a: any, b: any) => {
      if (a instanceof Ptr && b instanceof Ptr) return a.o - b.o;
      if (a && b && a.$arr) return a.$i - b.$i;
      return mem.ptrToInt(a) - mem.ptrToInt(b);
    },
    peq: (a: any, b: any) => {
      if (a instanceof Ptr && b instanceof Ptr) return a.a === b.a ? a.o === b.o : mem.ptrToInt(a) === mem.ptrToInt(b);
      return a == b;
    },
    first: (arr: any) => (Array.isArray(arr) ? arr[0] : arr),
    sidx: (p: any, i: number) => {
      if (i === 0) return p instanceof Ptr ? p.a[p.o] : p;
      if (p instanceof Ptr) return p.a[p.o + i] ?? OUT_OF_BOUNDS;
      if (p && p.$arr) return p.$arr[p.$i + i] ?? OUT_OF_BOUNDS;
      if (p && p.$at) return p.$at(i);
      throw new Error("Índice em ponteiro de struct sem array");
    },
    obj: (p: any) => (p instanceof Ptr ? p.a[p.o] : p),
    paddBytes: (p: any, n: number) => {
      if (n === 0) return p;
      if (Array.isArray(p)) p = new Ptr(p, 0);
      else if (p && typeof p === "object" && p.$arr) p = new Ptr(p.$arr, p.$i);
      if (p instanceof Ptr && isTyped(p.a)) {
        const t = p.a as unknown as Uint8Array;
        const el = n / t.BYTES_PER_ELEMENT;
        if (Number.isInteger(el)) return new Ptr(p.a, p.o + el);
        return new Ptr(new Uint8Array(t.buffer), t.byteOffset + p.o * t.BYTES_PER_ELEMENT + n);
      }
      if (p instanceof Ptr) return new ByteOffset(p, n);
      if (p instanceof ByteOffset) return new ByteOffset(p.base, p.bytes + n);
      if (typeof p === "number") return p + n;
      throw new Error("Aritmética de ponteiro void inválida: " + (p === null ? "null" : typeof p === "object" ? p.constructor?.name : typeof p));
    },
    vobj: (p: any, layout: LayoutDescriptor) => {
      // void * deslocado em bytes sobre um array de structs JS: converte para índice pelo sizeof
      if (p instanceof ByteOffset) p = new Ptr(p.base.a, p.base.o + Math.trunc(p.bytes / layout.size));
      return p instanceof Ptr ? (isTyped(p.a) ? mem.structView(p, layout) : p.a[p.o]) : p;
    },
    sarr,
    view: (p: any, layout: LayoutDescriptor) => mem.structView(p, layout),
    unionFill: (layout: LayoutDescriptor, member: string, value: any) => unionFill(mem, layout, member, value),
    cloneStruct,
    assignStruct,
    intToPtr: (n: number, kind: string) => mem.intToPtr(n, kind),
    ptrToInt: (p: unknown) => mem.ptrToInt(p),
    pcast: (p: unknown, kind: string) => mem.pcast(p, kind),
    fref: (obj: any, field: string) => makeRef(() => obj[field], (v) => (obj[field] = v)),
    gref: (get: () => any, set: (v: any) => void) => makeRef(get, set),
    div: (a: number, b: number) => (b === 0 ? 0 : Math.trunc(a / b)),
    str: (s: string) => new Ptr(Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0xff).concat([0xff])), 0),
    abs: (x: number) => Math.abs(x),
  };
}
