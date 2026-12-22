import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry } from "./engine.js";
import { answerScript, startScript, type PartyMember, type ScriptHost } from "./script.js";
import { newHoennGame } from "./state.js";
import type { World, WorldMap } from "./world.js";

const DEX: Record<string, number> = { SPECIES_TREECKO: 252, SPECIES_TORCHIC: 255, SPECIES_MUDKIP: 258, SPECIES_ZIGZAGOON: 263, SPECIES_WAILORD: 321, SPECIES_RELICANTH: 369 };

function map(id: string, type: string): WorldMap {
  return { id, name: id, type, width: 20, height: 20, below: "", above: "", border: { width: 1, height: 1, below: "", above: "" }, connections: [], warps: [{ x: 3, y: 4, elevation: 0, dest: "", destWarp: 0 }], objects: [], coords: [], bgs: [], cells: new Array(400).fill(3 << 14), encounters: null };
}

function setup(scripts: Record<string, string[][]>, options: { female?: boolean; party?: Partial<PartyMember>[]; hours?: number; days?: number } = {}) {
  const maps = Object.fromEntries([["MAP_ROUTE101", "MAP_TYPE_ROUTE"], ["MAP_CAVE", "MAP_TYPE_UNDERGROUND"], ["MAP_RUSTURF_TUNNEL", "MAP_TYPE_UNDERGROUND"]].map(([id, type]) => [id, map(id!, type!)]));
  const world = { maps, scenery: {}, graphics: {}, behaviors: {}, healLocations: [], tileAnims: { atlas: "", columns: 1, anims: [], variants: [] }, scripts: { scripts, texts: {}, next: {} }, texts: { Ligacao: "Alô, {PLAYER}?", gText_RegisteredTrainerinPokeNav: "Registrou {STR_VAR_1} {STR_VAR_2}!" } } as unknown as World;
  const state = { ...newHoennGame(), map: "MAP_ROUTE101", player: { x: 5, y: 5, facing: "down" as const, elevation: 3 } };
  const given: [number, number][] = [];
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: options.female ?? false, trainerId: 12347,
    itemName: (item: string) => ({ ITEM_POKE_BALL: "Poké Ball", ITEM_ORAN_BERRY: "Oran Berry" })[item] ?? item,
    speciesDex: (constant: string) => DEX[constant],
    speciesName: (dex: number) => "#" + dex,
    party: async () => (options.party ?? []) as PartyMember[],
    giveMon: async (dex: number, level: number) => (given.push([dex, level]), 77),
    localTime: () => ({ days: options.days ?? 0, hours: options.hours ?? 12, minutes: 0 }),
    trainerName: async () => ({ className: "Youngster", name: "Calvin" }),
  } as unknown as ScriptHost;
  return { host, state, given, run: (label = "S") => startScript(host, label, mapEntry) };
}

test("Emerald: a mala do Birch dá o inicial no nível 5 e emenda na primeira batalha", async () => {
  const { host, state, given, run } = setup({ S: [["special", "ChooseStarter"], ["setvar", "VAR_ROUTE101_STATE", "3"], ["end"]] });
  await run();
  assert.deepEqual(state.script?.pause, { kind: "starter" });
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(given, [[255, 5]]);
  assert.equal(state.vars.VAR_STARTER_MON, 1);
  assert.deepEqual(state.script?.pause, { kind: "wild", species: 263, level: 2, first: true });
  assert.equal(state.vars.VAR_ROUTE101_STATE, undefined, "o script espera o fim da batalha");
});

test("Emerald: o warpsilent é um warp, e o UpdateShoalTideFlag só muda a maré vindo de fora", async () => {
  const scripts = { S: [["warpsilent", "MAP_CAVE", "0"], ["setflag", "FLAG_X"]], T: [["special", "UpdateShoalTideFlag"], ["end"]] };
  const high = setup(scripts, { hours: 9 });
  await high.run();
  assert.deepEqual([high.state.map, high.state.player.x, high.state.player.y], ["MAP_CAVE", 3, 4]);
  assert.ok(!high.state.flags.includes("FLAG_X"), "o warp termina o script");
  await high.run("T");
  assert.ok(high.state.flags.includes("FLAG_SYS_SHOAL_TIDE"), "9h é maré alta");
  const low = setup(scripts, { hours: 3 });
  low.state.flags.push("FLAG_SYS_SHOAL_TIDE");
  await low.run("T");
  assert.ok(low.state.flags.includes("FLAG_SYS_SHOAL_TIDE"), "sem ter vindo de fora nada muda");
  await low.run();
  await low.run("T");
  assert.ok(!low.state.flags.includes("FLAG_SYS_SHOAL_TIDE"), "3h é maré baixa");
});

test("Emerald: nomes no plural, filho e filha, registro do Match Call e ligação do PokéNav", async () => {
  const S = [["bufferitemnameplural", "STR_VAR_3", "ITEM_ORAN_BERRY", "2"], ["bufferitemnameplural", "STR_VAR_2", "ITEM_POKE_BALL", "1"], ["special", "GetRivalSonDaughterString"], ["end"]];
  const girl = setup({ S }, { female: true });
  await girl.run();
  assert.deepEqual([girl.state.strVars.STR_VAR_3, girl.state.strVars.STR_VAR_2, girl.state.strVars.STR_VAR_1], ["Oran Berries", "Poké Ball", "filho"]);
  const call = setup({ S: [["register_matchcall", "TRAINER_CALVIN_1"], ["pokenavcall", "Ligacao"], ["setvar", "VAR_0x8004", "TRAINER_CALVIN_1"], ["specialvar", "VAR_RESULT", "IsTrainerRegistered"], ["end"]] });
  await call.run();
  assert.deepEqual(call.state.frames.map((frame) => frame.text), ["Registrou Youngster Calvin!", "Alô, Brendan?"]);
  assert.equal(call.state.vars.VAR_RESULT, 1);
});

test("Emerald: o TM semanal de Pacifidlog, o túnel de Rusturf e a dupla da Sealed Chamber", async () => {
  const party = [{ dex: 321 }, { dex: 1 }, { dex: 369 }];
  const S = [["specialvar", "VAR_A", "GetDaysUntilPacifidlogTMAvailable"], ["specialvar", "VAR_B", "CheckRelicanthWailord"], ["specialvar", "VAR_C", "TryUpdateRusturfTunnelState"], ["specialvar", "VAR_D", "GetPlayerTrainerIdOnesDigit"], ["end"]];
  const { state, run } = setup({ S }, { party, days: 5 });
  state.map = "MAP_RUSTURF_TUNNEL";
  state.vars.VAR_PACIFIDLOG_TM_RECEIVED_DAY = 3;
  state.flags.push("FLAG_HIDE_RUSTURF_TUNNEL_ROCK_2");
  await run();
  assert.deepEqual([state.vars.VAR_A, state.vars.VAR_B, state.vars.VAR_C, state.vars.VAR_D, state.vars.VAR_RUSTURF_TUNNEL_STATE], [5, 1, 1, 7, 5]);
  const swapped = setup({ S }, { party: [...party].reverse() });
  await swapped.run();
  assert.equal(swapped.state.vars.VAR_B, 0, "o Wailord tem de estar na frente");
});
