import assert from "node:assert/strict";
import { test } from "node:test";
import type { RgbaImage } from "../battle-render/image.js";
import { loadWorld } from "../campaign/world.js";
import { composeFameChecker, type FameCheckerScreen } from "./index.js";

const world = loadWorld();
const persons = ["ProfOak", "Daisy", "Brock"].map((key) => ({ key, name: key.toUpperCase(), silhouette: false }));
const screen = (cursor: number, extra: Partial<FameCheckerScreen> = {}): FameCheckerScreen => ({ mode: "main", persons, cursor, icons: [null, null, null, null, null, null], ...extra });

function same(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) {
    const start = (py * a.width + x) * 4;
    if (Buffer.compare(Buffer.from(a.data.subarray(start, start + width * 4)), Buffer.from(b.data.subarray(start, start + width * 4))) !== 0) return false;
  }
  return true;
}

test("Fame Checker sem o \"Cancelar\" (padrão): o cursor do fim fica na última pessoa", async () => {
  const [end, last, cancel] = await Promise.all([composeFameChecker(world, screen(persons.length)), composeFameChecker(world, screen(persons.length - 1)), composeFameChecker(world, screen(persons.length, { cancel: true }))]);
  assert.ok(same(end, last, 0, 0, 240, 160), "cursor além da lista = última pessoa");
  // a lista (FCWINDOWID_LIST em 8,24 com 64x80): com cancel: true o "Cancelar" volta no fim
  assert.ok(!same(end, cancel, 8, 24, 64, 80));
});
