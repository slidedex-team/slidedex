/**
 * Constrói os arquivos binários de gráfico do decomp como o Makefile faria (gbagfx): .png -> .4bpp/.8bpp/.gbapal,
 * .pal (JASC) -> .gbapal, composições "cat" de graphics_file_rules.mk e opções -num_tiles/-mwidth/-mheight.
 * Os dados ficam descomprimidos; quem pediu .lz recebe a flag lz (o runtime remonta um fluxo LZ77 válido).
 */
import { decodeIndexedPng, parseJascPalette, type Palette } from "../battle/gba.js";
import type { DecompReader } from "./decompReader.js";

interface Rule {
  deps: string[];
  cat: boolean;
  options: string;
}

export interface BuiltGraphic {
  data: Uint8Array;
  lz: boolean;
}

function parseRules(text: string): Map<string, Rule> {
  const vars = new Map<string, string>();
  const rules = new Map<string, Rule>();
  const lines = text.replace(/\\\r?\n/g, " ").split(/\r?\n/);
  const expand = (s: string) => s.replace(/\$\((\w+)\)/g, (_, name: string) => vars.get(name) ?? "");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const assign = /^(\w+)\s*:?=\s*(.*)$/.exec(line);
    if (assign && !line.includes("%")) {
      vars.set(assign[1]!, expand(assign[2]!.trim()));
      continue;
    }
    const rule = /^([^\t#][^:]*):(?!=)(.*)$/.exec(line);
    if (!rule) continue;
    const targets = expand(rule[1]!).trim().split(/\s+/);
    let depsText = rule[2]!;
    // regra estática de padrão: "a b: %.4bpp: %.png"
    const pattern = /^\s*%[^:]*:(.*)$/.exec(depsText);
    if (pattern) depsText = pattern[1]!;
    const deps = expand(depsText).trim().split(/\s+/).filter(Boolean);
    const recipe: string[] = [];
    while (i + 1 < lines.length && lines[i + 1]!.startsWith("\t")) recipe.push(lines[++i]!.trim());
    const text = recipe.join(" ");
    const cat = /\bcat\s+\$\^/.test(text);
    const gfx = /\$\(GFX\)\s+\$<\s+\$@\s*(.*)$/.exec(text);
    for (const target of targets) rules.set(target, { deps: pattern ? [] : deps, cat, options: gfx ? gfx[1]! : "" });
  }
  return rules;
}

function option(options: string, name: string): number | undefined {
  const m = new RegExp("-" + name + "\\s+(\\d+)").exec(options);
  return m ? Number(m[1]) : undefined;
}

export function paletteToGba(palette: Palette): Uint8Array {
  const out = new Uint8Array(palette.length * 2);
  palette.forEach(([r, g, b], i) => {
    const c = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);
    out[i * 2] = c & 0xff;
    out[i * 2 + 1] = c >> 8;
  });
  return out;
}

/** PNG indexado -> tiles (ordem do gbagfx, com metatiles opcionais). */
export function pngToTiles(png: Uint8Array, bpp: 4 | 8, options = ""): Uint8Array {
  const image = decodeIndexedPng(png);
  const tilesX = image.width / 8;
  const tilesY = image.height / 8;
  const mw = option(options, "mwidth") ?? 1;
  const mh = option(options, "mheight") ?? 1;
  const order: [number, number][] = [];
  for (let my = 0; my < tilesY / mh; my++)
    for (let mx = 0; mx < tilesX / mw; mx++)
      for (let ty = 0; ty < mh; ty++) for (let tx = 0; tx < mw; tx++) order.push([mx * mw + tx, my * mh + ty]);
  const numTiles = option(options, "num_tiles") ?? order.length;
  const tileBytes = bpp === 4 ? 32 : 64;
  const out = new Uint8Array(Math.min(numTiles, order.length) * tileBytes);
  order.slice(0, numTiles).forEach(([tx, ty], n) => {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const index = image.indices[(ty * 8 + y) * image.width + tx * 8 + x]!;
        if (bpp === 8) out[n * 64 + y * 8 + x] = index;
        else {
          const at = n * 32 + y * 4 + (x >> 1);
          out[at] = x & 1 ? out[at]! | ((index & 0xf) << 4) : (index & 0xf);
        }
      }
    }
  });
  return out;
}

export class GraphicsBuilder {
  private rules: Map<string, Rule> | null = null;
  private readonly cache = new Map<string, Promise<Uint8Array>>();

  constructor(private readonly reader: DecompReader) {}

  private async loadRules(): Promise<Map<string, Rule>> {
    if (!this.rules) {
      const text = await this.reader.read("graphics_file_rules.mk");
      this.rules = text ? parseRules(text) : new Map();
    }
    return this.rules;
  }

  /** INCGFX_*(path, ext, options) do Emerald ou INCBIN_*(path) do FRLG. */
  async buildInclude(path: string, ext?: string, options?: string): Promise<BuiltGraphic> {
    let target: string;
    let source: string | undefined;
    if (ext) {
      const conversion = /^\.(4bpp|8bpp|gbapal)(\.lz)?$/.exec(ext);
      if (conversion && /\.(png|pal)$/.test(path)) {
        source = path;
        target = path.replace(/\.(png|pal)$/, "") + ext;
      } else target = path + ext;
    } else target = path;
    const lz = target.endsWith(".lz");
    if (lz) target = target.slice(0, -3);
    return { data: await this.build(target, source, options), lz };
  }

  build(target: string, source?: string, options?: string): Promise<Uint8Array> {
    const key = target + "|" + (source ?? "") + "|" + (options ?? "");
    let cached = this.cache.get(key);
    if (!cached) {
      cached = this.buildUncached(target, source, options);
      this.cache.set(key, cached);
    }
    return cached;
  }

  private async buildUncached(target: string, source?: string, options?: string): Promise<Uint8Array> {
    const rules = await this.loadRules();
    const rule = rules.get(target);
    if (rule?.cat && rule.deps.length) {
      const parts = await Promise.all(rule.deps.map((dep) => this.build(dep)));
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) {
        out.set(p, o);
        o += p.length;
      }
      return out;
    }
    const stem = target.replace(/\.\w+$/, "");
    const opts = options ?? rule?.options ?? "";
    if (target.endsWith(".4bpp") || target.endsWith(".8bpp")) {
      const png = await this.reader.require(source ?? stem + ".png");
      return pngToTiles(png, target.endsWith(".4bpp") ? 4 : 8, opts);
    }
    if (target.endsWith(".gbapal")) {
      const src = source ?? ((await this.reader.read(stem + ".pal")) !== undefined ? stem + ".pal" : stem + ".png");
      if (src.endsWith(".pal")) return paletteToGba(parseJascPalette(await this.reader.requireText(src)).flat());
      return paletteToGba(decodeIndexedPng(await this.reader.require(src)).palette);
    }
    return this.reader.require(target);
  }
}

export interface GraphicDefinition {
  symbol: string;
  elem: "u8" | "u16" | "u32";
  path: string;
  ext?: string;
  options?: string;
}

/** Definições "const u32 gX[] = INCGFX_U32(...)" / "INCBIN_U32(...)" de um arquivo C. */
export function parseGraphicDefinitions(source: string): GraphicDefinition[] {
  const defs: GraphicDefinition[] = [];
  const re = /const\s+(u8|u16|u32|s8|s16|s32)\s+(?:ALIGNED\(\d+\)\s+)?(\w+)\s*\[[^\]]*\]\s*(?:ALIGNED\(\d+\)\s*)?=\s*INC(?:BIN|GFX)_\w+\(\s*"([^"]+)"\s*(?:,\s*"([^"]*)"\s*)?(?:,\s*"([^"]*)"\s*)?\)/g;
  for (const m of source.matchAll(re)) {
    const elem = (m[1]!.replace("s", "u")) as GraphicDefinition["elem"];
    defs.push({ symbol: m[2]!, elem, path: m[3]!, ext: m[4] || undefined, options: m[5] || undefined });
  }
  return defs;
}
