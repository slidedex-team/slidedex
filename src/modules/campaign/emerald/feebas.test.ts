import assert from "node:assert/strict";
import { test } from "node:test";
import { player } from "../playthroughKit.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { feebasBite, feebasSpots, fishingSpot } from "./feebas.js";
import { trendsOf } from "./trend.js";

const world = loadWorld("hoenn");
const route = world.maps.MAP_ROUTE119!;

test("Feebas: a Route 119 tem os 447 pontos de pesca do jogo, e o primeiro que se alcança é o 4, em (18,18)", () => {
  const spots: [number, number][] = [];
  for (let y = 0; y < route.height; y++) for (let x = 0; x < route.width; x++) if (fishingSpot(world, route, x, y)) spots.push([x, y]);
  assert.equal(spots.length, 447);
  assert.deepEqual(spots.slice(0, 4), [[9, 7], [7, 13], [15, 16], [18, 18]]);
  assert.equal(fishingSpot(world, route, 18, 18), 4);
  assert.equal(fishingSpot(world, route, 0, 0), undefined, "terra não conta");
});

test("Feebas: a moda de Dewford decide os 6 pontos, sempre os mesmos e nunca os 3 de cima", () => {
  for (const seed of [0, 1, 12345, 65535]) {
    const spots = feebasSpots(seed);
    assert.equal(spots.length, 6);
    assert.deepEqual(feebasSpots(seed), spots);
    assert.ok(spots.every((spot) => spot >= 4 && spot <= 447));
  }
  assert.notDeepEqual(feebasSpots(1), feebasSpots(2));
});

test("Feebas: só morde no ponto sorteado, metade das vezes, do nível 20 ao 25", () => {
  const p = player(world);
  Object.assign(p, { state: { ...newHoennGame(), map: route.id } });
  const spots = new Set(feebasSpots(trendsOf(p)[0]!.rand));
  const fish = (x: number, y: number, map = route) => {
    p.state.player = { ...p.state.player, x: x - 1, y, facing: "right" };
    return Array.from({ length: 300 }, () => feebasBite(p, map));
  };
  let tried = 0;
  for (let y = 0; y < route.height; y++)
    for (let x = 1; x < route.width; x++) {
      const spot = fishingSpot(world, route, x, y);
      if (!spot) continue;
      if (spots.has(spot)) {
        const bites = fish(x, y).filter((bite) => bite !== undefined);
        assert.ok(bites.length > 90 && bites.length < 210, "metade das vezes: " + bites.length);
        assert.ok(bites.every((bite) => bite.species === "SPECIES_FEEBAS" && bite.level >= 20 && bite.level <= 25));
        assert.ok(fish(x, y, world.maps.MAP_ROUTE118!).every((bite) => bite === undefined), "só na Route 119");
      } else if (tried++ < 5) assert.ok(fish(x, y).every((bite) => bite === undefined));
    }
});
