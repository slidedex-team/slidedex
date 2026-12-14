import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "./create.js";
import { applyLeadEncounterAbility } from "./encounter.js";
import { seededRng } from "./rng.js";
import type { PokemonInstance } from "./types.js";

const data = await GameData.load();
const ABRA = 63;
const CLEFAIRY = 35;
const ZIGZAGOON = 263;
const NIDORAN_M = 32;

function mon(species: number, seed: number, options: Partial<Parameters<typeof createPokemon>[1]> = {}): PokemonInstance {
  return createPokemon(data, { species, level: 10, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null, ...options }, seededRng(seed));
}

test("createPokemon respeita natureza e gênero pedidos", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const zig = mon(ZIGZAGOON, seed, { nature: "timid", gender: "female" });
    assert.equal(zig.nature, "timid");
    assert.equal(zig.gender, "female");
  }
  assert.equal(mon(NIDORAN_M, 3, { gender: "female" }).gender, "male");
});

test("Synchronize (Emerald): metade dos selvagens vem com a natureza do líder; FRLG não tem", () => {
  const lead = { ...mon(ABRA, 99, { nature: "modest" }), abilitySlot: 0 as const };
  let emerald = 0;
  let frlg = 0;
  const runs = 400;
  for (let seed = 1; seed <= runs; seed++) {
    const wild = mon(ZIGZAGOON, seed * 13);
    const result = applyLeadEncounterAbility(data, wild, lead, "emerald", seededRng(seed));
    if (result.nature === "modest") emerald++;
    assert.equal(result.level, wild.level);
    assert.deepEqual(result.ivs, wild.ivs);
    assert.equal(result.shiny, wild.shiny);
    if (applyLeadEncounterAbility(data, wild, lead, "firered-leafgreen", seededRng(seed)).nature === "modest") frlg++;
  }
  assert.ok(emerald > runs * 0.4 && emerald < runs * 0.65, `emerald=${emerald}`);
  assert.ok(frlg < runs * 0.15, `frlg=${frlg}`);
});

test("Cute Charm (Emerald): 2/3 dos selvagens vêm do gênero oposto; gênero fixo não muda", () => {
  const lead = mon(CLEFAIRY, 5, { gender: "female" });
  assert.equal(data.species(CLEFAIRY)!.abilities[0], "cute-charm");
  let male = 0;
  const runs = 400;
  for (let seed = 1; seed <= runs; seed++) {
    const wild = applyLeadEncounterAbility(data, mon(ZIGZAGOON, seed * 7), lead, "emerald", seededRng(seed));
    if (wild.gender === "male") male++;
    assert.equal(applyLeadEncounterAbility(data, mon(NIDORAN_M, seed), lead, "emerald", seededRng(seed)).gender, "male");
  }
  assert.ok(male > runs * 0.75 && male < runs * 0.92, `male=${male}`);
});
