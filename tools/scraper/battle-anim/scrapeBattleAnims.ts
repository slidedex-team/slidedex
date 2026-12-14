/**
 * Subcomando "battle-anim" do scraper: gera tudo o que o motor de animações de batalha (src/modules/battle-anim)
 * precisa a partir dos decomps pokefirered/pokeemerald, no commit fixo de DECOMP_COMMITS:
 *  - src/modules/battle-anim/generated/<vg>.ts: battle_anim*.c + motor gflib transpilados de C para TS;
 *  - data/generated/battle-anims.json: bytecode montado de data/battle_anim_scripts.s, símbolos e tabelas;
 *  - assets/battle-anim/<vg>/graphics.bin + graphics.json: gráficos (INCGFX/INCBIN) convertidos como o gbagfx.
 * Cada versão roda num processo filho (transpilar as duas no mesmo processo passa do heap padrão do Node).
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../../../src/shared/paths.js";
import type { DecompRepo } from "../decomp/source.js";
import { parseDefines } from "../decomp/cparse.js";
import { assembleBattleAnimScripts, SCRIPT_BASE } from "./assembleScripts.js";
import { DecompReader } from "./decompReader.js";
import { GraphicsBuilder, parseGraphicDefinitions } from "./graphics.js";
import { transpileBattleAnimModule } from "./transpileModule.js";

export type BattleAnimVersionGroup = "firered-leafgreen" | "emerald";

const REPOS: Record<BattleAnimVersionGroup, DecompRepo> = { "firered-leafgreen": "pokefirered", emerald: "pokeemerald" };

/** FireRed 1.0 (REVISION 0): o .if REVISION >= 0xA de Move_EXPLOSION fica no ramo original. */
const SCRIPT_DEFINES: Record<DecompRepo, Record<string, string>> = { pokefirered: { REVISION: "0" }, pokeemerald: {} };

/** Arquivos C com as definições INCGFX/INCBIN dos gráficos usados pelas animações. */
const GRAPHICS_SOURCES = ["src/graphics.c", "src/field_weather.c", "src/field_weather_effect.c", "src/data/graphics/pokemon.h", "src/data/graphics/pokeballs.h", "src/data/graphics/interface_pokeballs.h"];

/** Pics de Pokémon não entram no pacote: o runtime usa os sprites da cena (SpriteRepository). */
const SKIPPED_GRAPHICS = /^gMon(Still)?(Front|Back)Pic_|^gMon(Shiny)?Palette_/;

/** Tabelas de ponteiros de data/battle_anim_scripts.s. */
const SCRIPT_TABLES = ["gBattleAnims_Moves", "gBattleAnims_StatusConditions", "gBattleAnims_General", "gBattleAnims_Special"];

export interface BattleAnimGraphicEntry {
  offset: number;
  length: number;
  elem: "u8" | "u16" | "u32";
  lz: boolean;
}

export interface BattleAnimGraphicsIndex {
  symbols: Record<string, BattleAnimGraphicEntry>;
}

export interface BattleAnimScriptData {
  /** bytecode em base64 (endereço SCRIPT_BASE + offset) */
  script: string;
  /** símbolos C referenciados pelo bytecode: SYMBOL_BASE + índice */
  symbols: string[];
  /** labels globais do script (tabelas, gMovesWithQuietBGM): offset no bytecode */
  labels: Record<string, number>;
  tables: Record<string, number[]>;
  /** nome do label de cada entrada das tabelas (Move_POUND, General_StatsChange, Status_Poison...) */
  tableNames: Record<string, string[]>;
  /** constantes usadas pela API (B_ANIM_*, STAT_ANIM_*, STAT_*) */
  defines: Record<string, number>;
  /** nacional -> espécie interna do decomp (SPECIES_* de constants/species.h; Hoenn tem ordem própria) */
  nationalToSpecies: number[];
}

export interface BattleAnimManifest {
  generatedAt: string;
  versionGroups: Partial<Record<BattleAnimVersionGroup, BattleAnimScriptData>>;
}

export const BATTLE_ANIM_MANIFEST = path.join(paths.generatedData, "battle-anims.json");
export const BATTLE_ANIM_GENERATED_DIR = path.join(paths.root, "src", "modules", "battle-anim", "generated");
export const battleAnimAssetDir = (vg: BattleAnimVersionGroup) => path.join(paths.assets, "battle-anim", vg);

function readTable(bytes: Uint8Array, start: number, end: number): number[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let at = start; at + 4 <= end; at += 4) out.push(dv.getUint32(at, true) - SCRIPT_BASE);
  return out;
}

async function scrapeVersion(vg: BattleAnimVersionGroup): Promise<BattleAnimScriptData> {
  const repo = REPOS[vg];
  const reader = DecompReader.open(repo);
  try {
    const header = "// Gerado por tools/scraper/battle-anim (" + repo + "): não editar.";
    const module = await transpileBattleAnimModule(reader, header);
    for (const warning of module.warnings) console.warn("  [battle-anim " + repo + "] " + warning);
    await mkdir(BATTLE_ANIM_GENERATED_DIR, { recursive: true });
    const externals = [...module.externals.keys()].sort();
    // tipo de cada externo para o runtime: "f" = função, "d" = dado
    const kinds = Object.fromEntries(externals.map((name) => [name, module.externals.get(name)!.k === "func" ? "f" : "d"]));
    await writeFile(path.join(BATTLE_ANIM_GENERATED_DIR, vg + ".ts"), module.code + "\nexport const EXTERNALS = " + JSON.stringify(kinds) + ";\n");

    const asm = await assembleBattleAnimScripts(reader, SCRIPT_DEFINES[repo]);
    const sortedLabels = [...asm.labels].map(([name, at]) => [name, at - SCRIPT_BASE] as const).sort((a, b) => a[1] - b[1]);
    const labels: Record<string, number> = {};
    const tables: Record<string, number[]> = {};
    const tableNames: Record<string, string[]> = {};
    const labelAt = new Map<number, string>();
    for (const [name, at] of sortedLabels) if (!name.startsWith(".") && !labelAt.has(at)) labelAt.set(at, name);
    for (const [i, [name, at]] of sortedLabels.entries()) {
      if (!SCRIPT_TABLES.includes(name) && !externals.includes(name)) continue;
      labels[name] = at;
      if (!SCRIPT_TABLES.includes(name)) continue;
      const next = sortedLabels.slice(i + 1).find(([, offset]) => offset > at)?.[1] ?? asm.bytes.length;
      tables[name] = readTable(asm.bytes, at, next);
      tableNames[name] = tables[name]!.map((offset) => labelAt.get(offset) ?? "");
    }
    const defines: Record<string, number> = {};
    // STAT_ANIM_* (include/battle_anim.h, difere entre FRLG e Emerald) e STAT_* (include/constants/pokemon.h)
    const constants = parseDefines(await reader.requireText("include/constants/pokemon.h"));
    parseDefines(await reader.requireText("include/battle_anim.h"), constants);
    for (const [name, value] of constants) if (/^(STAT_ANIM_|STAT_[A-Z]+$)/.test(name)) defines[name] = value;
    const species = parseDefines(await reader.requireText("include/constants/species.h"));
    const dex = parseDefines(await reader.requireText("include/constants/pokedex.h"));
    const nationalToSpecies: number[] = [0];
    for (const [name, value] of species) {
      const national = dex.get("NATIONAL_DEX_" + name.slice("SPECIES_".length));
      if (name.startsWith("SPECIES_") && national !== undefined && national > 0 && nationalToSpecies[national] === undefined) nationalToSpecies[national] = value;
    }

    // gráficos: só o que o código transpilado ou os scripts referenciam
    const wanted = new Set([...externals, ...asm.symbols].filter((name) => !SKIPPED_GRAPHICS.test(name)));
    const builder = new GraphicsBuilder(reader);
    const chunks: Uint8Array[] = [];
    const index: BattleAnimGraphicsIndex = { symbols: {} };
    let offset = 0;
    for (const file of GRAPHICS_SOURCES) {
      const source = await reader.read(file);
      if (!source) continue;
      for (const def of parseGraphicDefinitions(source)) {
        if (!wanted.has(def.symbol) || index.symbols[def.symbol]) continue;
        const built = await builder.buildInclude(def.path, def.ext, def.options);
        const padded = new Uint8Array((built.data.length + 3) & ~3);
        padded.set(built.data);
        index.symbols[def.symbol] = { offset, length: built.data.length, elem: def.elem, lz: built.lz };
        chunks.push(padded);
        offset += padded.length;
      }
    }
    const out = new Uint8Array(offset);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    const dir = battleAnimAssetDir(vg);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "graphics.bin"), out);
    await writeFile(path.join(dir, "graphics.json"), JSON.stringify(index));
    console.log(
      "  " + vg + ": " + module.functions.length + " funções, " + module.data.length + " dados, " + (module.code.length / 1e6).toFixed(2) + " MB de TS; script " +
        asm.bytes.length + " bytes, " + asm.symbols.length + " símbolos; " + Object.keys(index.symbols).length + " gráficos (" + (out.length / 1e6).toFixed(2) + " MB)",
    );
    return { script: Buffer.from(asm.bytes).toString("base64"), symbols: asm.symbols, labels, tables, tableNames, defines, nationalToSpecies: Array.from(nationalToSpecies, (v) => v ?? 0) };
  } finally {
    reader.close();
  }
}

const SELF = fileURLToPath(import.meta.url);

/** Roda scrapeVersion num processo Node separado (heap próprio). */
function runChild(vg: BattleAnimVersionGroup, out: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--max-old-space-size=6144", "--import", "tsx", SELF, "--child", vg, out], { stdio: "inherit", cwd: paths.root });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("battle-anim " + vg + " terminou com código " + code))));
  });
}

export async function scrapeBattleAnims(versionGroups: BattleAnimVersionGroup[] = ["firered-leafgreen", "emerald"]): Promise<BattleAnimManifest> {
  const manifest: BattleAnimManifest = { generatedAt: new Date().toISOString(), versionGroups: {} };
  for (const vg of versionGroups) {
    const tmp = path.join(paths.cache, "battle-anim-" + vg + ".json");
    await mkdir(paths.cache, { recursive: true });
    await runChild(vg, tmp);
    manifest.versionGroups[vg] = JSON.parse(await readFile(tmp, "utf8")) as BattleAnimScriptData;
  }
  await writeFile(BATTLE_ANIM_MANIFEST, JSON.stringify(manifest));
  console.log("Animações de batalha -> " + path.relative(paths.root, BATTLE_ANIM_GENERATED_DIR) + ", " + path.relative(paths.root, BATTLE_ANIM_MANIFEST) + ", assets/battle-anim");
  return manifest;
}

if (process.argv[2] === "--child" && path.resolve(process.argv[1] ?? "") === path.resolve(SELF)) {
  const vg = process.argv[3] as BattleAnimVersionGroup;
  const data = await scrapeVersion(vg);
  await writeFile(process.argv[4]!, JSON.stringify(data));
}
