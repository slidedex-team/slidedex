import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { mock, test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { parsePc } from "./pc.js";
import { createSite, type SiteRequest } from "./server.js";
import { TravelRequests } from "./travel.js";

const hasAssets = existsSync(path.join(paths.assets, "pc", "wallpapers"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const GUILD = "111111111111111111";
const login = (id: string, name: string) => parseCookies(sessionCookie(authConfig(ENV)!, { id, name, avatar: null, guilds: [GUILD] }).split(";")[0]);
const STATE = { map: "MAP_PALLET_TOWN", player: { x: 6, y: 8, facing: "down", elevation: 3 }, flags: [], vars: {}, objectPerm: {} };
const LEAF = { userId: "123456789012345678", name: "Leaf", female: true, guilds: [GUILD], updatedAt: Date.now(), state: STATE };
const RED = { userId: "223456789012345678", name: "Red", female: false, guilds: [GUILD], updatedAt: Date.now(), state: STATE };

/** Um Pokémon como o bot manda, com o que o site não pode deixar passar (IVs, EVs, personalidade, o id do banco). */
const mon = (nome: string, extra: Record<string, unknown> = {}) => ({
  nome,
  especie: "pikachu",
  numero: 25,
  nomeEspecie: "Pikachu",
  nivel: 25,
  genero: "female",
  tipos: ["electric"],
  natureza: "Calma",
  habilidade: { nome: "Static", descricao: "Pode paralisar quem encosta." },
  bola: { slug: "poke-ball", nome: "Poké Ball" },
  ps: { atual: 50, max: 55 },
  atributos: { ataque: 30, defesa: 25, atEsp: 31, dfEsp: 32, veloc: 50 },
  exp: { atual: 15625, falta: 1951 },
  golpes: [{ slug: "thunder-shock", nome: "Thunder Shock", tipo: "electric", pp: 30, ppMax: 30 }],
  ot: { nome: "Leaf", genero: "female", id: "00001" },
  memo: "Natureza CALMA. Encontrado em VIRIDIAN FOREST no nv. 5.",
  ivs: { hp: 31 },
  evs: { hp: 252 },
  personality: 123456,
  id: 99,
  ...extra,
});
const egg = { ovo: true, nome: "Ovo", frase: "Está fazendo sons. Já está quase chocando!", memo: "Um Ovo de Pokémon estranho achado pelo casal da Day-Care.", especie: "togepi", nivel: 5 };
const fullBox = (nome: string) => ({ nome, papel: 7, pokemon: Array.from({ length: 30 }, (_, slot) => mon(nome + slot)) });
const emptyBox = (index: number) => ({ nome: "CAIXA " + (index + 1), papel: index % 4, pokemon: Array.from({ length: 30 }, () => null) });
const leafPc = { caixas: [fullBox("FOGO"), { ...emptyBox(1), pokemon: [egg, ...Array.from({ length: 29 }, () => null)] }, ...Array.from({ length: 12 }, (_, index) => emptyBox(index + 2))], equipe: [mon("Pika", { shiny: true })] };

test("Pokémon Box: o PC chega do bot sob demanda e só para a própria pessoa, sem IVs, EVs nem a espécie do ovo", async () => {
  const site = await createSite({ env: ENV });
  const leaf = login(LEAF.userId, "Leaf");
  const red = login(RED.userId, "Red");
  const bot = { authorization: "Bearer token-de-teste" };
  const get = (pathname: string, extra: Partial<SiteRequest> = {}) => site.handle({ method: "GET", pathname, search: new URLSearchParams(), cookies: leaf, ...extra });
  const read = async (pathname: string, extra: Partial<SiteRequest> = {}) => JSON.parse((await get(pathname, extra)).body.toString());
  /** A leitura do PC sem esperar pelo bot (a tela pergunta de novo): o pedido fica com o bot. */
  const quick = (extra: Partial<SiteRequest> = {}) => read("/api/eu/pc", { signal: AbortSignal.abort(), ...extra });
  await get("/api/sincronizar", { method: "POST", ...bot, body: { players: [LEAF, RED] } });

  // sem entrar e sem jogo
  assert.equal((await get("/api/eu/pc", { cookies: {} })).status, 401);
  assert.deepEqual(await quick({ cookies: login("100000000000000099", "Visita") }), { jogo: false });
  // a página abre sem esperar o bot: a casca não leva o PC
  const page = await get("/pokemon-box");
  assert.equal(page.status, 200);
  assert.match(page.body.toString(), /<title>Pokémon Box/);
  assert.doesNotMatch(page.body.toString(), /\/api\/eu\/pc/);
  // bot fora do ar: o erro na hora, sem pedido pendurado
  const offline = await quick();
  assert.equal(offline.jogo, true);
  assert.match(offline.erro, /bot não está respondendo/);
  assert.equal(offline.pc, undefined);

  // o bot no ar: a Leaf pede a viagem (o visual) e abre o PC; os dois pedidos vão juntos, um não tira a vez do outro
  await read("/api/bot/pedidos", bot);
  assert.equal((await read("/api/eu/visual", { method: "POST", body: { visual: "x" } })).erro, "Visual inválido.");
  const visual = (await read("/api/eu/visual", { cookies: red, method: "POST", body: { visual: (await read("/api/eu/visual", { cookies: red })).padrao } })).pedido;
  assert.equal(visual.acao, "visual");
  assert.deepEqual(await quick(), { jogo: true, carregando: true });
  assert.deepEqual(await quick(), { jogo: true, carregando: true }, "perguntar de novo não cria outro pedido");
  const waiting = read("/api/eu/pc");
  const asked = (await read("/api/bot/pedidos", bot)).pedidos as { id: string; userId: string; acao: string }[];
  assert.deepEqual(asked.map((entry) => [entry.acao, entry.userId]).sort(), [["pc", LEAF.userId], ["visual", RED.userId]]);
  const pcAsk = asked.find((entry) => entry.acao === "pc")!;

  // uma resposta com o id do pedido da Leaf e o userId do Red não vale (nem para um, nem para o outro)
  const answer = (resultados: unknown[]) => read("/api/bot/resultados", { method: "POST", ...bot, body: { resultados } });
  assert.equal((await answer([{ id: pcAsk.id, userId: RED.userId, pc: { ...leafPc, equipe: [mon("Errado")] } }])).recebidos, 0);
  assert.equal((await answer([{ id: "outro", userId: LEAF.userId, pc: leafPc }])).recebidos, 0, "PC sem pedido não entra");
  assert.equal((await answer([{ id: pcAsk.id, userId: LEAF.userId, pc: leafPc }])).recebidos, 1);
  const opened = await waiting;
  assert.equal(opened.jogo, true);
  assert.ok(opened.atualizado > 0);
  const json = JSON.stringify(opened);
  for (const hidden of ["ivs", "evs", "personality", "togepi", "Errado", '"id":99']) assert.ok(!json.includes(hidden), hidden + " não sai do site");
  assert.equal(opened.pc.caixas.length, 14);
  assert.deepEqual(opened.pc.caixas.map((box: { pokemon: unknown[] }) => box.pokemon.length), Array(14).fill(30));
  assert.equal(opened.pc.caixas[0].nome, "FOGO");
  assert.ok(opened.pc.caixas[0].pokemon.every(Boolean), "a caixa cheia");
  assert.deepEqual(Object.keys(opened.pc.caixas[1].pokemon[0]).sort(), ["frase", "memo", "nome", "ovo", "ref"], "o ovo sem a espécie e sem o nível");
  assert.equal(opened.pc.caixas[2].pokemon.filter(Boolean).length, 0);
  assert.deepEqual([opened.pc.equipe[0].nome, opened.pc.equipe[0].shiny, opened.pc.equipe[0].ot], ["Pika", true, { nome: "Leaf", genero: "female", id: "00001" }]);
  // a resposta do PC não é resposta de viagem: o resultado do Personagem da Leaf continua vazio
  assert.equal((await read("/api/eu/visual")).resultado, null);

  // o Red abre o dele: outro pedido, com o userId dele, e ele nunca recebe o PC da Leaf
  const redFirst = await quick({ cookies: red });
  assert.deepEqual(redFirst, { jogo: true, carregando: true });
  const redAsk = ((await read("/api/bot/pedidos", bot)).pedidos as { id: string; userId: string; acao: string }[]).find((entry) => entry.acao === "pc")!;
  assert.equal(redAsk.userId, RED.userId);
  assert.equal((await answer([{ id: redAsk.id, userId: RED.userId, erro: "Você ainda não começou o jogo." }])).recebidos, 1);
  const redPc = await read("/api/eu/pc", { cookies: red });
  assert.deepEqual([redPc.pc, redPc.erro], [undefined, "Você ainda não começou o jogo."]);

  // o PC fica guardado por pouco tempo: abrir de novo não pede ao bot; "Atualizar" (novo=1) pede
  assert.equal((await quick()).pc.caixas[0].nome, "FOGO");
  assert.deepEqual((await read("/api/bot/pedidos", bot)).pedidos, []);
  assert.deepEqual(await quick({ search: new URLSearchParams({ novo: "1" }) }), { jogo: true, carregando: true });
  assert.equal((await read("/api/bot/pedidos", bot)).pedidos[0].acao, "pc");

  if (hasAssets) {
    const size = async (pathname: string) => {
      const reply = await get(pathname);
      assert.equal(reply.type, "image/png", pathname);
      return [(reply.body as Buffer).readUInt32BE(16), (reply.body as Buffer).readUInt32BE(20)];
    };
    assert.deepEqual(await size("/img/pc/papel-15.png"), [160, 144]);
    assert.deepEqual(await size("/img/pc/equipe.png"), [96, 176]);
    assert.deepEqual(await size("/img/pc/ovo.png"), [32, 64]);
    const icon = await size("/img/pc/icone/pikachu.png");
    assert.equal(icon[0], 32);
    assert.notEqual((await get("/img/pc/icone/unown.png", { search: new URLSearchParams({ forma: "b" }) })).status, 404);
  }
  for (const missing of ["/img/pc/papel-16.png", "/img/pc/bg.png", "/img/pc/icone/nada.png", "/img/pc/../pc/setas.png"]) assert.equal((await get(missing)).status, 404, missing);
});

test("Pokémon Box: o pedido que o bot não respondeu cai em 30 s com o aviso, e o PC sai da memória em 2 minutos", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    const requests = new TravelRequests();
    await requests.next(0);
    assert.equal(await requests.pcOf(LEAF.userId), undefined);
    const [asked] = requests.take();
    assert.equal(asked!.acao, "pc");
    mock.timers.tick(31_000);
    assert.match(((await requests.pcOf(LEAF.userId)) as { erro: string }).erro, /bot não respondeu/);
    // um pedido novo, respondido: vale 15 s sem pedir de novo e some depois de 2 minutos
    await requests.next(0);
    await requests.pcOf(LEAF.userId);
    const [again] = requests.take();
    assert.equal(requests.answer({ resultados: [{ id: again!.id, userId: LEAF.userId, pc: leafPc }] }), 1);
    assert.ok("pc" in (await requests.pcOf(LEAF.userId))!);
    mock.timers.tick(10_000);
    await requests.pcOf(LEAF.userId);
    assert.deepEqual(requests.take(), [], "ainda vale");
    mock.timers.tick(115_000);
    await requests.next(0);
    assert.equal(await requests.pcOf(LEAF.userId), undefined, "saiu da memória: pede de novo");
  } finally {
    mock.timers.reset();
  }
});

test("Pokémon Box: o PC do bot vira sempre 14 caixas de 30 e até 6 na equipe; o que não é PC não passa", () => {
  assert.equal(parsePc(undefined), undefined);
  assert.equal(parsePc({ caixas: "x", equipe: [] }), undefined);
  const empty = parsePc({ caixas: [], equipe: [] })!;
  assert.deepEqual([empty.caixas.length, empty.caixas[13]!.nome, empty.caixas[5]!.papel, empty.equipe.length], [14, "CAIXA 14", 1, 0]);
  assert.ok(empty.caixas.every((box) => box.pokemon.length === 30 && box.pokemon.every((entry) => entry === null)), "PC vazio");
  const big = parsePc({ caixas: [{ nome: "A", papel: 99, pokemon: Array.from({ length: 40 }, () => mon("x")) }], equipe: Array.from({ length: 9 }, () => mon("y")) })!;
  assert.deepEqual([big.caixas[0]!.papel, big.caixas[0]!.pokemon.length, big.equipe.length], [15, 30, 6]);
  assert.equal(parsePc({ caixas: [{ pokemon: [{ especie: "../x", nome: "a" }] }], equipe: [] })!.caixas[0]!.pokemon[0], null);
});

test("Pokémon Box: as escritas (mover, nome e papel de parede) vão ao bot e só a resposta dele muda a tela, de quem pediu", async () => {
  const site = await createSite({ env: ENV });
  const leaf = login(LEAF.userId, "Leaf");
  const red = login(RED.userId, "Red");
  const bot = { authorization: "Bearer token-de-teste" };
  const call = async (pathname: string, extra: Partial<SiteRequest> = {}) => {
    const reply = await site.handle({ method: "GET", pathname, search: new URLSearchParams(), cookies: leaf, ...extra });
    return { status: reply.status, body: JSON.parse(reply.body.toString()) };
  };
  /** Uma escrita sem esperar o bot (a tela pergunta de novo pelo id do pedido). */
  const write = (body: unknown, extra: Partial<SiteRequest> = {}) => call("/api/eu/pc", { method: "POST", body, signal: AbortSignal.abort(), ...extra });
  await call("/api/sincronizar", { method: "POST", ...bot, body: { players: [LEAF, RED] } });
  const MOVE = { acao: "pcmover", versao: "abc123", de: { box: 0, slot: 0 }, para: { party: 1 }, ref: "k2x9" };

  assert.equal((await write(MOVE, { cookies: {} })).status, 401);
  assert.equal((await write(MOVE, { cookies: login("100000000000000099", "Visita") })).status, 404);
  assert.match((await write(MOVE)).body.erro, /bot não está respondendo/, "bot fora do ar: o erro na hora");
  await call("/api/bot/pedidos", bot);
  for (const bad of [{ ...MOVE, versao: "" }, { ...MOVE, de: { box: 14, slot: 0 } }, { ...MOVE, para: { party: 6 } }, { ...MOVE, ref: 5 }, { acao: "pcnome", versao: "a", caixa: 14, nome: "X" }, { acao: "pcpapel", versao: "a", caixa: 0, papel: 16 }, { acao: "partir", versao: "a" }]) {
    const reply = await write(bad);
    assert.deepEqual([reply.status, reply.body.erro], [400, "Pedido do PC inválido. Atualize a página e tente de novo."], JSON.stringify(bad));
  }

  // dois pedidos juntos (duas abas): os dois vão ao bot, sem tirar a vez um do outro nem do pedido de viagem
  const first = await write(MOVE);
  const second = await write({ acao: "pcnome", versao: "abc123", caixa: 2, nome: "FOGO" });
  assert.deepEqual([first.status, second.status], [202, 202]);
  assert.equal((await call("/api/eu/visual", { method: "POST", body: { visual: (await call("/api/eu/visual")).body.padrao } })).body.ok, true);
  const asked = (await call("/api/bot/pedidos", bot)).body.pedidos as { id: string; userId: string; acao: string }[];
  assert.deepEqual(asked.map((entry) => entry.acao).sort(), ["pcmover", "pcnome", "visual"]);
  const move = asked.find((entry) => entry.acao === "pcmover")!;
  assert.deepEqual(move, { ...MOVE, id: first.body.pedido, userId: LEAF.userId, at: (move as unknown as { at: number }).at });
  const rename = asked.find((entry) => entry.acao === "pcnome")!;

  // nada muda antes da resposta do bot; a resposta com o userId de outro não vale
  const pending = await call("/api/eu/pc", { search: new URLSearchParams({ pedido: first.body.pedido }), signal: AbortSignal.abort() });
  assert.deepEqual(pending.body, { jogo: true, pedido: first.body.pedido });
  const answer = (resultados: unknown[]) => call("/api/bot/resultados", { method: "POST", ...bot, body: { resultados } });
  const moved = { ...leafPc, versao: "def456", equipe: [mon("Pika"), mon("FOGO0")] };
  assert.equal((await answer([{ id: move.id, userId: RED.userId, aviso: "FOGO0 entrou na equipe.", pc: moved }])).body.recebidos, 0);
  assert.equal((await answer([{ id: move.id, userId: LEAF.userId, aviso: "FOGO0 entrou na equipe.", pc: moved }])).body.recebidos, 1);
  assert.equal((await answer([{ id: move.id, userId: LEAF.userId, erro: "de novo" }])).body.recebidos, 0, "a mesma resposta não entra duas vezes");
  const done = await call("/api/eu/pc", { search: new URLSearchParams({ pedido: first.body.pedido }) });
  assert.deepEqual([done.body.aviso, done.body.pc.versao, done.body.pc.equipe.length], ["FOGO0 entrou na equipe.", "def456", 2]);
  // a leitura do PC já sai com o PC novo (sem pedir ao bot), e o Red não acha o pedido da Leaf
  assert.equal((await call("/api/eu/pc", { signal: AbortSignal.abort() })).body.pc.versao, "def456");
  assert.match((await call("/api/eu/pc", { cookies: red, search: new URLSearchParams({ pedido: first.body.pedido }) })).body.erro, /não existe mais/);
  // o segundo pedido: o bot recusou pela versão e mandou o PC de agora
  assert.equal((await answer([{ id: rename.id, userId: LEAF.userId, erro: "O seu PC mudou desde que a página abriu.", pc: moved }])).body.recebidos, 1);
  const refused = await call("/api/eu/pc", { search: new URLSearchParams({ pedido: second.body.pedido }) });
  assert.deepEqual([refused.body.erro, refused.body.aviso, refused.body.pc.versao], ["O seu PC mudou desde que a página abriu.", undefined, "def456"]);
  // a resposta do PC de escrita não vira resultado de viagem
  assert.equal((await call("/api/eu/visual")).body.resultado, null);
  // a escrita que o bot responde na hora volta na própria resposta do POST
  const quick = call("/api/eu/pc", { method: "POST", body: { acao: "pcpapel", versao: "def456", caixa: 0, papel: 3 } });
  const paper = ((await call("/api/bot/pedidos", bot)).body.pedidos as { id: string; acao: string }[]).find((entry) => entry.acao === "pcpapel")!;
  await answer([{ id: paper.id, userId: LEAF.userId, aviso: "Papel de parede de FOGO: Savana.", pc: { ...moved, versao: "ghi789" } }]);
  const answered = await quick;
  assert.deepEqual([answered.status, answered.body.aviso, answered.body.pc.versao], [200, "Papel de parede de FOGO: Savana.", "ghi789"]);
});

test("Pokémon Box: a escrita que o bot não respondeu cai em 30 s com o aviso; se ele responder depois, o PC novo aparece", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    const requests = new TravelRequests();
    await requests.next(0);
    const sent = (await requests.pcWrite(LEAF.userId, { acao: "pcpapel", versao: "a1", caixa: 0, papel: 2 })) as { pedido: string };
    assert.ok(sent.pedido);
    const [write] = requests.take();
    assert.deepEqual([write!.acao, write!.caixa, write!.papel], ["pcpapel", 0, 2]);
    assert.equal(await requests.pcWriteOf(LEAF.userId, sent.pedido), undefined);
    mock.timers.tick(31_000);
    assert.match(((await requests.pcWriteOf(LEAF.userId, sent.pedido)) as { erro: string }).erro, /bot não respondeu.*Confira o PC/);
    assert.equal(requests.answer({ resultados: [{ id: write!.id, userId: LEAF.userId, aviso: "ok", pc: { ...leafPc, versao: "b2" } }] }), 1);
    assert.equal(((await requests.pcOf(LEAF.userId)) as { pc: { versao: string } }).pc.versao, "b2");
    // até 4 escritas esperando o bot por pessoa
    await requests.next(0);
    for (let index = 0; index < 4; index++) assert.ok("pedido" in (await requests.pcWrite(LEAF.userId, { acao: "pcpapel", versao: "b2", caixa: 0, papel: index })));
    assert.match(((await requests.pcWrite(LEAF.userId, { acao: "pcpapel", versao: "b2", caixa: 0, papel: 9 })) as { erro: string }).erro, /Espere o bot/);
    assert.ok("pedido" in (await requests.pcWrite(RED.userId, { acao: "pcpapel", versao: "b2", caixa: 0, papel: 9 })), "o limite é de cada um");
    mock.timers.tick(125_000);
    await requests.next(0);
    assert.match(((await requests.pcWriteOf(LEAF.userId, sent.pedido)) as { erro: string }).erro, /não existe mais/, "sai da memória em 2 minutos");
  } finally {
    mock.timers.reset();
  }
});

