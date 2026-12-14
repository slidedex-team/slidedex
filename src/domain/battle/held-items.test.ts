import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import type { BattleState } from "./state.js";
import type { BattleEvent, TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", abilitySlot: 0, ...overrides };
}

function start(overrides: Partial<WildBattleInput> = {}) {
  return WildBattle.start(data, {
    party: [mon(258, 12, { moves: moves("splash") })],
    wild: mon(263, 5, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 1234,
    playerOtId: 1,
    ...overrides,
  });
}

function stateOf(battle: WildBattle): BattleState {
  return JSON.parse(battle.serialize()) as BattleState;
}

function patch(battle: WildBattle, change: (state: BattleState) => void): WildBattle {
  const state = stateOf(battle);
  change(state);
  return WildBattle.restore(data, JSON.stringify(state));
}

function of<T extends BattleEvent["type"]>(result: TurnResult, type: T): Extract<BattleEvent, { type: T }>[] {
  return result.events.filter((event): event is Extract<BattleEvent, { type: T }> => event.type === type);
}

function hasMessage(result: TurnResult, key: string): boolean {
  return result.events.some((event) => event.type === "message" && event.key === key);
}
import { test } from "node:test";
import { flavorRelation } from "./held-items.js";

test("Leppa Berry devolve 10 PP ao primeiro golpe zerado no fim do turno e some", () => {
  const { battle } = start({ party: [mon(258, 12, { heldItem: "leppa-berry", moves: [{ move: "splash", pp: 0, ppUps: 0 }, ...moves("growl")] })] });
  const result = battle.submit({ type: "move", moveIndex: 1 });
  assert.equal(result.party[0]!.moves[0]!.pp, 10);
  assert.equal(result.party[0]!.heldItem, null);
  assert.ok(of(result, "held-item").some((event) => event.side === "player" && event.item === "leppa-berry" && event.message === "restored-pp"));
  assert.ok(hasMessage(result, "pp-restored"));
});

test("Leppa respeita o PP máximo do golpe", () => {
  const { battle } = start({ party: [mon(258, 12, { heldItem: "leppa-berry", moves: [{ move: "fissure", pp: 0, ppUps: 0 }, ...moves("growl")] })] });
  const result = battle.submit({ type: "move", moveIndex: 1 });
  assert.equal(result.party[0]!.moves[0]!.pp, 5);
});

test("sabores das berries de confusão seguem gPokeblockFlavorCompatibilityTable", () => {
  assert.equal(flavorRelation("modest", "spicy"), -1);
  assert.equal(flavorRelation("modest", "dry"), 1);
  assert.equal(flavorRelation("bold", "spicy"), -1);
  assert.equal(flavorRelation("lonely", "sour"), -1);
  assert.equal(flavorRelation("hasty", "sour"), -1);
  assert.equal(flavorRelation("careful", "dry"), -1);
  assert.equal(flavorRelation("naive", "bitter"), -1);
  assert.equal(flavorRelation("brave", "sweet"), -1);
  assert.equal(flavorRelation("hardy", "spicy"), 0);
});

test("Figy Berry cura 1/8 com PS na metade e confunde quem não gosta de picante", () => {
  const disliked = start({ party: [mon(258, 12, { nature: "modest", hp: 18, heldItem: "figy-berry", moves: moves("splash") })] });
  const result = disliked.battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(of(result, "heal").filter((event) => event.side === "player").map((event) => event.amount), [4]);
  assert.ok(hasMessage(result, "berry-disliked"));
  assert.ok(of(result, "confused").some((event) => event.side === "player"));
  assert.equal(result.party[0]!.heldItem, null);

  const liked = start({ party: [mon(258, 12, { nature: "hardy", hp: 18, heldItem: "figy-berry", moves: moves("splash") })] });
  const fine = liked.battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(of(fine, "confused").length, 0);
  assert.equal(fine.party[0]!.hp, 22);

  const healthy = start({ party: [mon(258, 12, { hp: 19, heldItem: "figy-berry", moves: moves("splash") })] });
  assert.equal(healthy.battle.submit({ type: "move", moveIndex: 0 }).party[0]!.heldItem, "figy-berry");
});

test("berries de pinça sobem o atributo com PS <= 1/4 (Liechi, Salac, Ganlon, Petaya, Apicot)", () => {
  const cases = [
    ["liechi-berry", "attack"],
    ["ganlon-berry", "defense"],
    ["salac-berry", "speed"],
    ["petaya-berry", "spAttack"],
    ["apicot-berry", "spDefense"],
  ] as const;
  for (const [item, stat] of cases) {
    const { battle } = start({ party: [mon(258, 12, { hp: 9, heldItem: item, moves: moves("splash") })] });
    const result = battle.submit({ type: "move", moveIndex: 0 });
    assert.equal(result.view.player.statStages[stat], 1, item);
    assert.equal(result.party[0]!.heldItem, null, item);
    assert.ok(of(result, "held-item").some((event) => event.item === item && event.message === "stat-rose"));
  }
  const above = start({ party: [mon(258, 12, { hp: 10, heldItem: "liechi-berry", moves: moves("splash") })] });
  const untouched = above.battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(untouched.view.player.statStages.attack, 0);
  assert.equal(untouched.party[0]!.heldItem, "liechi-berry");
});

test("Lansat liga Focus Energy e Starf sobe um atributo aleatório em 2", () => {
  const lansat = start({ party: [mon(258, 12, { hp: 9, heldItem: "lansat-berry", moves: moves("splash") })] });
  lansat.battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(stateOf(lansat.battle).volatile.player.focusEnergy, true);

  const starf = start({ party: [mon(258, 12, { hp: 9, heldItem: "starf-berry", moves: moves("splash") })] });
  const result = starf.battle.submit({ type: "move", moveIndex: 0 });
  const raised = Object.entries(result.view.player.statStages).filter(([, stage]) => stage !== 0);
  assert.equal(raised.length, 1);
  assert.equal(raised[0]![1], 2);
  assert.ok(["attack", "defense", "speed", "spAttack", "spDefense"].includes(raised[0]![0]));
});

test("White Herb desfaz quedas de atributo no fim do golpe e na entrada", () => {
  const { battle } = start({
    party: [mon(258, 12, { heldItem: "white-herb", moves: moves("splash") })],
    wild: mon(263, 5, { moves: moves("growl") }),
  });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(result, "stat-change").some((event) => event.side === "player" && event.stages === -1));
  assert.equal(result.view.player.statStages.attack, 0);
  assert.equal(result.party[0]!.heldItem, null);
  assert.ok(of(result, "held-item").some((event) => event.item === "white-herb" && event.message === "restored-status"));

  const intimidated = start({
    party: [mon(130, 20, { moves: moves("splash") })],
    wild: mon(263, 5, { heldItem: "white-herb", moves: moves("splash") }),
  });
  assert.equal(intimidated.result.view.foe.statStages.attack, 0);
  assert.ok(of(intimidated.result, "held-item").some((event) => event.side === "foe" && event.item === "white-herb"));
});

test("Mental Herb cura a paixão", () => {
  const { battle } = start({ party: [mon(258, 12, { heldItem: "mental-herb", moves: moves("splash") })] });
  const loving = patch(battle, (state) => {
    state.volatile.player.infatuatedWith = "foe";
  });
  const result = loving.submit({ type: "move", moveIndex: 0 });
  assert.equal(stateOf(loving).volatile.player.infatuatedWith, null);
  assert.equal(result.party[0]!.heldItem, null);
  assert.ok(of(result, "held-item").some((event) => event.item === "mental-herb" && event.message === "cured-infatuation"));
});

test("Lum Berry cura a paralisia do Thunder Wave no fim do golpe", () => {
  const { battle } = start({
    party: [mon(258, 12, { heldItem: "lum-berry", moves: moves("splash") })],
    wild: mon(25, 5, { moves: moves("thunder-wave") }),
  });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(result, "status").some((event) => event.side === "player" && event.status === "paralysis"));
  assert.ok(of(result, "status-cured").some((event) => event.side === "player" && event.status === "paralysis"));
  assert.equal(result.view.player.status, null);
  assert.equal(result.party[0]!.heldItem, null);
});

test("Choice Band trava no primeiro golpe até trocar", () => {
  const { battle } = start({
    party: [mon(258, 12, { heldItem: "choice-band", moves: moves("growl", "tail-whip") }), mon(263, 10, { moves: moves("splash") })],
  });
  battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(stateOf(battle).volatile.player.choicedMove, "growl");
  const refused = battle.submit({ type: "move", moveIndex: 1 });
  assert.ok(hasMessage(refused, "choice-locked"));
  assert.equal(refused.view.turn, 2);
  assert.ok(battle.submit({ type: "move", moveIndex: 0 }).events.some((event) => event.type === "move-used" && event.side === "player"));
  battle.submit({ type: "switch", partyIndex: 1 });
  battle.submit({ type: "switch", partyIndex: 0 });
  const free = battle.submit({ type: "move", moveIndex: 1 });
  assert.ok(free.events.some((event) => event.type === "move-used" && event.side === "player" && event.move === "tail-whip"));
});

test("Choice Band com o golpe travado sem PP força Struggle", () => {
  const { battle } = start({ party: [mon(258, 12, { heldItem: "choice-band", moves: moves("growl", "tail-whip") })] });
  battle.submit({ type: "move", moveIndex: 0 });
  const empty = patch(battle, (state) => {
    state.party[0]!.moves[0]!.pp = 0;
  });
  const result = empty.submit({ type: "move", moveIndex: 1 });
  assert.ok(result.events.some((event) => event.type === "move-used" && event.side === "player" && event.move === "struggle"));
});
