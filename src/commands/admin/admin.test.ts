import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import admin from "./admin.js";

const data = await GameData.load();
const OWNER = "100000000000000001";
const PLAYER = "200000000000000002";

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const logs: string[] = [];
  const container = {
    gameData: data,
    trainers,
    pokemon,
    bag,
    game,
    emojis: new EmojiRegistry(),
    permissions: { isOwner: (id: string) => id === OWNER },
    logger: { info: (line: string) => logs.push(line), warn() {} },
  } as unknown as Container;
  await game.register(PLAYER, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const run = async (author: string, line: string) => {
    const replies: string[] = [];
    const message = { author: { id: author }, guildId: null, reply: async (payload: { content?: string; components: { toJSON(): unknown }[] }) => replies.push((payload.content ?? "") + JSON.stringify(payload.components.map((part) => part.toJSON()))) };
    await admin.execute({ message, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return replies.join("\n");
  };
  return { container, run, logs };
}

test(".adm: só o dono do bot usa; dá e tira itens, mexe no dinheiro e dá Pokémon", async () => {
  const { container, run, logs } = await setup();
  assert.match(await run(PLAYER, "item dar <@" + PLAYER + "> rare candy 5"), /Só o dono do bot/);
  assert.deepEqual(await container.bag.get(PLAYER), {});

  assert.match(await run(OWNER, "item dar <@" + PLAYER + "> rare candy 5"), /Dei 5/);
  assert.equal((await container.bag.get(PLAYER))["rare-candy"], 5);
  assert.match(await run(OWNER, "item tirar " + PLAYER + " rare candy 2"), /sobrou 3/);
  assert.match(await run(OWNER, "item tirar " + PLAYER + " rare candy tudo"), /Tirei 3/);
  assert.equal((await container.bag.get(PLAYER))["rare-candy"], undefined);

  await run(OWNER, "dinheiro definir <@" + PLAYER + "> 500");
  await run(OWNER, "dinheiro dar <@" + PLAYER + "> 250");
  await run(OWNER, "dinheiro tirar <@" + PLAYER + "> 1000");
  assert.equal((await container.trainers.find(PLAYER))?.money, 0);
  await run(OWNER, "dinheiro dar <@" + PLAYER + "> 2000000");
  assert.equal((await container.trainers.find(PLAYER))?.money, 999_999);
  await run(OWNER, "dinheiro definir <@" + PLAYER + "> 5.000");
  assert.match(await run(OWNER, "dinheiro dar <@" + PLAYER + "> 1.5"), /Uso:/, "1.5 não vira 15");
  assert.equal((await container.trainers.find(PLAYER))?.money, 5000);

  assert.match(await run(OWNER, "pokemon dar <@" + PLAYER + "> mr mime 30 shiny"), /Mr\. Mime/);
  const [mime] = await container.game.party(PLAYER);
  assert.equal(mime?.data.species, 122);
  assert.equal(mime?.data.level, 30);
  assert.equal(mime?.data.shiny, true);

  assert.match(await run(OWNER, "ver <@" + PLAYER + ">"), /Mr\. Mime/);
  assert.match(await run(OWNER, "VER <@" + PLAYER + ">"), /Mr\. Mime/);
  assert.match(await run(OWNER, "item dar 300000000000000003 potion"), /ainda não começou/);
  assert.ok(logs.length >= 6 && logs.every((line) => line.startsWith("[adm] " + OWNER)));
});

test(".adm oak: o dono do bot ou quem gerencia o servidor liga e desliga o Professor Oak no servidor", async () => {
  const saved = new Map<string, unknown>();
  const history = new Map<string, unknown>();
  const rooms = { get: async (_: string, id: string) => saved.get(id), save: async (kind: string, id: string, data: unknown) => void (kind === "adm-log" ? history : saved).set(id, data), delete: async (_: string, id: string) => void saved.delete(id) };
  const container = { rooms, permissions: { isOwner: (id: string) => id === OWNER }, logger: { info() {}, warn() {} } } as unknown as Container;
  const run = async (author: string, line: string, manager = false) => {
    const replies: string[] = [];
    const message = {
      author: { id: author },
      guild: { id: "300000000000000003" },
      guildId: "300000000000000003",
      member: { permissions: { has: () => manager } },
      reply: async (payload: { content?: string }) => replies.push(payload.content ?? ""),
    };
    await admin.execute({ message, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return replies.join("\n");
  };
  assert.match(await run(PLAYER, "oak off"), /Só o dono do bot ou quem tem \*\*Gerenciar servidor\*\*/);
  assert.equal(saved.size, 0);
  assert.match(await run(PLAYER, "oak off", true), /não responde mais/);
  assert.equal(saved.size, 1);
  assert.match(await run(OWNER, "oak"), /está \*\*desligado\*\*/);
  assert.match(await run(OWNER, "oak on"), /voltou a responder/);
  assert.equal(saved.size, 0);
  assert.match(await run(OWNER, "oak"), /está \*\*ligado\*\*/);
  assert.equal(history.size, 1, "só o que o dono do bot mudou vai para o histórico dos donos");
});
