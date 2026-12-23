import assert from "node:assert/strict";
import { test } from "node:test";
import type { TrainerRecords } from "./emerald/tvMix.js";
import { arrive, destinations, mapEntry, resumeScript, settle } from "./engine.js";
import { answerScript, startScript, type ScriptHost } from "./script.js";
import { newHoennGame, type CampaignState, type SecretBase } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const ATTENDANT = "CableClub_EventScript_DirectCornerAttendant";
const FLOOR = "MAP_MAUVILLE_CITY_POKEMON_CENTER_2F";
const BASE: SecretBase = { id: "SECRET_BASE_SHRUB1_1", userId: "u2", trainerId: 6, name: "Ana", female: true, entered: 1, decorations: [] };

async function makeHost(records: TrainerRecords[] | undefined, flags: string[] = []) {
  const state: CampaignState = { ...newHoennGame(), map: FLOOR };
  state.flags.push("FLAG_SYS_POKEDEX_GET", "FLAG_VISITED_MAUVILLE_CITY", ...flags);
  let seed = 1;
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: false, trainerId: 12347,
    rng: { next32: () => (seed = (Math.imul(seed, 1103515245) + 24691) >>> 0) }, itemName: (item: string) => item, moveName: (move: string) => move, speciesName: (dex: number) => "#" + dex, speciesDex: () => undefined,
    party: async () => [], heal: async () => undefined, abilities: { moves: {}, rods: [], items: [] }, seenSpecies: async () => new Set(),
    hasItem: async () => flags.includes("FLAG_GOT_POWDER_JAR"), localTime: () => ({ days: 1, hours: 12, minutes: 0 }), clock: () => 1_000_000,
    serverRecords: async () => structuredClone(records), serverBases: async () => [structuredClone(BASE)],
  } as unknown as ScriptHost;
  await mapEntry.enterMap(host, FLOOR, 9, 4, "up");
  await play(host, []);
  return { host, state };
}

const ANA = (phrase: [string, string]): TrainerRecords => ({ userId: "u2", name: "Ana", shows: [], news: [], trends: [{ words: phrase, trendiness: 900, max: 900, gaining: true, rand: 1 }], oldMan: { kind: "hipster" } as TrainerRecords["oldMan"] });

async function play(host: ScriptHost, answers: number[]): Promise<string> {
  const { state } = host;
  const read: string[] = [];
  for (let guard = 0; guard < 80; guard++) {
    await settle(host);
    for (const frame of state.frames.splice(0)) read.push(frame.text);
    if (!state.script) break;
    const kind = state.script.pause?.kind;
    if (kind === "yesno" || kind === "choice") {
      assert.ok(answers.length, "faltou responder: " + read.at(-1));
      await answerScript(host, answers.shift()!, mapEntry);
    } else await resumeScript(host);
  }
  assert.equal(state.script, undefined, "o script acabou");
  assert.equal(answers.length, 0);
  return read.join(" ").replace(/\s+/g, " ");
}

const talk = async (host: ScriptHost, label: string, answers: number[]) => {
  await startScript(host, label, mapEntry);
  return play(host, answers);
};

async function go(host: ScriptHost, find: (key: string) => boolean): Promise<string> {
  const destination = destinations(host).find((entry) => find(entry.key));
  assert.ok(destination, destinations(host).map((entry) => entry.key).join(" "));
  const goal = destination.goals[0]!;
  Object.assign(host.state.player, { x: goal.x, y: goal.y, facing: goal.facing });
  await arrive(host, goal.arrival);
  return play(host, []);
}

const seats = (host: ScriptHost) => destinations(host).filter((entry) => entry.key.startsWith("seat:"));

test("Record Corner: a atendente leva à sala, sentar mistura na hora e a volta é na frente do balcão", async () => {
  const { host, state } = await makeHost([ANA(["TOP", "DEMAIS"])], ["FLAG_RECEIVED_SECRET_POWER"]);
  // a mistura automática acabou de acontecer: a da sala não espera a hora passar
  assert.equal(state.tv?.mixedAt, 1_000_000);
  assert.match(await talk(host, ATTENDANT, [2, 1]), /salvou o jogo/);
  assert.equal(state.map, "MAP_RECORD_CORNER");
  assert.equal(seats(host).length, 4);
  assert.ok(destinations(host).some((entry) => entry.label === "Falar com Atendente"));
  assert.ok(!destinations(host).find((entry) => entry.key.startsWith("w:MAP_DYNAMIC"))!.soon, "dá para sair");
  assert.match(await talk(host, "RecordCorner_EventScript_Attendant", []), /Sente-se/);

  state.trends = undefined;
  state.secretBases = undefined;
  assert.match(await go(host, (key) => key === "seat:1"), /Misturando os registros… Os registros foram misturados/);
  assert.equal(state.player.facing, "left");
  assert.deepEqual(state.trends![0]!.words, ["TOP", "DEMAIS"]);
  assert.equal(state.secretBases![1]!.userId, "u2");
  assert.equal(state.oldMan?.kind, "hipster");
  assert.ok(state.flags.includes("FLAG_SYS_MIX_RECORD"));
  assert.equal(seats(host).length, 0, "uma mistura por visita");
  assert.doesNotMatch(await talk(host, "RecordCorner_EventScript_Attendant", []), /Sente-se/);

  await go(host, (key) => key.startsWith("w:MAP_DYNAMIC"));
  assert.equal(state.map, FLOOR);
  assert.equal(Number(state.vars.VAR_CABLE_CLUB_STATE), 0);
});

test("Record Corner: sem ninguém para misturar a atendente avisa, e sem salvar ela se despede", async () => {
  for (const records of [undefined, []]) {
    const { host, state } = await makeHost(records);
    assert.match(await talk(host, ATTENDANT, [2, 1]), /não está pronto/);
    assert.equal(state.map, FLOOR);
  }
  const { host, state } = await makeHost([ANA(["A", "B"])]);
  await talk(host, ATTENDANT, [2, 0]);
  assert.equal(state.map, FLOOR);
});

test("Record Corner sem fio: com o Powder Jar o grupo é o servidor", async () => {
  for (const choice of [0, 1]) {
    const { host, state } = await makeHost([ANA(["TOP", "DEMAIS"])], ["FLAG_GOT_POWDER_JAR"]);
    await talk(host, ATTENDANT, [2, 1, 1, choice]);
    assert.equal(state.map, "MAP_RECORD_CORNER");
    await go(host, (key) => key === "seat:0");
    assert.deepEqual(state.trends![0]!.words, ["TOP", "DEMAIS"]);
    await go(host, (key) => key.startsWith("w:MAP_DYNAMIC"));
    assert.equal(state.map, FLOOR);
  }
});
