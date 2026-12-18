import assert from "node:assert/strict";
import { test } from "node:test";
import { arrive, destinations, mapEntry, settle } from "../campaign/engine.js";
import type { ScriptHost } from "../campaign/script.js";
import { newGame, type ScriptPause } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { countWireless, wirelessSummary } from "./wireless.js";

test("tela sem fio: cada jogador conta uma vez; bate-papo na Union Room, minijogos só no total", () => {
  const status = countWireless([
    { userId: "a", activity: "union" },
    { userId: "a", activity: "trade" },
    { userId: "b", activity: "union" },
    { userId: "c", activity: "chat" },
    { userId: "c", activity: "union" },
    { userId: "d", activity: "battle" },
    { userId: "e", activity: "battle" },
    { userId: "f", activity: "minigame" },
  ]);
  assert.deepEqual(status, { trade: 1, battle: 2, union: 2, chat: 1, minigame: 1, total: 6 });
  assert.match(wirelessSummary(status), /2 na Union Room \(1 no bate-papo\), 1 trocando, 2 batalhando, 1 em minijogos/);
  assert.equal(wirelessSummary(countWireless([])), "-# 📡 Ninguém do servidor está se comunicando agora.");
});

const world = loadWorld();
const pauseOf = (player: ScriptHost): ScriptPause | undefined => player.state.script?.pause;
function host(): ScriptHost {
  return {
    world,
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [],
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

test("tela sem fio: o monitor do 2º andar (MB_CABLE_CLUB_WIRELESS_MONITOR) olhando para cima abre a tela", async () => {
  const player = host();
  player.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 2;
  await mapEntry.enterMap(player, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F", 10, 3, "up");
  await settle(player);
  const monitor = destinations({ ...player, rivalName: "Blue" }).find((destination) => destination.key === "wireless");
  assert.ok(monitor);
  assert.deepEqual(monitor.goals.map((goal) => [goal.x, goal.y, goal.facing]), [[8, 4, "up"]]);
  // antes da Pokédex: CableClub_EventScript_NotReadyYet
  player.state.frames = [];
  await arrive(player, { kind: "wireless" });
  assert.equal(pauseOf(player)?.kind, undefined);
  assert.match(player.state.frames.map((frame) => frame.text).join(" "), /ajustes/);
  player.state.flags.push("FLAG_SYS_POKEDEX_GET");
  await arrive(player, { kind: "wireless" });
  assert.equal(pauseOf(player)?.kind, "wireless");
});
