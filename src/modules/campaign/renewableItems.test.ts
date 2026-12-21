import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { mapEntry, walk } from "./engine.js";
import { RENEWABLE_ITEM_STEPS, renewableItemFlags } from "./renewableItems.js";
import { hasFlag, type ScriptHost } from "./script.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld();

function host(rng: Rng): ScriptHost {
  return { world, state: newGame(), rng, playerName: "Ash", rivalName: "Blue", female: false } as unknown as ScriptHost;
}

test("itens que voltam: cada flag da tabela é um item escondido de verdade no mapa", () => {
  const hidden = new Set(Object.values(world.maps).flatMap((map) => map.bgs.flatMap((bg) => (bg.type === "hidden_item" && bg.flag ? [bg.flag] : []))));
  for (const flag of renewableItemFlags()) assert.ok(hidden.has(flag), flag);
});

test("itens que voltam: o jogo novo começa sem eles (SetAllRenewableItemFlags) e, com 1500 passos, entrar num mapa da tabela sorteia de novo", async () => {
  // Random() % 100 = 99: cada grupo sorteia os raros (>= 90)
  const player = host({ next32: () => 99 } as Rng);
  for (const flag of renewableItemFlags()) assert.ok(hasFlag(player.state, flag), flag);
  await mapEntry.enterMap(player, "MAP_MT_MOON_B1F", 5, 5, "down");
  assert.ok(hasFlag(player.state, "FLAG_HIDDEN_ITEM_MT_MOON_B1F_BIG_MUSHROOM"), "sem os passos, nada volta");
  // IncrementRenewableHiddenItemStepCounter: cada passo conta, até 1500
  await mapEntry.enterMap(player, "MAP_ROUTE1", 9, 20, "down");
  const path = Array.from({ length: RENEWABLE_ITEM_STEPS + 1 }, (_, index) => ({ x: 9, y: 20 + (index % 2), z: 3 }));
  walk(player, { destination: { key: "x", label: "x", emoji: "", goals: [], targets: [] }, goal: { x: 9, y: 20, facing: "down", arrival: { kind: "none" } }, path, steps: path.length - 1 }, { next32: () => 0xffffffff } as Rng);
  assert.equal(player.state.vars.VAR_RENEWABLE_ITEM_STEP_COUNTER, RENEWABLE_ITEM_STEPS);
  await mapEntry.enterMap(player, "MAP_MT_MOON_B1F", 5, 5, "down");
  assert.equal(player.state.vars.VAR_RENEWABLE_ITEM_STEP_COUNTER, 0);
  for (const name of ["BIG_MUSHROOM", "BIG_MUSHROOM_2", "TINY_MUSHROOM_3"]) assert.equal(hasFlag(player.state, "FLAG_HIDDEN_ITEM_MT_MOON_B1F_" + name), false, name);
  // o sorteio vale para todos os grupos de uma vez: na Berry Forest, os raros também voltam, os comuns não
  assert.equal(hasFlag(player.state, "FLAG_HIDDEN_ITEM_THREE_ISLAND_BERRY_FOREST_LUM_BERRY"), false);
  assert.ok(hasFlag(player.state, "FLAG_HIDDEN_ITEM_THREE_ISLAND_BERRY_FOREST_RAZZ_BERRY"));
  // fora da tabela, o mapa não sorteia
  player.state.vars.VAR_RENEWABLE_ITEM_STEP_COUNTER = RENEWABLE_ITEM_STEPS;
  await mapEntry.enterMap(player, "MAP_ROUTE1", 9, 20, "down");
  assert.equal(player.state.vars.VAR_RENEWABLE_ITEM_STEP_COUNTER, RENEWABLE_ITEM_STEPS);
});
