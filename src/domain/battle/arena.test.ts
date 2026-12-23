import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon, withPersonality } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { mindRating } from "./arena.js";
import { NpcBattle, type NpcBattleInput } from "./npc.js";
import type { ArenaState } from "./state.js";
import type { FieldEvent } from "./types.js";

const data = await GameData.load();

function mon(species: number, moves: string[], extra: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level: 50, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species));
  return { ...withPersonality(base, data.species(species)!, 1000), moves: moves.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })), ...extra };
}

function start(player: PokemonInstance[], foe: PokemonInstance[], extra: Partial<NpcBattleInput> = {}) {
  return NpcBattle.create(data, {
    format: "single",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    trainer: { id: "t", name: "T", party: foe, aiFlags: [], items: [] },
    versionGroup: "emerald",
    environment: "building",
    prizeMoney: 0,
    frontier: "arena",
    seed: 7,
    ...extra,
  });
}

const arena = (battle: NpcBattle): ArenaState => JSON.parse(battle.serialize()).npc.arena;
const fight = (battle: NpcBattle, moveIndex = 0) => battle.submit("player", { type: "move", moveIndex }).events;
const messages = (events: readonly FieldEvent[]) => events.flatMap((event) => (event.type === "message" ? [event.key] : []));
const judged = (events: readonly FieldEvent[], key: string) => events.flatMap((event) => (event.type === "message" && event.key === key ? [event.params] : []))[0];
/** Os pontos depois de um turno em que os dois só usam esse golpe. */
function points(player: PokemonInstance, foe: PokemonInstance, seed = 7): { mind: number[]; skill: number[] } {
  const { battle } = start([player, mon(143, ["splash"])], [foe, mon(143, ["splash"])], { seed });
  fight(battle);
  const { mind, skill } = arena(battle);
  return { mind, skill };
}

test("Battle Arena: a Mente vale um ponto por golpe com poder, menos nas exceções da tabela", () => {
  const rating = (move: string) => mindRating(data.move(move)!);
  assert.deepEqual(["tackle", "seismic-toss", "growl", "counter", "mirror-coat", "bide", "fake-out", "protect", "detect", "endure", "struggle"].map(rating), [1, 1, 0, 0, 0, 0, -1, -1, -1, -1, 1]);
});

test("Battle Arena: a Técnica segue o que aconteceu com o golpe", () => {
  const skill = (move: string, species: number, extra: Partial<PokemonInstance> = {}) => points(mon(143, [move]), mon(species, ["splash"], extra)).skill[0];
  assert.equal(skill("swift", 143), 1, "normal");
  assert.equal(skill("aerial-ace", 62), 2, "super efetivo");
  assert.equal(skill("aerial-ace", 81), -1, "pouco efetivo");
  assert.equal(skill("swift", 92), -2, "não afeta");
  assert.equal(skill("dream-eater", 143), 1, "o Dream Eater em quem está acordado não marca a falha");
  assert.equal(skill("toxic", 143, { status: "poison" }), -2, "já estava envenenado");
  assert.equal(skill("snore", 143), -2, "falhou");
  assert.equal(skill("recover", 143), 1, "HP cheio não marca a falha");
  assert.equal(skill("roar", 143), -2, "na Arena ninguém é tirado de campo");
  assert.equal(skill("baton-pass", 143), -2);
});

test("Battle Arena: a habilidade que barra o golpe tira 3 pontos de quem atacou", () => {
  const against = (move: string, species: number, ability: string) => {
    const found = [0, 1].map((bit) => ({ ...mon(species, ["splash"]), abilitySlot: bit }) as PokemonInstance);
    for (const foe of found) {
      const { battle } = start([mon(143, [move])], [foe]);
      const events = fight(battle);
      if (events.some((event) => (event.type === "ability" && event.ability === ability) || (event.type === "status-blocked" && event.reason === ability) || (event.type === "move-failed" && event.ability === ability))) return arena(battle).skill[0];
    }
    return undefined;
  };
  assert.equal(against("surf", 134, "water-absorb"), -5, "absorvido e sem efeito");
  assert.equal(against("sing", 100, "soundproof"), -3, "barrado antes do golpe");
  assert.equal(against("growl", 374, "clear-body"), -2, "a frase tira 3 e o golpe conta como feito");
  assert.equal(against("explosion", 54, "damp"), -2);
  assert.equal(against("thunder-wave", 53, "limber"), -2);
});

test("Battle Arena: quem se protege não ganha Técnica, e bater na proteção não tira", () => {
  const { mind, skill } = points(mon(143, ["protect"]), mon(143, ["swift"]));
  assert.deepEqual([mind, skill], [[-1, 1], [0, 0]]);
});

test("Battle Arena: dormindo o golpe pedido conta na Mente mas não na Técnica", () => {
  const { battle } = start([mon(143, ["swift"], { status: "sleep" }), mon(143, ["splash"])], [mon(143, ["splash"])]);
  const events = fight(battle);
  assert.ok(events.some((event) => event.type === "status-tick" && event.side === "player"));
  assert.deepEqual([arena(battle).mind[0], arena(battle).skill[0]], [1, 0]);
});

test("Battle Arena: depois de três turnos o árbitro decide, e o próximo da equipe entra sem perguntar", () => {
  const { battle, result } = start([mon(143, ["quick-attack"]), mon(25, ["swift"])], [mon(143, ["splash"]), mon(1, ["splash"])]);
  assert.ok(messages(result.events).includes("arena-commence"));
  assert.ok(!messages(fight(battle)).some((key) => key.startsWith("arena-")));
  assert.ok(!messages(fight(battle)).some((key) => key.startsWith("arena-")));
  const events = fight(battle);
  assert.deepEqual(messages(events).filter((key) => key.startsWith("arena-")), ["arena-thats-it", "arena-mind", "arena-skill", "arena-body", "arena-judged-won", "arena-decision-won", "arena-commence"]);
  assert.deepEqual(judged(events, "arena-judged-won"), { side: "player", ours: 5, theirs: 1, trainer: "Ana" });
  assert.deepEqual(judged(events, "arena-skill"), { mark: 1, ours: 3, theirs: 1 }, "os dois usaram três golpes que funcionaram");
  const faint = events.find((event) => event.type === "faint");
  assert.deepEqual(faint, { type: "faint", side: "foe", partyIndex: 0, quiet: true });
  assert.ok(events.some((event) => event.type === "send-out" && event.side === "foe" && event.partyIndex === 1));
  assert.deepEqual(arena(battle).lost, [{ side: "foe", partyIndex: 0, healthy: true }]);
  assert.deepEqual([arena(battle).turn, arena(battle).mind], [0, [0, 0]]);
  assert.equal(battle.awaiting, "action");
});

test("Battle Arena: no empate os dois saem, e sem ninguém a batalha termina empatada", () => {
  const { battle } = start([mon(143, ["splash"])], [mon(143, ["splash"])]);
  fight(battle);
  fight(battle);
  const events = fight(battle);
  assert.ok(messages(events).includes("arena-judged-tied"));
  assert.equal(events.filter((event) => event.type === "faint").length, 2);
  assert.equal(battle.outcome?.type, "draw");
});

test("Battle Arena: quem cai com um golpe dá lugar ao próximo e a contagem recomeça", () => {
  const { battle } = start([mon(150, ["psychic"])], [mon(66, ["splash"], { hp: 1 }), mon(143, ["splash"]), mon(143, ["splash"])]);
  const first = fight(battle);
  assert.ok(first.some((event) => event.type === "faint" && event.side === "foe" && !event.quiet));
  assert.equal(messages(first).filter((key) => key === "arena-commence").length, 1);
  assert.equal(arena(battle).turn, 0);
});

test("Battle Arena: não dá para trocar, e o jogador não escolhe o substituto", () => {
  const { battle } = start([mon(143, ["splash"], { hp: 1 }), mon(25, ["splash"]), mon(1, ["splash"])], [mon(143, ["swift"])]);
  assert.equal(battle.view().requests[0]!.canSwitch, false);
  assert.ok(messages(battle.submit("player", { type: "switch", partyIndex: 1 }).events).includes("cant-switch"));
  const events = fight(battle);
  assert.ok(events.some((event) => event.type === "send-out" && event.side === "player" && event.partyIndex === 1));
  assert.equal(battle.awaiting, "action");
});
