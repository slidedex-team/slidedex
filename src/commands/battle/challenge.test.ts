import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { CommandRegistry } from "../../core/commands/CommandRegistry.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { teamFormat } from "../../modules/multibattle/MultiBattleService.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { buildCommands } from "../index.js";
import battle from "./battle.js";
import challenge, { challengeButton, openChallenge } from "./challenge.js";

const data = await GameData.load();
const ME = "100000000000000001";
const RIVAL = "200000000000000002";
const NEWBIE = "300000000000000003";
const BOT = "400000000000000004";

type Sent = { content?: string; components: { toJSON(): unknown }[]; allowedMentions?: unknown; flags?: number };
const textOf = (payload: Sent) => (payload.content ?? "") + JSON.stringify(payload.components.map((part) => part.toJSON()));

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data,
    trainers,
    pokemon,
    bag,
    game,
    battles: new BattleRepository(db),
    teamBattles: new TeamBattleRepository(db),
    rooms: new RoomRepository(db),
    emojis: new EmojiRegistry(),
    config: { discord: { prefix: "." } },
  } as unknown as Container;
  let seed = 1;
  for (const [index, userId] of [ME, RIVAL].entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
    for (const species of [25, 4]) await game.addPokemon(userId, createPokemon(data, { species, level: 20, versionGroup: "firered-leafgreen", otId: index + 1, shiny: false }, seededRng(seed++)), null);
  }
  const people = new Map([
    [ME, { displayName: "Red", user: { id: ME, bot: false } }],
    [RIVAL, { displayName: "Blue", user: { id: RIVAL, bot: false } }],
    [NEWBIE, { displayName: "Novato", user: { id: NEWBIE, bot: false } }],
    [BOT, { displayName: "SlideDex", user: { id: BOT, bot: true } }],
  ]);
  let nextId = 1;
  const base = (author: string, replies: Sent[]) => ({
    guild: { members: { cache: people, fetch: async (id: string) => people.get(id) } },
    guildId: "g1",
    channelId: "c1",
    client: { users: { cache: new Map(), fetch: async () => undefined } },
    author: { id: author },
    reply: async (payload: Sent) => {
      replies.push(payload);
      return { id: "msg" + nextId++ };
    },
  });
  const run = async (author: string, line: string, command = challenge) => {
    const replies: Sent[] = [];
    const args = line.split(/\s+/).filter(Boolean);
    const mentioned = args.map((arg) => /^<@!?(\d+)>$/.exec(arg)?.[1]).filter((id): id is string => Boolean(id));
    const message = { ...base(author, replies), mentions: { users: { first: () => (mentioned[0] ? { id: mentioned[0], bot: people.get(mentioned[0])?.user.bot ?? false } : undefined) } } };
    await command.execute({ message, args, prefix: ".", container } as never);
    return replies;
  };
  return { container, run, base };
}

test(".desafiar: aliases livres (nada colide com .batalha e os outros)", () => {
  const registry = new CommandRegistry(buildCommands());
  for (const alias of ["desafiar", "pvp", "duelo"]) assert.equal(registry.resolve(alias)?.name, "desafiar");
  assert.equal(registry.resolve("batalha")?.name, "batalha");
});

test(".desafiar: confere menção, a si mesmo, bot, cadastro, batalha NPC e troca aberta", async () => {
  const { container, run } = await setup();
  assert.match(textOf((await run(ME, ""))[0]!), /Uso: `\.desafiar @treinador`/);
  assert.match(textOf((await run(ME, "<@" + ME + ">"))[0]!), /a si mesmo/);
  assert.match(textOf((await run(ME, "<@" + BOT + ">"))[0]!), /Bots não batalham/);
  assert.match(textOf((await run(ME, "<@" + NEWBIE + ">"))[0]!), /\*\*Novato\*\* ainda não começou/);
  assert.match(textOf((await run(NEWBIE, "<@" + ME + ">"))[0]!), /Você ainda não começou/);

  await container.battles.save({ userId: RIVAL, guildId: "g1", channelId: "c1", messageId: null, partyIds: [], state: "{}", log: [], updatedAt: new Date() });
  assert.match(textOf((await run(ME, "<@" + RIVAL + ">"))[0]!), /\*\*Blue\*\* está numa batalha agora/);
  assert.match(textOf((await run(RIVAL, "<@" + ME + ">"))[0]!), /Você está numa batalha agora/);
  await container.battles.delete(RIVAL);

  await container.rooms!.save("trade", "t1", { id: "t1", sides: [{ userId: ME }, { userId: NEWBIE }], expiresAt: Date.now() + 60_000 }, Date.now() + 60_000);
  assert.match(textOf((await run(ME, "<@" + RIVAL + ">"))[0]!), /Você tem uma troca aberta/);
  assert.match(textOf((await run(RIVAL, "<@" + ME + ">"))[0]!), /\*\*Red\*\* está numa troca agora/);
  await container.rooms!.delete("trade", "t1");

  assert.equal(await container.teamBattles.findByUser(ME), undefined);
});

test(".desafiar @fulano dupla: abre a sala do Colosseum, marca só o desafiado e o .batalha leva até ela", async () => {
  const { container, run } = await setup();
  const [sent] = await run(ME, "<@" + RIVAL + "> dupla");
  assert.match(textOf(sent!), /Batalha Dupla/);
  assert.match(textOf(sent!), /Estou pronto/);
  assert.deepEqual(sent!.allowedMentions, { users: [RIVAL] });
  const row = await container.teamBattles.findByUser(RIVAL);
  assert.ok(row);
  assert.equal(teamFormat(row), "double");
  assert.equal(row.status, "lobby");
  assert.ok(row.messageId);
  assert.deepEqual(row.players.map((player) => [player.userId, player.name, player.side]), [
    [ME, "Red", "player"],
    [RIVAL, "Blue", "foe"],
  ]);

  assert.match(textOf((await run(RIVAL, "<@" + ME + ">"))[0]!), /já está em outra batalha no Colosseum/);
  const [where] = await run(RIVAL, "", battle);
  assert.match(textOf(where!), new RegExp("sala do Colosseum está aqui: https://discord\\.com/channels/g1/c1/" + row.messageId));
});

test("openChallenge num clique: a sala vai pública na resposta e o erro só para quem clicou", async () => {
  const { container, base } = await setup();
  const replies: Sent[] = [];
  const interaction = (user: string) => {
    const { author: _author, reply: _reply, ...rest } = base(user, replies);
    return {
      ...rest,
      user: { id: user },
      deferred: false,
      replied: false,
      reply: async (payload: Sent & { withResponse?: boolean }) => {
        replies.push(payload);
        return { resource: { message: { id: "click1" } } };
      },
    };
  };
  const opened = await openChallenge(container, interaction(ME) as never, ME, RIVAL);
  assert.ok("row" in opened);
  assert.equal(opened.row.messageId, "click1");
  assert.equal(teamFormat(opened.row), "single");
  assert.equal((replies[0]!.flags ?? 0) & 64, 0);
  assert.match(textOf(replies[0]!), /Batalha Simples/);
  assert.equal((await container.teamBattles.findByUser(ME))?.messageId, "click1");

  const again = await openChallenge(container, interaction(RIVAL) as never, RIVAL, ME);
  assert.ok("error" in again);
  assert.ok((replies[1]!.flags ?? 0) & 64);
});

test("botão Desafiar do cartão de treinador: quem clica desafia o dono do cartão", async () => {
  const { container, base } = await setup();
  const replies: Sent[] = [];
  const { author: _author, reply: _reply, ...rest } = base(RIVAL, replies);
  const click = {
    ...rest,
    user: { id: RIVAL },
    deferred: false,
    replied: false,
    isButton: () => true,
    reply: async (payload: Sent & { withResponse?: boolean }) => {
      replies.push(payload);
      return { resource: { message: { id: "card1" } } };
    },
  };
  await challengeButton.execute(click as never, [ME], container);
  const row = await container.teamBattles.findByUser(ME);
  assert.equal(row?.messageId, "card1");
  assert.deepEqual(row?.players.map((player) => player.userId), [RIVAL, ME]);
});
