import assert from "node:assert/strict";
import { test } from "node:test";
import { lcgRng, type GameRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { NATURES } from "../../domain/stats.js";
import { GameData } from "../gamedata/GameData.js";
import { createWildMon } from "./wildMon.js";

const data = await GameData.load();
const SEED = 0x1234abcd;

/** O gerador do jogo contando quantos Random() foram gastos. */
function counted(seed: number): GameRng & { calls: number } {
  const inner = lcgRng(seed);
  const rng = {
    calls: 0,
    next16: () => {
      rng.calls++;
      return inner.next16();
    },
    next32: () => {
      const low = rng.next16();
      return (low | (rng.next16() << 16)) >>> 0;
    },
    get state() {
      return inner.state;
    },
  };
  return rng;
}

/** Os Random() que o jogo faria, um a um, a partir da mesma semente. */
function calls(seed: number): () => number {
  const rng = lcgRng(seed);
  return () => rng.next16();
}

/** GET_UNOWN_LETTER (include/pokemon.h). */
const unownLetter = (p: number) => (((p & 0x3000000) >>> 18) | ((p & 0x30000) >>> 12) | ((p & 0x300) >>> 6) | (p & 0x3)) % 28;

test("GenerateWildMon (wild_encounter.c:233): natureza Random() % 25, Random32 até bater, IVs e o SetWildMonHeldItem, nessa ordem", () => {
  const random = calls(SEED);
  let used = 1;
  const nature = random() % 25;
  let personality: number;
  do {
    personality = (random() | (random() << 16)) >>> 0;
    used += 2;
  } while (personality % 25 !== nature);
  const iv1 = random();
  random();
  random();
  used += 3;
  const rng = counted(SEED);
  const mon = createWildMon(data, { species: data.species(16)!, level: 3, otId: 0, metLocation: "route-1" }, rng);
  assert.equal(mon.personality, personality);
  assert.equal(mon.nature, NATURES[nature]);
  assert.equal(mon.ivs.hp, iv1 & 31);
  assert.equal(rng.calls, used, "nenhum Random() a mais nem a menos");
});

test("CreateRoamerMonInstance (roamer.c): o cão lendário não sorteia natureza; o único Random() é o do SetWildMonHeldItem", () => {
  const raikou = createWildMon(data, { species: data.species(243)!, level: 50, otId: 0, metLocation: "route-1", scripted: true }, lcgRng(99));
  const stored: PokemonInstance = { ...raikou, hp: 77, status: "paralysis" };
  const rng = counted(SEED);
  const mon = createWildMon(data, { species: data.species(243)!, level: 50, otId: 0, metLocation: "route-8", roamer: stored }, rng);
  assert.equal(rng.calls, 1, "só o Random() % 100 do SetWildMonHeldItem");
  assert.equal(mon.personality, stored.personality);
  assert.equal(mon.hp, 77);
  assert.equal(mon.status, "paralysis");
  assert.equal(mon.metLocation, "route-8");
});

test("SetWildMonHeldItem (pokemon.c:6034): na BATTLE_TYPE_LEGENDARY não há sorteio de item; no setwildbattle comum (Snorlax) há", () => {
  const legendary = counted(SEED);
  const mewtwo = createWildMon(data, { species: data.species(150)!, level: 70, otId: 0, metLocation: "cerulean-cave", legendary: true }, legendary);
  assert.equal(mewtwo.heldItem, null);
  assert.equal(legendary.calls, 4, "CreateMon: Random32 da personalidade e os dois Random() dos IVs, nada mais");
  const scripted = counted(SEED);
  const snorlax = createWildMon(data, { species: data.species(143)!, level: 30, otId: 0, metLocation: "route-12", scripted: true }, scripted);
  assert.equal(snorlax.heldItem, "chesto-berry", "itemCommon == itemRare: o item vem sempre");
  assert.equal(scripted.calls, 5);
});

test("GenerateUnownPersonalityByLetter (wild_encounter.c:248): (Random() << 16) | Random(), a metade de cima primeiro", () => {
  for (const letter of [0, 2, 13, 27]) {
    const random = calls(SEED + letter);
    let personality: number;
    do personality = ((random() << 16) | random()) >>> 0;
    while (unownLetter(personality) !== letter);
    const iv1 = random();
    const mon = createWildMon(data, { species: data.species(201)!, level: 25, otId: 0, metLocation: "seven-island", letter }, lcgRng(SEED + letter));
    assert.equal(mon.personality, personality, "letra " + letter);
    assert.equal(mon.ivs.hp, iv1 & 31);
  }
});
