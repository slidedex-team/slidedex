import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import type { BattleState } from "../../domain/battle/state.js";
import type { Pokeblock } from "../../domain/battle/types.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, battleMenu, outcomeCode, startBattle } from "./BattleService.js";

/** As telas e o fim das batalhas do Emerald (docs/hoenn-batalha.md). */

const data = await GameData.load();
const RED: Pokeblock = { color: "red", spicy: 12, dry: 0, sweet: 3, bitter: 0, sour: 0, feel: 20 };

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  return { ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species + level)), ...overrides };
}

async function setup(lead: PokemonInstance) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const notes: Record<string, unknown>[] = [];
  const campaigns = { get: async () => undefined, badges: async () => [], noteBattle: async (_user: string, result: Record<string, unknown>) => void notes.push(result) };
  const container = { gameData: data, trainers, pokemon, bag, battles, game, campaigns, emojis: new EmojiRegistry(), logger: { warn: (message: string, error: unknown) => assert.fail(message + ": " + String(error)) } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  await game.addPokemon("u1", lead, null);
  return { container, battles, trainers, notes };
}

function spawnOf(pokemon: PokemonInstance): ActiveSpawn {
  return { guildId: "g", channelId: "c", region: "hoenn", versionGroup: "emerald", species: data.species(pokemon.species)!, pokemon, spawnedAt: Date.now() };
}

const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const tackle = [{ move: "tackle", pp: 35, ppUps: 0 }];

test("Safari de Hoenn: Safari Ball, Pokéblock, Chegar perto e Fugir; o Pokéblock escolhido sai do estojo e o que sobra volta com o fim da batalha", async () => {
  for (let seed = 1; ; seed++) {
    assert.ok(seed < 60);
    const { container, battles, notes } = await setup(mon(25, 30));
    const started = await startBattle(container, "u1", spawnOf(mon(111, 25, { nature: "adamant" })), "c", { safari: { balls: 30, pokeblocks: [{ ...RED, color: "blue" }, RED] }, seed });
    assert.ok("payload" in started);
    const opening = textOf(started.payload);
    for (const label of ["Safari Ball (30)", "Pokéblock (2)", "Chegar perto", "Fugir"]) assert.ok(opening.includes(label), label);
    assert.ok(!opening.includes("Isca") && !opening.includes("Pedra"));
    const menu = textOf((await battleMenu(container, "u1", { kind: "pokeblock" }))!);
    assert.match(menu, /Pokéblock vermelho · Nv\. 12/);
    assert.match(menu, /Ardido 12 · Doce 3/);
    const thrown = textOf((await battleAction(container, "u1", { kind: "pokeblock", index: 1 }))!);
    assert.match(thrown, /Você jogou um Pokéblock em Rhyhorn selvagem!/);
    assert.match(thrown, /Rhyhorn selvagem adorou o Pokéblock vermelho!/);
    const row = await battles.get("u1");
    // com a fuga em 3 ele foge em 15% dos turnos: outra semente
    if (!row) continue;
    assert.deepEqual((JSON.parse(row.state) as BattleState).safari!.pokeblocks, [{ ...RED, color: "blue" }]);
    const near = textOf((await battleAction(container, "u1", { kind: "safari", action: "near" }))!);
    assert.match(near, /Você se aproximou de Rhyhorn selvagem!/);
    if (await battles.get("u1")) await battleAction(container, "u1", { kind: "run" });
    assert.deepEqual(notes[0]!.pokeblocks, [{ ...RED, color: "blue" }]);
    assert.equal(notes[0]!.safariBalls, 30);
    return;
  }
});

test("Batalha do Prof. Birch: ele não deixa fugir, e perder não tira dinheiro nem leva ao Centro Pokémon (CB2_EndFirstBattle, battle_setup.c:950)", async () => {
  const { container, trainers, notes } = await setup(mon(258, 5, { hp: 1, moves: tackle }));
  const money = (await trainers.find("u1"))!.money;
  await startBattle(container, "u1", spawnOf(mon(263, 2, { moves: tackle })), "c", { firstBattle: true, seed: 5 });
  const run = textOf((await battleAction(container, "u1", { kind: "run" }))!);
  assert.match(run, /Prof\. Birch: Não me deixe aqui desse jeito!/);
  assert.match(textOf((await battleAction(container, "u1", { kind: "move", index: 0 }))!), /Zigzagoon selvagem fugiu!/);
  assert.equal(notes[0]!.outcome, 6);
  assert.equal(notes[0]!.blackout, false);
  assert.equal((await trainers.find("u1"))!.money, money);

  const other = await setup(mon(258, 5, { moves: tackle }));
  await startBattle(other.container, "u1", spawnOf(mon(264, 60, { moves: tackle })), "c", { firstBattle: true, seed: 5 });
  assert.match(textOf((await battleAction(other.container, "u1", { kind: "move", index: 0 }))!), /Você não tem mais Pokémon em condição de lutar! Você apagou!/);
  assert.equal(other.notes[0]!.outcome, 2);
  assert.equal(other.notes[0]!.blackout, false);
  assert.equal((await other.trainers.find("u1"))!.money, money);
});

test("Derrota para o selvagem no Emerald: as duas frases do jogo e metade do dinheiro (battle_scripts_1.s:2951)", async () => {
  const { container, trainers, notes } = await setup(mon(263, 5, { hp: 1, moves: tackle }));
  const money = (await trainers.find("u1"))!.money;
  await startBattle(container, "u1", spawnOf(mon(264, 60, { moves: [{ move: "swift", pp: 20, ppUps: 0 }] })), "c", { seed: 5 });
  const lost = textOf((await battleAction(container, "u1", { kind: "move", index: 0 }))!);
  assert.match(lost, /Você não tem mais Pokémon em condição de lutar! Você apagou!/);
  assert.ok(!lost.includes("pânico"));
  assert.equal((await trainers.find("u1"))!.money, money - Math.floor(money / 2));
  assert.equal(notes[0]!.blackout, true);
});

test("B_OUTCOME_PLAYER_TELEPORTED (5) e B_OUTCOME_MON_TELEPORTED (10) só existem com quem usou guardado (battle_script_commands.c:6487)", () => {
  assert.equal(outcomeCode({ type: "fled" }, "{}"), 4);
  assert.equal(outcomeCode({ type: "foe-fled" }, "{}"), 6);
  assert.equal(outcomeCode({ type: "foe-fled" }, JSON.stringify({ teleportedBy: "player" })), 5);
  assert.equal(outcomeCode({ type: "foe-fled" }, JSON.stringify({ teleportedBy: "foe" })), 10);
});
