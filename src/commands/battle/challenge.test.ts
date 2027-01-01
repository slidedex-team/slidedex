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
import { buildButtons, buildCommands } from "../index.js";
import tournament from "../trainer/tournament.js";
import { joinTournament, openTournament, resetTournaments, startNow } from "../../modules/tournament/service.js";
import battle from "./battle.js";
import { startSeatedBattle } from "./colosseum.js";
import { challengeButton, openChallenge } from "./challenge.js";

const data = await GameData.load();
const ME = "100000000000000001";
const RIVAL = "200000000000000002";
const NEWBIE = "300000000000000003";
const BOT = "400000000000000004";
const STARRY = "500000000000000005";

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
    [STARRY, { displayName: "*||Ana**", user: { id: STARRY, bot: false } }],
    [BOT, { displayName: "SlideDex", user: { id: BOT, bot: true } }],
  ]);
  let nextId = 1;
  const replies: Sent[] = [];
  const click = (user: string) => ({
    guild: { members: { cache: people, fetch: async (id: string) => people.get(id) } },
    guildId: "g1",
    channelId: "c1",
    client: { users: { cache: new Map(), fetch: async () => undefined } },
    user: { id: user },
    deferred: false,
    replied: false,
    isButton: () => true,
    reply: async (payload: Sent & { withResponse?: boolean }) => {
      replies.push(payload);
      return { resource: { message: { id: "click" + nextId++ } } };
    },
  });
  const challenge = async (from: string, to: string, format?: "single" | "double") => {
    const { client, guild } = click(from);
    const sent: Sent[] = [];
    const place = { client, guild: { ...guild, id: "g1" }, channelId: "c1", send: async (payload: Sent) => (sent.push(payload), { id: "sala" + nextId++ }) };
    const opened = await openChallenge(container, place as never, from, to, format);
    return { opened, sent };
  };
  const run = async (author: string, line: string) => {
    const sent: Sent[] = [];
    const message = { guild: click(author).guild, guildId: "g1", channelId: "c1", client: click(author).client, author: { id: author }, mentions: { users: { first: () => undefined } }, reply: async (payload: Sent) => (sent.push(payload), { id: "msg" + nextId++ }) };
    await battle.execute({ message, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return sent;
  };
  return { container, click, challenge, run, replies };
}

test(".troca e .desafiar saíram: troca e batalha entre jogadores só pelo mapa do site e pelo Cable Club", () => {
  const registry = new CommandRegistry(buildCommands());
  for (const name of ["desafiar", "pvp", "duelo", "troca", "trocar", "trade"]) assert.equal(registry.resolve(name), undefined, name);
  assert.equal(registry.resolve("batalha")?.name, "batalha");
  // os botões das trocas e salas abertas continuam respondendo (convites já mandados no canal)
  const prefixes = buildButtons().map((button) => button.prefix);
  for (const prefix of ["troca", "duelo", "mb"]) assert.ok(prefixes.includes(prefix), prefix);
});

test("openChallenge (pelo mapa do site): confere a si mesmo, bot, cadastro, batalha NPC e troca aberta, e com erro nada vai para o canal", async () => {
  const { container, challenge } = await setup();
  const expect = async (from: string, to: string, pattern: RegExp) => {
    const { opened, sent } = await challenge(from, to);
    assert.ok("error" in opened, String(pattern));
    assert.match(opened.error, pattern);
    assert.deepEqual(sent, [], "nada no canal");
  };
  await expect(ME, ME, /a si mesmo/);
  await expect(ME, BOT, /Bots não batalham/);
  await expect(ME, NEWBIE, /\*\*Novato\*\* ainda não começou/);
  await expect(ME, STARRY, /^\*\*Ana\*\* ainda não começou/);
  await expect(NEWBIE, ME, /Você ainda não começou/);

  await container.battles.save({ userId: RIVAL, guildId: "g1", channelId: "c1", messageId: null, partyIds: [], state: "{}", log: [], updatedAt: new Date() });
  await expect(ME, RIVAL, /\*\*Blue\*\* está numa batalha agora/);
  await expect(RIVAL, ME, /Você está numa batalha agora/);
  await container.battles.delete(RIVAL);

  await container.rooms!.save("trade", "t1", { id: "t1", sides: [{ userId: ME }, { userId: NEWBIE }], expiresAt: Date.now() + 60_000 }, Date.now() + 60_000);
  await expect(ME, RIVAL, /Você tem uma troca aberta/);
  await expect(RIVAL, ME, /\*\*Red\*\* está numa troca agora/);
  await container.rooms!.delete("trade", "t1");

  assert.equal(await container.teamBattles.findByUser(ME), undefined);
});

test("openChallenge Batalha Dupla: abre a sala do Colosseum pública, marca só o desafiado e o .batalha leva até ela", async () => {
  const { container, challenge, run } = await setup();
  const { opened, sent } = await challenge(ME, RIVAL, "double");
  assert.ok("row" in opened);
  const reply = sent[0]!;
  assert.match(textOf(reply), /Batalha Dupla/);
  assert.match(textOf(reply), /Estou pronto/);
  assert.equal((reply.flags ?? 0) & 64, 0);
  assert.deepEqual(reply.allowedMentions, { users: [RIVAL] });
  const row = await container.teamBattles.findByUser(RIVAL);
  assert.ok(row);
  assert.equal(teamFormat(row), "double");
  assert.equal(row.status, "lobby");
  assert.equal(row.messageId, opened.row.messageId);
  assert.deepEqual(row.players.map((player) => [player.userId, player.name, player.side]), [
    [ME, "Red", "player"],
    [RIVAL, "Blue", "foe"],
  ]);

  const again = await challenge(RIVAL, ME);
  assert.ok("error" in again.opened);
  assert.match(again.opened.error, /já está em outra batalha no Colosseum/);
  const [where] = await run(RIVAL, "");
  assert.match(textOf(where!), new RegExp("sala do Colosseum está aqui: https://discord\\.com/channels/g1/c1/" + row.messageId));
});

test(".batalha sem batalha: aponta para o mapa do site, sem o .desafiar", async () => {
  const { run } = await setup();
  const [none] = await run(ME, "");
  assert.match(textOf(none!), /mapa do site \(https:\/\/[^)]*\/mapa\)/);
  assert.doesNotMatch(textOf(none!), /desafiar/);
});

test("botão Desafiar dos cartões antigos: não abre sala, responde que é pelo mapa do site", async () => {
  const { container, click, replies } = await setup();
  await challengeButton.execute(click(RIVAL) as never, [ME], container);
  assert.equal(await container.teamBattles.findByUser(ME), undefined);
  assert.match(textOf(replies[0]!), /clique no treinador no mapa do site/);
  assert.ok((replies[0]!.flags ?? 0) & 64);
});

test("Colosseum do Cable Club: se o Discord recusa a mensagem da batalha, ninguém fica preso nela", async () => {
  const { container, click } = await setup();
  const interaction = { ...click(ME), followUp: async () => { throw new Error("Missing Access"); } };
  const players = [{ userId: ME, name: "Red" }, { userId: RIVAL, name: "Blue" }];
  assert.match((await startSeatedBattle(interaction as never, container, { guildId: "g1", channelId: "c1", players, format: "single" }))!, /Não consegui abrir/);
  assert.equal(await container.teamBattles.findByUser(ME), undefined);
  assert.equal(await container.teamBattles.findByUser(RIVAL), undefined);
});

test(".torneio jogar: se o Discord recusa a mensagem da sala, os dois podem chamar de novo", async () => {
  const { container } = await setup();
  resetTournaments();
  await openTournament(container, "g1", "c1", "adm", 2);
  for (const userId of [ME, RIVAL]) await joinTournament(container, "g1", userId);
  assert.ok("tournament" in (await startNow(container, "g1")));
  container.permissions = { isOwner: () => false } as never;
  const message = { guildId: "g1", channelId: "c1", author: { id: ME }, member: null, guild: { members: { cache: new Map(), fetch: async () => undefined } }, reply: async () => { throw new Error("Missing Access"); } };
  await assert.rejects(tournament.execute({ message, args: ["jogar"], prefix: ".", container } as never) as Promise<void>, /Missing Access/);
  assert.equal(await container.teamBattles.findByUser(ME), undefined);
  resetTournaments();
});
