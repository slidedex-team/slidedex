import assert from "node:assert/strict";
import { test } from "node:test";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { arrive, behaviorName, destinations, mapEntry, resumeScript, settle } from "./engine.js";
import { fieldActions, useFieldAction } from "./field.js";
import { answerScript, type PartyMember, type ScriptHost } from "./script.js";
import { newHoennGame, type CampaignState } from "./state.js";
import { liveCell, loadWorld } from "./world.js";

const world = loadWorld("hoenn");

export function secretBaseHost(options: { moves?: string[]; female?: boolean } = {}) {
  const state: CampaignState = { ...newHoennGame(), map: "MAP_ROUTE119" };
  const party = [{ id: 1, dex: 252, name: "Groo", level: 20, moves: options.moves ?? ["secret-power"] }] as unknown as PartyMember[];
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: options.female ?? false, trainerId: 12347,
    itemName: (item: string) => item, speciesDex: () => undefined, speciesName: (dex: number) => "#" + dex,
    party: async () => party, heal: async () => undefined,
    abilities: { moves: { "secret-power": "Groo" }, rods: [], items: [] },
  } as unknown as ScriptHost;
  return { host, state };
}

const texts = (state: CampaignState) => state.frames.splice(0).map((frame) => frame.text);
const nameAt = (state: CampaignState, x: number, y: number) => behaviorName(world, liveCell(world.maps[state.map]!, state.session.tiles, x, y)!);

/** Anda até a opção do menu e faz o que ela faz. */
async function go(host: ScriptHost, key: string): Promise<void> {
  const destination = destinations(host).find((entry) => entry.key === key);
  assert.ok(destination, "sem a opção " + key + ": " + destinations(host).map((entry) => entry.key).join(" "));
  const goal = destination.goals[0]!;
  Object.assign(host.state.player, { x: goal.x, y: goal.y, facing: goal.facing });
  await arrive(host, goal.arrival);
}

/** Lê os textos e responde até o script acabar. */
async function play(host: ScriptHost, answers: number[]): Promise<string[]> {
  const { state } = host;
  const read = texts(state);
  for (let guard = 0; state.script && guard < 40; guard++) {
    if (state.script.pause?.kind === "yesno" || state.script.pause?.kind === "choice") await answerScript(host, answers.shift() ?? 0, mapEntry);
    else await resumeScript(host);
    await settle(host);
    read.push(...texts(state));
  }
  assert.equal(state.script, undefined, "o script não acabou");
  return read;
}

test("Secret Base: o Secret Power abre a moita, o jogador entra e aceita a base", async () => {
  const { host, state } = secretBaseHost();
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "up");
  assert.equal(nameAt(state, 5, 2), "MB_SECRET_BASE_SPOT_SHRUB");
  await go(host, "sb:5,2");
  const read = await play(host, [1, 1]);
  assert.ok(read.some((text) => text.includes("Groo") && text.includes("Secret Power")), read.join(" | "));
  assert.equal(state.map, "MAP_SECRET_BASE_SHRUB1");
  assert.deepEqual([state.player.x, state.player.y, state.player.facing], [3, 3, "up"]);
  assert.deepEqual([state.secretBases![0]!.id, state.secretBases![0]!.name, state.secretBases![0]!.trainerId, state.secretBases![0]!.entered], ["SECRET_BASE_SHRUB1_1", "Brendan", 12347, 1]);
  assert.ok(state.flags.includes("FLAG_RECEIVED_SECRET_POWER"));
  assert.equal(nameAt(state, 3, 2), "MB_SECRET_BASE_PC");
  assert.ok(!destinations(host).some((entry) => entry.key.startsWith("o:")), "ninguém mora na base do jogador");

  const exit = destinations(host).find((entry) => entry.key.startsWith("w:MAP_DYNAMIC"))!;
  assert.equal(exit.label, "Sair da Secret Base");
  Object.assign(state.player, { x: exit.goals[0]!.x, y: exit.goals[0]!.y, facing: "down" });
  await arrive(host, exit.goals[0]!.arrival);
  assert.deepEqual([state.map, state.player.x, state.player.y, state.player.facing], ["MAP_ROUTE119", 5, 3, "down"]);
  assert.equal(nameAt(state, 5, 2), "MB_SECRET_BASE_SPOT_SHRUB_OPEN", "a entrada da base fica aberta");
  assert.ok(!(state.visited ?? []).some((map) => map.startsWith("MAP_SECRET_BASE")), "a base não entra no menu Viajar");

  assert.equal(destinations(host).find((entry) => entry.key === "sb:5,2")!.label, "Entrar na sua Secret Base");
  delete state.vars.VAR_RESULT;
  await go(host, "sb:5,2");
  await play(host, []);
  assert.equal(state.map, "MAP_SECRET_BASE_SHRUB1");
  assert.equal(state.vars.VAR_RESULT, 0);
  assert.equal(nameAt(state, 3, 2), "MB_SECRET_BASE_PC");
  assert.equal(state.secretBases![0]!.entered, 2);
});

test("Secret Base: antes de aceitar não há computador, e quem recusa sai e a entrada se fecha", async () => {
  const { host, state } = secretBaseHost();
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "up");
  await go(host, "sb:5,2");
  for (let guard = 0; state.map === "MAP_ROUTE119" && guard < 10; guard++) {
    await (state.script?.pause?.kind === "yesno" ? answerScript(host, 1, mapEntry) : resumeScript(host));
    await settle(host);
  }
  assert.equal(state.script?.pause?.kind, "yesno");
  assert.notEqual(nameAt(state, 3, 2), "MB_SECRET_BASE_PC");
  const door = world.maps.MAP_SECRET_BASE_SHRUB1!.warps[0]!;
  assert.deepEqual([state.player.x, state.player.y], [door.x, door.y - 2], "SecretBase_Movement_EnterBase");
  await play(host, [0]);
  assert.deepEqual([state.map, state.player.x, state.player.y, state.player.facing], ["MAP_ROUTE119", 5, 3, "down"]);
  assert.equal(state.secretBases![0]!.id, "");
  assert.equal(nameAt(state, 5, 2), "MB_SECRET_BASE_SPOT_SHRUB");
});

test("Secret Base: sem Secret Power só dá para examinar", async () => {
  const { host, state } = secretBaseHost({ moves: ["pound"] });
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "up");
  await go(host, "sb:5,2");
  const read = await play(host, []);
  assert.equal(read.length, 1);
  assert.equal(state.map, "MAP_ROUTE119");
});

test("Secret Base: o golpe pelo menu da equipe só aparece de frente para o lugar, e mudar de base fecha a antiga", async () => {
  const { host, state } = secretBaseHost();
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "down");
  const offered = () => fieldActions(host).some((action) => action.key === "f:secret-power");
  assert.ok(!offered());
  state.player.facing = "up";
  assert.ok(offered());
  await useFieldAction(host, "f:secret-power", cryptoRng);
  await settle(host);
  await play(host, [1]);
  assert.equal(state.secretBases![0]!.id, "SECRET_BASE_SHRUB1_1");
  assert.ok(!offered());

  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 16, "up");
  assert.equal(nameAt(state, 5, 2), "MB_SECRET_BASE_SPOT_SHRUB_OPEN");
  await go(host, "sb:5,15");
  const read = await play(host, [1, 1, 1, 1]);
  assert.ok(read.some((text) => text.includes("Route 119")), "de onde é a base de agora: " + read.join(" | "));
  assert.notEqual(state.secretBases![0]!.id, "SECRET_BASE_SHRUB1_1");
  assert.match(state.secretBases![0]!.id, /^SECRET_BASE_/);
  assert.equal(state.vars.SLIDEDEX_STAT_MOVED_SECRET_BASE, 1);
  assert.match(state.map, /^MAP_SECRET_BASE_/);
});

test("Secret Base: as 75 entradas abrem com o Secret Power, cada uma na base dela", async () => {
  for (const map of Object.values(world.maps)) {
    for (const bg of map.bgs) {
      if (bg.type !== "secret_base") continue;
      const { host, state } = secretBaseHost();
      await mapEntry.enterMap(host, map.id, bg.x, bg.y + 1, "up");
      Object.assign(state.player, { x: bg.x, y: bg.y + 1, facing: "up" });
      await go(host, "sb:" + bg.x + "," + bg.y);
      await play(host, [1, 1]);
      assert.equal(state.map, "MAP_" + bg.secretBase!.replace(/_\d+$/, ""), map.id + " " + bg.x + "," + bg.y);
      assert.equal(state.secretBases![0]!.id, bg.secretBase);
      assert.equal(behaviorName(world, liveCell(world.maps[state.map]!, state.session.tiles, state.player.x, state.player.y - 1)!), "MB_SECRET_BASE_PC");
    }
  }
});
