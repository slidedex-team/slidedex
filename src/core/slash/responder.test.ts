import assert from "node:assert/strict";
import { test } from "node:test";
import { MessageFlags } from "discord.js";
import { noticeCard, errorNotice } from "../../modules/ui/v2.js";
import { personal, publicly, SlashResponder, slashMessage } from "./responder.js";
import { until } from "../../testing/until.js";

type Call = { method: string; options?: Record<string, unknown> };

function fakeInteraction() {
  const calls: Call[] = [];
  let next = 1;
  const message = () => ({ id: "m" + next++, channelId: "c1", edit: async () => "canal" });
  const interaction = {
    calls,
    deferReply: async (options: Record<string, unknown>) => void calls.push({ method: "deferReply", options }),
    reply: async (options: Record<string, unknown>) => (calls.push({ method: "reply", options }), { resource: { message: message() } }),
    editReply: async (options: Record<string, unknown>) => (calls.push({ method: "editReply", options }), message()),
    followUp: async (options: Record<string, unknown>) => (calls.push({ method: "followUp", options }), message()),
    deleteReply: async (id?: string) => void calls.push({ method: "deleteReply", options: { id } }),
    fetchReply: async () => message(),
  };
  return interaction;
}

const ephemeralOf = (call: Call | undefined) => Boolean(Number(call?.options?.flags ?? 0) & MessageFlags.Ephemeral);

test("responder: comando pessoal responde efêmero e mantém o Components V2", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "personal");
  await responder.send(noticeCard("oi"));
  const [call] = interaction.calls;
  assert.equal(call?.method, "reply");
  assert.ok(ephemeralOf(call));
  assert.ok(Number(call?.options?.flags) & MessageFlags.IsComponentsV2);
  await responder.send("segunda");
  assert.equal(interaction.calls[1]?.method, "followUp");
  assert.ok(ephemeralOf(interaction.calls[1]));
});

test("responder: comando público (o /jogar) manda a tela no canal e o aviso de texto só para quem usou", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "public");
  await responder.send(errorNotice("Você está numa batalha."));
  assert.ok(ephemeralOf(interaction.calls[0]), "aviso de texto efêmero");
  const screen = fakeInteraction();
  await new SlashResponder(screen as never, "public").send(noticeCard("tela"));
  assert.ok(!ephemeralOf(screen.calls[0]), "a tela fica no canal");
  const marked = fakeInteraction();
  await new SlashResponder(marked as never, "public").send(personal(noticeCard("só seu")));
  assert.ok(ephemeralOf(marked.calls[0]), "personal() vale mais que o comando");
});

test("responder: depois do deferReply, a resposta edita a reserva (sem a flag de efêmero, que não muda na edição)", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "personal");
  await responder.defer();
  assert.deepEqual(interaction.calls[0], { method: "deferReply", options: { flags: MessageFlags.Ephemeral } });
  await responder.send(noticeCard("pronto"));
  const edit = interaction.calls[1];
  assert.equal(edit?.method, "editReply");
  assert.equal(Number(edit?.options?.flags), MessageFlags.IsComponentsV2);
});

test("responder: reservou pessoal e a resposta é pública: a reserva sai e vem um followUp no canal", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "personal");
  await responder.defer();
  await responder.send(publicly(noticeCard("para todos")));
  assert.deepEqual(interaction.calls.map((call) => call.method), ["deferReply", "deleteReply", "followUp"]);
  assert.ok(!ephemeralOf(interaction.calls[2]));
  const visibility = Object.getOwnPropertySymbols(interaction.calls[2]?.options ?? {});
  assert.equal(visibility.length, 0, "a marca não vai para o Discord");
});

test("responder: reserva sozinho depois do tempo e acaba a reserva se o handler não respondeu", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "public");
  let auto = 0;
  responder.autoDefer(5, () => auto++);
  await until(() => auto >= 1 && interaction.calls.length >= 1);
  assert.equal(auto, 1);
  assert.deepEqual(interaction.calls[0], { method: "deferReply", options: {} });
  await responder.finish();
  assert.equal(interaction.calls.at(-1)?.method, "deleteReply");
});

test("responder: sem resposta e sem reserva, fecha com um aviso só para quem usou", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "personal");
  await responder.finish();
  assert.equal(interaction.calls[0]?.method, "reply");
  assert.ok(ephemeralOf(interaction.calls[0]));
  await responder.finish();
  assert.equal(interaction.calls.length, 1);
});

test("responder: a mensagem efêmera se edita pelo webhook da interação", async () => {
  const interaction = fakeInteraction();
  const responder = new SlashResponder(interaction as never, "personal");
  const sent = await responder.send(noticeCard("evolução"));
  await sent.edit({ content: "parado" });
  const edit = interaction.calls.at(-1);
  assert.equal(edit?.method, "editReply");
  assert.equal(edit?.options?.message, sent.id);
  const pub = fakeInteraction();
  const screen = await new SlashResponder(pub as never, "public").send(noticeCard("tela"));
  assert.equal(await screen.edit({}), "canal" as never, "a pública continua com o edit do canal");
});

test("adaptador: o message do comando com ponto vem da interação, com as menções dos args", async () => {
  const interaction = fakeInteraction();
  const user = { id: "100000000000000002", username: "misty" };
  const users = { fetch: async (id: string) => (id === user.id ? user : Promise.reject(new Error("não existe"))) };
  const fake = Object.assign({}, interaction, {
    id: "i1",
    user: { id: "100000000000000001", username: "ash" },
    member: null,
    guild: null,
    guildId: "g1",
    channel: null,
    channelId: "c1",
    createdTimestamp: 1,
    createdAt: new Date(1),
    client: { users, channels: { cache: new Map(), fetch: async () => null } },
  });
  const responder = new SlashResponder(interaction as never, "personal");
  const message = await slashMessage(fake as never, responder, ["<@" + user.id + ">", "dois nomes"], ".", "perfil");
  assert.equal(message.author.id, "100000000000000001");
  assert.equal(message.guildId, "g1");
  assert.equal(message.mentions.users.first()?.username, "misty");
  assert.equal(message.content, ".perfil <@" + user.id + "> \"dois nomes\"");
  assert.ok(message.inGuild());
  await message.reply(noticeCard("ok"));
  assert.equal(interaction.calls[0]?.method, "reply");
  assert.ok(ephemeralOf(interaction.calls[0]));
});
