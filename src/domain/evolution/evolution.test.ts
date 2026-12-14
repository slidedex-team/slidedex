import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";

const data = await GameData.load();

function makePokemon(species: number, level: number, overrides: Partial<PokemonInstance> = {}, versionGroup: SpriteVersionGroup = "emerald"): PokemonInstance {
  const mon = createPokemon(data, { species, level, versionGroup, otId: 1, shiny: false }, seededRng(species * 1000 + level));
  return { ...mon, ...overrides };
}
import { pokemonStats, abilityOf } from "../pokemon/stats.js";
import { createShedinja, evolutionTarget, evolvePokemon, wurmpleValue } from "./evolution.js";
import { decidePendingMove } from "./moves.js";
import { maxHpOf } from "./stats.js";

const levelUp = { kind: "level-up" } as const;
const neutral = { nature: "hardy" } as const;

function target(check: ReturnType<typeof evolutionTarget>): number | string {
  return check.evolves ? check.species : check.reason;
}

test("EVO_LEVEL: Bulbasaur evolui no nível 16, não antes", () => {
  assert.equal(target(evolutionTarget(data, makePokemon(1, 15), levelUp)), "no-evolution");
  assert.deepEqual(evolutionTarget(data, makePokemon(1, 16), levelUp), { evolves: true, species: 2, method: "level", consumesHeldItem: false });
  assert.equal(target(evolutionTarget(data, makePokemon(1, 40), levelUp)), 2);
});

test("Everstone impede evolução por nível, pedra e troca", () => {
  const everstone = { heldItem: "everstone" };
  assert.equal(target(evolutionTarget(data, makePokemon(1, 30, everstone), levelUp)), "everstone");
  assert.equal(target(evolutionTarget(data, makePokemon(133, 20, everstone), { kind: "item", item: "fire-stone" })), "everstone");
  assert.equal(target(evolutionTarget(data, makePokemon(64, 30, everstone), { kind: "trade" })), "everstone");
});

test("Wurmple: (personality >> 16) % 10 <= 4 vira Silcoon, senão Cascoon", () => {
  const silcoon = (4 << 16) | 0x1234;
  const cascoon = (5 << 16) | 0x1234;
  assert.equal(wurmpleValue(silcoon), 4);
  assert.equal(target(evolutionTarget(data, makePokemon(265, 7, { personality: silcoon }), levelUp)), 266);
  assert.equal(target(evolutionTarget(data, makePokemon(265, 7, { personality: cascoon }), levelUp)), 268);
  assert.equal(target(evolutionTarget(data, makePokemon(265, 7, { personality: 0xfff7_0000 }), levelUp)), 268);
  assert.equal(target(evolutionTarget(data, makePokemon(265, 7, { personality: 0xfff3_0000 }), levelUp)), 266);
  assert.equal(target(evolutionTarget(data, makePokemon(265, 6, { personality: silcoon }), levelUp)), "no-evolution");
});

test("Tyrogue compara Ataque e Defesa calculados no nível 20", () => {
  const ivs = (attack: number, defense: number) => ({ hp: 0, attack, defense, speed: 0, spAttack: 0, spDefense: 0 });
  assert.equal(target(evolutionTarget(data, makePokemon(236, 20, { ...neutral, ivs: ivs(31, 0) }), levelUp)), 106);
  assert.equal(target(evolutionTarget(data, makePokemon(236, 20, { ...neutral, ivs: ivs(0, 31) }), levelUp)), 107);
  assert.equal(target(evolutionTarget(data, makePokemon(236, 20, { ...neutral, ivs: ivs(10, 10) }), levelUp)), 237);
  assert.equal(target(evolutionTarget(data, makePokemon(236, 20, { nature: "lonely", ivs: ivs(10, 10) }), levelUp)), 106);
  assert.equal(target(evolutionTarget(data, makePokemon(236, 19, { ...neutral, ivs: ivs(31, 0) }), levelUp)), "no-evolution");
});

test("EVO_FRIENDSHIP precisa de 220", () => {
  assert.equal(target(evolutionTarget(data, makePokemon(42, 30, { friendship: 219 }), levelUp)), "no-evolution");
  assert.equal(target(evolutionTarget(data, makePokemon(42, 30, { friendship: 220 }), levelUp)), 169);
});

test("Eevee de dia/noite: Emerald usa a hora; FRLG não tem relógio", () => {
  const eevee = (versionGroup: "emerald" | "firered-leafgreen", friendship = 220) => makePokemon(133, 20, { friendship }, versionGroup);
  assert.equal(target(evolutionTarget(data, eevee("emerald"), { kind: "level-up", hour: 12 })), 196);
  assert.equal(target(evolutionTarget(data, eevee("emerald"), { kind: "level-up", hour: 23 })), 196);
  assert.equal(target(evolutionTarget(data, eevee("emerald"), { kind: "level-up", hour: 0 })), 197);
  assert.equal(target(evolutionTarget(data, eevee("emerald"), { kind: "level-up", hour: 11 })), 197);
  assert.equal(target(evolutionTarget(data, eevee("emerald"), levelUp)), "no-evolution");
  assert.equal(target(evolutionTarget(data, eevee("emerald", 219), { kind: "level-up", hour: 13 })), "no-evolution");
  assert.equal(target(evolutionTarget(data, eevee("firered-leafgreen"), { kind: "level-up", hour: 13 })), "no-evolution");
  assert.equal(target(evolutionTarget(data, eevee("firered-leafgreen"), { kind: "level-up", hour: 2 })), "no-evolution");
});

test("Eevee com pedras", () => {
  const eevee = makePokemon(133, 10);
  assert.equal(target(evolutionTarget(data, eevee, { kind: "item", item: "thunder-stone" })), 135);
  assert.equal(target(evolutionTarget(data, eevee, { kind: "item", item: "water-stone" })), 134);
  assert.equal(target(evolutionTarget(data, eevee, { kind: "item", item: "Fire Stone" })), 136);
  assert.equal(target(evolutionTarget(data, eevee, { kind: "item", item: "leaf-stone" })), "no-evolution");
  assert.equal(target(evolutionTarget(data, eevee, levelUp)), "no-evolution");
});

test("FRLG sem National Dex cancela evolução para depois do Mew", () => {
  const golbat = makePokemon(42, 30, { friendship: 255 }, "firered-leafgreen");
  assert.equal(target(evolutionTarget(data, golbat, { kind: "level-up", nationalDex: false })), "national-dex-required");
  assert.equal(target(evolutionTarget(data, golbat, levelUp)), 169);
  const gloom = makePokemon(44, 30, {}, "firered-leafgreen");
  assert.equal(target(evolutionTarget(data, gloom, { kind: "item", item: "sun-stone", nationalDex: false })), "national-dex-required");
  assert.equal(target(evolutionTarget(data, gloom, { kind: "item", item: "leaf-stone", nationalDex: false })), 45);
  assert.equal(target(evolutionTarget(data, makePokemon(42, 30, { friendship: 255 }), { kind: "level-up", nationalDex: false })), 169);
});

test("EVO_TRADE e EVO_TRADE_ITEM", () => {
  assert.equal(target(evolutionTarget(data, makePokemon(64, 30), { kind: "trade" })), 65);
  assert.equal(target(evolutionTarget(data, makePokemon(64, 30), levelUp)), "no-evolution");
  assert.equal(target(evolutionTarget(data, makePokemon(95, 30), { kind: "trade" })), "no-evolution");
  assert.deepEqual(evolutionTarget(data, makePokemon(95, 30, { heldItem: "metal-coat" }), { kind: "trade" }), {
    evolves: true,
    species: 208,
    method: "trade-item",
    consumesHeldItem: true,
  });
  assert.equal(target(evolutionTarget(data, makePokemon(366, 30, { heldItem: "deep-sea-tooth" }), { kind: "trade" })), 367);
  assert.equal(target(evolutionTarget(data, makePokemon(366, 30, { heldItem: "deep-sea-scale" }), { kind: "trade" })), 368);
  const steelix = evolvePokemon(data, makePokemon(95, 30, { heldItem: "metal-coat" }), { species: 208, consumesHeldItem: true });
  assert.equal(steelix.pokemon.heldItem, null);
});

test("EVO_BEAUTY: Feebas usa a Beauty do contexto (0 por padrão)", () => {
  const feebas = makePokemon(349, 20);
  assert.equal(target(evolutionTarget(data, feebas, levelUp)), "no-evolution");
  assert.equal(target(evolutionTarget(data, feebas, { kind: "level-up", beauty: 169 })), "no-evolution");
  assert.equal(target(evolutionTarget(data, feebas, { kind: "level-up", beauty: 170 })), 350);
});

test("evolvePokemon mantém o dano sofrido, a slot de habilidade e o apelido", () => {
  const charmander = makePokemon(4, 16);
  const damaged = { ...charmander, hp: maxHpOf(data, charmander) - 10, nickname: "Foguinho" };
  const result = evolvePokemon(data, damaged, { species: 5 });
  const charmeleonMax = pokemonStats(result.pokemon, data.species(5)!).hp;
  assert.equal(result.pokemon.species, 5);
  assert.equal(result.pokemon.hp, charmeleonMax - 10);
  assert.equal(result.pokemon.nickname, "Foguinho");
  assert.equal(result.pokemon.abilitySlot, charmander.abilitySlot);
  assert.equal(abilityOf(result.pokemon, data.species(5)!), "blaze");
  assert.equal(result.spawnsShedinja, false);

  assert.equal(evolvePokemon(data, charmander, { species: 5 }).pokemon.hp, null);
  assert.equal(evolvePokemon(data, { ...charmander, hp: 0 }, { species: 5 }).pokemon.hp, 0);
  assert.equal(evolvePokemon(data, { ...charmander, nickname: "CHARMANDER" }, { species: 5 }).pokemon.nickname, null);
  assert.throws(() => evolvePokemon(data, charmander, { species: 6 }));
});

test("evolução recalcula o gênero pelo personality (Azurill fêmea → Marill macho)", () => {
  const azurill = makePokemon(298, 10, { personality: 0x0000_0090, gender: "female", friendship: 220 });
  const marill = evolvePokemon(data, azurill, { species: 183 }).pokemon;
  assert.equal(marill.gender, "male");
});

test("Nincada → Ninjask aprende os golpes do nível 20 e cria Shedinja se houver vaga", () => {
  const nincada = makePokemon(290, 20, { heldItem: "oran-berry", status: "poison", ball: "great-ball", nickname: null });
  assert.deepEqual(nincada.moves.map((slot) => slot.move), ["leech-life", "sand-attack", "fury-swipes", "mind-reader"]);
  const check = evolutionTarget(data, nincada, levelUp);
  assert.ok(check.evolves);
  assert.equal(check.species, 291);
  assert.equal(check.method, "level-ninjask");

  const evolved = evolvePokemon(data, nincada, check);
  assert.equal(evolved.spawnsShedinja, true);
  assert.deepEqual(evolved.learnedMoves, []);
  assert.deepEqual(evolved.pendingMoves, ["double-team", "fury-cutter", "screech"]);

  const first = decidePendingMove(data, evolved.pokemon, evolved.pendingMoves, 0);
  assert.ok(first.ok);
  const second = decidePendingMove(data, first.pokemon, first.pending, null);
  assert.ok(second.ok);
  const third = decidePendingMove(data, second.pokemon, second.pending, 1);
  assert.ok(third.ok);
  assert.deepEqual(third.pending, []);
  const ninjask = third.pokemon;
  assert.deepEqual(ninjask.moves.map((slot) => slot.move), ["double-team", "screech", "fury-swipes", "mind-reader"]);

  const shedinja = createShedinja(data, ninjask, { preEvolution: evolved.from, partySize: 5 });
  assert.ok(shedinja);
  assert.equal(shedinja.species, 292);
  assert.equal(shedinja.hp, null);
  assert.equal(maxHpOf(data, shedinja), 1);
  assert.equal(shedinja.gender, "genderless");
  assert.equal(shedinja.heldItem, null);
  assert.equal(shedinja.status, null);
  assert.equal(shedinja.nickname, null);
  assert.equal(shedinja.ball, "great-ball");
  assert.equal(shedinja.personality, ninjask.personality);
  assert.equal(shedinja.experience, ninjask.experience);
  assert.deepEqual(shedinja.moves, ninjask.moves);
  assert.equal(abilityOf(shedinja, data.species(292)!), "wonder-guard");
  assert.equal(ninjask.heldItem, "oran-berry");

  assert.equal(createShedinja(data, ninjask, { preEvolution: 290, partySize: 6 }), null);
  assert.equal(createShedinja(data, ninjask, { preEvolution: 1, partySize: 1 }), null);
  const damaged = createShedinja(data, { ...ninjask, hp: 5 }, { preEvolution: 290, partySize: 2 });
  assert.equal(damaged?.hp, null);
});
