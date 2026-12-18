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

test("Fame Checker sem as dicas do GBA: a faixa de cima (FCWINDOWID_UIHELP) fica sem {START}VER, {DPAD}MOVER, {A}OK...", async () => {
  const icons = [null, null, null, null, null, null];
  const images = await Promise.all([
    composeFameChecker(world, screen(0)),
    composeFameChecker(world, screen(0, { icons: ["OBJ_EVENT_GFX_PROF_OAK", null, null, null, null, null] })),
    composeFameChecker(world, screen(0, { mode: "reading", icons: ["OBJ_EVENT_GFX_PROF_OAK", null, null, null, null, null], fact: 0, location: "PALLET TOWN", object: "MÃE" })),
    composeFameChecker(world, screen(1, { mode: "pick", icons })),
  ]);
  for (const image of images) {
    // a letra branca e a sombra cinza das dicas (6,0; 24x2 tiles): nenhum pixel na faixa
    for (let y = 0; y < 16; y++) {
      for (let x = 48; x < 240; x++) {
        const at = (y * 240 + x) * 4;
        const rgb = [image.data[at], image.data[at + 1], image.data[at + 2]];
        assert.notDeepEqual(rgb, [255, 255, 255], "dica em " + x + "," + y);
        assert.notDeepEqual(rgb, [98, 98, 98], "sombra da dica em " + x + "," + y);
      }
    }
  }
});
