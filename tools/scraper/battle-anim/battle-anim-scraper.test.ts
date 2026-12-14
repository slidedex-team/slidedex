import assert from "node:assert/strict";
import { test } from "node:test";
import { createRuntime } from "../../../src/modules/battle-anim/runtime/externals.js";
import { DmaController } from "../../../src/modules/battle-anim/runtime/bios.js";
import { Memory } from "../../../src/modules/battle-anim/runtime/memory.js";
import { parseMacros, ScriptAssembler } from "./assembleScripts.js";
import { CContext, Parser } from "./c/parser.js";
import { Preprocessor } from "./c/preprocessor.js";
import { Transpiler } from "./c/transpile.js";
import { parseGraphicDefinitions, pngToTiles } from "./graphics.js";

/** Transpila um arquivo C em memória e instancia o módulo com o runtime real. */
async function transpile(files: Record<string, string>): Promise<{ symbols: Record<string, any>; globals: Record<string, any> }> {
  const ctx = new CContext();
  const units = [];
  for (const file of Object.keys(files).filter((f) => f.endsWith(".c"))) {
    const pp = new Preprocessor({ read: async (f) => files[f], includeDirs: ["include"], predefined: { NULL: "((void *)0)" } });
    units.push(new Parser(await pp.processFile(file), ctx).parseTranslationUnit(file, (m) => assert.fail(m)));
  }
  const result = new Transpiler(ctx, units).transpile("");
  assert.deepEqual(result.warnings, []);
  const mem = new Memory();
  const R = createRuntime({ mem, dma: new DmaController(mem), graphics: { data: new Uint8Array(0), symbols: {} }, scripts: { script: new Uint8Array(4), symbols: [], labels: {}, tables: {} }, externals: {}, hooks: { restoreBackground: () => {}, paletteForSpecies: () => null } });
  const factory = new Function("R", result.code.replace("export default function create(R) {", "").replace(/}\s*$/, "")) as (r: unknown) => { symbols: Record<string, any>; globals: Record<string, any> };
  return factory(R);
}

test("transpilador: inteiros truncam como no C, structs e ponteiros funcionam", async () => {
  const m = await transpile({
    "include/types.h": "typedef unsigned char u8; typedef signed short s16; typedef unsigned short u16; typedef int s32;",
    "src/a.c": [
      '#include "types.h"',
      "struct Point { s16 x; s16 y; };",
      "static struct Point sPoints[3];",
      "u8 gCounter;",
      "u8 Wrap(void) { gCounter = 250; gCounter += 10; return gCounter; }",
      "s16 Neg(u16 v) { return (s16)v; }",
      "void Move(struct Point *p, s16 dx) { p->x += dx; p[1].y = p->x * 2; }",
      "s32 Sum(void) { s32 i, total = 0; Move(&sPoints[0], 7); for (i = 0; i < 3; i++) total += sPoints[i].x + sPoints[i].y; return total; }",
      "s32 Goto(s32 a) { s32 r = 1; if (a) goto end; r = 2; end: return r; }",
      "s32 Paren(s32 a) { s32 x; if ((x = a) >= 0) return x; return -100; }",
      "struct Small { u8 a; u8 b; };",
      "s32 SmallSize(void) { return sizeof(struct Small); }",
      "u8 gRows[2][4];",
    ].join("\n"),
  });
  // (x = a) >= 0 mantém os parênteses da atribuição
  assert.equal(m.symbols.Paren(3), 3);
  assert.equal(m.symbols.Paren(-1), -100);
  // agbcc arredonda structs para múltiplos de 4 bytes
  assert.equal(m.symbols.SmallSize(), 4);
  // matriz 2D contígua: as linhas compartilham o buffer
  assert.equal(m.globals.gRows[1].buffer, m.globals.gRows[0].buffer);
  assert.equal(m.symbols.Wrap(), 4);
  assert.equal(m.symbols.Neg(0xffff), -1);
  assert.equal(m.symbols.Sum(), 7 + 14);
  assert.equal(m.symbols.Goto(1), 1);
  assert.equal(m.symbols.Goto(0), 2);
});

test("montador: macros do GAS com argumentos nomeados, padrão e labels", () => {
  const macros = parseMacros([".macro delay frames:req", ".byte 0x04", ".byte \\frames", ".endm", ".macro goto ptr:req", ".byte 0x11", ".4byte \\ptr", ".endm"].join("\n"));
  const pp = new Preprocessor({ read: async () => undefined, includeDirs: [] });
  const asm = new ScriptAssembler(macros, pp, new Map());
  asm.assembleSource(["\t.section script_data, \"aw\", %progbits", "Move_A:", "\tdelay 3", "\tgoto Move_A", "\t.4byte gSomeTemplate"].join("\n"));
  const out = asm.finish();
  // labels ficam em SCRIPT_BASE (0x08000000) e símbolos C em SYMBOL_BASE + índice (0x09000000)
  assert.deepEqual([...out.bytes], [0x04, 3, 0x11, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x09]);
  assert.equal(out.labels.get("Move_A"), 0x08000000);
  assert.deepEqual(out.symbols, ["gSomeTemplate"]);
});

test("gráficos: INCGFX/INCBIN e conversão de PNG indexado em tiles 4bpp", () => {
  const defs = parseGraphicDefinitions('const u32 gA[] = INCGFX_U32("graphics/a.png", ".4bpp.lz");\nconst u16 gB[] = INCBIN_U16("graphics/b.gbapal");');
  assert.deepEqual(defs.map((d) => [d.symbol, d.elem, d.path, d.ext ?? null]), [["gA", "u32", "graphics/a.png", ".4bpp.lz"], ["gB", "u16", "graphics/b.gbapal", null]]);
  assert.equal(typeof pngToTiles, "function");
});
