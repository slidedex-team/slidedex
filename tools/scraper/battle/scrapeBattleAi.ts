/**
 * Monta os scripts de IA de treinador da Gen 3 (data/battle_ai_scripts.s + asm/macros/battle_ai_script.inc)
 * em bytes, exatamente como o assembler do decomp, e gera src/domain/battle/ai/scripts.generated.ts.
 *
 * Uso: npx tsx tools/scraper/battle/scrapeBattleAi.ts
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { paths } from "../../../src/shared/paths.js";
import { parseDefines, type Defines } from "../decomp/cparse.js";
import { DecompSource, type DecompRepo } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";

const run = promisify(execFile);

const COMMITS: Record<DecompRepo, string> = {
  pokeemerald: "6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516",
  pokefirered: "ce6406d8c2eaf46d543c8a2606de0c3cb1951982",
};

const HEADERS = [
  "include/constants/global.h",
  "include/constants/battle.h",
  "include/constants/battle_ai.h",
  "include/constants/pokemon.h",
  "include/constants/abilities.h",
  "include/constants/items.h",
  "include/constants/moves.h",
  "include/constants/battle_move_effects.h",
  "include/constants/hold_effects.h",
  "include/constants/item_effects.h",
];

/** Prefixos das constantes que o motor precisa em tempo de execução. */
const EXPORTED_PREFIXES = ["STATUS1_", "STATUS2_", "STATUS3_", "SIDE_STATUS_", "EFFECT_", "HOLD_EFFECT_", "TYPE_", "ABILITY_", "AI_", "MOVE_POWER_", "MOVE_MOST_POWERFUL", "MOVE_NOT_MOST_POWERFUL", "STAT_", "ITEM0_", "ITEM1_", "ITEM2_", "ITEM3_", "ITEM4_", "ITEM5_", "ITEM6_", "MOVE_RESULT_", "MOVE_TARGET_", "B_WEATHER_"];

async function reader(repo: DecompRepo): Promise<(file: string) => Promise<string>> {
  const dir = path.join(paths.cache, "decomp-gfx", repo);
  let source: DecompSource | null = null;
  return async (file) => {
    try {
      const { stdout } = await run("git", ["-C", dir, "show", COMMITS[repo] + ":" + file], { maxBuffer: 64 * 1024 * 1024 });
      return stdout;
    } catch {
      source ??= await DecompSource.open(repo, path.join(paths.cache, "decomp"), COMMITS[repo]);
      return source.read(file);
    }
  };
}

interface Macro {
  params: { name: string; defaultValue?: string }[];
  body: string[];
}

function stripAsmComment(line: string): string {
  const at = line.indexOf("@");
  return (at >= 0 ? line.slice(0, at) : line).replace(/\/\/.*$/, "").trim();
}

function splitArgs(text: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      args.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

function parseMacros(source: string): Map<string, Macro> {
  const macros = new Map<string, Macro>();
  let current: { name: string; macro: Macro } | null = null;
  for (const raw of source.split(/\r?\n/)) {
    const line = stripAsmComment(raw);
    if (!line) continue;
    const start = /^\.macro\s+(\w+)\s*(.*)$/.exec(line);
    if (start) {
      const params = start[2]!.trim()
        ? splitArgs(start[2]!.replace(/\s+/g, " ")).map((param) => {
            const [name, defaultValue] = param.split("=").map((part) => part.trim());
            return { name: name!.replace(/:req$/, ""), defaultValue };
          })
        : [];
      current = { name: start[1]!, macro: { params, body: [] } };
      continue;
    }
    if (line === ".endm") {
      if (current) macros.set(current.name, current.macro);
      current = null;
      continue;
    }
    current?.macro.body.push(line);
  }
  return macros;
}

type Item = { kind: "label"; name: string } | { kind: "data"; size: 1 | 2 | 4; expr: string } | { kind: "align"; power: number };

function expand(statement: string, macros: Map<string, Macro>, out: Item[], depth = 0): void {
  if (depth > 16) throw new Error("Recursão de macro: " + statement);
  const match = /^(\.?\w+)\s*(.*)$/.exec(statement);
  if (!match) throw new Error("Linha inválida: " + statement);
  const head = match[1]!;
  const rest = match[2]!;
  const args = rest ? splitArgs(rest) : [];
  switch (head) {
    case ".byte":
      for (const arg of args) out.push({ kind: "data", size: 1, expr: arg });
      return;
    case ".2byte":
    case ".hword":
      for (const arg of args) out.push({ kind: "data", size: 2, expr: arg });
      return;
    case ".4byte":
    case ".word":
      for (const arg of args) out.push({ kind: "data", size: 4, expr: arg });
      return;
    case ".space":
      for (let i = 0; i < Number(args[0]); i++) out.push({ kind: "data", size: 1, expr: args[1] ?? "0" });
      return;
    case ".align":
      out.push({ kind: "align", power: Number(args[0]) });
      return;
    case ".section":
    case ".include":
    case ".global":
    case ".text":
      return;
  }
  const macro = macros.get(head);
  if (!macro) throw new Error("Macro desconhecida: " + head);
  const values = new Map<string, string>();
  macro.params.forEach((param, index) => {
    const value = args[index] ?? param.defaultValue;
    if (value === undefined) throw new Error("Parâmetro " + param.name + " faltando em " + statement);
    values.set(param.name, value);
  });
  for (const line of macro.body) {
    const substituted = line.replace(/\\(\w+)/g, (whole: string, name: string) => values.get(name) ?? whole);
    expand(substituted, macros, out, depth + 1);
  }
}

function evaluate(expr: string, defines: Defines, labels: Map<string, number> | null): number {
  const substituted = expr.replace(/\b[A-Za-z_]\w*\b/g, (identifier) => {
    if (/^0x[0-9a-fA-F]+$/.test(identifier)) return identifier;
    const label = labels?.get(identifier);
    if (label !== undefined) return String(label);
    const value = defines.get(identifier);
    if (value !== undefined) return String(value);
    if (labels === null) return "0";
    throw new Error("Símbolo desconhecido: " + identifier + ' (em "' + expr + '")');
  });
  if (!/^[\d\s+\-*/()<>|&^~xa-fA-F]+$/.test(substituted)) throw new Error("Expressão inválida: " + expr);
  return Function('"use strict"; return (' + substituted + ");")() as number;
}

interface Assembled {
  bytes: Uint8Array;
  labels: Map<string, number>;
  table: number[];
}

function assemble(source: string, macros: Map<string, Macro>, defines: Defines): Assembled {
  const items: Item[] = [];
  let started = false;
  for (const raw of source.split(/\r?\n/)) {
    if (/^\s*#/.test(raw)) continue;
    let line = stripAsmComment(raw);
    if (!line) continue;
    if (/^\.section\b/.test(line)) {
      started = true;
      continue;
    }
    if (!started) continue;
    const label = /^([A-Za-z_]\w*)::?\s*(.*)$/.exec(line);
    if (label) {
      items.push({ kind: "label", name: label[1]! });
      line = label[2]!.trim();
      if (!line) continue;
    }
    expand(line, macros, items);
  }
  const layout = (labels: Map<string, number> | null, emit: ((size: number, value: number) => void) | null): Map<string, number> => {
    const found = new Map<string, number>();
    let offset = 0;
    for (const item of items) {
      if (item.kind === "label") found.set(item.name, offset);
      else if (item.kind === "align") {
        const unit = 1 << item.power;
        while (offset % unit !== 0) {
          emit?.(1, 0);
          offset++;
        }
      } else {
        if (emit) emit(item.size, evaluate(item.expr, defines, labels));
        offset += item.size;
      }
    }
    return found;
  };
  const labels = layout(null, null);
  const bytes: number[] = [];
  layout(labels, (size, value) => {
    for (let i = 0; i < size; i++) bytes.push((value >>> (8 * i)) & 0xff);
  });
  if (labels.get("gBattleAI_ScriptsTable") !== 0) throw new Error("gBattleAI_ScriptsTable precisa começar no offset 0.");
  const table: number[] = [];
  for (let i = 0; i < 32; i++) {
    const at = i * 4;
    table.push((bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24)) >>> 0);
  }
  return { bytes: Uint8Array.from(bytes), labels, table };
}

async function buildDialect(repo: DecompRepo) {
  const read = await reader(repo);
  const defines: Defines = new Map([
    ["FALSE", 0],
    ["TRUE", 1],
  ]);
  for (const header of HEADERS) {
    try {
      parseDefines((await read(header)).replace(/\(u8\)\s*/g, "0xFF & "), defines);
    } catch {
      // cabeçalho ausente nesse decomp
    }
  }
  const macros = parseMacros(await read("asm/macros/battle_ai_script.inc"));
  const assembled = assemble(await read("data/battle_ai_scripts.s"), macros, defines);
  const constants: Record<string, number> = {};
  for (const [name, value] of [...defines].sort(([a], [b]) => a.localeCompare(b))) {
    if (EXPORTED_PREFIXES.some((prefix) => name.startsWith(prefix)) && !name.startsWith("TYPE_MUL_")) constants[name] = value >>> 0;
  }
  const labels = Object.fromEntries([...assembled.labels].filter(([name]) => name.startsWith("AI_") || name === "gBattleAI_ScriptsTable"));
  return {
    commit: COMMITS[repo],
    bytes: Buffer.from(assembled.bytes).toString("base64"),
    table: assembled.table,
    labels,
    constants,
    itemEffects: parseItemEffects(await read("src/data/pokemon/item_effects.h"), defines),
  };
}

/** gItemEffectTable (src/data/pokemon/item_effects.h): bytes de efeito de cada item, por id (ITEM_*). */
function parseItemEffects(source: string, defines: Defines): Record<number, number[]> {
  const text = source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const arrays = new Map<string, number[]>();
  for (const match of text.matchAll(/const\s+u8\s+(\w+)\[(\d+)\]\s*=\s*\{([\s\S]*?)\};/g)) {
    const values = new Array<number>(Number(match[2])).fill(0);
    for (const entry of match[3]!.matchAll(/\[(\d+)\]\s*=\s*([^,]+?)\s*(?:,|$)/g)) {
      values[Number(entry[1])] = evaluate(entry[2]!.replace(/\(u8\)\s*/g, "0xFF & "), defines, null) & 0xff;
    }
    arrays.set(match[1]!, values);
  }
  const table = /gItemEffectTable\[\]\s*=\s*\{([\s\S]*?)\};/.exec(text);
  if (!table) throw new Error("gItemEffectTable não encontrado.");
  const effects: Record<number, number[]> = {};
  for (const entry of table[1]!.matchAll(/\[\s*(ITEM_\w+)\s*-\s*ITEM_POTION\s*\]\s*=\s*(\w+)/g)) {
    const values = arrays.get(entry[2]!);
    const id = defines.get(entry[1]!);
    if (values && id !== undefined) effects[id] = values;
  }
  return effects;
}

async function main(): Promise<void> {
  const emerald = await buildDialect("pokeemerald");
  const frlg = await buildDialect("pokefirered");
  const moves = JSON.parse(await readFile(path.join(paths.gen3Data, "moves.json"), "utf8")) as { id: number; name: string }[];
  const items = JSON.parse(await readFile(path.join(paths.gen3Data, "items.json"), "utf8")) as { id: number; name: string }[];
  const abilities = JSON.parse(await readFile(path.join(paths.gen3Data, "abilities.json"), "utf8")) as { id: number; name: string }[];
  const byId = (entries: { id: number; name: string }[]) => {
    const list: string[] = [];
    for (const entry of entries) list[entry.id] = entry.name;
    return Array.from({ length: list.length }, (_, index) => list[index] ?? "");
  };
  const header =
    "// Gerado por tools/scraper/battle/scrapeBattleAi.ts — não edite à mão.\n" +
    "// Fontes: pokeemerald@" + emerald.commit + " e pokefirered@" + frlg.commit + " (data/battle_ai_scripts.s montado com asm/macros/battle_ai_script.inc).\n\n";
  const body =
    "export interface AiScriptDialectData {\n" +
    "  commit: string;\n" +
    "  /** Seção script_data montada (base64); offset 0 = gBattleAI_ScriptsTable (alinhado em 4). */\n" +
    "  bytes: string;\n" +
    "  /** gBattleAI_ScriptsTable: offset de cada script (bit i de aiFlags). */\n" +
    "  table: number[];\n" +
    "  labels: Record<string, number>;\n" +
    "  constants: Record<string, number>;\n" +
    "  /** gItemEffectTable por id do item (bytes de src/data/pokemon/item_effects.h). */\n" +
    "  itemEffects: Record<number, number[]>;\n" +
    "}\n\n" +
    'export const AI_SCRIPT_DATA: Record<"emerald" | "frlg", AiScriptDialectData> = ' + JSON.stringify({ emerald, frlg }) + ";\n\n" +
    "/** Nome do golpe por id (MOVE_*); índice 0 = MOVE_NONE. */\n" +
    "export const MOVE_NAMES_BY_ID: readonly string[] = " + JSON.stringify(byId(moves)) + ";\n\n" +
    "/** Nome do item por id (ITEM_*). */\n" +
    "export const ITEM_NAMES_BY_ID: readonly string[] = " + JSON.stringify(byId(items)) + ";\n\n" +
    "/** Nome da habilidade por id (ABILITY_*). */\n" +
    "export const ABILITY_NAMES_BY_ID: readonly string[] = " + JSON.stringify(byId(abilities)) + ";\n";
  const output = path.join(paths.root, "src", "domain", "battle", "ai", "scripts.generated.ts");
  await writeFileAtomic(output, header + body);
  console.log("Gerado " + output + ": emerald " + Buffer.from(emerald.bytes, "base64").length + " bytes, frlg " + Buffer.from(frlg.bytes, "base64").length + " bytes.");
}

await main();
