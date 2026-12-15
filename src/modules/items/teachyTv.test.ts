import assert from "node:assert/strict";
import { test } from "node:test";
import { teachyTvPrograms } from "./teachyTv.js";

test("Teachy TV: 4 programas sem o TM Case e 6 com ele, cada um com abertura, explicação e encerramento", () => {
  assert.deepEqual(teachyTvPrograms(false).map((program) => program.id), ["battle", "status", "matchups", "catching"]);
  const all = teachyTvPrograms(true);
  assert.deepEqual(all.map((program) => program.id), ["battle", "status", "matchups", "catching", "tms", "register"]);
  for (const program of all) {
    assert.ok(program.pages.length >= 3, program.id);
    assert.match(program.pages[0]!.join(" "), /Poké Dude/);
    assert.ok(program.pages.every((page) => page.length && page.every((line) => line.trim() && !/—/.test(line))), program.id);
  }
});
