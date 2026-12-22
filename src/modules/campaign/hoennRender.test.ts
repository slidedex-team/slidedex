import assert from "node:assert/strict";
import { test } from "node:test";
import { composeOverworld, playerGraphics } from "./render.js";
import type { SceneFrame } from "./state.js";
import { darkensMap, weatherNow } from "./weather.js";
import { cellElevation, loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const scene = (map: string, x: number, y: number, extra: Partial<SceneFrame> = {}): Omit<SceneFrame, "text"> => ({ map, player: { x, y, facing: "down" }, objects: [], ...extra });
const picture = (shot: Omit<SceneFrame, "text">, hidePlayer = false) => composeOverworld(world, shot, { originX: shot.player.x * 16 + 8 - 120, originY: shot.player.y * 16 + 16 - 80, viewW: 240, viewH: 160 }, { female: false, hidePlayer });
const changed = (a: { data: Uint8Array }, b: { data: Uint8Array }) => {
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) count++;
  return count;
};

test("Hoenn: o Brendan e a May têm o desenho de cada jeito de andar", () => {
  for (const female of [false, true]) {
    for (const avatar of [undefined, "surf", "bike", "acro-bike", "dive", "fishing", "field-move"] as const) {
      const gfx = playerGraphics(world, female, avatar);
      assert.ok(world.graphics[gfx], gfx);
    }
  }
  assert.equal(playerGraphics(world, true, "bike"), "OBJ_EVENT_GFX_MAY_MACH_BIKE");
  assert.equal(playerGraphics(loadWorld(), true, "bike"), "OBJ_EVENT_GFX_GREEN_BIKE");
});

test("Hoenn: o clima da Rota 119 e da 123 muda a cada dia (TranslateWeatherNum) e a chuva escurece o mapa", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((day) => weatherNow("route119-cycle", day)), ["sunny", "rain", "rain-thunderstorm", "rain", "sunny"]);
  assert.deepEqual([0, 1, 2, 3].map((day) => weatherNow("route123-cycle", day)), ["sunny", "sunny", "rain", "sunny"]);
  assert.equal(weatherNow(undefined), undefined);
  assert.ok(darkensMap("rain") && !darkensMap("sandstorm") && !darkensMap(undefined));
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
