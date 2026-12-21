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
import { buildCombatant } from "./combatant.js";
import { calculateBaseDamage } from "./damage.js";
import { freshVolatile } from "./state.js";

function moveDamageTo(result: TurnResult, side: "player" | "foe") {
  return of(result, "damage").filter((event) => event.side === side && event.cause === "move");
}

function firstSeed(predicate: (seed: number) => boolean, limit = 300): number | null {
  for (let seed = 1; seed <= limit; seed++) if (predicate(seed)) return seed;
  return null;
}

test("Volt Absorb cura 1/4 e anula o golpe elétrico; com PS cheio torna o golpe inútil", () => {
  const lanturn = mon(171, 20, { moves: moves("splash") });
  const { battle } = start({ party: [mon(25, 20, { moves: moves("thunder-shock") })], wild: { ...lanturn, hp: 10 } });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(moveDamageTo(result, "foe").length, 0);
  assert.ok(of(result, "ability").some((event) => event.side === "foe" && event.ability === "volt-absorb" && event.message === "restored-hp"));
  const heal = of(result, "heal").find((event) => event.side === "foe")!;
  assert.equal(heal.amount, Math.trunc(heal.maxHp / 4));
  assert.ok(!of(result, "effectiveness").some((event) => event.effectiveness === 0));

  const full = start({ party: [mon(25, 20, { moves: moves("thunder-shock") })], wild: mon(171, 20, { moves: moves("splash") }) });
  const useless = full.battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(useless, "ability").some((event) => event.ability === "volt-absorb" && event.message === "made-useless"));
  assert.equal(of(useless, "heal").length, 0);
  assert.equal(full.battle.view().player.moves[0]!.pp, data.move("thunder-shock")!.pp - 1);
});

test("Volt Absorb não bloqueia Thunder Wave (poder 0)", () => {
  const { battle } = start({ party: [mon(25, 20, { moves: moves("thunder-wave") })], wild: mon(171, 20, { moves: moves("splash") }) });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(!of(result, "ability").some((event) => event.ability === "volt-absorb"));
});

test("Water Absorb anula golpe de água", () => {
  const { battle } = start({ party: [mon(258, 20, { moves: moves("water-gun") })], wild: { ...mon(134, 20, { moves: moves("splash") }), hp: 20 } });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(moveDamageTo(result, "foe").length, 0);
  assert.ok(of(result, "ability").some((event) => event.ability === "water-absorb" && event.message === "restored-hp"));
});

test("Flash Fire absorve fogo e liga o bônus de 1,5x", () => {
  const { battle } = start({ party: [mon(4, 20, { moves: moves("ember", "will-o-wisp") })], wild: mon(37, 20, { moves: moves("splash") }) });
  const first = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(moveDamageTo(first, "foe").length, 0);
  assert.ok(of(first, "ability").some((event) => event.ability === "flash-fire" && event.message === "fire-power-raised"));
  assert.equal(stateOf(battle).volatile.foe.flashFire, true);
  const second = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(second, "ability").some((event) => event.ability === "flash-fire" && event.message === "made-ineffective"));

  const vulpix = mon(37, 20);
  const target = mon(258, 20);
  const boosted = freshVolatile();
  boosted.flashFire = true;
  const params = (volatile: ReturnType<typeof freshVolatile>) => ({
    attacker: buildCombatant(data, "player", vulpix, volatile),
    defender: buildCombatant(data, "foe", target, freshVolatile()),
    power: 40,
    type: "fire" as const,
    critical: false,
    defenderSide: null,
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
  });
  const plain = calculateBaseDamage(params(freshVolatile()));
  assert.equal(calculateBaseDamage(params(boosted)), Math.trunc(((plain - 2) * 15) / 10) + 2);
});

test("Soundproof bloqueia golpes sonoros, mas o PP é gasto", () => {
  const { battle } = start({ party: [mon(258, 12, { moves: moves("growl") })], wild: mon(293, 5, { moves: moves("splash") }) });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(result, "ability").some((event) => event.side === "foe" && event.ability === "soundproof" && event.message === "blocks-move"));
  assert.equal(result.view.foe.statStages.attack, 0);
  assert.equal(result.view.player.moves[0]!.pp, data.move("growl")!.pp - 1);
});

test("Static paralisa quem faz contato (às vezes) e nunca com golpe sem contato", () => {
  const run = (attacker: PokemonInstance, seed: number) =>
    start({ party: [attacker], wild: mon(25, 30, { moves: moves("splash") }), seed }).battle.submit({ type: "move", moveIndex: 0 });
  const paralyzed = (result: TurnResult) => of(result, "status").some((event) => event.side === "player" && event.status === "paralysis" && event.cause === "static");
  const contactSeed = firstSeed((seed) => paralyzed(run(mon(258, 12, { moves: moves("tackle") }), seed)), 60);
  assert.notEqual(contactSeed, null);
  const counted = Array.from({ length: 60 }, (_, i) => paralyzed(run(mon(258, 12, { moves: moves("tackle") }), i + 1))).filter(Boolean).length;
  assert.ok(counted > 5 && counted < 40, String(counted));
  assert.equal(firstSeed((seed) => paralyzed(run(mon(4, 12, { moves: moves("ember") }), seed)), 60), null);
});

test("Rough Skin tira 1/16 do atacante no contato", () => {
  const seed = firstSeed((s) => {
    const result = start({ party: [mon(258, 12, { moves: moves("tackle") })], wild: mon(318, 30, { moves: moves("splash") }), seed: s }).battle.submit({ type: "move", moveIndex: 0 });
    return moveDamageTo(result, "foe").length > 0;
  })!;
  const result = start({ party: [mon(258, 12, { moves: moves("tackle") })], wild: mon(318, 30, { moves: moves("splash") }), seed }).battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(result, "ability").some((event) => event.ability === "rough-skin"));
  assert.deepEqual(of(result, "damage").filter((event) => event.side === "player").map((event) => event.amount), [Math.trunc(37 / 16)]);
});

test("Color Change troca o tipo do Kecleon para o do golpe recebido", () => {
  const seed = firstSeed((s) => {
    const result = start({ party: [mon(4, 12, { moves: moves("ember") })], wild: mon(352, 30, { moves: moves("splash") }), seed: s }).battle.submit({ type: "move", moveIndex: 0 });
    return moveDamageTo(result, "foe").length > 0;
  })!;
  const result = start({ party: [mon(4, 12, { moves: moves("ember") })], wild: mon(352, 30, { moves: moves("splash") }), seed }).battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(result.view.foe.types, ["fire"]);
  assert.ok(hasMessage(result, "type-changed"));
});

test("Forecast muda a forma do Castform com o clima e a view reflete", () => {
  const { battle } = start({ party: [mon(258, 12, { moves: moves("sunny-day", "rain-dance") })], wild: mon(351, 20, { moves: moves("splash") }) });
  assert.equal(battle.view().foe.form, mon(351, 20).form);
  const sunny = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(sunny.view.foe.form, "sunny");
  assert.deepEqual(sunny.view.foe.types, ["fire"]);
  assert.ok(hasMessage(sunny, "castform-transformed"));
  const rainy = battle.submit({ type: "move", moveIndex: 1 });
  assert.equal(rainy.view.foe.form, "rainy");
  assert.deepEqual(rainy.view.foe.types, ["water"]);

  const drizzle = start({ party: [mon(382, 5, { moves: moves("splash") })], wild: mon(351, 20, { moves: moves("splash") }) });
  assert.equal(drizzle.result.view.weather, "rain");
  assert.equal(drizzle.result.view.foe.form, "rainy");
});

test("Trace copia a habilidade do oponente na entrada", () => {
  const { battle, result } = start({ party: [mon(280, 10, { abilitySlot: 1, moves: moves("splash") })], wild: mon(25, 5, { moves: moves("splash") }) });
  assert.ok(hasMessage(result, "traced"));
  assert.equal(stateOf(battle).volatile.player.ability, "static");
});

test("Intimidate continua baixando o Ataque na entrada", () => {
  const { result } = start({ party: [mon(130, 20, { moves: moves("splash") })] });
  assert.equal(result.view.foe.statStages.attack, -1);
});

test("Truant: entrando no meio da batalha age no turno seguinte e enrola no outro", () => {
  const { battle } = start({ party: [mon(258, 12, { moves: moves("splash") }), mon(287, 12, { moves: moves("growl") })] });
  battle.submit({ type: "switch", partyIndex: 1 });
  const acts = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(acts.events.some((event) => event.type === "move-used" && event.side === "player"));
  const loafs = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(hasMessage(loafs, "loafing-around"));
});

test("Immunity cura o veneno no fim do golpe", () => {
  const { battle } = start({ wild: mon(143, 20, { status: "poison", moves: moves("splash") }) });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(of(result, "ability").some((event) => event.side === "foe" && event.ability === "immunity" && event.message === "cured-problem"));
  assert.equal(result.view.foe.status, null);
});

test("Cute Charm apaixona o atacante de gênero oposto e a paixão pode imobilizar", () => {
  const attempt = (seed: number) =>
    start({
      party: [mon(258, 12, { gender: "male", moves: moves("tackle") })],
      wild: mon(35, 30, { gender: "female", moves: moves("splash") }),
      seed,
    });
  const seed = firstSeed((s) => stateOf(withTurn(attempt(s).battle)).volatile.player.infatuatedWith === "foe", 100);
  assert.notEqual(seed, null);
  const sameGender = firstSeed((s) => {
    const { battle } = start({ party: [mon(258, 12, { gender: "female", moves: moves("tackle") })], wild: mon(35, 30, { gender: "female", moves: moves("splash") }), seed: s });
    battle.submit({ type: "move", moveIndex: 0 });
    return stateOf(battle).volatile.player.infatuatedWith !== null;
  }, 60);
  assert.equal(sameGender, null);

  const loving = patch(start().battle, (state) => {
    state.volatile.player.infatuatedWith = "foe";
  });
  let immobilized = false;
  for (let turn = 0; turn < 8 && !immobilized; turn++) {
    const result = loving.submit({ type: "move", moveIndex: 0 });
    assert.ok(hasMessage(result, "in-love"));
    immobilized = hasMessage(result, "immobilized-by-love");
  }
  assert.ok(immobilized);
});

function withTurn(battle: WildBattle): WildBattle {
  battle.submit({ type: "move", moveIndex: 0 });
  return battle;
}

test("golpe multi-hit aciona Rough Skin a cada acerto", () => {
  const run = (seed: number) =>
    start({ party: [mon(258, 12, { moves: moves("double-kick") })], wild: mon(318, 30, { moves: moves("splash") }), seed }).battle.submit({ type: "move", moveIndex: 0 });
  const seed = firstSeed((s) => of(run(s), "multi-hit").some((event) => event.hits === 2))!;
  const result = run(seed);
  assert.equal(of(result, "ability").filter((event) => event.ability === "rough-skin").length, 2);
  assert.deepEqual(of(result, "damage").filter((event) => event.side === "player").map((event) => event.amount), [2, 2]);
});

test("Natural Cure: soprado por Whirlwind de um selvagem, o Pokémon do jogador sai da batalha curado (switchoutabilities BS_TARGET)", () => {
  const chansey = mon(113, 20, { moves: moves("splash"), status: "paralysis" });
  const { battle } = start({ party: [chansey], wild: mon(16, 30, { moves: moves("whirlwind") }) });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(result.outcome, { type: "fled" });
  assert.equal(stateOf(battle).party[0]!.status, null);
});

test("Natural Cure: trocar de Pokémon continua curando quem volta para a bola (BattleScript_ActionSwitch)", () => {
  const { battle } = start({ party: [mon(113, 20, { moves: moves("splash"), status: "burn" }), mon(258, 12, { moves: moves("splash") })] });
  battle.submit({ type: "switch", partyIndex: 1 });
  assert.equal(stateOf(battle).party[0]!.status, null);
});

test("troca na selvagem: preso por Wrap recusa sem citar Arena Trap (B_ACTION_SWITCH checa STATUS2_WRAPPED primeiro)", () => {
  const { battle } = start({ party: [mon(258, 12, { moves: moves("splash") }), mon(25, 12, { moves: moves("splash") })], wild: mon(50, 12, { moves: moves("splash"), abilitySlot: 1 }) });
  const wrapped = patch(battle, (state) => {
    state.volatile.player.wrap = { turns: 3, move: "wrap", by: "foe" };
  });
  const refused = wrapped.submit({ type: "switch", partyIndex: 1 });
  assert.ok(hasMessage(refused, "cant-switch"));
  assert.deepEqual(of(refused, "ability"), []);
});
