import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pokeblock } from "../../../domain/battle/types.js";
import { pokeblockGain } from "../../../domain/battle/engine.js";
import { seededRng } from "../../../domain/pokemon/rng.js";
import { NATURES } from "../../../domain/stats.js";
import { mapEntry } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { answerScript, runSilently, startScript } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { emeraldAct } from "./screens.js";
import { activeFeeder, feederInFront, feederNature, fillFeeder, stepFeeders } from "./safari.js";
import { emeraldDestinations } from "./walk.js";

const world = loadWorld("hoenn");
const block = (over: Partial<Pokeblock> = {}): Pokeblock => ({ color: "red", spicy: 10, dry: 0, sweet: 0, bitter: 0, sour: 0, feel: 20, ...over });

function trainer(map: string): Player {
  const p = player(world);
  Object.assign(p, { state: { ...newHoennGame(), map }, localTime: () => ({ days: 1, hours: 10, minutes: 0 }) });
  return p;
}
const paused = (p: Player) => p.state.script?.pause;
const said = (p: Player) => p.state.frames.map((frame) => frame.text).join(" ");
const act = (p: Player, ...args: string[]) => {
  p.state.frames = [];
  return emeraldAct({ host: p, state: p.state, userId: "u1", container: {} } as unknown as Session, args, []);
};
async function start(p: Player, label: string): Promise<void> {
  p.state.frames = [];
  p.state.script = undefined;
  await startScript(p, label, mapEntry);
}

test("Safari Zone: a portaria cobra 500, dá 30 Safari Balls e 500 passos; sem o Pokéblock Case não entra", async () => {
  const p = trainer("MAP_ROUTE121_SAFARI_ZONE_ENTRANCE");
  const paid: number[] = [];
  p.spendMoney = async (amount: number) => paid.push(amount) > 0;
  await start(p, "Route121_SafariZoneEntrance_EventScript_EntranceCounterTrigger");
  assert.equal(paused(p)?.kind, "yesno");
  await answerScript(p, 1, mapEntry);
  assert.ok(!p.state.flags.includes("FLAG_SYS_SAFARI_MODE"), "sem o estojo");
  p.bag.set("ITEM_POKEBLOCK_CASE", 1);
  await start(p, "Route121_SafariZoneEntrance_EventScript_EntranceCounterTrigger");
  await answerScript(p, 1, mapEntry);
  assert.ok(p.state.flags.includes("FLAG_SYS_SAFARI_MODE"));
  assert.deepEqual([p.state.vars.SLIDEDEX_SAFARI_BALLS, p.state.vars.SLIDEDEX_SAFARI_STEPS], [30, 500]);
  assert.deepEqual(paid, [500]);
  assert.equal(p.state.map, "MAP_SAFARI_ZONE_SOUTH");
});

test("Safari Zone: há comedouros em todas as áreas de encontro, e o Pokéblock posto dura 100 passos", async () => {
  const areas = Object.keys(world.maps).filter((map) => /^MAP_SAFARI_ZONE_(?!REST)/.test(map));
  const feeders = areas.map((map) => emeraldDestinations(trainer(map)).find((entry) => entry.key === "m:EventScript_PokeBlockFeeder"));
  assert.ok(feeders.filter(Boolean).length >= 4, feeders.map(Boolean).join());

  const p = trainer("MAP_SAFARI_ZONE_SOUTH");
  const goal = emeraldDestinations(p).find((entry) => entry.key === "m:EventScript_PokeBlockFeeder")!.goals[0]!;
  p.state.player = { ...p.state.player, x: goal.x, y: goal.y, facing: goal.facing };
  p.state.pokeblocks = [block({ color: "blue", spicy: 0, dry: 12 }), block()];
  await start(p, "EventScript_PokeBlockFeeder");
  await answerScript(p, 1, mapEntry);
  assert.deepEqual(paused(p), { kind: "pokeblocks", where: "feeder" });
  await act(p, "ok", "0");
  assert.match(said(p), /Pokéblock azul/i);
  assert.equal(p.state.script, undefined);
  assert.deepEqual(p.state.pokeblocks.map((entry) => entry.color), ["red"]);
  assert.equal(feederInFront(p.state)?.color, "blue");

  await start(p, "EventScript_PokeBlockFeeder");
  assert.equal(paused(p), undefined, "já tem um ali");
  assert.match(said(p), /azul/i);
  stepFeeders(p.state, 99);
  assert.equal(feederInFront(p.state)?.color, "blue");
  stepFeeders(p.state, 1);
  assert.equal(p.state.feeders, undefined);

  await start(p, "EventScript_PokeBlockFeeder");
  await answerScript(p, 1, mapEntry);
  await act(p, "no");
  assert.equal(p.state.pokeblocks.length, 1, "desistiu");
  assert.equal(p.state.feeders, undefined);
});

test("PickWildMonNature: perto do comedouro, 80% dos selvagens gostam do Pokéblock dele", () => {
  const { state } = trainer("MAP_SAFARI_ZONE_SOUTH");
  state.player = { ...state.player, x: 10, y: 10, facing: "up" };
  const spicy = block();
  const roll = (count: number) => {
    const rng = seededRng(3);
    return Array.from({ length: count }, () => feederNature(state, rng));
  };
  assert.ok(roll(50).every((nature) => nature === undefined), "sem comedouro");
  fillFeeder(state, spicy);
  const natures = roll(1000);
  const drawn = natures.filter((nature) => nature !== undefined);
  assert.ok(drawn.length > 750 && drawn.length < 850, String(drawn.length));
  assert.ok(drawn.every((nature) => pokeblockGain(nature, spicy) > 0));
  assert.equal(new Set(drawn).size, NATURES.filter((nature) => pokeblockGain(nature, spicy) > 0).length);
  state.player = { ...state.player, x: 13, y: 7 };
  assert.ok(activeFeeder(state), "a 5 blocos do comedouro (10,9)");
  state.player = { ...state.player, x: 14, y: 7 };
  assert.equal(activeFeeder(state), undefined, "a 6 blocos");
});

test("Contest Lady: aparece pelo ID do treinador, pede um Pokéblock e o Pokémon dela gosta do sabor da categoria", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_POKEMON_CENTER_1F");
  p.trainerId = 4;
  await runSilently(p, "LilycoveCity_PokemonCenter_1F_OnTransition", mapEntry);
  assert.equal(p.state.vars.VAR_OBJ_GFX_ID_0, "OBJ_EVENT_GFX_GIRL_2");
  assert.ok(!p.state.flags.includes("FLAG_HIDE_LILYCOVE_POKEMON_CENTER_CONTEST_LADY_MON"));
  p.state.contestLady = { category: 1, good: 0, other: 0 };
  p.bag.set("ITEM_POKEBLOCK_CASE", 1);
  p.state.pokeblocks = [block({ color: "blue", spicy: 0, dry: 12 })];
  await start(p, "LilycoveCity_PokemonCenter_1F_EventScript_LilycoveLady");
  assert.equal(paused(p)?.kind, "yesno");
  assert.match(said(p), /VINNY/);
  await answerScript(p, 1, mapEntry);
  assert.deepEqual(paused(p), { kind: "pokeblocks", where: "lady" });
  await act(p, "ok", "0");
  assert.match(said(p), /beleza/);
  assert.deepEqual(p.state.contestLady, { category: 1, good: 1, other: 0, given: true });
  assert.equal(p.state.pokeblocks.length, 0);
  await start(p, "LilycoveCity_PokemonCenter_1F_EventScript_LilycoveLady");
  assert.equal(p.state.script, undefined, "já ganhou o dela");

  const other = trainer("MAP_LILYCOVE_CITY_POKEMON_CENTER_1F");
  other.trainerId = 1;
  await runSilently(other, "LilycoveCity_PokemonCenter_1F_OnTransition", mapEntry);
  assert.equal(other.state.vars.VAR_OBJ_GFX_ID_0, "OBJ_EVENT_GFX_WOMAN_4");
  assert.ok(other.state.flags.includes("FLAG_HIDE_LILYCOVE_POKEMON_CENTER_CONTEST_LADY_MON"));
});
