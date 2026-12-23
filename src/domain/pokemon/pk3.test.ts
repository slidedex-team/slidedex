import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { genderFromPersonality, isShiny, unownFormFromPersonality } from "../personality.js";
import { natureFromPersonality } from "../stats.js";
import { createPokemon } from "./create.js";
import { exportPersonality, gameText, PK3_SIZE, toPk3, type Pk3Numbers } from "./pk3.js";
import { seededRng } from "./rng.js";
import type { PokemonInstance } from "./types.js";

const data = await GameData.load();
const OT_ID = ((54321 << 16) | 12345) >>> 0;
const NUMBERS: Pk3Numbers = { species: 0, heldItem: 0, moves: [], ball: 4, metLocation: 88, game: 4 };
const make = (species: number, seed: number, extra: Partial<PokemonInstance> = {}): PokemonInstance => ({
  ...createPokemon(data, { species, level: 30, versionGroup: "firered-leafgreen", otId: OT_ID, shiny: false }, seededRng(seed)),
  ...extra,
});

/** Lê o arquivo pelos campos do struct BoxPokemon (include/pokemon.h), sem usar nada do código que escreve. */
function read(file: Buffer) {
  const iv = file.readUInt32LE(0x48);
  const origin = file.readUInt16LE(0x46);
  return {
    personality: file.readUInt32LE(0),
    otId: file.readUInt32LE(4),
    nickname: [...file.subarray(0x08, 0x12)],
    language: file[0x12],
    flags: file[0x13],
    otName: [...file.subarray(0x14, 0x1b)],
    checksum: file.readUInt16LE(0x1c),
    species: file.readUInt16LE(0x20),
    heldItem: file.readUInt16LE(0x22),
    experience: file.readUInt32LE(0x24),
    ppBonuses: file[0x28],
    friendship: file[0x29],
    moves: [0, 1, 2, 3].map((i) => file.readUInt16LE(0x2c + i * 2)),
    pp: [...file.subarray(0x34, 0x38)],
    evs: [...file.subarray(0x38, 0x3e)],
    metLocation: file[0x45],
    metLevel: origin & 0x7f,
    metGame: (origin >> 7) & 0xf,
    ball: (origin >> 11) & 0xf,
    otFemale: origin >> 15 === 1,
    ivs: [0, 5, 10, 15, 20, 25].map((shift) => (iv >>> shift) & 31),
    isEgg: ((iv >>> 30) & 1) === 1,
    ability: iv >>> 31,
    fateful: file.readUInt32LE(0x4c) >>> 31 === 1,
  };
}

test(".pk3: 80 bytes com cada campo no lugar do struct BoxPokemon", () => {
  const mon = make(6, 7, {
    nickname: "Fogão",
    ivs: { hp: 31, attack: 1, defense: 2, speed: 3, spAttack: 4, spDefense: 30 },
    evs: { hp: 10, attack: 20, defense: 30, speed: 40, spAttack: 50, spDefense: 60 },
    moves: [
      { move: "flamethrower", pp: 15, ppUps: 0 },
      { move: "fly", pp: 24, ppUps: 3 },
    ],
    friendship: 201,
    metLevel: 5,
  });
  const file = toPk3(mon, data.species(6)!, { species: 6, heldItem: 200, moves: [53, 19], ball: 3, metLocation: 88, game: 4 }, { name: "Leaf", gender: "female" });
  assert.equal(file.length, PK3_SIZE);
  const got = read(file);
  let sum = 0;
  for (let at = 0x20; at < 80; at += 2) sum += file.readUInt16LE(at);
  assert.equal(got.checksum, sum & 0xffff);
  assert.deepEqual(
    { ...got, checksum: 0 },
    {
      personality: mon.personality >>> 0,
      otId: OT_ID,
      // F o g a o: o jogo não tem o ã
      nickname: [0xc0, 0xe3, 0xdb, 0xd5, 0xe3, 0xff, 0xff, 0xff, 0xff, 0xff],
      language: 2,
      flags: 2,
      otName: [0xc6, 0xd9, 0xd5, 0xda, 0xff, 0xff, 0xff],
      checksum: 0,
      species: 6,
      heldItem: 200,
      experience: mon.experience,
      ppBonuses: 0b1100,
      friendship: 201,
      moves: [53, 19, 0, 0],
      pp: [15, 24, 0, 0],
      evs: [10, 20, 30, 40, 50, 60],
      metLocation: 88,
      metLevel: 5,
      metGame: 4,
      ball: 3,
      otFemale: true,
      ivs: [31, 1, 2, 3, 4, 30],
      isEgg: false,
      ability: mon.abilitySlot,
      fateful: false,
    },
  );
});

test(".pk3: sem apelido vai o nome da espécie em maiúsculas, e um nome que o jogo não escreve não fica vazio", () => {
  const file = toPk3(make(25, 3, { nickname: "🔥🔥" }), data.species(25)!, { ...NUMBERS, species: 25 }, { name: "🎮", gender: "male" });
  assert.deepEqual([...file.subarray(0x08, 0x12)], [...gameText("PIKACHU", 10)]);
  assert.deepEqual([...file.subarray(0x14, 0x1b)], [...gameText("PLAYER", 7)]);
  assert.deepEqual([...gameText("NIDORAN♀", 10)], [0xc8, 0xc3, 0xbe, 0xc9, 0xcc, 0xbb, 0xc8, 0xb6, 0xff, 0xff]);
  assert.deepEqual([...gameText("abcdefghijklmno", 10)], [0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde]);
});

test(".pk3: a personalidade do Pokémon fica como está quando já dá o mesmo brilho, natureza, gênero e habilidade", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const mon = createPokemon(data, { species: 1 + seed * 3, level: 20, versionGroup: "firered-leafgreen", otId: OT_ID, shiny: "personality" }, seededRng(seed));
    assert.deepEqual(exportPersonality(mon, data.species(mon.species)!), { personality: mon.personality >>> 0, changed: false }, "espécie " + mon.species);
  }
});

test(".pk3: quem brilha por fora da personalidade brilha no jogo, com o resto igual", () => {
  for (const [species, seed] of [[25, 1], [6, 2], [150, 3], [133, 4], [201, 5]] as const) {
    const mon = { ...make(species, seed), shiny: true };
    const { personality, changed } = exportPersonality(mon, data.species(species)!);
    assert.equal(changed, true);
    assert.equal(isShiny(OT_ID, personality), true);
    assert.equal(natureFromPersonality(personality), mon.nature);
    assert.equal(genderFromPersonality(data.species(species)!.genderRate, personality), mon.gender);
    if (data.species(species)!.abilities.length > 1) assert.equal(personality & 1, mon.abilitySlot);
    if (species === 201) assert.equal(unownFormFromPersonality(personality), mon.form);
  }
});

test(".pk3: ovo sai como ovo do jogo, e Mew leva a marca que deixa ele obedecer", () => {
  const egg = read(toPk3(make(4, 9, { isEgg: true, friendship: 20, metLevel: 0 }), data.species(4)!, { ...NUMBERS, species: 4 }, { name: "Red", gender: "male" }));
  assert.equal(egg.isEgg, true);
  assert.equal(egg.flags, 6);
  assert.equal(egg.language, 1);
  assert.deepEqual(egg.nickname.slice(0, 4), [0x60, 0x6f, 0x8b, 0xff]);
  assert.equal(egg.friendship, 20);
  assert.equal(read(toPk3(make(151, 9), data.species(151)!, { ...NUMBERS, species: 151 }, { name: "Red", gender: "male" })).fateful, true);
});
