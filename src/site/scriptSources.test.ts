import assert from "node:assert/strict";
import { test } from "node:test";
import { INGAME_TRADES } from "../modules/campaign/ingameTrades.js";
import { ROAMER_LOCATIONS } from "../modules/campaign/roamer.js";
import { loadCatalog } from "./catalog.js";
import { buildMapViews } from "./map.js";
import { scriptMons, STARTER_BY_VAR } from "./scriptSources.js";

const catalog = await loadCatalog();
const { scripts } = catalog.world.scripts;
const prefixOf = (label: string) => label.split(/_EventScript_/)[0]!;
const mapOf = (label: string) => Object.values(catalog.world.maps).find((map) => map.name === prefixOf(label))?.id;
const sourcesOf = (species: string, map: string | undefined) => (catalog.speciesSources.get(catalog.speciesConst(species)!.dex) ?? []).filter((source) => source.map === map);
const nameOf = (species: string) => catalog.speciesConst(species)!.displayName;

test("onde encontrar: todo givemon, giveegg, setwildbattle e seteventmon do FireRed aparece no catálogo com o nível do script", () => {
  let checked = 0;
  for (const [label, commands] of Object.entries(scripts)) {
    const map = mapOf(label);
    commands.forEach(([command = "", target = "", level], index) => {
      if (!["givemon", "giveegg", "setwildbattle", "seteventmon"].includes(command)) return;
      // a batalha do Marowak fantasma (StartMarowakBattle) não deixa capturar: a bola desvia (BATTLE_TYPE_GHOST)
      if (commands.slice(index + 1).some(([next, name]) => next === "special" && name === "StartMarowakBattle")) {
        assert.deepEqual(sourcesOf(target, map), [], label);
        return;
      }
      const species = target.startsWith("SPECIES_")
        ? [target]
        : Object.entries(scripts)
            .filter(([other]) => prefixOf(other) === prefixOf(label))
            .flatMap(([, list]) => list.filter(([name, variable, value]) => name === "setvar" && variable === target && value?.startsWith("SPECIES_")).map(([, , value]) => value!));
      assert.ok(species.length, label);
      // com a espécie numa variável, o nível é o de algum givemon dela no mapa (no Game Corner cada prêmio tem o seu)
      const levels = target.startsWith("SPECIES_")
        ? [level]
        : Object.entries(scripts)
            .filter(([other]) => prefixOf(other) === prefixOf(label))
            .flatMap(([, list]) => list.filter(([name, variable]) => name === command && variable === target).map(([, , value]) => value));
      for (const mon of species) {
        const wants = command === "giveegg" ? ["choca no nível 5"] : levels.map((value) => "nível " + value);
        assert.ok(sourcesOf(mon, map).some((source) => wants.some((want) => source.detail.includes(want))), `${nameOf(mon)} em ${map} (${label}): ${wants.join(" ou ")}`);
        checked++;
      }
    });
  }
  assert.ok(checked >= 30, String(checked));
});

test("Game Corner: os prêmios do FireRed com o preço em fichas e o nível, e nada do LeafGreen (o Pinsir)", () => {
  const map = "MAP_CELADON_CITY_GAME_CORNER_PRIZE_ROOM";
  const prizes: [string, number][] = [];
  for (const [label, commands] of Object.entries(scripts)) {
    if (prefixOf(label) !== "CeladonCity_GameCorner_PrizeRoom") continue;
    const species = commands.find(([command, variable, value]) => command === "setvar" && variable === "VAR_TEMP_1" && value?.startsWith("SPECIES_"))?.[2];
    const coins = commands.find(([command, variable]) => command === "setvar" && variable === "VAR_TEMP_2")?.[2];
    if (species && coins) prizes.push([species, Number(coins)]);
  }
  assert.equal(prizes.length, 5);
  // o switch VAR_TEMP_1 do ConfirmPrizeMon leva cada espécie (case SPECIES_X) ao givemon com o nível dela
  const levelOf = (species: string) => {
    const give = Object.values(scripts).flatMap((commands) => commands.filter(([command, value]) => command === "case" && value === species).map(([, , label]) => label!))[0];
    return scripts[give!]?.find(([command]) => command === "givemon")?.[2];
  };
  for (const [species, coins] of prizes) {
    const want = "Prêmio do Game Corner por " + coins.toLocaleString("pt-BR") + " fichas, nível " + levelOf(species);
    assert.ok(sourcesOf(species, map).some((source) => source.detail === want), want);
  }
  assert.deepEqual(sourcesOf("SPECIES_PINSIR", map), []);
});

test("trocas com NPC: quem pede o quê e o que se recebe, em todo setvar VAR_0x8008 do FireRed", () => {
  let trades = 0;
  for (const [label, commands] of Object.entries(scripts)) {
    for (const [command, variable, value] of commands) {
      if (command !== "setvar" || variable !== "VAR_0x8008" || !value?.startsWith("INGAME_TRADE_")) continue;
      const trade = INGAME_TRADES[value]!;
      assert.ok(sourcesOf(trade.given, mapOf(label)).some((source) => source.detail.startsWith("Troca com ") && source.detail.includes("dê um " + nameOf(trade.wanted) + " e receba")), value);
      trades++;
    }
  }
  assert.equal(trades, Object.keys(INGAME_TRADES).length);
});

test("cão lendário: Entei, Suicune e Raikou vagando conforme o inicial (VAR_STARTER_MON dos scripts do laboratório)", () => {
  for (const [label, commands] of Object.entries(scripts)) {
    if (!/^PalletTown_ProfessorOaksLab_EventScript_\w+Ball$/.test(label)) continue;
    const value = commands.find(([command, variable]) => command === "setvar" && variable === "VAR_TEMP_1")?.[2];
    const species = commands.find(([command, variable]) => command === "setvar" && variable === "VAR_TEMP_2")?.[2];
    assert.equal(STARTER_BY_VAR[Number(value)], species, label);
  }
  const roamers: [string, string][] = [["SPECIES_ENTEI", "SPECIES_BULBASAUR"], ["SPECIES_SUICUNE", "SPECIES_CHARMANDER"], ["SPECIES_RAIKOU", "SPECIES_SQUIRTLE"]];
  assert.ok(Object.values(scripts).some((commands) => commands.some(([command, name]) => command === "special" && name === "InitRoamer")));
  for (const [roamer, starter] of roamers) {
    const sources = catalog.speciesSources.get(catalog.speciesConst(roamer)!.dex) ?? [];
    assert.ok(sources.some((source) => source.detail === "Vagando pelas rotas de Kanto, nível 50, só se o inicial foi o " + nameOf(starter)), roamer);
  }
});

test("página Mapa: todo Pokémon de scriptMons aparece na lista do mapa do script (o cão que vaga, em todas as rotas de sRoamerLocations) e nada além deles", async () => {
  const areas = new Map<string, { map: string; scripted?: { name: string; detail: string }[] }[]>();
  for (const view of (await buildMapViews(catalog)).views) for (const area of view.areas) areas.set(area.map, [...(areas.get(area.map) ?? []), area]);
  const roamerMaps = ROAMER_LOCATIONS.map((row) => row[0]!);
  const expected = new Map<string, Set<string>>();
  const mons = scriptMons(catalog.world.scripts);
  for (const mon of mons) {
    const maps = mon.kind === "roamer" ? roamerMaps : [mapOf(mon.script)];
    for (const map of maps) {
      assert.ok(map && areas.has(map), mon.script + ": sem mapa na página Mapa");
      const name = catalog.speciesConst(mon.species)!.name;
      expected.set(map, new Set([...(expected.get(map) ?? []), name]));
      for (const area of areas.get(map)!) {
        const rows = (area.scripted ?? []).filter((row) => row.name === name);
        assert.ok(rows.length, mon.script + ": " + name + " não aparece na lista de " + map);
        assert.ok(rows.some((row) => (catalog.speciesSources.get(catalog.speciesConst(mon.species)!.dex) ?? []).some((source) => source.detail === row.detail)), map + " " + name);
      }
    }
  }
  assert.equal(mons.length, 41);
  for (const [map, list] of areas)
    for (const area of list)
      for (const row of area.scripted ?? []) assert.ok(expected.get(map)?.has(row.name), map + ": " + row.name + " não vem de scriptMons");
});
