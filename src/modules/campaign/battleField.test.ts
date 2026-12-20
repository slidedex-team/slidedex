import assert from "node:assert/strict";
import { test } from "node:test";
import { battleField } from "./engine.js";
import { newGame } from "./state.js";
import { cellBehavior, cellEncounter, isSurfable, loadWorld } from "./world.js";

const world = loadWorld();

/** O primeiro bloco do mapa que passa no teste (para não depender de coordenadas soltas). */
function at(map: string, pick: (cell: number) => boolean) {
  const data = world.maps[map]!;
  const index = data.cells.findIndex(pick);
  assert.ok(index >= 0, "achei o bloco em " + map);
  const state = newGame();
  state.map = map;
  state.player = { x: index % data.width, y: Math.floor(index / data.width), facing: "down", elevation: 3 };
  return state;
}

test("batalha: o terreno e o fundo saem do bloco e do mapa, como o BattleSetup_GetTerrainId e o battle_scene", () => {
  const tall = (cell: number) => cellBehavior(cell) === world.behaviors.MB_TALL_GRASS;
  assert.deepEqual(battleField(world, at("MAP_ROUTE1", tall)), { environment: "grass", background: "grass" });
  assert.deepEqual(battleField(world, at("MAP_ROUTE1", (cell) => !tall(cell) && !isSurfable(world, cell) && cellBehavior(cell) === 0)), { environment: "plain", background: "plain" });
  // caverna: o fundo de pedra, e Nature Power vira Shadow Ball
  assert.deepEqual(battleField(world, at("MAP_ROCK_TUNNEL_1F", (cell) => cellEncounter(cell) === 1)), { environment: "cave", background: "cave" });
  assert.deepEqual(battleField(world, at("MAP_SEAFOAM_ISLANDS_B3F", (cell) => isSurfable(world, cell))).environment, "pond");
  // o mapa com fundo próprio: a Pokémon Mansion e o Ginásio
  assert.deepEqual(battleField(world, at("MAP_POKEMON_MANSION_1F", (cell) => cellEncounter(cell) === 1)), { environment: "building", background: "indoor-2" });
  assert.equal(battleField(world, at("MAP_VIRIDIAN_CITY_GYM", () => true)).background, "gym");
  // na água do mar surfando
  assert.equal(battleField(world, at("MAP_ROUTE21_NORTH", (cell) => cellBehavior(cell) === world.behaviors.MB_OCEAN_WATER)).environment, "water");
});
