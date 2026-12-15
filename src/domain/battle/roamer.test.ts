import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import type { WildBattleInput } from "./types.js";

const data = await GameData.load();
const SPECIES_RAIKOU = 243;
const SPECIES_GENGAR = 94;
const SPECIES_WOBBUFFET = 202;
const SPECIES_DUGTRIO = 51;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species + level));
  return { ...base, ...overrides };
}

function start(overrides: Partial<WildBattleInput>) {
  return WildBattle.start(data, {
    party: [mon(SPECIES_GENGAR, 50, { moves: moves("tackle", "mean-look") })],
    wild: mon(SPECIES_RAIKOU, 50, { moves: moves("thunder-shock") }),
    bag: { "master-ball": 1 },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 7,
    roamer: true,
    ...overrides,
  });
}

test("cão lendário: AI_Roaming foge no primeiro turno, mais rápido que o golpe do jogador", () => {
  const { battle } = start({});
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(result.outcome, { type: "foe-fled" });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "foe-fled"));
  assert.ok(!result.events.some((event) => event.type === "damage" && event.side === "foe"), "fugiu antes do Tackle");
});

test("cão lendário: a bola é usada antes da fuga (itens vêm primeiro na ordem do turno)", () => {
  const { battle } = start({});
  const result = battle.submit({ type: "item", item: "master-ball" });
  assert.equal(result.outcome?.type, "caught");
});

test("cão lendário: preso pelo Mean Look ele não tenta mais fugir", () => {
  const { battle } = start({ party: [mon(SPECIES_GENGAR, 50, { moves: moves("mean-look") })], wild: mon(SPECIES_RAIKOU, 5, { moves: moves("growl") }) });
  // nível 5: o Gengar é mais rápido e prende antes da fuga
  const first = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(first.outcome ?? null, null);
  assert.ok(first.events.some((event) => event.type === "message" && event.key === "attacker-cant-escape"), "escolheu fugir, mas já estava preso");
  const second = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(second.outcome ?? null, null);
  assert.ok(!second.events.some((event) => event.type === "message" && event.key === "foe-fled"));
});

test("cão lendário: Shadow Tag do Wobbuffet e Arena Trap do Dugtrio seguram ele", () => {
  for (const species of [SPECIES_WOBBUFFET, SPECIES_DUGTRIO]) {
    const { battle } = start({ party: [mon(species, 50, { moves: moves("splash") })] });
    const result = battle.submit({ type: "move", moveIndex: 0 });
    assert.equal(result.outcome ?? null, null, "espécie " + species);
  }
});
