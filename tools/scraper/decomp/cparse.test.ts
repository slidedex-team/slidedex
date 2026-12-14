import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, parseCString, parseDefines, parseDesignatedArray, parseList, parseStruct } from "./cparse.js";

test("define e expressões", () => {
  const defines = parseDefines("#define A 3\n#define B (A + 1) // comentário\n#define C 0xFF\n#define D B << 2");
  assert.equal(defines.get("B"), 4);
  assert.equal(defines.get("C"), 255);
  assert.equal(defines.get("D"), 16);
  assert.equal(evaluate("UNKNOWN + 1", defines), undefined);
  const withEnum = parseDefines("enum {\n  ITEM_NONE,\n  ITEM_A, // x\n  ITEM_B = 10,\n  ITEM_C,\n};\n#define FIRST ITEM_A");
  assert.deepEqual([withEnum.get("ITEM_A"), withEnum.get("ITEM_B"), withEnum.get("ITEM_C"), withEnum.get("FIRST")], [1, 10, 11, 1]);
});

test("array com designated initializers", () => {
  const source = `
    const struct X gThings[COUNT] =
    {
        [THING_A] = { .power = 40, .flags = FLAG_A | FLAG_B, .types = { TYPE_FIRE, TYPE_FIRE }, .name = _("A, B") },
        /* comentário */
        [THING_B] = {{EVO_LEVEL, 16, SPECIES_Y}, {EVO_ITEM, ITEM_Z, SPECIES_W}},
    };`;
  const entries = parseDesignatedArray(source, "gThings");
  assert.deepEqual([...entries.keys()], ["THING_A", "THING_B"]);
  const a = parseStruct(entries.get("THING_A")!);
  assert.equal(a.power, "40");
  assert.equal(a.flags, "FLAG_A | FLAG_B");
  assert.deepEqual(parseList(a.types!), ["TYPE_FIRE", "TYPE_FIRE"]);
  assert.equal(parseCString(a.name!), "A, B");
  assert.deepEqual(parseList(entries.get("THING_B")!).map(parseList), [
    ["EVO_LEVEL", "16", "SPECIES_Y"],
    ["EVO_ITEM", "ITEM_Z", "SPECIES_W"],
  ]);
});
