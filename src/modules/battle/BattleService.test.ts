import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, expireIfIdle, inBattle, startBattle } from "./BattleService.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, battles, game, emojis: new EmojiRegistry() } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const lead = createPokemon(data, { species: 4, level: 40, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(7));
  const { owned } = await game.addPokemon("u1", lead, null);
  return { container, game, bag, pokemon, battles, trainers, leadId: owned.id };
}

function spawnOf(species: number, level: number): ActiveSpawn {
  const pokemon = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(11));
  return { guildId: "g", channelId: "c", region: "kanto", versionGroup: "firered-leafgreen", species: data.species(species)!, pokemon, spawnedAt: Date.now() };
}

const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

test("Master Ball captura, gasta a bola e manda o Pokémon para a equipe", async () => {
  const { container, bag, battles, pokemon } = await setup();
  await bag.add("u1", "master-ball", 1);
  const started = await startBattle(container, "u1", spawnOf(16, 3), "c");
  assert.ok("payload" in started);
  assert.ok(await inBattle(container, "u1"));
  const payload = await battleAction(container, "u1", { kind: "item", item: "master-ball" });
  assert.match(textOf(payload!), /foi capturado/);
  assert.equal(await battles.get("u1"), undefined);
  assert.equal((await bag.get("u1"))["master-ball"], undefined);
  assert.ok((await pokemon.ownedSpecies("u1")).has(16));
});

test("vencer a batalha grava EXP e PP gasto na equipe", async () => {
  const { container, battles, pokemon, leadId } = await setup();
  await startBattle(container, "u1", spawnOf(16, 2), "c");
  const before = (await pokemon.findById(leadId))!.data;
  const attack = before.moves.findIndex((slot) => (data.move(slot.move)?.power ?? 0) > 1);
  for (let turn = 0; turn < 20 && (await battles.get("u1")); turn++) {
    const row = (await battles.get("u1"))!;
    const state = JSON.parse(row.state) as { awaiting: string };
    await battleAction(container, "u1", state.awaiting === "move-learn" ? { kind: "learn", slot: null } : { kind: "move", index: attack });
  }
  assert.equal(await battles.get("u1"), undefined);
  const after = (await pokemon.findById(leadId))!.data;
  assert.ok(after.experience > before.experience);
  assert.ok(after.moves[attack]!.pp < before.moves[attack]!.pp);
});

test("batalha parada por muito tempo conta como fuga", async () => {
  const { container, battles } = await setup();
  await startBattle(container, "u1", spawnOf(16, 3), "c");
  assert.equal(await expireIfIdle(container, "u1", Date.now() + 31 * 60_000), true);
  assert.equal(await battles.get("u1"), undefined);
});

test("golpe de dois turnos (Fly) avança sozinho para o turno do ataque", async () => {
  const { container, pokemon, leadId } = await setup();
  await pokemon.update(leadId, { moves: [{ move: "fly", pp: 15, ppUps: 0 }] });
  await startBattle(container, "u1", spawnOf(19, 2), "c");
  const payload = await battleAction(container, "u1", { kind: "move", index: 0 });
  const json = textOf(payload!);
  assert.match(json, /voou bem alto/);
  assert.match(json, /usou \*\*Fly\*\*/);
});
