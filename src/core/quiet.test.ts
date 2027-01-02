import assert from "node:assert/strict";
import { test } from "node:test";
import { Client, GatewayIntentBits, type SendableChannels } from "discord.js";
import teaser from "../commands/admin/teaser.js";
import { openDatabase } from "../db/client.js";
import { GuildSettingsRepository } from "../db/repositories/GuildSettingsRepository.js";
import { RoomRepository } from "../db/repositories/RoomRepository.js";
import { LAUNCH_AT } from "../modules/waitlist/waitlist.js";
import type { Container } from "./container.js";
import messageCreate from "./events/messageCreate.js";
import { installQuietChannels, QuietChannels, type PlaceLike } from "./quiet.js";

const OFFICIAL = "100000000000000000";
const OTHER = "200000000000000000";
const BOT = "300000000000000000";
const OWNER = "400000000000000001";
const PLAYER = "400000000000000002";
const STAFF = "400000000000000003";
const CHAT = "100000000000000001";
const CHAT_THREAD = "100000000000000002";
const NEWS = "100000000000000003";
const GAME = "100000000000000011";
const GAME_THREAD = "100000000000000012";
const WILDS = "100000000000000013";
const NOTICES = "100000000000000014";
const LOG = "100000000000000015";
const REPLIES = "100000000000000016";
const ERRORS = "100000000000000017";
const OTHER_CHAT = "200000000000000001";
const DM = "500000000000000001";

/** Um cliente de verdade do discord.js com o bot administrador nos dois servidores; só a rede é falsa. */
async function setup({ configured = true } = {}) {
  const db = await openDatabase("memory:");
  const guildSettings = new GuildSettingsRepository(db);
  if (configured) await guildSettings.update(OFFICIAL, { gameChannelId: GAME, spawnChannelIds: [WILDS], announceChannelId: NOTICES });
  const requests: string[] = [];
  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
    rest: {
      makeRequest: async (url, init) => {
        const path = new URL(String(url)).pathname.replace(/^\/api\/v\d+/, "");
        requests.push(init.method + " " + path);
        const channel = /^\/channels\/(\d+)/.exec(path)?.[1];
        if (init.method === "PUT") return new Response(null, { status: 204 }) as never;
        if (init.method === "GET") return new Response(JSON.stringify({ message: "Unknown Channel", code: 10003 }), { status: 404, headers: { "content-type": "application/json" } }) as never;
        const body = path.endsWith("/threads")
          ? { id: "600000000000000001", type: 11, name: "t", parent_id: channel, guild_id: OFFICIAL, thread_metadata: { archived: false, locked: false, auto_archive_duration: 1440, archive_timestamp: "2026-01-01T00:00:00.000Z" } }
          : { id: "600000000000000002", channel_id: channel, type: 0, content: "", author: { id: BOT, username: "SlideDex", discriminator: "0", avatar: null }, attachments: [], embeds: [], mentions: [], mention_roles: [], mention_everyone: false, pinned: false, tts: false, timestamp: "2026-01-01T00:00:00.000Z", edited_timestamp: null };
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }) as never;
      },
    },
  });
  client.rest.setToken("teste");
  const inside = client as unknown as { user: unknown; users: { _add(data: unknown): unknown }; guilds: { _add(data: unknown): unknown }; channels: { _add(data: unknown, guild: unknown): unknown } };
  inside.user = inside.users._add({ id: BOT, username: "SlideDex", discriminator: "0", avatar: null, bot: true });
  const text = (id: string, type = 0) => ({ id, type, name: "c" + id, position: 0, permission_overwrites: [{ id: OFFICIAL, type: 0, allow: "0", deny: "2048" }] });
  const thread = (id: string, parent: string) => ({ id, type: 11, name: "t" + id, parent_id: parent, thread_metadata: { archived: false, locked: false, auto_archive_duration: 1440, archive_timestamp: "2026-01-01T00:00:00.000Z" } });
  const guild = (id: string, channels: unknown[], threads: unknown[] = []) =>
    inside.guilds._add({ id, name: "g" + id, owner_id: OWNER, member_count: 2, roles: [{ id, name: "@everyone", permissions: "0", position: 0 }, { id: "9" + id.slice(1), name: "bot", permissions: "8", position: 1 }], members: [{ user: { id: BOT }, roles: ["9" + id.slice(1)] }], channels, threads, emojis: [], stickers: [], features: [], channels_count: 0 });
  guild(OFFICIAL, [text(CHAT), text(NEWS, 5), text(GAME), text(WILDS), text(NOTICES), text(LOG), text(REPLIES), text(ERRORS)], [thread(CHAT_THREAD, CHAT), thread(GAME_THREAD, GAME)]);
  guild(OTHER, [text(OTHER_CHAT)]);
  inside.channels._add({ id: DM, type: 1, recipients: [{ id: OWNER, username: "dono", discriminator: "0", avatar: null }] }, null);
  const config = { discord: { guildId: OFFICIAL, prefix: "." }, logChannelId: LOG, replyChannelIds: [REPLIES], site: { url: "https://slidedex.test" } };
  const logs: string[] = [];
  const logger = { info: (line: string) => void logs.push(line), warn() {}, error() {}, debug() {} };
  const quiet = new QuietChannels({
    config: config as never,
    settings: (id) => guildSettings.get(id),
    place: async (id) => (client.channels.cache.get(id) ?? (await client.channels.fetch(id))) as PlaceLike | null,
    errorChannel: () => ERRORS,
  });
  installQuietChannels(client.rest, quiet, logger);
  const channel = (id: string) => client.channels.cache.get(id) as SendableChannels;
  const sends = (id: string) => channel(id).send("oi").then(() => true, () => false);
  return { client, quiet, requests, channel, sends, logs, config, logger, guildSettings, rooms: new RoomRepository(db) };
}

test("trava: administrador, o bot só escreve nos canais do SlideDex, nos tópicos deles, na DM e nos outros servidores", async () => {
  const { client, sends, requests, logs } = await setup();
  assert.ok(client.guilds.cache.get(OFFICIAL)!.members.me!.permissions.has("Administrator"), "o Discord deixaria escrever em qualquer canal");
  for (const id of [CHAT, CHAT_THREAD, NEWS]) assert.equal(await sends(id), false, id);
  assert.deepEqual(requests, [], "nada chegou ao Discord");
  assert.equal(logs.length, 3);
  for (const id of [GAME, GAME_THREAD, WILDS, NOTICES, LOG, REPLIES, ERRORS, DM, OTHER_CHAT]) assert.equal(await sends(id), true, id);
  assert.equal(requests.length, 9);
});

test("trava: tópico, reação e digitando também não saem para as conversas; apagar e editar o que é do bot sim", async () => {
  const { channel, requests, client } = await setup();
  const chat = channel(CHAT) as unknown as { threads: { create(options: unknown): Promise<unknown> }; sendTyping(): Promise<void>; messages: { react(id: string, emoji: string): Promise<void>; edit(id: string, text: string): Promise<unknown> } };
  await assert.rejects(chat.threads.create({ name: "Jogo de ash" }), /não escreve neste canal/);
  await assert.rejects(chat.sendTyping());
  await assert.rejects(chat.messages.react("700000000000000001", "🔥"));
  assert.deepEqual(requests, []);
  await chat.messages.edit("700000000000000001", "total novo");
  assert.deepEqual(requests, ["PATCH /channels/" + CHAT + "/messages/700000000000000001"]);
  await assert.rejects(client.rest.post("/channels/100000000000000099/messages", { body: { content: "oi" } }), /não escreve/, "canal que não abre fica fechado");
});

test("trava: sem os canais escolhidos ou com o banco fora do ar, o servidor oficial continua quieto", async () => {
  const { sends, requests, guildSettings } = await setup({ configured: false });
  for (const id of [CHAT, GAME, WILDS, NOTICES]) assert.equal(await sends(id), false, id);
  guildSettings.get = async () => Promise.reject(new Error("banco fora do ar"));
  assert.equal(await sends(CHAT), false);
  assert.deepEqual(requests.filter((line) => line.startsWith("POST")), []);
  assert.equal(await sends(LOG), true);
});

test("trava: a resposta liberada vale só para aquele comando, e o .teaser para uma mensagem só", async () => {
  const { quiet, channel, sends, requests } = await setup();
  const reply = (id: string) => channel(CHAT).send({ content: "ok", reply: { messageReference: id, failIfNotExists: false } }).then(() => true, () => false);
  quiet.answer("700000000000000001");
  assert.equal(await reply("700000000000000001"), true);
  assert.equal(await reply("700000000000000002"), false);
  assert.equal(await sends(CHAT), false);
  quiet.passOnce(NEWS);
  assert.equal(await sends(CHAT), false, "o passe é do canal mencionado");
  assert.equal(await sends(NEWS), true);
  assert.equal(await sends(NEWS), false);
  assert.equal(requests.length, 2);
});

test("trava: o .teaser de verdade sai no canal mencionado e em nenhum outro", { skip: Date.now() >= LAUNCH_AT }, async () => {
  const { quiet, client, requests, rooms, config, sends } = await setup();
  const container = { rooms, quiet, permissions: { isOwner: () => true }, config } as unknown as Container;
  const said: unknown[] = [];
  const message = { author: { id: OWNER }, guild: client.guilds.cache.get(OFFICIAL), guildId: OFFICIAL, reply: async (payload: unknown) => void said.push(payload) };
  await teaser.execute({ message: message as never, args: ["<#" + NEWS + ">"], prefix: ".", container });
  assert.deepEqual(requests.filter((line) => line.startsWith("POST")), ["POST /channels/" + NEWS + "/messages"], JSON.stringify(said));
  assert.equal(await sends(NEWS), false);
});

test("comandos: no servidor oficial só valem no canal de jogo, nos de REPLY_CHANNEL_IDS e nos tópicos deles", async () => {
  const { quiet } = await setup();
  for (const id of [GAME, GAME_THREAD, REPLIES, OTHER_CHAT, DM]) assert.equal(await quiet.listens(id), true, id);
  for (const id of [CHAT, CHAT_THREAD, NEWS, WILDS, NOTICES, LOG, ERRORS]) assert.equal(await quiet.listens(id), false, id);
});

test("trava: comando, erro de digitação e .adm de jogador ficam sem resposta na conversa; dono e moderação são respondidos", async () => {
  const { quiet, config, logger } = await setup();
  const ran: string[] = [];
  const make = (name: string) => ({ name, description: "", async execute({ message }: { message: { author: { id: string } } }) { ran.push(name + " " + message.author.id); } });
  const commands = ["jogar", "perfil", "adm", "teaser", "evento"].map(make);
  const container = { quiet, config, logger, permissions: { isOwner: (id: string) => id === OWNER }, trainers: { touch: async () => undefined } };
  const client = { container, commands: { resolve: (name: string) => commands.find((command) => command.name === name), all: () => commands } };
  const replies: unknown[] = [];
  const say = (content: string, id: string, channelId = CHAT) =>
    messageCreate.execute(client as never, { id: "7" + id.slice(1), author: { id, bot: false }, content, inGuild: () => true, guildId: OFFICIAL, channelId, channel: { id: channelId }, member: { permissions: { has: () => id === STAFF } }, reply: async (payload: unknown) => void replies.push(payload), react: async () => void replies.push("reação") } as never);
  for (const text of [".jogar", ".perfil", ".perfl", ".adm", ".teaser", ".evento"]) await say(text, PLAYER);
  for (const text of [".jogar", ".perfil", ".perfl"]) await say(text, OWNER);
  await say(".teaser", STAFF);
  assert.deepEqual([ran, replies], [[], []]);
  await say(".teaser", OWNER);
  await say(".evento", OWNER);
  await say(".adm", STAFF);
  await say(".perfil", PLAYER, GAME);
  assert.deepEqual(ran, ["teaser " + OWNER, "evento " + OWNER, "adm " + STAFF, "perfil " + PLAYER]);
});

test("conversa: no servidor oficial, a mensagem fora do chat-escuro não conta para o jogo", async () => {
  const { quiet, config, logger } = await setup();
  const counted: string[] = [];
  const container = { quiet, config: { ...config, chatChannelIds: [CHAT] }, logger, usage: { record: (key: string) => void counted.push(key) }, trainers: { find: async () => undefined } };
  const say = (channelId: string, parentId?: string) =>
    messageCreate.execute({ container } as never, { id: "1", author: { id: PLAYER, bot: false }, content: "bora pegar um Snorlax", createdTimestamp: 0, inGuild: () => true, guildId: OFFICIAL, channelId, channel: { id: channelId, parentId, isThread: () => Boolean(parentId) }, mentions: { repliedUser: null, users: { some: () => false } } } as never);
  for (const id of [NEWS, GAME, WILDS]) await say(id);
  await say(GAME_THREAD, GAME);
  assert.deepEqual(counted, []);
  await say(CHAT);
  await say(CHAT_THREAD, CHAT);
  assert.deepEqual(counted, ["chat:mensagem", "chat:mensagem"]);
});
