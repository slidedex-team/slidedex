import assert from "node:assert/strict";
import { test } from "node:test";
import { remember } from "./boundedMap.js";

test("Map com limite: o mais recente fica, os mais antigos saem, e usar de novo conta como recente", () => {
  const map = new Map<string, number>();
  for (let index = 0; index < 5; index++) remember(map, "k" + index, index, 3);
  assert.deepEqual([...map.keys()], ["k2", "k3", "k4"]);
  remember(map, "k2", 20, 3);
  remember(map, "k5", 5, 3);
  assert.deepEqual([...map.entries()], [["k4", 4], ["k2", 20], ["k5", 5]]);
});
