import type { LevelUpMove, SpeciesData } from "../gamedata.js";
import type { EditionId, SpriteVersionGroup } from "../games.js";
import { genderFromPersonality, hasFixedGender, isShiny, UNOWN_FORMS, unownFormFromPersonality, type Gender } from "../personality.js";
import { natureFromPersonality, type Nature, type StatBlock } from "../stats.js";
import { levelUpOf } from "./deoxys.js";
import { chance, cryptoRng, random16 } from "./rng.js";
import {
  MAX_LEVEL,
  MAX_MON_MOVES,
  SPECIES_DEOXYS,
  SPECIES_UNOWN,
  type MoveSlot,
  type PokemonDataSource,
  type PokemonInstance,
  type Rng,
} from "./types.js";

export const SHINY_ODDS = 8;
export const WILD_ITEM_CHANCE_NONE = 45;
export const WILD_ITEM_CHANCE_NOT_RARE = 95;

export interface CreatePokemonOptions {
  species: number;
  level: number;
  versionGroup: SpriteVersionGroup;
  otId: number;
  /** "roll": sorteio de 8 em 65536; "personality": como no jogo, sai da personalidade com o ID/SID do treinador (IsShinyOtIdPersonality). */
  shiny?: boolean | "roll" | "personality";
  form?: string;
  /** A versão do save: o Deoxys tem a forma do cartucho. */
  edition?: EditionId | undefined;
  ball?: string;
  metLocation?: string;
  heldItem?: string | null | "wild";
  /** CreateMonWithNature: sorteia personalidades até bater a natureza. */
  nature?: Nature;
  /** CreateMonWithGenderNatureLetter: também exige o gênero (ignorado em espécies de gênero fixo). */
  gender?: Gender;
  /** fixedIV: todos os IVs com esse valor (CreateMon com fixedIV < USE_RANDOM_IVS) */
  fixedIv?: number;
  /** GenerateUnownPersonalityByLetter: sorteia personalidades até a letra do Unown ser essa (0 = A ... 27 = ?). */
  unownLetter?: number;
}

export function createPokemon(data: PokemonDataSource, options: CreatePokemonOptions, rng: Rng = cryptoRng): PokemonInstance {
  const species = data.species(options.species);
  if (!species) throw new Error(`Espécie #${options.species} não existe nos dados da Gen 3.`);
  if (!Number.isInteger(options.level) || options.level < 1 || options.level > MAX_LEVEL) {
    throw new RangeError(`Nível inválido: ${options.level} (esperado 1 a ${MAX_LEVEL}).`);
  }
  const learnset = data.learnset(species.name, options.versionGroup);
  if (!learnset) throw new Error(`${species.displayName} não tem learnset em ${options.versionGroup}.`);

  const personality = rollPersonality(species.genderRate, options, rng);
  const mark = species.dex === SPECIES_DEOXYS ? markOf(options.edition) : {};
  const form = resolveForm(species, personality, options.form, options.versionGroup, options.edition);
  const shiny = typeof options.shiny === "boolean" ? options.shiny : options.shiny === "personality" ? isShiny(options.otId >>> 0, personality) : chance(rng, SHINY_ODDS, 0x10000);
  const ivs = options.fixedIv === undefined ? randomIvs(rng) : { hp: options.fixedIv, attack: options.fixedIv, defense: options.fixedIv, spAttack: options.fixedIv, spDefense: options.fixedIv, speed: options.fixedIv };
  const heldItem = options.heldItem === "wild" ? wildHeldItem(species, options.versionGroup, rng) : (options.heldItem ?? null);

  return {
    species: species.dex,
    form,
    ...mark,
    personality,
    otId: options.otId >>> 0,
    shiny,
    level: options.level,
    experience: data.experienceForLevel(species.growthRate, options.level),
    ivs,
    evs: { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 },
    nature: natureFromPersonality(personality),
    abilitySlot: species.abilities.length > 1 ? ((personality & 1) as 0 | 1) : 0,
    gender: genderFromPersonality(species.genderRate, personality),
    moves: initialMoveset(data, levelUpOf(data, species, { versionGroup: options.versionGroup, ...mark }), options.level),
    heldItem,
    friendship: species.baseFriendship,
    ball: options.ball ?? "poke-ball",
    metLevel: options.level,
    metLocation: options.metLocation ?? "unknown",
    versionGroup: options.versionGroup,
    nickname: null,
    hp: null,
    status: null,
  };
}

/** Rerola a personalidade de um selvagem (Synchronize / Cute Charm), refazendo o que depende dela. */
export function withPersonality(instance: PokemonInstance, species: SpeciesData, personality: number): PokemonInstance {
  return {
    ...instance,
    personality,
    form: species.dex === SPECIES_UNOWN ? unownFormFromPersonality(personality) : instance.form,
    nature: natureFromPersonality(personality),
    abilitySlot: species.abilities.length > 1 ? ((personality & 1) as 0 | 1) : 0,
    gender: genderFromPersonality(species.genderRate, personality),
  };
}

export function rollPersonality(genderRate: number, wanted: { nature?: Nature; gender?: Gender; unownLetter?: number }, rng: Rng): number {
  const gender = hasFixedGender(genderRate) ? undefined : wanted.gender;
  const letter = wanted.unownLetter === undefined ? undefined : UNOWN_FORMS[wanted.unownLetter];
  for (;;) {
    // GenerateUnownPersonalityByLetter (wild_encounter.c:248): (Random() << 16) | Random(), a metade de cima primeiro;
    // o resto é o Random32 do CreateMonWithNature, a metade de baixo primeiro
    const personality = letter !== undefined ? ((random16(rng) << 16) | random16(rng)) >>> 0 : rng.next32() >>> 0;
    if (letter !== undefined && unownFormFromPersonality(personality) !== letter) continue;
    if (wanted.nature !== undefined && natureFromPersonality(personality) !== wanted.nature) continue;
    if (gender !== undefined && genderFromPersonality(genderRate, personality) !== gender) continue;
    return personality;
  }
}

export function initialMoveset(data: Pick<PokemonDataSource, "move">, levelUp: readonly LevelUpMove[], level: number): MoveSlot[] {
  const moves: MoveSlot[] = [];
  for (const entry of levelUp) {
    if (entry.level > level) break;
    if (moves.some((slot) => slot.move === entry.move)) continue;
    if (moves.length === MAX_MON_MOVES) moves.shift();
    moves.push({ move: entry.move, pp: movePp(data, entry.move), ppUps: 0 });
  }
  return moves;
}

export function movePp(data: Pick<PokemonDataSource, "move">, name: string): number {
  const move = data.move(name);
  if (!move) throw new Error(`Golpe "${name}" não existe nos dados da Gen 3.`);
  return move.pp;
}

export function wildHeldItem(species: SpeciesData, versionGroup: SpriteVersionGroup, rng: Rng): string | null {
  const items = species.heldItems[versionGroup] ?? (versionGroup === "ruby-sapphire" ? species.heldItems.emerald : undefined);
  const roll = random16(rng) % 100;
  if (!items) return null;
  if (items.common !== null && items.common === items.rare) return items.common;
  if (roll < WILD_ITEM_CHANCE_NONE) return null;
  return roll < WILD_ITEM_CHANCE_NOT_RARE ? items.common : items.rare;
}

/** O Deoxys é Attack no FireRed, Defense no LeafGreen, Speed no Emerald e Normal em Ruby e Sapphire (e em Hoenn antes de escolher a versão). */
export function defaultForm(species: Pick<SpeciesData, "dex">, versionGroup?: SpriteVersionGroup, edition?: EditionId): string {
  if (species.dex !== SPECIES_DEOXYS) return "default";
  if (edition === "leafgreen") return "defense";
  if (edition === "emerald") return "speed";
  return versionGroup === "firered-leafgreen" ? "attack" : "normal";
}

const markOf = (edition: EditionId | undefined): Pick<PokemonInstance, "leafGreen" | "hoennForm"> =>
  edition === "leafgreen" ? { leafGreen: true } : edition === "emerald" ? { hoennForm: "speed" } : edition === "ruby" || edition === "sapphire" ? { hoennForm: "normal" } : {};

/** O Pokémon como ele fica no jogo em que entrou: o Deoxys pega a forma do cartucho, e os outros não mudam. */
export function settledIn(pokemon: PokemonInstance, species: SpeciesData, versionGroup: SpriteVersionGroup, edition?: EditionId): PokemonInstance {
  if (species.dex !== SPECIES_DEOXYS) return pokemon;
  const { leafGreen: _leafGreen, hoennForm: _hoennForm, ...rest } = pokemon;
  return { ...rest, form: defaultForm(species, versionGroup, edition), ...markOf(edition) };
}

function resolveForm(species: SpeciesData, personality: number, requested: string | undefined, versionGroup?: SpriteVersionGroup, edition?: EditionId): string {
  if (species.dex === SPECIES_UNOWN) return unownFormFromPersonality(personality);
  const fallback = defaultForm(species, versionGroup, edition);
  if (requested === undefined || requested === fallback) return fallback;
  if (species.forms.some((form) => form.key === requested)) return requested;
  throw new RangeError(`${species.displayName} não tem a forma "${requested}".`);
}

function randomIvs(rng: Rng): StatBlock {
  const first = random16(rng);
  const second = random16(rng);
  return {
    hp: first & 31,
    attack: (first >>> 5) & 31,
    defense: (first >>> 10) & 31,
    speed: second & 31,
    spAttack: (second >>> 5) & 31,
    spDefense: (second >>> 10) & 31,
  };
}
