import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { commandGate } from "../../core/commands/gate.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { bannedText, GLOBAL, Moderation, parseDuration } from "./moderation.js";
import { moderationCommand } from "./commands.js";
import { PermissionFlagsBits } from "discord.js";

const NOW = Date.now();

test("moderação: o tempo do ban (30m, 2h, 7d, 2sem) e o que não é tempo", () => {
  assert.equal(parseDuration("30m"), 30 * 60_000);
  assert.equal(parseDuration("2h"), 2 * 3_600_000);
  assert.equal(parseDuration("7d"), 7 * 86_400_000);
  assert.equal(parseDuration("2sem"), 14 * 86_400_000);
  assert.equal(parseDuration("flood"), undefined);
  assert.equal(parseDuration("0d"), undefined);
});

test("moderação: o ban do servidor, o global, o que vence e o que sobrevive ao reinício", async () => {
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const moderation = new Moderation(rooms);
  await moderation.ban({ userId: "u1", guildId: "g1", by: "mod", at: NOW, until: NOW + 3_600_000, reason: "flood" });
  await moderation.ban({ userId: "u2", guildId: GLOBAL, by: "dono", at: NOW - 1000 });
  assert.equal((await moderation.banOf("u1", "g1", NOW))?.reason, "flood");
  assert.equal(await moderation.banOf("u1", "g2", NOW), undefined, "o ban do servidor não vale em outro");
  assert.equal(await moderation.banOf("u1", "g1", NOW + 3_600_001), undefined, "venceu");
  assert.ok(await moderation.banOf("u2", "g9", NOW), "o global vale em todo servidor");
  assert.ok(await moderation.banOf("u2", null, NOW), "e fora de servidor (o site)");
  assert.match(bannedText((await moderation.banOf("u2", "g1", NOW))!), /em todos os servidores, sem prazo/);

  const again = new Moderation(rooms);
  assert.ok(await again.banOf("u2", "g1", NOW), "o bot reiniciou e o ban continua");
  assert.deepEqual((await again.bansIn("g1", NOW)).map((ban) => ban.userId).sort(), ["u1", "u2"]);
  assert.equal(await again.unban("g1", "u1", "mod", NOW + 1000), true);
  assert.equal(await again.unban("g1", "u1", "mod", NOW + 2000), false, "já não estava");
  assert.deepEqual((await again.logs("g1")).map((entry) => entry.action), ["desbanir", "banir", "banir"]);
  assert.deepEqual((await again.logs("g2")).map((entry) => entry.target), ["u2"], "outro servidor só vê a ação global");
});

test("moderação: o comando de quem está banido não roda, e o .adm sempre passa", async () => {
  const moderation = new Moderation();
  await moderation.ban({ userId: "ruim", guildId: "g1", by: "mod", at: NOW, reason: "spam" });
  const container = { moderation } as unknown as Container;
  const banned = await commandGate(container, { userId: "ruim", command: "jogar", guildId: "g1", channel: { id: "geral" } }, NOW);
  assert.ok(!banned.ok && banned.kind === "banned" && /Motivo: spam/.test(banned.text));
  const admin = await commandGate(container, { userId: "ruim", command: "adm", guildId: "g1", channel: { id: "flood" } }, NOW);
  assert.ok(admin.ok || admin.kind === "rate" || admin.kind === "elsewhere", "o .adm não passa pela moderação");
});

test("moderação: o .adm banir, banidos, desbanir e registro, com as permissões de quem modera", async () => {
  const moderation = new Moderation();
  const container = {
    moderation,
    config: { discord: { prefix: "." } },
    logger: { info: () => undefined },
    permissions: { isOwner: (id: string) => id === "dono" },
  } as unknown as Container;
  const message = (author: string, perms: bigint[] = []) =>
    ({
      author: { id: author },
      member: { permissions: { has: (flag: bigint) => perms.includes(flag) } },
      guild: { id: "g1", members: { fetch: async () => ({ permissions: { has: () => false } }) } },
    }) as never;
  const mod = message("mod", [PermissionFlagsBits.ModerateMembers]);
  assert.equal((await moderationCommand(container, message("qualquer"), ["banir", "<@111111111111111111>"])).ok, false, "sem permissão");
  assert.equal((await moderationCommand(container, mod, ["banir", "<@111111111111111111>", "global"])).ok, false, "global só o dono");
  const banned = await moderationCommand(container, mod, ["banir", "<@111111111111111111>", "2h", "flood", "no", "chat"], NOW);
  assert.ok(banned.ok && /Motivo:\*\* flood no chat/.test(banned.text), banned.text);
  assert.equal((await moderation.banOf("111111111111111111", "g1", NOW))?.until, NOW + 2 * 3_600_000);
  assert.equal((await moderationCommand(container, mod, ["banir", "<@dono>"])).ok, false);
  assert.match((await moderationCommand(container, mod, ["banidos"], NOW)).text, /<@111111111111111111>.*flood no chat.*por <@mod>/);
  assert.ok((await moderationCommand(container, mod, ["desbanir", "111111111111111111"], NOW + 1)).ok);
  assert.equal(await moderation.banOf("111111111111111111", "g1", NOW + 2), undefined);
  assert.match((await moderationCommand(container, mod, ["registro"])).text, /desbaniu <@111111111111111111>[\s\S]*baniu <@111111111111111111>/);
});
