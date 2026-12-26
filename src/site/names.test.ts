import assert from "node:assert/strict";
import { test } from "node:test";
import { freeNames } from "./client/map/names.js";

test("mapa cheio: um nome nunca fica em cima de outro, e o seu e o de quem você escolheu ganham", () => {
  const tag = (id: string, x: number, bottom: number, rank = 0) => ({ id, x, bottom, w: 60, h: 21, rank });
  const ids = (tags: ReturnType<typeof tag>[]) => [...freeNames(tags)].map((entry) => entry.id).sort();
  assert.deepEqual(ids([tag("a", 100, 100), tag("b", 300, 100), tag("c", 100, 200)]), ["a", "b", "c"], "longe um do outro, todos aparecem");
  assert.deepEqual(ids([tag("a", 100, 100), tag("eu", 110, 100, 3), tag("escolhido", 120, 100, 2)]), ["eu"], "no mesmo bloco, o seu");
  assert.deepEqual(ids([tag("a", 100, 100), tag("escolhido", 120, 100, 2)]), ["escolhido"]);
  assert.deepEqual(ids([tag("a", 100, 100), tag("b", 110, 105, 1)]), ["b"], "quem já estava à vista continua");
  assert.deepEqual(ids([tag("a", 127, 100), tag("b", 129, 100)]).length, 1, "na divisa da grade também");
  const crowd = Array.from({ length: 150 }, (_, index) => tag(String(index), (index * 37) % 400, (index * 53) % 700));
  const shown = [...freeNames(crowd)];
  for (const a of shown) for (const b of shown) assert.ok(a === b || Math.abs(a.x - b.x) >= 60 || Math.abs(a.bottom - b.bottom) >= 21);
  for (const entry of crowd) assert.ok(shown.some((other) => Math.abs(entry.x - other.x) < 62 && Math.abs(entry.bottom - other.bottom) < 22), "quem some tem outro nome no lugar");
});
