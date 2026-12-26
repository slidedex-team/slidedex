import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { composeOverworld, image } from "./render.js";
import { cellAt, cellBehavior, cellElevation, loadWorld } from "./world.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

test("Mapa: no mato alto a folhagem cobre as pernas de quem está parado nele, como no FireRed", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  const map = world.maps.MAP_ROUTE1!;
  const grass = world.behaviors.MB_TALL_GRASS;
  assert.equal(cellBehavior(cellAt(map, 12, 7)!), grass);
  assert.notEqual(cellBehavior(cellAt(map, 12, 5)!), grass);
  const feet = async (x: number, y: number, hidePlayer: boolean) => {
    const camera = { originX: x * 16 - 112, originY: y * 16 - 72, viewW: 240, viewH: 160 };
    const canvas = await composeOverworld(world, { map: "MAP_ROUTE1", player: { x, y, facing: "down", elevation: 3 } as never, objects: [] }, camera, { female: false, hidePlayer });
    const rows = (from: number, to: number) => [...Array(to - from).keys()].flatMap((k) => [...canvas.data.subarray(((88 - 16 + from + k) * 240 + 112) * 4, ((88 - 16 + from + k) * 240 + 128) * 4)]);
    return { legs: rows(13, 15), body: rows(4, 9) };
  };
  const [inGrass, emptyGrass, onPath, emptyPath] = await Promise.all([feet(12, 7, false), feet(12, 7, true), feet(12, 5, false), feet(12, 5, true)]);
  const leaves = await image(world.graphics.TALL_GRASS!.file);
  assert.deepEqual(inGrass.legs, [...leaves.data.subarray(13 * 16 * 4, 15 * 16 * 4)], "as pernas ficam atrás da folhagem (o quadro parado do mato alto)");
  assert.notDeepEqual(inGrass.body, emptyGrass.body, "o corpo aparece acima do mato");
  assert.notDeepEqual(onPath.legs, emptyPath.legs, "fora do mato, as pernas aparecem");
});

test("Mapa: o clima do mapa (névoa da Pokémon Tower, sombra da Viridian Forest) aparece como no FireRed", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  assert.equal(world.maps.MAP_POKEMON_TOWER_3F!.weather, "fog");
  assert.equal(world.maps.MAP_VIRIDIAN_FOREST!.weather, "shade");
  assert.equal(world.maps.MAP_ROUTE1!.weather, undefined);
  const frame = async (map: string, x: number, y: number, weather: boolean) => {
    const plain = { ...world, maps: { ...world.maps, [map]: { ...world.maps[map]!, weather: weather ? world.maps[map]!.weather : undefined } } };
    const camera = { originX: x * 16 - 112, originY: y * 16 - 72, viewW: 240, viewH: 160 };
    return composeOverworld(plain, { map, player: { x, y, facing: "down", elevation: 3 } as never, objects: [] }, camera, { female: false, hidePlayer: true });
  };
  const fogged = await frame("MAP_POKEMON_TOWER_3F", 10, 10, true);
  const clear = await frame("MAP_POKEMON_TOWER_3F", 10, 10, false);
  let changed = 0;
  for (let i = 0; i < clear.data.length; i += 4) if (clear.data[i] !== fogged.data[i]) changed++;
  assert.ok(changed > 1000, "a névoa cobre o chão");
  const dark = await frame("MAP_VIRIDIAN_FOREST", 30, 40, true);
  const light = await frame("MAP_VIRIDIAN_FOREST", 30, 40, false);
  for (let i = 0; i < light.data.length; i++) {
    if (i % 4 === 3) continue;
    assert.equal(dark.data[i], (((light.data[i]! >> 3) * 13) >> 4) << 3);
  }
});

test("Mapa: em Kanto, quem está no alto (altura 4) fica por cima da camada de cima, como no FireRed", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  const map = world.maps.MAP_SAFARI_ZONE_EAST!;
  const spot = { x: 35, y: 17 };
  assert.equal(cellElevation(cellAt(map, spot.x, spot.y)!), 4);
  const camera = { originX: spot.x * 16 - 72, originY: spot.y * 16 - 72, viewW: 160, viewH: 144 };
  const changed = async (elevation: number) => {
    const frame = (hidePlayer: boolean) => composeOverworld(world, { map: map.id, player: { ...spot, facing: "down", elevation } as never, objects: [] }, camera, { female: false, hidePlayer });
    const [shown, empty] = await Promise.all([frame(false), frame(true)]);
    let count = 0;
    for (let i = 0; i < shown.data.length; i += 4) if ([0, 1, 2].some((c) => shown.data[i + c] !== empty.data[i + c])) count++;
    return count;
  };
  assert.ok((await changed(4)) > (await changed(3)) + 40, "no alto, a camada de cima não corta o boneco");
});
