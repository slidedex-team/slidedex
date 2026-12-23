import assert from "node:assert/strict";
import { test } from "node:test";
import { putRecordMixShow, putShow, tvOf, updateTelevisionPerDay } from "./emerald/tv.js";
import { TV_OFF, TV_ON } from "./emerald/tvData.js";
import { arrive, destinations, encounterStep, mapEntry, resumeScript, settle } from "./engine.js";
import { answerScript, objectVisible, type ScriptHost } from "./script.js";
import { newHoennGame, type CampaignState } from "./state.js";
import { televisedOutbreak } from "./emerald/tv.js";
import { cellEncounter, loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const NAMES: Record<number, string> = { 252: "Treecko", 273: "Seedot", 300: "Skitty", 309: "Electrike", 81: "Magnemite" };
/** O LCG do jogo, para os sorteios serem sempre os mesmos. */
const lcg = (seed: number) => {
  let value = seed;
  return { next32: () => (value = (Math.imul(value, 1103515245) + 24691) >>> 0) };
};

export function tvHost(options: { female?: boolean; hours?: number; seed?: number } = {}) {
  const state: CampaignState = { ...newHoennGame(), map: "MAP_OLDALE_TOWN" };
  state.flags.push("FLAG_SYS_TV_START", "FLAG_SYS_TV_HOME");
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: options.female ?? false, trainerId: 0x54321,
    itemName: (item: string) => item.replace("ITEM_", ""), moveName: (move: string) => move.replace("MOVE_", "").toLowerCase(), speciesName: (dex: number) => NAMES[dex] ?? "#" + dex,
    speciesDex: (name: string) => Number(Object.entries(NAMES).find(([, value]) => "SPECIES_" + value.toUpperCase() === name)?.[0]) || undefined,
    speciesByGen3Index: (index: number) => index, seenSpecies: async () => new Set([252, 273]),
    party: async () => [], heal: async () => undefined, rng: lcg(options.seed ?? 1), localTime: () => ({ days: 3, hours: options.hours ?? 12, minutes: 0 }),
  } as unknown as ScriptHost;
  return { host, state };
}

/** Entra na casa de Oldale que tem TV e assiste. */
async function watch(host: ScriptHost, map = "MAP_OLDALE_TOWN_HOUSE2", at = [2, 2]): Promise<{ read: string[]; lit: (string | undefined)[] }> {
  const { state } = host;
  await mapEntry.enterMap(host, map, at[0]!, at[1]!, "up");
  state.frames.length = 0;
  const tv = destinations(host).find((entry) => entry.label.includes("Televisão"));
  assert.ok(tv, destinations(host).map((entry) => entry.label).join(" | "));
  const lit = [tile(state)];
  await arrive(host, tv.goals[0]!.arrival);
  const read: string[] = [];
  for (let guard = 0; guard < 60; guard++) {
    for (const frame of state.frames.splice(0)) read.push(frame.text);
    if (!state.script) break;
    await (state.script.pause ? answerScript(host, 0, mapEntry) : resumeScript(host));
    await settle(host);
  }
  assert.equal(state.script, undefined);
  return { read, lit: [...lit, tile(state)] };
}
const tile = (state: CampaignState) => Object.values(state.session.tiles ?? {}).find((entry) => entry.metatile.includes("TV"))?.metatile;

test("TV: sem programa nenhum a tela fica apagada e o texto é o do pai ou da mãe", async () => {
  const { host, state } = tvHost();
  const { read, lit } = await watch(host);
  assert.deepEqual(lit, [undefined, TV_OFF]);
  assert.equal(read.length, 1);
  assert.match(read[0]!, /(MÃE|PAI)/);
  assert.equal(state.vars.SLIDEDEX_STAT_WATCHED_TV, 1);
});

test("TV: um programa no ar acende a tela, passa inteiro e sai do ar", async () => {
  const { host, state } = tvHost();
  putShow(host, 0, "FAN_CLUB_SPECIAL", { idol: "Norman", score: 90, words: ["FORTE"] }, true);
  const { read, lit } = await watch(host);
  assert.deepEqual(lit, [TV_ON, TV_OFF]);
  const said = (n: string, third: string) => world.texts["gTVTrainerFanClubSpecialText" + n]!.replace(/\{STR_VAR_1\}/g, "Norman").replace(/\{STR_VAR_2\}/g, "Brendan").replace(/\{STR_VAR_3\}/g, third);
  assert.equal(read.join(" ").replace(/\s+/g, " "), [said("00", "FORTE"), said("01", "90"), said("05", "FORTE")].join(" ").replace(/\\[pnl]/g, " ").replace(/\s+/g, " "));
  assert.equal(tvOf(state).shows[0]!.active, false);
  assert.ok(state.flags.includes("FLAG_SYS_TV_WATCH"));
  // de novo na mesma sala: já assistiu
  const again = await watch(host);
  assert.match(again.read.join(" "), /(MÃE|PAI)/);
});

test("TV: os programas do Record Mix não passam na TV de quem os fez", async () => {
  const { host, state } = tvHost();
  assert.equal(putRecordMixShow(host, "TREND_WATCHER", () => ({ female: false, words: ["A", "B"] })), true);
  assert.equal(putRecordMixShow(host, "TREND_WATCHER", () => ({ female: false, words: ["C", "D"] })), false, "um de cada tipo por vez");
  assert.equal(tvOf(state).shows[5]!.active, false);
  assert.deepEqual((await watch(host)).lit, [undefined, TV_OFF]);
});

test("TV: a casa do jogador passa o filme, e a notícia dos Lati quando ela está no ar", async () => {
  const { host, state } = tvHost();
  const movie = await watch(host, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F", [4, 5]);
  assert.equal(movie.read.length > 0, true);
  assert.equal(movie.lit[0], undefined);
  state.flags.push("FLAG_SYS_TV_LATIAS_LATIOS");
  const lati = await watch(host, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F", [4, 5]);
  assert.deepEqual(lati.lit, [TV_ON, TV_OFF]);
  assert.ok(state.flags.includes("FLAG_LATIOS_OR_LATIAS_ROAMING") && !state.flags.includes("FLAG_SYS_TV_LATIAS_LATIOS"));
});

test("TV: a notícia conta os dias, chega e acaba", async () => {
  const { host, state } = tvHost();
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  tvOf(state).news.push({ kind: 3, days: 4, state: "upcoming" });
  assert.deepEqual((await watch(host)).lit, [undefined, TV_OFF], "nada no primeiro dia");
  updateTelevisionPerDay(host, 2);
  const soon = await watch(host);
  assert.deepEqual(soon.lit, [TV_ON, TV_OFF]);
  assert.match(soon.read.join(" "), /\b2\b/);
  assert.equal(tvOf(state).news[0]!.state, "inactive");
  updateTelevisionPerDay(host, 2);
  assert.equal(tvOf(state).news[0]!.state, "upcoming");
  await watch(host);
  assert.equal(tvOf(state).news[0]!.state, "active");
  const roof = "MAP_LILYCOVE_CITY_DEPARTMENT_STORE_ROOFTOP";
  const clerk = world.maps[roof]!.objects.find((object) => object.script.endsWith("_SaleWoman"))!;
  await mapEntry.enterMap(host, roof, 8, 5, "up");
  assert.ok(objectVisible(state, clerk), "a liquidação do terraço abriu");
  updateTelevisionPerDay(host, 1);
  await mapEntry.enterMap(host, roof, 8, 5, "up");
  assert.ok(!objectVisible(state, clerk));
  assert.deepEqual(tvOf(state).news, []);
});

test("TV: o surto passa no dia, começa quando o jogador assiste e dura dois dias", async () => {
  const { host, state } = tvHost();
  putShow(host, 0, "MASS_OUTBREAK", { species: "SPECIES_SKITTY", map: "MAP_ROUTE116", level: 8, moves: ["growl", "tackle", "tail-whip", "attract"], days: 1 }, true);
  assert.deepEqual((await watch(host)).lit, [undefined, TV_OFF], "o surto é só amanhã");
  updateTelevisionPerDay(host, 1);
  const { read } = await watch(host);
  assert.match(read.join(" "), /Route 116/);
  assert.match(read.join(" "), /Skitty/);
  const outbreak = televisedOutbreak(state)!;
  assert.deepEqual(outbreak, { map: "MAP_ROUTE116", species: "SPECIES_SKITTY", min: 8, max: 8, moves: ["growl", "tackle", "tail-whip", "attract"] });
  const map = world.maps.MAP_ROUTE116!;
  const grass = map.cells.find((cell) => cellEncounter(cell) === 1)!;
  const rng = lcg(7);
  const swarm = Array.from({ length: 4000 }, () => encounterStep(map, grass, { ...state, map: map.id, encounter: { steps: 50, buff: 0, prevBehavior: grass & 0x1ff } }, rng, { outbreak })).filter((roll) => roll !== null);
  const share = swarm.filter((roll) => roll.moves?.join() === outbreak.moves!.join()).length / swarm.length;
  assert.ok(share > 0.4 && share < 0.6, String(share));
  updateTelevisionPerDay(host, 1);
  assert.ok(televisedOutbreak(state));
  updateTelevisionPerDay(host, 1);
  assert.equal(televisedOutbreak(state), undefined);
});

test("TV: 100 batalhas selvagens no dia viram o programa dos números 1", () => {
  const { host, state } = tvHost();
  state.vars.VAR_DAILY_WILDS = 120;
  updateTelevisionPerDay(host, 1);
  const show = tvOf(state).shows[5]!;
  assert.deepEqual([show.kind, show.active, (show as { action: number }).action, (show as { count: number }).count], ["NUMBER_ONE", false, 2, 120]);
  assert.equal(state.vars.VAR_DAILY_WILDS, 0);
});
