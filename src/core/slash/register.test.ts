import assert from "node:assert/strict";
import { test } from "node:test";
import { Routes } from "discord.js";
import { buildCommands } from "../../commands/index.js";
import { clearSlashCommands, inviteUrl, registerSlashCommands, registerSlashOnReady, sameCommands, SLASH_ENABLED, slashPayload, type SlashJSON, type SlashRest } from "./register.js";

const CLIENT = "100000000000000009";
const GUILD = "100000000000000008";
const local = slashPayload(buildCommands());

/** Como o Discord devolve: com id, versão, localizações nulas e sem os campos falsos. */
function asRemote(commands: SlashJSON[]): unknown[] {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (!value || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) if (entry !== false && entry !== undefined) out[key] = strip(entry);
    return out;
  };
  return commands.map((command, index) => ({ ...(strip(command) as object), id: String(index + 1), application_id: CLIENT, version: "1", name_localizations: null, description_localizations: null, dm_permission: true, integration_types: [0] }));
}

function fakeRest(remote: Record<string, unknown[]>) {
  const puts: { route: string; body: unknown }[] = [];
  const rest: SlashRest = {
    get: async (route) => remote[route] ?? [],
    put: async (route, { body }) => {
      puts.push({ route, body });
      remote[route] = body as unknown[];
      return body;
    },
  };
  return { rest, puts };
}

test("registro: o que volta do Discord compara igual ao que mandamos; qualquer mudança é diferença", () => {
  assert.ok(sameCommands(local as never, asRemote(local) as never));
  assert.ok(sameCommands(local as never, asRemote([...local].reverse()) as never), "a ordem não importa");
  const changed = local.map((command) => (command.name === "equipe" ? { ...command, description: "outra" } : command));
  assert.ok(!sameCommands(changed as never, asRemote(local) as never));
  assert.ok(!sameCommands(local.slice(1) as never, asRemote(local) as never), "um a menos");
});

test("registro: no servidor do DISCORD_GUILD_ID só reenvia se mudou e tira os globais repetidos", async () => {
  const guildRoute = Routes.applicationGuildCommands(CLIENT, GUILD);
  const globalRoute = Routes.applicationCommands(CLIENT);
  const { rest, puts } = fakeRest({ [globalRoute]: [{ name: "equipe", description: "velho" }, { name: "outro", description: "fica" }] });
  const first = await registerSlashCommands(rest, { clientId: CLIENT, guildId: GUILD, commands: local });
  assert.deepEqual(first, { scope: "guild", changed: true, count: local.length, clearedGlobal: true });
  assert.equal(puts[0]?.route, guildRoute);
  assert.deepEqual(puts[1], { route: globalRoute, body: [{ name: "outro", description: "fica" }] });
  const { rest: same, puts: none } = fakeRest({ [guildRoute]: asRemote(local) });
  const second = await registerSlashCommands(same, { clientId: CLIENT, guildId: GUILD, commands: local });
  assert.equal(second.changed, false);
  assert.equal(none.length, 0, "nada mudou, nada enviado");
});

test("registro: sem DISCORD_GUILD_ID, os comandos são globais", async () => {
  const { rest, puts } = fakeRest({});
  const result = await registerSlashCommands(rest, { clientId: CLIENT, guildId: undefined, commands: local });
  assert.equal(result.scope, "global");
  assert.deepEqual(puts.map((put) => put.route), [Routes.applicationCommands(CLIENT)]);
});

test("registro: sem o escopo applications.commands, o log traz o convite certo", async () => {
  const warnings: string[] = [];
  const logger = { info() {}, warn: (line: string) => void warnings.push(line), error() {}, debug() {} };
  const rest: SlashRest = { get: async () => Promise.reject(Object.assign(new Error("Missing Access"), { code: 50001 })), put: async () => undefined };
  const result = await registerSlashOnReady(rest, { clientId: CLIENT, guildId: GUILD, commands: buildCommands(), logger: logger as never });
  assert.equal(result, undefined);
  assert.ok(warnings[0]?.includes(inviteUrl(CLIENT)));
  assert.ok(inviteUrl(CLIENT).includes("scope=bot+applications.commands"));
});

test("desligados: os comandos de barra saem do Discord (globais e do servidor) e, sem nenhum lá, nada é enviado", async () => {
  assert.equal(SLASH_ENABLED, false, "por enquanto só os comandos com ponto");
  const guildRoute = Routes.applicationGuildCommands(CLIENT, GUILD);
  const globalRoute = Routes.applicationCommands(CLIENT);
  const { rest, puts } = fakeRest({ [guildRoute]: asRemote(local), [globalRoute]: [] });
  assert.equal(await clearSlashCommands(rest, { clientId: CLIENT, guildIds: [GUILD] }), local.length);
  assert.deepEqual(puts, [{ route: guildRoute, body: [] }]);
  const again = await clearSlashCommands(rest, { clientId: CLIENT, guildIds: [GUILD] });
  assert.equal(again, 0);
  assert.equal(puts.length, 1, "já estava limpo: nenhum pedido a mais");
});
