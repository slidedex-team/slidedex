/**
 * Montador dos scripts de animação de batalha (data/battle_anim_scripts.s + asm/macros/battle_anim_script.inc):
 * expande as macros do GAS (.macro/.if/.ifb/.ifnb/\@/vararg/argumentos nomeados) e gera o bytecode exatamente
 * como o assembler do decomp. Ponteiros: labels do próprio script = SCRIPT_BASE + offset; símbolos C (templates de
 * sprite e funções de task) = SYMBOL_BASE + índice em "symbols" (resolvidos em tempo de execução pelo runtime).
 */
import { parseDefines, type Defines } from "../decomp/cparse.js";
import { evaluateConstant, Preprocessor, tokenize, type Token } from "./c/preprocessor.js";
import type { DecompReader } from "./decompReader.js";

export const SCRIPT_BASE = 0x08000000;
export const SYMBOL_BASE = 0x09000000;

interface Macro {
  name: string;
  params: { name: string; required: boolean; vararg: boolean; defaultValue?: string }[];
  body: string[];
}

type Item = { kind: "label"; name: string } | { kind: "data"; size: 1 | 2 | 4; expr: string } | { kind: "align"; power: number };

export interface AssembledScripts {
  bytes: Uint8Array;
  labels: Map<string, number>;
  symbols: string[];
}

function stripComment(line: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') inString = !inString;
    if (!inString && (ch === "@" || (ch === "/" && line[i + 1] === "/"))) {
      // "\@" é o contador de macro, não comentário
      if (ch === "@" && line[i - 1] === "\\") {
        out += ch;
        continue;
      }
      break;
    }
    out += ch;
  }
  return out.trim();
}

function splitArgs(text: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = "";
  let inString = false;
  for (const ch of text) {
    if (ch === '"') inString = !inString;
    if (!inString) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        args.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim() || args.length) args.push(current.trim());
  return args;
}

export function parseMacros(source: string): Map<string, Macro> {
  const macros = new Map<string, Macro>();
  let current: Macro | null = null;
  for (const raw of source.split(/\r?\n/)) {
    const line = stripComment(raw);
    if (!line) continue;
    const start = /^\.macro\s+(\w+)\s*(.*)$/.exec(line);
    if (start) {
      const params = start[2]!.trim()
        ? splitArgs(start[2]!).map((param) => {
            const m = /^(\w+)(?::(req|vararg))?(?:\s*=\s*(.*))?$/.exec(param.trim());
            if (!m) throw new Error("Parâmetro de macro inválido: " + param);
            return { name: m[1]!, required: m[2] === "req", vararg: m[2] === "vararg", defaultValue: m[3] };
          })
        : [];
      current = { name: start[1]!, params, body: [] };
      continue;
    }
    if (line === ".endm") {
      if (current) macros.set(current.name, current);
      current = null;
      continue;
    }
    current?.body.push(line);
  }
  return macros;
}

export class ScriptAssembler {
  private counter = 0;
  readonly items: Item[] = [];
  private readonly symbols: string[] = [];
  private readonly symbolIndex = new Map<string, number>();

  constructor(
    private readonly macros: Map<string, Macro>,
    private readonly pp: Preprocessor,
    private readonly defines: Defines,
  ) {}

  /** Avalia expressão de .if (sem labels). */
  private evalCondition(expr: string): number {
    return this.evaluate(expr, null, () => 0);
  }

  private evaluate(expr: string, labels: Map<string, number> | null, onUnknown: (name: string) => number): number {
    const local = expr.replace(/\.L[\w.$]+/g, (name) => String(labels?.get(name) ?? 0));
    const tokens = this.pp.expand(tokenize(local));
    const resolved: Token[] = tokens.map((t) => {
      if (t.kind !== "id") return t;
      const label = labels?.get(t.text);
      if (label !== undefined) return { kind: "num", text: String(label) };
      const value = this.defines.get(t.text);
      if (value !== undefined) return { kind: "num", text: String(value) };
      return { kind: "num", text: String(onUnknown(t.text)) };
    });
    return evaluateConstant(resolved);
  }

  symbolId(name: string): number {
    let id = this.symbolIndex.get(name);
    if (id === undefined) {
      id = this.symbols.length;
      this.symbols.push(name);
      this.symbolIndex.set(name, id);
    }
    return SYMBOL_BASE + id;
  }

  /** Processa uma lista de linhas (já sem comentários), com .if aninhados. */
  private lines(lines: string[], depth: number): void {
    if (depth > 32) throw new Error("Recursão de macro");
    const stack: { active: boolean; taken: boolean; parent: boolean }[] = [];
    const active = () => stack.length === 0 || stack[stack.length - 1]!.active;
    for (const line of lines) {
      const directive = /^(\.\w+)\s*(.*)$/.exec(line);
      const head = directive?.[1];
      const rest = directive?.[2] ?? "";
      if (head === ".if" || head === ".ifb" || head === ".ifnb" || head === ".ifdef" || head === ".ifndef") {
        const parent = active();
        let value = false;
        if (parent) {
          if (head === ".if") value = this.evalCondition(rest) !== 0;
          else if (head === ".ifb") value = rest.trim() === "";
          else if (head === ".ifnb") value = rest.trim() !== "";
          else if (head === ".ifdef") value = this.defines.has(rest.trim());
          else value = !this.defines.has(rest.trim());
        }
        stack.push({ active: parent && value, taken: value, parent });
        continue;
      }
      if (head === ".else") {
        const top = stack[stack.length - 1]!;
        top.active = top.parent && !top.taken;
        top.taken = true;
        continue;
      }
      if (head === ".endif") {
        stack.pop();
        continue;
      }
      if (!active()) continue;
      if (head === ".error") throw new Error("Erro de montagem: " + rest);
      if (head === ".warning") continue;
      this.statement(line, depth);
    }
  }

  private statement(text: string, depth: number): void {
    let line = text;
    const label = /^([.A-Za-z_$][\w.$]*)\s*::?(?:\s+(.*))?$/.exec(line);
    if (label) {
      this.items.push({ kind: "label", name: label[1]! });
      line = (label[2] ?? "").trim();
      if (!line) return;
    }
    const match = /^(\.?\w+)\s*(.*)$/.exec(line);
    if (!match) throw new Error("Linha inválida: " + line);
    const head = match[1]!;
    const args = match[2] ? splitArgs(match[2]) : [];
    switch (head) {
      case ".byte":
        for (const arg of args) if (arg) this.items.push({ kind: "data", size: 1, expr: arg });
        return;
      case ".2byte":
      case ".hword":
      case ".short":
        for (const arg of args) if (arg) this.items.push({ kind: "data", size: 2, expr: arg });
        return;
      case ".4byte":
      case ".word":
      case ".long":
        for (const arg of args) if (arg) this.items.push({ kind: "data", size: 4, expr: arg });
        return;
      case ".align":
        this.items.push({ kind: "align", power: Number(args[0]) });
        return;
      case ".section":
      case ".include":
      case ".global":
      case ".text":
      case ".type":
      case ".size":
        return;
    }
    const macro = this.macros.get(head);
    if (!macro) throw new Error("Macro desconhecida: " + head + " (" + text + ")");
    const values = new Map<string, string>();
    let positional = 0;
    for (const [index, arg] of args.entries()) {
      const named = /^(\w+)\s*=\s*([\s\S]*)$/.exec(arg);
      if (named && macro.params.some((p) => p.name === named[1])) {
        values.set(named[1]!, named[2]!.trim());
        continue;
      }
      const param = macro.params[positional];
      if (!param) throw new Error("Argumentos demais em " + text);
      if (param.vararg) {
        values.set(param.name, args.slice(index).join(", "));
        break;
      }
      values.set(param.name, arg);
      positional++;
    }
    for (const param of macro.params) {
      if (!values.has(param.name)) {
        if (param.required) throw new Error("Parâmetro " + param.name + " faltando em " + text);
        values.set(param.name, param.defaultValue ?? "");
      }
    }
    const id = String(this.counter++);
    const body = macro.body.map((l) => l.replace(/\\(\w+|@)/g, (whole, name: string) => (name === "@" ? id : values.has(name) ? values.get(name)! : whole)));
    this.lines(body, depth + 1);
  }

  assembleSource(source: string): void {
    let started = false;
    const lines: string[] = [];
    for (const raw of source.split(/\r?\n/)) {
      if (/^\s*#/.test(raw)) continue;
      const line = stripComment(raw);
      if (!line) continue;
      if (/^\.section\b/.test(line)) {
        started = true;
        continue;
      }
      if (!started) continue;
      lines.push(line);
    }
    this.lines(lines, 0);
  }

  finish(): AssembledScripts {
    const layout = (labels: Map<string, number> | null, emit: ((size: number, value: number) => void) | null) => {
      const found = new Map<string, number>();
      let offset = 0;
      for (const item of this.items) {
        if (item.kind === "label") found.set(item.name, SCRIPT_BASE + offset);
        else if (item.kind === "align") {
          const unit = 1 << item.power;
          while (offset % unit) {
            emit?.(1, 0);
            offset++;
          }
        } else {
          if (emit) emit(item.size, this.evaluate(item.expr, labels, (name) => (labels ? this.symbolId(name) : 0)));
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
    return { bytes: Uint8Array.from(bytes), labels, symbols: this.symbols };
  }
}

const HEADERS_FROM_SCRIPT = /^#include\s+"([^"]+)"/gm;

export async function assembleBattleAnimScripts(reader: DecompReader, predefined: Record<string, string>): Promise<AssembledScripts & { defines: Defines }> {
  const source = await reader.requireText("data/battle_anim_scripts.s");
  const pp = new Preprocessor({ read: (f) => reader.read(f), includeDirs: ["include"], predefined });
  const defines: Defines = new Map([["TRUE", 1], ["FALSE", 0]]);
  for (const [name, value] of Object.entries(predefined)) if (/^-?\d+$/.test(value)) defines.set(name, Number(value));
  const headers = [...[...source.matchAll(HEADERS_FROM_SCRIPT)].map((m) => m[1]!), "gba/io_reg.h"];
  for (const header of headers) {
    const file = "include/" + header;
    if ((await reader.read(file)) === undefined) continue;
    await pp.processFile(file);
  }
  // enums (#define já vêm do pré-processador; parseDefines pega também enums dos cabeçalhos lidos)
  for (const file of pp.files) {
    const text = await reader.read(file);
    if (text) parseDefines(text, defines);
  }
  const macros = parseMacros(await reader.requireText("asm/macros/battle_anim_script.inc"));
  const asm = new ScriptAssembler(macros, pp, defines);
  asm.assembleSource(source);
  return { ...asm.finish(), defines };
}
