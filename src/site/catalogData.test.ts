import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog } from "./catalog.js";
import { pokemonDetail, pokemonSummary } from "./catalogData.js";

test("Pokédex do site: o Deoxys mostra os atributos base da forma Attack, os que o FireRed usa (sDeoxysBaseStats, pokemon.c:1642)", async () => {
  const catalog = await loadCatalog();
  const deoxys = catalog.data.species(386)!;
  const values = (rows: { valor: number }[]) => rows.map((row) => row.valor);
  assert.deepEqual(values(pokemonDetail(catalog, deoxys).atributos), [50, 180, 20, 150, 180, 20]);
  assert.deepEqual(values(pokemonSummary(catalog, deoxys).atributos), [50, 180, 20, 150, 180, 20]);
  assert.deepEqual(values(pokemonDetail(catalog, catalog.data.species(25)!).atributos), [35, 55, 30, 90, 50, 40]);
});
