import assert from "node:assert/strict";
import { test } from "node:test";
import type { RgbaImage } from "../battle-render/image.js";
import { composeEmeraldDexScreen, cryWave, emeraldDexData, type EmeraldDexMon, type EmeraldDexRow, type EmeraldDexScreen } from "./dex.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { emeraldKit, wrap } from "./kit.js";
import { composeHoennMap } from "../region-map-render/hoenn.js";
import type { RegionMapWorld } from "../region-map-render/index.js";
import { hoennPlaceNames, hoennPlayerPosition, hoennSectionAt, hoennSectionType, isOffHoennMap, visibleSection } from "./region.js";

const bytes = (image: RgbaImage) => Buffer.from(image.data).toString("base64");
const pixel = (image: RgbaImage, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
const mon = (extra: Partial<EmeraldDexMon> = {}): EmeraldDexMon => ({ number: 1, dex: 252, name: "TREECKO", caught: true, pic: "assets/pokemon/0252-treecko/default/emerald/front.png", ...extra });
const row = (number: number, seen = true): EmeraldDexRow => ({ ...mon({ number }), seen });
const list = (extra: Partial<Extract<EmeraldDexScreen, { mode: "list" }>> = {}): EmeraldDexScreen => ({ mode: "list", rows: [row(1), row(2, false), row(3)], cursor: 0, counts: { hoenn: { seen: 2, owned: 2 } }, ...extra });
const entry = (caught: boolean, extra: object = {}): EmeraldDexScreen => ({ mode: "entry", mon: { ...mon({ caught }), category: "POKéMON LAGARTIXA", height: "0,5 m", weight: "5,0 kg", flavor: "Uma descrição." }, ...extra });

test("os textos do Emerald, do Ruby e do Sapphire cabem nas 4 linhas de 224 pixels, na fonte normal ou na estreita", async () => {
  const [data, text, kit] = [await GameData.load(), await Translations.load(), await emeraldKit()];
  for (const edition of ["emerald", "ruby", "sapphire"] as const) {
    const cut = data.allSpecies.filter((entry) => wrap(kit, "narrow", text.speciesFlavor(entry, "hoenn", edition) ?? "", 224, 99).split("\n").length > 4);
    assert.deepEqual(cut.map((entry) => entry.dex + " " + entry.name), [], edition);
  }
});

test("a Pokédex do Emerald: cada tela sai em 240x160 e diferente das outras", async () => {
  const values = { name: "ABC", color: "VERDE", type1: "FOGO", type2: "NENHUM", order: "ORDEM", mode: "HOENN" };
  const screens: EmeraldDexScreen[] = [
    list(),
    list({ cursor: 1 }),
    list({ cursor: 2 }),
    { ...list(), national: true, counts: { hoenn: { seen: 2, owned: 2 }, national: { seen: 9, owned: 4 } } } as EmeraldDexScreen,
    { ...list(), results: true },
    entry(true),
    entry(false),
    entry(true, { registered: true }),
    { mode: "area", sections: ["MAPSEC_ROUTE_101"], markers: [] },
    { mode: "area", sections: [], markers: ["MAPSEC_GRANITE_CAVE"] },
    { mode: "area", sections: [], markers: [] },
    { mode: "cry", mon: mon() },
    { mode: "size", mon: mon(), player: { name: "MAY", pic: "assets/battle/emerald/trainers/front/may.png" } },
    { mode: "search", tab: "search", field: "name", values, description: "Lista." },
    { mode: "search", tab: "shift", field: "order", values, description: "Lista." },
    { mode: "search", tab: "search", field: "type1", values, description: "Lista.", options: { titles: ["NENHUM", "FOGO"], cursor: 1 } },
    { mode: "search", tab: "search", field: "name", values, description: "Lista.", national: true },
  ];
  const images = await Promise.all(screens.map(composeEmeraldDexScreen));
  for (const image of images) assert.deepEqual([image.width, image.height], [240, 160]);
  assert.equal(new Set(images.map(bytes)).size, screens.length);
});

test("a ÁREA acende a casa da rota e deixa o resto do mapa igual", async () => {
  const [dark, lit] = await Promise.all([[], ["MAPSEC_ROUTE_101"]].map((sections) => composeEmeraldDexScreen({ mode: "area", sections, markers: ["MAPSEC_GRANITE_CAVE"] })));
  // Route 101 em (4, 10): o pixel 8 * 5, 8 * 12 + 8
  assert.equal(hoennSectionAt(4, 10), "MAPSEC_ROUTE_101");
  assert.notDeepEqual(pixel(lit!, 44, 108), pixel(dark!, 44, 108));
  assert.deepEqual(pixel(lit!, 150, 60), pixel(dark!, 150, 60));
});

test("os dados da Pokédex: 386 tamanhos e as três ordens completas", () => {
  const { sizes, orders, glow } = emeraldDexData();
  for (let dex = 1; dex <= 386; dex++) assert.ok(sizes[dex], "sem tamanho: " + dex);
  assert.deepEqual([orders.weight.length, orders.height.length], [386, 386]);
  for (const order of Object.values(orders)) assert.ok(order.every((dex) => Number.isInteger(dex) && dex > 0));
  assert.ok(glow.map.every((tile) => tile >= 0));
});

test("a onda do grito ocupa a tela e o ponteiro não passa do fim do medidor", () => {
  for (const dex of [1, 25, 252, 289, 386]) {
    const { points, needle } = cryWave(dex);
    assert.equal(points.length, 240);
    assert.ok(points.every((y) => y >= 0 && y <= 55));
    assert.ok(new Set(points).size > 5);
    assert.ok(needle >= -32 && needle <= 32);
  }
});

test("o mapa de Hoenn: a casa do jogador, as seções e o Fly", async () => {
  const world: RegionMapWorld = {
    MAP_ROUTE110: { type: "MAP_TYPE_ROUTE", width: 40, height: 100, mapsec: "MAPSEC_ROUTE_110" },
    MAP_LITTLEROOT_TOWN: { type: "MAP_TYPE_TOWN", width: 20, height: 20, mapsec: "MAPSEC_LITTLEROOT_TOWN" },
    MAP_HOUSE: { type: "MAP_TYPE_INDOOR", width: 10, height: 10, mapsec: "MAPSEC_LITTLEROOT_TOWN" },
    MAP_CAVE: { type: "MAP_TYPE_UNDERGROUND", width: 30, height: 30, mapsec: "MAPSEC_GRANITE_CAVE", allowEscaping: true },
    MAP_BIRTH: { type: "MAP_TYPE_OCEAN_ROUTE", width: 30, height: 30, mapsec: "MAPSEC_BIRTH_ISLAND" },
  };
  const at = (map: string, x: number, y: number, extra: object = {}) => hoennPlayerPosition(world, { flags: [], vars: {}, map, x, y, ...extra });
  const top = at("MAP_ROUTE110", 5, 5);
  const bottom = at("MAP_ROUTE110", 5, 99);
  assert.equal(hoennSectionAt(top.x, top.y), "MAPSEC_ROUTE_110");
  assert.ok(bottom.y > top.y);
  const town = at("MAP_LITTLEROOT_TOWN", 5, 5);
  assert.deepEqual(town, { mapsec: "MAPSEC_LITTLEROOT_TOWN", x: 4, y: 11 });
  assert.deepEqual(at("MAP_HOUSE", 3, 3, { escapeWarp: { map: "MAP_LITTLEROOT_TOWN", x: 5, y: 8 } }), town);
  assert.deepEqual(at("MAP_CAVE", 3, 3, { escapeWarp: { map: "MAP_LITTLEROOT_TOWN", x: 5, y: 8 } }), town);
  assert.ok(isOffHoennMap(world.MAP_BIRTH!.mapsec) && !isOffHoennMap(world.MAP_CAVE!.mapsec));
  assert.equal(visibleSection("MAPSEC_UNDERWATER_124"), "MAPSEC_ROUTE_124");
  assert.equal(visibleSection("MAPSEC_MARINE_CAVE", 9), "MAPSEC_ROUTE_105");
  assert.deepEqual(["MAPSEC_OLDALE_TOWN", "MAPSEC_BATTLE_FRONTIER", "MAPSEC_ROUTE_101"].map((id) => hoennSectionType(id, [])), ["not-visited", "none", "route"]);
  assert.equal(hoennSectionType("MAPSEC_OLDALE_TOWN", ["FLAG_VISITED_OLDALE_TOWN"]), "visited");
  const league = ["FLAG_LANDMARK_POKEMON_LEAGUE"];
  assert.deepEqual([hoennPlaceNames(27, 8, []), hoennPlaceNames(27, 8, league)[1], hoennPlaceNames(27, 9, league)[1]], [["EVER GRANDE CITY"], "LIGA POKéMON", "CENTRO POKéMON"]);
  const fly = (flags: string[]) => composeHoennMap({ mode: "fly", cursor: { x: 4, y: 9 }, player: { x: 4, y: 11 }, gender: "male", flags });
  assert.notEqual(bytes(await fly([])), bytes(await fly(["FLAG_VISITED_SLATEPORT_CITY"])));
});
