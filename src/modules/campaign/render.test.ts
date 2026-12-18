import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { composeOverworld, image } from "./render.js";
import { cellAt, cellBehavior, loadWorld } from "./world.js";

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
