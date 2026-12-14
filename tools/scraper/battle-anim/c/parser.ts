/**
 * Parser de C (subset usado pelos decomps pret) sobre os tokens de preprocessor.ts. Gera uma AST tipada o
 * suficiente para o transpilador C -> TypeScript (transpile.ts): declarações, structs/unions/enums, typedefs,
 * funções, comandos e expressões. Construções desconhecidas no escopo global são puladas.
 */
import { charValue, parseNumber, type Token } from "./preprocessor.js";

export type CType =
  | { k: "void" }
  | { k: "int"; size: 1 | 2 | 4 | 8; signed: boolean; bool?: boolean }
  | { k: "float" }
  | { k: "ptr"; to: CType; const?: boolean }
  | { k: "array"; of: CType; len?: number; lenExpr?: Expr }
  | { k: "struct"; tag: string; union: boolean }
  | { k: "func"; ret: CType; params: CType[]; paramNames: (string | undefined)[]; variadic: boolean };

export interface Field {
  name: string;
  type: CType;
  bits?: number;
}

export interface StructDef {
  tag: string;
  union: boolean;
  fields: Field[];
}

export type Expr =
  | { k: "id"; name: string }
  | { k: "num"; value: number; text: string; unsigned?: boolean }
  | { k: "str"; value: string }
  | { k: "unary"; op: string; e: Expr }
  | { k: "postfix"; op: string; e: Expr }
  | { k: "binary"; op: string; a: Expr; b: Expr }
  | { k: "assign"; op: string; a: Expr; b: Expr }
  | { k: "cond"; c: Expr; a: Expr; b: Expr }
  | { k: "call"; fn: Expr; args: Expr[] }
  | { k: "index"; a: Expr; i: Expr }
  | { k: "member"; a: Expr; name: string; arrow: boolean }
  | { k: "cast"; type: CType; e: Expr }
  | { k: "sizeof"; type?: CType; e?: Expr }
  | { k: "comma"; list: Expr[] }
  | { k: "init"; items: InitItem[] }
  | { k: "compound"; type: CType; init: Expr }
  | { k: "stmtexpr"; body: Stmt[] };

export type Designator = { field: string } | { index: Expr; to?: Expr };

export interface InitItem {
  designators: Designator[];
  value: Expr;
}

export interface VarDecl {
  name: string;
  type: CType;
  init?: Expr;
  storage: { static?: boolean; extern?: boolean; typedef?: boolean };
  isConst?: boolean;
}

export type Stmt =
  | { k: "block"; body: Stmt[] }
  | { k: "expr"; e: Expr }
  | { k: "decl"; decls: VarDecl[] }
  | { k: "if"; c: Expr; then: Stmt; else?: Stmt }
  | { k: "while"; c: Expr; body: Stmt }
  | { k: "do"; body: Stmt; c: Expr }
  | { k: "for"; init?: Stmt; c?: Expr; step?: Expr; body: Stmt }
  | { k: "switch"; e: Expr; body: Stmt }
  | { k: "case"; e: Expr; to?: Expr }
  | { k: "default" }
  | { k: "break" }
  | { k: "continue" }
  | { k: "return"; e?: Expr }
  | { k: "goto"; label: string }
  | { k: "label"; label: string }
  | { k: "empty" };

export interface FunctionDef {
  name: string;
  type: Extract<CType, { k: "func" }>;
  params: string[];
  body: Stmt[];
  static: boolean;
  file: string;
}

export interface GlobalDecl extends VarDecl {
  file: string;
}

export interface TranslationUnit {
  functions: FunctionDef[];
  globals: GlobalDecl[];
  /** Protótipos e externs (nome -> tipo) vistos neste TU. */
  prototypes: Map<string, CType>;
}

export const T = {
  void: { k: "void" } as CType,
  u8: { k: "int", size: 1, signed: false } as CType,
  s8: { k: "int", size: 1, signed: true } as CType,
  u16: { k: "int", size: 2, signed: false } as CType,
  s16: { k: "int", size: 2, signed: true } as CType,
  u32: { k: "int", size: 4, signed: false } as CType,
  s32: { k: "int", size: 4, signed: true } as CType,
  u64: { k: "int", size: 8, signed: false } as CType,
  s64: { k: "int", size: 8, signed: true } as CType,
};

const STORAGE = new Set(["typedef", "extern", "static", "auto", "register", "inline", "__inline__", "__inline", "_Noreturn", "__extension__"]);
const QUALIFIERS = new Set(["const", "volatile", "restrict", "__restrict", "__volatile__", "__const"]);
const BASIC = new Set(["void", "char", "short", "int", "long", "signed", "unsigned", "float", "double", "_Bool", "__signed__"]);

function isKeyword(s: string): boolean {
  return BASIC.has(s) || QUALIFIERS.has(s) || STORAGE.has(s) || s === "struct" || s === "union" || s === "enum" || s === "__attribute__" || s === "sizeof";
}

export class ParseError extends Error {}

/** Estado compartilhado entre TUs: typedefs, structs, constantes de enum. */
export class CContext {
  readonly typedefs = new Map<string, CType>();
  readonly structs = new Map<string, StructDef>();
  readonly enumConstants = new Map<string, number>();
  readonly prototypes = new Map<string, CType>();
  private anonymous = 0;

  constructor() {
    const std: Record<string, CType> = {
      uint8_t: T.u8, int8_t: T.s8, uint16_t: T.u16, int16_t: T.s16, uint32_t: T.u32, int32_t: T.s32, uint64_t: T.u64, int64_t: T.s64,
      size_t: T.u32, ptrdiff_t: T.s32, uintptr_t: T.u32, intptr_t: T.s32, bool: { k: "int", size: 1, signed: false, bool: true }, _Bool: T.u8,
      va_list: { k: "ptr", to: T.void },
    };
    for (const [name, type] of Object.entries(std)) this.typedefs.set(name, type);
  }

  nextAnonymous(): string {
    return "__anon" + this.anonymous++;
  }
}

export class Parser {
  private pos = 0;
  private localTags: Map<string, string>[] = [];
  private static localCounter = 0;
  constructor(private readonly tokens: Token[], private readonly ctx: CContext) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }
  private text(offset = 0): string {
    return this.tokens[this.pos + offset]?.text ?? "";
  }
  private next(): Token {
    const t = this.tokens[this.pos++];
    if (!t) throw new ParseError("Fim inesperado");
    return t;
  }
  private accept(text: string): boolean {
    if (this.text() === text) {
      this.pos++;
      return true;
    }
    return false;
  }
  private expect(text: string): Token {
    const t = this.next();
    if (t.text !== text) throw new ParseError("Esperado '" + text + "' e veio '" + t.text + "' em " + t.file + ":" + t.line);
    return t;
  }
  private where(): string {
    const t = this.peek();
    return t ? t.file + ":" + t.line : "EOF";
  }

  private skipAttributes(): void {
    for (;;) {
      const t = this.text();
      if (t === "__attribute__" || t === "__attribute" || t === "asm" || t === "__asm__" || t === "__asm") {
        this.pos++;
        if (this.text() === "volatile" || this.text() === "__volatile__") this.pos++;
        this.skipBalanced();
      } else if (t === "__extension__" || t === "__restrict" || t === "restrict") this.pos++;
      else return;
    }
  }

  private skipBalanced(): void {
    const open = this.next().text;
    const close = open === "(" ? ")" : open === "{" ? "}" : "]";
    let depth = 1;
    while (depth > 0) {
      const t = this.next().text;
      if (t === open) depth++;
      else if (t === close) depth--;
    }
  }

  isTypeStart(offset = 0): boolean {
    const t = this.peek(offset);
    if (!t || t.kind !== "id") return false;
    const s = t.text;
    return BASIC.has(s) || QUALIFIERS.has(s) || STORAGE.has(s) || s === "struct" || s === "union" || s === "enum" || this.ctx.typedefs.has(s) || s === "__attribute__" || s === "__typeof__" || s === "typeof";
  }

  /** Especificadores de declaração: tipo base + armazenamento. */
  private parseSpecifiers(): { type: CType; storage: VarDecl["storage"]; isConst: boolean } {
    const storage: VarDecl["storage"] = {};
    let isConst = false;
    let base: CType | undefined;
    let signed: boolean | undefined;
    let size: number | undefined;
    let longs = 0;
    let sawInt = false;
    for (;;) {
      this.skipAttributes();
      const t = this.peek();
      if (!t || t.kind !== "id") break;
      const s = t.text;
      if (STORAGE.has(s)) {
        if (s === "typedef") storage.typedef = true;
        if (s === "extern") storage.extern = true;
        if (s === "static") storage.static = true;
        this.pos++;
      } else if (QUALIFIERS.has(s)) {
        if (s === "const" || s === "__const") isConst = true;
        this.pos++;
      } else if (s === "signed" || s === "__signed__") {
        signed = true;
        this.pos++;
      } else if (s === "unsigned") {
        signed = false;
        this.pos++;
      } else if (s === "char") {
        size = 1;
        this.pos++;
      } else if (s === "short") {
        size = 2;
        this.pos++;
      } else if (s === "int") {
        sawInt = true;
        this.pos++;
      } else if (s === "long") {
        longs++;
        this.pos++;
      } else if (s === "void") {
        base = T.void;
        this.pos++;
      } else if (s === "_Bool") {
        base = { k: "int", size: 1, signed: false, bool: true };
        this.pos++;
      } else if (s === "float" || s === "double") {
        base = { k: "float" };
        this.pos++;
      } else if (s === "struct" || s === "union") {
        base = this.parseStructSpecifier();
      } else if (s === "enum") {
        base = this.parseEnumSpecifier();
      } else if (s === "typeof" || s === "__typeof__") {
        this.pos++;
        this.skipBalanced();
        base = T.s32;
      } else if (this.ctx.typedefs.has(s) && base === undefined && size === undefined && signed === undefined && !sawInt && longs === 0) {
        // typedef só conta como tipo se ainda não houver tipo base (senão é o nome declarado)
        base = this.ctx.typedefs.get(s)!;
        this.pos++;
      } else break;
    }
    if (!base) {
      if (size === 1) base = { k: "int", size: 1, signed: signed ?? false };
      else if (size === 2) base = { k: "int", size: 2, signed: signed ?? true };
      else if (longs >= 2) base = { k: "int", size: 8, signed: signed ?? true };
      else if (sawInt || longs || signed !== undefined) base = { k: "int", size: 4, signed: signed ?? true };
      else throw new ParseError("Tipo esperado em " + this.where() + " ('" + this.text() + "')");
    }
    return { type: base, storage, isConst };
  }

  private parseStructSpecifier(): CType {
    const union = this.next().text === "union";
    this.skipAttributes();
    let tag: string;
    if (this.peek()?.kind === "id" && this.text() !== "{") tag = this.next().text;
    else tag = this.ctx.nextAnonymous();
    this.skipAttributes();
    if (this.localTags.length) {
      if (this.text() === "{") {
        const unique = tag + "$" + Parser.localCounter++;
        this.localTags[this.localTags.length - 1]!.set(tag, unique);
        tag = unique;
      } else {
        for (let i = this.localTags.length - 1; i >= 0; i--) {
          const found = this.localTags[i]!.get(tag);
          if (found) {
            tag = found;
            break;
          }
        }
      }
    }
    if (this.text() === "{") {
      this.pos++;
      const fields: Field[] = [];
      while (!this.accept("}")) {
        if (this.accept(";")) continue;
        const spec = this.parseSpecifiers();
        if (this.text() === ";") {
          // struct/union anônima embutida: campos promovidos
          this.pos++;
          if (spec.type.k === "struct") {
            const inner = this.ctx.structs.get(spec.type.tag);
            if (inner && spec.type.tag.startsWith("__anon")) fields.push({ name: "", type: spec.type });
          }
          continue;
        }
        for (;;) {
          let name = "";
          let type = spec.type;
          if (this.text() !== ":") {
            const d = this.parseDeclarator(spec.type);
            name = d.name ?? "";
            type = d.type;
          }
          let bits: number | undefined;
          if (this.accept(":")) bits = this.constInt(this.parseConditional());
          this.skipAttributes();
          fields.push({ name, type, bits });
          if (!this.accept(",")) break;
        }
        this.expect(";");
      }
      this.skipAttributes();
      this.ctx.structs.set(tag, { tag, union, fields });
    }
    return { k: "struct", tag, union };
  }

  private parseEnumSpecifier(): CType {
    this.next();
    this.skipAttributes();
    if (this.peek()?.kind === "id" && this.text() !== "{") this.next();
    if (this.accept("{")) {
      let value = 0;
      while (!this.accept("}")) {
        const name = this.next().text;
        if (this.accept("=")) value = this.constInt(this.parseConditional());
        this.ctx.enumConstants.set(name, value);
        value++;
        if (!this.accept(",")) {
          this.expect("}");
          break;
        }
      }
    }
    return T.s32;
  }

  /** Declarador (abstrato ou não). Retorna o tipo completo e o nome. */
  parseDeclarator(base: CType, abstract = false): { name?: string; type: CType; paramNames?: (string | undefined)[] } {
    this.skipAttributes();
    // ponteiros
    let pointers = 0;
    const ptrConst: boolean[] = [];
    while (this.text() === "*") {
      this.pos++;
      pointers++;
      let c = false;
      while (QUALIFIERS.has(this.text()) || this.text() === "__attribute__") {
        if (this.text() === "const") c = true;
        if (this.text() === "__attribute__") this.skipAttributes();
        else this.pos++;
      }
      ptrConst.push(c);
    }
    let type: CType = base;
    for (let i = 0; i < pointers; i++) type = { k: "ptr", to: type, const: ptrConst[i] };
    // núcleo: nome ou ( declarador )
    let name: string | undefined;
    let inner: { start: number; end: number } | undefined;
    if (this.text() === "(" && (this.text(1) === "*" || this.text(1) === "(" || this.text(1) === "__attribute__" || (this.peek(1)?.kind === "id" && !this.isTypeStart(1) && this.text(1) !== ")" && !abstract))) {
      // declarador entre parênteses (ex.: ponteiro de função): adia
      const start = this.pos + 1;
      this.skipBalanced();
      inner = { start, end: this.pos - 1 };
    } else if (this.peek()?.kind === "id" && !isKeyword(this.text())) {
      name = this.next().text;
    }
    this.skipAttributes();
    // sufixos
    const suffixes: ((t: CType) => CType)[] = [];
    let paramNames: (string | undefined)[] | undefined;
    for (;;) {
      if (this.text() === "[") {
        this.pos++;
        let lenExpr: Expr | undefined;
        if (this.text() !== "]") lenExpr = this.parseAssign();
        this.expect("]");
        const len = lenExpr ? this.tryConstInt(lenExpr) : undefined;
        suffixes.push((t) => ({ k: "array", of: t, len, lenExpr }));
      } else if (this.text() === "(") {
        this.pos++;
        const params: CType[] = [];
        const names: (string | undefined)[] = [];
        let variadic = false;
        if (!(this.text() === "void" && this.text(1) === ")")) {
          while (this.text() !== ")") {
            if (this.accept("...")) {
              variadic = true;
              break;
            }
            const spec = this.parseSpecifiers();
            const d = this.parseDeclarator(spec.type, true);
            let pt = d.type;
            if (pt.k === "array") pt = { k: "ptr", to: pt.of };
            if (pt.k === "func") pt = { k: "ptr", to: pt };
            params.push(pt);
            names.push(d.name);
            if (!this.accept(",")) break;
          }
        } else this.pos++;
        this.expect(")");
        if (!paramNames) paramNames = names;
        suffixes.push((t) => ({ k: "func", ret: t, params, paramNames: names, variadic }));
      } else break;
      this.skipAttributes();
    }
    for (let i = suffixes.length - 1; i >= 0; i--) type = suffixes[i]!(type);
    if (inner) {
      const save = this.pos;
      const saveTokens = this.tokens;
      this.pos = inner.start;
      const d = this.parseDeclaratorWithLimit(type, inner.end, abstract);
      this.pos = save;
      void saveTokens;
      return { name: d.name, type: d.type, paramNames: d.paramNames ?? paramNames };
    }
    return { name, type, paramNames };
  }

  private isNameContext(): boolean {
    // typedef reutilizado como nome de variável/campo: seguido por ; , = [ ) :
    const after = this.text(1);
    return after === ";" || after === "," || after === "=" || after === "[" || after === ")" || after === ":";
  }

  private parseDeclaratorWithLimit(base: CType, end: number, abstract: boolean) {
    const d = this.parseDeclarator(base, abstract);
    if (this.pos !== end) throw new ParseError("Declarador não consumido em " + this.where());
    return d;
  }

  private tryConstInt(e: Expr): number | undefined {
    try {
      return this.constInt(e);
    } catch {
      return undefined;
    }
  }

  constInt(e: Expr): number {
    const v = evalConstExpr(e, this.ctx);
    if (v === undefined) throw new ParseError("Expressão não constante em " + this.where());
    return v;
  }

  parseTypeName(): CType {
    const spec = this.parseSpecifiers();
    return this.parseDeclarator(spec.type, true).type;
  }

  // ---------- expressões ----------
  parseExpr(): Expr {
    const first = this.parseAssign();
    if (this.text() !== ",") return first;
    const list = [first];
    while (this.accept(",")) list.push(this.parseAssign());
    return { k: "comma", list };
  }

  parseAssign(): Expr {
    const left = this.parseConditional();
    const op = this.text();
    if (["=", "+=", "-=", "*=", "/=", "%=", "<<=", ">>=", "&=", "^=", "|="].includes(op)) {
      this.pos++;
      const right = this.parseAssign();
      return { k: "assign", op, a: left, b: right };
    }
    return left;
  }

  parseConditional(): Expr {
    const c = this.parseBinary(0);
    if (this.accept("?")) {
      const a = this.text() === ":" ? c : this.parseExpr();
      this.expect(":");
      const b = this.parseConditional();
      return { k: "cond", c, a, b };
    }
    return c;
  }

  private static LEVELS: string[][] = [["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!="], ["<", ">", "<=", ">="], ["<<", ">>"], ["+", "-"], ["*", "/", "%"]];

  private parseBinary(level: number): Expr {
    if (level >= Parser.LEVELS.length) return this.parseCastExpr();
    let left = this.parseBinary(level + 1);
    while (Parser.LEVELS[level]!.includes(this.text())) {
      const op = this.next().text;
      const right = this.parseBinary(level + 1);
      left = { k: "binary", op, a: left, b: right };
    }
    return left;
  }

  private parseCastExpr(): Expr {
    if (this.text() === "(" && this.isTypeStart(1)) {
      const save = this.pos;
      this.pos++;
      const type = this.parseTypeName();
      this.expect(")");
      if (this.text() === "{") {
        const init = this.parseInitializer();
        return this.parsePostfixOps({ k: "compound", type, init });
      }
      const e = this.parseCastExpr();
      void save;
      return { k: "cast", type, e };
    }
    return this.parseUnary();
  }

  private parseUnary(): Expr {
    const op = this.text();
    if (op === "++" || op === "--") {
      this.pos++;
      return { k: "unary", op, e: this.parseUnary() };
    }
    if (["-", "+", "!", "~", "*", "&"].includes(op)) {
      this.pos++;
      return { k: "unary", op, e: this.parseCastExpr() };
    }
    if (op === "sizeof") {
      this.pos++;
      if (this.text() === "(" && this.isTypeStart(1)) {
        this.pos++;
        const type = this.parseTypeName();
        this.expect(")");
        return { k: "sizeof", type };
      }
      return { k: "sizeof", e: this.parseUnary() };
    }
    if (op === "_Alignof" || op === "__alignof__") {
      this.pos++;
      this.skipBalanced();
      return { k: "num", value: 4, text: "4" };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    return this.parsePostfixOps(this.parsePrimary());
  }

  private parsePostfixOps(start: Expr): Expr {
    let e = start;
    for (;;) {
      const op = this.text();
      if (op === "[") {
        this.pos++;
        const i = this.parseExpr();
        this.expect("]");
        e = { k: "index", a: e, i };
      } else if (op === "(") {
        this.pos++;
        const args: Expr[] = [];
        while (this.text() !== ")") {
          args.push(this.parseAssign());
          if (!this.accept(",")) break;
        }
        this.expect(")");
        e = { k: "call", fn: e, args };
      } else if (op === "." || op === "->") {
        this.pos++;
        e = { k: "member", a: e, name: this.next().text, arrow: op === "->" };
      } else if (op === "++" || op === "--") {
        this.pos++;
        e = { k: "postfix", op, e };
      } else return e;
    }
  }

  private parsePrimary(): Expr {
    const t = this.next();
    if (t.kind === "num") {
      const value = parseNumber(t.text);
      return { k: "num", value, text: t.text, unsigned: /[uU]/.test(t.text) };
    }
    if (t.kind === "char") return { k: "num", value: charValue(t.text), text: t.text };
    if (t.kind === "str") {
      let value = JSON.parse(t.text.replace(/\\x([0-9a-fA-F]{2})/g, "\\u00$1")) as string;
      while (this.peek()?.kind === "str") value += JSON.parse(this.next().text) as string;
      return { k: "str", value };
    }
    if (t.text === "(") {
      if (this.text() === "{") {
        const block = this.parseBlock();
        this.expect(")");
        return { k: "stmtexpr", body: block };
      }
      const e = this.parseExpr();
      this.expect(")");
      return e;
    }
    if (t.kind === "id") {
      if (t.text === "__builtin_offsetof" || t.text === "offsetof") {
        this.skipBalanced();
        return { k: "num", value: 0, text: "0" };
      }
      return { k: "id", name: t.text };
    }
    throw new ParseError("Expressão inesperada '" + t.text + "' em " + t.file + ":" + t.line);
  }

  parseInitializer(): Expr {
    if (this.text() !== "{") return this.parseAssign();
    this.pos++;
    const items: InitItem[] = [];
    while (!this.accept("}")) {
      const designators: Designator[] = [];
      for (;;) {
        if (this.text() === "." && this.peek(1)?.kind === "id") {
          this.pos++;
          designators.push({ field: this.next().text });
        } else if (this.text() === "[") {
          this.pos++;
          const index = this.parseConditional();
          let to: Expr | undefined;
          if (this.accept("...")) to = this.parseConditional();
          this.expect("]");
          designators.push({ index, to });
        } else break;
      }
      if (designators.length) this.expect("=");
      const value = this.parseInitializer();
      items.push({ designators, value });
      if (!this.accept(",")) {
        this.expect("}");
        break;
      }
    }
    return { k: "init", items };
  }

  // ---------- comandos ----------
  parseBlock(): Stmt[] {
    this.expect("{");
    const body: Stmt[] = [];
    this.localTags.push(new Map());
    try {
      while (!this.accept("}")) body.push(this.parseStatement());
    } finally {
      this.localTags.pop();
    }
    return body;
  }

  parseStatement(): Stmt {
    const t = this.text();
    if (t === "{") return { k: "block", body: this.parseBlock() };
    if (t === ";") {
      this.pos++;
      return { k: "empty" };
    }
    if (t === "if") {
      this.pos++;
      this.expect("(");
      const c = this.parseExpr();
      this.expect(")");
      const then = this.parseStatement();
      if (this.accept("else")) return { k: "if", c, then, else: this.parseStatement() };
      return { k: "if", c, then };
    }
    if (t === "while") {
      this.pos++;
      this.expect("(");
      const c = this.parseExpr();
      this.expect(")");
      return { k: "while", c, body: this.parseStatement() };
    }
    if (t === "do") {
      this.pos++;
      const body = this.parseStatement();
      this.expect("while");
      this.expect("(");
      const c = this.parseExpr();
      this.expect(")");
      this.expect(";");
      return { k: "do", body, c };
    }
    if (t === "for") {
      this.pos++;
      this.expect("(");
      let init: Stmt | undefined;
      if (this.text() !== ";") {
        if (this.isTypeStart() && !this.isExpressionStatementStart()) init = this.parseDeclStatement();
        else {
          init = { k: "expr", e: this.parseExpr() };
          this.expect(";");
        }
      } else this.pos++;
      const c = this.text() !== ";" ? this.parseExpr() : undefined;
      this.expect(";");
      const step = this.text() !== ")" ? this.parseExpr() : undefined;
      this.expect(")");
      return { k: "for", init, c, step, body: this.parseStatement() };
    }
    if (t === "switch") {
      this.pos++;
      this.expect("(");
      const e = this.parseExpr();
      this.expect(")");
      return { k: "switch", e, body: this.parseStatement() };
    }
    if (t === "case") {
      this.pos++;
      const e = this.parseConditional();
      let to: Expr | undefined;
      if (this.accept("...")) to = this.parseConditional();
      this.expect(":");
      return { k: "case", e, to };
    }
    if (t === "default" && this.text(1) === ":") {
      this.pos += 2;
      return { k: "default" };
    }
    if (t === "break") {
      this.pos++;
      this.expect(";");
      return { k: "break" };
    }
    if (t === "continue") {
      this.pos++;
      this.expect(";");
      return { k: "continue" };
    }
    if (t === "return") {
      this.pos++;
      if (this.accept(";")) return { k: "return" };
      const e = this.parseExpr();
      this.expect(";");
      return { k: "return", e };
    }
    if (t === "goto") {
      this.pos++;
      const label = this.next().text;
      this.expect(";");
      return { k: "goto", label };
    }
    if (t === "asm" || t === "__asm__" || t === "__asm") {
      this.skipAttributes();
      this.accept(";");
      return { k: "empty" };
    }
    if (this.peek()?.kind === "id" && this.text(1) === ":" && !this.isTypeStart()) {
      const label = this.next().text;
      this.pos++;
      return { k: "label", label };
    }
    if (this.isTypeStart() && !this.isExpressionStatementStart()) return this.parseDeclStatement();
    const e = this.parseExpr();
    this.expect(";");
    return { k: "expr", e };
  }

  private isExpressionStatementStart(): boolean {
    // typedef usado como variável (raro): "x = ..." onde x é typedef
    const t = this.peek();
    if (!t || !this.ctx.typedefs.has(t.text)) return false;
    const after = this.text(1);
    // "u8 (*ptr)[4][0x800]" (BattleLoadSubstituteOrMonSpriteGfx no FRLG) é declarador, não chamada
    if (after === "(" && this.text(2) === "*") return false;
    return after === "=" || after === "(" || after === "." || after === "->" || after === "[" || after === "++";
  }

  private parseDeclStatement(): Stmt {
    const spec = this.parseSpecifiers();
    const decls: VarDecl[] = [];
    if (this.accept(";")) return { k: "decl", decls };
    for (;;) {
      const d = this.parseDeclarator(spec.type);
      this.skipAttributes();
      let init: Expr | undefined;
      if (this.accept("=")) init = this.parseInitializer();
      if (spec.storage.typedef && d.name) this.ctx.typedefs.set(d.name, d.type);
      else if (d.name) decls.push({ name: d.name, type: this.completeArray(d.type, init), init, storage: spec.storage });
      if (!this.accept(",")) break;
    }
    this.expect(";");
    return { k: "decl", decls };
  }

  private completeArray(type: CType, init: Expr | undefined): CType {
    if (type.k === "array" && type.len === undefined && init) {
      if (init.k === "init") {
        let count = 0;
        let index = 0;
        for (const item of init.items) {
          const d = item.designators[0];
          if (d && "index" in d) index = this.tryConstInt(d.to ?? d.index) ?? index;
          index++;
          count = Math.max(count, index);
        }
        return { ...type, len: count };
      }
      if (init.k === "str") return { ...type, len: init.value.length + 1 };
    }
    return type;
  }

  // ---------- nível global ----------
  parseTranslationUnit(file: string, onError?: (message: string) => void): TranslationUnit {
    const unit: TranslationUnit = { functions: [], globals: [], prototypes: new Map() };
    while (this.pos < this.tokens.length) {
      const start = this.pos;
      const startToken = this.peek()!;
      try {
        this.parseExternalDeclaration(unit, file);
      } catch (error) {
        if (!(error instanceof ParseError)) throw error;
        if (startToken.file === file || process.env.ALLERR) onError?.((error as Error).message);
        this.pos = start;
        this.recover();
      }
    }
    return unit;
  }

  private recover(): void {
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const t = this.next().text;
      if (t === "{" || t === "(" || t === "[") depth++;
      else if (t === "}" || t === ")" || t === "]") {
        depth--;
        if (depth <= 0 && t === "}") {
          this.accept(";");
          return;
        }
      } else if (t === ";" && depth <= 0) return;
    }
  }

  private parseExternalDeclaration(unit: TranslationUnit, file: string): void {
    if (this.accept(";")) return;
    if (this.text() === "asm" || this.text() === "__asm__") {
      this.skipAttributes();
      this.accept(";");
      return;
    }
    if (this.text() === "_Static_assert" || this.text() === "static_assert") {
      this.pos++;
      this.skipBalanced();
      this.accept(";");
      return;
    }
    const declFile = file;
    const spec = this.parseSpecifiers();
    if (this.accept(";")) return;
    for (;;) {
      const d = this.parseDeclarator(spec.type);
      this.skipAttributes();
      if (d.type.k === "func" && this.text() === "{") {
        if (!d.name) throw new ParseError("Função sem nome");
        const params = (d.type.paramNames ?? []).map((name, i) => name ?? "_p" + i);
        this.ctx.prototypes.set(d.name, d.type);
        unit.prototypes.set(d.name, d.type);
        const body = this.parseBlock();
        unit.functions.push({ name: d.name, type: d.type, params, body, static: !!spec.storage.static, file: declFile });
        return;
      }
      let init: Expr | undefined;
      if (this.accept("=")) init = this.parseInitializer();
      if (spec.storage.typedef) {
        if (d.name) this.ctx.typedefs.set(d.name, d.type);
      } else if (d.name) {
        const type = this.completeArray(d.type, init);
        if (type.k === "func") {
          this.ctx.prototypes.set(d.name, type);
          unit.prototypes.set(d.name, type);
        } else if (spec.storage.extern && !init) {
          if (!this.ctx.prototypes.has(d.name) || type.k !== "array" || type.len !== undefined) this.ctx.prototypes.set(d.name, type);
          unit.prototypes.set(d.name, type);
        } else {
          const topConst = type.k === "ptr" ? !!type.const : type.k === "array" && type.of.k === "ptr" ? !!type.of.const || spec.isConst : spec.isConst;
          unit.globals.push({ name: d.name, type, init, storage: spec.storage, file: declFile, isConst: topConst });
          this.ctx.prototypes.set(d.name, type);
          unit.prototypes.set(d.name, type);
        }
      }
      if (!this.accept(",")) break;
    }
    this.expect(";");
  }
}

/** Avalia expressões constantes da AST (enums, sizeof simples, casts inteiros). */
export function evalConstExpr(e: Expr, ctx: CContext): number | undefined {
  switch (e.k) {
    case "num":
      return e.value;
    case "id":
      return ctx.enumConstants.get(e.name);
    case "unary": {
      const v = evalConstExpr(e.e, ctx);
      if (v === undefined) return undefined;
      if (e.op === "-") return -v;
      if (e.op === "+") return v;
      if (e.op === "~") return ~v;
      if (e.op === "!") return v ? 0 : 1;
      return undefined;
    }
    case "binary": {
      const a = evalConstExpr(e.a, ctx);
      const b = evalConstExpr(e.b, ctx);
      if (a === undefined || b === undefined) return undefined;
      switch (e.op) {
        case "*": return Math.imul(a, b);
        case "/": return b ? Math.trunc(a / b) : undefined;
        case "%": return b ? a % b : undefined;
        case "+": return a + b;
        case "-": return a - b;
        case "<<": return a << b;
        case ">>": return a >> b;
        case "<": return +(a < b);
        case ">": return +(a > b);
        case "<=": return +(a <= b);
        case ">=": return +(a >= b);
        case "==": return +(a === b);
        case "!=": return +(a !== b);
        case "&": return a & b;
        case "^": return a ^ b;
        case "|": return a | b;
        case "&&": return +(!!a && !!b);
        case "||": return +(!!a || !!b);
      }
      return undefined;
    }
    case "cond": {
      const c = evalConstExpr(e.c, ctx);
      if (c === undefined) return undefined;
      return evalConstExpr(c ? e.a : e.b, ctx);
    }
    case "cast": {
      const v = evalConstExpr(e.e, ctx);
      if (v === undefined) return undefined;
      return e.type.k === "int" ? wrapInt(v, e.type.size, e.type.signed) : v;
    }
    case "sizeof":
      try {
        if (e.type) return sizeOf(e.type, ctx);
      } catch {
        return undefined;
      }
      return undefined;
    case "comma":
      return evalConstExpr(e.list[e.list.length - 1]!, ctx);
  }
  return undefined;
}

export function wrapInt(v: number, size: number, signed: boolean): number {
  if (size === 1) return signed ? (v << 24) >> 24 : v & 0xff;
  if (size === 2) return signed ? (v << 16) >> 16 : v & 0xffff;
  if (size === 4) return signed ? v | 0 : v >>> 0;
  return v;
}

export function alignOf(type: CType, ctx: CContext): number {
  switch (type.k) {
    case "int": return Math.min(type.size, 4);
    case "ptr": case "float": case "func": return 4;
    case "array": return alignOf(type.of, ctx);
    case "struct": {
      const def = ctx.structs.get(type.tag);
      if (!def) return 4;
      // agbcc (STRUCTURE_SIZE_BOUNDARY 32 em gcc/config/arm/thumb.h): toda struct/union alinha e
      // arredonda o tamanho para 4 bytes; ex.: union AffineAnimCmd ocupa 8 bytes (data[7] << 3)
      return Math.max(4, ...def.fields.map((f) => alignOf(f.type, ctx)));
    }
    default: return 1;
  }
}

export interface FieldLayout {
  field: Field;
  /** Deslocamento em bits a partir do início da struct. */
  bitOffset: number;
}

/** Layout de struct no GCC ARM (AAPCS): bitfields não atravessam a fronteira do tipo declarado. */
export function structLayout(def: StructDef, ctx: CContext): { size: number; offsets: Map<string, number>; fields: FieldLayout[] } {
  const offsets = new Map<string, number>();
  const fields: FieldLayout[] = [];
  let bit = 0;
  let size = 0;
  for (const field of def.fields) {
    const fsize = sizeOf(field.type, ctx);
    const falign = alignOf(field.type, ctx);
    if (def.union) {
      offsets.set(field.name, 0);
      fields.push({ field, bitOffset: 0 });
      size = Math.max(size, fsize);
      continue;
    }
    if (field.bits !== undefined) {
      const container = fsize * 8;
      if (field.bits === 0) {
        bit = Math.ceil(bit / container) * container;
        continue;
      }
      if (Math.floor(bit / container) !== Math.floor((bit + field.bits - 1) / container)) bit = Math.ceil(bit / container) * container;
      offsets.set(field.name, Math.floor(bit / container) * fsize);
      fields.push({ field, bitOffset: bit });
      bit += field.bits;
      continue;
    }
    const byte = Math.ceil(Math.ceil(bit / 8) / falign) * falign;
    offsets.set(field.name, byte);
    fields.push({ field, bitOffset: byte * 8 });
    bit = (byte + fsize) * 8;
  }
  if (!def.union) size = Math.ceil(bit / 8);
  const align = alignOf({ k: "struct", tag: def.tag, union: def.union }, ctx);
  return { size: Math.ceil(size / align) * align, offsets, fields };
}

export function sizeOf(type: CType, ctx: CContext): number {
  switch (type.k) {
    case "int": return type.size;
    case "ptr": case "func": return 4;
    case "float": return 4;
    case "void": return 1;
    case "array": return (type.len ?? 0) * sizeOf(type.of, ctx);
    case "struct": {
      const def = ctx.structs.get(type.tag);
      if (!def) throw new Error("struct desconhecida " + type.tag);
      return structLayout(def, ctx).size;
    }
  }
}
