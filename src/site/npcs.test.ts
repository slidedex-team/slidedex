import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { createSite, type SiteRequest } from "./server.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const request = (pathname: string, extra: Partial<SiteRequest> = {}): SiteRequest => ({ method: "GET", pathname, search: new URLSearchParams(), cookies: {}, ...extra });

test("site: NPCs com filtros, a página de cada treinador, as imagens e a central de consulta", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string) => site.handle(request(url));

  const list = await get("/npcs");
  assert.equal(list.status, 200);
  const body = list.body.toString();
  // a central de consulta: as quatro abas, com NPCs marcada
  assert.match(body, /<nav class="seg cat-tabs" aria-label="Catálogo">.*href="\/pokedex".*href="\/golpes".*href="\/itens".*href="\/npcs" aria-selected="true"/s);
  // os filtros: tipo (abas), lugar e classe de treinador
  for (const kind of ["treinador", "lider", "elite", "rival", "loja", "pessoa"]) assert.match(body, new RegExp('data-value="' + kind + '"'), kind);
  assert.match(body, /<select name="lugar"[^>]*>.*<option value="pewter-city">Pewter City<\/option>/s);
  assert.match(body, /<select name="classe"[^>]*>.*<option value="lider">Líder<\/option>/s);
  // o Brock: líder em Pewter, com o link para o marcador dele no mapa, a equipe e o prêmio
  const brock = /<article class="npc" data-q="[^"]*" data-tipo="lider" data-lugar="pewter-city" data-classe="lider">[\s\S]*?<\/article>/.exec(body.slice(body.indexOf("/npcs/lider-brock") - 2000))?.[0];
  assert.ok(brock, "o Brock aparece como líder de Pewter City");
  assert.match(brock!, /href="\/mapa\?local=MAP_PEWTER_CITY_GYM&amp;npc=MAP_PEWTER_CITY_GYM%3A[^"]+"/);
  assert.match(brock!, /\/img\/pokemon\/geodude\/icon\.png/);
  assert.match(brock!, /\/img\/pokemon\/onix\/icon\.png/);
  assert.match(brock!, /₽1\.400/);
  // quem só conversa também está lá, sem página própria, com o link para o mapa
  assert.match(body, /data-tipo="pessoa" data-lugar="pallet-town"/);
  assert.match(body, /data-tipo="loja" data-lugar="viridian-city"/);

  const page = await get("/npcs/lider-brock");
  assert.equal(page.status, 200);
  const detail = page.body.toString();
  assert.match(detail, /<title>Líder Brock · SlideDex<\/title>/);
  assert.match(detail, /\/img\/treinador\/leader-brock\.png/);
  assert.match(detail, /Boulder Badge/);
  assert.match(detail, /href="\/golpes\/rock-tomb"/);
  assert.match(detail, /Antes da batalha/);
  // o rival: uma equipe para cada inicial
  const rival = (await get("/npcs/rival-blue")).body.toString();
  assert.equal((rival.match(/Se você escolheu o (Bulbasaur|Charmander|Squirtle)/g) ?? []).length, 3);
  assert.equal((await get("/npcs/ninguem")).status, 404);

  for (const url of ["/img/npc/hiker.png", "/img/treinador/leader-brock.png"]) {
    const reply = await get(url);
    assert.equal(reply.status, 200, url);
    assert.equal(reply.type, "image/png");
  }
  assert.equal((await get("/img/npc/..%2fnada.png")).status, 404);
  assert.equal((await get("/img/treinador/..%2f..%2fpackage.json")).status, 404);

  // Golpes e Itens saíram do rodapé (estão nas abas da Pokédex)
  const home = (await get("/")).body.toString();
  assert.doesNotMatch(home.slice(home.indexOf('<footer class="foot">')), /href="\/golpes"|href="\/itens"/);
  assert.match((await get("/golpes")).body.toString(), /href="\/npcs"/);

  // o mapa: o botão de reabrir o painel com rótulo e o de recolher com dica
  const map = (await get("/mapa")).body.toString();
  assert.match(map, /id="panel-open" hidden aria-controls="panel-wrap"[^>]*>.*<span>Jogadores<\/span><span class="panel-n" id="panel-open-n">/s);
  assert.match(map, /id="panel-x" aria-label="Recolher o painel"[^>]*data-tip="Recolher"/);
});
