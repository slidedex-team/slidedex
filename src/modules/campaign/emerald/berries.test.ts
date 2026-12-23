import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, resumeScript } from "../engine.js";
import { fieldActions, useFieldAction } from "../field.js";
import { noEncounters, player, type Player } from "../playthroughKit.js";
import { answerScript, startScript } from "../script.js";
import { newHoennGame } from "../state.js";
import { loadWorld, type World } from "../world.js";
import { chooseBerry, updateTrees, wifePhrase } from "./berries.js";
import { berries, berryOf } from "./berryData.js";
import { berryTreeGfx, berryYield, growTrees } from "./berryTrees.js";

let hoenn: World | undefined;

function trainer(map: string, time = { days: 1, hours: 10, minutes: 0 }): Player {
  const p = player((hoenn ??= loadWorld("hoenn")));
  Object.assign(p, {
    state: { ...newHoennGame(), map },
    localTime: () => time,
    bagItems: async () => Object.fromEntries([...p.bag].map(([item, count]) => [item.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-"), count])),
  });
  p.state.flags.push("FLAG_SYS_CLOCK_SET");
  return p;
}

const paused = (p: Player) => p.state.script?.pause;
const said = (p: Player) => p.state.frames.map((frame) => frame.text).filter(Boolean);
const tree = (p: Player, map: string, index = 0) => p.world.maps[map]!.objects.filter((object) => object.gfx === "OBJ_EVENT_GFX_BERRY_TREE")[index]!;

/** O jogador logo abaixo da planta, virado para ela. */
async function talk(p: Player, id: { id: string; x: number; y: number }): Promise<void> {
  p.state.player = { x: id.x, y: id.y + 1, facing: "up", elevation: 3 };
  p.state.frames = [];
  p.state.vars.VAR_LAST_TALKED = id.id;
  await startScript(p, "BerryTreeScript", mapEntry);
}

test("Hoenn: o começo do jogo planta as Berries das rotas, e elas só crescem depois de vistas", async () => {
  const p = trainer("MAP_ROUTE102");
  await updateTrees(p);
  const planted = Object.values(p.state.berryTrees!);
  assert.equal(planted.length, 80, "as outras 8 das 88 são terra fofa vazia");
  assert.ok(planted.every((entry) => berryOf(entry.berry)));
  const id = tree(p, "MAP_ROUTE102").sight!;
  const before = { ...p.state.berryTrees![id]! };
  assert.equal(before.unseen, true);
  growTrees(p.state, 10_000, noEncounters);
  assert.deepEqual(p.state.berryTrees![id], before);
});

test("Hoenn: a árvore cresce com o relógio do jogador, rende mais regada e volta a brotar", async () => {
  const time = { days: 1, hours: 10, minutes: 0 };
  const p = trainer("MAP_ROUTE102", time);
  await updateTrees(p);
  const spot = tree(p, "MAP_ROUTE102");
  const id = spot.sight!;
  const oran = berryOf("oran-berry")!;
  delete p.state.berryTrees![id];
  p.bag.set("ITEM_ORAN_BERRY", 2);
  p.bag.set("ITEM_WAILMER_PAIL", 1);

  await talk(p, spot);
  assert.equal(p.state.script?.pause?.kind, "yesno", "pergunta se quer plantar");
  await answerScript(p, 1, mapEntry);
  assert.deepEqual(paused(p), { kind: "berry", purpose: "plant" });
  chooseBerry(p.state, "oran-berry");
  await resumeScript(p);
  assert.equal(p.state.script, undefined);
  assert.equal(p.bag.get("ITEM_ORAN_BERRY"), 1, "gastou uma Berry");
  assert.deepEqual(p.state.berryTrees![id], { berry: "oran-berry", stage: 1, minutes: oran.hours * 60 });
  assert.equal(p.state.vars.VAR_DAILY_PLANTED_BERRIES, 1);
  assert.equal(berryTreeGfx(p.state, spot), "BERRY_TREE_ORAN/1");

  for (let stage = 1; stage <= 4; stage++) {
    assert.equal(p.state.berryTrees![id]!.stage, stage);
    await talk(p, spot);
    assert.equal(paused(p)?.kind, "yesno", "pergunta se quer regar");
    await answerScript(p, 1, mapEntry);
    assert.equal(p.state.script, undefined);
    time.hours += oran.hours;
    time.days += Math.floor(time.hours / 24);
    time.hours %= 24;
    await updateTrees(p);
  }
  const grown = p.state.berryTrees![id]!;
  assert.equal(grown.stage, 5);
  assert.equal(grown.water, 15);
  assert.ok(grown.yield! >= oran.max - 1 && grown.yield! <= oran.max, "regada nas quatro fases rende quase o máximo");

  await talk(p, spot);
  await answerScript(p, 1, mapEntry);
  assert.equal(p.bag.get("ITEM_ORAN_BERRY"), 1 + grown.yield!);
  assert.equal(p.state.berryTrees![id], undefined, "colhida, a terra fica vazia");
  assert.equal(p.state.vars.VAR_DAILY_PICKED_BERRIES, grown.yield);

  p.state.berryTrees![id] = { berry: "oran-berry", stage: 5, minutes: 1, yield: 2 };
  growTrees(p.state, 1, noEncounters);
  assert.deepEqual(p.state.berryTrees![id], { berry: "oran-berry", stage: 2, minutes: oran.hours * 60, regrown: 1 });
  p.state.berryTrees![id] = { berry: "oran-berry", stage: 5, minutes: 1, yield: 2, regrown: 9 };
  growTrees(p.state, 1, noEncounters);
  assert.equal(p.state.berryTrees![id], undefined, "na décima vez ela some");
});

test("Hoenn: mochila cheia deixa a Berry no pé, e desistir de plantar não gasta nada", async () => {
  const p = trainer("MAP_ROUTE102");
  const spot = tree(p, "MAP_ROUTE102");
  await updateTrees(p);
  p.state.berryTrees![spot.sight!] = { berry: "pecha-berry", stage: 5, minutes: 60, yield: 3 };
  Object.assign(p, { addItem: async () => false });
  await talk(p, spot);
  await answerScript(p, 1, mapEntry);
  assert.equal(p.state.berryTrees![spot.sight!]!.stage, 5);
  delete p.state.berryTrees![spot.sight!];
  p.bag.set("ITEM_PECHA_BERRY", 1);
  await talk(p, spot);
  await answerScript(p, 1, mapEntry);
  chooseBerry(p.state, undefined);
  await resumeScript(p);
  assert.equal(p.bag.get("ITEM_PECHA_BERRY"), 1);
  assert.equal(p.state.berryTrees![spot.sight!], undefined);
});

test("Hoenn: o Wailmer Pail rega a planta da frente", async () => {
  const p = trainer("MAP_ROUTE102");
  const spot = tree(p, "MAP_ROUTE102");
  await updateTrees(p);
  p.state.berryTrees![spot.sight!] = { berry: "pecha-berry", stage: 3, minutes: 60 };
  p.state.player = { x: spot.x, y: spot.y + 1, facing: "up", elevation: 3 };
  Object.defineProperty(p, "abilities", { value: { moves: {}, rods: [], items: ["wailmer-pail"] } });
  assert.ok(fieldActions(p).some((action) => action.key === "f:wailmer-pail"));
  await useFieldAction(p, "f:wailmer-pail", noEncounters);
  assert.equal(p.state.berryTrees![spot.sight!]!.water, 4);
  assert.ok(p.state.frames.some((frame) => frame.avatar === "watering"));
});

test("Hoenn: Berry Master, a mulher dele, as floristas e a Kiri dão as Berries do jogo", async () => {
  const gives = async (map: string, script: string, after?: (p: Player) => Promise<void>) => {
    const p = trainer(map);
    await startScript(p, script, mapEntry);
    await after?.(p);
    assert.equal(p.state.script, undefined, script);
    return { p, items: [...p.bag].map(([item, count]) => item + "×" + count) };
  };
  const indexes = (items: string[]) => items.map((item) => berries().findIndex((berry) => "ITEM_" + berry.item.toUpperCase().replace(/-/g, "_") === item.replace(/×\d+$/, "")));
  const master = await gives("MAP_ROUTE123_BERRY_MASTERS_HOUSE", "Route123_BerryMastersHouse_EventScript_BerryMaster");
  assert.ok(master.items.length >= 1 && indexes(master.items).every((index) => index >= 20 && index < 30), master.items.join());
  await startScript(master.p, "Route123_BerryMastersHouse_EventScript_BerryMaster", mapEntry);
  assert.equal([...master.p.bag.values()].reduce((sum, count) => sum + count, 0), 2, "duas por dia");
  const girl = await gives("MAP_ROUTE104_PRETTY_PETAL_FLOWER_SHOP", "Route104_PrettyPetalFlowerShop_EventScript_RandomBerryGirl");
  assert.ok(girl.items.length === 1 && indexes(girl.items).every((index) => index >= 0 && index < 8), girl.items.join());
  const pail = await gives("MAP_ROUTE104_PRETTY_PETAL_FLOWER_SHOP", "Route104_PrettyPetalFlowerShop_EventScript_WailmerPailGirl");
  assert.deepEqual(pail.items, ["ITEM_WAILMER_PAIL×1"]);
  const kiri = await gives("MAP_SOOTOPOLIS_CITY", "SootopolisCity_EventScript_Kiri");
  assert.ok(indexes(kiri.items).some((index) => index >= 20 && index < 30), kiri.items.join());

  const wife = (words: string[] | undefined) =>
    gives("MAP_ROUTE123_BERRY_MASTERS_HOUSE", "Route123_BerryMastersHouse_EventScript_BerryMastersWife", async (p) => {
      assert.deepEqual(p.state.script?.pause, { kind: "saying" });
      p.state.vars.VAR_RESULT = words ? 1 : 0;
      p.state.vars.VAR_0x8004 = words ? wifePhrase(words) : 0;
          await resumeScript(p);
    });
  assert.deepEqual((await wife(["Super", "Hustle"])).items, ["ITEM_BELUE_BERRY×1"]);
  assert.deepEqual((await wife(["great", "battle"])).items, ["ITEM_SPELON_BERRY×1"]);
  const plain = await wife(["bom", "dia"]);
  assert.ok(plain.items.length === 1 && indexes(plain.items).every((index) => index >= 0 && index < 10), plain.items.join());
  assert.deepEqual((await wife(undefined)).items, []);
});

test("Hoenn: a colheita vai do mínimo ao máximo conforme as fases regadas (CalcBerryYieldInternal)", () => {
  const berry = berryOf("cheri-berry")!;
  const roll = (value: number) => ({ next32: () => value }) as never;
  for (let watered = 0; watered <= 4; watered++) {
    for (let value = 0; value < 40; value++) {
      const got = berryYield(berry, watered, roll(value));
      assert.ok(got >= berry.min && got <= berry.max);
    }
  }
  assert.equal(berryYield(berry, 0, roll(9)), berry.min);
});

test("Hoenn: nenhuma fala das Berries fica em inglês ou sem o nome da Berry", async () => {
  const p = trainer("MAP_ROUTE102");
  const spot = tree(p, "MAP_ROUTE102");
  await updateTrees(p);
  for (let stage = 1; stage <= 5; stage++) {
    p.state.berryTrees![spot.sight!] = { berry: "oran-berry", stage, minutes: 60, yield: 2 };
    await talk(p, spot);
    const lines = [...said(p), p.state.script?.pause?.kind === "yesno" ? String((p.state.script.pause as { text?: string }).text ?? "") : ""].join(" ");
    assert.ok(!/\{STR_VAR|The |This /.test(lines), lines);
    p.state.script = undefined;
  }
});
