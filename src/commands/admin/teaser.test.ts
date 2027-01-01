import assert from "node:assert/strict";
import { test } from "node:test";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { COMMUNITY_ROLE } from "../../modules/waitlist/card.js";
import { giveWaitlistGift, LAUNCH_AT } from "../../modules/waitlist/waitlist.js";
import teaser, { TRAILER } from "./teaser.js";

const OWNER = "764259870563631114";
const NEWS = "100000000000000001";
const CHAT = "100000000000000002";
const VOICE = "100000000000000003";
const LOCKED = "100000000000000004";

async function setup({ role = false, everyone = true } = {}) {
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const sent: { channel: string; json: string; mentions: unknown }[] = [];
  const gone = new Set<string>();
  const make = (id: string, type: ChannelType, allowed: bigint[]) => ({
    id,
    type,
    permissionsFor: () => ({ has: (flag: bigint) => allowed.includes(flag) }),
    messages: { fetch: async (message: string) => (gone.has(message) ? Promise.reject(new Error("Unknown Message")) : { id: message }) },
    send: async (payload: { components: { toJSON(): unknown }[]; allowedMentions: unknown }) => {
      sent.push({ channel: id, json: JSON.stringify(payload.components.map((component) => component.toJSON())), mentions: payload.allowedMentions });
      return { id: "m" + sent.length };
    },
  });
  const all = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, ...(everyone ? [PermissionFlagsBits.MentionEveryone] : [])];
  const channels = new Map([make(NEWS, ChannelType.GuildAnnouncement, all), make(CHAT, ChannelType.GuildText, all), make(VOICE, ChannelType.GuildVoice, all), make(LOCKED, ChannelType.GuildAnnouncement, [PermissionFlagsBits.ViewChannel])].map((channel) => [channel.id, channel]));
  const guild = { id: "g", channels: { cache: channels, fetch: async () => null }, members: { me: {} }, roles: { cache: new Map(role ? [[COMMUNITY_ROLE, { id: COMMUNITY_ROLE, name: "Comunidade", mentionable: false }]] : []) } };
  const container = { rooms, permissions: { isOwner: (id: string) => id === OWNER }, config: { site: { url: "https://slidedex.test" } } } as unknown as Container;
  const run = async (args: string[], author = OWNER): Promise<string> => {
    const replies: string[] = [];
    await teaser.execute({ message: { author: { id: author }, guild, guildId: "g", reply: async (payload: { content: string }) => void replies.push(payload.content) } as never, args, prefix: ".", container });
    return replies.join("\n");
  };
  return { rooms, sent, gone, run };
}

test(".teaser: manda só no canal mencionado, sem marcar ninguém, e o total passa a acompanhar essa mensagem", { skip: Date.now() >= LAUNCH_AT }, async () => {
  const { rooms, sent, run } = await setup();
  await giveWaitlistGift(rooms, "200000000000000001");
  const answer = await run(["<#" + NEWS + ">"]);
  assert.match(answer, /Teaser enviado.*channels\/g\/100000000000000001\/m1/);
  assert.deepEqual(sent.map((entry) => entry.channel), [NEWS]);
  assert.deepEqual(sent[0]!.mentions, { parse: [], roles: [] });
  assert.doesNotMatch(sent[0]!.json, /<@/, "num servidor sem o cargo, ninguém é mencionado");
  assert.ok(sent[0]!.json.includes("https://slidedex.test" + TRAILER));
  assert.match(sent[0]!.json, /\*\*1\*\* treinador na waitlist/);
  assert.deepEqual(await rooms.get("config", "waitlist-anuncios"), [{ channelId: NEWS, messageId: "m1" }]);
});

test(".teaser: sem o canal, com canal errado, sem permissão ou de quem não é dono, nada é enviado", { skip: Date.now() >= LAUNCH_AT }, async () => {
  const { sent, run } = await setup();
  for (const args of [[], [NEWS], ["aqui"], ["#comunicados"], ["<#" + NEWS + ">", "<#" + CHAT + ">"], ["<#" + NEWS + ">", "confirmar", "<#" + CHAT + ">"]]) assert.match(await run(args), /Mencione um canal só/, args.join(" "));
  assert.match(await run(["<#100000000000000009>"]), /Não achei esse canal/);
  assert.match(await run(["<#" + VOICE + ">"]), /canal de texto/);
  assert.match(await run(["<#" + LOCKED + ">"]), /Não mandei nada.*Enviar mensagens/);
  assert.match(await run(["<#" + NEWS + ">"], "200000000000000001"), /Só o dono/);
  assert.equal(sent.length, 0);
});

test(".teaser: repetir no mesmo canal pede confirmação, e apagado o anúncio ele vai de novo", { skip: Date.now() >= LAUNCH_AT }, async () => {
  const { sent, gone, run } = await setup();
  const both = await Promise.all([run(["<#" + CHAT + ">"]), run(["<#" + CHAT + ">"])]);
  assert.equal(both.filter((answer) => /enviado/.test(answer)).length, 1, "o comando dobrado manda um só");
  assert.match(await run(["<#" + CHAT + ">"]), /já está em.*confirmar/s);
  assert.equal(sent.length, 1);
  await run(["<#" + CHAT + ">", "confirmar"]);
  assert.equal(sent.length, 2);
  gone.add("m1").add("m2");
  assert.match(await run(["<#" + CHAT + ">"]), /enviado/);
  assert.equal(sent.length, 3);
});

test(".teaser: no servidor oficial menciona só o cargo Comunidade, antes do cartão; sem permissão para mencionar, não envia", { skip: Date.now() >= LAUNCH_AT }, async () => {
  const { sent, run } = await setup({ role: true });
  assert.match(await run(["<#" + NEWS + ">"]), /enviado.*mencionando \*\*Comunidade/);
  assert.deepEqual(sent[0]!.mentions, { parse: [], roles: [COMMUNITY_ROLE] });
  const [first, card] = JSON.parse(sent[0]!.json) as { type: number; content?: string }[];
  assert.deepEqual([first!.type, first!.content, card!.type], [10, "<@&" + COMMUNITY_ROLE + ">", 17]);
  const closed = await setup({ role: true, everyone: false });
  assert.match(await closed.run(["<#" + NEWS + ">"]), /Não mandei nada.*todos os cargos/);
  assert.equal(closed.sent.length, 0);
});
