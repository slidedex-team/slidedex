import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { buildCommands } from "../commands/index.js";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { checkTyped, nextClick, shotScale, walkTo, type Gender, type Lessons } from "./client/tutorial.js";
import { isOpen } from "./gate.js";
import { createSite } from "./server.js";

const FOLDER = path.join(paths.assets, "tutorial");
const recorded = existsSync(path.join(FOLDER, "aulas.json"));
const skip = !recorded && "sem as aulas gravadas (npx tsx tools/site/tutorial.ts)";
const lessons = () => JSON.parse(readFileSync(path.join(FOLDER, "aulas.json"), "utf8")) as Lessons;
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
  const page = readFileSync(path.join(paths.root, "src/site/client/pages/Tutorial.tsx"), "utf8");
  const pairs = [...page.matchAll(/(?:comando: |\[)"\.(\w+)", (?:atalhos: )?\[([^\]]*)\]/g)].map((match) => [match[1]!, [...match[2]!.matchAll(/"([^"]+)"/g)].map((name) => name[1]!)] as const);
  assert.equal(pairs.length, 9, "quatro aulas com comando e cinco comandos na última");
  const commands = buildCommands();
  for (const [name, aliases] of pairs) for (const alias of [name, ...aliases]) assert.equal(commands.find((command) => command.name === alias || command.aliases?.includes(alias))?.name, name, alias);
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

test("tutorial: toda aula gravada chega ao fim só com os cliques que piscam, e nenhuma tela leva ao vazio", { skip }, () => {
  const all = lessons();
  for (const name of ["cadastro", "andar", "batalha", "curar"] as const)
    for (const gender of GENDERS) {
      const { inicio, telas, metas } = all[name][gender];
      assert.ok(metas.length >= 2, name);
      for (const [id, node] of Object.entries(telas)) {
        const controls = node.blocos.flatMap((block) => (block.t === "row" ? block.items : []));
        for (const [key, to] of Object.entries(node.vai)) {
          assert.ok(telas[to], name + ": " + id + " leva a uma tela que não existe");
          // o clique gravado é um botão (ou uma opção) que está na tela e não está parado
          assert.ok(controls.some((control) => !control.off && (control.t === "button" ? control.id === key : control.options.some((option) => control.id + "=" + option.value === key))), name + ": " + id + " sem o botão " + key);
        }
      }
      let at = inicio;
      for (const goal of metas)
        for (let clicks = 0; !goal.includes(at); clicks++) {
          const key = nextClick(telas, at, goal);
          assert.ok(key && clicks < 30, name + " " + gender + ": o passo não tem caminho");
          at = telas[at]!.vai[key]!;
        }
    }
  for (const gender of GENDERS) {
    const city = all.viajar[gender];
    assert.equal(city.volta.length, city.largura * city.altura);
    const mart = city.portas.find((door) => door.nome === "Poké Mart")!;
    assert.ok(walkTo(city, mart.x, mart.y)!.length > 3, "dá para ir ao Poké Mart");
    for (const command of [".equipe", ".mochila", ".perfil", ".pokedex", ".ajuda"]) assert.ok(all.comandos[gender][command]?.blocos.length, command);
  }
});

test("tutorial: as imagens de todas as telas existem, sem nada do Discord que o site não sabe mostrar", { skip }, () => {
  const text = readFileSync(path.join(FOLDER, "aulas.json"), "utf8");
  const files = new Set(text.match(/[0-9a-f]{12}\.(?:png|gif)/g));
  assert.ok(files.size > 100);
  for (const file of files) assert.ok(existsSync(path.join(FOLDER, file)), file);
  assert.doesNotMatch(text, /<@|<#|<t:/, "menções e horários viram texto na gravação");
  assert.doesNotMatch(text, /123456789012345678/, "o ID de teste não vai para o site");
});

test("tutorial: a página, as aulas e as imagens abrem até para quem não entrou, sem nada de ninguém, e nada fora da pasta", { skip }, async () => {
  for (const open of ["/tutorial", "/img/tutorial/aulas.json"]) assert.ok(isOpen(open.split("/").filter(Boolean)), open);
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
  const book = await get("/img/tutorial/aulas.json", {});
  assert.equal(book.status, 200);
  assert.match(book.type!, /application\/json/);
  assert.ok(book.gzip!.length < book.body.length / 4, "vai comprimido");
  const image = await get("/img/tutorial/" + lessons().viajar.male.chao);
  assert.equal(image.status, 200);
  assert.match(image.cache!, /immutable/, "o nome é o do conteúdo");
  for (const bad of ["/img/tutorial/000000000000.png", "/img/tutorial/..%2Fsprites.json", "/img/tutorial/x.png", "/img/tutorial"]) assert.equal((await get(bad)).status, 404, bad);
});
