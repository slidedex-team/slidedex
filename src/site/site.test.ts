import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { esc, html } from "./html.js";
import { createSite } from "./server.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

test("html escapa o que vem de fora e não escapa trechos prontos", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(html`<b>${"<i>"}</b>${html`<i>ok</i>`}`.value, "<b>&lt;i&gt;</b><i>ok</i>");
});

test("site: páginas, imagens e o mapa de Pallet Town até Viridian City", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite();
  const get = (url: string) => site.handle(url, new URLSearchParams());
  for (const url of ["/", "/mapa", "/pokedex", "/pokedex/pikachu", "/pokedex/25", "/golpes", "/golpes/thunderbolt", "/itens", "/itens/potion", "/itens/tm24", "/comandos"]) {
    const reply = await get(url);
    assert.equal(reply.status, 200, url);
    assert.match(reply.type, /text\/html/);
  }
  assert.equal((await get("/nada")).status, 404);
  assert.equal((await get("/img/pokemon/..%2f..%2fpackage.json/front.png")).status, 404);
  for (const url of ["/img/map/kanto.png", "/img/pokemon/bulbasaur/front.png", "/img/pokemon/bulbasaur/icon.png", "/img/item/poke-ball.png", "/img/item/tm24.png"]) {
    const reply = await get(url);
    assert.equal(reply.status, 200, url);
    assert.equal(reply.type, "image/png");
  }

  const region = site.views.find((view) => view.id === "kanto")!;
  const playable = region.areas.filter((area) => !area.soon).map((area) => area.label);
  assert.deepEqual(playable.sort(), ["Pallet Town", "Route 1", "Route 22", "Viridian City"]);
  const lab = region.markers.find((marker) => marker.title === "Entrada: Laboratório do Prof. Oak");
  assert.equal(lab?.go?.view, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB");
  assert.ok(region.markers.some((marker) => marker.title === "Entrada: Ginásio de Viridian" && marker.soon));
  const route1 = region.areas.find((area) => area.map === "MAP_ROUTE1")!;
  assert.deepEqual(route1.encounters[0]?.rows.map((row) => [row.name, row.chance]), [["pidgey", 50], ["rattata", 50]]);

  const mart = site.views.find((view) => view.id === "MAP_VIRIDIAN_CITY_MART")!;
  assert.deepEqual(mart.markers.find((marker) => marker.shop)?.shop?.map((entry) => entry.name), ["poke-ball", "potion", "antidote", "paralyze-heal"]);
  const exit = mart.markers.find((marker) => marker.kind === "door");
  assert.equal(exit?.go?.view, "kanto");

  const pidgey = (await get("/pokedex/pidgey")).body.toString();
  assert.match(pidgey, /Route 1/);
  assert.match(pidgey, /No mato, níveis 2 a 5, 50% de chance/);
  const potion = (await get("/itens/potion")).body.toString();
  assert.match(potion, /À venda por ₽300/);
});
