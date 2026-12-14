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
import { Translations } from "../i18n/Translations.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { canHold, giveHeldItem, heldItemCard, takeHeldItem } from "./heldItems.js";

const data = await GameData.load();
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), emojis: new EmojiRegistry(), text: await Translations.load() } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(5)), null);
  return { container, bag, pokemon, owned };
}

test("held item: só itens, Poké Balls e Berries podem ser segurados", () => {
  assert.ok(canHold(data.item("oran-berry")));
  assert.ok(canHold(data.item("potion")));
  assert.ok(!canHold(data.item("tm39")));
  assert.ok(!canHold(data.item("bicycle")));
});

test("held item: dar tira da mochila, trocar devolve o antigo e tirar guarda de volta", async () => {
  const { container, bag, pokemon, owned } = await setup();
  await bag.add("u1", "oran-berry", 2);
  await bag.add("u1", "potion", 1);
  assert.deepEqual(await giveHeldItem(container, "u1", owned, "oran-berry"), { ok: true, given: "oran-berry" });
  let mon = (await pokemon.findById(owned.id))!;
  assert.equal(mon.data.heldItem, "oran-berry");
  assert.equal((await bag.get("u1"))["oran-berry"], 1);
  assert.match(textOf(await heldItemCard(container, "u1", mon)), /está segurando/);
  assert.deepEqual(await giveHeldItem(container, "u1", mon, "potion"), { ok: true, given: "potion", returned: "oran-berry" });
  mon = (await pokemon.findById(owned.id))!;
  assert.equal(mon.data.heldItem, "potion");
  assert.equal((await bag.get("u1"))["oran-berry"], 2);
  assert.equal((await bag.get("u1")).potion, undefined);
  const nothing = await giveHeldItem(container, "u1", mon, "potion");
  assert.equal(nothing.ok, false);
  assert.deepEqual(await takeHeldItem(container, "u1", mon), { ok: true, returned: "potion" });
  mon = (await pokemon.findById(owned.id))!;
  assert.equal(mon.data.heldItem, null);
  assert.equal((await bag.get("u1")).potion, 1);
  assert.equal((await takeHeldItem(container, "u1", mon)).ok, false);
  assert.equal((await giveHeldItem(container, "u1", mon, "tm39")).ok, false);
});
