import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import { NpcBattle } from "./npc.js";
import type { BattleState } from "./state.js";
import type { BattleEvent, FieldEvent } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };
const SHELLDER = 90;
const HOUNDOUR = 228;
const TYRANITAR = 248;
const ABRA = 63;
const MAGIKARP = 129;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", abilitySlot: 0, ...overrides };
}

/** Dois Shellder iguais (Shell Armor: sem crítico) contra um Houndour que só tem Pursuit. */
function wildPursuit(wild: Partial<PokemonInstance> = {}) {
  return WildBattle.start(data, {
    party: [mon(SHELLDER, 40, { moves: moves("splash") }), mon(SHELLDER, 40, { moves: moves("splash") })],
    wild: mon(HOUNDOUR, 25, { moves: moves("pursuit"), ...wild }),
    bag: {},
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 3,
  }).battle;
}

const playerDamage = (events: readonly BattleEvent[]) => events.filter((event) => event.type === "damage" && event.side === "player" && event.cause === "move").map((event) => (event as { amount: number }).amount);

test("Pursuit na troca: ataca antes de o Pokémon sair, com o dobro do dano, e o atacante não age de novo no turno (BattleScript_ActionSwitch)", () => {
  const battle = wildPursuit();
  const switched = battle.submit({ type: "switch", partyIndex: 1 }).events;
  const types = switched.map((event) => event.type);
  assert.ok(types.indexOf("move-used") < types.indexOf("withdraw"), "Pursuit antes de voltar para a bola: " + types.join(", "));
  assert.equal(switched.filter((event) => event.type === "move-used").length, 1, "B_ACTION_TRY_FINISH: o Houndour não usa o golpe de novo");
  const [doubled] = playerDamage(switched);
  assert.equal(playerDamage(switched).length, 1);
  const pp = (JSON.parse(battle.serialize()) as BattleState).wild.moves[0]!.pp;
  assert.equal(pp, data.move("pursuit")!.pp - 1, "ppreduce uma vez só");
  const [normal] = playerDamage(battle.submit({ type: "move", moveIndex: 0 }).events);
  assert.ok(doubled! >= 1.6 * normal!, `sDMG_MULTIPLIER 2: ${doubled} na troca contra ${normal} no golpe comum`);
});

test("Pursuit na troca: quem dorme ou está congelado não intercepta (Cmd_jumpifnopursuitswitchdmg)", () => {
  const battle = wildPursuit({ status: "sleep" });
  const types = battle.submit({ type: "switch", partyIndex: 1 }).events.map((event) => event.type);
  assert.ok(!types.slice(0, types.indexOf("send-out")).includes("damage"), types.join(", "));
});

test("Pursuit na troca do NPC: derrubar o Pokémon que ia sair dá EXP e o substituto entra (BattleScript_PursuitDmgOnSwitchOut, getexp)", () => {
  const { battle } = NpcBattle.create(data, {
    format: "single",
    player: { id: "u1", name: "Ana", party: [mon(TYRANITAR, 60, { moves: moves("perish-song", "pursuit", "splash") }), mon(MAGIKARP, 5, { moves: moves("splash") })], otId: 1 },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    prizeMoney: 100,
    seed: 7,
    trainer: { id: "T", name: "Rick", aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], party: [mon(ABRA, 30, { moves: moves("splash"), hp: 20 }), mon(MAGIKARP, 10, { moves: moves("splash") })] },
  });
  // ShouldSwitchIfPerishSong: com a contagem no fim o NPC troca o Abra
  for (const moveIndex of [0, 2, 2]) battle.submit("player", { type: "move", moveIndex });
  const events: FieldEvent[] = battle.submit("player", { type: "move", moveIndex: 1 }).events;
  const types = events.map((event) => event.type);
  const faint = events.findIndex((event) => event.type === "faint" && event.side === "foe");
  assert.ok(faint >= 0 && faint < types.indexOf("withdraw"), types.join(", "));
  assert.ok(types.indexOf("exp-gained") > faint && types.indexOf("exp-gained") < types.indexOf("send-out"), types.join(", "));
  assert.ok(events.some((event) => event.type === "send-out" && event.side === "foe" && event.partyIndex === 1));
});

test("Pursuit na troca: a volta do Pokémon é dita antes do Pursuit e o recolher vem depois, sem repetir a frase (printstring STRINGID_RETURNMON, returnatktoball)", () => {
  const events = wildPursuit().submit({ type: "switch", partyIndex: 1 }).events;
  const back = events.findIndex((event) => event.type === "message" && event.key === "return-mon" && event.params?.side === "player");
  const pursuit = events.findIndex((event) => event.type === "move-used" && event.move === "pursuit");
  const withdraw = events.findIndex((event) => event.type === "withdraw");
  assert.ok(back >= 0 && back < pursuit && pursuit < withdraw, events.map((event) => event.type).join(", "));
  assert.equal((events[withdraw] as { announced?: boolean }).announced, true);
  const quiet = wildPursuit({ status: "sleep" }).submit({ type: "switch", partyIndex: 1 }).events;
  assert.ok(!quiet.some((event) => event.type === "message" && event.key === "return-mon"), "sem Pursuit a troca segue como antes");
  assert.equal((quiet.find((event) => event.type === "withdraw") as { announced?: boolean }).announced, undefined);
});
