import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { buildCombatant, type Combatant } from "./combatant.js";
import { BattleCore } from "./core.js";
import { accuracyThreshold, applyRandomFactor, applyTypeCalc, calculateBaseDamage } from "./damage.js";
import { requireMove } from "./data.js";
import { WildBattle } from "./engine.js";
import { MoveContext } from "./move.js";
import { freshSide, freshVolatile, type BattleState } from "./state.js";
import type { Side } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", ...overrides };
}

function combatant(side: Side, instance: PokemonInstance): Combatant {
  return buildCombatant(data, side, instance, freshVolatile());
}

function baseDamage(attacker: Combatant, defender: Combatant, move: string, extra: { critical?: boolean } = {}): number {
  const info = requireMove(data, move);
  return calculateBaseDamage({
    attacker,
    defender,
    power: info.power,
    type: info.type,
    critical: extra.critical ?? false,
    defenderSide: freshSide(),
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
  });
}

const mudkip = () => combatant("player", mon(258, 12));
const zigzagoon = () => combatant("foe", mon(263, 5, { ivs: { ...ZERO } }));

test("atributos usados nas contas à mão", () => {
  const attacker = mudkip();
  const defender = zigzagoon();
  assert.equal(attacker.stats.attack, Math.trunc(((2 * 70 + 31) * 12) / 100) + 5);
  assert.equal(attacker.stats.attack, 25);
  assert.equal(attacker.stats.spAttack, Math.trunc(((2 * 50 + 31) * 12) / 100) + 5);
  assert.equal(attacker.stats.spAttack, 20);
  assert.equal(defender.stats.defense, Math.trunc((2 * 41 * 5) / 100) + 5);
  assert.equal(defender.stats.defense, 9);
  assert.equal(defender.stats.spDefense, 9);
});

test("Tackle de Mudkip Nv12 em Zigzagoon Nv5 confere com a conta à mão", () => {
  const levelFactor = Math.trunc((2 * 12) / 5) + 2;
  const step1 = 25 * 35 * levelFactor;
  const step2 = Math.trunc(step1 / 9);
  const step3 = Math.trunc(step2 / 50);
  const expected = step3 + 2;
  assert.deepEqual([levelFactor, step1, step2, step3, expected], [6, 5250, 583, 11, 13]);

  const damage = baseDamage(mudkip(), zigzagoon(), "tackle");
  assert.equal(damage, 13);
  const typed = applyTypeCalc(data.typeChart, damage, mudkip(), zigzagoon(), "normal", 35);
  assert.equal(typed.damage, 13);
  assert.equal(applyRandomFactor(typed.damage, 0), 13);
  assert.equal(applyRandomFactor(typed.damage, 15), Math.trunc((13 * 85) / 100));
  assert.equal(applyRandomFactor(typed.damage, 15), 11);
});

test("STAB multiplica por 1,5 depois do +2", () => {
  const base = baseDamage(mudkip(), zigzagoon(), "water-gun");
  assert.equal(base, Math.trunc(Math.trunc((20 * 40 * 6) / 9) / 50) + 2);
  assert.equal(base, 12);
  const typed = applyTypeCalc(data.typeChart, base, mudkip(), zigzagoon(), "water", 40);
  assert.equal(typed.damage, Math.trunc((12 * 15) / 10));
  assert.equal(typed.damage, 18);
  assert.equal(typed.superEffective, false);
});

test("super efetivo duplo (Água contra Pedra/Terra) aplica 2x duas vezes", () => {
  const geodude = combatant("foe", mon(74, 5, { ivs: { ...ZERO } }));
  assert.equal(geodude.stats.spDefense, Math.trunc((2 * 30 * 5) / 100) + 5);
  const base = baseDamage(mudkip(), geodude, "water-gun");
  assert.equal(base, Math.trunc(Math.trunc((20 * 40 * 6) / 8) / 50) + 2);
  assert.equal(base, 14);
  const typed = applyTypeCalc(data.typeChart, base, mudkip(), geodude, "water", 40);
  assert.equal(typed.damage, Math.trunc((Math.trunc((Math.trunc((14 * 15) / 10) * 20) / 10) * 20) / 10));
  assert.equal(typed.damage, 84);
  assert.equal(typed.effectiveness, 4);
  assert.equal(typed.superEffective, true);
});

test("crítico ignora estágio negativo de ataque e dobra o dano no damagecalc", () => {
  const attacker = mudkip();
  attacker.volatile.stages.attack = -2;
  const normal = baseDamage(attacker, zigzagoon(), "tackle");
  assert.equal(normal, Math.trunc(Math.trunc((Math.trunc((25 * 10) / 20) * 35 * 6) / 9) / 50) + 2);
  assert.equal(normal, 7);
  const critical = baseDamage(attacker, zigzagoon(), "tackle", { critical: true });
  assert.equal(critical, 13);

  const { battle } = WildBattle.start(data, {
    party: [mon(258, 12, { moves: [{ move: "tackle", pp: 35, ppUps: 0 }] })],
    wild: mon(263, 5, { ivs: { ...ZERO } }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 1,
  });
  const state = JSON.parse(battle.serialize()) as BattleState;
  state.volatile.player.stages.attack = -2;
  const core = new BattleCore(data, state);
  const ctx = new MoveContext(core, "player", requireMove(data, "tackle"), 0);
  ctx.critical = true;
  ctx.damageCalc();
  assert.equal(ctx.damage, 13 * 2);
  ctx.critical = false;
  ctx.damageCalc();
  assert.equal(ctx.damage, 7);
});

test("queimadura corta o dano físico pela metade antes do +2", () => {
  const attacker = combatant("player", mon(258, 12, { status: "burn" }));
  assert.equal(baseDamage(attacker, zigzagoon(), "tackle"), Math.trunc(11 / 2) + 2);
  assert.equal(baseDamage(attacker, zigzagoon(), "tackle"), 7);
  assert.equal(baseDamage(attacker, zigzagoon(), "water-gun"), 12);
});

test("precisão usa a tabela de estágios do decomp", () => {
  const tackle = requireMove(data, "tackle");
  const check = (accuracy: number, evasion: number) => {
    const attacker = mudkip();
    const defender = zigzagoon();
    attacker.volatile.stages.accuracy = accuracy;
    defender.volatile.stages.evasion = evasion;
    return accuracyThreshold({ move: tackle, moveType: "normal", attacker, defender, weather: null });
  };
  assert.equal(check(0, 0), 95);
  assert.equal(check(-1, 0), Math.trunc((75 * 95) / 100));
  assert.equal(check(0, 1), 71);
  assert.equal(check(1, 0), Math.trunc((133 * 95) / 100));
  assert.equal(check(-6, 0), Math.trunc((33 * 95) / 100));
  assert.equal(check(6, 0), 285);
  assert.equal(check(2, 2), 95);
});

test("insígnias: Boulder e Volcano aumentam o ataque do lado do jogador, Soul a defesa (ShouldGetStatBadgeBoost)", () => {
  const params = (attacker: Combatant, defender: Combatant, move: string, playerBadges?: boolean[]) => {
    const info = requireMove(data, move);
    return calculateBaseDamage({ attacker, defender, power: info.power, type: info.type, critical: false, defenderSide: freshSide(), weather: null, explosion: false, solarBeam: false, plusOnField: false, minusOnField: false, ...(playerBadges ? { playerBadges } : {}) });
  };
  const none = Array(8).fill(false);
  const boulder = none.map((_, index) => index === 0);
  const soul = none.map((_, index) => index === 4);
  assert.ok(params(mudkip(), zigzagoon(), "tackle", boulder) > params(mudkip(), zigzagoon(), "tackle", none));
  // a insígnia do jogador não ajuda o Pokémon do adversário
  assert.equal(params(zigzagoon(), mudkip(), "tackle", boulder), params(zigzagoon(), mudkip(), "tackle", none));
  assert.ok(params(zigzagoon(), mudkip(), "tackle", soul) <= params(zigzagoon(), mudkip(), "tackle", none));
});
