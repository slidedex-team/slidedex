import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { NpcBattle } from "./npc.js";

const data = await GameData.load();
const PIDGEY = 16;
const RATTATA = 19;
const KADABRA = 64;
const GASTLY = 92;
const HAUNTER = 93;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, abilitySlot: 0, ...overrides };
}

/**
 * Rattata leva Tackle do Kadabra e, no turno seguinte, ShouldSwitch chega a FindMonWithFlagsAndSuperEffective(DOESNT_AFFECT_FOE, 2):
 * o Gastly (índice 1) é imune ao Tackle mas só tem Hypnosis; o Haunter (índice 2) é imune e tem Lick, super efetivo no Kadabra.
 * Devolve o índice que o NPC mandou no segundo turno (null = não trocou).
 */
function secondTurnSwitch(seed: number, player: PokemonInstance[]): number | null {
  const { battle } = NpcBattle.create(data, {
    format: "single",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    trainer: {
      id: "t",
      name: "T",
      party: [mon(RATTATA, 50, { moves: moves("tail-whip") }), mon(GASTLY, 30, { moves: moves("hypnosis") }), mon(HAUNTER, 30, { moves: moves("lick") })],
      aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"],
      items: [],
    },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    prizeMoney: 100,
    seed,
  });
  battle.submit("player", { type: "move", moveIndex: 0 });
  const second = battle.submit("player", { type: "move", moveIndex: 0 });
  const sent = second.events.find((event) => event.type === "send-out" && event.side === "foe") as { partyIndex?: number } | undefined;
  return sent ? (sent.partyIndex ?? -1) : null;
}

test("FindMonWithFlagsAndSuperEffective: depois do primeiro candidato que casa as flags, battlerIn1 vira gLastHitBy e o índice da equipe de quem bateu sai da lista", () => {
  const kadabra = mon(KADABRA, 50, { moves: moves("tackle") });
  const atIndex2 = [mon(PIDGEY, 10, { hp: 0 }), mon(PIDGEY, 10, { hp: 0 }), kadabra];
  const atIndex0 = [kadabra];
  const control: (number | null)[] = [];
  for (let seed = 1; seed <= 12; seed++) {
    assert.equal(secondTurnSwitch(seed, atIndex2), null, "seed " + seed + ": o Haunter está no índice 2, o mesmo do Kadabra (gBattlerPartyIndexes[gLastHitBy])");
    control.push(secondTurnSwitch(seed, atIndex0));
  }
  assert.ok(control.includes(2), "com o Kadabra no índice 0 o Haunter continua sendo escolhido: " + JSON.stringify(control));
  assert.ok(control.every((index) => index === null || index === 2), JSON.stringify(control));
});
