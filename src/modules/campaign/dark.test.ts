import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, menuRoutes, reachable } from "./engine.js";
import { DARK_SIGHT, hasFlag, isDark, type ScriptHost } from "./script.js";
import { stopAtLight } from "./service.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld();
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= DARK_SIGHT;

function hostAt(map: string, x: number, y: number, flags: string[] = []) {
  const state = newGame();
  state.map = map;
  state.player = { x, y, facing: "down", elevation: 3 };
  state.flags.push(...flags);
  return { world, state, rivalName: "Blue" };
}

test("escuro: andando no Rock Tunnel sem Flash, o jogador para quando algo novo entra na luz", () => {
  const host = hostAt("MAP_ROCK_TUNNEL_B1F", 38, 28);
  const east = menuRoutes(host, () => true).find((route) => route.destination.key === "e:right")!;
  const stopped = stopAtLight(host as never, east);
  assert.ok(stopped.steps > 0 && stopped.steps < east.steps, east.steps + " -> " + stopped.steps);
  assert.deepEqual(stopped.goal.arrival, { kind: "none" });
  assert.deepEqual(stopped.path.at(-1), east.path[stopped.path.length - 1], "o mesmo caminho, só mais curto");
  const things = reachable(host).filter((route) => !route.destination.key.startsWith("e:"));
  const seen = (point: { x: number; y: number }) => things.filter((route) => route.destination.targets.some((target) => near(point, target) && !near(east.path[0]!, target)));
  assert.ok(seen(stopped.goal).some((route) => /Pedra rachada/.test(route.destination.label)), "parou com a pedra na luz");
  for (const node of stopped.path.slice(1, -1)) assert.equal(seen(node).length, 0, "nada novo antes de parar");
  // o que já estava na luz na saída não para de novo: andando de onde parou, segue
  const again = hostAt("MAP_ROCK_TUNNEL_B1F", stopped.goal.x, stopped.goal.y);
  const onward = menuRoutes(again, () => true).find((route) => route.destination.key === "e:right");
  if (onward) for (const node of stopAtLight(again as never, onward).path.slice(1, -1)) assert.ok(!seen(node).some((route) => /Pedra rachada/.test(route.destination.label)));
});

test("escuro: com Flash ou fora da caverna escura, a caminhada vai até o fim", () => {
  const lit = hostAt("MAP_ROCK_TUNNEL_B1F", 38, 28, ["FLAG_SYS_FLASH_ACTIVE"]);
  const east = menuRoutes(lit, () => true).find((route) => route.destination.key === "e:right")!;
  assert.equal(stopAtLight(lit as never, east), east);
  const forest = hostAt("MAP_VIRIDIAN_FOREST", 1, 1);
  const warp = world.maps.MAP_VIRIDIAN_FOREST!.warps[0]!;
  Object.assign(forest.state.player, { x: warp.x, y: warp.y });
  for (const route of menuRoutes(forest, () => true)) assert.equal(stopAtLight(forest as never, route), route);
});

test("escuro: o Flash continua de um andar para o outro da caverna e apaga ao sair (LoadMapFromWarp)", async () => {
  const host = hostAt("MAP_ROCK_TUNNEL_1F", 45, 2, ["FLAG_SYS_FLASH_ACTIVE"]) as unknown as ScriptHost;
  await mapEntry.enterMap(host, "MAP_ROCK_TUNNEL_B1F", 38, 28, "down");
  assert.ok(hasFlag(host.state, "FLAG_SYS_FLASH_ACTIVE"), "descendo a escada a luz continua");
  assert.equal(isDark(world.maps.MAP_ROCK_TUNNEL_B1F!, host.state), false);
  await mapEntry.enterMap(host, "MAP_ROCK_TUNNEL_1F", 4, 2, "down");
  assert.ok(hasFlag(host.state, "FLAG_SYS_FLASH_ACTIVE"));
  await mapEntry.enterMap(host, "MAP_ROUTE10", 8, 20, "down");
  assert.equal(hasFlag(host.state, "FLAG_SYS_FLASH_ACTIVE"), false, "saindo para a Route 10 apaga");
  await mapEntry.enterMap(host, "MAP_ROCK_TUNNEL_1F", 17, 2, "down");
  assert.equal(isDark(world.maps.MAP_ROCK_TUNNEL_1F!, host.state), true, "voltando, precisa do Flash de novo");
});
