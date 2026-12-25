import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { GameData } from "../gamedata/GameData.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { newGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { useItem } from "../../commands/bag/use.js";
import {
  availableRegions,
  composeRegionMap,
  dungeonUnderCursor,
  mapsecAt,
  mapsecType,
  mapsecUnderCursor,
  placeLabel,
  playerPosition,
  regionOfMapsec,
  regionPlaces,
  type RegionMapScreen,
  type RegionMapWorld,
} from "./index.js";
import { flySpot, regionMapScreen } from "./campaignMap.js";
import { placeGroups, placeOptions, townMapCard, townMapView } from "./townMap.js";

const world = loadWorld().maps as unknown as RegionMapWorld;
const player = (map: string, x: number, y: number, extra: object = {}) => ({ flags: [], map, x, y, ...extra });

test("mapa da região: as seções de cada casa e o mapa de cada lugar (sRegionMapSections, sSeviiMapsecs)", () => {
  assert.equal(mapsecAt("kanto", "map", 4, 11), "MAPSEC_PALLET_TOWN");
  assert.equal(mapsecAt("kanto", "dungeon", 9, 3), "MAPSEC_MT_MOON");
  assert.equal(mapsecAt("kanto", "map", 30, 3), "MAPSEC_NONE");
  assert.equal(regionOfMapsec("MAPSEC_PALLET_TOWN"), "kanto");
  assert.equal(regionOfMapsec("MAPSEC_ONE_ISLAND"), "sevii-123");
  assert.equal(regionOfMapsec("MAPSEC_ICEFALL_CAVE"), "sevii-45");
  assert.equal(regionOfMapsec("MAPSEC_SEVEN_ISLAND"), "sevii-67");
  assert.deepEqual(availableRegions({ flags: [] }), ["kanto"]);
  assert.deepEqual(availableRegions({ flags: ["FLAG_SYS_SEVII_MAP_123"] }), ["kanto", "sevii-123"]);
  assert.equal(availableRegions({ flags: ["FLAG_SYS_SEVII_MAP_123", "FLAG_SYS_SEVII_MAP_4567"] }).length, 4);
});

test("mapa da região: a casa do jogador (GetPlayerPositionOnRegionMap_HandleOverrides)", () => {
  assert.deepEqual(playerPosition(world, player("MAP_VIRIDIAN_CITY", 26, 27)), { x: 4, y: 8 });
  // dentro do Centro Pokémon vale a porta por onde entrou (escapeWarp)
  assert.deepEqual(playerPosition(world, player("MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", 7, 8, { escapeWarp: { map: "MAP_VIRIDIAN_CITY", x: 26, y: 27 } })), { x: 4, y: 8 });
  // caverna: a saída guardada (Route 4, 108 blocos em 5 casas)
  assert.deepEqual(playerPosition(world, player("MAP_MT_MOON_1F", 5, 5, { escapeWarp: { map: "MAP_ROUTE4", x: 18, y: 6 } })), { x: 9, y: 3 });
  assert.deepEqual(playerPosition(world, player("MAP_ROUTE4", 100, 6)), { x: 13, y: 3 });
  // as casas fixas e o portão sul da Viridian Forest (mapNum 0 do grupo = MAP_NUM(MAP_PALLET_TOWN))
  assert.deepEqual(playerPosition(world, player("MAP_SAFARI_ZONE_CENTER", 20, 20)), { x: 12, y: 12 });
  assert.deepEqual(playerPosition(world, player("MAP_ROUTE2_VIRIDIAN_FOREST_SOUTH_ENTRANCE", 5, 5)), { x: 4, y: 7 });
  assert.deepEqual(playerPosition(world, player("MAP_ROUTE2_VIRIDIAN_FOREST_NORTH_ENTRANCE", 5, 5)), { x: 4, y: 5 });
  assert.deepEqual(playerPosition(world, player(newGame().map, 6, 6)), { x: 4, y: 11 }, "o quarto em Pallet Town");
});

test("mapa da região: nomes escondidos, cidades visitadas e os lugares dos selects", () => {
  const none = { flags: [] as string[] };
  assert.equal(mapsecUnderCursor("sevii-45", 10, 8, none), "MAPSEC_NONE", "Navel Rock sem FLAG_WORLD_MAP_NAVEL_ROCK_EXTERIOR");
  assert.equal(mapsecUnderCursor("sevii-45", 10, 8, { flags: ["FLAG_WORLD_MAP_NAVEL_ROCK_EXTERIOR"] }), "MAPSEC_NAVEL_ROCK");
  assert.equal(dungeonUnderCursor("kanto", 14, 3, none), "MAPSEC_NONE", "Cerulean Cave sem FLAG_SYS_CAN_LINK_WITH_RS");
  assert.equal(mapsecType("MAPSEC_PALLET_TOWN", none), "not-visited");
  assert.equal(mapsecType("MAPSEC_PALLET_TOWN", { flags: ["FLAG_WORLD_MAP_PALLET_TOWN"] }), "visited");
  assert.equal(mapsecType("MAPSEC_ROUTE_1", none), "route");
  assert.equal(mapsecType("MAPSEC_ROUTE_4_POKECENTER", none), "none", "o Centro da Route 4 só conta no Fly");
  const places = regionPlaces("kanto", none);
  const byName = new Map(places.map((place) => [place.name, place]));
  assert.equal(byName.get("PALLET TOWN")?.kind, "town");
  assert.equal(byName.get("ROUTE 1")?.kind, "route");
  assert.equal(byName.get("MT. MOON")?.kind, "dungeon");
  assert.equal(byName.has("CERULEAN CAVE"), false);
  assert.equal(places.filter((place) => place.name === "ROUTE 4").length, 1, "a rota e o Centro dela são um lugar só");
  const groups = placeGroups(places);
  assert.ok(groups.length === 2 && groups.every((group) => group.places.length <= 25));
  assert.equal(groups.reduce((sum, group) => sum + group.places.length, 0), places.length, "nenhum lugar de Kanto fica de fora");
  assert.equal(placeLabel("MT. MOON"), "Mt. Moon");
  assert.equal(placeLabel("POKéMON TOWER"), "Pokémon Tower");
  assert.equal(placeLabel("S.S. ANNE"), "S.S. Anne");
});

const pixel = (image: { width: number; data: Uint8Array }, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
const screen = (extra: Partial<RegionMapScreen> = {}): RegionMapScreen => ({ mode: "town", region: "kanto", cursor: { x: 4, y: 11 }, player: { x: 4, y: 11 }, gender: "male", flags: [], switchButton: false, ...extra });

test("Town Map: a tela 240x160, o botão de trocar só com as Sevii e nada do CANCEL", async () => {
  const plain = await composeRegionMap(screen());
  assert.equal(plain.width, 240);
  assert.equal(plain.height, 160);
  const withSwitch = await composeRegionMap(screen({ switchButton: true }));
  assert.notDeepEqual(pixel(withSwitch, 204, 124), pixel(plain, 204, 124), "o botão de trocar em 24,14");
  const yellow = [255, 222, 49];
  for (let y = 136; y < 152; y++) for (let x = 192; x < 216; x++) assert.notDeepEqual(pixel(withSwitch, x, y), yellow, "sem o CANCEL em " + x + "," + y);
  // o nome do lugar em cima: a janela escurece o mapa atrás
  const noName = await composeRegionMap(screen({ cursor: { x: 0, y: 0 } }));
  assert.notDeepEqual(pixel(plain, 140, 20), pixel(noName, 140, 20));
});

test("Town Map e Fly sem as dicas do GBA: nada do {DPAD}MOVER, {A}TROCAR ou {A}OK na barra de cima", async () => {
  const screens = await Promise.all([
    composeRegionMap(screen()),
    composeRegionMap(screen({ switchButton: true, cursor: { x: 21, y: 11 }, flags: ["FLAG_SYS_SEVII_MAP_123"] })),
    composeRegionMap(screen({ mode: "fly", flags: ["FLAG_WORLD_MAP_PALLET_TOWN"] })),
  ]);
  for (const image of screens) {
    // WIN_TOPBAR_LEFT (18,0) e WIN_TOPBAR_RIGHT (24,0): só o azul da barra, sem a letra branca nem a sombra
    const bar = pixel(image, 18 * 8, 0);
    for (let y = 0; y < 11; y++) for (let x = 18 * 8; x < 29 * 8; x++) assert.deepEqual(pixel(image, x, y), bar, "dica em " + x + "," + y);
  }
});

test("Fly: cada destino cai na casa da asa dele no mapa da região", () => {
  const world = loadWorld();
  for (const location of world.healLocations) {
    const region = regionOfMapsec((world.maps[location.map] as { mapsec?: string } | undefined)?.mapsec);
    const spot = flySpot({}, location.id)!;
    assert.equal(mapsecType(mapsecAt(region, "map", spot.x, spot.y), { flags: [] }, true), "not-visited", location.id);
  }
  assert.equal(flySpot({}, "HEAL_LOCATION_NADA"), undefined);
});

test("Town Map: o select de mapa leva o cursor para o SWITCH e o de lugar para a casa", () => {
  assert.deepEqual(townMapView("r", undefined, "sevii-123"), { region: "sevii-123", x: 21, y: 11 });
  assert.deepEqual(townMapView("p", "kanto", "4.11"), { region: "kanto", x: 4, y: 11 });
  assert.equal(townMapView("p", "hoenn", "4.11"), undefined);
  assert.equal(townMapView("h", undefined, undefined), undefined);
  const state = { ...newGame(), map: "MAP_ONE_ISLAND", player: { x: 12, y: 10, facing: "down" as const, elevation: 3 }, flags: ["FLAG_SYS_SEVII_MAP_123"] };
  const fly = regionMapScreen(state, "female", "fly");
  assert.equal(fly.region, "sevii-123");
  assert.equal(fly.switchButton, false, "o mapa do Fly não troca de mapa");
  assert.equal(regionMapScreen(state, "female", "town", { region: "kanto", x: 4, y: 11 }).player, undefined, "o ícone do jogador só no mapa dele");
});

test("Town Map: usar o item na mochila abre a tela com o mapa, os selects e sem customId repetido", async () => {
  const data = await GameData.load();
  const state = { ...newGame(), map: "MAP_VIRIDIAN_CITY", player: { x: 26, y: 27, facing: "down" as const, elevation: 3 }, flags: ["FLAG_SYS_SEVII_MAP_123", "FLAG_WORLD_MAP_VIRIDIAN_CITY"] };
  const container = {
    gameData: data,
    emojis: new EmojiRegistry(),
    bag: { get: async () => ({ "town-map": 1 }) },
    campaigns: { get: async () => ({ state }) },
    trainers: { find: async () => ({ gender: "female" }) },
  } as unknown as Container;
  const payload = await useItem(container, "u", "Ash", null, "town-map");
  assert.ok("components" in payload);
  const json = JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
  assert.match(json, /Town Map/);
  assert.match(json, /Viridian City/);
  assert.match(json, /Sevii Islands 1, 2 e 3/);
  assert.doesNotMatch(json, /Cancelar/i);
  const ids = [...json.matchAll(/"custom_id":"([^"]+)"/g)].map((match) => match[1]!);
  assert.equal(new Set(ids).size, ids.length, ids.join(" "));
  assert.ok(ids.every((id) => id.startsWith("tmap:u:") && id.length <= 100));
  assert.equal("files" in payload ? payload.files?.length : 0, 1);
  const sevii = await townMapCard(container, "u", { region: "sevii-123", x: 21, y: 11 });
  assert.match(JSON.stringify(sevii.components.map((component) => (component as { toJSON(): unknown }).toJSON())), /One Island/);
});

test("Town Map: a cidade e o lugar no mesmo quadrado (Lavender e a Pokémon Tower) não repetem o valor do select", () => {
  const flags = ["FLAG_SYS_GAME_CLEAR", "FLAG_SYS_SEVII_MAP_123", "FLAG_SYS_SEVII_MAP_4567"];
  for (const region of ["kanto", "sevii-123", "sevii-45", "sevii-67"] as const) {
    for (const group of placeGroups(regionPlaces(region, { flags }))) {
      const tower = group.places.find((place) => place.name === "POKéMON TOWER");
      const options = placeOptions(group.places, tower ?? group.places[0]!);
      assert.equal(new Set(options.map((option) => option.value)).size, options.length, region + " " + group.placeholder);
      assert.ok(options.filter((option) => option.default).length <= 1);
      for (const option of options) {
        const view = townMapView("p", region, option.value)!;
        const place = group.places[Number(option.value.split(".")[2])]!;
        assert.deepEqual([view.x, view.y], [place.x, place.y]);
      }
    }
  }
});
