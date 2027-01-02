import assert from "node:assert/strict";
import { test } from "node:test";
import { ChannelType, MessageFlags, PermissionFlagsBits, type Client, type Guild } from "discord.js";
import type { Container } from "../../core/container.js";
import { CommandRateLimit, COMMAND_LIMIT, COMMAND_WINDOW_MS } from "../../core/commands/rateLimit.js";
import { commandGate } from "../../core/commands/gate.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { GuildSettingsRepository } from "../../db/repositories/GuildSettingsRepository.js";
import { PlayerThreadRepository } from "../../db/repositories/PlayerThreadRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { AnnounceFeed, isAnnounced } from "./announce.js";
import { channelIdOf, channelSettings } from "./channels.js";
import { Pauses } from "../ops/pause.js";
import { notifyMode } from "./modes.js";
import { deliverScreen, notifyPlayer, REOPENED, retireScreen } from "./notify.js";
import { ensurePlayerThread, GAME_COMMANDS, playElsewhere, pointTo, threadName } from "./threads.js";
import { until } from "../../testing/until.js";

const data = await GameData.load();
const json = (value: unknown) => JSON.stringify(value, (_key, part: unknown) => (part && typeof part === "object" && "toJSON" in part && typeof (part as { toJSON: unknown }).toJSON === "function" ? (part as { toJSON(): unknown }).toJSON() : part));

/** Um tópico de mentira: guarda o que foi mandado, quem entrou, se foi desarquivado e o que foi apagado. */
function fakeThread(id: string, parentId: string, state: { archived?: boolean; locked?: boolean } = {}) {
  const sent: unknown[] = [];
  const deleted: string[] = [];
  const edited: { id: string; payload: unknown }[] = [];
  /** as mensagens do tópico, da mais velha para a mais nova (as do bot e as que o teste põe) */
  const log: { id: string; channelId: string; url: string; createdTimestamp: number; editedTimestamp: number | null; edit: (payload: unknown) => Promise<unknown> }[] = [];
  const members = new Set<string>();
  const thread = {
    id,
    parentId,
    type: ChannelType.PublicThread,
    name: "",
    async setName(name: string) {
      thread.name = name;
    },
    archived: Boolean(state.archived),
    locked: Boolean(state.locked),
    url: "https://discord.com/channels/g1/" + id,
    unarchived: 0,
    sent,
    deleted,
    edited,
    log,
    members: { cache: { has: (userId: string) => members.has(userId) }, add: async (userId: string) => void members.add(userId) },
    memberIds: members,
    isThread: () => true,
    isSendable: () => true,
    isTextBased: () => true,
    async setArchived(archived: boolean) {
      thread.archived = archived;
      thread.unarchived++;
    },
    async send(payload: unknown) {
      sent.push(payload);
      const message = {
        id: id + "-m" + sent.length,
        channelId: id,
        url: thread.url + "/" + sent.length,
        createdTimestamp: Date.now(),
        editedTimestamp: null as number | null,
        delete: async () => undefined,
        async edit(change: unknown) {
          edited.push({ id: message.id, payload: change });
          message.editedTimestamp = Date.now();
          return message;
        },
      };
      log.push(message);
      return message;
    },
    messages: {
      delete: async (messageId: string) => void deleted.push(messageId),
      edit: async (messageId: string, payload: unknown) => void edited.push({ id: messageId, payload }),
      fetch: async () => ({ first: () => log.at(-1) }),
    },
  };
  return thread;
}

type FakeThread = ReturnType<typeof fakeThread>;

/** Um servidor de mentira com canais de texto que criam tópicos (sem mensagem-semente). */
function fakeGuild() {
  const channels = new Map<string, unknown>();
  const created: { parent: string; options: Record<string, unknown> }[] = [];
  let count = 0;
  const textChannel = (id: string) => {
    const channel = {
      id,
      type: ChannelType.GuildText,
      parentId: "categoria",
      isThread: () => false,
      isSendable: () => true,
      isTextBased: () => true,
      threads: {
        async create(options: Record<string, unknown>) {
          created.push({ parent: id, options });
          const thread = fakeThread("t" + ++count, id);
          thread.name = String(options.name);
          channels.set(thread.id, thread);
          return thread;
        },
      },
      sent: [] as unknown[],
      async send(payload: unknown) {
        channel.sent.push(payload);
        return { id: id + "-m" + channel.sent.length, channelId: id };
      },
    };
    channels.set(id, channel);
    return channel;
  };
  const guild = {
    id: "g1",
    client: undefined as unknown as Client,
    channels: { cache: { get: (id: string) => channels.get(id) }, fetch: async (id: string) => channels.get(id) ?? null },
    members: { me: { id: "bot" }, cache: { get: () => undefined, has: (id: string) => id === "u1" }, fetch: async (id: string) => (id === "u1" ? { displayName: "Leaf ✨", user: { username: "leaf_01" } } : undefined) },
  };
  const client = { channels: { fetch: async (id: string) => channels.get(id) ?? null }, guilds: { cache: { get: (id: string) => (id === "g1" ? guild : undefined) } }, users: { fetch: async () => undefined } } as unknown as Client;
  guild.client = client;
  return { guild: guild as unknown as Guild & { client: Client }, client, channels, created, textChannel, thread: (id: string) => channels.get(id) as FakeThread };
}

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data,
    text: await Translations.load(),
    sprites: await SpriteRepository.load(),
    trainers,
    pokemon,
    bag,
    game,
    battles: new BattleRepository(db),
    campaigns: new CampaignRepository(db),
    guildSettings: new GuildSettingsRepository(db),
    playerThreads: new PlayerThreadRepository(db),
    emojis: new EmojiRegistry(),
    permissions: { isOwner: () => false },
    logger: { warn: () => undefined, info: () => undefined },
    config: { discord: { prefix: "." }, site: { url: "https://slidedex.site" } },
  } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  return { container };
}

test("limite de ritmo: até 5 comandos em 10 s por pessoa, um aviso por janela, e cada pessoa tem o seu", () => {
  const limit = new CommandRateLimit();
  const now = 1_000_000;
  for (let index = 0; index < COMMAND_LIMIT; index++) assert.deepEqual(limit.take("a", now + index), { ok: true });
  const blocked = limit.take("a", now + 10);
  assert.equal(blocked.ok, false);
  assert.ok(!blocked.ok && blocked.warn, "o primeiro bloqueio avisa");
  const again = limit.take("a", now + 20);
  assert.ok(!again.ok && !again.warn, "o segundo bloqueio não avisa de novo");
  assert.deepEqual(limit.take("b", now + 20), { ok: true }, "outra pessoa não é afetada");
  assert.deepEqual(limit.take("a", now + COMMAND_WINDOW_MS + 5), { ok: true }, "passou a janela: volta a valer");
});

test("canal de jogo: comando de jogo fora dele recebe Jogue em #canal; tópico do canal, jogar e comandos de conversa valem", async () => {
  const settings = { gameChannelId: "G" as string | null };
  const container = { config: { discord: { prefix: "." } }, guildSettings: { get: async () => settings } } as unknown as Container;
  const plain = (id: string) => ({ id, isThread: () => false });
  const thread = (parentId: string) => ({ id: "t", parentId, isThread: () => true });
  assert.equal(await playElsewhere(container, "equipe", "g1", plain("geral")), "G");
  assert.equal(await playElsewhere(container, "equipe", "g1", plain("G")), undefined);
  assert.equal(await playElsewhere(container, "batalha", "g1", thread("G")), undefined, "no tópico de jogo vale");
  assert.equal(await playElsewhere(container, "batalha", "g1", thread("geral")), "G", "tópico de outro canal não vale");
  assert.equal(await playElsewhere(container, "jogar", "g1", plain("geral")), undefined, "o jogar leva para o tópico de qualquer canal");
  assert.equal(await playElsewhere(container, "perfil", "g1", plain("geral")), undefined, "comando de conversa vale em qualquer canal");
  assert.ok(GAME_COMMANDS.has("mochila") && !GAME_COMMANDS.has("ranking"));
  const gate = await commandGate(container, { userId: "gate-1", command: "mochila", guildId: "g1", channel: plain("geral") });
  assert.ok(!gate.ok && gate.kind === "elsewhere" && /Jogue em <#G>/.test(gate.text));
  settings.gameChannelId = null;
  assert.deepEqual(await commandGate(container, { userId: "gate-2", command: "mochila", guildId: "g1", channel: plain("geral") }), { ok: true }, "sem canal de jogo, vale em qualquer canal");
});

test("canal de jogo no servidor oficial: todo comando de quem joga só vale nele; os dos donos e da moderação valem em qualquer canal", async () => {
  const settings = { gameChannelId: "G" as string | null };
  const container = { config: { discord: { prefix: ".", guildId: "g1" }, replyChannelIds: ["R"] }, guildSettings: { get: async () => settings } } as unknown as Container;
  const plain = (id: string) => ({ id, isThread: () => false });
  for (const command of ["jogar", "equipe", "perfil", "ranking", "ajuda", "oak"]) {
    assert.equal(await playElsewhere(container, command, "g1", plain("geral")), "G", command);
    for (const channel of [plain("G"), plain("R"), { id: "t", parentId: "G", isThread: () => true }]) assert.equal(await playElsewhere(container, command, "g1", channel), undefined, command);
    assert.equal(await playElsewhere(container, command, null, plain("dm")), undefined, "na DM vale");
  }
  for (const command of ["adm", "teaser", "evento"]) assert.equal(await playElsewhere(container, command, "g1", plain("geral")), undefined, command);
});

test("tópico de jogo: nasce sem mensagem-semente, é reaproveitado, desarquivado e refeito se trancado ou se o canal de jogo mudar", async () => {
  const { container } = await setup();
  const fake = fakeGuild();
  const geral = fake.textChannel("geral");
  fake.textChannel("jogo");
  const user = { id: "u1", username: "leaf_01" };
  const first = await ensurePlayerThread(container, fake.guild, user, geral);
  assert.ok(first?.created && !first.configured, "sem canal de jogo: nasce no canal do comando");
  assert.deepEqual(fake.created[0], { parent: "geral", options: { name: "Jogo de leaf_01", type: ChannelType.PublicThread, autoArchiveDuration: 1440, reason: "Tópico de jogo do SlideDex" } });
  assert.ok(!("startMessage" in fake.created[0]!.options), "sem mensagem-semente");
  assert.ok(fake.thread(first.thread.id).memberIds.has("u1"), "o jogador entra no tópico");
  assert.equal((await container.playerThreads!.get("g1", "u1"))?.threadId, first.thread.id);
  // de dentro do próprio tópico: o mesmo
  const same = await ensurePlayerThread(container, fake.guild, user, fake.thread(first.thread.id));
  assert.equal(same?.thread.id, first.thread.id);
  assert.equal(same?.created, false);
  // o tópico de antes, com o nome de exibição, passa a ter o username; o nome que a moderação pôs fica
  fake.thread(first.thread.id).name = "Jogo de Leaf ✨";
  await ensurePlayerThread(container, fake.guild, user, geral);
  assert.equal(fake.thread(first.thread.id).name, "Jogo de leaf_01");
  fake.thread(first.thread.id).name = "Sala da Leaf";
  await ensurePlayerThread(container, fake.guild, user, geral);
  assert.equal(fake.thread(first.thread.id).name, "Sala da Leaf");
  // arquivado pelo Discord: desarquiva
  fake.thread(first.thread.id).archived = true;
  const back = await ensurePlayerThread(container, fake.guild, user, geral);
  assert.equal(back?.thread.id, first.thread.id);
  assert.equal(fake.thread(first.thread.id).unarchived, 1);
  // trancado: um tópico novo
  fake.thread(first.thread.id).locked = true;
  const fresh = await ensurePlayerThread(container, fake.guild, user, geral);
  assert.ok(fresh?.created && fresh.thread.id !== first.thread.id);
  // o servidor escolheu o canal de jogo: o próximo nasce lá, de qualquer canal
  await container.guildSettings.update("g1", { gameChannelId: "jogo" });
  const moved = await ensurePlayerThread(container, fake.guild, user, geral);
  assert.ok(moved?.created && moved.configured);
  assert.equal(fake.created.at(-1)!.parent, "jogo");
  assert.equal(threadName("x".repeat(200)).length, 100);
});

test("jogar: a tela vai para o tópico do jogador, uma tela só (a anterior é apagada) e de dentro do tópico responde ali", async () => {
  const { container } = await setup();
  const { openGame } = await import("../../commands/game/play.js");
  const { chooseEdition } = await import("../../commands/game/edition.js");
  await chooseEdition(container, { id: "u1", username: "leaf" }, "firered");
  const fake = fakeGuild();
  const geral = fake.textChannel("geral");
  const replies: unknown[] = [];
  const request = (channel: unknown, replyHere?: (payload: unknown) => Promise<unknown>) => ({ client: fake.client, userId: "u1", username: "leaf", guild: fake.guild, guildId: "g1", channel, ...(replyHere ? { replyHere } : {}) }) as never;
  const first = await openGame(container, request(geral, async (payload) => (replies.push(payload), { id: "r1", channelId: "geral" })));
  assert.ok(!("error" in first) && first.moved && first.created, "de outro canal: a tela vai para o tópico novo");
  assert.equal(replies.length, 0, "nada da tela no canal da conversa");
  const thread = fake.thread(first.threadId!);
  assert.equal(thread.sent.length, 1);
  assert.match(json(thread.sent[0]), /Seu quarto/);
  const saved = await container.campaigns.get("u1");
  assert.equal(saved?.channelId, thread.id);
  // de dentro do tópico: responde à mensagem e a tela anterior some
  const inside = await openGame(container, request(thread, async (payload) => (replies.push(payload), { id: "r2", channelId: thread.id })));
  assert.ok(!("error" in inside) && !inside.moved && !inside.created);
  assert.equal(replies.length, 1);
  assert.deepEqual(thread.deleted, [saved!.messageId], "a tela de antes foi apagada");
  assert.equal((await container.campaigns.get("u1"))?.messageId, "r2");
});

test("uma tela só: sem poder apagar, a tela antiga vira o aviso de que foi aberta de novo, sem botões", async () => {
  const thread = fakeThread("t9", "geral");
  thread.messages.delete = async () => {
    throw new Error("sem permissão");
  };
  const client = { channels: { fetch: async () => thread } } as unknown as Client;
  assert.equal(await retireScreen(client, { channelId: "t9", messageId: "velha" }, "nova"), "edited");
  assert.equal(thread.edited[0]!.id, "velha");
  const payload = json(thread.edited[0]!.payload);
  assert.ok(payload.includes(REOPENED));
  assert.doesNotMatch(payload, /"type":2/, "sem botões");
  assert.equal(await retireScreen(client, { channelId: "t9", messageId: "nova" }, "nova"), "none", "a própria tela nova não some");
});

test("avisos do jogo marcam o jogador numa mensagem nova; o que ele mesmo pediu atualiza a tela no lugar", async () => {
  const { container } = await setup();
  const { openGame } = await import("../../commands/game/play.js");
  const { openSession } = await import("../campaign/service.js");
  const fake = fakeGuild();
  const geral = fake.textChannel("geral");
  const opened = await openGame(container, { client: fake.client, userId: "u1", username: "leaf", guild: fake.guild, guildId: "g1", channel: geral } as never);
  assert.ok(!("error" in opened));
  const thread = fake.thread(opened.threadId!);
  const screen = thread.log[0]!;
  const session = async () => {
    const result = await openSession(container, "u1", "leaf", "g1", fake.guild);
    assert.ok(!("error" in result));
    return result;
  };
  const deliver = async (line: string, ping: boolean) => deliverScreen(fake.client, await session(), { guildId: "g1" }, { line }, ping);
  // pedido do site: a mesma mensagem muda, nada novo e ninguém marcado
  assert.ok(await deliver("🧭 A viagem continuou pelo site.", false));
  assert.equal(thread.sent.length, 1, "nenhuma mensagem nova");
  assert.deepEqual(thread.edited.map((entry) => entry.id), [screen.id]);
  assert.equal((await container.campaigns.get("u1"))?.messageId, screen.id);
  // um aviso do jogo (a parada, a chegada), mesmo com o jogador por perto: mensagem nova marcando ele, e a velha some
  assert.ok(await deliver("🌿 Um Rattata selvagem apareceu!", true));
  assert.equal(thread.sent.length, 2);
  assert.match(json(thread.sent[1]), /<@u1> 🌿 Um Rattata selvagem apareceu!/);
  assert.deepEqual(thread.deleted, [screen.id]);
  assert.ok(await deliver("🏁 Chegou em Pewter City!", true));
  assert.equal(thread.sent.length, 3);
  assert.match(json(thread.sent[2]), /<@u1> 🏁 Chegou em Pewter City!/);
  // alguém escreveu depois da tela: a tela nova desce para o fim (sem marcar, foi o próprio jogador que pediu)
  thread.log.push({ ...thread.log[1]!, id: "conversa", edit: async () => undefined });
  assert.ok(await deliver("🧹 Fila de destinos limpa pelo site.", false));
  assert.equal(thread.sent.length, 4);
  assert.doesNotMatch(json(thread.sent[3]), /<@u1>/);
  // com DM: longe do jogo, a tela muda no lugar e o aviso vai na DM com o link
  const dms: string[] = [];
  (fake.client as unknown as { users: unknown }).users = { fetch: async () => ({ send: async (payload: { content: string }) => void dms.push(payload.content) }) };
  const dm = await session();
  dm.state.options = { ...dm.state.options, notify: "dm" };
  const edits = thread.edited.length;
  assert.ok(await deliverScreen(fake.client, dm, { guildId: "g1" }, { line: "❗ Um treinador viu você!" }, true));
  assert.equal(thread.sent.length, 4);
  assert.equal(thread.edited.length, edits + 1);
  assert.match(dms[0]!, /Um treinador viu você!\nhttps:\/\/discord\.com\/channels\/g1\//);
});

test("avisos do jogador: no tópico marcando, por DM com o link ou desligados", async () => {
  const { container } = await setup();
  const fake = fakeGuild();
  const thread = fakeThread("t1", "jogo");
  fake.channels.set("t1", thread);
  await container.playerThreads!.set("g1", "u1", "t1", "jogo");
  const dms: string[] = [];
  (fake.client as unknown as { users: unknown }).users = { fetch: async () => ({ send: async (payload: { content: string }) => void dms.push(payload.content) }) };
  assert.equal(notifyMode({}), "thread");
  assert.ok(await notifyPlayer(fake.client, container, {}, { guildId: "g1" }, "u1", "⏰ Sua viagem está parada."));
  assert.match(json(thread.sent[0]), /<@u1> ⏰ Sua viagem está parada\./);
  assert.ok(await notifyPlayer(fake.client, container, { options: { notify: "dm" } }, { guildId: "g1" }, "u1", "⏰ Sua viagem está parada."));
  assert.equal(thread.sent.length, 1, "com DM, nada no tópico");
  assert.match(dms[0]!, /Sua viagem está parada\.\nhttps:\/\/discord\.com\/channels\/g1\/t1/);
  assert.equal(await notifyPlayer(fake.client, container, { options: { notify: "off" } }, { guildId: "g1" }, "u1", "⏰"), false);
  assert.equal(thread.sent.length + dms.length, 2, "desligado: nada");
});

test("jogue em #canal e o aviso do tópico somem depois de alguns segundos (com o comando, se o bot pode apagar)", async () => {
  const removed: string[] = [];
  const message = {
    channel: { permissionsFor: () => ({ has: (flag: bigint) => flag === PermissionFlagsBits.ManageMessages }) },
    guild: { members: { me: {} } },
    delete: async () => void removed.push("comando"),
    reply: async (options: { content: string; flags: number }) => {
      assert.equal(options.flags, MessageFlags.SuppressNotifications);
      return { delete: async () => void removed.push("resposta") };
    },
  };
  await pointTo(message as never, "🎮 Jogue em <#G>", 5);
  await until(() => removed.length >= 2);
  assert.deepEqual(removed.sort(), ["comando", "resposta"]);
});

test(".adm canais: escolhe o canal de jogo, o de aparições e o de avisos, e desliga", async () => {
  const { container } = await setup();
  const fake = fakeGuild();
  fake.textChannel("123456789012345678");
  fake.channels.set("223456789012345678", { id: "223456789012345678", type: ChannelType.GuildVoice });
  const guild = fake.guild as unknown as Guild;
  (guild.channels.cache.get("123456789012345678") as { permissionsFor?: unknown }).permissionsFor = () => ({ has: (flag: bigint) => flag !== PermissionFlagsBits.CreatePublicThreads });
  assert.equal(channelIdOf("<#123456789012345678>", "aqui"), "123456789012345678");
  assert.equal(channelIdOf("aqui", "999"), "999");
  const set = await channelSettings(container, guild, "here", ["jogo", "<#123456789012345678>"]);
  assert.ok(set.ok);
  assert.match(set.text, /Falta ao bot neste canal: \*\*Criar tópicos públicos\*\*/);
  assert.equal((await container.guildSettings.get("g1")).gameChannelId, "123456789012345678");
  assert.equal((await channelSettings(container, guild, "here", ["jogo", "<#223456789012345678>"])).ok, false, "canal de voz não serve");
  assert.ok((await channelSettings(container, guild, "here", ["aparicoes", "123456789012345678"])).ok);
  assert.deepEqual((await container.guildSettings.get("g1")).spawnChannelIds, ["123456789012345678"]);
  assert.ok((await channelSettings(container, guild, "123456789012345678", ["avisos", "aqui"])).ok);
  const summary = await channelSettings(container, guild, "here", []);
  assert.match(summary.text, /Jogo:\*\* <#123456789012345678>/);
  assert.match(summary.text, /Aparições:\*\* <#123456789012345678>/);
  assert.ok((await channelSettings(container, guild, "here", ["jogo", "off"])).ok);
  assert.equal((await container.guildSettings.get("g1")).gameChannelId, null);
  assert.equal((await container.guildSettings.get("g1")).announceChannelId, "123456789012345678", "desligar um não mexe nos outros");
});

test("canal de avisos: captura rara, shiny, insígnia e campeão saem juntos num cartão, só no servidor do jogador e sem marcar", async () => {
  const mon = (species: number, shiny = false) => ({ species, shiny, level: 30, nickname: null, metLocation: "Route 1" }) as never;
  assert.equal(isAnnounced({ kind: "caught", userId: "u1", pokemon: mon(16) }), false, "Pidgey comum não");
  assert.equal(isAnnounced({ kind: "caught", userId: "u1", pokemon: mon(16, true) }), true);
  assert.equal(isAnnounced({ kind: "caught", userId: "u1", pokemon: mon(150) }), true, "lendário");
  assert.equal(isAnnounced({ kind: "achievement", userId: "u1", title: "x", emoji: "🏅" }), false);
  const fake = fakeGuild();
  const sent: { components: unknown[]; allowedMentions: unknown }[] = [];
  fake.channels.set("avisos", { isSendable: () => true, send: async (payload: { components: unknown[]; allowedMentions: unknown }) => void sent.push(payload) });
  const container = { gameData: data, emojis: new EmojiRegistry(), logger: { warn: () => undefined }, guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "avisos" }] } } as unknown as Container;
  const feed = new AnnounceFeed(fake.client, container, 60_000);
  feed.push({ kind: "badge", userId: "u1", badge: 1 }, { label: "Ver Brock", path: "/npcs/TRAINER_LEADER_BROCK" });
  feed.push({ kind: "hall-of-fame", userId: "u1", species: [6], count: 1 });
  feed.push({ kind: "badge", userId: "u2", badge: 2 });
  feed.push({ kind: "caught", userId: "u1", pokemon: mon(16) });
  assert.equal(await feed.flush(), 1);
  assert.equal(sent.length, 1, "um cartão só");
  const body = json(sent[0]!.components);
  assert.match(body, /Acontecendo no jogo/);
  assert.match(body, /<@u1> venceu .*Boulder Badge/);
  assert.match(body, /Boulder Badge.*Ver Brock.*https:\/\/slidedex\.site\/npcs\/TRAINER_LEADER_BROCK/);
  assert.match(body, /Hall da Fama/);
  assert.doesNotMatch(body, /<@u2>/, "quem não está no servidor fica de fora");
  assert.deepEqual(sent[0]!.allowedMentions, { parse: [] });
  assert.equal(await feed.flush(), 0, "nada novo, nada sai");
  const pauses = new Pauses();
  Object.assign(container, { pauses });
  await pauses.pause("avisos", { by: "dono", at: Date.now() });
  feed.push({ kind: "badge", userId: "u1", badge: 1 });
  assert.equal(await feed.flush(), 0, "com os avisos pausados, nada sai");
  await pauses.resume("avisos");
  assert.equal(await feed.flush(), 0, "e o que passou não sai atrasado");
  feed.push({ kind: "badge", userId: "u1", badge: 3 });
  assert.equal(await feed.flush(), 1);
});

test("o .jogar fora do tópico abre a tela lá marcando o jogador (o Discord avisa); dentro do tópico, sem marcar", async () => {
  const { container } = await setup();
  const { openGame } = await import("../../commands/game/play.js");
  const fake = fakeGuild();
  const geral = fake.textChannel("geral");
  const opened = await openGame(container, { client: fake.client, userId: "u1", username: "leaf", guild: fake.guild, guildId: "g1", channel: geral } as never);
  assert.ok(!("error" in opened) && opened.created);
  const thread = fake.thread(opened.threadId!);
  assert.match(json(thread.sent[0]), /<@u1>/);
  assert.match(json(thread.sent[0]), /"allowedMentions":\{"users":\["u1"\]\}/);
  const again = await openGame(container, { client: fake.client, userId: "u1", username: "leaf", guild: fake.guild, guildId: "g1", channel: thread } as never);
  assert.ok(!("error" in again) && !again.moved);
  assert.doesNotMatch(json(thread.sent.at(-1)), /<@u1>/);
});
