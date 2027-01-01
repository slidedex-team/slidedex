import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { openSession, saveSession, type Session } from "../../modules/campaign/service.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { clockButton } from "../../modules/registration/flow.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { editionCard } from "../../modules/edition/card.js";
import { playButton } from "./play.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

async function setup() {
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const registered: string[] = [];
  const container = {
    gameData: data, text: translations, sprites, trainers, pokemon, bag, game: new TrainerService(data, trainers, pokemon, bag),
    battles: new BattleRepository(db), campaigns: new CampaignRepository(db), rooms: new RoomRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } },
    activity: (event: { kind: string }) => void (event.kind === "registered" && registered.push(event.kind)),
  } as unknown as Container;
  return { container, registered };
}

const json = (payload: unknown) => JSON.stringify((payload as { components: { toJSON(): unknown }[] }).components.map((component) => component.toJSON()));

function click(userId: string) {
  const calls: { what: string; text: string }[] = [];
  const call = (what: string) => async (payload?: unknown) => void calls.push({ what, text: payload && typeof payload === "object" && "components" in payload ? json(payload) : "" });
  const interaction = {
    user: { id: userId, username: "ash" }, guildId: null, guild: null, channelId: "c", deferred: false, replied: false,
    message: { id: "m", edit: call("tela") }, client: {},
    isStringSelectMenu: () => false, isModalSubmit: () => false,
    showModal: async () => void calls.push({ what: "janela", text: "" }),
    reply: call("aviso"), update: call("tela"), editReply: call("tela"), followUp: call("aviso"),
    async deferUpdate() {
      this.deferred = true;
    },
  };
  return { interaction: interaction as never, calls };
}

test("apelido do inicial: quem fecha a janela sem escrever encontra o Não precisa, e a história segue", async () => {
  const { container } = await setup();
  await container.game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const { owned } = await container.game.addPokemon("u1", createPokemon(data, { species: 4, level: 5, versionGroup: "firered-leafgreen", otId: 1 }, seededRng(1)), null);
  const session = (await openSession(container, "u1", "ash", null)) as Session;
  session.state.script = { stack: [], pause: { kind: "nickname", pokemonId: owned.id } };
  await saveSession(session);
  // o Sim da pergunta do Prof. Oak abre a janela
  const yes = click("u1");
  await playButton.execute(yes.interaction, ["u1", "ans", "1"], container);
  assert.equal(yes.calls[0]?.what, "janela", "a janela abre antes de desenhar a tela");
  const behind = yes.calls.find((entry) => entry.what === "tela");
  assert.match(behind?.text ?? "", /Não precisa/);
  assert.match(behind!.text, /jg:u1:nickskip/);
  const skip = click("u1");
  await playButton.execute(skip.interaction, ["u1", "nickskip"], container);
  assert.ok(skip.calls.every((entry) => entry.what !== "janela"));
  assert.equal((await container.campaigns.get("u1"))!.state.script, undefined);
});

test("cadastro: o Sim de duas mensagens ao mesmo tempo cadastra uma vez só, e a segunda não diz que valeu", async () => {
  const { container, registered } = await setup();
  const girl = click("u2");
  const boy = click("u2");
  await Promise.all([clockButton.execute(girl.interaction, ["u2", "reg", "female", "1237", "yes"], container), clockButton.execute(boy.interaction, ["u2", "reg", "male", "600", "yes"], container)]);
  assert.equal((await container.trainers.find("u2"))?.gender, "female");
  assert.match(girl.calls.at(-1)!.text, /Cadastro completo/);
  assert.deepEqual(boy.calls.map((entry) => entry.what), ["aviso"]);
  assert.equal(registered.length, 1);
});

test("escolha da versão: só quem já tem Pokémon lê que continua de onde parou", async () => {
  const { container } = await setup();
  const userId = "300000000000000001";
  await container.game.register(userId, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const session = await openSession(container, userId, "ash", null);
  assert.ok(!("error" in session));
  await saveSession(session);
  const sure = async () => json(await editionCard(container, userId, { edition: "leafgreen", sure: true }));
  assert.doesNotMatch(await sure(), /continua de onde parou/);
  assert.doesNotMatch(json(await editionCard(container, userId)), /tudo o que você já fez/);
  await container.game.addPokemon(userId, createPokemon(data, { species: 1, level: 5, versionGroup: "firered-leafgreen", otId: 1 }, seededRng(1)), null);
  assert.match(await sure(), /continua de onde parou, com a mesma equipe/);
});
