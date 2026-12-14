/**
 * Pré-processador C mínimo (subset do cpp do GCC) para ler os fontes dos decomps pret: #include, #define
 * (objeto e função, com # e ##), #undef, #if/#ifdef/#ifndef/#elif/#else/#endif. Produz uma lista de tokens
 * já expandidos para o parser de tools/scraper/battle-anim/c/parser.ts.
 */

export type TokenKind = "id" | "num" | "str" | "char" | "punct";

export interface Token {
  kind: TokenKind;
  text: string;
  file?: string;
  line?: number;
  /** Macros que não podem ser reexpandidas neste token (hide set). */
  hide?: Set<string>;
  /** Precedido por espaço (para stringize). */
  space?: boolean;
}

const PUNCTUATORS = [
  "...", "<<=", ">>=", "->", "++", "--", "<<", ">>", "<=", ">=", "==", "!=", "&&", "||", "*=", "/=", "%=", "+=", "-=", "&=", "^=", "|=", "##",
  "[", "]", "(", ")", "{", "}", ".", "&", "*", "+", "-", "~", "!", "/", "%", "<", ">", "^", "|", "?", ":", ";", "=", ",", "#",
];

export function tokenize(text: string, file?: string, firstLine = 1): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = firstLine;
  let space = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\n") {
      line++;
      i++;
      space = true;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      i++;
      space = true;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      space = true;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      for (let k = i; k < stop; k++) if (text[k] === "\n") line++;
      i = stop;
      space = true;
      continue;
    }
    const start = i;
    let kind: TokenKind;
    if (/[A-Za-z_$]/.test(ch)) {
      while (i < text.length && /[A-Za-z0-9_$]/.test(text[i]!)) i++;
      kind = "id";
    } else if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(text[i + 1] ?? ""))) {
      while (i < text.length && /[A-Za-z0-9_.]/.test(text[i]!) || ((text[i] === "+" || text[i] === "-") && /[eEpP]/.test(text[i - 1]!) && !/^0[xX]/.test(text.slice(start, i)))) i++;
      kind = "num";
    } else if (ch === '"' || ch === "'") {
      i++;
      while (i < text.length && text[i] !== ch) {
        if (text[i] === "\\") i++;
        i++;
      }
      i++;
      kind = ch === '"' ? "str" : "char";
    } else {
      const punct = PUNCTUATORS.find((p) => text.startsWith(p, i));
      if (!punct) {
        i++;
        continue;
      }
      i += punct.length;
      kind = "punct";
    }
    tokens.push({ kind, text: text.slice(start, i), file, line, space });
    space = false;
  }
  return tokens;
}

interface Macro {
  name: string;
  params: string[] | null;
  variadic: boolean;
  body: Token[];
}

export interface PreprocessOptions {
  /** Lê um arquivo do decomp (caminho relativo à raiz); undefined se não existir. */
  read: (file: string) => Promise<string | undefined>;
  includeDirs: string[];
  /** Macros que nunca são definidas (ficam como chamadas para o runtime). */
  opaque?: Set<string>;
  predefined?: Record<string, string>;
}

interface Line {
  tokens: Token[];
  directive: boolean;
}

function splitLines(text: string, file: string): Line[] {
  const joined = text.replace(/\\\r?\n/g, " ");
  // Mantém a contagem aproximada de linhas: comentários de bloco multi-linha são resolvidos no tokenize.
  const tokens = tokenize(joined, file);
  const lines: Line[] = [];
  let current: Token[] = [];
  let lastLine = -1;
  for (const token of tokens) {
    if (token.line !== lastLine && current.length) {
      lines.push({ tokens: current, directive: current[0]!.text === "#" });
      current = [];
    }
    lastLine = token.line!;
    current.push(token);
  }
  if (current.length) lines.push({ tokens: current, directive: current[0]!.text === "#" });
  return lines;
}

export class Preprocessor {
  readonly macros = new Map<string, Macro>();
  private readonly included = new Set<string>();
  readonly files: string[] = [];

  constructor(private readonly options: PreprocessOptions) {
    for (const [name, body] of Object.entries(options.predefined ?? {})) this.define(name + " " + body);
  }

  define(text: string): void {
    this.handleDefine(tokenize(text));
  }

  private async resolveInclude(name: string, fromFile: string, quoted: boolean): Promise<{ file: string; text: string } | undefined> {
    const dirs = quoted ? [fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "", ...this.options.includeDirs] : this.options.includeDirs;
    for (const dir of dirs) {
      const file = normalize(dir ? dir + "/" + name : name);
      const text = await this.options.read(file);
      if (text !== undefined) return { file, text };
    }
    return undefined;
  }

  async processFile(file: string): Promise<Token[]> {
    const text = await this.options.read(file);
    if (text === undefined) throw new Error("Arquivo não encontrado: " + file);
    const out: Token[] = [];
    await this.process(text, file, out);
    return out;
  }

  private async process(text: string, file: string, out: Token[]): Promise<void> {
    this.files.push(file);
    const lines = splitLines(text, file);
    // pilha de condicionais: [ativo, já houve ramo verdadeiro, pai ativo]
    const stack: { active: boolean; taken: boolean; parent: boolean }[] = [];
    const active = () => stack.length === 0 || stack[stack.length - 1]!.active;
    let pending: Token[] = [];
    const flush = () => {
      if (pending.length) out.push(...this.expand(pending));
      pending = [];
    };
    for (const line of lines) {
      if (!line.directive) {
        if (active()) pending.push(...line.tokens);
        continue;
      }
      flush();
      const [, nameToken, ...rest] = line.tokens;
      const name = nameToken?.text ?? "";
      switch (name) {
        case "if":
        case "ifdef":
        case "ifndef": {
          const parent = active();
          let value = false;
          if (parent) {
            if (name === "ifdef") value = this.macros.has(rest[0]?.text ?? "");
            else if (name === "ifndef") value = !this.macros.has(rest[0]?.text ?? "");
            else value = this.evalCondition(rest);
          }
          stack.push({ active: parent && value, taken: value, parent });
          continue;
        }
        case "elif": {
          const top = stack[stack.length - 1]!;
          if (top.taken || !top.parent) top.active = false;
          else {
            const value = this.evalCondition(rest);
            top.active = value;
            top.taken = value;
          }
          continue;
        }
        case "else": {
          const top = stack[stack.length - 1]!;
          top.active = top.parent && !top.taken;
          top.taken = true;
          continue;
        }
        case "endif":
          stack.pop();
          continue;
      }
      if (!active()) continue;
      if (name === "define") {
        this.handleDefine(rest);
      } else if (name === "undef") {
        this.macros.delete(rest[0]?.text ?? "");
      } else if (name === "include") {
        flush();
        const target = rest[0];
        let includeName: string;
        let quoted = true;
        if (target?.kind === "str") includeName = target.text.slice(1, -1);
        else {
          quoted = false;
          includeName = rest.slice(1, rest.findIndex((t) => t.text === ">")).map((t) => t.text).join("");
        }
        const resolved = await this.resolveInclude(includeName, file, quoted);
        if (!resolved || this.included.has(resolved.file)) continue;
        // Guardas de inclusão funcionam pelos próprios #ifndef; memoriza para não reler cabeçalhos com #pragma once.
        const guarded = /#\s*ifndef\s+(\w+)\s*\n\s*#\s*define\s+\1\b/.test(resolved.text) || /#pragma once/.test(resolved.text);
        if (guarded) this.included.add(resolved.file);
        await this.process(resolved.text, resolved.file, out);
      }
      // #error, #pragma, #line: ignorados
    }
    flush();
  }

  private handleDefine(tokens: Token[]): void {
    const nameToken = tokens[0];
    if (!nameToken) return;
    const name = nameToken.text;
    if (this.options.opaque?.has(name)) return;
    let params: string[] | null = null;
    let variadic = false;
    let index = 1;
    const next = tokens[1];
    if (next && next.text === "(" && !next.space) {
      params = [];
      index = 2;
      while (index < tokens.length && tokens[index]!.text !== ")") {
        const t = tokens[index]!;
        if (t.text === "...") {
          variadic = true;
          params.push("__VA_ARGS__");
        } else if (t.text !== ",") params.push(t.text);
        index++;
      }
      index++;
    }
    this.macros.set(name, { name, params, variadic, body: tokens.slice(index).map((t) => ({ ...t, hide: undefined })) });
  }

  private evalCondition(tokens: Token[]): boolean {
    const replaced: Token[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (t.text === "defined") {
        let name: string;
        if (tokens[i + 1]?.text === "(") {
          name = tokens[i + 2]!.text;
          i += 3;
        } else {
          name = tokens[i + 1]!.text;
          i += 1;
        }
        replaced.push({ kind: "num", text: this.macros.has(name) ? "1" : "0" });
      } else replaced.push(t);
    }
    const expanded = this.expand(replaced).map((t) => (t.kind === "id" ? { ...t, kind: "num" as const, text: "0" } : t));
    const value = evaluateConstant(expanded);
    return value !== 0;
  }

  /** Expansão de macros (algoritmo de Prosser simplificado com hide sets por token). */
  expand(input: Token[]): Token[] {
    const out: Token[] = [];
    const queue = input.slice();
    while (queue.length) {
      const token = queue.shift()!;
      if (token.kind !== "id") {
        out.push(token);
        continue;
      }
      const macro = this.macros.get(token.text);
      if (!macro || token.hide?.has(token.text)) {
        out.push(token);
        continue;
      }
      if (macro.params === null) {
        const hide = new Set(token.hide ?? []);
        hide.add(macro.name);
        const body = this.substitute(macro, [], hide);
        queue.unshift(...body.map((t, k) => (k === 0 ? { ...t, space: token.space } : t)));
        continue;
      }
      if (queue[0]?.text !== "(") {
        out.push(token);
        continue;
      }
      // coleta argumentos
      let depth = 0;
      const args: Token[][] = [[]];
      let end = -1;
      for (let k = 0; k < queue.length; k++) {
        const t = queue[k]!;
        if (t.text === "(") {
          depth++;
          if (depth === 1) continue;
        } else if (t.text === ")") {
          depth--;
          if (depth === 0) {
            end = k;
            break;
          }
        } else if (t.text === "," && depth === 1 && !(macro.variadic && args.length >= macro.params.length)) {
          args.push([]);
          continue;
        }
        args[args.length - 1]!.push(t);
      }
      if (end < 0) {
        out.push(token);
        continue;
      }
      const closing = queue[end]!;
      queue.splice(0, end + 1);
      if (macro.params.length === 0 && args.length === 1 && args[0]!.length === 0) args.length = 0;
      const hide = new Set([...(token.hide ?? [])].filter((name) => closing.hide?.has(name) ?? true));
      hide.add(macro.name);
      const body = this.substitute(macro, args, hide);
      queue.unshift(...body.map((t, k) => (k === 0 ? { ...t, space: token.space } : t)));
    }
    return out;
  }

  private substitute(macro: Macro, args: Token[][], hide: Set<string>): Token[] {
    const params = macro.params ?? [];
    const argIndex = (name: string) => params.indexOf(name);
    const body = macro.body;
    const result: Token[] = [];
    const expandedArgs = new Map<number, Token[]>();
    const expandedArg = (index: number) => {
      if (!expandedArgs.has(index)) expandedArgs.set(index, this.expand(args[index] ?? []));
      return expandedArgs.get(index)!;
    };
    for (let i = 0; i < body.length; i++) {
      const t = body[i]!;
      if (t.text === "#" && macro.params && i + 1 < body.length && argIndex(body[i + 1]!.text) >= 0) {
        const arg = args[argIndex(body[i + 1]!.text)] ?? [];
        const text = arg.map((a, k) => (k > 0 && a.space ? " " : "") + a.text).join("");
        result.push({ kind: "str", text: JSON.stringify(text) });
        i++;
        continue;
      }
      const nextIsPaste = body[i + 1]?.text === "##";
      const prevIsPaste = body[i - 1]?.text === "##";
      if (t.text === "##") continue;
      const index = macro.params ? argIndex(t.text) : -1;
      let piece: Token[];
      if (index >= 0) piece = nextIsPaste || prevIsPaste ? (args[index] ?? []).slice() : expandedArg(index).slice();
      else piece = [{ ...t }];
      if (prevIsPaste && result.length && piece.length) {
        const left = result.pop()!;
        const pasted = tokenize(left.text + piece[0]!.text);
        result.push(...pasted.map((p) => ({ ...p, space: left.space })), ...piece.slice(1));
      } else if (prevIsPaste && !piece.length) {
        // pasta com argumento vazio: nada
      } else result.push(...piece);
    }
    return result.map((t) => ({ ...t, hide: new Set([...(t.hide ?? []), ...hide]) }));
  }
}

function normalize(file: string): string {
  const parts: string[] = [];
  for (const part of file.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/** Avalia uma expressão constante inteira já expandida (usada em #if e nos montadores). */
export function evaluateConstant(tokens: Token[]): number {
  let pos = 0;
  const peek = () => tokens[pos]?.text;
  const next = () => tokens[pos++]!;
  const primary = (): number => {
    const t = next();
    if (!t) throw new Error("Expressão constante incompleta");
    if (t.text === "(") {
      // cast simples: (u8)x, (s16)(x)
      const castTypes = /^(u8|u16|u32|s8|s16|s32|int|unsigned|signed|bool8|bool16|bool32|vu8|vu16|vu32)$/;
      if (castTypes.test(peek() ?? "") && tokens[pos + 1]?.text === ")") {
        const type = next().text;
        next();
        return castInt(type, unary());
      }
      const value = ternary();
      next();
      return value;
    }
    if (t.kind === "num") return parseNumber(t.text);
    if (t.kind === "char") return charValue(t.text);
    if (t.kind === "id") return 0;
    throw new Error("Token inesperado em expressão constante: " + t.text);
  };
  const unary = (): number => {
    const op = peek();
    if (op === "-") { next(); return -unary(); }
    if (op === "+") { next(); return unary(); }
    if (op === "~") { next(); return ~unary(); }
    if (op === "!") { next(); return unary() ? 0 : 1; }
    return primary();
  };
  const levels: string[][] = [["*", "/", "%"], ["+", "-"], ["<<", ">>"], ["<", ">", "<=", ">="], ["==", "!="], ["&"], ["^"], ["|"], ["&&"], ["||"]];
  const binary = (level: number): number => {
    if (level < 0) return unary();
    let left = binary(level - 1);
    while (levels[level]!.includes(peek() ?? "")) {
      const op = next().text;
      const right = binary(level - 1);
      left = applyBinary(op, left, right);
    }
    return left;
  };
  const ternary = (): number => {
    const cond = binary(levels.length - 1);
    if (peek() === "?") {
      next();
      const a = ternary();
      next();
      const b = ternary();
      return cond ? a : b;
    }
    return cond;
  };
  const value = ternary();
  return value;
}

function castInt(type: string, value: number): number {
  switch (type) {
    case "u8": case "vu8": case "bool8": return value & 0xff;
    case "s8": return (value << 24) >> 24;
    case "u16": case "vu16": case "bool16": return value & 0xffff;
    case "s16": return (value << 16) >> 16;
    case "u32": case "vu32": case "unsigned": case "bool32": return value >>> 0;
    default: return value | 0;
  }
}

function applyBinary(op: string, a: number, b: number): number {
  switch (op) {
    case "*": return Math.imul(a, b);
    case "/": return b === 0 ? 0 : Math.trunc(a / b);
    case "%": return b === 0 ? 0 : a % b;
    case "+": return a + b;
    case "-": return a - b;
    case "<<": return a << b;
    case ">>": return a >> b;
    case "<": return a < b ? 1 : 0;
    case ">": return a > b ? 1 : 0;
    case "<=": return a <= b ? 1 : 0;
    case ">=": return a >= b ? 1 : 0;
    case "==": return a === b ? 1 : 0;
    case "!=": return a !== b ? 1 : 0;
    case "&": return a & b;
    case "^": return a ^ b;
    case "|": return a | b;
    case "&&": return a && b ? 1 : 0;
    case "||": return a || b ? 1 : 0;
  }
  throw new Error("Operador desconhecido " + op);
}

export function parseNumber(text: string): number {
  const clean = text.replace(/[uUlL]+$/, "");
  if (/^0[xX]/.test(clean)) return parseInt(clean.slice(2), 16);
  if (/^0[bB]/.test(clean)) return parseInt(clean.slice(2), 2);
  if (/^0[0-7]+$/.test(clean)) return parseInt(clean, 8);
  if (/[.eE]/.test(clean) && !/^0[xX]/.test(clean)) return Number(clean.replace(/[fF]$/, ""));
  return parseInt(clean, 10);
}

export function charValue(text: string): number {
  const inner = text.slice(1, -1);
  if (inner.startsWith("\\")) {
    const map: Record<string, number> = { n: 10, t: 9, r: 13, "0": 0, "\\": 92, "'": 39, '"': 34 };
    if (inner[1] === "x") return parseInt(inner.slice(2), 16);
    return map[inner[1]!] ?? inner.charCodeAt(1);
  }
  return inner.charCodeAt(0);
}
