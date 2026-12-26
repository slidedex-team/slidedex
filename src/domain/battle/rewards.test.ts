import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import type { SpriteVersionGroup } from "../games.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import { pickupItem } from "./rewards.js";

const data = await GameData.load();
const MEOWTH = 52;
const CATERPIE = 10;

function mon(species: number, level: number, moves: string[], heldItem: string | null = null): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 7 + level));
  return { ...base, heldItem, moves: moves.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })) };
}

function payDayBattle(options: { versionGroup: SpriteVersionGroup; playerItem?: string; wildItem?: string; seed?: number; rubySapphire?: boolean }) {
  return WildBattle.start(data, {
    party: [mon(MEOWTH, 50, ["pay-day"], options.playerItem ?? null)],
    wild: mon(CATERPIE, 2, ["string-shot"], options.wildItem ?? null),
    bag: {},
    versionGroup: options.versionGroup,
    ...(options.rubySapphire ? { rubySapphire: true } : {}),
    environment: "grass",
    alreadyCaught: () => false,
    seed: options.seed ?? 1,
  }).battle;
}

test("Pay Day do jogador rende nível × 5 ao derrotar o selvagem", () => {
  const result = payDayBattle({ versionGroup: "firered-leafgreen", playerItem: "leftovers" }).submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(result.outcome, { type: "foe-fainted", money: 250 });
  const money = result.events.find((event) => event.type === "message" && event.key === "payday-money");
  assert.ok(money && money.type === "message");
  assert.equal(money.params?.amount, 250);
});

test("Amulet Coin dobra o Pay Day; no Emerald só se o portador for do jogador", () => {
  const held = payDayBattle({ versionGroup: "emerald", playerItem: "amulet-coin" }).submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(held.outcome, { type: "foe-fainted", money: 500 });
  const wildEmerald = payDayBattle({ versionGroup: "emerald", playerItem: "leftovers", wildItem: "amulet-coin" }).submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(wildEmerald.outcome, { type: "foe-fainted", money: 250 });
  const wildFrlg = payDayBattle({ versionGroup: "firered-leafgreen", playerItem: "leftovers", wildItem: "amulet-coin" }).submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(wildFrlg.outcome, { type: "foe-fainted", money: 500 });
});

test("Pay Day do selvagem não dá dinheiro ao jogador", () => {
  const { battle } = WildBattle.start(data, {
    party: [mon(143, 100, ["tackle"], "leftovers")],
    wild: mon(MEOWTH, 5, ["pay-day"]),
    bag: {},
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 2,
  });
  let outcome;
  for (let turn = 0; turn < 5 && !outcome; turn++) outcome = battle.submit({ type: "move", moveIndex: 0 }).outcome;
  assert.deepEqual(outcome, { type: "foe-fainted" });
});

test("Pickup: Meowth sem item às vezes acha um item ao vencer", () => {
  let found = false;
  for (let seed = 1; seed <= 80 && !found; seed++) {
    const result = payDayBattle({ versionGroup: "firered-leafgreen", seed }).submit({ type: "move", moveIndex: 0 });
    const event = result.events.find((entry) => entry.type === "message" && entry.key === "picked-up");
    if (!event || event.type !== "message") {
      assert.equal(result.party[0]!.heldItem, null);
      continue;
    }
    found = true;
    assert.equal(event.params?.partyIndex, 0);
    assert.equal(result.party[0]!.heldItem, event.params?.item);
  }
  assert.ok(found);
});

test("Pickup: num save de Ruby ou Sapphire, os itens são os da tabela deles", () => {
  const found = (rubySapphire: boolean) => {
    const items = new Set<string>();
    for (let seed = 1; seed <= 400; seed++) {
      const item = payDayBattle({ versionGroup: "emerald", seed, rubySapphire }).submit({ type: "move", moveIndex: 0 }).party[0]!.heldItem;
      if (item) items.add(item);
    }
    return items;
  };
  const own = found(true);
  assert.ok(own.has("super-potion") && own.has("nugget"));
  assert.ok([...own].every((item) => ["super-potion", "full-heal", "ultra-ball", "rare-candy", "full-restore", "revive", "nugget", "protein", "pp-up", "kings-rock"].includes(item)), [...own].join());
  assert.ok(!found(false).has("super-potion"), "no Emerald, no nível 50, a tabela é a do nível");
});

test("Tabelas de Pickup por versão (decomps)", () => {
  assert.equal(pickupItem("firered-leafgreen", 0, 50), "oran-berry");
  assert.equal(pickupItem("firered-leafgreen", 15, 50), "cheri-berry");
  assert.equal(pickupItem("firered-leafgreen", 79, 50), "tm10");
  assert.equal(pickupItem("firered-leafgreen", 98, 50), "durin-berry");
  assert.equal(pickupItem("firered-leafgreen", 99, 50), "belue-berry");
  assert.equal(pickupItem("ruby-sapphire", 0, 50), "super-potion");
  assert.equal(pickupItem("ruby-sapphire", 98, 50), "pp-up");
  assert.equal(pickupItem("ruby-sapphire", 99, 50), "kings-rock");
  assert.equal(pickupItem("emerald", 0, 1), "potion");
  assert.equal(pickupItem("emerald", 97, 1), "ultra-ball");
  assert.equal(pickupItem("emerald", 98, 1), "nugget");
  assert.equal(pickupItem("emerald", 99, 1), "hyper-potion");
  assert.equal(pickupItem("emerald", 0, 100), "hyper-potion");
  assert.equal(pickupItem("emerald", 97, 100), "max-elixir");
  assert.equal(pickupItem("emerald", 98, 100), "tm26");
  assert.equal(pickupItem("emerald", 99, 100), "leftovers");
  assert.equal(pickupItem("emerald", 30, 11), "super-potion");
  assert.equal(pickupItem("emerald", 29, 31), "great-ball");
});
