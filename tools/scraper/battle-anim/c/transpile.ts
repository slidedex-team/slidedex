/**
 * Transpilador C -> TypeScript dos arquivos de animação de batalha dos decomps (src/battle_anim*.c). Gera um
 * módulo "fábrica": export default function create(R) { ... } com todas as funções e dados dos arquivos, onde R é
 * o runtime GBA (src/modules/battle-anim/runtime). Cada chamada de create() devolve um estado novo (variáveis
 * EWRAM zeradas), então cada animação roda isolada.
 *
 * Convenções de representação (iguais às do runtime):
 *  - inteiros: number, truncados no tamanho/sinal do destino a cada atribuição (como o C faz);
 *  - ponteiro para struct/union: a própria referência do objeto (elementos de arrays de structs guardam $arr/$i);
 *  - ponteiro para escalar/ponteiro: R.Ptr { a: array, o: offset } (imutável);
 *  - ponteiro de função: a função JS;
 *  - arrays de escalares: TypedArray do tamanho certo (permite "views" de struct sobre os bytes).
 */
import {
  CContext,
  T,
  evalConstExpr,
  sizeOf,
  structLayout,
  type CType,
  type Expr,
  type FunctionDef,
  type GlobalDecl,
  type InitItem,
  type Stmt,
  type StructDef,
  type TranslationUnit,
} from "./parser.js";

type FuncType = Extract<CType, { k: "func" }>;

interface Sym {
  kind: "local" | "global" | "func" | "ext";
  type: CType;
  js: string;
  boxed?: boolean;
  mutable?: boolean;
}

interface Val {
  code: string;
  type: CType;
  /** literal inteiro conhecido */
  constant?: number;
  /** array visto como ponteiro para memória plana (*p com p ponteiro para array, ex.: u8 (*ptr)[4][0x800]) */
  flat?: boolean;
}

interface LValue {
  type: CType;
  bits?: number;
  bitSigned?: boolean;
  get: string;
  set: (value: string) => string;
  /** prefixo com temporários a avaliar antes (código + vírgula) */
  pre?: string;
}

const RESERVED = new Set([
  "arguments", "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum", "eval", "export",
  "extends", "false", "finally", "for", "function", "if", "implements", "import", "in", "instanceof", "interface", "let", "new", "null", "package",
  "private", "protected", "public", "return", "static", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with",
  "yield", "R", "undefined", "NaN", "Infinity", "Object", "Array", "Math", "Number", "String", "Symbol", "Map", "Set", "Error",
]);

export interface TranspileResult {
  code: string;
  /** símbolos externos usados (precisam existir no runtime R) */
  externals: Map<string, CType>;
  functions: string[];
  data: string[];
  warnings: string[];
}

const isInt = (t: CType): t is Extract<CType, { k: "int" }> => t.k === "int";
const isPtr = (t: CType): t is Extract<CType, { k: "ptr" }> => t.k === "ptr";
const isStructLike = (t: CType) => t.k === "struct";
const isScalar = (t: CType) => t.k === "int" || t.k === "float";

function decayType(t: CType): CType {
  if (t.k === "array") return { k: "ptr", to: t.of };
  if (t.k === "func") return { k: "ptr", to: t };
  return t;
}

function typedArrayName(t: CType): string | null {
  if (t.k !== "int") return null;
  if (t.size === 1) return t.signed ? "Int8Array" : "Uint8Array";
  if (t.size === 2) return t.signed ? "Int16Array" : "Uint16Array";
  if (t.size === 4) return t.signed ? "Int32Array" : "Uint32Array";
  return null;
}

/** Descritor do tipo apontado (usado por casts de ponteiro e intToPtr no runtime). */
function elemKind(t: CType): string {
  if (t.k === "int") return (t.signed ? "s" : "u") + t.size * 8;
  if (t.k === "struct") return "struct:" + t.tag;
  if (t.k === "ptr") return "ptr";
  if (t.k === "func") return "func";
  return "void";
}

export class Transpiler {
  private readonly globals = new Map<string, Sym>();
  /** símbolos estáticos por arquivo: arquivo -> nome C -> símbolo */
  private readonly statics = new Map<string, Map<string, Sym>>();
  readonly externals = new Map<string, CType>();
  private readonly warnings: string[] = [];
  private readonly usedStructFactories = new Set<string>();
  private readonly usedLayouts = new Set<string>();
  private readonly hoisted: string[] = [];

  // estado por função
  private scopes: Map<string, Sym>[] = [];
  private file = "";
  private currentFunc: FunctionDef | null = null;
  private temps = 0;
  private maxTemps = 0;
  private localNames = new Set<string>();

  constructor(private readonly ctx: CContext, private readonly units: TranslationUnit[]) {}

  // ---------------- símbolos ----------------
  private collectSymbols(): { funcs: FunctionDef[]; vars: GlobalDecl[] } {
    const funcs: FunctionDef[] = [];
    const vars: GlobalDecl[] = [];
    const count = new Map<string, number>();
    const seenFunc = new Set<string>();
    for (const unit of this.units) {
      for (const f of unit.functions) {
        const key = (f.static ? f.file + "::" : "") + f.name;
        if (seenFunc.has(key)) continue;
        seenFunc.add(key);
        funcs.push(f);
        count.set(f.name, (count.get(f.name) ?? 0) + 1);
      }
      for (const g of unit.globals) {
        const key = (g.storage.static ? g.file + "::" : "") + g.name;
        if (seenFunc.has(key)) {
          // definição provisória ("const T x[];" em sprite.c) seguida da definição com inicializador
          const at = vars.findIndex((v) => (v.storage.static ? v.file + "::" : "") + v.name === key);
          if (at >= 0 && !vars[at]!.init && g.init) vars[at] = g;
          continue;
        }
        seenFunc.add(key);
        vars.push(g);
        count.set(g.name, (count.get(g.name) ?? 0) + 1);
      }
    }
    const tag = (file: string) => file.replace(/^.*\//, "").replace(/\.[ch]$/, "").replace(/^battle_anim_?/, "").replace(/\W/g, "_") || "main";
    const jsName = (name: string, isStatic: boolean, file: string) => {
      let js = (count.get(name) ?? 0) > 1 && isStatic ? name + "$" + tag(file) : name;
      if (RESERVED.has(js)) js = js + "$";
      return js;
    };
    for (const f of funcs) {
      const sym: Sym = { kind: "func", type: f.type, js: jsName(f.name, f.static, f.file) };
      if (f.static) this.fileStatics(f.file).set(f.name, sym);
      else this.globals.set(f.name, sym);
    }
    for (const g of vars) {
      const isConst = !!g.isConst;
      const sym: Sym = { kind: "global", type: g.type, js: jsName(g.name, !!g.storage.static, g.file), mutable: !isConst };
      if (g.storage.static) this.fileStatics(g.file).set(g.name, sym);
      else this.globals.set(g.name, sym);
    }
    return { funcs, vars };
  }

  private fileStatics(file: string): Map<string, Sym> {
    let map = this.statics.get(file);
    if (!map) {
      map = new Map();
      this.statics.set(file, map);
    }
    return map;
  }

  private lookup(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const s = this.scopes[i]!.get(name);
      if (s) return s;
    }
    const st = this.statics.get(this.file)?.get(name);
    if (st) return st;
    const g = this.globals.get(name);
    if (g) return g;
    return undefined;
  }

  // ---------------- tipos ----------------
  private structDef(tag: string): StructDef {
    const def = this.ctx.structs.get(tag);
    if (!def) throw new Error("struct desconhecida: " + tag);
    return def;
  }

  /** Procura campo (inclusive em membros anônimos); devolve caminho JS. */
  private findField(tag: string, name: string): { path: string[]; type: CType; bits?: number } | undefined {
    const def = this.structDef(tag);
    for (const f of def.fields) {
      if (f.name === name) return { path: [name], type: f.type, bits: f.bits };
      if (f.name === "" && f.type.k === "struct") {
        const inner = this.findField(f.type.tag, name);
        if (inner) return inner;
      }
    }
    return undefined;
  }

  private sizeOf(t: CType): number {
    return sizeOf(t, this.ctx);
  }

  // ---------------- conversões ----------------
  /** Converte o valor v para o tipo t (truncamento de inteiros, decaimento de arrays, int<->ponteiro). */
  private convert(v: Val, t: CType): string {
    if (t.k === "int") {
      if (isPtr(v.type) || v.type.k === "array" || v.type.k === "func") return "R.ptrToInt(" + this.decay(v).code + ")";
      if (t.bool) return "(" + v.code + " ? 1 : 0)";
      if (v.constant !== undefined) return String(wrapConst(v.constant, t.size, t.signed));
      if (v.type.k === "int" && fitsIn(v.type, t)) return v.code;
      return wrapCode(v.code, t.size, t.signed);
    }
    if (t.k === "ptr") {
      if (v.constant === 0) return "null";
      if (v.type.k === "int") return "R.intToPtr(" + v.code + ", " + JSON.stringify(elemKind(t.to)) + ")";
      const d = this.decay(v);
      return this.castPointer(d, t);
    }
    if (t.k === "float") return v.code;
    return v.code;
  }

  private castPointer(v: Val, t: Extract<CType, { k: "ptr" }>): string {
    const from = v.type.k === "ptr" ? v.type.to : T.void;
    const to = t.to;
    if (to.k === "struct" && from.k !== "struct" && from.k !== "void" && from.k !== "func") {
      this.usedLayouts.add(to.tag);
      return "R.view(" + v.code + ", $layout_" + safe(to.tag) + ")";
    }
    if ((to.k === "int" && from.k === "int" && (to.size !== from.size || to.signed !== from.signed)) || (to.k === "int" && from.k === "void")) {
      return "R.pcast(" + v.code + ", " + JSON.stringify(elemKind(to)) + ")";
    }
    if (to.k === "struct" && from.k === "void") {
      // void * de AllocZeroed (bytes) vira view com o layout; void * que já guarda um objeto passa direto
      this.usedLayouts.add(to.tag);
      return "R.vobj(" + v.code + ", $layout_" + safe(to.tag) + ")";
    }
    return v.code;
  }

  /** Decaimento array -> ponteiro / função -> ponteiro. */
  private decay(v: Val): Val {
    if (v.type.k === "array" && v.flat) return { code: v.code, type: { k: "ptr", to: v.type.of } };
    if (v.type.k === "array") {
      const of = v.type.of;
      if (of.k === "struct") return { code: "R.first(" + v.code + ")", type: { k: "ptr", to: of } };
      return { code: "R.ptr(" + v.code + ", 0)", type: { k: "ptr", to: of } };
    }
    if (v.type.k === "func") return { code: v.code, type: { k: "ptr", to: v.type } };
    return v;
  }

  // ---------------- expressões ----------------
  private newTemp(): string {
    const name = "$t" + this.temps++;
    this.maxTemps = Math.max(this.maxTemps, this.temps);
    return name;
  }

  private hasSideEffects(e: Expr): boolean {
    switch (e.k) {
      case "assign": case "call": case "postfix": case "stmtexpr": return true;
      case "unary": return e.op === "++" || e.op === "--" || this.hasSideEffects(e.e);
      case "binary": return this.hasSideEffects(e.a) || this.hasSideEffects(e.b);
      case "index": return this.hasSideEffects(e.a) || this.hasSideEffects(e.i);
      case "member": return this.hasSideEffects(e.a);
      case "cast": return this.hasSideEffects(e.e);
      case "cond": return this.hasSideEffects(e.c) || this.hasSideEffects(e.a) || this.hasSideEffects(e.b);
      case "comma": return e.list.some((x) => this.hasSideEffects(x));
      default: return false;
    }
  }

  /** Avalia uma subexpressão uma vez só se tiver efeitos colaterais (para lvalues compostos). */
  private once(code: string, e: Expr, pre: string[]): string {
    if (!this.hasSideEffects(e)) return code;
    const t = this.newTemp();
    pre.push(t + " = " + code);
    return t;
  }

  typeOf(e: Expr): CType {
    return this.expr(e).type;
  }

  expr(e: Expr): Val {
    switch (e.k) {
      case "num": {
        if (/[.eE]/.test(e.text) && !/^0[xX]/.test(e.text)) return { code: String(e.value), type: { k: "float" }, constant: e.value };
        const unsigned = e.unsigned || e.value > 0x7fffffff;
        const value = e.value;
        const code = /^0[xX]/.test(e.text) ? "0x" + value.toString(16) : String(value);
        return { code, type: unsigned ? T.u32 : T.s32, constant: value };
      }
      case "str":
        return { code: "R.str(" + JSON.stringify(e.value) + ")", type: { k: "ptr", to: T.u8 } };
      case "id":
        return this.identifier(e.name);
      case "unary":
        return this.unary(e.op, e.e);
      case "postfix":
        return this.incdec(e.e, e.op, true, false);
      case "binary":
        return this.binary(e.op, e.a, e.b);
      case "assign":
        return this.assign(e.op, e.a, e.b, false);
      case "cond": {
        const a = this.expr(e.a);
        const b = this.expr(e.b);
        let type = a.type;
        if (isInt(a.type) && isInt(b.type)) type = arith(a.type, b.type);
        else if (a.constant === 0 && b.type.k !== "int") type = b.type;
        const ac = b.type.k === "ptr" && a.constant === 0 ? "null" : type.k === "ptr" ? this.decay(a).code : a.code;
        const bc = a.type.k === "ptr" && b.constant === 0 ? "null" : type.k === "ptr" ? this.decay(b).code : b.code;
        return { code: "(" + this.cond(e.c) + " ? " + ac + " : " + bc + ")", type };
      }
      case "call":
        return this.call(e.fn, e.args);
      case "index":
        return this.index(e.a, e.i);
      case "member": {
        const obj = this.expr(e.a);
        let st = obj.type;
        if (e.arrow) st = st.k === "ptr" ? st.to : st.k === "array" ? st.of : st;
        if (st.k !== "struct") throw new Error("Acesso a membro '" + e.name + "' em não-struct em " + this.where());
        const f = this.findField(st.tag, e.name);
        if (!f) throw new Error("Campo inexistente " + st.tag + "." + e.name + " em " + this.where());
        let base = obj.code;
        if (e.arrow && obj.type.k === "array") base = "R.first(" + base + ")";
        return { code: base + "." + f.path.join("."), type: f.type };
      }
      case "cast": {
        const v = this.expr(e.e);
        const t = e.type;
        if (t.k === "void") return { code: "void " + v.code, type: T.void };
        if (t.k === "int") {
          if (v.constant !== undefined) {
            const c = wrapConst(v.constant, t.size, t.signed);
            return { code: String(c), type: t, constant: c };
          }
          return { code: this.convert(v, t), type: t };
        }
        if (t.k === "ptr") return { code: this.convert(v, t), type: t, constant: v.constant === 0 ? 0 : undefined };
        return { code: v.code, type: t };
      }
      case "sizeof": {
        const t = e.type ?? this.expr(e.e!).type;
        const n = this.sizeOf(t);
        return { code: String(n), type: T.u32, constant: n };
      }
      case "comma": {
        const parts = e.list.map((x, i) => (i < e.list.length - 1 ? this.stmtExprCode(x) : this.expr(x).code));
        const last = this.expr(e.list[e.list.length - 1]!);
        return { code: "(" + parts.join(", ") + ")", type: last.type };
      }
      case "init":
        throw new Error("Lista de inicialização fora de declaração em " + this.where());
      case "compound": {
        return { code: this.initValue(e.type, e.init), type: e.type };
      }
      case "stmtexpr": {
        const body = e.body.slice();
        const last = body.pop();
        const lines = body.map((s) => this.stmt(s, 1)).join("\n");
        let ret = "";
        let type: CType = T.void;
        if (last && last.k === "expr") {
          const v = this.expr(last.e);
          type = v.type;
          ret = "return " + v.code + ";";
        } else if (last) ret = this.stmt(last, 1);
        return { code: "(() => {\n" + lines + "\n" + ret + "\n})()", type };
      }
    }
  }

  private where(): string {
    return (this.currentFunc ? this.currentFunc.name + " (" + this.currentFunc.file + ")" : this.file) || "?";
  }

  private identifier(name: string): Val {
    const sym = this.lookup(name);
    if (sym) {
      const code = sym.boxed ? sym.js + "[0]" : sym.js;
      return { code, type: sym.type };
    }
    const enumValue = this.ctx.enumConstants.get(name);
    if (enumValue !== undefined) return { code: String(enumValue), type: T.s32, constant: enumValue };
    const proto = this.ctx.prototypes.get(name);
    if (!proto) this.warnings.push("Identificador sem tipo conhecido: " + name + " em " + this.where());
    const type = proto ?? T.s32;
    this.externals.set(name, type);
    return { code: "R." + name, type };
  }

  private unary(op: string, operand: Expr): Val {
    if (op === "++" || op === "--") return this.incdec(operand, op, false, false);
    if (op === "&") return this.addressOf(operand);
    if (op === "*") {
      const v = this.expr(operand);
      const pt = decayType(v.type);
      if (pt.k !== "ptr") throw new Error("Deref de não-ponteiro em " + this.where());
      const to = pt.to;
      if (to.k === "func") return { code: v.code, type: to };
      if (to.k === "array" && v.type.k === "ptr") return { code: v.code, type: to, flat: true };
      if (v.type.k === "array") return this.index(operand, { k: "num", value: 0, text: "0" });
      if (to.k === "struct") return { code: "R.obj(" + v.code + ")", type: to };
      return { code: "R.load(" + v.code + ")", type: to };
    }
    const v = this.expr(operand);
    if (op === "!") return { code: "(!" + this.condOf(v) + " ? 1 : 0)", type: T.s32, constant: v.constant !== undefined ? +!v.constant : undefined };
    const t = isInt(v.type) ? promote(v.type) : v.type;
    if (op === "-") {
      if (v.constant !== undefined) return { code: "(" + -v.constant + ")", type: t, constant: -v.constant };
      return { code: unsignedWrap("(-" + v.code + ")", t), type: t };
    }
    if (op === "+") return { code: v.code, type: t, constant: v.constant };
    if (op === "~") {
      if (v.constant !== undefined) {
        const c = isInt(t) && !t.signed ? ~v.constant >>> 0 : ~v.constant;
        return { code: "(" + c + ")", type: t, constant: c };
      }
      return { code: unsignedWrap("(~" + v.code + ")", t), type: t };
    }
    throw new Error("Operador unário " + op);
  }

  private addressOf(operand: Expr): Val {
    if (operand.k === "id") {
      const sym = this.lookup(operand.name);
      const v = this.identifier(operand.name);
      if (v.type.k === "func") return { code: v.code, type: { k: "ptr", to: v.type } };
      if (v.type.k === "struct") return { code: v.code, type: { k: "ptr", to: v.type } };
      if (v.type.k === "array") {
        // &array: ponteiro para o array inteiro; usamos o mesmo valor do decaimento
        const d = this.decay(v);
        return { code: d.code, type: { k: "ptr", to: v.type } };
      }
      if (sym?.boxed) return { code: "R.ptr(" + sym.js + ", 0)", type: { k: "ptr", to: v.type } };
      if (sym && sym.kind === "global") return { code: "R.gref(() => " + sym.js + ", ($v) => (" + sym.js + " = $v))", type: { k: "ptr", to: v.type } };
      if (!sym) return { code: "R.eref(" + JSON.stringify(operand.name) + ")", type: { k: "ptr", to: v.type } };
      throw new Error("Endereço de local não boxeado " + operand.name + " em " + this.where());
    }
    if (operand.k === "index") {
      const base = this.expr(operand.a);
      const i = this.expr(operand.i);
      const bt = base.type;
      const elem = bt.k === "array" ? bt.of : bt.k === "ptr" ? bt.to : T.void;
      if (elem.k === "struct") {
        const r = this.index(operand.a, operand.i);
        return { code: r.code, type: { k: "ptr", to: elem } };
      }
      if (bt.k === "array") return { code: "R.ptr(" + base.code + ", " + i.code + ")", type: { k: "ptr", to: elem } };
      return { code: "R.padd(" + base.code + ", " + i.code + ")", type: { k: "ptr", to: elem } };
    }
    if (operand.k === "member") {
      const m = this.expr(operand);
      if (m.type.k === "struct") return { code: m.code, type: { k: "ptr", to: m.type } };
      if (m.type.k === "array") {
        const d = this.decay(m);
        return { code: d.code, type: { k: "ptr", to: m.type } };
      }
      const dot = m.code.lastIndexOf(".");
      return { code: "R.fref(" + m.code.slice(0, dot) + ", " + JSON.stringify(m.code.slice(dot + 1)) + ")", type: { k: "ptr", to: m.type } };
    }
    if (operand.k === "unary" && operand.op === "*") {
      const v = this.expr(operand.e);
      return { code: v.code, type: decayType(v.type) };
    }
    if (operand.k === "compound") {
      const v = this.expr(operand);
      return { code: v.code, type: { k: "ptr", to: v.type } };
    }
    if (operand.k === "cast") {
      const v = this.expr(operand);
      return { code: v.code, type: { k: "ptr", to: v.type } };
    }
    throw new Error("Endereço de expressão não suportada (" + operand.k + ") em " + this.where());
  }

  private index(a: Expr, i: Expr): Val {
    const base = this.expr(a);
    const idx = this.expr(i);
    const bt = base.type;
    if (bt.k === "array" && base.flat) {
      if (bt.of.k === "array") return { code: "R.paddBytes(" + base.code + ", (" + idx.code + ") * " + this.sizeOf(bt.of) + ")", type: bt.of, flat: true };
      return { code: "R.at(" + base.code + ", " + idx.code + ")", type: bt.of };
    }
    if (bt.k === "array") {
      // leitura fora dos limites (ex.: SortSprites lê gSpriteOrder[-1] antes de testar j > 0): no C é lixo da
      // memória vizinha; aqui vira 0 em vez de undefined
      if (isScalar(bt.of) && idx.constant === undefined) return { code: "(" + base.code + "[" + idx.code + "] ?? 0)", type: bt.of };
      if (bt.of.k === "struct" || bt.of.k === "array" || isScalar(bt.of) || bt.of.k === "ptr" || bt.of.k === "func")
        return { code: base.code + "[" + idx.code + "]", type: bt.of };
    }
    if (bt.k === "ptr") {
      const to = bt.to;
      if (to.k === "struct") return { code: "R.sidx(" + base.code + ", " + idx.code + ")", type: to };
      if (to.k === "func") return { code: base.code, type: to };
      return { code: "R.at(" + base.code + ", " + idx.code + ")", type: to };
    }
    if (bt.k === "int" && (idx.type.k === "array" || idx.type.k === "ptr")) return this.index(i, a);
    throw new Error("Indexação de tipo " + bt.k + " em " + this.where());
  }

  /** Lvalue genérico. */
  private lvalue(e: Expr, pre: string[]): LValue {
    if (e.k === "id") {
      const sym = this.lookup(e.name);
      const v = this.identifier(e.name);
      const code = v.code;
      return { type: v.type, get: code, set: (x) => code + " = " + x };
    }
    if (e.k === "index") {
      const base = this.expr(e.a);
      const bt = base.type;
      const baseCode = this.once(base.code, e.a, pre);
      const idx = this.expr(e.i);
      const idxCode = this.once(idx.code, e.i, pre);
      if (bt.k === "array") {
        const code = baseCode + "[" + idxCode + "]";
        if (bt.of.k === "struct") return { type: bt.of, get: code, set: (x) => "R.assignStruct(" + code + ", " + x + ", " + lay(bt.of) + ")" };
        return { type: bt.of, get: code, set: (x) => code + " = " + x };
      }
      if (bt.k === "ptr") {
        if (bt.to.k === "struct") {
          const code = "R.sidx(" + baseCode + ", " + idxCode + ")";
          return { type: bt.to, get: code, set: (x) => "R.assignStruct(" + code + ", " + x + ", " + lay(bt.to) + ")" };
        }
        return { type: bt.to, get: "R.at(" + baseCode + ", " + idxCode + ")", set: (x) => "R.setAt(" + baseCode + ", " + idxCode + ", " + x + ")" };
      }
      if (bt.k === "int") return this.lvalue({ k: "index", a: e.i, i: e.a }, pre);
      throw new Error("lvalue index inválido em " + this.where());
    }
    if (e.k === "member") {
      const obj = this.expr(e.a);
      let st = obj.type;
      if (e.arrow) st = st.k === "ptr" ? st.to : st.k === "array" ? st.of : st;
      if (st.k !== "struct") throw new Error("lvalue membro em não-struct em " + this.where());
      const f = this.findField(st.tag, e.name);
      if (!f) throw new Error("Campo inexistente " + st.tag + "." + e.name + " em " + this.where());
      let objCode = this.once(obj.code, e.a, pre);
      if (e.arrow && obj.type.k === "array") objCode = "R.first(" + objCode + ")";
      const code = objCode + "." + f.path.join(".");
      const bitSigned = f.bits !== undefined && f.type.k === "int" && f.type.signed;
      if (f.type.k === "struct") return { type: f.type, get: code, set: (x) => "R.assignStruct(" + code + ", " + x + ", " + lay(f.type) + ")" };
      return { type: f.type, bits: f.bits, bitSigned, get: code, set: (x) => code + " = " + x };
    }
    if (e.k === "unary" && e.op === "*") {
      const v = this.expr(e.e);
      const pt = decayType(v.type);
      if (pt.k !== "ptr") throw new Error("Deref lvalue inválido em " + this.where());
      const p = this.once(this.decay(v).code, e.e, pre);
      if (pt.to.k === "struct") return { type: pt.to, get: "R.obj(" + p + ")", set: (x) => "R.assignStruct(R.obj(" + p + "), " + x + ", " + lay(pt.to) + ")" };
      return { type: pt.to, get: "R.load(" + p + ")", set: (x) => "R.store(" + p + ", " + x + ")" };
    }
    if (e.k === "cast") return this.lvalue(e.e, pre);
    throw new Error("lvalue não suportado (" + e.k + ") em " + this.where());
  }

  private storeConvert(v: Val, lv: LValue): string {
    if (lv.bits !== undefined && lv.type.k === "int") {
      const mask = lv.bits >= 32 ? 0xffffffff : (1 << lv.bits) - 1;
      if (v.constant !== undefined) {
        let c = v.constant & mask;
        if (lv.bitSigned && c & (1 << (lv.bits - 1))) c -= 1 << lv.bits;
        return String(c);
      }
      if (lv.bitSigned) return "((" + v.code + ") << " + (32 - lv.bits) + " >> " + (32 - lv.bits) + ")";
      return "((" + v.code + ") & " + mask + ")";
    }
    if (lv.type.k === "struct") return v.code;
    return this.convert(v, lv.type);
  }

  private assign(op: string, a: Expr, b: Expr, statement: boolean): Val {
    const pre: string[] = [];
    const lv = this.lvalue(a, pre);
    let rhs: Val;
    if (op === "=") {
      rhs = this.expr(b);
      if (lv.type.k === "struct" && (a.k === "id")) {
        const sym = a.k === "id" ? this.lookup(a.name) : undefined;
        if (sym && sym.kind === "local") {
          const assigned = lv.get + " = R.cloneStruct(" + rhs.code + ", " + lay(lv.type) + ")";
          const code = statement ? assigned : "(" + assigned + ")";
          return { code: wrapPre(pre, code), type: lv.type };
        }
        return { code: wrapPre(pre, "R.assignStruct(" + lv.get + ", " + rhs.code + ", " + lay(lv.type) + ")"), type: lv.type };
      }
    } else {
      const binop = op.slice(0, -1);
      rhs = this.binaryVals(binop, { code: lv.get, type: lv.type }, this.expr(b));
    }
    const assigned = lv.set(this.storeConvert(rhs, lv));
    // em expressão, (x = v) >= 0 precisa dos parênteses: o = do JS tem precedência menor
    const code = statement ? assigned : "(" + assigned + ")";
    return { code: wrapPre(pre, code), type: lv.type };
  }

  private incdec(operand: Expr, op: string, postfix: boolean, statement: boolean): Val {
    const pre: string[] = [];
    const lv = this.lvalue(operand, pre);
    const t = lv.type;
    const delta = op === "++" ? 1 : -1;
    let next: string;
    if (t.k === "ptr" && t.to.k === "array") next = "R.paddBytes(" + lv.get + ", " + delta * this.sizeOf(t.to) + ")";
    else if (t.k === "ptr") next = "R.padd(" + lv.get + ", " + delta + ")";
    else next = this.storeConvert({ code: "(" + lv.get + " + " + delta + ")", type: T.s32 }, lv);
    if (statement || !postfix) return { code: wrapPre(pre, "(" + lv.set(next) + ")"), type: t };
    const tmp = this.newTemp();
    const nextFromTmp = t.k === "ptr" ? "R.padd(" + tmp + ", " + delta + ")" : this.storeConvert({ code: "(" + tmp + " + " + delta + ")", type: T.s32 }, lv);
    return { code: "(" + [...pre, tmp + " = " + lv.get, lv.set(nextFromTmp), tmp].join(", ") + ")", type: t };
  }

  private binary(op: string, a: Expr, b: Expr): Val {
    if (op === "&&" || op === "||") {
      const ca = this.cond(a);
      const cb = this.cond(b);
      return { code: "((" + ca + " " + op + " " + cb + ") ? 1 : 0)", type: T.s32 };
    }
    return this.binaryVals(op, this.expr(a), this.expr(b));
  }

  private binaryVals(op: string, va: Val, vb: Val): Val {
    const ta = decayType(va.type);
    const tb = decayType(vb.type);
    // aritmética de ponteiros
    if ((op === "+" || op === "-") && ta.k === "ptr" && tb.k === "int") {
      const n = op === "-" ? "-(" + vb.code + ")" : vb.code;
      // void * + n é aritmética em bytes (extensão do GCC): RunAffineAnimFromTaskData no FRLG
      const fn = ta.to.k === "void" ? "R.paddBytes(" : "R.padd(";
      return { code: fn + this.decay(va).code + ", " + n + ")", type: ta };
    }
    if (op === "+" && tb.k === "ptr" && ta.k === "int") return { code: (tb.to.k === "void" ? "R.paddBytes(" : "R.padd(") + this.decay(vb).code + ", " + va.code + ")", type: tb };
    if (op === "-" && ta.k === "ptr" && tb.k === "ptr") return { code: "R.pdiff(" + this.decay(va).code + ", " + this.decay(vb).code + ")", type: T.s32 };
    if (["==", "!=", "<", ">", "<=", ">="].includes(op) && (ta.k === "ptr" || tb.k === "ptr")) {
      const ac = va.constant === 0 ? "null" : this.decay(va).code;
      const bc = vb.constant === 0 ? "null" : this.decay(vb).code;
      if (op === "==") return { code: "(R.peq(" + ac + ", " + bc + ") ? 1 : 0)", type: T.s32 };
      if (op === "!=") return { code: "(R.peq(" + ac + ", " + bc + ") ? 0 : 1)", type: T.s32 };
      return { code: "((R.ptrToInt(" + ac + ") " + op + " R.ptrToInt(" + bc + ")) ? 1 : 0)", type: T.s32 };
    }
    const ia = isInt(ta) ? ta : T.s32;
    const ib = isInt(tb) ? tb : T.s32;
    const isFloat = ta.k === "float" || tb.k === "float";
    if (va.constant !== undefined && vb.constant !== undefined && isFloat && "+-*/".includes(op)) {
      const a = va.constant;
      const b = vb.constant;
      const c = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
      if (Number.isFinite(c)) return { code: c < 0 ? "(" + c + ")" : String(c), type: { k: "float" }, constant: c };
    }
    if (va.constant !== undefined && vb.constant !== undefined && !isFloat) {
      const c = constBinary(op, va.constant, vb.constant, arith(ia as never, ib as never));
      if (c !== undefined) return { code: c < 0 ? "(" + c + ")" : String(c), type: ["<", ">", "<=", ">=", "==", "!="].includes(op) ? T.s32 : arith(ia as never, ib as never), constant: c };
    }
    const shift = op === "<<" || op === ">>";
    const rt = shift ? promote(ia as never) : arith(ia as never, ib as never);
    const unsigned = isInt(rt) && !rt.signed && rt.size >= 4;
    const A = va.code;
    const B = vb.code;
    const u = (x: string) => (unsigned ? "(" + x + " >>> 0)" : x);
    switch (op) {
      case "+": return { code: "(" + A + " + " + B + ")", type: rt };
      case "-": return { code: "(" + A + " - " + B + ")", type: rt };
      case "*":
        if (isFloat) return { code: "(" + A + " * " + B + ")", type: { k: "float" } };
        return { code: unsigned ? "(Math.imul(" + A + ", " + B + ") >>> 0)" : "Math.imul(" + A + ", " + B + ")", type: rt };
      case "/":
        if (isFloat) return { code: "(" + A + " / " + B + ")", type: { k: "float" } };
        return { code: "R.div(" + u(A) + ", " + u(B) + ")", type: rt };
      case "%": return { code: "(" + u(A) + " % " + u(B) + ")", type: rt };
      case "<<": return { code: unsigned ? "((" + A + " << " + B + ") >>> 0)" : "(" + A + " << " + B + ")", type: rt };
      case ">>": return { code: unsigned ? "(" + A + " >>> " + B + ")" : "(" + A + " >> " + B + ")", type: rt };
      case "&": case "|": case "^":
        return { code: unsigned ? "((" + A + " " + op + " " + B + ") >>> 0)" : "(" + A + " " + op + " " + B + ")", type: rt };
      case "<": case ">": case "<=": case ">=":
        return { code: "((" + u(A) + " " + op + " " + u(B) + ") ? 1 : 0)", type: T.s32 };
      case "==": case "!=":
        return { code: "((" + u(A) + " " + op + " " + u(B) + ") ? 1 : 0)", type: T.s32 };
    }
    throw new Error("Operador binário " + op);
  }

  private call(fnExpr: Expr, args: Expr[]): Val {
    let fn: Val;
    if (fnExpr.k === "id" && !this.lookup(fnExpr.name) && !this.ctx.prototypes.has(fnExpr.name) && this.ctx.enumConstants.get(fnExpr.name) === undefined) {
      // função sem protótipo: externa, retorno int
      this.externals.set(fnExpr.name, { k: "func", ret: T.s32, params: [], paramNames: [], variadic: true });
      fn = { code: "R." + fnExpr.name, type: { k: "func", ret: T.s32, params: [], paramNames: [], variadic: true } };
    } else fn = this.expr(fnExpr);
    let ft: CType = fn.type;
    if (ft.k === "ptr") ft = ft.to;
    if (ft.k !== "func") {
      this.warnings.push("Chamada de não-função em " + this.where());
      ft = { k: "func", ret: T.s32, params: [], paramNames: [], variadic: true };
    }
    const argCodes = args.map((arg, i) => {
      const v = this.expr(arg);
      const pt = (ft as FuncType).params[i];
      if (pt && pt.k === "ptr") return this.convert(v, pt);
      if (v.type.k === "array" || v.type.k === "func") return this.decay(v).code;
      return v.code;
    });
    return { code: fn.code + "(" + argCodes.join(", ") + ")", type: (ft as FuncType).ret };
  }

  /** Código de condição (truthiness), sem forçar 0/1. */
  cond(e: Expr): string {
    if (e.k === "binary" && (e.op === "&&" || e.op === "||")) return "(" + this.cond(e.a) + " " + e.op + " " + this.cond(e.b) + ")";
    if (e.k === "unary" && e.op === "!") return "!" + this.cond(e.e);
    const v = this.expr(e);
    return this.condOf(v);
  }

  private condOf(v: Val): string {
    if (v.type.k === "ptr" || v.type.k === "func") return "(" + v.code + " != null)";
    if (v.type.k === "array") return "true";
    return v.code;
  }

  private stmtExprCode(e: Expr): string {
    if (e.k === "postfix" || (e.k === "unary" && (e.op === "++" || e.op === "--"))) {
      return this.incdec(e.e, e.op, e.k === "postfix", true).code;
    }
    if (e.k === "assign") return this.assign(e.op, e.a, e.b, true).code;
    if (e.k === "cast" && e.type.k === "void") return this.stmtExprCode(e.e);
    if (e.k === "comma") return e.list.map((x) => this.stmtExprCode(x)).join(", ");
    return this.expr(e).code;
  }

  // ---------------- comandos ----------------
  private pushScope(): void {
    this.scopes.push(new Map());
  }
  private popScope(): void {
    this.scopes.pop();
  }

  private localJsName(name: string): string {
    let js = RESERVED.has(name) ? name + "$" : name;
    // evita colidir com funções/globais referenciados
    if (this.globals.has(js) || this.statics.get(this.file)?.has(js)) js = js + "_";
    this.localNames.add(js);
    return js;
  }

  private declareLocal(name: string, type: CType, boxed: boolean): Sym {
    const sym: Sym = { kind: "local", type, js: this.localJsName(name), boxed };
    this.scopes[this.scopes.length - 1]!.set(name, sym);
    return sym;
  }

  private addressTaken = new Set<string>();

  private findAddressTaken(body: Stmt[]): Set<string> {
    const set = new Set<string>();
    const visitE = (e: Expr | undefined): void => {
      if (!e) return;
      switch (e.k) {
        case "unary":
          if (e.op === "&" && e.e.k === "id") set.add(e.e.name);
          visitE(e.e);
          return;
        case "postfix": visitE(e.e); return;
        case "binary": case "assign": visitE(e.a); visitE(e.b); return;
        case "cond": visitE(e.c); visitE(e.a); visitE(e.b); return;
        case "call": visitE(e.fn); e.args.forEach(visitE); return;
        case "index": visitE(e.a); visitE(e.i); return;
        case "member": visitE(e.a); return;
        case "cast": visitE(e.e); return;
        case "sizeof": return;
        case "comma": e.list.forEach(visitE); return;
        case "init": e.items.forEach((i) => visitE(i.value)); return;
        case "compound": visitE(e.init); return;
        case "stmtexpr": e.body.forEach(visitS); return;
      }
    };
    const visitS = (s: Stmt | undefined): void => {
      if (!s) return;
      switch (s.k) {
        case "block": s.body.forEach(visitS); return;
        case "expr": visitE(s.e); return;
        case "decl": s.decls.forEach((d) => visitE(d.init)); return;
        case "if": visitE(s.c); visitS(s.then); visitS(s.else); return;
        case "while": case "do": visitE(s.c); visitS(s.body); return;
        case "for": visitS(s.init); visitE(s.c); visitE(s.step); visitS(s.body); return;
        case "switch": visitE(s.e); visitS(s.body); return;
        case "return": visitE(s.e); return;
      }
    };
    body.forEach(visitS);
    return set;
  }

  private stmt(s: Stmt, depth: number): string {
    const ind = "  ".repeat(depth);
    switch (s.k) {
      case "block": {
        this.pushScope();
        const inner = this.stmtList(s.body, depth + 1);
        this.popScope();
        return ind + "{\n" + inner + "\n" + ind + "}";
      }
      case "empty":
        return ind + ";";
      case "expr":
        return ind + this.stmtExprCode(s.e) + ";";
      case "decl": {
        const lines: string[] = [];
        for (const d of s.decls) {
          if (d.storage.static) {
            // estático local: vira variável do módulo
            const js = (this.currentFunc?.name ?? "f") + "$" + d.name;
            const sym: Sym = { kind: "global", type: d.type, js, mutable: true };
            this.scopes[this.scopes.length - 1]!.set(d.name, sym);
            this.hoisted.push("let " + js + " = " + this.initValue(d.type, d.init) + ";");
            continue;
          }
          if (d.storage.extern) {
            continue;
          }
          // u16 copia[ARRAY_COUNT(tabela)]: o tamanho só se sabe com a tabela já lida
          if (d.type.k === "array" && d.type.len === undefined && d.type.lenExpr) d.type.len = evalConstExpr(d.type.lenExpr, this.ctx) ?? this.expr(d.type.lenExpr).constant;
          const boxed = this.addressTaken.has(d.name) && (isScalar(d.type) || d.type.k === "ptr");
          const init = d.init ? this.initValue(d.type, d.init) : zeroValue(d.type, this);
          const sym = this.declareLocal(d.name, d.type, boxed);
          if (boxed) {
            const ta = typedArrayName(d.type);
            lines.push(ind + "let " + sym.js + " = " + (ta ? ta + ".of(" + init + ")" : "[" + init + "]") + ";");
          } else lines.push(ind + "let " + sym.js + " = " + init + ";");
        }
        return lines.join("\n") || ind + ";";
      }
      case "if": {
        let out = ind + "if (" + this.cond(s.c) + ")\n" + this.stmtBlock(s.then, depth);
        if (s.else) out += "\n" + ind + "else\n" + this.stmtBlock(s.else, depth);
        return out;
      }
      case "while":
        return ind + "while (" + this.cond(s.c) + ")\n" + this.stmtBlock(s.body, depth);
      case "do":
        return ind + "do\n" + this.stmtBlock(s.body, depth) + "\n" + ind + "while (" + this.cond(s.c) + ");";
      case "for": {
        this.pushScope();
        let init = "";
        let pre = "";
        if (s.init) {
          if (s.init.k === "decl") {
            pre = this.stmt(s.init, depth) + "\n";
          } else if (s.init.k === "expr") init = this.stmtExprCode(s.init.e);
        }
        const c = s.c ? this.cond(s.c) : "";
        const step = s.step ? this.stmtExprCode(s.step) : "";
        const body = this.stmtBlock(s.body, depth);
        this.popScope();
        const loop = ind + "for (" + init + "; " + c + "; " + step + ")\n" + body;
        return pre ? ind + "{\n" + pre + loop + "\n" + ind + "}" : loop;
      }
      case "switch":
        return ind + "switch (" + this.expr(s.e).code + ")\n" + this.stmtBlock(s.body, depth);
      case "case": {
        const from = evalConstExpr(s.e, this.ctx) ?? this.constOf(s.e);
        if (s.to) {
          const to = evalConstExpr(s.to, this.ctx) ?? this.constOf(s.to);
          // faixas enormes (ex.: case 17 ... INT_MAX ao lado de default) ficam a cargo do default
          if (to - from > 1024) return ind + "/* case " + from + " ... " + to + " */";
          const labels: string[] = [];
          for (let v = from; v <= to; v++) labels.push(ind + "case " + v + ":");
          return labels.join("\n");
        }
        return ind + "case " + from + ":";
      }
      case "default":
        return ind + "default:";
      case "break":
        return ind + "break;";
      case "continue":
        return ind + "continue;";
      case "return": {
        if (!s.e) return ind + "return;";
        const ret = this.currentFunc!.type.ret;
        const v = this.expr(s.e);
        if (ret.k === "void") return ind + this.expr(s.e).code + ";\n" + ind + "return;";
        return ind + "return " + this.convert(v, ret) + ";";
      }
      case "goto":
        if (!this.gotoLabels.has(s.label)) {
          this.warnings.push("goto para trás não suportado em " + this.where());
          return ind + "throw new Error(" + JSON.stringify("goto " + s.label) + ");";
        }
        return ind + "break L_" + s.label + ";";
      case "label":
        return ind + "/* " + s.label + ": */";
    }
  }

  private gotoLabels = new Set<string>();

  /** Lista de comandos; gotos para frente viram "break L_label" de um bloco rotulado que termina no rótulo. */
  private stmtList(list: Stmt[], depth: number): string {
    for (let k = list.length - 1; k >= 0; k--) {
      const st = list[k]!;
      if (st.k !== "label") continue;
      const before = list.slice(0, k);
      if (!before.some((x) => containsGoto(x, st.label))) continue;
      const ind = "  ".repeat(depth);
      // declarações iniciais ficam fora do bloco rotulado (continuam visíveis depois do rótulo)
      let lead = 0;
      while (lead < before.length && before[lead]!.k === "decl") lead++;
      const decls = before.slice(0, lead).map((x) => this.stmt(x, depth));
      this.gotoLabels.add(st.label);
      const head = [...decls, ind + "L_" + st.label + ": {\n" + this.stmtList(before.slice(lead), depth + 1) + "\n" + ind + "}"].join("\n");
      this.gotoLabels.delete(st.label);
      return head + "\n" + this.stmtList(list.slice(k + 1), depth);
    }
    return list.map((x) => this.stmt(x, depth)).join("\n");
  }

  private constOf(e: Expr): number {
    const v = this.expr(e);
    if (v.constant === undefined) throw new Error("case não constante em " + this.where());
    return v.constant;
  }

  private stmtBlock(s: Stmt, depth: number): string {
    if (s.k === "block") return this.stmt(s, depth);
    this.pushScope();
    const out = "  ".repeat(depth) + "{\n" + this.stmt(s, depth + 1) + "\n" + "  ".repeat(depth) + "}";
    this.popScope();
    return out;
  }

  // ---------------- inicializadores ----------------
  /** Valor JS para o tipo t com o inicializador e (ou zero). */
  initValue(t: CType, e: Expr | undefined): string {
    if (!e) return zeroValue(t, this);
    if (e.k === "init") {
      const cursor = { items: e.items, pos: 0 };
      return this.initAggregate(t, cursor, true);
    }
    if (t.k === "array" && e.k === "str") {
      const bytes = [...e.value].map((ch) => ch.charCodeAt(0) & 0xff);
      const len = t.len ?? bytes.length + 1;
      while (bytes.length < len) bytes.push(0);
      return (typedArrayName(t.of) ?? "Uint8Array") + ".of(" + bytes.slice(0, len).join(", ") + ")";
    }
    if (t.k === "struct") {
      const v = this.expr(e);
      return "R.cloneStruct(" + v.code + ", " + lay(t) + ")";
    }
    const v = this.expr(e);
    if (t.k === "array") return v.code;
    return this.convert(v, t);
  }

  private initAggregate(t: CType, cursor: { items: InitItem[]; pos: number }, braced: boolean): string {
    if (t.k === "array") {
      const len = t.len;
      const values: (string | undefined)[] = [];
      let index = 0;
      while (cursor.pos < cursor.items.length) {
        const item = cursor.items[cursor.pos]!;
        const d = item.designators[0];
        if (d) {
          if (!("index" in d)) {
            if (!braced) break;
            throw new Error("Designador de campo em array em " + this.where());
          }
          if (!braced && cursor.pos > 0) break;
          const from = this.constOf(d.index);
          const to = d.to ? this.constOf(d.to) : from;
          cursor.pos++;
          const rest = item.designators.slice(1);
          const value = rest.length ? { k: "init" as const, items: [{ designators: rest, value: item.value }] } : item.value;
          for (let k = from; k <= to; k++) values[k] = this.elementValue(t.of, value, cursor, true);
          index = to + 1;
          continue;
        }
        if (!braced && len !== undefined && index >= len) break;
        cursor.pos++;
        values[index] = this.elementValue(t.of, item.value, cursor, false);
        index++;
      }
      const n = len ?? values.length;
      const ta = typedArrayName(t.of);
      if (ta) {
        const nums = Array.from({ length: n }, (_, k) => values[k] ?? "0");
        if (nums.every((x) => x === "0")) return "new " + ta + "(" + n + ")";
        return ta + ".of(" + nums.join(", ") + ")";
      }
      const elems = Array.from({ length: n }, (_, k) => values[k] ?? zeroValue(t.of, this));
      const list = "[" + elems.join(", ") + "]";
      return t.of.k === "struct" ? "R.sarr(" + list + ")" : list;
    }
    if (t.k === "struct") {
      const def = this.structDef(t.tag);
      const fields = def.fields;
      const values = new Map<string, string>();
      let fi = 0;
      if (def.union) {
        // union: membro designado (ou o primeiro); demais membros reinterpretados a partir dos bytes
        const item = cursor.items[cursor.pos];
        if (item) {
          const d = item.designators[0];
          let member = fields[0]!;
          if (d && "field" in d) member = fields.find((f) => f.name === d.field) ?? member;
          cursor.pos++;
          const rest = item.designators.slice(1);
          const value = rest.length ? { k: "init" as const, items: [{ designators: rest, value: item.value }] } : item.value;
          const memberValue = this.elementValue(member.type, value, cursor, !!d);
          this.usedLayouts.add(t.tag);
          return "R.unionFill($layout_" + safe(t.tag) + ", " + JSON.stringify(member.name) + ", " + memberValue + ")";
        }
        return zeroValue(t, this);
      }
      while (cursor.pos < cursor.items.length) {
        const item = cursor.items[cursor.pos]!;
        const d = item.designators[0];
        if (d) {
          if (!("field" in d)) {
            if (!braced) break;
            throw new Error("Designador de índice em struct em " + this.where());
          }
          if (!braced && cursor.pos > 0) break;
          const idx = fields.findIndex((f) => f.name === d.field);
          if (idx < 0) {
            // campo de struct anônima embutida
            const anon = fields.findIndex((f) => f.name === "" && f.type.k === "struct" && this.findField(f.type.tag, d.field));
            if (anon < 0) throw new Error("Campo " + d.field + " inexistente em " + t.tag);
            cursor.pos++;
            const inner = fields[anon]!.type as Extract<CType, { k: "struct" }>;
            values.set("", this.initAggregate(inner, { items: [item], pos: 0 }, true));
            fi = anon + 1;
            continue;
          }
          cursor.pos++;
          const rest = item.designators.slice(1);
          const value = rest.length ? { k: "init" as const, items: [{ designators: rest, value: item.value }] } : item.value;
          values.set(d.field, this.elementValue(fields[idx]!.type, value, cursor, true));
          fi = idx + 1;
          continue;
        }
        while (fi < fields.length && fields[fi]!.name === "" && fields[fi]!.bits !== undefined) fi++;
        if (fi >= fields.length) {
          if (!braced) break;
          cursor.pos++;
          continue;
        }
        cursor.pos++;
        values.set(fields[fi]!.name, this.elementValue(fields[fi]!.type, item.value, cursor, false));
        fi++;
      }
      return this.structLiteral(t.tag, values);
    }
    // escalar dentro de chaves
    const item = cursor.items[cursor.pos++];
    return item ? this.initValue(t, item.value) : zeroValue(t, this);
  }

  /** Valor de um elemento: lista aninhada, ou elisão de chaves para agregados. */
  private elementValue(t: CType, value: Expr, cursor: { items: InitItem[]; pos: number }, designated: boolean): string {
    if (value.k === "init") return this.initValue(t, value);
    if ((t.k === "array" && value.k !== "str") || (t.k === "struct" && !this.isStructValue(value))) {
      // elisão de chaves: o item atual já foi consumido; volta um e consome o necessário
      if (designated) return this.initValue(t, { k: "init", items: [{ designators: [], value }] });
      cursor.pos--;
      return this.initAggregate(t, cursor, false);
    }
    return this.initValue(t, value);
  }

  private isStructValue(e: Expr): boolean {
    try {
      return this.expr(e).type.k === "struct";
    } catch {
      return false;
    }
  }

  structLiteral(tag: string, values: Map<string, string>): string {
    const def = this.structDef(tag);
    const parts: string[] = [];
    for (const f of def.fields) {
      if (f.name === "") {
        if (f.type.k === "struct" && f.bits === undefined) {
          const inner = values.get("");
          // campos da struct anônima vão para o mesmo objeto (acesso direto obj.campo)
          const innerDef = this.structDef(f.type.tag);
          const innerLit = inner ?? this.structLiteral(f.type.tag, new Map());
          parts.push("..." + innerLit);
          void innerDef;
        }
        continue;
      }
      parts.push(propName(f.name) + ": " + (values.get(f.name) ?? zeroValue(f.type, this)));
    }
    return "{ " + parts.join(", ") + " }";
  }

  factoryFor(tag: string): string {
    this.usedStructFactories.add(tag);
    return "$new_" + safe(tag) + "()";
  }

  // ---------------- funções ----------------
  private emitFunction(f: FunctionDef): string {
    this.file = f.file;
    this.currentFunc = f;
    this.temps = 0;
    this.maxTemps = 0;
    this.localNames = new Set();
    this.scopes = [];
    this.pushScope();
    this.addressTaken = this.findAddressTaken(f.body);
    const sym = this.lookup(f.name)!;
    const params: string[] = [];
    const prologue: string[] = [];
    f.params.forEach((name, i) => {
      let pt = f.type.params[i] ?? T.s32;
      if (pt.k === "array") pt = { k: "ptr", to: pt.of };
      const boxed = this.addressTaken.has(name) && (isScalar(pt) || pt.k === "ptr");
      const local = this.declareLocal(name, pt, false);
      params.push(local.js);
      if (pt.k === "int" && !(pt.size === 4 && pt.signed)) prologue.push("  " + local.js + " = " + wrapCode(local.js, pt.size, pt.signed) + ";");
      if (boxed) {
        const boxedName = local.js + "$box";
        const ta = typedArrayName(pt);
        prologue.push("  let " + boxedName + " = " + (ta ? ta + ".of(" + local.js + ")" : "[" + local.js + "]") + ";");
        this.scopes[0]!.set(name, { kind: "local", type: pt, js: boxedName, boxed: true });
      }
    });
    this.pushScope();
    const body = this.stmtList(f.body, 1);
    this.popScope();
    this.popScope();
    const temps = this.maxTemps ? "  let " + Array.from({ length: this.maxTemps }, (_, i) => "$t" + i).join(", ") + ";\n" : "";
    this.currentFunc = null;
    return "function " + sym.js + "(" + params.join(", ") + ") {\n" + temps + (prologue.length ? prologue.join("\n") + "\n" : "") + body + "\n}";
  }

  // ---------------- módulo ----------------
  /**
   * Gera o módulo. isRoot decide quais símbolos C são raízes (sempre emitidos); o resto só entra se for
   * alcançável a partir delas (eliminação de código morto pelo grafo de referências).
   */
  transpile(header: string, isRoot: (name: string, file: string) => boolean = () => true): TranspileResult {
    const { funcs, vars } = this.collectSymbols();
    interface Item { js: string; cname: string; file: string; code: string; kind: "func" | "data"; mutable: boolean; root: boolean }
    const items = new Map<string, Item>();
    for (const f of funcs) {
      const sym = (f.static ? this.statics.get(f.file)?.get(f.name) : this.globals.get(f.name))!;
      let code: string;
      try {
        code = this.emitFunction(f);
      } catch (error) {
        this.warnings.push("Função " + f.name + " (" + f.file + ") não transpilada: " + (error as Error).message);
        code = "function " + sym.js + "() {\n  throw new R.Unsupported(" + JSON.stringify(f.name) + ");\n}";
      }
      items.set(sym.js, { js: sym.js, cname: f.name, file: f.file, code, kind: "func", mutable: false, root: isRoot(f.name, f.file) });
    }
    for (const g of vars) {
      this.file = g.file;
      this.scopes = [];
      const sym = (g.storage.static ? this.statics.get(g.file)?.get(g.name) : this.globals.get(g.name))!;
      let init: string;
      try {
        init = this.initValue(g.type, g.init);
      } catch (error) {
        this.warnings.push("Dado " + g.name + " não convertido: " + (error as Error).message);
        init = zeroValue(g.type, this);
      }
      items.set(sym.js, { js: sym.js, cname: g.name, file: g.file, code: init, kind: "data", mutable: !!sym.mutable, root: isRoot(g.name, g.file) });
    }
    // estáticos locais içados pertencem à função que os declara
    const hoistedByFunc = new Map<string, string[]>();
    for (const line of this.hoisted) {
      const m = /^let (\w+)\$/.exec(line.replace(/\$\w+ = .*$/, "$"));
      const owner = /^let ([A-Za-z_][\w]*)\$/.exec(line)?.[1] ?? "";
      const list = hoistedByFunc.get(owner) ?? [];
      list.push(line);
      hoistedByFunc.set(owner, list);
      void m;
    }
    const depsOf = (code: string) => {
      const deps = new Set<string>();
      for (const m of code.matchAll(/(?<![.\w$])[A-Za-z_$][\w$]*/g)) if (items.has(m[0])) deps.add(m[0]);
      return deps;
    };
    const reachable = new Set<string>();
    const stack = [...items.values()].filter((i) => i.root).map((i) => i.js);
    while (stack.length) {
      const js = stack.pop()!;
      if (reachable.has(js)) continue;
      reachable.add(js);
      const item = items.get(js)!;
      let code = item.code;
      for (const line of hoistedByFunc.get(js) ?? []) code += "\n" + line;
      for (const dep of depsOf(code)) if (!reachable.has(dep)) stack.push(dep);
    }
    // dados em ordem topológica
    const dataItems = [...items.values()].filter((i) => i.kind === "data" && reachable.has(i.js));
    const ordered: Item[] = [];
    const state = new Map<string, number>();
    const visit = (item: Item) => {
      if (state.get(item.js)) return;
      state.set(item.js, 1);
      for (const dep of depsOf(item.code)) {
        const d = items.get(dep);
        if (d && d.kind === "data" && d !== item) visit(d);
      }
      state.set(item.js, 2);
      ordered.push(item);
    };
    for (const item of dataItems) visit(item);
    const funcItems = [...items.values()].filter((i) => i.kind === "func" && reachable.has(i.js));
    // leitura uma posição além de uma tabela de ponteiros constante (ex.: AnimHyperBeamOrb faz
    // StartSpriteAnim(sprite, Random2() % 8) numa tabela de 7) cai, na ROM, no primeiro ponteiro da
    // tabela declarada logo depois no mesmo arquivo; R.overflow reproduz essa vizinhança
    const overflow: string[] = [];
    vars.forEach((g, k) => {
      const next = vars[k + 1];
      if (!next || next.file !== g.file || g.type.k !== "array" || next.type.k !== "array" || g.type.of.k !== "ptr" || next.type.of.k !== "ptr") return;
      const a = items.get((g.storage.static ? this.statics.get(g.file)?.get(g.name) : this.globals.get(g.name))!.js);
      const b = items.get((next.storage.static ? this.statics.get(next.file)?.get(next.name) : this.globals.get(next.name))!.js);
      if (a && b && !a.mutable && !b.mutable && reachable.has(a.js) && reachable.has(b.js)) overflow.push("R.overflow(" + a.js + ", " + b.js + ");");
    });
    const body = [
      ...[...hoistedByFunc].filter(([owner]) => reachable.has(owner)).flatMap(([, lines]) => lines),
      ...ordered.map((i) => (i.mutable ? "let " : "const ") + i.js + " = " + i.code + ";"),
      ...overflow,
      ...funcItems.map((i) => i.code),
    ].join("\n");
    // fábricas de struct e layouts usados pelo código emitido (transitivamente)
    const factories: string[] = [];
    const emitted = new Set<string>();
    const pending = [...[...body.matchAll(/\$new_(\w+)\(\)/g)].map((m) => this.unsafe(m[1]!)), ...this.requiredStructs];
    while (pending.length) {
      const tag = pending.pop()!;
      if (emitted.has(tag)) continue;
      emitted.add(tag);
      const lit = this.structLiteral(tag, new Map());
      for (const m of lit.matchAll(/\$new_(\w+)\(\)/g)) if (!emitted.has(this.unsafe(m[1]!))) pending.push(this.unsafe(m[1]!));
      factories.push("function $new_" + safe(tag) + "() { return " + lit + "; }");
    }
    const layoutTags = new Set([...body.matchAll(/\$layout_(\w+)/g)].map((m) => this.unsafe(m[1]!)));
    const layouts = [...layoutTags].map((tag) => "const $layout_" + safe(tag) + " = " + JSON.stringify(this.layoutDescriptor(tag)) + ";");

    const out: string[] = [];
    out.push(header);
    out.push("// @ts-nocheck");
    out.push("/* eslint-disable */");
    out.push("export default function create(R) {");
    out.push('"use strict";');
    out.push(factories.join("\n"));
    out.push(layouts.join("\n"));
    out.push(body);
    const exportsList: string[] = [];
    const accessors: string[] = [];
    const exported = new Set<string>();
    for (const item of [...funcItems, ...ordered]) {
      if (exported.has(item.cname)) continue;
      exported.add(item.cname);
      if (item.mutable) accessors.push("get " + propName(item.cname) + "() { return " + item.js + "; }, set " + propName(item.cname) + "($v) { " + item.js + " = $v; }");
      else exportsList.push(propName(item.cname) + ": " + item.js);
    }
    const structNames = [...emitted].map((tag) => propName(tag) + ": $new_" + safe(tag));
    out.push("return {\n  symbols: {\n    " + exportsList.join(",\n    ") + "\n  },\n  globals: {\n    " + accessors.join(",\n    ") + "\n  },\n  structs: {\n    " + structNames.join(",\n    ") + "\n  },\n  layouts: {\n    " + [...layoutTags].map((t) => propName(t) + ": $layout_" + safe(t)).join(",\n    ") + "\n  },\n};");
    out.push("}");
    // externos efetivamente usados pelo código emitido
    const used = new Set([...body.matchAll(/\bR\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]!));
    const externals = new Map([...this.externals].filter(([name]) => used.has(name)));
    return {
      code: out.join("\n") + "\n",
      externals,
      functions: funcItems.map((i) => i.cname),
      data: ordered.map((i) => i.cname),
      warnings: this.warnings,
    };
  }

  /** Garante que a fábrica de uma struct seja exportada (structs usadas só pelo runtime). */
  requireStruct(tag: string): void {
    this.requiredStructs.add(tag);
  }

  private readonly requiredStructs = new Set<string>();

  private unsafe(name: string): string {
    for (const tag of this.ctx.structs.keys()) if (safe(tag) === name) return tag;
    return name;
  }

  /** Layout em bytes de uma struct (para R.view e R.unionFill). */
  layoutDescriptor(tag: string): LayoutDescriptor {
    const def = this.structDef(tag);
    const layout = structLayout(def, this.ctx);
    const fields: LayoutField[] = [];
    for (const fl of layout.fields) {
      const f = fl.field;
      if (!f.name) continue;
      fields.push(this.layoutField(f.name, f.type, fl.bitOffset, f.bits));
    }
    return { tag, size: layout.size, union: def.union, fields };
  }

  private layoutField(name: string, type: CType, bitOffset: number, bits?: number): LayoutField {
    if (type.k === "int") {
      if (bits !== undefined) {
        const containerBits = type.size * 8;
        const containerByte = Math.floor(bitOffset / containerBits) * type.size;
        return { name, kind: "bits", offset: containerByte, size: type.size, signed: type.signed, shift: bitOffset - containerByte * 8, bits };
      }
      return { name, kind: "int", offset: bitOffset / 8, size: type.size, signed: type.signed };
    }
    if (type.k === "array") {
      const elemSize = this.sizeOf(type.of);
      return { name, kind: "array", offset: bitOffset / 8, len: type.len ?? 0, elem: this.layoutField("", type.of, 0), elemSize };
    }
    if (type.k === "struct") return { name, kind: "struct", offset: bitOffset / 8, layout: this.layoutDescriptor(type.tag) };
    if (type.k === "float") return { name, kind: "float", offset: bitOffset / 8 };
    return { name, kind: "ptr", offset: bitOffset / 8, size: 4 };
  }

  structTags(): string[] {
    return [...this.ctx.structs.keys()];
  }
}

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

function containsGoto(s: Stmt | undefined, label: string): boolean {
  if (!s) return false;
  switch (s.k) {
    case "goto": return s.label === label;
    case "block": return s.body.some((x) => containsGoto(x, label));
    case "if": return containsGoto(s.then, label) || containsGoto(s.else, label);
    case "while": case "do": case "switch": return containsGoto(s.body, label);
    case "for": return containsGoto(s.body, label);
    default: return false;
  }
}

function lay(t: CType): string {
  return t.k === "struct" ? "$layout_" + safe(t.tag) : "null";
}

function propName(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

function safe(tag: string): string {
  return tag.replace(/\W/g, "_");
}

function wrapPre(pre: string[], code: string): string {
  return pre.length ? "(" + [...pre, code].join(", ") + ")" : code;
}

function isConstType(t: CType): boolean {
  // const no nível de topo (arrays: const do elemento)
  if (t.k === "array") return isConstType(t.of);
  if (t.k === "ptr") return !!t.const;
  return !!(t as { const?: boolean }).const;
}

export function zeroValue(t: CType, tr: Transpiler): string {
  switch (t.k) {
    case "int": case "float": return "0";
    case "ptr": case "func": return "null";
    case "void": return "undefined";
    case "array": {
      const ta = typedArrayName(t.of);
      const len = t.len ?? 0;
      if (ta) return "new " + ta + "(" + len + ")";
      if (t.of.k === "struct") return "R.sarr(Array.from({ length: " + len + " }, () => " + zeroValue(t.of, tr) + "))";
      if (t.of.k === "array") {
        // matriz de escalares: linhas contíguas num só buffer, como no C (CpuSet/DMA sobre a matriz inteira)
        const inner = typedArrayName(t.of.of);
        if (inner && t.of.len !== undefined) return "R.grid(" + inner + ", " + len + ", " + t.of.len + ")";
        return "Array.from({ length: " + len + " }, () => " + zeroValue(t.of, tr) + ")";
      }
      return "new Array(" + len + ").fill(" + zeroValue(t.of, tr) + ")";
    }
    case "struct": return tr.factoryFor(t.tag);
  }
}

function wrapConst(v: number, size: number, signed: boolean): number {
  if (size === 1) return signed ? (v << 24) >> 24 : v & 0xff;
  if (size === 2) return signed ? (v << 16) >> 16 : v & 0xffff;
  if (size === 4) return signed ? v | 0 : v >>> 0;
  return v;
}

function wrapCode(code: string, size: number, signed: boolean): string {
  if (size === 1) return signed ? "(" + code + " << 24 >> 24)" : "(" + code + " & 0xff)";
  if (size === 2) return signed ? "(" + code + " << 16 >> 16)" : "(" + code + " & 0xffff)";
  if (size === 4) return signed ? "(" + code + " | 0)" : "(" + code + " >>> 0)";
  return code;
}

function unsignedWrap(code: string, t: CType): string {
  return t.k === "int" && !t.signed && t.size >= 4 ? "(" + code + " >>> 0)" : code;
}

function fitsIn(from: Extract<CType, { k: "int" }>, to: Extract<CType, { k: "int" }>): boolean {
  if (from.size === to.size && from.signed === to.signed) return true;
  if (to.size > from.size && (to.signed || !from.signed)) return true;
  return false;
}

function promote(t: Extract<CType, { k: "int" }>): CType {
  if (t.size < 4) return T.s32;
  return t;
}

function arith(a: Extract<CType, { k: "int" }>, b: Extract<CType, { k: "int" }>): CType {
  const pa = promote(a) as Extract<CType, { k: "int" }>;
  const pb = promote(b) as Extract<CType, { k: "int" }>;
  if (pa.size === 8 || pb.size === 8) return !pa.signed || !pb.signed ? T.u64 : T.s64;
  if (!pa.signed || !pb.signed) return T.u32;
  return T.s32;
}

function constBinary(op: string, a: number, b: number, t: CType): number | undefined {
  const unsigned = t.k === "int" && !t.signed;
  const u = (x: number) => (unsigned ? x >>> 0 : x);
  switch (op) {
    case "+": return unsigned ? (a + b) >>> 0 : (a + b) | 0;
    case "-": return unsigned ? (a - b) >>> 0 : (a - b) | 0;
    case "*": return unsigned ? Math.imul(a, b) >>> 0 : Math.imul(a, b);
    case "/": return b === 0 ? undefined : Math.trunc(u(a) / u(b));
    case "%": return b === 0 ? undefined : u(a) % u(b);
    case "<<": return unsigned ? (a << b) >>> 0 : a << b;
    case ">>": return unsigned ? a >>> b : a >> b;
    case "&": return unsigned ? (a & b) >>> 0 : a & b;
    case "|": return unsigned ? (a | b) >>> 0 : a | b;
    case "^": return unsigned ? (a ^ b) >>> 0 : a ^ b;
    case "<": return +(u(a) < u(b));
    case ">": return +(u(a) > u(b));
    case "<=": return +(u(a) <= u(b));
    case ">=": return +(u(a) >= u(b));
    case "==": return +(u(a) === u(b));
    case "!=": return +(u(a) !== u(b));
  }
  return undefined;
}

export { CContext };
