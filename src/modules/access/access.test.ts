import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { commandGate } from "../../core/commands/gate.js";
import interactionCreate from "../../core/events/interactionCreate.js";
import messageCreate from "../../core/events/messageCreate.js";
import { closeDatabase, openDatabase } from "../../db/client.js";
import { AccessRepository } from "../../db/repositories/AccessRepository.js";
import { compareSnapshots, exportSnapshot, importSnapshot } from "../../db/transfer.js";
import { AccessList, cleanText, inviteLink } from "./access.js";
import { accessCommand, idsOf, isAccessAction, plainQuote } from "./commands.js";
import { Permissions } from "../permissions/Permissions.js";
import { WaitlistNews } from "./news.js";

const OWNER = "100000000000000001";
const TESTER = "764259870563631114";
const STRANGER = "200000000000000002";
const OTHER = "200000000000000003";
const NOW = 1_797_000_000_000;

async function setup() {
  const repository = new AccessRepository(await openDatabase("memory:"));
  const isOwner = (id: string) => id === OWNER;
  const access = new AccessList(repository, isOwner);
  const logs: string[] = [];
  const container = {
    access,
    permissions: { isOwner },
    config: { discord: { prefix: "." }, site: { url: "https://slidedex.test/" } },
    logger: { info: (line: string) => logs.push(line), warn() {}, error() {}, debug() {} },
    trainers: { touch: async () => undefined },
  } as unknown as Container;
  return { repository, access, container, logs, isOwner };
}

test("teste fechado: a migração libera os 7 ids do começo, o dono sempre passa e o resto fica de fora", async () => {
  const { access } = await setup();
  assert.equal((await access.list("allowed")).length, 7);
  assert.equal(await access.allowed(TESTER), true);
  assert.equal(await access.allowed("532970259422904340"), true);
  assert.equal(await access.allowed(OWNER), true, "o dono do bot nem precisa estar na tabela");
  assert.equal(await access.allowed(STRANGER), false);
});

test("teste fechado: a waitlist numera cada um uma vez, e a decisão do dono sobrevive ao reinício", async () => {
  const { access, repository, isOwner } = await setup();
  let changes = 0;
  access.onChange = () => changes++;
  const first = await access.join(STRANGER, "Ash\n\u202e", "  quero   testar\n\n@everyone ", NOW);
  assert.deepEqual([first.created, first.row.number, first.row.name, first.row.reason], [true, 1, "Ash", "quero testar @everyone"]);
  assert.equal((await access.join(OTHER, "Misty", "", NOW)).row.number, 2);
  const again = await access.join(STRANGER, "Outro", "de novo", NOW);
  assert.deepEqual([again.created, again.row.number, again.row.name], [false, 1, "Ash"], "o segundo pedido não muda nada");
  assert.equal((await access.join(TESTER, "x", "", NOW)).row.status, "allowed", "quem já está liberado não vai para a fila");
  assert.equal(changes, 2);
  await access.decide(STRANGER, "allowed", OWNER, NOW);
  assert.equal(await access.allowed(STRANGER), true);
  await access.decide(TESTER, "removed", OWNER, NOW);

  const restarted = new AccessList(repository, isOwner);
  assert.equal(await restarted.allowed(STRANGER), true);
  assert.equal(await restarted.allowed(TESTER), false, "quem perdeu o acesso não volta com o reinício");
  assert.equal((await restarted.get(STRANGER))?.number, 1, "a inscrição continua na linha de quem foi convocado");
  assert.equal(cleanText("a".repeat(500), 200).length, 200);
  assert.equal(cleanText({ x: 1 }, 200), "");
});

test("teste fechado: sem estar na lista nenhum comando passa, nem o .adm; se o banco falha, ninguém passa", async () => {
  const { container, access } = await setup();
  const gate = (userId: string, command: string) => commandGate(container, { userId, command, guildId: null, channel: { id: "c" } } as never, NOW);
  for (const command of ["cadastro", "jogar", "adm", "ajuda"]) {
    const result = await gate(STRANGER, command);
    assert.ok(!result.ok && result.kind === "closed" && /teste fechado.*https:\/\/slidedex\.test para/.test(result.text), command);
  }
  await access.join(OTHER, "Misty", "", NOW);
  const waiting = await gate(OTHER, "jogar");
  assert.ok(!waiting.ok && /inscrição nº 1/.test(waiting.text));
  const broken = { ...container, access: new AccessList({ all: async () => Promise.reject(new Error("banco fora")) } as never, (id) => id === OWNER) } as Container;
  const failed = await commandGate(broken, { userId: TESTER, command: "jogar", guildId: null, channel: { id: "c" } } as never, NOW + 60_000);
  assert.ok(!failed.ok && failed.kind === "closed" && /Não consegui conferir/.test(failed.text));
});

test("teste fechado: a mensagem com comando não roda, a conversa não conta e o botão só responde para quem clicou", async () => {
  const { container } = await setup();
  const ran: string[] = [];
  const recorded: string[] = [];
  Object.assign(container, { usage: { record: (key: string) => recorded.push(key) } });
  const command = { name: "cadastro", execute: async () => void ran.push("cadastro") };
  const client = { container, commands: { resolve: (name: string) => (name === "cadastro" ? command : undefined), all: () => [command] }, buttons: new Map([["jg", { execute: async () => void ran.push("botao") }]]) };
  const replies: unknown[] = [];
  const say = (content: string, id = STRANGER) =>
    messageCreate.execute(client as never, { author: { id, bot: false }, content, inGuild: () => true, guildId: "g", channel: { id: "c" }, reply: async (payload: unknown) => void replies.push(payload), react: async () => undefined } as never);
  await say(".cadastro");
  assert.deepEqual(ran, []);
  assert.match(JSON.stringify(replies), /teste fechado/);
  await say("oi gente, tudo bem?");
  await say(".cadastru");
  assert.equal(replies.length, 1, "conversa e comando errado de quem está de fora não têm resposta");
  assert.deepEqual(recorded, []);
  const clicked: { flags?: number }[] = [];
  const click = { customId: "jg:x", user: { id: STRANGER }, guildId: "g", message: { id: "m" }, isChatInputCommand: () => false, isAutocomplete: () => false, isButton: () => true, isModalSubmit: () => false, reply: async (payload: { flags?: number }) => void clicked.push(payload) };
  await interactionCreate.execute(client as never, click as never);
  assert.deepEqual(ran, []);
  assert.match(JSON.stringify(clicked), /teste fechado/);
});

test(".adm permitir, remover, recusar, fila, situacao e acesso: só o dono, vários ids de uma vez, com aviso na DM", async () => {
  const { container, access, logs } = await setup();
  const dms: [string, string][] = [];
  const client = { users: { fetch: async (id: string) => ({ send: async ({ content }: { content: string }) => (id === OTHER ? Promise.reject(new Error("DM fechada")) : (dms.push([id, content]), {})) }) } };
  const run = (line: string, author = OWNER) => accessCommand(container, { author: { id: author }, client } as never, line.split(" "), NOW);
  assert.equal((await run("permitir " + STRANGER, TESTER)).ok, false, "quem está liberado não libera os outros");
  assert.equal(await access.allowed(STRANGER), false);
  await access.join(STRANGER, "Ash", "sou fã [clica](http://x.test) @everyone", NOW);
  const queue = (await run("fila")).text;
  assert.match(queue, /nº 1/);
  assert.ok(queue.includes("\\[clica\\]\\(http\\:\\/\\/x.test\\) \\@everyone"), queue);
  const allowed = await run("permitir <@" + STRANGER + "> " + OTHER + ", " + TESTER);
  assert.match(allowed.text, /<@200000000000000002> está liberado.*Avisei por DM/);
  assert.match(allowed.text, /<@200000000000000003> está liberado.*Não consegui avisar/);
  assert.match(allowed.text, /já estava liberado/);
  assert.deepEqual(dms.map(([id]) => id), [STRANGER]);
  assert.match((await run("remover " + STRANGER)).text, /não usa mais o bot nem o site/);
  assert.equal(await access.allowed(STRANGER), false);
  assert.match((await run("situacao " + STRANGER)).text, /perdeu o acesso, inscrição nº 1/);
  assert.match((await run("remover " + OWNER)).text, /sempre pode usar/);
  await access.join("200000000000000004", "Brock", "", NOW);
  assert.match((await run("recusar 200000000000000004")).text, /não foi convocado/);
  assert.equal((await run("permitir fulano")).ok, false);
  assert.match((await run("acesso")).text, /Liberados \(8\)/);
  assert.ok(logs.some((line) => line.includes("permitir")));
  assert.ok(isAccessAction("Convocar") && !isAccessAction("banir") && !isAccessAction("constructor"));
  assert.deepEqual(idsOf(["<@!" + STRANGER + ">", STRANGER + "," + OTHER, "x"]), { ids: [STRANGER, OTHER], wrong: ["x"] });
  assert.equal(plainQuote("**oi**"), "\\*\\*oi\\*\\*");
});

test("waitlist: os donos recebem um aviso só, com todo mundo que entrou perto um do outro", async () => {
  const news = new WaitlistNews(".");
  const sent: string[] = [];
  news.send = async (text) => sent.push(text);
  for (let number = 1; number <= 12; number++) news.add({ userId: STRANGER, number, reason: number === 1 ? "@everyone" : "" });
  await news.flush();
  await news.flush();
  assert.equal(sent.length, 1);
  assert.match(sent[0]!, /12 treinadores/);
  assert.match(sent[0]!, /\\@everyone[\s\S]*e mais 2\./);
});

test("teste fechado: o backup leva a lista de acesso, e um backup de antes dela não apaga a que existe", async () => {
  const from = await openDatabase("memory:");
  const to = await openDatabase("memory:");
  const by = async (db: typeof from) => Object.fromEntries((await new AccessRepository(db).all()).map((row) => [row.userId, row.status]));
  try {
    const repository = new AccessRepository(from);
    await repository.decide("532970259422904340", "removed", "1", new Date(1));
    await repository.join("900000000000000001", "Ash", "quero testar", new Date(2));
    const snapshot = await exportSnapshot(from);
    await importSnapshot(to, snapshot);
    assert.deepEqual(await by(to), await by(from));
    assert.deepEqual(compareSnapshots(snapshot, await exportSnapshot(to)), []);
    // a lista com decisões de verdade conta como dados: só com --replace
    await assert.rejects(importSnapshot(to, snapshot), /access_list: 2/);
    const { access_list: _list, ...tables } = snapshot.tables;
    const old = { ...snapshot, tables };
    await importSnapshot(to, old, { replace: true });
    assert.deepEqual(await by(to), await by(from));
    assert.deepEqual(compareSnapshots(old, await exportSnapshot(to)), []);
  } finally {
    await closeDatabase(from);
    await closeDatabase(to);
  }
});

test(".adm convite: só um convite que vale, de um servidor com o bot, e ele sobrevive ao reinício", async () => {
  const { container, access, repository, isOwner } = await setup();
  const guilds = new Map([["1", {}]]);
  const invites: Record<string, unknown> = { bom: { guild: { id: "1", name: "Kanto" }, expiresAt: null }, curto: { guild: { id: "1", name: "Kanto" }, expiresAt: new Date(NOW) }, outro: { guild: { id: "2", name: "Hoenn" } } };
  const client = { guilds: { cache: guilds }, users: { fetch: async () => undefined }, fetchInvite: async (link: string) => invites[link.split("/").at(-1)!] ?? Promise.reject(new Error("Unknown Invite")) };
  const run = (line: string, author = OWNER) => accessCommand(container, { author: { id: author }, client } as never, line.split(" "), NOW);
  let changes = 0;
  access.onChange = () => changes++;
  assert.match((await run("convite")).text, /não mostra nenhum convite/);
  for (const wrong of ["https://exemplo.test/bom", "discord.gg/", "https://discord.gg/vencido", "https://discord.gg/outro"]) assert.equal((await run("convite " + wrong)).ok, false, wrong);
  assert.equal((await run("convite discord.gg/bom", TESTER)).ok, false);
  assert.equal(await access.invite(), undefined);
  assert.equal(changes, 0);
  assert.match((await run("convite https://discord.com/invite/bom")).text, /Kanto/);
  assert.equal(changes, 1, "o site recebe o convite na hora");
  assert.equal(await new AccessList(repository, isOwner).invite(), "https://discord.gg/bom");
  assert.match((await run("permitir " + STRANGER)).text, /Não consegui avisar por DM.*https:\/\/discord\.gg\/bom/);
  assert.match((await run("convite https://discord.gg/curto")).text, /vence/);
  await run("convite tirar");
  assert.equal(await new AccessList(repository, isOwner).invite(), undefined);
  assert.equal(inviteLink("https://discord.gg/abc?x=<script>"), undefined);
});

test("dono do app: quem pergunta junto espera a mesma resposta, e uma falha não trava a próxima", async () => {
  const permissions = new Permissions();
  let calls = 0;
  const client = { application: { fetch: async () => (++calls === 1 ? Promise.reject(new Error("fora do ar")) : { owner: { id: OWNER } }) } } as never;
  await assert.rejects(permissions.loadApplicationOwners(client));
  await Promise.all([permissions.loadApplicationOwners(client), permissions.loadApplicationOwners(client)]);
  assert.deepEqual([calls, permissions.ownerIds], [2, [OWNER]]);
});
