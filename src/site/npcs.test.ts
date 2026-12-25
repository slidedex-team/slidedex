import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { loadTrainerCatalog } from "../domain/trainers/index.js";
import { loadCatalog } from "./catalog.js";
import { buildMapViews } from "./map.js";
import { npcDetail } from "./npcData.js";
import { buildNpcs } from "./npcs.js";
import { createSite, type SiteRequest } from "./server.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
/** Quem entrou com o Discord (o site só abre com login): sem jogo e sem servidor em comum com ninguém do teste. */
const VISITOR = parseCookies(sessionCookie(authConfig(ENV)!, { id: "100000000000000099", name: "Visita", avatar: null, guilds: ["999999999999999999"] }).split(";")[0]);
const request = (pathname: string, extra: Partial<SiteRequest> = {}): SiteRequest => ({ method: "GET", pathname, search: new URLSearchParams(), cookies: VISITOR, ...extra });

/** Os dados que a casca da página leva para o React (o JSON do <script id="boot">). */
const bootOf = (page: string) => JSON.parse(/<script type="application\/json" id="boot">(.*?)<\/script>/s.exec(page)![1]!) as { dados: Record<string, { status: number; body: any }> };

test("site: NPCs com filtros, a página de cada treinador, as imagens e a central de consulta", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string) => site.handle(request(url));
  const json = async (url: string) => JSON.parse((await get(url)).body.toString());

  const list = await get("/npcs");
  assert.equal(list.status, 200);
  // a casca já leva a lista (a primeira pintura é a certa, sem esperar a API)
  const data = bootOf(list.body.toString()).dados["/api/npcs"]!.body;
  assert.deepEqual(data, await json("/api/npcs"));
  // os filtros: tipo, lugar e classe de treinador
  assert.deepEqual(data.tipos.map((kind: { id: string }) => kind.id).sort(), ["elite", "lider", "loja", "pessoa", "rival", "treinador"]);
  assert.ok(data.lugares.some((place: { id: string; nome: string }) => place.id === "pewter-city" && place.nome === "Pewter City"));
  assert.ok(data.classes.some((kind: { id: string; nome: string }) => kind.id === "lider" && kind.nome === "Líder"));
  // o Brock: líder em Pewter, com o link para o marcador dele no mapa, a equipe e o prêmio
  const brock = data.npcs.find((npc: { slug?: string }) => npc.slug === "lider-brock");
  assert.equal(brock.tipo, "lider");
  // o botão dos avisos do Discord abre a página pelo treinador do jogo, com a da revanche na mesma pessoa
  assert.equal((await json("/api/npcs/TRAINER_LEADER_BROCK")).slug, "lider-brock");
  assert.equal((await get("/npcs/TRAINER_LEADER_BROCK")).status, 200);
  const known = new Set((await loadTrainerCatalog()).version("firered-leafgreen").trainers.filter((trainer) => trainer.party.length && (trainer.locations.length || trainer.rematch) && /RIVAL|LEADER|ELITE_FOUR|CHAMPION|ROCKET/.test(trainer.id)).map((trainer) => trainer.id));
  const missing: string[] = [];
  for (const id of known) if ((await get("/api/npcs/" + id)).status !== 200) missing.push(id);
  assert.deepEqual(missing, []);
  assert.equal(brock.lugarId, "pewter-city");
  assert.equal(brock.classeId, "lider");
  assert.match(brock.link, /^\/mapa\?local=MAP_PEWTER_CITY_GYM&npc=MAP_PEWTER_CITY_GYM%3A/);
  assert.deepEqual(brock.equipe.map((mon: { slug: string }) => mon.slug), ["geodude", "onix"]);
  assert.equal(brock.premio, 1400);
  // quem só conversa também está lá, sem página própria, com o link para o mapa
  assert.ok(data.npcs.some((npc: { tipo: string; lugarId: string; slug?: string }) => npc.tipo === "pessoa" && npc.lugarId === "pallet-town" && !npc.slug));
  assert.ok(data.npcs.some((npc: { tipo: string; lugarId: string }) => npc.tipo === "loja" && npc.lugarId === "viridian-city"));

  const page = await get("/npcs/lider-brock");
  assert.equal(page.status, 200);
  const html = page.body.toString();
  assert.match(html, /<title>Líder Brock · SlideDex<\/title>/);
  const detail = bootOf(html).dados["/api/npcs/lider-brock"]!.body;
  assert.equal(detail.foto, "leader-brock");
  assert.equal(detail.insignia, "Boulder Badge");
  assert.ok(detail.lutas[0].equipe.some((mon: { golpes: { slug: string }[] }) => mon.golpes.some((move) => move.slug === "rock-tomb")));
  assert.ok(detail.falas.some((line: { quando: string }) => line.quando === "Antes da batalha"));
  // o rival: uma equipe para cada inicial
  const rival = await json("/api/npcs/rival-blue");
  assert.equal(rival.lutas.filter((battle: { titulo: string }) => /Se você escolheu o (Bulbasaur|Charmander|Squirtle)/.test(battle.titulo)).length, 3);
  assert.equal((await get("/npcs/ninguem")).status, 404);
  assert.equal((await get("/api/npcs/ninguem")).status, 404);

  for (const url of ["/img/npc/hiker.png", "/img/treinador/leader-brock.png"]) {
    const reply = await get(url);
    assert.equal(reply.status, 200, url);
    assert.equal(reply.type, "image/png");
  }
  assert.equal((await get("/img/npc/..%2fnada.png")).status, 404);
  assert.equal((await get("/img/treinador/..%2f..%2fpackage.json")).status, 404);
});


test("NPCs: o item que cada Pokémon do treinador segura (heldItem de trainer_parties.h) aparece na equipe, como a Sitrus Berry do Blastoise do Campeão", async () => {
  const catalog = await loadCatalog();
  const trainers = await loadTrainerCatalog();
  const npcs = buildNpcs(catalog, await buildMapViews(catalog), trainers);
  const shown = new Set(npcs.flatMap((npc) => npc.battles.flatMap((battle) => battle.team.map((mon) => mon.slug + "|" + mon.level + "|" + (mon.item?.name ?? "")))));
  const held = trainers.version("firered-leafgreen").trainers.filter((trainer) => trainer.party.length && !(trainer.rematch && trainer.rematch.tier > 0) && trainer.locations.some((location) => location.via !== "rematch")).flatMap((trainer) => trainer.party.filter((mon) => mon.heldItem));
  assert.ok(held.length >= 15);
  for (const mon of held) assert.ok(shown.has(mon.speciesName + "|" + mon.level + "|" + mon.heldItem), mon.speciesName + " nv. " + mon.level + " com " + mon.heldItem);
  const champion = npcs.find((npc) => npc.kind === "elite" && npc.battles.some((battle) => battle.team.some((mon) => mon.slug === "blastoise" && mon.level === 63)))!;
  const blastoise = champion.battles.flatMap((battle) => battle.team).find((mon) => mon.slug === "blastoise" && mon.level === 63)!;
  assert.deepEqual(blastoise.item, { name: "sitrus-berry", label: catalog.itemByName.get("sitrus-berry")!.displayName });
});

test("NPCs: todo treinador de object event (o script começa no trainerbattle, como os da Route 3 em data/scripts/trainers.inc) tem a equipe de trainer_parties.h", async () => {
  const catalog = await loadCatalog();
  const trainers = await loadTrainerCatalog();
  const npcs = buildNpcs(catalog, await buildMapViews(catalog), trainers);
  const byOid = new Map(npcs.filter((npc) => npc.oid).map((npc) => [npc.oid!, npc]));
  const { scripts } = catalog.world.scripts;
  let route3 = 0;
  for (const map of Object.values(catalog.world.maps)) {
    for (const object of map.objects) {
      const [command, id] = scripts[object.script]?.[0] ?? [];
      if (command !== "trainerbattle_single" && command !== "trainerbattle_double") continue;
      const trainer = trainers.trainer("firered-leafgreen", id!);
      if (!trainer?.party.length) continue;
      const team = trainer.party.map((mon) => mon.speciesName + mon.level).join();
      const hasTeam = (npc: (typeof npcs)[number]) => npc.battles.some((battle) => battle.team.map((mon) => mon.slug + mon.level).join() === team);
      // a dupla (trainerbattle_double) são dois object events para um treinador só: a página mostra um deles
      const npc = command === "trainerbattle_double" ? npcs.find((other) => other.map === map.id && hasTeam(other)) : byOid.get(map.id + ":" + object.id);
      assert.ok(npc, map.id + ":" + object.id + " " + id + " não está na página de NPCs");
      assert.ok(hasTeam(npc), map.id + " " + id + " sem a equipe");
      if (map.id === "MAP_ROUTE3") route3++;
    }
  }
  assert.equal(route3, 8);
});

test("NPCs: os itens que o treinador usa na batalha (.items de trainers.h), como as 4 Full Restore do Campeão e as 2 Hyper Potion e a Full Heal do Koga", async () => {
  const catalog = await loadCatalog();
  const trainers = await loadTrainerCatalog();
  const npcs = buildNpcs(catalog, await buildMapViews(catalog), trainers);
  const item = (slug: string, qtd: number) => ({ slug, nome: catalog.itemByName.get(slug)!.displayName, qtd });
  const koga = npcDetail(npcs.find((npc) => npc.kind === "lider" && npc.name === "Koga")!);
  assert.deepEqual(koga.lutas[0]!.itens, [item("hyper-potion", 2), item("full-heal", 1)]);
  const champion = npcDetail(npcs.find((npc) => npc.kind === "elite" && npc.className === "Campeão")!);
  assert.equal(champion.lutas.length, 3);
  for (const battle of champion.lutas) assert.deepEqual(battle.itens, [item("full-restore", 4)]);
  // quem não usa item não ganha a linha
  const brock = npcDetail(npcs.find((npc) => npc.kind === "lider" && npc.name === "Brock")!);
  assert.equal(brock.lutas[0]!.itens, undefined);
});

