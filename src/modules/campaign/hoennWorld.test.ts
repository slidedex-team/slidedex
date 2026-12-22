import assert from "node:assert/strict";
import { test } from "node:test";
import { cellBehavior, cellEncounter, isSurfable, loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const maps = Object.values(world.maps);
const total = (count: (map: (typeof maps)[number]) => number) => maps.reduce((sum, map) => sum + count(map), 0);

test("loadWorld devolve o mundo de cada região, e Kanto continua sendo o padrão", () => {
  assert.equal(world.region, "hoenn");
  assert.equal(loadWorld("hoenn"), world);
  assert.equal(loadWorld().region, "kanto");
  assert.equal(loadWorld(), loadWorld("kanto"));
  assert.ok(world.maps.MAP_LITTLEROOT_TOWN && !world.maps.MAP_PALLET_TOWN);
  assert.ok(!loadWorld().maps.MAP_LITTLEROOT_TOWN);
});

test("os mapas de Hoenn são os do pokeemerald (data/maps e layouts.json), sem os que o jogo não usa", () => {
  assert.equal(maps.length, 503);
  assert.equal(total((map) => map.objects.length), 2851);
  assert.equal(total((map) => map.warps.length), 1305);
  assert.equal(total((map) => map.coords.length), 289);
  assert.equal(total((map) => map.weatherCoords?.length ?? 0), 86);
  assert.equal(total((map) => map.connections.length), 134);
  assert.equal(maps.filter((map) => map.dive).length, 7);
  assert.equal(maps.filter((map) => map.emerge).length, 7);
  const bgs = (type: string) => total((map) => map.bgs.filter((bg) => bg.type === type).length);
  assert.deepEqual([bgs("sign"), bgs("hidden_item"), bgs("secret_base")], [533, 112, 75]);
  for (const map of maps) assert.equal(map.cells.length, map.width * map.height, map.id);
});

test("os encontros de Hoenn são os de wild_encounters.json, e os blocos com Pokémon vêm do comportamento", () => {
  const tables = (kind: "land" | "water" | "fishing" | "rockSmash") => maps.filter((map) => map.encounters?.[kind]).length;
  assert.deepEqual([tables("land"), tables("water"), tables("fishing"), tables("rockSmash")], [84, 55, 53, 6]);
  assert.equal(total((map) => Object.values(map.encounters ?? {}).reduce((sum, table) => sum + table.mons.length, 0)), 1843);
  assert.deepEqual(world.maps.MAP_ROUTE101!.encounters!.land!.mons[0], { min: 2, max: 2, species: "SPECIES_WURMPLE" });
  for (const cell of world.maps.MAP_ROUTE119!.cells) {
    const behavior = cellBehavior(cell);
    if (behavior === world.behaviors.MB_TALL_GRASS || behavior === world.behaviors.MB_LONG_GRASS) assert.equal(cellEncounter(cell), 1);
    if (cellEncounter(cell) === 2) assert.ok(isSurfable(world, cell));
  }
});

test("todo warp, conexão e Dive de Hoenn leva a um mapa e a uma porta que existem", () => {
  for (const map of maps) {
    for (const warp of map.warps) {
      if (warp.dest === "MAP_DYNAMIC") continue;
      assert.ok(world.maps[warp.dest]?.warps[warp.destWarp], map.id + " -> " + warp.dest + " " + warp.destWarp);
    }
    for (const connection of map.connections) assert.ok(world.maps[connection.map], map.id + " -> " + connection.map);
    if (map.dive) assert.equal(world.maps[map.dive]?.emerge, map.id);
    if (map.emerge) assert.equal(world.maps[map.emerge]?.dive, map.id);
  }
});

test("todo script e toda fala dos mapas de Hoenn existem", () => {
  const known = (label: string) => world.scripts.scripts[label] !== undefined || world.scripts.next[label] !== undefined;
  for (const map of maps) {
    for (const object of map.objects) assert.ok(object.script === "0x0" || known(object.script), object.script);
    for (const bg of map.bgs) assert.ok(!bg.script || bg.script === "0x0" || known(bg.script), String(bg.script));
    for (const coord of map.coords) assert.ok(coord.script === "0x0" || known(coord.script), coord.script);
    for (const object of map.objects) assert.ok(world.graphics[object.gfx] || /^OBJ_EVENT_GFX_(VAR_|BERRY_TREE)/.test(object.gfx), object.gfx);
  }
  for (const [label, commands] of Object.entries(world.scripts.scripts)) {
    for (const [op, text] of commands) if (op === "msgbox" && /_Text_/.test(text!)) assert.ok(world.texts[text!] !== undefined, label + ": " + text);
  }
});
