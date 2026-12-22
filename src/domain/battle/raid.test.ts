import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { maxHpOf } from "./combatant.js";
import { WildBattle } from "./engine.js";
import { baseExperience } from "./experience.js";
import { raidExpMultiplier } from "./raid.js";
import type { BattleState } from "./state.js";
import type { BattleEvent, TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();
const moves = (...names: string[]) => names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  return { ...createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level)), ...overrides };
}

function raid(overrides: Partial<WildBattleInput> = {}, bars = 3) {
  return WildBattle.start(data, {
    party: [mon(130, 60, { moves: moves("surf") })],
    wild: mon(143, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 77,
    playerOtId: 1,
    raid: { id: "r1", bars, dealt: 0 },
    ...overrides,
  }).battle;
}

const of = <T extends BattleEvent["type"]>(result: TurnResult, type: T) => result.events.filter((event): event is Extract<BattleEvent, { type: T }> => event.type === type);
const says = (result: TurnResult, key: string) => of(result, "message").some((event) => event.key === key);
const stateOf = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;

test("raid: a EXP vale de 1 a 3 vezes pelo HP que cada um tirou, e nada sem tirar HP", () => {
  assert.deepEqual([0, 1, 50, 100, 149, 200, 900].map((dealt) => raidExpMultiplier(dealt, 100)), [0, 1, 1.5, 2, 2.4, 3, 3]);
});

test("raid: a barra vazia vira a próxima cheia, e o chefe só desmaia na última", () => {
  const battle = raid({ party: [mon(68, 90, { moves: moves("cross-chop"), ivs: { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 } })] }, 2);
  const maxHp = maxHpOf(data, stateOf(battle).wild);
  let faints = 0;
  let broken = 0;
  for (let turn = 0; turn < 40 && !battle.outcome; turn++) {
    const result = battle.submit({ type: "move", moveIndex: 0 });
    faints += of(result, "faint").length;
    broken += of(result, "message").filter((event) => event.key === "raid-bar-broken" || event.key === "raid-last-bar").length;
    if (says(result, "raid-last-bar")) assert.deepEqual([battle.raidFoe().bars, battle.raidFoe().hp], [0, maxHp]);
  }
  assert.equal(battle.outcome?.type, "foe-fainted");
  assert.deepEqual([faints, broken], [1, 2]);
  assert.equal(battle.raid!.dealt, 3 * maxHp, "o que ele tirou é o HP das três barras");
  const base = baseExperience(data.species(143)!.expYield, 30);
  assert.equal(stateOf(battle).outcome && "money" in stateOf(battle).outcome!, false);
  const gained = stateOf(battle).party[0]!.experience - mon(68, 90).experience;
  assert.equal(gained, base * 3, "três vezes a EXP de derrotar um Snorlax Nv. 30");
});

test("raid: não dá para capturar com nenhuma bola, e a bola não é gasta", () => {
  const battle = raid({ bag: { "master-ball": 1, "ultra-ball": 5 } });
  for (const item of ["master-ball", "ultra-ball"]) {
    const result = battle.submit({ type: "item", item });
    assert.ok(says(result, "raid-no-catch"));
    assert.equal(of(result, "ball-thrown").length, 0);
    assert.deepEqual(result.consumedItems, {});
  }
  assert.equal(battle.outcome, null);
});

test("raid: Roar, Whirlwind e Teleport falham dos dois lados", () => {
  for (const move of ["roar", "whirlwind", "teleport"]) {
    const mine = raid({ party: [mon(130, 60, { moves: moves(move) })] });
    assert.ok(of(mine.submit({ type: "move", moveIndex: 0 }), "move-failed").some((event) => event.side === "player"), move + " do jogador");
    assert.equal(mine.outcome, null);
    const boss = raid({ party: [mon(143, 60, { moves: moves("splash") })], wild: mon(143, 60, { moves: moves(move) }) });
    boss.submit({ type: "move", moveIndex: 0 });
    assert.equal(boss.outcome, null, move + " do chefe");
  }
});

test("raid: o golpe de nocaute e o Selfdestruct do chefe levam uma barra só", () => {
  const boss = raid({ party: [mon(94, 60, { moves: moves("splash") })], wild: mon(76, 40, { moves: moves("self-destruct") }) }, 2);
  boss.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual([boss.raidFoe().bars, boss.outcome], [1, null]);
  assert.equal(boss.raidFoe().hp, maxHpOf(data, stateOf(boss).wild));
  const fissure = raid({ party: [mon(76, 90, { moves: moves("fissure") })] }, 2);
  let hit = false;
  for (let turn = 0; turn < 5 && !hit; turn++) hit = says(fissure.submit({ type: "move", moveIndex: 0 }), "raid-bar-broken");
  assert.ok(hit);
  assert.deepEqual([fissure.raidFoe().bars, fissure.outcome], [1, null]);
});

test("raid: o HP, as barras e o status de antes do turno são os da raid", () => {
  const battle = raid({ party: [mon(130, 60, { moves: moves("splash") })] });
  battle.syncRaid({ hp: 40, bars: 1, status: "paralysis", sleepTurns: 0 }, 25);
  assert.deepEqual([battle.view().foe.hp, battle.view().foe.status, battle.view().raid], [40, "paralysis", { id: "r1", bars: 1 }]);
  battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual([battle.raidFoe().hp, battle.raid!.dealt], [40, 25]);
  battle.syncRaid({ hp: 40, bars: 1, status: "sleep", sleepTurns: 3 }, 25);
  battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual([battle.raidFoe().status, battle.raidFoe().sleepTurns], ["sleep", 2]);
});

test("raid: o chefe caiu na batalha de outro: quem tirou HP ganha, quem não tirou não ganha, desmaiado não ganha", () => {
  const helped = raid({ party: [mon(130, 40), { ...mon(65, 40), hp: 0 }] });
  const result = helped.concludeRaid(10);
  assert.deepEqual([result.outcome?.type, of(result, "exp-gained").length, of(result, "faint").length], ["foe-fainted", 1, 1]);
  assert.equal(of(result, "exp-gained")[0]!.amount, baseExperience(data.species(143)!.expYield, 30));
  assert.equal(helped.concludeRaid(10).events.length, 0, "não paga de novo");
  const watched = raid().concludeRaid(0);
  assert.deepEqual([watched.outcome?.type, of(watched, "exp-gained").length, says(watched, "raid-no-share")], ["foe-fainted", 0, true]);
  const late = raid().endRaid();
  assert.deepEqual([late.outcome?.type, of(late, "exp-gained").length], ["foe-fled", 0]);
});

test("raid: Pay Day e Pickup não dão nada", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const battle = raid({ seed, party: [mon(52, 90, { moves: moves("pay-day") })], wild: mon(16, 5, { moves: moves("splash") }) }, 0);
    for (let turn = 0; turn < 10 && !battle.outcome; turn++) battle.submit({ type: "move", moveIndex: 0 });
    assert.deepEqual(battle.outcome, { type: "foe-fainted" });
    assert.equal(stateOf(battle).party[0]!.heldItem, null);
  }
});
