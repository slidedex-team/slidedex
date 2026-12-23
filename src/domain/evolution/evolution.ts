import type { EvolutionData, SpeciesData } from "../gamedata.js";
import { genderFromPersonality } from "../personality.js";
import { defaultForm } from "../pokemon/create.js";
import { pokemonStats } from "../pokemon/stats.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { learnMoves, levelUpMovesAt } from "./moves.js";
import { calculateMonStats, maxHpOf, requireSpecies } from "./stats.js";
import {
  DAY_EVO_HOUR_BEGIN,
  DAY_EVO_HOUR_END,
  FRIENDSHIP_EVO_THRESHOLD,
  KANTO_SPECIES_END,
  NIGHT_EVO_HOUR_BEGIN,
  NIGHT_EVO_HOUR_END,
  PARTY_SIZE,
  type EvolutionCheck,
  type EvolutionDataSource,
  type EvolutionMethod,
  type EvolutionTrigger,
  type LevelUpContext,
} from "./types.js";

export function holdEffectOf(data: Pick<EvolutionDataSource, "item">, item: string | null): string | null {
  return item ? (data.item(item)?.holdEffect ?? null) : null;
}

/** Divisão do Wurmple: (personality >> 16) % 10 <= 4 vira Silcoon, senão Cascoon. */
export function wurmpleValue(personality: number): number {
  return ((personality >>> 16) & 0xffff) % 10;
}

/**
 * GetEvolutionTargetSpecies (pokeemerald/pokefirered src/pokemon.c). Everstone bloqueia todos os modos.
 * Subir de nível e troca percorrem a tabela inteira e a última entrada válida vence; item para na
 * primeira pedra que bate.
 */
export function evolutionTarget(data: EvolutionDataSource, pokemon: PokemonInstance, trigger: EvolutionTrigger): EvolutionCheck {
  if (pokemon.isEgg) return { evolves: false, reason: "no-evolution" };
  // GetEvolutionTargetSpecies: a Everstone segura tudo, menos o EVO_MODE_ITEM_CHECK da tela de escolher o Pokémon
  if (holdEffectOf(data, pokemon.heldItem) === "PREVENT_EVOLVE" && !(trigger.kind === "item" && trigger.check)) return { evolves: false, reason: "everstone" };

  const evolutions = data.evolutionsFrom(pokemon.species);
  let match: { evolution: EvolutionData; consumesHeldItem: boolean } | null = null;
  if (trigger.kind === "level-up") {
    for (const evolution of evolutions) if (levelUpMatches(data, pokemon, evolution, trigger)) match = { evolution, consumesHeldItem: false };
  } else if (trigger.kind === "trade") {
    for (const evolution of evolutions) {
      if (evolution.method === "trade") match = { evolution, consumesHeldItem: false };
      if (evolution.method === "trade-item" && pokemon.heldItem !== null && evolution.item === pokemon.heldItem) {
        match = { evolution, consumesHeldItem: true };
      }
    }
  } else {
    const item = data.item(trigger.item)?.name ?? trigger.item;
    const evolution = evolutions.find((entry) => entry.method === "item" && entry.item === item);
    if (evolution) match = { evolution, consumesHeldItem: false };
  }

  if (!match) return { evolves: false, reason: "no-evolution" };
  const nationalDex = trigger.nationalDex ?? true;
  if (pokemon.versionGroup === "firered-leafgreen" && !nationalDex && match.evolution.to > KANTO_SPECIES_END) {
    return { evolves: false, reason: "national-dex-required", species: match.evolution.to, method: match.evolution.method as EvolutionMethod };
  }
  return {
    evolves: true,
    species: match.evolution.to,
    method: match.evolution.method as EvolutionMethod,
    consumesHeldItem: match.consumesHeldItem,
  };
}

function levelUpMatches(data: EvolutionDataSource, pokemon: PokemonInstance, evolution: EvolutionData, context: LevelUpContext): boolean {
  const reachedLevel = evolution.param <= pokemon.level;
  const friendly = pokemon.friendship >= FRIENDSHIP_EVO_THRESHOLD;
  const rtc = pokemon.versionGroup !== "firered-leafgreen";
  const hour = context.hour;
  switch (evolution.method) {
    case "friendship":
      return friendly;
    case "friendship-day":
      return rtc && hour !== undefined && hour >= DAY_EVO_HOUR_BEGIN && hour < DAY_EVO_HOUR_END && friendly;
    case "friendship-night":
      return rtc && hour !== undefined && hour >= NIGHT_EVO_HOUR_BEGIN && hour < NIGHT_EVO_HOUR_END && friendly;
    case "level":
    case "level-ninjask":
      return reachedLevel;
    case "level-atk-gt-def":
    case "level-atk-eq-def":
    case "level-atk-lt-def": {
      if (!reachedLevel) return false;
      const stats = pokemonStats(pokemon, requireSpecies(data, pokemon.species));
      if (evolution.method === "level-atk-gt-def") return stats.attack > stats.defense;
      if (evolution.method === "level-atk-eq-def") return stats.attack === stats.defense;
      return stats.attack < stats.defense;
    }
    case "level-silcoon":
      return reachedLevel && wurmpleValue(pokemon.personality) <= 4;
    case "level-cascoon":
      return reachedLevel && wurmpleValue(pokemon.personality) > 4;
    case "beauty":
      return evolution.param <= (context.beauty ?? pokemon.condition?.beauty ?? 0);
    default:
      return false;
  }
}

export interface EvolutionResult {
  pokemon: PokemonInstance;
  from: number;
  to: number;
  /** Golpes do learnset da nova espécie no nível atual que entraram em vaga livre. */
  learnedMoves: string[];
  /** Golpes desse nível que esperam decisão (`decidePendingMove`). */
  pendingMoves: string[];
  /** A pré-evolução é o Nincada: chame `createShedinja` depois de resolver os golpes pendentes. */
  spawnsShedinja: boolean;
}

/**
 * Aplica a evolução como EVOSTATE_SET_MON_EVOLVED + EVOSTATE_TRY_LEARN_MOVE (evolution_scene.c):
 * troca a espécie, roda CalculateMonStats (o dano sofrido se mantém), EvolutionRenameMon e tenta
 * aprender os golpes da nova espécie no nível atual. A habilidade segue o mesmo bit (`abilitySlot`)
 * e o gênero é recalculado do personality, como a Gen 3 faz (ex.: Azurill fêmea pode virar Marill macho).
 */
export function evolvePokemon(
  data: EvolutionDataSource,
  pokemon: PokemonInstance,
  evolution: { species: number; consumesHeldItem?: boolean },
): EvolutionResult {
  const from = requireSpecies(data, pokemon.species);
  const to = requireSpecies(data, evolution.species);
  if (!data.evolutionsFrom(from.dex).some((entry) => entry.to === to.dex)) {
    throw new Error(`${from.displayName} não evolui para ${to.displayName}.`);
  }

  const changed: PokemonInstance = {
    ...pokemon,
    species: to.dex,
    form: defaultForm(to),
    gender: genderFromPersonality(to.genderRate, pokemon.personality),
    nickname: renamedNickname(pokemon.nickname, from),
    heldItem: evolution.consumesHeldItem ? null : pokemon.heldItem,
  };
  const evolved = calculateMonStats(data, changed, maxHpOf(data, pokemon)).pokemon;
  const learning = learnMoves(data, evolved, levelUpMovesAt(data, evolved, evolved.level));
  return {
    pokemon: learning.pokemon,
    from: from.dex,
    to: to.dex,
    learnedMoves: learning.learned,
    pendingMoves: learning.pending,
    spawnsShedinja: data.evolutionsFrom(from.dex)[0]?.method === "level-ninjask",
  };
}

function renamedNickname(nickname: string | null, from: SpeciesData): string | null {
  if (nickname === null) return null;
  return nickname.trim().toLowerCase() === from.displayName.toLowerCase() ? null : nickname;
}

/**
 * CreateShedinja (evolution_scene.c): depois que o Nincada vira Ninjask e termina de aprender golpes,
 * se a primeira evolução da pré-evolução for EVO_LEVEL_NINJASK e houver vaga na equipe (`partySize`
 * conta o Ninjask), surge a segunda entrada da tabela (Shedinja) copiada do Ninjask: mesmos personality,
 * OT, IVs, EVs, EXP, golpes/PP, amizade, Poké Ball e dados de encontro; sem apelido, sem item e sem
 * status, com PS 1. A Gen 3 não exige Poké Ball na mochila (isso só começa na Gen 4).
 */
export function createShedinja(
  data: EvolutionDataSource,
  ninjask: PokemonInstance,
  options: { preEvolution: number; partySize: number },
): PokemonInstance | null {
  const [first, second] = data.evolutionsFrom(options.preEvolution);
  if (first?.method !== "level-ninjask" || !second || options.partySize >= PARTY_SIZE) return null;
  const shedinja = requireSpecies(data, second.to);
  const copy: PokemonInstance = {
    ...ninjask,
    moves: ninjask.moves.map((slot) => ({ ...slot })),
    ivs: { ...ninjask.ivs },
    evs: { ...ninjask.evs },
    species: shedinja.dex,
    form: defaultForm(shedinja),
    gender: genderFromPersonality(shedinja.genderRate, ninjask.personality),
    nickname: null,
    heldItem: null,
    status: null,
  };
  return calculateMonStats(data, copy, maxHpOf(data, ninjask)).pokemon;
}
