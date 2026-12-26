import path from "node:path";
import { writeFileAtomic } from "../lib/fs.js";
import type { DecompSource } from "../decomp/source.js";

/** Um comando de script do decomp no nível das macros (msgbox, goto_if_eq...), com os argumentos já resolvidos. */
export type ScriptCommand = [string, ...string[]];

export interface CampaignScripts {
  /** rótulo -> comandos em ordem (scripts, movimentos e listas de dados como as do Mart) */
  scripts: Record<string, ScriptCommand[]>;
  /** rótulo -> texto em inglês do jogo ({PLAYER}, \n, \l e \p preservados) */
  texts: Record<string, string>;
  /** rótulo -> rótulo seguinte no arquivo (o script continua nele quando acaba sem end/return/goto) */
  next: Record<string, string>;
  /** #define numéricos dos headers usados como valor nos scripts (B_OUTCOME_WON = 1) */
  constants?: Record<string, number>;
}

const SKIP_DIRECTIVES = new Set([".align", ".byte", ".global", ".section", ".set", ".macro", ".endm", ".include", ".incbin", ".4byte"]);

function stripComment(line: string): string {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && line[i - 1] !== "\\") inString = !inString;
    if (!inString && char === "@") return line.slice(0, i);
  }
  return line;
}

function splitArgs(text: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) {
      args.push(current.trim());
      current = "";
    } else current += char;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/** Símbolos do build do FireRed (make firered): sem LEAFGREEN nem BUGFIX. */
const DEFINED = new Set(["FIRERED"]);
/**
 * Símbolos do Emerald: sem BUGFIX, como o cartucho. O UBFIX só troca um copyvar que lê fora da memória (e dá 1 no console)
 * pelo setvar com o 1.
 */
const EMERALD_DEFINED = new Set(["UBFIX"]);
const BUILD_VALUES: Record<string, number> = { REVISION: 0, FIRERED: 1, LEAFGREEN: 0, BUGFIX: 0 };

function evaluateCondition(expression: string): boolean {
  const code = expression.replace(/[A-Za-z_]\w*/g, (name) => String(BUILD_VALUES[name] ?? 0));
  if (!/^[\d\s<>=!&|()+-]+$/.test(code)) throw new Error("Condição de script desconhecida: " + expression);
  return Boolean(Function('"use strict"; return (' + code + ");")());
}

/** Lê um .inc/.s de script: rótulos, comandos, .string e .2byte. */
export function parseScriptFile(source: string, into: CampaignScripts, defined = DEFINED): void {
  const equ = new Map<string, string>();
  const macros = new Map<string, string[]>();
  let macro: { name: string; body: string[] } | null = null;
  // #ifdef BUGFIX / .ifdef FIRERED / .if REVISION < 1 ... .else ... .endif: o FireRed original (sem BUGFIX, revisão 0)
  const conditions: { value: boolean }[] = [];
  const active = () => conditions.every((frame) => frame.value);
  let label: string | null = null;
  let textLabel: string | null = null;
  const lines = source.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = stripComment(lines[index]!).trim();
    if (!line) continue;
    const condition = /^[.#](ifdef|ifndef|if|else|endif)\b\s*(.*)$/.exec(line);
    if (condition) {
      const [, kind, rest] = condition;
      if (kind === "endif") conditions.pop();
      else if (kind === "else") {
        const top = conditions.at(-1);
        if (top) top.value = !top.value;
      } else {
        const expression = rest!.replace(/@.*$/, "").trim();
        const value = kind === "if" ? evaluateCondition(expression) : defined.has(expression.split(/\s+/)[0]!) === (kind === "ifdef");
        conditions.push({ value });
      }
      continue;
    }
    if (!active()) continue;
    const macroStart = /^\.macro\s+(\w+)\s*$/.exec(line);
    if (macroStart) {
      macro = { name: macroStart[1]!, body: [] };
      continue;
    }
    if (macro) {
      if (line === ".endm") {
        macros.set(macro.name, macro.body);
        macro = null;
      } else macro.body.push(line);
      continue;
    }
    const expansion = macros.get(line.split(/\s+/)[0]!);
    if (expansion) {
      lines.splice(index + 1, 0, ...expansion);
      continue;
    }
    const labelMatch = /^([A-Za-z_][\w]*)::?$/.exec(line);
    if (labelMatch) {
      if (label) into.next[label] = labelMatch[1]!;
      label = labelMatch[1]!;
      textLabel = label;
      continue;
    }
    // .equ e .set dão nome a uma flag ou var do mapa (.set DID_CHANSEY_DANCE, FLAG_TEMP_2 na casa do Sevault Canyon)
    const equMatch = /^\.(?:equ|set)\s+(\w+)\s*,\s*(.+)$/.exec(line);
    if (equMatch) {
      equ.set(equMatch[1]!, equMatch[2]!.trim());
      continue;
    }
    if (!label) continue;
    const stringMatch = /^\.string\s+"(.*)"$/.exec(line);
    if (stringMatch) {
      if (textLabel) into.texts[textLabel] = (into.texts[textLabel] ?? "") + stringMatch[1]!.replace(/\$$/, "");
      continue;
    }
    textLabel = null;
    const [name, ...rest] = line.split(/\s+/);
    if (!name || (name.startsWith(".") && name !== ".2byte") || SKIP_DIRECTIVES.has(name)) continue;
    const args = splitArgs(rest.join(" ")).map((arg) => {
      while (equ.has(arg)) arg = equ.get(arg)!;
      // também dentro de uma conta: (BET_AMOUNT_5 * 2)
      return arg.includes("(") ? arg.replace(/\w+/g, (word) => equ.get(word) ?? word) : arg;
    });
    (into.scripts[label] ??= []).push([name, ...args]);
  }
}

/**
 * Compila os scripts e textos que a campanha usa: os dos mapas da campanha e tudo o que eles alcançam nos scripts
 * comuns (event_scripts.s e data/scripts, data/text).
 */
export async function compileCampaignScripts(source: DecompSource, mapNames: string[], roots: string[], sharedScripts = new Map<string, string>(), build?: Set<string>): Promise<CampaignScripts & { missing: string[] }> {
  const all: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  const emerald = source.repo === "pokeemerald";
  const defined = build ?? (emerald ? EMERALD_DEFINED : DEFINED);
  const events = await source.read("data/event_scripts.s");
  parseScriptFile(events, all, defined);
  // um arquivo incluído pode incluir outros (secret_base.inc traz os textos dos treinadores e o TM Secret Power)
  const includesOf = (text: string) => [...text.matchAll(/\.include "(data\/(?:scripts|text)\/[^"]+)"/g)].map((match) => match[1]!);
  const includes = new Set(includesOf(events));
  for (const file of includes) {
    const text = await source.read(file);
    parseScriptFile(text, all, defined);
    for (const nested of includesOf(text)) includes.add(nested);
  }
  // data/text/braille.inc: as mensagens em braille (braillemessage) do Dotted Hole, de Ruin Valley e das câmaras de Tanoby
  for (const match of (await source.read("data/text/braille.inc")).matchAll(/^(\w+)::\s*\.braille "([^"]*)"/gm)) all.texts[match[1]!] = match[2]!.replace(/\$$/, "");
  if (emerald) {
    for (const match of (await source.read("data/text/braille.inc")).matchAll(/^(\w+)::?\s*(?:brailleformat [^\n]*\s*)?((?:\.braille "[^"]*"\s*)+)/gm)) {
      all.texts[match[1]!] = [...match[2]!.matchAll(/"([^"]*)"/g)].map((line) => line[1]!).join("").replace(/\$$/, "");
      delete all.scripts[match[1]!];
    }
    // textos do código C que os scripts mostram
    for (const match of (await source.read("src/strings.c")).matchAll(/^const u8 (gText_\w+)\[\]\s*=\s*_\(((?:\s*"(?:[^"\\]|\\.)*")+)\s*\);/gm)) {
      all.texts[match[1]!] ??= [...match[2]!.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((line) => line[1]!).join("");
    }
  }
  for (const name of mapNames) {
    const shared = sharedScripts.get(name);
    if (shared) {
      // o das Secret Bases já veio de data/scripts/shared_secret_base.inc
      if (!all.scripts[shared + "_MapScripts"]) parseScriptFile(await source.read("data/maps/" + shared + "/scripts.inc"), all, defined);
      all.scripts[name + "_MapScripts"] = all.scripts[shared + "_MapScripts"]!;
      continue;
    }
    parseScriptFile(await source.read("data/maps/" + name + "/scripts.inc"), all, defined);
    // no Emerald as falas ficam no próprio scripts.inc
    if (emerald) continue;
    // mapas sem fala nenhuma (MtMoon_B1F) não têm text.inc
    const texts = await source.read("data/maps/" + name + "/text.inc").catch(() => "");
    parseScriptFile(texts, all);
  }
  const used: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  const missing = new Set<string>();
  const queue = [...roots];
  // o código C do Emerald chama centenas de scripts e textos pelo nome (Match Call, TV, Battle Frontier, treinadores, o
  // EventScript_ResetAllMapFlags do jogo novo…): entram todos
  if (emerald) queue.push(...Object.keys(all.scripts), ...Object.keys(all.texts));
  const seen = new Set<string>();
  while (queue.length) {
    const label = queue.pop()!;
    if (seen.has(label)) continue;
    seen.add(label);
    if (all.texts[label] !== undefined) used.texts[label] = all.texts[label]!;
    const commands = all.scripts[label];
    const next = all.next[label];
    const last = commands?.at(-1)?.[0];
    if (next && all.texts[label] === undefined && !(last && ["end", "return", "goto", "step_end"].includes(last))) {
      used.next[label] = next;
      queue.push(next);
    }
    if (commands) {
      used.scripts[label] = commands;
      for (const [, ...args] of commands) for (const arg of args) if ((emerald && (all.scripts[arg] || all.texts[arg] !== undefined)) || /^[A-Z][A-Za-z0-9]*_[A-Za-z0-9_]*[a-z][A-Za-z0-9_]*$/.test(arg) || /^(EventScript|Text|Std|Common|Movement)_/.test(arg)) queue.push(arg);
    } else if (all.texts[label] === undefined && /[a-z]/.test(label) && !/^(gText|gStd|s[A-Z])/.test(label)) missing.add(label);
  }
  return { ...used, missing: [...missing].sort() };
}

export async function writeCampaignScripts(compiled: CampaignScripts, directory: string, itemNames = (json: string) => json): Promise<void> {
  await writeFileAtomic(path.join(directory, "campaign-scripts.json"), itemNames(JSON.stringify(compiled)));
}
