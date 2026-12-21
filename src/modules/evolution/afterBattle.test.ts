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
import { battleAction, startBattle } from "../battle/BattleService.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { leveledUp, nextBattleEvolution, rememberLevelUps } from "./afterBattle.js";
import { startBattleEvolution } from "../items/itemFlow.js";

const data = await GameData.load();

test("leveledUp marca só quem ficou com nível maior", () => {
  const mon = (level: number) => ({ level }) as never;
  assert.deepEqual(leveledUp([5, 10, 12, undefined], [mon(6), mon(10), mon(13), mon(20)]), [0, 2]);
});

async function setup(level: number) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, battles, game, emojis: new EmojiRegistry() } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const lead = createPokemon(data, { species: 4, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(7));
  // a um ponto de EXP do próximo nível
  lead.experience = data.experienceForLevel(data.species(4)!.growthRate, level + 1) - 1;
  const { owned } = await game.addPokemon("u1", lead, null);
  return { container, battles, leadId: owned.id };
}

function spawnOf(species: number, level: number): ActiveSpawn {
  const pokemon = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(11));
  return { guildId: "g", channelId: "c", region: "kanto", versionGroup: "firered-leafgreen", species: data.species(species)!, pokemon, spawnedAt: Date.now() };
}

async function win(container: Container, battles: BattleRepository): Promise<void> {
  const row = await battles.get("u1");
  const party = JSON.parse(row!.state) as { party: { moves: { move: string }[] }[] };
  const attack = party.party[0]!.moves.findIndex((slot) => (data.move(slot.move)?.power ?? 0) > 1);
  for (let turn = 0; turn < 20 && (await battles.get("u1")); turn++) {
    const state = JSON.parse((await battles.get("u1"))!.state) as { awaiting: string };
    await battleAction(container, "u1", state.awaiting === "move-learn" ? { kind: "learn", slot: null } : { kind: "move", index: attack });
  }
}

test("vitória com Charmander subindo para o nível 16: depois da batalha vem a evolução para Charmeleon", async () => {
  const { container, battles, leadId } = await setup(15);
  await startBattle(container, "u1", spawnOf(16, 2), "c");
  await win(container, battles);
  assert.equal(await battles.get("u1"), undefined);
  const next = await nextBattleEvolution(container, "u1", 12);
  assert.equal(next?.owned.id, leadId);
  assert.equal(next?.evolution.species, 5);
  assert.equal(next?.evolution.cancelable, true);
  assert.equal(await nextBattleEvolution(container, "u1", 12), undefined);
});

test("subir de nível sem chegar ao nível da evolução não pergunta nada", async () => {
  const { container, battles } = await setup(10);
  await startBattle(container, "u1", spawnOf(16, 2), "c");
  await win(container, battles);
  assert.equal(await nextBattleEvolution(container, "u1", 12), undefined);
});

test("rememberLevelUps vazio limpa a fila (fuga, captura, derrota)", async () => {
  const { container, leadId } = await setup(20);
  rememberLevelUps("u1", [leadId]);
  rememberLevelUps("u1", []);
  assert.equal(await nextBattleEvolution(container, "u1", 12), undefined);
});

test("sem a National Dex, o Golbat amigo que subiu de nível começa a evoluir e para sozinho com \"……?\" (Task_EvolutionScene)", async () => {
  const { container } = await setup(5);
  const golbat = { ...createPokemon(data, { species: 42, level: 30, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(42)), friendship: 220 };
  const { owned } = await container.game.addPokemon("u1", golbat, null);
  rememberLevelUps("u1", [owned.id]);
  const next = await nextBattleEvolution(container, "u1", 12);
  assert.deepEqual(next?.evolution, { species: 169, method: "friendship", cancelable: true, nationalDexStop: true });
  const card = JSON.stringify((await startBattleEvolution(container, "u1", next!.owned, next!.evolution)).components.map((component) => component.toJSON()));
  assert.match(card, /está evoluindo!/);
  assert.match(card, /……\?/);
  assert.doesNotMatch(card, /Parar a evolução/);
  assert.equal((await container.pokemon.findById(owned.id))?.data.species, 42);
});
