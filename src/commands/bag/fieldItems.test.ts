import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { abilitiesOf, openSession, saveSession, type Session } from "../../modules/campaign/service.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { canUseFromBag } from "../../modules/trainers/presentBag.js";
import { useItem } from "./use.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

async function setup(map: string, x: number, y: number, escapeWarp?: { map: string; x: number; y: number }) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const campaigns = new CampaignRepository(db);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns, emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  await game.addPokemon("u1", createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }), null);
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  session.state.script = undefined;
  session.state.map = map;
  session.state.player = { ...session.state.player, x, y };
  session.state.escapeWarp = escapeWarp;
  await saveSession(session);
  return { container, bag, campaigns };
}

test("Escape Rope pela mochila: na caverna leva de volta para a entrada e gasta a corda (ItemUseOutOfBattle_EscapeRope)", async () => {
  const { container, bag, campaigns } = await setup("MAP_MT_MOON_1F", 14, 26, { map: "MAP_ROUTE4", x: 19, y: 6 });
  await bag.add("u1", "escape-rope", 2);
  const party = await container.game.party("u1");
  assert.equal(canUseFromBag("escape-rope", party), true);
  const payload = await useItem(container, "u1", "Leaf", null, "escape-rope");
  assert.match(JSON.stringify(payload), /Escape Rope/);
  const state = (await campaigns.get("u1"))!.state;
  assert.equal(state.map, "MAP_ROUTE4");
  assert.deepEqual([state.player.x, state.player.y], [19, 6]);
  assert.equal((await bag.get("u1"))["escape-rope"], 1);
});

test("Escape Rope pela mochila onde o mapa não deixa: não é hora e a corda fica (CanUseEscapeRopeOnCurrMap)", async () => {
  const { container, bag, campaigns } = await setup("MAP_ROUTE4", 19, 7);
  await bag.add("u1", "escape-rope", 1);
  const payload = await useItem(container, "u1", "Leaf", null, "escape-rope");
  assert.match(JSON.stringify(payload), /não é hora/);
  assert.equal((await campaigns.get("u1"))!.state.map, "MAP_ROUTE4");
  assert.equal((await bag.get("u1"))["escape-rope"], 1);
});

test("Itemfinder pela mochila responde no mapa e não sai da mochila (ItemUseOutOfBattle_Itemfinder)", async () => {
  const { container, bag, campaigns } = await setup("MAP_ROUTE4", 19, 7);
  await bag.add("u1", "dowsing-machine", 1);
  assert.equal(canUseFromBag("dowsing-machine", await container.game.party("u1")), true);
  const payload = await useItem(container, "u1", "Leaf", null, "itemfinder");
  assert.match(JSON.stringify(payload), /Você usou/);
  assert.doesNotMatch(JSON.stringify(payload), /não é hora/);
  const state = (await campaigns.get("u1"))!.state;
  assert.ok(state.frames.length > 0, "a resposta do Itemfinder vai para a tela do jogo");
  assert.equal((await bag.get("u1"))["dowsing-machine"], 1);
});

test("o Itemfinder do assistente da Route 11 (giveitem ITEM_ITEMFINDER) entra na mochila e aparece no menu de campo", async () => {
  const { container, bag } = await setup("MAP_ROUTE4", 19, 7);
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.equal(await session.host.addItem("ITEM_ITEMFINDER", 1), true);
  assert.equal((await bag.get("u1"))["dowsing-machine"], 1);
  assert.ok((await abilitiesOf(container, "u1", session.state)).items.includes("itemfinder"));
});

test("White Flute e Black Flute pela mochila: uma desliga a outra, a mensagem do jogo e a flauta fica (FieldUseFunc_BlackWhiteFlute)", async () => {
  const { container, bag, campaigns } = await setup("MAP_ROUTE4", 19, 7);
  await bag.add("u1", "white-flute", 1);
  await bag.add("u1", "black-flute", 1);
  assert.equal(canUseFromBag("white-flute", await container.game.party("u1")), true);
  assert.match(JSON.stringify(await useItem(container, "u1", "Leaf", null, "white-flute")), /vão ser atraídos/);
  assert.ok((await campaigns.get("u1"))!.state.flags.includes("FLAG_SYS_WHITE_FLUTE_ACTIVE"));
  assert.match(JSON.stringify(await useItem(container, "u1", "Leaf", null, "black-flute")), /vão ser afastados/);
  const flags = (await campaigns.get("u1"))!.state.flags;
  assert.ok(flags.includes("FLAG_SYS_BLACK_FLUTE_ACTIVE") && !flags.includes("FLAG_SYS_WHITE_FLUTE_ACTIVE"));
  const left = await bag.get("u1");
  assert.equal(left["white-flute"], 1);
  assert.equal(left["black-flute"], 1);
});
