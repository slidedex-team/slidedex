import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { genderFromPersonality, unownFormFromPersonality } from "../personality.js";
import { natureFromPersonality } from "../stats.js";
import { createPokemon, wildHeldItem } from "./create.js";
import { seededRng } from "./rng.js";
import type { Rng } from "./types.js";

const data = await GameData.load();

function fixedRng(values: number[]): Rng {
  let index = 0;
  return {
    next32: () => {
      const value = values[index++];
      if (value === undefined) throw new Error("fixedRng esgotado");
      return value >>> 0;
    },
  };
}

const base = { otId: 0x12345678, shiny: false } as const;

test("Bulbasaur nv. 5 em FireRed/LeafGreen nasce com tackle e growl", () => {
  const mon = createPokemon(data, { ...base, species: 1, level: 5, versionGroup: "firered-leafgreen" }, seededRng(1));
  assert.deepEqual(mon.moves, [
    { move: "tackle", pp: 35, ppUps: 0 },
    { move: "growl", pp: 40, ppUps: 0 },
  ]);
  assert.equal(mon.experience, 135);
  assert.equal(mon.friendship, 70);
  assert.equal(mon.metLevel, 5);
  assert.equal(mon.ball, "poke-ball");
  assert.equal(mon.form, "default");
  assert.deepEqual(mon.evs, { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 });
});

test("moveset inicial empurra o golpe mais antigo e não repete golpes já conhecidos", () => {
  const moves = (level: number) =>
    createPokemon(data, { ...base, species: 6, level, versionGroup: "emerald" }, seededRng(2)).moves.map((slot) => slot.move);
  assert.deepEqual(moves(13), ["scratch", "growl", "ember", "smokescreen"]);
  assert.deepEqual(moves(36), ["rage", "scary-face", "flamethrower", "wing-attack"]);
  assert.deepEqual(moves(100), ["wing-attack", "slash", "dragon-rage", "fire-spin"]);
});

test("natureza, gênero, habilidade e IVs derivam do PV e do RNG", () => {
  for (const seed of [1, 42, 1337, 0xdeadbeef]) {
    const mon = createPokemon(data, { ...base, species: 72, level: 20, versionGroup: "emerald" }, seededRng(seed));
    assert.equal(mon.nature, natureFromPersonality(mon.personality));
    assert.equal(mon.gender, genderFromPersonality(data.species(72)!.genderRate, mon.personality));
    assert.equal(mon.abilitySlot, mon.personality & 1);
    for (const iv of Object.values(mon.ivs)) assert.ok(Number.isInteger(iv) && iv >= 0 && iv <= 31);
    assert.deepEqual(createPokemon(data, { ...base, species: 72, level: 20, versionGroup: "emerald" }, seededRng(seed)), mon);
  }

  const female = createPokemon(data, { ...base, species: 1, level: 5, versionGroup: "emerald" }, fixedRng([0x0000001e, 0, 0]));
  const male = createPokemon(data, { ...base, species: 1, level: 5, versionGroup: "emerald" }, fixedRng([0x0000001f, 0, 0]));
  assert.equal(female.gender, "female");
  assert.equal(male.gender, "male");
  assert.equal(female.nature, "bold");
  assert.equal(male.abilitySlot, 0);

  const ivs = createPokemon(data, { ...base, species: 1, level: 5, versionGroup: "emerald" }, fixedRng([7, 0x7fff0000, 0x04210000]));
  assert.deepEqual(ivs.ivs, { hp: 31, attack: 31, defense: 31, speed: 1, spAttack: 1, spDefense: 1 });

  const slot1 = createPokemon(data, { ...base, species: 72, level: 5, versionGroup: "emerald" }, fixedRng([1, 0, 0]));
  assert.equal(slot1.abilitySlot, 1);
});

test("Unown ganha a letra do PV e ignora options.form; Deoxys usa 'normal' por padrão", () => {
  const unown = createPokemon(data, { ...base, species: 201, level: 10, versionGroup: "emerald", form: "z" }, fixedRng([0, 0, 0]));
  assert.equal(unown.form, "a");
  const unownQuestion = createPokemon(data, { ...base, species: 201, level: 10, versionGroup: "emerald" }, fixedRng([0x00010203, 0, 0]));
  assert.equal(unownQuestion.form, "question");
  for (const seed of [3, 4, 5]) {
    const mon = createPokemon(data, { ...base, species: 201, level: 10, versionGroup: "emerald" }, seededRng(seed));
    assert.equal(mon.form, unownFormFromPersonality(mon.personality));
  }

  assert.equal(createPokemon(data, { ...base, species: 386, level: 30, versionGroup: "emerald" }, seededRng(6)).form, "normal");
  assert.equal(
    createPokemon(data, { ...base, species: 386, level: 30, versionGroup: "emerald", form: "attack" }, seededRng(6)).form,
    "attack",
  );
  assert.throws(() => createPokemon(data, { ...base, species: 386, level: 30, versionGroup: "emerald", form: "banana" }));
});

test("shiny: boolean é respeitado e 'roll' é 8/65536", () => {
  const opts = { species: 1, level: 5, versionGroup: "emerald", otId: 0 } as const;
  assert.equal(createPokemon(data, { ...opts, shiny: true }, fixedRng([1, 0, 0])).shiny, true);
  assert.equal(createPokemon(data, { ...opts, shiny: "roll" }, fixedRng([1, 7, 0, 0])).shiny, true);
  assert.equal(createPokemon(data, { ...opts, shiny: "roll" }, fixedRng([1, 8, 0, 0])).shiny, false);
});

test("item selvagem segue SetWildMonHeldItem (45% nada, 50% comum, 5% raro)", () => {
  const pikachu = data.species(25)!;
  const roll = (value: number) => fixedRng([value << 16]);
  assert.equal(wildHeldItem(pikachu, "emerald", roll(44)), null);
  assert.equal(wildHeldItem(pikachu, "emerald", roll(45)), "oran-berry");
  assert.equal(wildHeldItem(pikachu, "emerald", roll(94)), "oran-berry");
  assert.equal(wildHeldItem(pikachu, "emerald", roll(95)), "light-ball");
  assert.equal(wildHeldItem(pikachu, "ruby-sapphire", roll(99)), "light-ball");
  assert.equal(wildHeldItem(pikachu, "firered-leafgreen", roll(99)), null);
  assert.equal(wildHeldItem(data.species("vulpix")!, "emerald", roll(0)), "rawst-berry");

  const wild = createPokemon(data, { ...base, species: 25, level: 5, versionGroup: "emerald", heldItem: "wild" }, fixedRng([1, 0, 0, 95 << 16]));
  assert.equal(wild.heldItem, "light-ball");
  assert.equal(createPokemon(data, { ...base, species: 25, level: 5, versionGroup: "emerald", heldItem: "leftovers" }).heldItem, "leftovers");
});

test("erros claros para espécie ou nível inválidos", () => {
  assert.throws(() => createPokemon(data, { ...base, species: 999, level: 5, versionGroup: "emerald" }), /Espécie #999/);
  assert.throws(() => createPokemon(data, { ...base, species: 1, level: 0, versionGroup: "emerald" }), RangeError);
  assert.throws(() => createPokemon(data, { ...base, species: 1, level: 101, versionGroup: "emerald" }), RangeError);
});

test("shiny: 'personality' segue IsShinyOtIdPersonality (ID ^ SID ^ metades da personalidade < 8)", () => {
  const opts = { species: 16, level: 3, versionGroup: "firered-leafgreen", shiny: "personality" } as const;
  const values = [0x9abc1234, 0, 0, 0, 0, 0, 0, 0];
  const personality = createPokemon(data, { ...opts, otId: 0 }, fixedRng(values)).personality;
  const match = ((personality >>> 16) ^ (personality & 0xffff)) & 0xffff;
  assert.equal(createPokemon(data, { ...opts, otId: match }, fixedRng(values)).shiny, true);
  assert.equal(createPokemon(data, { ...opts, otId: (0x0007 << 16) | match }, fixedRng(values)).shiny, true, "o SID entra na conta");
  assert.equal(createPokemon(data, { ...opts, otId: match ^ 8 }, fixedRng(values)).shiny, false);
});

test("o Deoxys do FireRed (Birth Island) nasce na forma Attack", () => {
  assert.equal(createPokemon(data, { ...base, species: 386, level: 30, versionGroup: "firered-leafgreen" }, seededRng(6)).form, "attack");
});

test("GenerateUnownPersonalityByLetter: com unownLetter a personalidade é sorteada até dar a letra pedida", () => {
  for (const [letter, form] of [[2, "c"], [26, "exclamation"], [27, "question"]] as const) {
    const mon = createPokemon(data, { ...base, species: 201, level: 25, versionGroup: "firered-leafgreen", unownLetter: letter }, seededRng(letter));
    assert.equal(mon.form, form);
    assert.equal(unownFormFromPersonality(mon.personality), form);
  }
});
