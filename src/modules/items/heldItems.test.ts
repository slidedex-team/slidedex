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
import { canHold, giveHeldItem, heldChangeNotice, takeHeldItem } from "./heldItems.js";

const data = await GameData.load();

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
  const swap = await giveHeldItem(container, "u1", mon, "potion");
  assert.deepEqual(swap, { ok: true, given: "potion", returned: "oran-berry" });
  assert.match(heldChangeNotice(container, mon, swap as { ok: true; given: string; returned: string }), /agora segura \*\*Potion\*\*\. \*\*Oran Berry\*\* voltou para a mochila/);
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

test("held item: com o bolso cheio o item fica com o Pokémon, ao tirar e ao trocar (TryTakeMonItem, party_menu.c:1640/3496)", async () => {
  const { container, bag, pokemon, owned } = await setup();
  const others = data.allItems.filter((item) => item.pocket === "items" && item.name !== "potion" && item.name !== "antidote").slice(0, 42);
  for (const item of others) await bag.add("u1", item.name, 1);
  await pokemon.update(owned.id, { ...owned.data, heldItem: "potion" });
  let mon = (await pokemon.findById(owned.id))!;
  assert.deepEqual(await takeHeldItem(container, "u1", mon), { ok: false, reason: "A mochila está cheia. O item do Pokémon não pôde ser retirado." });
  assert.equal((await pokemon.findById(owned.id))!.data.heldItem, "potion");
  // trocar por um item que tem 2: o antigo não tem onde entrar e o novo volta
  await bag.add("u1", others[0]!.name, 1);
  assert.equal((await giveHeldItem(container, "u1", mon, others[0]!.name)).ok, false);
  mon = (await pokemon.findById(owned.id))!;
  assert.equal(mon.data.heldItem, "potion");
  assert.equal((await bag.get("u1"))[others[0]!.name], 2);
  // trocar pelo último de um tipo libera o espaço (RemoveBagItem antes do AddBagItem)
  const swap = await giveHeldItem(container, "u1", mon, others[1]!.name);
  assert.deepEqual(swap, { ok: true, given: others[1]!.name, returned: "potion" });
  assert.equal((await bag.get("u1")).potion, 1);
});
