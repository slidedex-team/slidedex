import assert from "node:assert/strict";
import { test } from "node:test";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type { Container } from "../../core/container.js";
import { accessWords } from "../../modules/access/commands.js";
import { moderationWords } from "../../modules/moderation/commands.js";
import { ADMIN_TOPICS, closestCommand, findHelp, topicsFor, usageFor, type AdminLevel } from "../../modules/ops/adminHelp.js";
import { plainName } from "../../shared/text.js";
import admin from "./admin.js";
import { adminHelpButton, adminHelpCard, staffLevel } from "./ajuda.js";
import { opsWords } from "./ops.js";

const OWNER = "100000000000000001";
const STAFF = "200000000000000002";
const container = { config: { discord: { prefix: "." }, site: { url: "https://slidedex.test" } }, permissions: { isOwner: (id: string) => id === OWNER }, logger: { info() {} } } as unknown as Container;

interface Part {
  type: number;
  content?: string;
  url?: string;
  components?: Part[];
  options?: { value: string }[];
}
const parts = (list: Part[]): Part[] => list.flatMap((part) => [part, ...parts(part.components ?? [])]);
const jsonOf = (payload: { components?: unknown[] }) => parts((payload.components ?? []).map((part) => (part as { toJSON(): Part }).toJSON()));
const textOf = (payload: { content?: string; components?: unknown[] }) => payload.content ?? jsonOf(payload).map((part) => part.content ?? "").join("\n");

async function run(line: string, author = OWNER, permissions: bigint[] = []) {
  const replies: { content?: string; components?: unknown[] }[] = [];
  const member = { permissions: new PermissionsBitField(permissions) };
  await admin.execute({ message: { author: { id: author }, member, guild: { id: "g" }, guildId: "g", content: ".adm " + line, reply: async (payload: object) => void replies.push(payload) }, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
  return replies[0]!;
}

test(".adm ajuda: toda palavra que o .adm entende está explicada", () => {
  const known = new Set(ADMIN_TOPICS.flatMap((topic) => topic.entries.flatMap((entry) => entry.words.map(plainName))));
  const others = ["ver", "item", "dinheiro", "pokemon", "curar", "presente", "memoria", "backup", "erros", "uso", "canais", "oak"];
  for (const word of [...accessWords, ...moderationWords, ...opsWords, ...others]) assert.ok(known.has(plainName(word)), word);
  assert.equal(new Set(ADMIN_TOPICS.map((topic) => topic.id)).size, ADMIN_TOPICS.length);
});

test(".adm ajuda: cada cartão cabe no Discord, com o menu e o botão da aba do site", () => {
  for (const level of ["dono", "servidor", "moderacao"] as AdminLevel[])
    for (const topic of [undefined, ...topicsFor(level)]) {
      const card = adminHelpCard(container, OWNER, level, topic);
      assert.ok(textOf(card).length <= 3_600, level + " " + topic?.id + ": " + textOf(card).length);
      const all = jsonOf(card);
      assert.equal(all.find((part) => part.options)?.options?.length, topicsFor(level).length + 1);
      assert.equal(all.find((part) => part.url)?.url, level === "dono" ? "https://slidedex.test" + (topic?.panel ?? "/admin") : undefined);
    }
});

test(".adm ajuda: acha por assunto, por comando e por uma palavra da explicação", async () => {
  const titles = async (line: string) => textOf(await run(line));
  for (const line of ["", "ajuda", "help"]) assert.match(await titles(line), /Comandos do \.adm/, line);
  for (const line of ["emergencia", "emergência", "ajuda emergencia", "ajuda Se algo der errado"]) assert.match(await titles(line), /## 🚨 Se algo der errado/, line);
  assert.match(await titles("presentes"), /## 🎁 Presentes/);
  assert.match(await titles("ajuda acesso"), /## 🔑 Acesso e waitlist/);
  const item = await titles("ajuda item tirar");
  assert.ok(item.includes("item tirar") && !item.includes("item dar"));
  assert.match(await titles("ajuda trocas"), /adm pausar/);
  assert.match(await titles("ajuda trailer"), /\.teaser #canal/);
  assert.equal(findHelp("xyzxyz", "dono"), undefined);
});

test(".adm: um comando errado sugere o parecido, e um pela metade mostra só como ele se usa", async () => {
  assert.match(textOf(await run("dinhero dar")), /Não conheço \*\*dinhero\*\*.*quis dizer .\.adm dinheiro./);
  assert.match(textOf(await run("ajuda zerra")), /quis dizer .\.adm zerar./);
  assert.doesNotMatch(textOf(await run("qwertyuiop")), /quis dizer/);
  assert.match(textOf(await run("teaser #canal")), /sem o adm:\n\*\*.\.teaser #canal/);
  const half = textOf(await run("curar"));
  assert.ok(half.includes(".adm curar @jogador") && !half.includes("adm item"), half);
  assert.match(textOf(await run("dinheiro")), /dinheiro dar\|tirar\|definir/);
  assert.match(textOf(await run("constructor")), /Não conheço/);
  for (const entry of ADMIN_TOPICS.flatMap((topic) => topic.entries)) assert.ok(usageFor(entry.words[0]!, ".").length < 2_000);
  assert.equal(closestCommand("bani", "moderacao"), "banir");
  assert.equal(closestCommand("dinheir", "moderacao"), undefined, "só sugere o que a pessoa pode usar");
});

test(".adm ajuda: a moderação só vê o que pode usar, e quem joga não vê nada", async () => {
  assert.match(textOf(await run("", STAFF)), /Só o dono do bot/);
  const mod = textOf(await run("", STAFF, [PermissionFlagsBits.ModerateMembers]));
  assert.ok(mod.includes("Moderação") && !mod.includes("Canais do servidor") && !mod.includes("Jogadores"));
  const manager = textOf(await run("", STAFF, [PermissionFlagsBits.ManageGuild]));
  assert.ok(manager.includes("Moderação") && manager.includes("Canais do servidor") && !manager.includes("zerar"));
  assert.doesNotMatch(textOf(await run("moderacao", STAFF, [PermissionFlagsBits.ManageGuild])), /global/);
  for (const line of ["zerar tudo", "ver " + OWNER, "waitlist", "portas abrir confirmar"]) assert.match(textOf(await run(line, STAFF, [PermissionFlagsBits.ManageGuild])), /só do dono do bot/, line);
  assert.match(textOf(await run("ajuda zerar", STAFF, [PermissionFlagsBits.ManageGuild])), /Não conheço/);
  assert.equal(staffLevel(container, STAFF, null), undefined);
});

test(".adm ajuda: o menu confere quem clicou", async () => {
  const click = async (by: string, permissions: bigint[], value: string) => {
    const calls: { kind: string; text: string; flags?: number }[] = [];
    const answer = (kind: string) => async (payload: { content?: string; components?: unknown[]; flags?: number }) => void calls.push({ kind, text: textOf(payload), ...(payload.flags ? { flags: payload.flags } : {}) });
    await adminHelpButton.execute({ user: { id: by }, memberPermissions: new PermissionsBitField(permissions), isStringSelectMenu: () => true, values: [value], update: answer("update"), reply: answer("reply") } as never, [OWNER, "ir"], container);
    return calls[0]!;
  };
  const mine = await click(OWNER, [], "lancamento");
  assert.ok(mine.kind === "update" && /zerar @jogador/.test(mine.text));
  const staff = await click(STAFF, [PermissionFlagsBits.ModerateMembers], "lancamento");
  assert.ok(staff.kind === "reply" && !/zerar/.test(staff.text), "a moderação não abre o assunto dos donos");
  assert.match((await click(STAFF, [], "lancamento")).text, /Só os donos/);
});
