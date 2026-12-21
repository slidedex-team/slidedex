import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { NpcBattle } from "./npc.js";
import type { FieldEvent } from "./types.js";

const data = await GameData.load();
const SQUIRTLE = 7;
const RATTATA = 19;
const PSYDUCK = 54;
const SNORLAX = 143;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, abilitySlot: 0, ...overrides };
}

function double(player: PokemonInstance[], foe: PokemonInstance[], seed: number) {
  return NpcBattle.create(data, {
    format: "double",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    trainer: { id: "t", name: "Gêmeas", party: foe, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], items: [] },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    prizeMoney: 100,
    seed,
  }).battle;
}

/** Lados que levaram dano do golpe, na ordem, a partir do move-used de quem o usou. */
function hitOrder(events: FieldEvent[], user: string, move: string): string[] {
  const start = events.findIndex((event) => event.type === "move-used" && event.side === user && event.move === move);
  assert.ok(start >= 0, JSON.stringify(events.map((event) => event.type)));
  const sides: string[] = [];
  for (const event of events.slice(start + 1)) {
    if (event.type === "move-used") break;
    if (event.type === "damage" && event.cause === "move") sides.push(event.side);
  }
  return sides;
}

test("dupla: golpe de dois alvos (MOVE_TARGET_BOTH) começa pela posição da esquerda do outro lado, também para quem está na direita (GetMoveTarget)", () => {
  for (let seed = 1; seed <= 4; seed++) {
    const battle = double(
      [mon(SNORLAX, 50, { moves: moves("splash") }), mon(SQUIRTLE, 50, { moves: moves("surf") })],
      [mon(RATTATA, 50, { moves: moves("splash") }), mon(PSYDUCK, 50, { moves: moves("surf") })],
      seed,
    );
    battle.submit("player", { type: "move", moveIndex: 0 });
    const result = battle.submit("player2", { type: "move", moveIndex: 0 });
    assert.deepEqual(hitOrder(result.events, "player2", "surf"), ["foe", "foe2"], "seed " + seed + ": Surf do player2");
    assert.deepEqual(hitOrder(result.events, "foe2", "surf"), ["player", "player2"], "seed " + seed + ": Surf do foe2");
  }
});
