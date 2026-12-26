import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { openDatabase } from "../db/client.js";
import { AccessRepository } from "../db/repositories/AccessRepository.js";
import { AccessList } from "../modules/access/access.js";
import { SiteAccess } from "../modules/access/SiteAccess.js";
import { GLOBAL, Moderation } from "../modules/moderation/moderation.js";
import { AccessStore } from "./access.js";
import { authConfig, sessionCookie } from "./auth.js";
import { safeReturn } from "./gate.js";
import { createSite, createSiteServer } from "./server.js";

const GUILD = "111111111111111111";
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test", DISCORD_GUILD_ID: GUILD };
const TESTER = "764259870563631114";
const STRANGER = "200000000000000002";
const OWNER = "100000000000000001";
const session = (id: string, name = "Ash") => sessionCookie(authConfig(ENV)!, { id, name, avatar: null }).split(";")[0]!;

test("teste fechado no site: do login à waitlist, a convocação, o fim do acesso e o ban, com a lista do bot de verdade", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sd-acesso-"));
  const file = path.join(dir, "acesso.json");
  const site = await createSite({ env: ENV, accessFile: file });
  const server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const get = (url: string, cookie?: string, init: RequestInit = {}) => fetch(base + url, { redirect: "manual", ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string> | undefined) } });
  const status = async (id: string) => ((await (await get("/api/waitlist", session(id))).json()) as { acesso: Record<string, unknown> }).acesso;
  const access = new AccessList(new AccessRepository(await openDatabase("memory:")), (id) => id === OWNER);
  const moderation = new Moderation();
  const joined: string[] = [];
  const warnings: unknown[] = [];
  const bot = new SiteAccess({ url: base, token: "token-de-teste", access, moderation, ownerIds: () => [OWNER], logger: { info() {}, warn: (...args: unknown[]) => warnings.push(args) } as never, onJoin: (entry) => joined.push(entry.userId) });
  try {
    // antes de o bot mandar a lista, ninguém entra (nem quem está liberado)
    assert.equal((await get("/mapa", session(TESTER))).headers.get("location"), "/waitlist");
    assert.deepEqual(await status(TESTER), { situacao: "conferindo" });
    assert.equal((await get("/api/waitlist", session(STRANGER), { method: "POST", body: "{}" })).status, 503);
    // só o bot, com o token, manda a lista; o que não é lista não apaga a de antes
    const list = JSON.stringify({ liberados: [STRANGER], fila: [], encerrados: [], banidos: [] });
    assert.equal((await get("/api/bot/acesso", session(STRANGER), { method: "POST", body: list })).status, 403);
    assert.equal((await get("/api/bot/acesso", undefined, { method: "POST", body: list })).status, 401);
    await bot.start();
    assert.equal((await get("/api/bot/acesso", undefined, { method: "POST", headers: { authorization: "Bearer token-de-teste" }, body: "{}" })).status, 400);

    // liberado: o site abre mesmo sem dividir servidor; a waitlist manda para o início
    assert.equal((await get("/mapa", session(TESTER))).status, 200);
    assert.equal((await get("/mapa", session(OWNER))).status, 200);
    assert.equal((await get("/waitlist", session(TESTER))).headers.get("location"), "/");

    // o convite do servidor: só para quem está liberado e ainda não joga; o que não é convite do Discord não passa
    const me = async (id: string) => (await (await get("/api/eu", session(id))).json()) as { convite?: string };
    assert.equal((await me(TESTER)).convite, undefined);
    await access.setInvite("https://discord.gg/kanto");
    await bot.push();
    assert.equal((await me(TESTER)).convite, "https://discord.gg/kanto");
    assert.doesNotMatch(await (await get("/waitlist", session(STRANGER))).text(), /discord\.gg/);
    assert.doesNotMatch(await (await get("/api/waitlist", session(STRANGER))).text(), /discord\.gg/);
    assert.match(await (await get("/api/waitlist", session(TESTER))).text(), /discord\.gg\/kanto/);
    await access.setInvite("javascript:alert(1)");
    await bot.push();
    assert.equal((await me(TESTER)).convite, undefined);

    // de fora: as páginas vão para a waitlist; a API e as imagens do jogo dizem 403; a sessão continua
    const stranger = session(STRANGER);
    const page = await get("/mapa", stranger);
    assert.equal(page.headers.get("location"), "/waitlist");
    assert.deepEqual(page.headers.getSetCookie(), []);
    for (const url of ["/api/eu", "/api/mapa", "/api/jogadores", "/api/eu/pc", "/img/personagem/red-down.png", "/img/mapa/kanto/t/0/0_0.png"]) {
      const reply = await get(url, stranger);
      assert.equal(reply.status, 403, url);
      assert.match(reply.headers.get("cache-control")!, /private/, url);
    }
    assert.equal((await get("/api/eu/viagem", stranger, { method: "POST", body: "{}" })).status, 403);
    const waitlist = await get("/waitlist", stranger);
    assert.equal(waitlist.status, 200);
    assert.match(waitlist.headers.get("cache-control")!, /private/);
    const html = await waitlist.text();
    assert.match(html, /"situacao":"fora"/);
    assert.doesNotMatch(html, /api\/mapa|api\/jogadores|764259870563631114/);
    for (const art of ["oak", "plataforma", "fundo", "logo", "press-start", "charizard", "venusaur", "chamas", "folhas", "risco"]) assert.equal((await get("/img/acesso/" + art + ".png")).status, 200, art);
    assert.equal((await get("/img/acesso/..%2Flook%2Fred-folha.png")).status, 404);
    assert.equal((await get("/entrar", stranger)).headers.get("location"), "/waitlist");
    // sem login: a waitlist pede para entrar
    assert.equal((await get("/waitlist")).headers.get("location"), "/entrar");
    assert.equal((await get("/api/waitlist", undefined, { method: "POST", body: "{}" })).status, 401);

    // entrou: o bot é acordado na hora, grava e devolve o número
    const polled = get("/api/bot/pedidos?espera=5000", undefined, { headers: { authorization: "Bearer token-de-teste" } });
    const sent = await get("/api/waitlist", stranger, { method: "POST", body: JSON.stringify({ motivo: "quero <b>testar</b>", id: TESTER, situacao: "liberado" }) });
    assert.equal(((await sent.json()) as { acesso: { situacao: string } }).acesso.situacao, "fila");
    const { pedidos } = (await (await polled).json()) as { pedidos: { acao: string; userId: string }[] };
    assert.deepEqual(pedidos.map((entry) => [entry.acao, entry.userId]), [["acesso", STRANGER]]);
    await bot.push();
    await bot.push();
    assert.deepEqual(joined, [STRANGER]);
    assert.equal((await access.get(STRANGER))?.reason, "quero <b>testar</b>");
    assert.equal((await status(STRANGER)).numero, 1);
    await get("/api/waitlist", stranger, { method: "POST", body: "{}" });
    await bot.push();
    assert.deepEqual(joined, [STRANGER], "pedir de novo não cria outra inscrição");
    // o site reiniciou: a lista e a fila continuam
    assert.equal(new AccessStore(file, [GUILD]).of(STRANGER).situacao, "fila");
    assert.equal(new AccessStore(file, [GUILD]).of(TESTER).situacao, "liberado");

    // recusado, convocado e o acesso tirado: cada mudança chega ao site sozinha
    await access.decide(STRANGER, "refused", OWNER);
    await bot.push();
    assert.equal((await status(STRANGER)).situacao, "recusado");
    await access.decide(STRANGER, "allowed", OWNER);
    await bot.push();
    assert.equal((await status(STRANGER)).situacao, "liberado");
    assert.equal((await get("/mapa", stranger)).status, 200);
    await access.decide(STRANGER, "removed", OWNER);
    await bot.push();
    assert.equal((await get("/mapa", stranger)).headers.get("location"), "/waitlist");
    assert.equal((await status(STRANGER)).situacao, "encerrado");

    // o ban: o global e o do servidor do site valem; o de outro servidor e o vencido, não; o do dono nunca
    const now = Date.now();
    await moderation.ban({ userId: TESTER, guildId: "999999999999999999", by: OWNER, at: now });
    await bot.push();
    assert.equal((await get("/mapa", session(TESTER))).status, 200);
    await moderation.ban({ userId: TESTER, guildId: GUILD, by: OWNER, at: now, until: now + 3_600_000, reason: "flood" });
    await moderation.ban({ userId: OWNER, guildId: GLOBAL, by: OWNER, at: now });
    await bot.push();
    assert.equal((await get("/mapa", session(TESTER))).headers.get("location"), "/banido");
    assert.equal((await get("/waitlist", session(TESTER))).headers.get("location"), "/banido");
    assert.equal((await get("/banido", session(TESTER))).status, 200);
    assert.deepEqual(await status(TESTER), { situacao: "banido", ate: now + 3_600_000, motivo: "flood" });
    assert.equal((await get("/mapa", session(OWNER))).status, 200);
    assert.equal(new AccessStore(file, [GUILD]).of(TESTER, now + 3_600_001).situacao, "liberado", "o ban venceu sem precisar do bot");
    await moderation.unban(GUILD, TESTER, OWNER);
    await bot.push();
    assert.equal((await get("/mapa", session(TESTER))).status, 200);

    // as portas abertas: entra quem está no servidor ou já joga, sem reiniciar; o banido e quem não é de lá ficam de fora
    const member = sessionCookie(authConfig(ENV)!, { id: STRANGER, name: "Gary", avatar: null, guilds: [GUILD] }).split(";")[0]!;
    const outsider = sessionCookie(authConfig(ENV)!, { id: "200000000000000004", name: "Jessie", avatar: null, guilds: ["999999999999999999"] }).split(";")[0]!;
    assert.equal((await get("/mapa", member)).headers.get("location"), "/waitlist");
    await access.setOpen(true, OWNER);
    await bot.push();
    assert.equal((await get("/mapa", member)).status, 200);
    assert.equal((await get("/waitlist", member)).headers.get("location"), "/");
    assert.match((await get("/mapa", outsider)).headers.get("location")!, /^\/entrar\?erro=servidor/);
    assert.equal((await get("/mapa", session(TESTER))).status, 200, "quem está na lista entra mesmo sem dividir servidor");
    await moderation.ban({ userId: STRANGER, guildId: GLOBAL, by: OWNER, at: Date.now() });
    await bot.push();
    assert.equal((await get("/mapa", member)).headers.get("location"), "/banido", "aberto não solta quem foi banido");
    await moderation.unban(GLOBAL, STRANGER, OWNER);
    assert.equal(new AccessStore(file, [GUILD]).open, true, "o site reiniciou e continua aberto");
    await access.setOpen(false, OWNER);
    await bot.push();
    assert.equal((await get("/mapa", member)).headers.get("location"), "/waitlist");
    const forced = new AccessStore(undefined, [GUILD], true);
    assert.equal(forced.of(STRANGER).situacao, "liberado", "SLIDEDEX_ABERTO=1 não espera a lista");

    assert.deepEqual(warnings, []);
    assert.equal(safeReturn("/waitlist"), undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
