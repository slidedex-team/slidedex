import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildCommands } from "../commands/index.js";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { CHAPTERS, LESSONS } from "./client/lessons.js";
import { checkTyped, nextClick, shotScale, walkTo, type City, type Gender, type Recorded, type Screen } from "./client/tutorial.js";
import { isOpen } from "./gate.js";
import { byteRange, send } from "./http.js";
import { ICONS } from "./icons.js";
import { createSite } from "./server.js";

const FOLDER = path.join(paths.assets, "tutorial");
const recorded = existsSync(path.join(FOLDER, "cadastro.json"));
const skip = !recorded && "sem as aulas gravadas (npx tsx tools/site/tutorial.ts)";
const read = (id: string) => readFileSync(path.join(FOLDER, id + ".json"), "utf8");
const book = <T,>(id: string) => JSON.parse(read(id)) as Record<Gender, T>;
const GENDERS: Gender[] = ["male", "female"];
const screen = (vai: Record<string, string>) => ({ blocos: [], vai });

test("tutorial: o próximo clique é o do caminho mais curto até o passo, de qualquer tela", () => {
  const telas = { quarto: screen({ cima: "quarto2", direita: "escada" }), quarto2: screen({ baixo: "quarto" }), escada: screen({ desce: "sala" }), sala: screen({ sobe: "escada" }), solta: screen({}) };
  assert.equal(nextClick(telas, "quarto", ["sala"]), "direita");
  assert.equal(nextClick(telas, "quarto2", ["sala"]), "baixo");
  assert.equal(nextClick(telas, "escada", ["sala"]), "desce");
  assert.equal(nextClick(telas, "sala", ["sala"]), undefined, "o passo já está feito");
  assert.equal(nextClick(telas, "solta", ["sala"]), undefined, "sem saída não pisca nada");
});

test("tutorial: o caminho do mapa sai do início e vai de bloco em bloco", () => {
  // 3 × 2: início em (0, 0); (2, 1) é parede
  const city = { largura: 3, inicio: { x: 0, y: 0 }, volta: [-1, 0, 1, 0, 1, -1] };
  assert.deepEqual(walkTo(city, 2, 0), [{ x: 1, y: 0 }, { x: 2, y: 0 }]);
  assert.deepEqual(walkTo(city, 0, 0), []);
  assert.equal(walkTo(city, 2, 1), undefined);
  assert.equal(walkTo(city, 9, 9), undefined);
});

test("tutorial: o que a pessoa digita é corrigido letra por letra, e os atalhos do bot também valem", () => {
  const check = (text: string) => checkTyped(text, ".cadastro", ["iniciar", "registrar"]);
  assert.deepEqual(check(""), { done: false });
  assert.deepEqual(check(".cad"), { done: false }, "certo até aqui: nada em vermelho");
  for (const text of [".cadastro", ".Cadastro", ".cadastro ", ".iniciar"]) assert.deepEqual(check(text), { done: true }, text);
  assert.deepEqual(check(".cadaxtro"), { done: false, wrongAt: 5, hint: "Aqui é a letra S: .cadastro" });
  assert.deepEqual(check(".cadastroo"), { done: false, wrongAt: 9, hint: "Sobrou letra: é só .cadastro" });
  assert.deepEqual(check("cadastro"), { done: false, wrongAt: 0, hint: "Falta o ponto no começo: .cadastro" });
  assert.deepEqual(check("/cadastro"), { done: false, wrongAt: 0, hint: "Aqui o comando começa com ponto: .cadastro" });
  assert.equal(check(".inixiar").hint, "Aqui é a letra C: .iniciar", "a dica é do atalho que a pessoa está escrevendo");
});

test("tutorial: os atalhos aceitos nas aulas são os do bot", async () => {
  const pairs = LESSONS.flatMap((lesson) => [...(lesson.comando ? [[lesson.comando.slice(1), lesson.atalhos ?? []] as const] : []), ...(lesson.pratica ?? []).map(([name, aliases]) => [name.slice(1), aliases] as const)]);
  assert.ok(pairs.length >= 20);
  const commands = buildCommands();
  // a aula dos atalhos digita o comando com o que vem depois (".mochila bolas"): vale o nome, a primeira palavra
  const first = (typed: string) => typed.split(" ")[0]!;
  for (const [name, aliases] of pairs) for (const alias of [name, ...aliases].map(first)) assert.equal(commands.find((command) => command.name === alias || command.aliases?.includes(alias))?.name, first(name), alias);
});

test("tutorial: a imagem cabe no espaço e cada pixel do jogo cai em pixels inteiros da tela", () => {
  const image = { w: 720, h: 480 };
  assert.equal(shotScale({ w: 800, h: 500 }, image, 1), 1);
  assert.equal(shotScale({ w: 700, h: 500 }, image, 1) * 3, 2, "2 pixels por pixel do jogo");
  for (const density of [1, 2, 3])
    for (const w of [340, 500, 760, 1200]) {
      const scale = shotScale({ w, h: 900 }, image, density);
      assert.ok(scale * image.w <= w, w + "@" + density);
      assert.ok(Number.isInteger(Math.round(scale * 3 * density * 2000) / 1000), "no máximo meio pixel");
    }
});

test("tutorial: o curso tem todos os capítulos, sem aula repetida, e os textos cabem na faixa", () => {
  assert.equal(new Set(LESSONS.map((lesson) => lesson.id)).size, LESSONS.length);
  for (const chapter of CHAPTERS) {
    assert.ok(chapter.icone in ICONS, chapter.icone);
    assert.ok(chapter.aulas.length >= 3 && chapter.aulas.length <= 9, chapter.id);
  }
  for (const lesson of LESSONS) {
    assert.match(lesson.id, /^[a-z]+$/, "o endereço da gravação");
    for (const text of [...lesson.passos, lesson.fim]) assert.ok(text.length <= 44, lesson.id + ": " + text);
    if (lesson.pratica) assert.equal(lesson.pratica.length, lesson.passos.length, lesson.id);
  }
});

test("tutorial: toda aula gravada chega ao fim só com os cliques que piscam, de qualquer tela, e nenhuma tela leva ao vazio", { skip }, () => {
  for (const lesson of LESSONS)
    for (const gender of GENDERS) {
      const name = lesson.id + " " + gender;
      if (lesson.cidade) {
        const city = book<City>(lesson.id)[gender];
        assert.equal(city.volta.length, city.largura * city.altura);
        const mart = city.portas.find((door) => door.nome === "Poké Mart")!;
        assert.ok(walkTo(city, mart.x, mart.y)!.length > 3, "dá para ir ao Poké Mart");
        continue;
      }
      if (lesson.pratica) {
        const screens = book<Record<string, Screen>>(lesson.id)[gender];
        for (const [command] of lesson.pratica) assert.ok(screens[command]?.blocos.length, command);
        continue;
      }
      const { inicio, telas, metas } = book<Recorded>(lesson.id)[gender];
      assert.equal(metas.length, lesson.passos.length - (lesson.comando ? 1 : 0) - (lesson.solto ? 1 : 0), name + ": um texto para cada passo");
      for (const [id, node] of Object.entries(telas)) {
        const controls = node.blocos.flatMap((block) => (block.t === "row" ? block.items : []));
        for (const [key, to] of Object.entries(node.vai)) {
          assert.ok(telas[to], name + ": " + id + " leva a uma tela que não existe");
          // o clique gravado é um botão (ou uma opção) que está na tela e não está parado
          assert.ok(controls.some((control) => !control.off && (control.t === "button" ? control.id === key : control.options.some((option) => control.id + "=" + option.value === key))), name + ": " + id + " sem o botão " + key);
        }
        assert.ok(metas.at(-1)!.includes(id) || nextClick(telas, id, metas.at(-1)!), name + ": " + id + " não chega ao fim");
      }
      let at = inicio;
      for (const goal of metas)
        for (let clicks = 0; !goal.includes(at); clicks++) {
          const key = nextClick(telas, at, goal);
          assert.ok(key && clicks < 40, name + ": o passo não tem caminho");
          at = telas[at]!.vai[key]!;
        }
    }
});

test("tutorial: as imagens de todas as telas existem, sem nada do Discord que o site não sabe mostrar", { skip }, () => {
  const text = LESSONS.map((lesson) => read(lesson.id)).join("");
  const files = new Set(text.match(/[0-9a-f]{12}\.webp/g));
  assert.ok(files.size > 100);
  for (const file of files) assert.ok(existsSync(path.join(FOLDER, file)), file);
  assert.doesNotMatch(text, /<@|<#|<t:/, "menções e horários viram texto na gravação");
  assert.doesNotMatch(text, /[1-3]23456789012345678/, "os IDs de teste não vão para o site");
});

test("trailer: o vídeo abre para qualquer um e sai aos pedaços (Range), como o Discord pede", async (t) => {
  assert.ok(isOpen(["trailer", "teaser.mp4"]) && !isOpen(["trailer"]));
  assert.deepEqual(byteRange("bytes=0-1", 10), { start: 0, end: 1 });
  assert.deepEqual(byteRange("bytes=4-", 10), { start: 4, end: 9 });
  assert.deepEqual(byteRange("bytes=-3", 10), { start: 7, end: 9 });
  assert.deepEqual(byteRange("bytes=0-99", 10), { start: 0, end: 9 });
  assert.equal(byteRange("bytes=10-", 10), null);
  assert.equal(byteRange(undefined, 10), undefined);
  const folder = await mkdtemp(path.join(tmpdir(), "trailer-"));
  const file = path.join(folder, "teaser.mp4");
  await writeFile(file, "0123456789");
  const server = createServer((request, response) => send(request, response, { status: 200, type: "video/mp4", body: Buffer.alloc(0), cache: "public", file: { path: file, size: 10 } }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.close();
    await rm(folder, { recursive: true, force: true });
  });
  const get = (init: RequestInit = {}) => fetch("http://127.0.0.1:" + (server.address() as AddressInfo).port, { ...init, headers: { connection: "close", ...(init.headers as Record<string, string> | undefined) } });
  const whole = await get();
  assert.deepEqual([whole.status, whole.headers.get("accept-ranges"), whole.headers.get("content-length"), await whole.text()], [200, "bytes", "10", "0123456789"]);
  const part = await get({ headers: { range: "bytes=2-4" } });
  assert.deepEqual([part.status, part.headers.get("content-range"), await part.text()], [206, "bytes 2-4/10", "234"]);
  const out = await get({ headers: { range: "bytes=50-" } });
  assert.deepEqual([out.status, out.headers.get("content-range")], [416, "bytes */10"]);
  assert.equal(await (await get({ method: "HEAD" })).text(), "");
});

test("tutorial: a página, as aulas e as imagens abrem até para quem não entrou, sem nada de ninguém, e nada fora da pasta", { skip }, async () => {
  for (const open of ["/tutorial", "/img/tutorial/batalha.json"]) assert.ok(isOpen(open.split("/").filter(Boolean)), open);
  for (const closed of ["/tutorial/x", "/img/tutorial", "/img/tutorial/a/b.png", "/comandos"]) assert.ok(!isOpen(closed.split("/").filter(Boolean)), closed);
  const env = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test", DISCORD_GUILD_ID: "111111111111111111" };
  const ash = parseCookies(sessionCookie(authConfig(env)!, { id: "123456789012345678", name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const site = await createSite({ env });
  const get = (pathname: string, cookies = ash) => site.handle({ method: "GET", pathname, search: new URLSearchParams(), cookies });
  const page = await get("/tutorial", {});
  assert.equal(page.status, 200);
  assert.match(page.cache!, /private/, "com login a página muda");
  assert.doesNotMatch(String(page.body), /"\/api\//, "sem login a casca não leva dado nenhum");
  assert.match(String((await get("/tutorial")).body), /"\/api\/eu"/, "quem entrou tem o cabeçalho dele");
  const lesson = await get("/img/tutorial/batalha.json", {});
  assert.equal(lesson.status, 200);
  assert.match(lesson.type!, /application\/json/);
  assert.ok(lesson.gzip!.length < lesson.body.length / 4, "vai comprimido");
  const image = await get("/img/tutorial/" + book<City>("viajar").male.chao);
  assert.equal(image.status, 200);
  assert.match(image.cache!, /immutable/, "o nome é o do conteúdo");
  for (const bad of ["/img/tutorial/000000000000.webp", "/img/tutorial/nada.json", "/img/tutorial/..%2Fsprites.json", "/img/tutorial/x.png", "/img/tutorial"]) assert.equal((await get(bad)).status, 404, bad);
});
