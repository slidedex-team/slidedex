import assert from "node:assert/strict";
import { test } from "node:test";
import { composeOverworld, playerGraphics } from "./render.js";
import { HOENN_LABELS } from "./hoennLabels.js";
import { newHoennGame, type SceneFrame } from "./state.js";
import { darkensMap, savedWeather, stepWeather, weatherNow } from "./weather.js";
import { cellElevation, loadWorld, mapLabel, MAP_LABELS } from "./world.js";

const world = loadWorld("hoenn");
const scene = (map: string, x: number, y: number, extra: Partial<SceneFrame> = {}): Omit<SceneFrame, "text"> => ({ map, player: { x, y, facing: "down" }, objects: [], ...extra });
const picture = (shot: Omit<SceneFrame, "text">, hidePlayer = false) => composeOverworld(world, shot, { originX: shot.player.x * 16 + 8 - 120, originY: shot.player.y * 16 + 16 - 80, viewW: 240, viewH: 160 }, { female: false, hidePlayer });
const changed = (a: { data: Uint8Array }, b: { data: Uint8Array }) => {
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) count++;
  return count;
};

test("Hoenn: o personagem de Kanto tem o desenho de cada jeito de andar", () => {
  for (const female of [false, true]) {
    for (const avatar of [undefined, "surf", "bike", "acro-bike", "dive", "fishing", "field-move"] as const) {
      const gfx = playerGraphics(female, avatar);
      assert.ok(world.graphics[gfx], gfx);
      assert.deepEqual(world.graphics[gfx], loadWorld().graphics[gfx], "o mesmo desenho de Kanto");
    }
  }
  assert.equal(playerGraphics(true, "acro-bike"), "OBJ_EVENT_GFX_GREEN_BIKE");
  assert.equal(playerGraphics(false, "dive"), "OBJ_EVENT_GFX_RED_SURF");
});

test("Hoenn: o clima da Rota 119 e da 123 muda a cada dia (TranslateWeatherNum) e a chuva escurece o mapa", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((day) => weatherNow("route119-cycle", day)), ["sunny", "rain", "rain-thunderstorm", "rain", "sunny"]);
  assert.deepEqual([0, 1, 2, 3].map((day) => weatherNow("route123-cycle", day)), ["sunny", "sunny", "rain", "sunny"]);
  assert.equal(weatherNow(undefined), undefined);
  assert.ok(darkensMap("rain") && !darkensMap("sandstorm") && !darkensMap(undefined));
});

test("Hoenn: o clima vem do script, do bloco em que pisou ou do mapa", () => {
  const state = { ...newHoennGame(), map: "MAP_ROUTE113", player: { x: 0, y: 0, facing: "down" as const, elevation: 3 } };
  const map = world.maps.MAP_ROUTE113!;
  const ash = map.weatherCoords!.find((entry) => entry.weather === "volcanic-ash")!;
  Object.assign(state.player, { x: ash.x, y: ash.y, elevation: ash.elevation || 3 });
  stepWeather(map, state);
  assert.equal(savedWeather(world, state, 0), "volcanic-ash");
  state.session.weather = "WEATHER_FOG_HORIZONTAL";
  assert.equal(savedWeather(world, state, 0), "fog");
  state.session.weather = "WEATHER_ROUTE119_CYCLE";
  assert.equal(savedWeather(world, state, 2), "rain-thunderstorm");
  assert.equal(savedWeather(loadWorld(), { map: "MAP_VIRIDIAN_FOREST", session: state.session }, 0), undefined, "Kanto fica com o clima do mapa");
});

test("Hoenn: todo mapa tem nome", () => {
  for (const id of Object.keys(world.maps)) assert.ok(HOENN_LABELS[id] ?? MAP_LABELS[id], id);
});

test("Hoenn: a casa do jogador é a sua casa, como em Kanto, e a do vizinho leva o nome dele", () => {
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F", false), "Sua casa");
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_2F", false), "Seu quarto");
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_MAYS_HOUSE_1F", false), "Casa da May");
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_MAYS_HOUSE_1F", true), "Sua casa");
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_MAYS_HOUSE_2F", true), "Seu quarto");
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F", true), "Casa do Brendan");
  assert.equal(mapLabel("MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F"), "Casa do Brendan", "sem saber quem joga, vale o nome do mapa");
});

test("Hoenn: cada clima muda a tela do mapa", async () => {
  const plain = await picture(scene("MAP_ROUTE111", 18, 60, { weather: "sunny" }));
  for (const weather of ["rain", "rain-thunderstorm", "downpour", "volcanic-ash", "sandstorm", "fog", "drought", "underwater-bubbles", "shade"]) {
    assert.ok(changed(plain, await picture(scene("MAP_ROUTE111", 18, 60, { weather }))) > 100, weather);
  }
});

test("Hoenn: na ponte da Rota 120 quem está em cima aparece e quem passa por baixo some (sElevationToPriority)", async () => {
  const map = world.maps.MAP_ROUTE120!;
  assert.equal(cellElevation(map.cells[15 * map.width + 16]!), 15);
  const at = (elevation: number) => scene("MAP_ROUTE120", 16, 15, { player: { x: 16, y: 15, facing: "down", elevation } });
  const empty = await picture(at(4), true);
  const above = changed(empty, await picture(at(4)));
  const below = changed(empty, await picture(at(3)));
  assert.ok(above > 200, String(above));
  assert.ok(below < above / 2, below + " de " + above);
});
