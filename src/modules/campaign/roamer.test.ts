import { test } from "node:test";
import assert from "node:assert/strict";
import { lcgRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { encounterStep, mapEntry } from "./engine.js";
import { initRoamer, ROAMER_LOCATIONS, roamerAfterBattle, roamerOnMapChange, roamerSpeciesName, tryRoamerEncounter } from "./roamer.js";
import { newGame } from "./state.js";
import { cellAt, cellEncounter, loadWorld } from "./world.js";

const raikou = { species: 243, level: 50, hp: null, status: null } as unknown as PokemonInstance;

test("GetRoamerSpecies: Entei com Bulbasaur, Raikou com Squirtle, Suicune com Charmander", () => {
  assert.deepEqual([0, 1, 2].map(roamerSpeciesName), ["SPECIES_ENTEI", "SPECIES_RAIKOU", "SPECIES_SUICUNE"]);
});

test("roamer: começa no primeiro mapa de uma linha e anda pela tabela do roamer.c", () => {
  const state = newGame();
  const rng = lcgRng(1234);
  initRoamer(state, raikou, rng);
  const starts = ROAMER_LOCATIONS.map((set) => set[0]);
  assert.ok(starts.includes(state.roamer!.map));
  for (let i = 0; i < 200; i++) {
    const before = state.roamer!.map;
    roamerOnMapChange(state, true, rng);
    const set = ROAMER_LOCATIONS.find((entry) => entry[0] === before)!;
    // RoamerMove: um vizinho da linha (nunca o próprio mapa) ou, 1 em 16, o começo de outra linha
    assert.ok(set.slice(1).includes(state.roamer!.map) || (starts.includes(state.roamer!.map) && state.roamer!.map !== before), before + " -> " + state.roamer!.map);
  }
  for (let i = 0; i < 50; i++) {
    const before = state.roamer!.map;
    roamerOnMapChange(state, false, rng);
    assert.notEqual(state.roamer!.map, before);
    assert.ok(starts.includes(state.roamer!.map));
  }
});

test("roamer: o histórico guarda os três últimos mapas do jogador", () => {
  const state = newGame();
  initRoamer(state, raikou, lcgRng(9));
  for (const map of ["MAP_ROUTE1", "MAP_ROUTE2", "MAP_ROUTE3", "MAP_ROUTE4"]) {
    state.map = map;
    roamerOnMapChange(state, true, lcgRng(map.length));
  }
  assert.deepEqual(state.roamer!.history, ["MAP_ROUTE4", "MAP_ROUTE3", "MAP_ROUTE2"]);
});

test("roamer: só aparece no mapa em que está, 1 em 4", () => {
  const state = newGame();
  initRoamer(state, raikou, lcgRng(3));
  state.map = state.roamer!.map === "MAP_ROUTE1" ? "MAP_ROUTE2" : "MAP_ROUTE1";
  const rng = lcgRng(77);
  assert.equal(Array.from({ length: 100 }, () => tryRoamerEncounter(state, rng)).some(Boolean), false);
  state.map = state.roamer!.map;
  const hits = Array.from({ length: 4000 }, () => tryRoamerEncounter(state, rng)).filter(Boolean).length;
  assert.ok(hits > 850 && hits < 1150, String(hits));
});

test("roamer: fugiu guarda HP e status e muda de linha; vencido ou capturado some", () => {
  const state = newGame();
  initRoamer(state, raikou, lcgRng(5));
  const rng = lcgRng(6);
  const before = state.roamer!.map;
  roamerAfterBattle(state, 6, { hp: 40, status: "paralysis" }, rng);
  assert.equal(state.roamer!.active, true);
  assert.notEqual(state.roamer!.map, before);
  assert.equal(state.roamer!.pokemon.hp, 40);
  assert.equal(state.roamer!.pokemon.status, "paralysis");
  roamerAfterBattle(state, 4, undefined, rng);
  assert.equal(state.roamer!.active, true);
  roamerAfterBattle(state, 7, { hp: 40, status: "paralysis" }, rng);
  assert.equal(state.roamer!.active, false);
  state.map = state.roamer!.map;
  assert.equal(tryRoamerEncounter(state, rng), false);
});

test("UpdateRoamerHPStatus (roamer.c:243): a contagem de sono do cão lendário vai junto com o status", () => {
  const state = newGame();
  initRoamer(state, raikou, lcgRng(5));
  roamerAfterBattle(state, 6, { hp: 40, status: "sleep", sleepTurns: 2 }, lcgRng(6));
  assert.equal(state.roamer!.pokemon.sleepTurns, 2);
});

test("roamer: no mato do mapa dele o encontro pode ser o cão lendário, e andar pela divisa o move", async () => {
  const world = loadWorld();
  const state = newGame();
  initRoamer(state, { ...raikou }, lcgRng(11));
  state.roamer!.map = "MAP_ROUTE1";
  state.map = "MAP_ROUTE1";
  const map = world.maps.MAP_ROUTE1!;
  let grass: number | undefined;
  for (let y = 0; y < map.height && grass === undefined; y++) for (let x = 0; x < map.width; x++) if (cellEncounter(cellAt(map, x, y)!) === 1) {
    grass = cellAt(map, x, y);
    break;
  }
  const rng = lcgRng(99);
  let roamers = 0;
  for (let i = 0; i < 3000; i++) {
    state.encounter.steps = 99;
    state.encounter.prevBehavior = -1;
    const wild = encounterStep(map, grass!, state, rng);
    if (wild?.roamer) {
      roamers++;
      assert.equal(wild.level, 50);
    }
  }
  assert.ok(roamers > 0);
  const host = { world, state } as Parameters<typeof mapEntry.enterMap>[0];
  await mapEntry.enterMap(host, "MAP_ROUTE2", 5, 5, "up", true);
  assert.notEqual(state.roamer!.map, "MAP_ROUTE1");
  assert.equal(state.roamer!.history[0], "MAP_ROUTE2");
});
