import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { SpriteVersionGroup } from "../games.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import { battleReport } from "./results.js";
import type { BattleState } from "./state.js";

const data = await GameData.load();

function mon(species: number, level: number, names: string[], extra: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species + level));
  return { ...base, moves: names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })), ...extra };
}

function start(versionGroup: SpriteVersionGroup, party: PokemonInstance[], wild: PokemonInstance, extra: object = {}) {
  return WildBattle.start(data, { party, wild, bag: { "great-ball": 5, "master-ball": 1, potion: 2 }, versionGroup, environment: "grass", alreadyCaught: () => false, seed: 7, playerOtId: 1, ...extra }).battle;
}
const reportOf = (battle: WildBattle) => battleReport(JSON.parse(battle.serialize()) as BattleState);

test("gBattleResults: só o Emerald guarda", () => {
  assert.equal(reportOf(start("firered-leafgreen", [mon(258, 30, ["splash"])], mon(263, 5, ["splash"]))), undefined);
  assert.deepEqual(reportOf(start("emerald", [mon(258, 30, ["splash"])], mon(263, 5, ["splash"]))), { foe: 263, damaged: false, faints: 0, heals: 0, balls: 0, mons: [258, 0], turns: 0 });
});

test("gBattleResults: o golpe, o dano que o jogador levou, as curas e as bolas", () => {
  const battle = start("emerald", [mon(258, 30, ["splash"], { hp: 20 })], mon(143, 5, ["tackle"]));
  battle.submit({ type: "move", moveIndex: 0 });
  battle.submit({ type: "item", item: "potion", partyIndex: 0 });
  battle.submit({ type: "item", item: "great-ball" });
  const report = reportOf(battle)!;
  assert.equal(report.move, "splash");
  assert.equal(report.heals, 1);
  assert.equal(report.balls, 1);
  assert.equal(report.ball, "great-ball");
  assert.equal(report.master, undefined);
});

test("Battle Seminar: um golpe pouco eficaz quando havia um melhor", () => {
  // Geodude (pedra e terra): Tackle é pouco eficaz e Water Gun tira quatro vezes mais
  const battle = start("emerald", [mon(258, 10, ["tackle", "water-gun", "growl"])], mon(74, 40, ["splash"]));
  battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(reportOf(battle)!.seminar, { foeSpecies: 74, species: 258, move: "tackle", others: ["water-gun", "growl"], better: "water-gun" });
});

test("gBattleResults: a Safari Zone e a primeira batalha não vão para a TV", () => {
  assert.equal(reportOf(start("emerald", [mon(258, 30, ["splash"])], mon(263, 5, ["splash"]), { firstBattle: true }))!.offAir, true);
});

test("gBattleResults: o Splash e o Struggle do jogador contam para o Storyteller; os do oponente, não", () => {
  const splash = start("emerald", [mon(258, 30, ["splash"])], mon(263, 5, ["splash"]));
  splash.submit({ type: "move", moveIndex: 0 });
  splash.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual([reportOf(splash)!.splashes, reportOf(splash)!.struggles], [2, undefined]);
  const tired = mon(258, 5, ["splash"]);
  tired.moves[0]!.pp = 0;
  const struggle = start("emerald", [tired], mon(143, 50, ["splash"]));
  struggle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual([reportOf(struggle)!.splashes, reportOf(struggle)!.struggles], [undefined, 1]);
});
