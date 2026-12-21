import type { EvolutionData, ItemData } from "../gamedata.js";
import type { PokemonDataSource } from "../pokemon/types.js";

export interface EvolutionDataSource extends PokemonDataSource {
  evolutionsFrom(dex: number): readonly EvolutionData[];
  item(name: string): Pick<ItemData, "name" | "holdEffect"> | undefined;
}

export type EvolutionMethod =
  | "level"
  | "friendship"
  | "friendship-day"
  | "friendship-night"
  | "level-atk-gt-def"
  | "level-atk-eq-def"
  | "level-atk-lt-def"
  | "level-silcoon"
  | "level-cascoon"
  | "level-ninjask"
  | "level-shedinja"
  | "beauty"
  | "item"
  | "trade"
  | "trade-item";

/**
 * Contexto do EVO_MODE_NORMAL (subir de nível, inclusive por Rare Candy).
 *
 * - `hour`: hora local (0–23) que o RTC do Ruby/Sapphire/Emerald daria. Dia é 12–23 e noite 0–11
 *   (DAY_EVO_HOUR_BEGIN/END e NIGHT_EVO_HOUR_BEGIN/END em pokeemerald src/pokemon.c). Sem hora, as
 *   evoluções de dia/noite não acontecem. O FireRed/LeafGreen não tem relógio: o decomp deixa
 *   EVO_FRIENDSHIP_DAY/NIGHT comentados, então ali Eevee nunca vira Espeon/Umbreon, com ou sem hora.
 * - `beauty`: condição Beauty (concursos/Pokéblocks) para o Feebas. O PokemonInstance ainda não guarda
 *   esse campo, então o padrão é 0 e o Feebas só evolui quando o chamador informar o valor.
 * - `nationalDex`: no FRLG, sem a National Dex, a cena de evolução cancela qualquer evolução para
 *   espécies depois do Mew (Task_EvolutionScene). Padrão: true.
 */
export interface LevelUpContext {
  hour?: number;
  beauty?: number;
  nationalDex?: boolean;
}

export type EvolutionTrigger =
  | ({ kind: "level-up" } & LevelUpContext)
  /** `check`: EVO_MODE_ITEM_CHECK, a tela de Pokémon com a pedra (a Everstone não conta, pokemon.c:5044). */
  | { kind: "item"; item: string; nationalDex?: boolean; check?: boolean }
  | { kind: "trade"; nationalDex?: boolean };

export type EvolutionCheck =
  | { evolves: true; species: number; method: EvolutionMethod; consumesHeldItem: boolean }
  | { evolves: false; reason: "everstone" | "no-evolution" }
  /** O jogo acha a evolução (a cena começa), mas sem a National Dex ela para sozinha depois do Mew (Task_EvolutionScene). */
  | { evolves: false; reason: "national-dex-required"; species: number; method: EvolutionMethod };

export const FRIENDSHIP_EVO_THRESHOLD = 220;
export const DAY_EVO_HOUR_BEGIN = 12;
export const DAY_EVO_HOUR_END = 24;
export const NIGHT_EVO_HOUR_BEGIN = 0;
export const NIGHT_EVO_HOUR_END = 12;
export const KANTO_SPECIES_END = 151;
export const PARTY_SIZE = 6;
export const MAX_FRIENDSHIP = 255;
export const HM_MOVES = ["cut", "fly", "surf", "strength", "flash", "rock-smash", "waterfall", "dive"] as const;
