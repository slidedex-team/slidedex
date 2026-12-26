import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { loadWorld } from "../modules/campaign/world.js";
import { paths } from "../shared/paths.js";
import { walkPath } from "./client/map/walk.js";
import { pathSpot } from "./client/map/trip.js";
import type { Player } from "./client/types.js";
import { aboveRoofs, feetCover, heightAt } from "./travel.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

test("altura: no alto da Safari Zone a copa não cobre a pessoa, e na escada fica a altura de antes (sElevationToPriority)", { skip: !hasAssets && "sem assets (npm run assets)" }, () => {
  const world = loadWorld("kanto");
  const safari = world.maps.MAP_SAFARI_ZONE_EAST!;
  assert.equal(heightAt(safari, 38, 17), 4);
  assert.deepEqual([3, 4, 5, 12, 13, 14, 15].map(aboveRoofs), [false, true, false, true, true, true, false]);
  const stairs = safari.width * safari.height;
  let kept = 0;
  for (let i = 0; i < stairs; i++) if (heightAt(safari, i % safari.width, Math.floor(i / safari.width), 4) !== heightAt(safari, i % safari.width, Math.floor(i / safari.width), 3)) kept++;
  assert.ok(kept > 0, "a escada guarda a altura de quem vem dela");
});

test("mato: cobre os pés de quem está nele, parado e nos dois blocos de um passo", { skip: !hasAssets && "sem assets (npm run assets)" }, () => {
  const world = loadWorld("kanto");
  const route = world.maps.MAP_ROUTE1!;
  const tiles = Array.from({ length: route.width * route.height }, (_, i) => feetCover(world, route, i % route.width, Math.floor(i / route.width)));
  assert.ok(tiles.filter((cover) => cover === "t").length > 40);
  assert.ok(tiles.some((cover) => cover === undefined));

  const player = { id: "a", view: "kanto", x: 32, y: 0, lado: "right", passos: [{ x: 0, y: 0 }, { x: 16, y: 0, m: "t" }, { x: 32, y: 0, m: "t", e: 1 }] } as unknown as Player;
  assert.deepEqual(walkPath({ x: 0, y: 0 }, player, 0)!.points, player.passos, "cada bloco da caminhada leva o que cobre os pés e a altura");
  const trip = { saida: 0, caminho: [{ v: "kanto", x: 8, y: 8, t: 0 }, { v: "kanto", x: 24, y: 8, t: 200, m: "t" }, { v: "kanto", x: 40, y: 8, t: 400, m: "t", e: 1 as const }] };
  assert.deepEqual(pathSpot(trip, 100)!.pes, [{ x: 16, y: 0, m: "t" }]);
  const second = pathSpot(trip, 300)!;
  assert.deepEqual(second.pes, [{ x: 16, y: 0, m: "t" }, { x: 32, y: 0, m: "t" }]);
  assert.equal(second.alto, true);
});
