import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import interactionCreate from "../../core/events/interactionCreate.js";
import { openDatabase } from "../../db/client.js";
import { AccessRepository } from "../../db/repositories/AccessRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { AccessList } from "../access/access.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { giftCommand } from "../gifts/command.js";
import { giftsOf, sendGift, takeGift } from "../gifts/gifts.js";
import { announcementCard, refreshAnnouncements, waitlistButton, withTotal } from "./card.js";
import { giftEarlierEntries, giveWaitlistGift, joinWaitlist, LAUNCH_AT, waitlistTotal } from "./waitlist.js";

const ASH = "200000000000000001";
const MISTY = "200000000000000002";
const BROCK = "200000000000000003";
const TESTER = "764259870563631114";
const NOW = LAUNCH_AT - 86_400_000;
const gameData = await GameData.load();

async function setup() {
  const db = await openDatabase("memory:");
  const rooms = new RoomRepository(db);
  const access = new AccessList(new AccessRepository(db), () => false);
  const news: string[] = [];
  const container = { rooms, access, gameData, emojis: new EmojiRegistry(), onWaitlist: (entry: { userId: string }) => news.push(entry.userId) } as unknown as Container;
  return { db, rooms, access, container, news };
}
const user = (id: string) => ({ id, username: "treinador" });

test("waitlist: o botão entra na mesma lista do site, uma vez por pessoa, e quem já estava nela também ganha", async () => {
  const { db, rooms, access, container, news } = await setup();
  await access.join(MISTY, "Misty", "pelo site", NOW);
  await giftEarlierEntries(rooms, access);
  await giftEarlierEntries(rooms, access);
  assert.equal((await giftsOf(rooms, MISTY)).length, 1, "ligar de novo não repete o presente");
  assert.equal(await waitlistTotal(rooms), 1, "os liberados direto pelo dono não contam");
  assert.deepEqual(await joinWaitlist(container, rooms, user(ASH), NOW), { kind: "joined", number: 2 });
  assert.deepEqual(await joinWaitlist(container, rooms, user(ASH), NOW), { kind: "already", number: 2 });
  assert.deepEqual(await joinWaitlist(container, rooms, user(MISTY), NOW), { kind: "already", number: 1 });
  assert.deepEqual(await joinWaitlist(container, rooms, user(TESTER), NOW), { kind: "joined" });
  assert.equal((await access.get(TESTER))?.status, "allowed", "quem já joga não vai para a fila");
  assert.deepEqual(news, [ASH]);
  const restarted = new RoomRepository(db);
  await restarted.prune();
  assert.equal(await waitlistTotal(restarted), 3);
  assert.equal(await takeGift(restarted, ASH + ".hoenn", 1).then((gift) => gift?.money), 3200, "o presente é da pessoa, em qualquer região");
  assert.equal(await takeGift(restarted, ASH, 1), undefined);
  assert.equal(await giveWaitlistGift(restarted, ASH), false, "quem retirou não ganha de novo");
  assert.equal(await waitlistTotal(restarted), 3);
});

test("waitlist: cliques juntos dão um presente só, e no lançamento ela fecha para quem não entrou", async () => {
  const { rooms, container } = await setup();
  const results = await Promise.all([joinWaitlist(container, rooms, user(ASH), NOW), joinWaitlist(container, rooms, user(ASH), NOW)]);
  assert.deepEqual(results.map((result) => result.kind).sort(), ["already", "joined"]);
  assert.equal((await giftsOf(rooms, ASH)).length, 1);
  assert.deepEqual(await joinWaitlist(container, rooms, user(MISTY), LAUNCH_AT), { kind: "closed" });
  assert.deepEqual(await joinWaitlist(container, rooms, user(ASH), LAUNCH_AT), { kind: "already" });
  assert.equal((await giftsOf(rooms, MISTY)).length, 0);
});

test("waitlist: quem está fora do teste fechado consegue clicar, a resposta é só para a pessoa e o total muda na mensagem", { timeout: 30_000 }, async (t) => {
  // com o relógio de mentira, o banco do teste agenda um timer de dias e o processo não termina: aqui ele é um Map
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const boxes = new Map<string, unknown>();
  const config = new Map<string, unknown>();
  const rooms = {
    get: async (kind: string, id: string) => (kind === "config" ? config.get(id) : boxes.get(id)),
    save: async (_kind: string, id: string, data: unknown) => void config.set(id, data),
    count: async () => boxes.size,
    update: async (_kind: string, _ids: string[], change: (current: Map<string, unknown>) => { result: unknown; save: { id: string; data: unknown }[] }) => {
      const { result, save } = change(boxes);
      for (const entry of save) boxes.set(entry.id, entry.data);
      return result;
    },
  };
  const access = { allowed: async () => false, get: async () => undefined, join: async () => ({ row: { number: 1 }, created: true }) };
  const warnings: unknown[] = [];
  const logger = { info() {}, warn: (...args: unknown[]) => warnings.push(args), error: (...args: unknown[]) => warnings.push(args), debug() {} };
  const container = { rooms, access, logger, gameData, emojis: new EmojiRegistry(), config: { discord: { prefix: "." }, site: { url: "https://slidedex.test" } }, trainers: { touch: async () => undefined } } as unknown as Container;
  const url = "https://cdn.discordapp.com/attachments/1/2/trailer.mp4?ex=1&is=2";
  const card = announcementCard({ videoUrl: url, siteUrl: "https://slidedex.test", total: 0 });
  let done: (edit: string) => void;
  const nextEdit = () => {
    const edited = new Promise<string>((resolve) => (done = resolve));
    const keepAlive = setInterval(() => undefined, 1000);
    return edited.finally(() => clearInterval(keepAlive));
  };
  const message = { id: "m", components: card.components, edit: async (payload: unknown) => done(JSON.stringify(payload)) };
  const channel = { isTextBased: () => true, messages: { fetch: async (options: { message: string }) => (assert.equal(options.message, "m"), message) } };
  const client = { channels: { fetch: async (id: string) => (assert.equal(id, "c"), channel) } };
  const replies: { flags: number; text: string }[] = [];
  const click = (id: string) =>
    interactionCreate.execute({ container, buttons: new Map([["waitlist", waitlistButton]]) } as never, {
      customId: "waitlist:entrar", user: user(id), guildId: "g", channelId: "c", client, message, deferred: false, replied: false,
      isChatInputCommand: () => false, isAutocomplete: () => false, isButton: () => true, isModalSubmit: () => false,
      reply: async (payload: { flags: number; components: { toJSON(): unknown }[] }) => void replies.push({ flags: payload.flags, text: JSON.stringify(payload.components.map((component) => component.toJSON())) }),
      update: async () => undefined, deferUpdate: async () => undefined, showModal: async () => undefined,
    } as never);
  const first = nextEdit();
  await click(ASH);
  await click(ASH);
  assert.deepEqual(warnings, []);
  assert.match(replies[0]!.text, /Você está na waitlist.*nº 1.*presente foi guardado/s);
  assert.doesNotMatch(JSON.stringify(card.components) + replies[0]!.text, /3\.200|Poké Ball|Rare Candy/, "o que tem no presente é surpresa até o lançamento");
  assert.match(replies[1]!.text, /já está na waitlist/);
  assert.ok(replies.every((reply) => reply.flags & 64), "só quem clicou vê");
  const edit = await first;
  assert.match(edit, /\*\*1\*\* treinador na waitlist/);
  assert.match(edit, /attachment:\/\/trailer\.mp4/, "o vídeo continua sendo o anexo da mensagem");
  // quem entra pelo site muda o mesmo total, sem ninguém clicar
  t.mock.timers.setTime(NOW + 60_000);
  const second = nextEdit();
  await giveWaitlistGift(container.rooms!, MISTY);
  refreshAnnouncements(client as never, container);
  assert.match(await second, /\*\*2\*\* treinadores na waitlist/);
  assert.deepEqual(warnings, []);
});

test("waitlist: depois do lançamento, o botão do anúncio antigo conta que o jogo abriu e onde está o presente", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: LAUNCH_AT + 2 * 86_400_000 });
  const rooms = { get: async (_kind: string, id: string) => (id === ASH ? { waiting: [], next: 2, once: { waitlist: NOW } } : undefined), update: async () => false };
  const container = { rooms, config: { discord: { prefix: "." } } } as unknown as Container;
  const replies: string[] = [];
  const click = (id: string) => waitlistButton.execute({ user: user(id), channelId: "c", message: { id: "m" }, client: {}, reply: async (payload: { components: { toJSON(): unknown }[] }) => void replies.push(JSON.stringify(payload)) } as never, ["entrar"], container);
  await click(ASH);
  await click(BROCK);
  assert.match(replies[0]!, /já foi lançado.*PC do jogo.*\.cadastro.*\.jogar/s);
  assert.doesNotMatch(replies[0]!, /O lançamento é/);
  assert.match(replies[1]!, /a waitlist fechou/);
});

test("waitlist: trocar o total não mexe no resto da mensagem", () => {
  const before = [{ type: 17, components: [{ type: 10, id: 3, content: "oi" }, { type: 10, id: 777, content: "x" }, { type: 12, items: [{ media: { url: "https://outro.test/attachments/a.png" } }] }] }];
  const [after] = withTotal(before, 1234) as typeof before;
  assert.equal(after!.components[0]!.content, "oi");
  assert.match(after!.components[1]!.content!, /1\.234\*\* treinadores/);
  assert.equal(after!.components[2]!.items![0]!.media.url, "https://outro.test/attachments/a.png");
  assert.equal(before[0]!.components[1]!.content, "x");
});

test(".adm presente: vai para o PC de cada pessoa, com dinheiro, itens e o motivo; o pedido errado não manda nada", async () => {
  const { rooms, container } = await setup();
  const run = (line: string) => giftCommand(container, line.split(" "), ".");
  const sent = await run("<@" + ASH + "> " + MISTY + " 1.000, poke ball x10, rare candy 2, poke ball | Sorteio de **Natal**");
  assert.ok(sent.ok, sent.text);
  for (const id of [ASH, MISTY]) assert.deepEqual(await giftsOf(rooms, id), [{ id: 1, title: "Sorteio de Natal", money: 1000, items: [{ name: "poke-ball", quantity: 11 }, { name: "rare-candy", quantity: 2 }] }]);
  assert.ok((await run(BROCK + " master ball")).ok);
  assert.deepEqual(await giftsOf(rooms, BROCK), [{ id: 1, title: "Presente do SlideDex", items: [{ name: "master-ball", quantity: 1 }] }]);
  for (const wrong of ["", ASH, ASH + " bolo 3", "poke ball 5", ASH + " poke ball 1000", ASH + " 1000000", ASH + " | motivo"]) assert.equal((await run(wrong)).ok, false, wrong);
  assert.equal((await giftsOf(rooms, ASH)).length, 1);
  await sendGift(rooms, ASH, { title: "Outro", items: [] });
  assert.deepEqual((await giftsOf(rooms, ASH)).map((gift) => gift.id), [1, 2]);
});
