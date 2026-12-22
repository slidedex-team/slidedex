import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { RgbaImage } from "../battle-render/image.js";
import { hoennManifest } from "./kit.js";
import { composeEmeraldPokenavScreen, conditionGraph, conditionLength, conditionSparkles, POKENAV_CONDITION_OPTIONS, POKENAV_SEARCH_OPTIONS, pokenavMainOptions, ribbonGrid, type EmeraldPokenavScreen } from "./pokenav.js";
import { hoennRegion } from "./region.js";

const bytes = (image: RgbaImage) => Buffer.from(image.data).toString("base64");
const flags = ["FLAG_VISITED_LITTLEROOT_TOWN"];
const none = { cool: 0, beauty: 0, cute: 0, smart: 0, tough: 0 };
const full = { cool: 255, beauty: 255, cute: 255, smart: 255, tough: 255 };
const mon = { name: "TREECKO", gender: "male", level: 5, pic: "assets/pokemon/0252-treecko/default/emerald/front.png" } as const;
const entries = Array.from({ length: 10 }, (_, i) => ({ title: "JOVEM", name: "CALVIN " + i, rematch: i === 1 }));

test("o PokéNav: cada tela sai em 240x160 e diferente das outras", async () => {
  const options = { list: ["call", "check"], cursor: 0 } as const;
  const screens: EmeraldPokenavScreen[] = [
    { mode: "menu", menu: "main", options: pokenavMainOptions([]), cursor: 0 },
    { mode: "menu", menu: "main", options: pokenavMainOptions([]), cursor: 1 },
    { mode: "menu", menu: "main", options: pokenavMainOptions([]), cursor: 1, rematchNearby: true },
    { mode: "menu", menu: "main", options: pokenavMainOptions([]), cursor: 1, noRibbons: true },
    { mode: "menu", menu: "condition", options: POKENAV_CONDITION_OPTIONS, cursor: 0 },
    { mode: "menu", menu: "search", options: POKENAV_SEARCH_OPTIONS, cursor: 4 },
    { mode: "map", zoom: false, cursor: { x: 4, y: 11 }, player: { x: 4, y: 11 }, gender: "male", flags },
    { mode: "map", zoom: true, cursor: { x: 4, y: 11 }, player: { x: 4, y: 11 }, gender: "male", flags },
    { mode: "map", zoom: true, cursor: { x: 4, y: 11 }, player: { x: 4, y: 11 }, gender: "male", flags: [] },
    { mode: "map", zoom: true, cursor: { x: 4, y: 11 }, player: { x: 4, y: 11 }, gender: "male", flags, legend: 4 },
    { mode: "map", zoom: false, away: "MAPSEC_BIRTH_ISLAND", gender: "male", flags },
    { mode: "condition", mon: { ...mon, condition: none, sheen: 0 }, party: { size: 2, index: 0 } },
    { mode: "condition", mon: { ...mon, condition: full, sheen: 0 }, party: { size: 2, index: 0 } },
    { mode: "condition", mon: { ...mon, condition: full, sheen: 0 }, found: { by: "cool", rank: 1 } },
    { mode: "search-results", by: "cute", mons: [mon], cursor: 0, rank: 1 },
    { mode: "match-call", entries, cursor: 0, battles: 3 },
    { mode: "match-call", entries, cursor: 9, battles: 3 },
    { mode: "match-call", entries, cursor: 0, battles: 3, options },
    { mode: "match-call", entries, cursor: 0, battles: 3, options, call: { text: "Oi!" } },
    { mode: "match-call", entries, cursor: 0, battles: 3, options, call: "close-by" },
    { mode: "match-call-check", entry: entries[0]!, strategy: "A.", pokemon: "B.", introduction: ["C", "D"] },
    { mode: "ribbon-list", mons: [{ ...mon, ribbons: 2 }], cursor: 0 },
    { mode: "ribbons", mon, index: 0, total: 1, ribbons: ["champion", "effort"] },
    { mode: "ribbons", mon, index: 0, total: 1, ribbons: ["champion", "effort"], selected: { ribbon: "effort" } },
  ];
  const images = await Promise.all(screens.map(composeEmeraldPokenavScreen));
  for (const image of images) assert.deepEqual([image.width, image.height], [240, 160]);
  assert.equal(new Set(images.map(bytes)).size, screens.length);
});

test("o menu do PokéNav cresce com o Match Call e as fitas", () => {
  assert.deepEqual(pokenavMainOptions(["FLAG_SYS_RIBBON_GET"]), ["hoenn-map", "condition"]);
  assert.deepEqual(pokenavMainOptions(["FLAG_ADDED_MATCH_CALL_TO_POKENAV"]), ["hoenn-map", "condition", "match-call"]);
  assert.deepEqual(pokenavMainOptions(["FLAG_ADDED_MATCH_CALL_TO_POKENAV", "FLAG_SYS_RIBBON_GET"]), ["hoenn-map", "condition", "match-call", "ribbons"]);
});

test("o gráfico da condição: de 4 a 35 pixels, dentro do pentágono e sem buraco no meio", () => {
  assert.deepEqual([0, 1, 5, 7, 128, 254, 255].map(conditionLength), [4, 5, 9, 10, 27, 34, 35]);
  assert.deepEqual([0, 28, 29, 254, 255].map(conditionSparkles), [1, 1, 2, 9, 10]);
  for (const cool of [0, 90, 255])
    for (const beauty of [0, 90, 255])
      for (const cute of [0, 90, 255])
        for (const smart of [0, 90, 255])
          for (const tough of [0, 90, 255]) {
            const spans = conditionGraph({ cool, beauty, cute, smart, tough });
            for (const [y, left, right] of spans) assert.ok(y >= 56 && y < 121 && left >= 120 && left < right && right <= 191, JSON.stringify({ cool, beauty, cute, smart, tough, y, left, right }));
            const rows = new Set(spans.map(([y]) => y));
            assert.equal(rows.size, Math.max(...rows) - Math.min(...rows) + 1);
            assert.ok(rows.has(91));
          }
});

test("as fitas ficam em linhas de 9, com as de presente na quarta", () => {
  const grid = ribbonGrid(["world", "effort", "champion", "cool-super", "cool-normal"]);
  assert.deepEqual(grid.map(({ ribbon, column, row }) => [ribbon, column, row]), [["champion", 0, 0], ["cool-normal", 1, 0], ["cool-super", 2, 0], ["effort", 3, 0], ["world", 0, 3]]);
});

test("o zoom do mapa tem o desenho de cada casa das 16 cidades e os lugares das rotas", () => {
  const { cities, landmarks } = hoennManifest<{ cities: Record<string, string[]>; landmarks: { section: string; places: { name: string }[] }[] }>("pokenav");
  const towns = hoennRegion().sections.filter(({ id }) => /_(TOWN|CITY)$/.test(id)).map(({ id }) => id);
  const cells = hoennRegion().layout.flat();
  for (const id of towns.filter((town) => cells.includes(town))) {
    assert.equal(cities[id]?.length, cells.filter((cell) => cell === id).length, id);
    for (const file of cities[id]!) assert.ok(existsSync("assets/hoenn/pokenav/" + file + ".png"), file);
  }
  assert.equal(Object.keys(cities).length, 16);
  assert.ok(landmarks.length > 40 && landmarks.every(({ section, places }) => cells.includes(section) && places.every(({ name }) => name)));
});
