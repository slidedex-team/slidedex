/**
 * Carrega o que o scraper "battle-anim" gerou: módulo transpilado (generated/<vg>.ts), scripts montados
 * (data/generated/battle-anims.json) e pacote de gráficos (assets/battle-anim/<vg>/graphics.{bin,json}).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { BattleRenderVersionGroup } from "../battle-render/assets.js";
import type { GraphicsPack, ScriptPack } from "./runtime/externals.js";
import type { GeneratedModule, MachinePacks } from "./runtime/machine.js";

export interface BattleAnimScriptData {
  script: string;
  symbols: string[];
  labels: Record<string, number>;
  tables: Record<string, number[]>;
  tableNames: Record<string, string[]>;
  defines: Record<string, number>;
  nationalToSpecies: number[];
}

export interface BattleAnimManifest {
  generatedAt: string;
  versionGroups: Partial<Record<BattleRenderVersionGroup, BattleAnimScriptData>>;
}

export interface BattleAnimPacks extends MachinePacks {
  data: BattleAnimScriptData;
}

export const BATTLE_ANIM_MANIFEST = path.join(paths.generatedData, "battle-anims.json");

let manifest: Promise<BattleAnimManifest> | undefined;
const packs = new Map<BattleRenderVersionGroup, Promise<BattleAnimPacks>>();

function loadManifest(): Promise<BattleAnimManifest> {
  manifest ??= readFile(BATTLE_ANIM_MANIFEST, "utf8").then((text) => JSON.parse(text) as BattleAnimManifest);
  manifest.catch(() => (manifest = undefined));
  return manifest;
}

async function loadModule(vg: BattleRenderVersionGroup): Promise<GeneratedModule> {
  // Gerado pelo scraper e fora do git: o caminho é montado em tempo de execução para o tsc não exigir o arquivo.
  const specifier = "./generated/" + vg + ".js";
  return (await import(specifier)) as GeneratedModule;
}

async function loadPacks(vg: BattleRenderVersionGroup): Promise<BattleAnimPacks> {
  const data = (await loadManifest()).versionGroups[vg];
  if (!data) throw new Error("Animações de batalha não geradas para " + vg + ": rode npm run assets (scraper battle-anim)");
  const dir = path.join(paths.assets, "battle-anim", vg);
  const [module, bin, index] = await Promise.all([loadModule(vg), readFile(path.join(dir, "graphics.bin")), readFile(path.join(dir, "graphics.json"), "utf8")]);
  const script = new Uint8Array(Buffer.from(data.script, "base64"));
  const scripts: ScriptPack = { script, symbols: data.symbols, labels: data.labels, tables: data.tables };
  const graphics: GraphicsPack = { data: new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength), symbols: (JSON.parse(index) as Pick<GraphicsPack, "symbols">).symbols };
  return { module, scripts, graphics, data };
}

export function loadBattleAnimPacks(vg: BattleRenderVersionGroup): Promise<BattleAnimPacks> {
  let p = packs.get(vg);
  if (!p) {
    p = loadPacks(vg);
    packs.set(vg, p);
    p.catch(() => packs.delete(vg));
  }
  return p;
}
