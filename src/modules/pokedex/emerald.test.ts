import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../gamedata/GameData.js";
import type { AreaContext } from "./dex.js";
import { EMERALD_DEX_ORDERS, emeraldDexNumber, emeraldDexRows, emeraldSpeciesAreas, HOENN_DEX_COUNT, hoennCount, searchEmeraldDex } from "./emerald.js";

const data = await GameData.load();
const species = (dex: number) => data.species(dex);
const flags = (seen: number[], caught: number[], national = false) => ({ seen: new Set([...seen, ...caught]), caught: new Set(caught), national });
const [TREECKO, GROVYLE, TORCHIC, PIKACHU, BULBASAUR, WYNAUT, FEEBAS, LATIAS] = [252, 253, 255, 25, 1, 360, 349, 380] as const;

test("a lista de Hoenn vai do 001 ao último visto, pelo número de Hoenn", () => {
  const rows = emeraldDexRows("hoenn", "numerical", flags([TORCHIC, BULBASAUR], [TREECKO]), species);
  assert.deepEqual(rows, [
    { dex: TREECKO, seen: true, caught: true },
    { dex: GROVYLE, seen: false, caught: false },
    { dex: 254, seen: false, caught: false },
    { dex: TORCHIC, seen: true, caught: false },
  ]);
  assert.deepEqual(rows.map(({ dex }) => emeraldDexNumber(dex, "hoenn", species)), [1, 2, 3, 4]);
  assert.equal(emeraldDexNumber(TREECKO, "national", species), TREECKO);
  assert.equal(emeraldDexRows("hoenn", "numerical", flags([386], []), species).length, HOENN_DEX_COUNT);
  assert.deepEqual(emeraldDexRows("hoenn", "numerical", flags([], []), species), []);
  assert.equal(hoennCount(new Set([TREECKO, PIKACHU, BULBASAUR]), species), 2);
});

test("a lista Nacional começa no primeiro visto e só existe com a National Dex", () => {
  const seen = flags([PIKACHU, 28], [], true);
  assert.deepEqual(emeraldDexRows("national", "numerical", seen, species).map(({ dex }) => dex), [25, 26, 27, 28]);
  assert.equal(emeraldDexRows("national", "numerical", { ...seen, national: false }, species).at(-1)!.dex, PIKACHU);
  assert.equal(emeraldDexRows("national", "numerical", { ...seen, national: false }, species)[0]!.dex, TREECKO);
});

test("as outras ordens: a alfabética com os vistos, peso e altura só com os capturados", () => {
  const dex = flags([PIKACHU], [TREECKO, TORCHIC, GROVYLE]);
  const list = Object.fromEntries(EMERALD_DEX_ORDERS.map((order) => [order, emeraldDexRows("hoenn", order, dex, species).map((row) => row.dex)]));
  assert.deepEqual(list.alphabetical, [GROVYLE, PIKACHU, TORCHIC, TREECKO]);
  assert.deepEqual(list.lightest, [TORCHIC, TREECKO, GROVYLE]);
  assert.deepEqual(list.heaviest, [GROVYLE, TREECKO, TORCHIC]);
  assert.deepEqual(list.smallest, [TORCHIC, TREECKO, GROVYLE]);
  assert.deepEqual(list.tallest, [GROVYLE, TREECKO, TORCHIC]);
});

test("a busca filtra por letra, cor e tipo", () => {
  const dex = flags([PIKACHU], [TREECKO, TORCHIC, GROVYLE, 257]);
  const search = (extra: object) => searchEmeraldDex({ mode: "hoenn", order: "numerical", ...extra }, dex, species).map((row) => row.dex);
  assert.deepEqual(search({}), [TREECKO, GROVYLE, TORCHIC, 257, PIKACHU]);
  assert.deepEqual(search({ letters: "STU" }), [TREECKO, TORCHIC]);
  assert.deepEqual(search({ color: "red" }), [TORCHIC, 257]);
  assert.deepEqual(search({ types: ["fire"] }), [TORCHIC, 257]);
  assert.deepEqual(search({ types: ["fighting", "fire"] }), [257]);
  assert.deepEqual(search({ types: ["electric"] }), [], "pelo tipo, só os capturados");
});

test("a ÁREA acende cidades e rotas e marca as cavernas já descobertas", () => {
  const land = (...names: string[]) => ({ land: { mons: names.map((name) => ({ species: "SPECIES_" + name })) } });
  const context = (extra: Partial<AreaContext> = {}): AreaContext => ({
    flags: [],
    maps: {
      MAP_ROUTE101: { mapsec: "MAPSEC_ROUTE_101", encounters: land("WURMPLE") },
      MAP_ROUTE119: { mapsec: "MAPSEC_ROUTE_119", encounters: land("ODDISH") },
      MAP_UNDERWATER_ROUTE124: { mapsec: "MAPSEC_UNDERWATER_124", encounters: land("CLAMPERL") },
      MAP_GRANITE_CAVE_1F: { mapsec: "MAPSEC_GRANITE_CAVE", encounters: land("ZUBAT", "WYNAUT") },
      MAP_GRANITE_CAVE_B1F: { mapsec: "MAPSEC_GRANITE_CAVE", encounters: land("ZUBAT") },
      MAP_SKY_PILLAR_1F: { mapsec: "MAPSEC_SKY_PILLAR", encounters: land("ZUBAT") },
    },
    dexOf: (name) => species(data.species(name.replace("SPECIES_", "").toLowerCase())?.dex ?? 0)?.dex,
    ...extra,
  });
  assert.deepEqual(emeraldSpeciesAreas(265, context()), { sections: ["MAPSEC_ROUTE_101"], markers: [] });
  assert.deepEqual(emeraldSpeciesAreas(366, context()), { sections: ["MAPSEC_ROUTE_124"], markers: [] });
  assert.deepEqual(emeraldSpeciesAreas(41, context()), { sections: [], markers: ["MAPSEC_GRANITE_CAVE"] });
  assert.deepEqual(emeraldSpeciesAreas(41, context({ flags: ["FLAG_LANDMARK_SKY_PILLAR"] })).markers.length, 2);
  assert.deepEqual(emeraldSpeciesAreas(FEEBAS, context()), { sections: ["MAPSEC_ROUTE_119"], markers: [] });
  assert.deepEqual(emeraldSpeciesAreas(WYNAUT, context()), { sections: [], markers: [] });
  assert.deepEqual(emeraldSpeciesAreas(LATIAS, context({ roamer: { species: LATIAS, active: true, map: "MAP_ROUTE101" } })), { sections: ["MAPSEC_ROUTE_101"], markers: [] });
  assert.deepEqual(emeraldSpeciesAreas(LATIAS, context({ roamer: { species: LATIAS, active: false, map: "MAP_ROUTE101" } })), { sections: [], markers: [] });
});
