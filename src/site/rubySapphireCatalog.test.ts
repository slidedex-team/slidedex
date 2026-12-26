import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog } from "./catalog.js";

test("site: a Pokédex de Hoenn diz em qual versão vale cada troca e quem vaga pelas rotas", async () => {
  const catalog = await loadCatalog("hoenn");
  const found = (sources: typeof catalog.speciesSources, constant: string, map: string) => (sources.get(catalog.speciesConst(constant)!.dex) ?? []).filter((source) => source.map === map).map((source) => source.detail);
  const versions = (constant: string, map: string) => found(catalog.versionSources, constant, map);
  assert.deepEqual(versions("SPECIES_MAKUHITA", "MAP_RUSTBORO_CITY_HOUSE1"), ["Troca com Elyssa: dê um Slakoth e receba Makit, no nível do Pokémon que você der · Ruby e Sapphire"]);
  assert.match(versions("SPECIES_SEEDOT", "MAP_RUSTBORO_CITY_HOUSE1").join(), / · Emerald$/);
  assert.deepEqual(["SPECIES_LATIAS", "SPECIES_LATIOS"].map((name) => versions(name, "MAP_ROUTE110").map((detail) => detail.split(" · ").at(-1))), [["Emerald", "Sapphire"], ["Emerald", "Ruby"]]);
  assert.deepEqual(found(catalog.speciesSources, "SPECIES_MAKUHITA", "MAP_RUSTBORO_CITY_HOUSE1"), [], "sem outra versão, a Pokédex é a do Emerald");
});
