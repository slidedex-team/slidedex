import assert from "node:assert/strict";
import { test } from "node:test";
import { evolutionTarget } from "../domain/evolution/evolution.js";
import { createPokemon } from "../domain/pokemon/create.js";
import { seededRng } from "../domain/pokemon/rng.js";
import type { EvolutionData, ItemData } from "../domain/gamedata.js";
import { loadCatalog } from "./catalog.js";
import { itemDetail, itemsList, pokemonDetail, pokemonSummary, type EvolutionNode } from "./catalogData.js";
import { buildMapViews } from "./map.js";

const catalog = await loadCatalog();
/** Está na tabela do FireRed: o scraper só dá o texto de mochila de FRLG a quem está no items.json do pokefirered. */
const inFireRed = (item: ItemData) => Boolean(item.flavorText["firered-leafgreen"]);

test("onde encontrar: todo Pokémon de toda tabela do FireRed (mato, água, as três varas e Rock Smash) aparece, com as chances somando 100", () => {
  let tables = 0;
  for (const map of Object.values(catalog.world.maps)) {
    const encounters = map.encounters;
    if (!encounters) continue;
    const shown = catalog.encounters(map.id);
    for (const table of shown) assert.equal(table.rows.reduce((sum, row) => sum + row.chance, 0), 100, `${map.id} ${table.method}`);
    const methods = shown.map((table) => table.method);
    if (encounters.fishing) assert.deepEqual(methods.filter((method) => method.endsWith("-rod")), ["old-rod", "good-rod", "super-rod"], map.id);
    if (encounters.rockSmash) assert.ok(methods.includes("rock-smash"), map.id);
    for (const table of Object.values(encounters)) {
      tables++;
      for (const mon of table.mons) {
        const species = catalog.speciesConst(mon.species)!;
        const sources = catalog.speciesSources.get(species.dex) ?? [];
        assert.ok(sources.some((source) => source.map === map.id), `${species.name} em ${map.id}`);
      }
    }
  }
  assert.ok(tables > 100);
});

test("Pokédex do site: a página mostra o texto do FireRed e o do LeafGreen, e o resumo segue a versão de quem vê", () => {
  const bulbasaur = catalog.data.species(1)!;
  const [fireRed, leafGreen] = pokemonDetail(catalog, bulbasaur).textos;
  assert.deepEqual([fireRed!.fonte, leafGreen!.fonte], ["Pokédex do FireRed", "Pokédex do LeafGreen"]);
  assert.match(leafGreen!.texto, /semente estranha/);
  assert.equal(pokemonSummary(catalog, bulbasaur).texto, fireRed!.texto);
  assert.equal(pokemonSummary(catalog, bulbasaur, "firered").texto, fireRed!.texto);
  assert.equal(pokemonSummary(catalog, bulbasaur, "leafgreen").texto, leafGreen!.texto);
  const treecko = catalog.data.species(252)!;
  assert.equal(pokemonDetail(catalog, treecko).textos[0]!.fonte, "Pokédex de Kanto", "sem texto próprio no LeafGreen, um só");
  assert.equal(pokemonSummary(catalog, treecko, "leafgreen").texto, pokemonSummary(catalog, treecko).texto);
});

test("Pokédex do site: em Hoenn a página mostra o texto de cada versão, sem repetir o que é igual, e o resumo segue a de quem vê", () => {
  const texts = (dex: number) => Object.fromEntries(pokemonDetail(catalog, catalog.data.species(dex)!).textos.map((entry) => [entry.fonte, entry.texto]));
  const summary = (dex: number, edition?: "emerald" | "ruby" | "sapphire") => pokemonSummary(catalog, catalog.data.species(dex)!, edition).texto;
  const pikachu = texts(25);
  assert.deepEqual(Object.keys(pikachu), ["Pokédex do FireRed", "Pokédex do LeafGreen", "Pokédex do Emerald", "Pokédex do Ruby", "Pokédex do Sapphire"]);
  assert.match(pikachu["Pokédex do Ruby"]!, /Berry escurecida/);
  assert.match(pikachu["Pokédex do Sapphire"]!, /acorda sonolento/);
  assert.equal(summary(25, "ruby"), pikachu["Pokédex do Ruby"]);
  assert.equal(summary(25, "sapphire"), pikachu["Pokédex do Sapphire"]);
  assert.equal(summary(25, "emerald"), pikachu["Pokédex do Emerald"]);
  assert.equal(summary(25), pikachu["Pokédex do FireRed"]);
  const ivysaur = texts(2);
  assert.deepEqual(Object.keys(ivysaur).slice(2), ["Pokédex do Emerald", "Pokédex do Ruby e do Sapphire"], "igual nas duas, um só");
  assert.equal(summary(2, "ruby"), summary(2, "sapphire"));
  assert.deepEqual(Object.keys(texts(1)).slice(2), ["Pokédex de Hoenn"], "igual nas três, um só");
  for (const species of catalog.data.allSpecies) {
    const shown = pokemonDetail(catalog, species).textos.map((entry) => entry.texto);
    assert.equal(new Set(shown).size, shown.length, species.name);
  }
});

/** As evoluções da árvore da página (de onde, para onde e o texto). */
function edges(node: EvolutionNode, list: { from: string; to: string; como: string }[] = []) {
  for (const next of node.proximas) {
    list.push({ from: node.slug, to: next.para.slug, como: next.como });
    edges(next.para, list);
  }
  return list;
}

/** O motor do bot (FireRed, nível 100 e amizade no máximo) evolui por subir de nível em alguma hora do dia, como afterBattle chama. */
function levelUpEvolvesInFireRed(evolution: EvolutionData): boolean {
  const mon = { ...createPokemon(catalog.data, { species: evolution.from, level: 100, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(evolution.from)), friendship: 255 };
  return Array.from({ length: 24 }, (_, hour) => evolutionTarget(catalog.data, mon, { kind: "level-up", hour, nationalDex: true })).some((check) => check.evolves && check.species === evolution.to);
}

test("evoluções: as que o motor do FireRed nunca faz (dia, noite e Beleza) dizem isso na página, e só elas", () => {
  const timed = new Set(["friendship-day", "friendship-night", "beauty"]);
  const checked = new Set<string>();
  for (const species of catalog.species) {
    const tree = pokemonDetail(catalog, species).evolucao;
    if (!tree) continue;
    for (const edge of edges(tree)) {
      const from = catalog.speciesBySlug.get(edge.from)!;
      const to = catalog.speciesBySlug.get(edge.to)!;
      const evolution = catalog.data.evolutionsFrom(from.dex).find((entry) => entry.to === to.dex)!;
      const never = timed.has(evolution.method);
      if (never || evolution.method === "friendship" || evolution.method === "level") assert.equal(levelUpEvolvesInFireRed(evolution), !never, `${edge.from} -> ${edge.to}`);
      assert.equal(edge.como.includes("não acontece no FireRed"), never, `${edge.from} -> ${edge.to}: ${edge.como}`);
      checked.add(evolution.method);
    }
  }
  for (const method of [...timed, "friendship", "level"]) assert.ok(checked.has(method), method);
});

test("evoluções: o Shedinja só pede vaga na equipe, sem Poké Ball (CreateShedinja, evolution_scene.c:553)", () => {
  const nincada = catalog.speciesBySlug.get("nincada")!;
  const shedinja = edges(pokemonDetail(catalog, nincada).evolucao!).find((edge) => edge.to === "shedinja")!;
  assert.match(shedinja.como, /vaga na equipe/);
  assert.doesNotMatch(shedinja.como, /Poké Ball/);
});

test("itens: a lista do site só tem o que existe no FireRed (nada do Emerald, como o Magma Emblem e o Old Sea Map)", () => {
  const listed = itemsList(catalog).bolsos.flatMap((pocket) => pocket.itens.map((item) => item.slug));
  for (const slug of ["magma-emblem", "old-sea-map"]) {
    assert.ok(!listed.includes(slug), slug);
    assert.equal(catalog.itemByName.get(slug), undefined, slug);
  }
  for (const slug of listed) assert.ok(inFireRed(catalog.itemByName.get(slug)!), slug);
  assert.equal(listed.length, catalog.data.allItems.filter(inFireRed).length);
  assert.ok(listed.includes("tm01") && listed.includes("oaks-parcel"));
});

test("Pokédex do site: o Deoxys mostra os atributos base da forma Attack, os que o FireRed usa (sDeoxysBaseStats, pokemon.c:1642)", () => {
  const deoxys = catalog.data.species(386)!;
  const values = (rows: { valor: number }[]) => rows.map((row) => row.valor);
  assert.deepEqual(values(pokemonDetail(catalog, deoxys).atributos), [50, 180, 20, 150, 180, 20]);
  assert.deepEqual(values(pokemonSummary(catalog, deoxys).atributos), [50, 180, 20, 150, 180, 20]);
  assert.deepEqual(values(pokemonDetail(catalog, catalog.data.species(25)!).atributos), [35, 55, 30, 90, 50, 40]);
});

test("Pokédex do site: com o mesmo item nas duas vagas, o selvagem sempre segura (SetWildMonHeldItem, pokemon.c:6038)", () => {
  const held = (dex: number) => pokemonDetail(catalog, catalog.data.species(dex)!).itens.map((item) => [item.chance, item.slug]);
  assert.deepEqual(held(143), [["Sempre (100%)", "chesto-berry"]]);
  assert.deepEqual(held(12), [["Raro (5%)", "silver-powder"]]);
});

test("Pokédex do site: a eclosão vai de ciclos×256+1 a (ciclos+1)×256 passos (TryProduceOrHatchEgg, daycare.c:1157)", () => {
  const hatch = (dex: number) => pokemonDetail(catalog, catalog.data.species(dex)!).dados.find((fact) => fact.nome === "Eclosão")?.valor;
  assert.equal(hatch(1), "5.121 a 5.376 passos");
  assert.equal(hatch(129), "1.281 a 1.536 passos");
});

test("itens do site: o preço de loja só aparece no que algum Poké Mart vende; o resto mostra só a venda (BuyMenu e SellItem)", () => {
  const tiles = (name: string) => Object.fromEntries(itemDetail(catalog, catalog.itemByName.get(name)!).quadros.map((tile) => [tile.nome, tile.valor]));
  assert.equal(tiles("nugget")["Preço na loja"], "Nenhuma loja vende");
  assert.equal(tiles("nugget")["Vende por"], "₽5.000");
  assert.equal(tiles("potion")["Preço na loja"], "₽300");
  // o 2º andar da Celadon Dept. Store tem dois balcões: o das TMs e o dos itens
  assert.equal(tiles("tm05")["Preço na loja"], "₽1.000");
  assert.equal(tiles("hp-up")["Preço na loja"], "₽9.800");
  const listed = new Map(itemsList(catalog).bolsos.flatMap((pocket) => pocket.itens.map((item) => [item.slug, item.preco])));
  assert.equal(listed.get("nugget"), null);
  assert.equal(listed.get("potion"), 300);
});

test("mapa do site: cada balcão do 2º andar da Celadon Dept. Store mostra a própria lista (itens ou TMs)", async () => {
  const view = (await buildMapViews(catalog)).views.find((entry) => entry.id === "MAP_CELADON_CITY_DEPARTMENT_STORE_2F")!;
  const shops = view.markers.filter((marker) => marker.shop).map((marker) => marker.shop!.map((entry) => entry.name));
  assert.equal(shops.length, 2);
  assert.ok(shops.some((shop) => shop.includes("tm05") && !shop.includes("potion")));
  assert.ok(shops.some((shop) => shop.includes("great-ball") && !shop.includes("tm05")));
});
