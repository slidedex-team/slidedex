import type { SpriteVersionGroup } from "../games.js";
import { genderFromPersonality, isShiny } from "../personality.js";
import { natureFromPersonality } from "../stats.js";
import { createPokemon, initialMoveset } from "./create.js";
import { random16 } from "./rng.js";
import { MAX_MON_MOVES, type MoveSlot, type PokemonDataSource, type PokemonInstance, type Rng } from "./types.js";

/** daycare.c / include/constants/daycare.h */
export const EGG_HATCH_LEVEL = 5;
export const PARENTS_INCOMPATIBLE = 0;
export const PARENTS_LOW_COMPATIBILITY = 20;
export const PARENTS_MED_COMPATIBILITY = 50;
export const PARENTS_MAX_COMPATIBILITY = 70;
export const EGG_GENDER_MALE = 0x8000;
/** Amizade de quem acabou de chocar (CreatedHatchedMon). */
export const HATCHED_FRIENDSHIP = 120;
/** Onde o ovo foi obtido: METLOC_SPECIAL_EGG (o ovo dado por alguém) ou a Day-Care. */
export const EGG_LOCATION_DAYCARE = "Day-Care";
export const EGG_LOCATION_GIFT = "Ovo especial";

/** O jogo de quem não diz o do save. */
const VERSION: SpriteVersionGroup = "firered-leafgreen";
const SPECIES_NIDORAN_F = 29;
const SPECIES_NIDORAN_M = 32;
const SPECIES_ILLUMISE = 314;
const SPECIES_VOLBEAT = 313;
const SPECIES_DITTO = 132;
const SPECIES_WYNAUT = 360;
const SPECIES_WOBBUFFET = 202;
const SPECIES_AZURILL = 298;
const SPECIES_MARILL = 183;

export interface EggDataSource extends PokemonDataSource {
  evolutionsTo(dex: number): readonly { from: number }[];
  machines(versionGroup: SpriteVersionGroup): readonly { move: string }[];
}

/** GetEggSpecies: volta pela tabela de evolução (até EVOS_PER_MON vezes) até o primeiro estágio. */
export function eggSpecies(data: EggDataSource, dex: number): number {
  let species = dex;
  for (let i = 0; i < 5; i++) {
    const from = data.evolutionsTo(species).map((evolution) => evolution.from).filter((from) => data.species(from))[0];
    if (from === undefined) break;
    species = from;
  }
  return species;
}

/** GetDaycareCompatibilityScore: 0, 20, 50 ou 70 (chance em % de um ovo a cada 256 passos). */
export function daycareCompatibility(data: PokemonDataSource, a: PokemonInstance, b: PokemonInstance): number {
  const groups = [a, b].map((mon) => data.species(mon.species)?.eggGroups ?? ["no-eggs-discovered"]);
  const [first, second] = groups as [string[], string[]];
  if (first[0] === "no-eggs-discovered" || second[0] === "no-eggs-discovered") return PARENTS_INCOMPATIBLE;
  if (first[0] === "ditto" && second[0] === "ditto") return PARENTS_INCOMPATIBLE;
  const sameTrainer = a.otId >>> 0 === b.otId >>> 0;
  if (first[0] === "ditto" || second[0] === "ditto") return sameTrainer ? PARENTS_LOW_COMPATIBILITY : PARENTS_MED_COMPATIBILITY;
  if (a.gender === b.gender || a.gender === "genderless" || b.gender === "genderless") return PARENTS_INCOMPATIBLE;
  if (!first.some((group) => second.includes(group))) return PARENTS_INCOMPATIBLE;
  if (a.species === b.species) return sameTrainer ? PARENTS_MED_COMPATIBILITY : PARENTS_MAX_COMPATIBILITY;
  return sameTrainer ? PARENTS_LOW_COMPATIBILITY : PARENTS_MED_COMPATIBILITY;
}

/** _TriggerPendingDaycareEgg: (Random() % 0xFFFE) + 1, os 16 bits baixos da personalidade do filhote. */
export function rollOffspringPersonality(rng: Rng): number {
  return (random16(rng) % 0xfffe) + 1;
}

/** GiveMoveToMon com DeleteFirstMoveAndGiveMoveToMon quando já tem 4. */
function giveMove(data: PokemonDataSource, moves: MoveSlot[], move: string): void {
  if (moves.some((slot) => slot.move === move)) return;
  const pp = data.move(move)?.pp;
  if (pp === undefined) return;
  if (moves.length >= MAX_MON_MOVES) moves.shift();
  moves.push({ move, pp, ppUps: 0 });
}

/**
 * DetermineEggSpeciesAndParentSlots: a mãe é a fêmea (ou quem está com o Ditto); a espécie é o primeiro estágio
 * da mãe (Nidoran e Illumise viram o macho com o bit EGG_GENDER_MALE) e o incenso muda Wynaut/Azurill.
 */
export function eggParents(parents: [PokemonInstance, PokemonInstance], offspring: number, data: EggDataSource): { species: number; mother: PokemonInstance; father: PokemonInstance } {
  let slots: [number, number] = [0, 1];
  parents.forEach((mon, i) => {
    if (mon.species === SPECIES_DITTO) slots = [i ^ 1, i];
    else if (mon.gender === "female") slots = [i, i ^ 1];
  });
  let species = eggSpecies(data, parents[slots[0]]!.species);
  if (species === SPECIES_NIDORAN_F && offspring & EGG_GENDER_MALE) species = SPECIES_NIDORAN_M;
  if (species === SPECIES_ILLUMISE && offspring & EGG_GENDER_MALE) species = SPECIES_VOLBEAT;
  if (parents[slots[1]]!.species === SPECIES_DITTO && parents[slots[0]]!.gender !== "female") slots = [slots[1], slots[0]];
  // AlterEggSpeciesWithIncenseItem: sem o incenso nos pais, o ovo é do estágio seguinte
  const items = [parents[0].heldItem, parents[1].heldItem];
  if (species === SPECIES_WYNAUT && !items.includes("lax-incense")) species = SPECIES_WOBBUFFET;
  if (species === SPECIES_AZURILL && !items.includes("sea-incense")) species = SPECIES_MARILL;
  return { species, mother: parents[slots[0]]!, father: parents[slots[1]]! };
}

/** CreateEgg/SetInitialEggData: nível 5, Poké Ball, amizade = ciclos para chocar, encontrado no nível 0. */
function newEgg(data: EggDataSource, species: number, otId: number, rng: Rng, personality: number | undefined, location: string, versionGroup: SpriteVersionGroup): PokemonInstance {
  const info = data.species(species);
  if (!info) throw new Error("Espécie #" + species + " não existe.");
  const base = createPokemon(data, { species, level: EGG_HATCH_LEVEL, versionGroup, otId, shiny: false, ball: "poke-ball", metLocation: location, heldItem: null }, rng);
  const chosen = personality ?? base.personality;
  return {
    ...base,
    personality: chosen,
    nature: natureFromPersonality(chosen),
    gender: genderFromPersonality(info.genderRate, chosen),
    abilitySlot: info.abilities.length > 1 ? ((chosen & 1) as 0 | 1) : 0,
    shiny: isShiny(otId >>> 0, chosen),
    friendship: info.eggCycles,
    metLevel: 0,
    isEgg: true,
  };
}

/** ScriptGiveEgg: CreateEgg(mon, species, TRUE) (o ovo do Togepi). */
export function createGiftEgg(data: EggDataSource, species: number, otId: number, rng: Rng, versionGroup: SpriteVersionGroup = VERSION): PokemonInstance {
  return newEgg(data, species, otId, rng, undefined, EGG_LOCATION_GIFT, versionGroup);
}

/**
 * RemoveIVIndexFromList (daycare.c:772): o InheritIVs passa o atributo sorteado como se fosse a posição na lista. Depois do
 * primeiro, a lista já andou, então sai outro atributo e o sorteado pode sair de novo (o ovo herda só dois atributos).
 */
function removeIvIndex(ivs: number[], selected: number): void {
  ivs[selected] = 0xff;
  const temp = [...ivs];
  let j = 0;
  for (const iv of temp) if (iv !== 0xff) ivs[j++] = iv;
}

/**
 * _GiveEggFromDaycare: espécie e pais, personalidade (16 bits do ovo pendente | Random() << 16), três IVs herdados
 * (InheritIVs) e BuildEggMoveset (golpes de ovo e TMs do pai, golpes que os dois pais sabem e que o filhote aprende).
 */
export function createDaycareEgg(data: EggDataSource, parents: [PokemonInstance, PokemonInstance], offspring: number, otId: number, rng: Rng, versionGroup: SpriteVersionGroup = VERSION): PokemonInstance {
  const { species, mother, father } = eggParents(parents, offspring, data);
  const personality = ((offspring | (random16(rng) << 16)) >>> 0);
  const egg = newEgg(data, species, otId, rng, personality, EGG_LOCATION_DAYCARE, versionGroup);

  const stats = ["hp", "attack", "defense", "speed", "spAttack", "spDefense"] as const;
  const available = [0, 1, 2, 3, 4, 5];
  const selected: number[] = [];
  for (let i = 0; i < 3; i++) {
    const pick = available[random16(rng) % (6 - i)]!;
    selected.push(pick);
    removeIvIndex(available, pick);
  }
  const ivs = { ...egg.ivs };
  const from = selected.map(() => random16(rng) % 2);
  selected.forEach((stat, i) => {
    const key = stats[stat]!;
    ivs[key] = parents[from[i]!]!.ivs[key];
  });

  const info = data.species(species)!;
  const learnset = data.learnset(info.name, versionGroup);
  const moves = egg.moves.map((slot) => ({ ...slot }));
  const fatherMoves = father.moves.map((slot) => slot.move);
  const motherMoves = mother.moves.map((slot) => slot.move);
  const eggMoves = learnset?.egg ?? [];
  for (const move of fatherMoves) if (eggMoves.includes(move)) giveMove(data, moves, move);
  const machines = new Set(data.machines(versionGroup).map((machine) => machine.move));
  for (const move of fatherMoves) if (machines.has(move) && learnset?.machine.includes(move)) giveMove(data, moves, move);
  const levelUp = new Set((learnset?.levelUp ?? []).map((entry) => entry.move));
  for (const move of fatherMoves) if (motherMoves.includes(move) && levelUp.has(move)) giveMove(data, moves, move);
  return { ...egg, ivs, moves };
}

/**
 * CreatedHatchedMon + AddHatchedMonToParty: o filhote do jogador, nível 5, amizade 120, encontrado (nível 0) aqui. O
 * CreateMon com OT_ID_PLAYER_ID dá o OT ID, o nome e o gênero de quem chocou (`ot`).
 */
export function hatchEgg(data: PokemonDataSource, egg: PokemonInstance, otId: number, location: string, ot?: { name: string; gender: "male" | "female" }): PokemonInstance {
  const info = data.species(egg.species);
  if (!info) throw new Error("Espécie #" + egg.species + " não existe.");
  const { isEgg: _egg, otName: _otName, otGender: _otGender, ...rest } = egg;
  return {
    ...rest,
    ...(ot ? { otName: ot.name, otGender: ot.gender } : {}),
    otId: otId >>> 0,
    shiny: isShiny(otId >>> 0, egg.personality),
    level: EGG_HATCH_LEVEL,
    experience: data.experienceForLevel(info.growthRate, EGG_HATCH_LEVEL),
    friendship: HATCHED_FRIENDSHIP,
    ball: "poke-ball",
    metLevel: 0,
    metLocation: location,
    nickname: null,
    hp: null,
    status: null,
    moves: egg.moves.length ? egg.moves.map((slot) => ({ ...slot, pp: data.move(slot.move)?.pp ?? slot.pp, ppUps: 0 })) : initialMoveset(data, data.learnset(info.name, egg.versionGroup)?.levelUp ?? [], EGG_HATCH_LEVEL),
  };
}
