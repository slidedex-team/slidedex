import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import type { WildBattleInput } from "./types.js";

const data = await GameData.load();
const DISOBEY = new Set(["loafing-around", "wont-obey", "turned-away", "pretended-not-to-notice", "ignored-orders", "began-to-nap", "ignored-orders-asleep"]);

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  return { ...createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species + level)), ...overrides };
}

/** Pidgeot nível 60 contra um Magikarp que só usa Splash, várias batalhas: quantas ações não saíram como pedido. */
function disobeyed(input: Partial<WildBattleInput>, otId: number): number {
  let count = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { battle } = WildBattle.start(data, {
      party: [mon(18, 60, { otId, moves: moves("growl", "sand-attack") })],
      wild: mon(129, 60, { moves: moves("splash") }),
      bag: {},
      versionGroup: "firered-leafgreen",
      environment: "grass",
      alreadyCaught: () => false,
      seed,
      playerOtId: 1,
      ...input,
    });
    for (let turn = 0; turn < 6; turn++) {
      const result = battle.submit({ type: "move", moveIndex: 0 });
      count += result.events.filter((event) => event.type === "message" && DISOBEY.has(event.key) && event.params?.side === "player").length;
      if (result.outcome) break;
    }
  }
  return count;
}

test("Pokémon de outro treinador acima do nível 10 sem insígnias desobedece às vezes", () => {
  assert.ok(disobeyed({ playerBadges: Array(8).fill(false) }, 999) > 10);
});

test("com a 8ª insígnia, Pokémon do próprio jogador ou batalha sem insígnias registradas: sempre obedece", () => {
  assert.equal(disobeyed({ playerBadges: Array(8).fill(true) }, 999), 0);
  assert.equal(disobeyed({ playerBadges: Array(8).fill(false) }, 1), 0);
  assert.equal(disobeyed({}, 999), 0);
});

test("nível dentro do limite das insígnias (6ª = 70) obedece", () => {
  assert.equal(disobeyed({ playerBadges: [true, true, true, true, true, true, false, false] }, 999), 0);
});

test("IsOtherTrainer: mesmo OT ID com outro nome de OT desobedece; nome igual ou sem nome guardado obedece", () => {
  const badges = { playerBadges: Array(8).fill(false), playerName: "ASH" };
  const party = (overrides: Partial<PokemonInstance>) => [mon(18, 60, { otId: 1, moves: moves("growl", "sand-attack"), ...overrides })];
  assert.ok(disobeyed({ ...badges, party: party({ otName: "GARY" }) }, 1) > 10);
  assert.equal(disobeyed({ ...badges, party: party({ otName: "ASH" }) }, 1), 0);
  assert.equal(disobeyed({ ...badges, party: party({}) }, 1), 0);
  assert.equal(disobeyed({ playerBadges: Array(8).fill(false), party: party({ otName: "GARY" }) }, 1), 0);
});
