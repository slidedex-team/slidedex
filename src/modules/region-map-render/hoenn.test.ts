import assert from "node:assert/strict";
import { test } from "node:test";
import { flyDestinations, flyMapDestinations } from "../campaign/field.js";
import { newHoennGame, type CampaignState } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { hoennMapScreen } from "./campaignMap.js";
import { hoennPlayerPosition, hoennSectionAt, hoennSectionType } from "../hoenn-render/region.js";
import { composeHoennMap, hoennFlyHealLocations, hoennPlaces } from "./hoenn.js";
import type { RegionMapWorld } from "./index.js";

const world = loadWorld("hoenn");
const maps = world.maps as unknown as RegionMapWorld;
const at = (map: string, x: number, y: number, extra: object = {}) => hoennPlayerPosition(maps, { flags: [], vars: {}, map, x, y, ...extra });

test("mapa de Hoenn: a seção de cada casa e o que ainda não aparece (sRegionMap_MapSectionLayout, GetMapsecType)", () => {
  assert.equal(hoennSectionAt(4, 11), "MAPSEC_LITTLEROOT_TOWN");
  assert.equal(hoennSectionAt(27, 8), "MAPSEC_EVER_GRANDE_CITY");
  assert.equal(hoennSectionAt(28, 0), "MAPSEC_NONE");
  assert.equal(hoennSectionType("MAPSEC_OLDALE_TOWN", []), "not-visited");
  assert.equal(hoennSectionType("MAPSEC_OLDALE_TOWN", ["FLAG_VISITED_OLDALE_TOWN"]), "visited");
  assert.equal(hoennSectionType("MAPSEC_BATTLE_FRONTIER", []), "none");
  assert.equal(hoennSectionType("MAPSEC_SOUTHERN_ISLAND", ["FLAG_LANDMARK_SOUTHERN_ISLAND"]), "route");
  const names = hoennPlaces([]).map((place) => place.name);
  assert.ok(names.includes("MT. CHIMNEY") && names.includes("ROUTE 119") && !names.includes("BATTLE FRONTIER"));
  assert.equal(new Set(names).size, names.length);
});

test("mapa de Hoenn: a casa do jogador (InitMapBasedOnPlayerLocation)", () => {
  assert.deepEqual(at("MAP_LITTLEROOT_TOWN", 10, 10), { mapsec: "MAPSEC_LITTLEROOT_TOWN", x: 4, y: 11 });
  // 40 blocos em 2 casas
  assert.deepEqual(at("MAP_MAUVILLE_CITY", 30, 5), { mapsec: "MAPSEC_MAUVILLE_CITY", x: 9, y: 6 });
  assert.deepEqual(at("MAP_MAUVILLE_CITY_POKEMON_CENTER_1F", 7, 8, { escapeWarp: { map: "MAP_MAUVILLE_CITY", x: 22, y: 6 } }), { mapsec: "MAPSEC_MAUVILLE_CITY", x: 9, y: 6 });
  // a caverna mostra a rota da saída
  assert.deepEqual(at("MAP_GRANITE_CAVE_1F", 5, 5, { escapeWarp: { map: "MAP_ROUTE106", x: 48, y: 17 } }), { mapsec: "MAPSEC_ROUTE_106", x: 1, y: 13 });
  assert.equal(at("MAP_PETALBURG_WOODS", 10, 10).mapsec, "MAPSEC_ROUTE_104");
  assert.deepEqual(at("MAP_ROUTE126", 60, 60), { mapsec: "MAPSEC_ROUTE_126", x: 22, y: 8 });
  assert.equal(at("MAP_ROUTE121", 60, 5).x, 17);
  // UBFIX sem BUGFIX: a 125 debaixo d'água mostra o nome da 129
  assert.equal(at("MAP_UNDERWATER_ROUTE125", 5, 5).mapsec, "MAPSEC_ROUTE_129");
  assert.deepEqual(at("MAP_UNDERWATER_MARINE_CAVE", 5, 5, { vars: { VAR_ABNORMAL_WEATHER_LOCATION: 12 } }), { mapsec: "MAPSEC_ROUTE_125", x: 25, y: 4 });
  assert.equal(at("MAP_SS_TIDAL_CORRIDOR", 1, 1, { vars: { VAR_SS_TIDAL_STATE: 5 } }).mapsec, "MAPSEC_LILYCOVE_CITY");
  assert.equal(at("MAP_SS_TIDAL_ROOMS", 1, 1, { vars: { VAR_SS_TIDAL_STATE: 2, VAR_CRUISE_STEP_COUNT: 70 } }).mapsec, "MAPSEC_ROUTE_133");
});

test("Fly em Hoenn: as cidades visitadas, a casa do jogador em Littleroot e os dois pontos da Ever Grande", () => {
  const flags = ["FLAG_VISITED_LITTLEROOT_TOWN", "FLAG_VISITED_EVER_GRANDE_CITY", "FLAG_LANDMARK_POKEMON_LEAGUE", "FLAG_LANDMARK_BATTLE_FRONTIER"];
  assert.deepEqual(hoennFlyHealLocations(flags, true), ["HEAL_LOCATION_LITTLEROOT_TOWN_MAYS_HOUSE", "HEAL_LOCATION_EVER_GRANDE_CITY_POKEMON_LEAGUE", "HEAL_LOCATION_EVER_GRANDE_CITY", "HEAL_LOCATION_BATTLE_FRONTIER_OUTSIDE_EAST"]);
  assert.ok(hoennFlyHealLocations([...flags, ...["PETALBURG_CITY", "PACIFIDLOG_TOWN", "SOOTOPOLIS_CITY"].map((town) => "FLAG_VISITED_" + town)], false).every((id) => world.healLocations.some((entry) => entry.id === id)));
  const state: CampaignState = { ...newHoennGame(), map: "MAP_LITTLEROOT_TOWN", flags };
  const labels = flyMapDestinations({ world, state, female: false }).map((entry) => entry.label);
  assert.deepEqual(labels, ["Littleroot Town", "Ever Grande City (Liga Pokémon)", "Ever Grande City", "Battle Frontier (leste)"]);
  assert.deepEqual(flyDestinations({ world, state: { ...state, flags: [] } }), []);
});

test("mapa de Hoenn: a tela da parede e a do Fly", async () => {
  const state: CampaignState = { ...newHoennGame(), map: "MAP_PETALBURG_WOODS", player: { x: 10, y: 10, facing: "down", elevation: 3 } };
  const wall = await composeHoennMap(hoennMapScreen(state, "male", "wall"));
  const fly = await composeHoennMap(hoennMapScreen(state, "male", "fly"));
  assert.deepEqual([wall.width, wall.height, fly.width, fly.height], [240, 160, 240, 160]);
  assert.notDeepEqual(wall.data, fly.data);
  const colors = new Set<number>();
  for (let i = 0; i < wall.data.length; i += 4) colors.add((wall.data[i]! << 16) | (wall.data[i + 1]! << 8) | wall.data[i + 2]!);
  assert.ok(colors.size > 20, "o mapa tem as cores da map.pal");
  assert.equal(hoennMapScreen({ ...state, map: "MAP_BIRTH_ISLAND_EXTERIOR" }, "male", "wall").player, undefined, "as ilhas dos eventos não aparecem");
});
