import { readFileSync } from "node:fs";
import path from "node:path";
import type { Container } from "../../core/container.js";
import type { SpeciesData } from "../../domain/gamedata.js";
import type { PokedexFlags } from "../../db/repositories/PokedexRepository.js";
import { paths } from "../../shared/paths.js";

/** KANTO_DEX_COUNT (include/constants/pokedex.h): sem a National Dex a Pokédex só mostra 001 a 151. */
export const KANTO_DEX_COUNT = 151;
/** NATIONAL_DEX_COUNT: com a National Dex (EnableNationalPokedex) vai até 386. */
export const NATIONAL_DEX_COUNT = 386;

/** "numerical" é a ordem numérica de Kanto e "national" a nacional (DEX_ORDER_NUMERICAL_NATIONAL). */
export type DexOrder = "numerical" | "atoz" | "type" | "lightest" | "smallest" | "national";
export const DEX_ORDERS: DexOrder[] = ["numerical", "atoz", "type", "lightest", "smallest", "national"];

/** Vistos e capturados (número nacional) e se o jogador já tem a National Dex (IsNationalPokedexEnabled). */
export interface DexFlags extends PokedexFlags {
  national?: boolean;
}

export interface DexRow {
  dex: number;
  seen: boolean;
  caught: boolean;
}

interface DexData {
  typeOrder: number[];
  habitats: { key: string; pages: number[][] }[];
}

let data: DexData | undefined;
/** gPokedexOrder_Type e gDexCategories (data/generated/pokedex.json, do scraper "pokedex"). */
export function dexData(): DexData {
  data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "pokedex.json"), "utf8")) as DexData;
  return data;
}

/** FLAG_SYS_POKEDEX_GET: a Pokédex só existe depois que o Prof. Oak entrega (na volta do Oak's Parcel). */
export async function hasPokedex(container: Container, userId: string): Promise<boolean> {
  return Boolean((await container.campaigns?.get(userId))?.state.flags.includes("FLAG_SYS_POKEDEX_GET"));
}

export const NO_POKEDEX = "Você ainda não tem uma Pokédex. Leve o Oak's Parcel do Poké Mart de Viridian City ao Prof. Oak e ele te entrega uma.";

/** IsNationalPokedexEnabled: FLAG_SYS_NATIONAL_DEX da campanha (o Oak liga depois do Hall of Fame com 60 vistos). */
export async function nationalDexEnabled(container: Container, userId: string): Promise<boolean> {
  return Boolean((await container.campaigns?.get(userId))?.state.flags.includes("FLAG_SYS_NATIONAL_DEX"));
}

/** O último número que a Pokédex mostra (max_n de DexScreen_CountMonsInOrderedList). */
export function dexLimit(flags: DexFlags): number {
  return flags.national ? NATIONAL_DEX_COUNT : KANTO_DEX_COUNT;
}

/** Vistos e capturados: a tabela pokedex mais o que o jogador tem agora (que fica registrado na hora). */
export async function pokedexFlags(container: Container, userId: string): Promise<DexFlags> {
  const stored = (await container.pokedex?.get(userId)) ?? { seen: new Set<number>(), caught: new Set<number>() };
  const owned = await container.pokemon.ownedSpecies(userId);
  const missing = [...owned].filter((dex) => !stored.caught.has(dex));
  if (missing.length) await container.pokedex?.markCaught(userId, missing);
  const caught = new Set([...stored.caught, ...owned]);
  return { seen: new Set([...stored.seen, ...caught]), caught, national: await nationalDexEnabled(container, userId) };
}

/** DexScreen_GetDexCount(…, 0): só os 151 de Kanto. */
export function kantoCount(set: Set<number>): number {
  let count = 0;
  for (const dex of set) if (dex >= 1 && dex <= KANTO_DEX_COUNT) count++;
  return count;
}

/** DexScreen_GetDexCount(…, 1): os 386. */
export function nationalCount(set: Set<number>): number {
  let count = 0;
  for (const dex of set) if (dex >= 1 && dex <= NATIONAL_DEX_COUNT) count++;
  return count;
}

/**
 * DexScreen_CountMonsInOrderedList: a ordem numérica vai até o último visto (os não vistos ficam "-----"), A a Z mostra
 * os vistos e tipo, mais leves e menores só os capturados. Com a National Dex as buscas vão até o 386 e aparece a ordem
 * numérica nacional; a de Kanto continua nos 151.
 */
export function orderedRows(order: DexOrder, flags: DexFlags, species: (dex: number) => SpeciesData | undefined): DexRow[] {
  const row = (dex: number): DexRow => ({ dex, seen: flags.seen.has(dex), caught: flags.caught.has(dex) });
  const max = dexLimit(flags);
  const all = Array.from({ length: max }, (_, i) => i + 1);
  switch (order) {
    case "numerical":
    case "national": {
      const numbers = order === "national" ? all : all.slice(0, KANTO_DEX_COUNT);
      const last = Math.max(0, ...numbers.filter((dex) => flags.seen.has(dex)));
      return numbers.slice(0, last).map(row);
    }
    case "atoz":
      return all
        .filter((dex) => flags.seen.has(dex))
        .sort((a, b) => (species(a)?.displayName ?? "").localeCompare(species(b)?.displayName ?? "", "en") || a - b)
        .map(row);
    case "type":
      return dexData().typeOrder.filter((dex) => dex <= max && flags.caught.has(dex)).map(row);
    case "lightest":
    case "smallest": {
      const size = (dex: number) => (order === "lightest" ? species(dex)?.weightHg : species(dex)?.heightDm) ?? 0;
      return all.filter((dex) => flags.caught.has(dex)).sort((a, b) => size(a) - size(b) || a - b).map(row);
    }
  }
}

export interface HabitatPage {
  /** Índice da página em gDexCategories (para voltar ao mesmo lugar). */
  index: number;
  mons: number[];
}

/** DexScreen_IsPageUnlocked / CreateCategoryPageSpeciesList: só as páginas com algum visto (DexScreen_CanShowMonInDex: sem a National Dex, só Kanto). */
export function habitatPages(habitat: number, flags: DexFlags): HabitatPage[] {
  const pages = dexData().habitats[habitat]?.pages ?? [];
  const max = dexLimit(flags);
  return pages
    .map((mons, index) => ({ index, mons: mons.filter((dex) => dex >= 1 && dex <= max && flags.seen.has(dex)) }))
    .filter((page) => page.mons.length > 0);
}

/** Altura e peso em metros e quilos (gPokedexEntries guarda decímetros e hectogramas). */
export function formatHeight(heightDm: number | undefined, known: boolean): string {
  return known && heightDm !== undefined ? (heightDm / 10).toFixed(1).replace(".", ",") + " m" : "??,? m";
}

export function formatWeight(weightHg: number | undefined, known: boolean): string {
  return known && weightHg !== undefined ? (weightHg / 10).toFixed(1).replace(".", ",") + " kg" : "???,? kg";
}

/** "Pokémon Semente" -> "POKéMON SEMENTE" (DexScreen_PrintMonCategory; "?????" se ainda não foi capturado). */
export function dexCategory(genus: string, known: boolean): string {
  const name = genus.replace(/^Pokémon\s+/i, "").replace(/\s+Pokémon$/i, "");
  return "POKéMON " + (known ? name.toLocaleUpperCase("pt-BR") : "?????");
}

export function dexName(species: SpeciesData | undefined): string {
  return (species?.displayName ?? "?????").toLocaleUpperCase("pt-BR");
}
