import { readFileSync } from "node:fs";
import path from "node:path";
import type { Container } from "../../core/container.js";
import type { SpeciesData } from "../../domain/gamedata.js";
import type { PokedexFlags } from "../../db/repositories/PokedexRepository.js";
import { gameOf } from "../../db/saves.js";
import { paths } from "../../shared/paths.js";

/** KANTO_DEX_COUNT (include/constants/pokedex.h): sem a National Dex a Pokédex só mostra 001 a 151. */
export const KANTO_DEX_COUNT = 151;
/** HasAllHoennMons: os 200 primeiros da Pokédex de Hoenn; Jirachi (201) e Deoxys (202) não contam. */
export const HOENN_DEX_COMPLETE = 200;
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
  /** gPokedexOrder_Weight e gPokedexOrder_Height (número nacional, do mais leve e do menor). */
  weightOrder: number[];
  heightOrder: number[];
  habitats: { key: string; pages: number[][] }[];
  /** gPokedexEntries: [pokemonScale, pokemonOffset, trainerScale, trainerOffset] pelo número nacional. */
  sizes: Record<string, [number, number, number, number]>;
  /** sAreaMarkers: [forma (MARKER_CIRCULAR...), x, y] de cada DEX_AREA. */
  areaMarkers: Record<string, [number, number, number]>;
  /** sDexAreas_Kanto e sDexAreas_Sevii1..7: [MAPSEC, DEX_AREA]. */
  dexAreas: { kanto: [string, string][]; sevii: [string, string][][] };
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

/** O aviso de quem ainda não tem a Pokédex: em Hoenn o Prof. Birch entrega depois da batalha com o rival na Route 103. */
export const noPokedex = (userId: string): string => (gameOf(userId) === "emerald" ? "Você ainda não tem uma Pokédex. Vença seu rival na Route 103 e volte ao laboratório do Prof. Birch, que te entrega uma." : NO_POKEDEX);

export const NO_POKEDEX = "Você ainda não tem uma Pokédex. Leve o Oak's Parcel do Poké Mart de Viridian City ao Prof. Oak e ele te entrega uma.";

/** IsNationalPokedexEnabled: FLAG_SYS_NATIONAL_DEX da campanha (o Oak liga depois do Hall of Fame, com One Island visitada e 60 capturados de Kanto). */
export async function nationalDexEnabled(container: Container, userId: string): Promise<boolean> {
  return Boolean((await container.campaigns?.get(userId))?.state.flags.includes("FLAG_SYS_NATIONAL_DEX"));
}

/** Quem pode evoluir para fora da Pokédex da região: em Hoenn todos, e em Kanto quem tem a National Dex. */
export async function evolvesFreely(container: Container, userId: string): Promise<boolean> {
  return gameOf(userId) === "emerald" || nationalDexEnabled(container, userId);
}

/** O último número que a Pokédex mostra (max_n de DexScreen_CountMonsInOrderedList). */
export function dexLimit(flags: DexFlags): number {
  return flags.national ? NATIONAL_DEX_COUNT : KANTO_DEX_COUNT;
}

/** Se a Pokédex do jogador mostra a espécie: sem a National Dex, só as da região do jogo. */
export function inDex(flags: DexFlags, species: SpeciesData, versionGroup: ReturnType<typeof gameOf>): boolean {
  if (versionGroup === "emerald" && !flags.national) return Boolean(species.pokedex.hoenn);
  return species.dex <= dexLimit(flags);
}

/** O número que a Pokédex do jogador mostra para a espécie (SpeciesToPokedexNum): em Hoenn, o de lá até a National Dex. */
export const shownNumber = (flags: DexFlags, species: SpeciesData, versionGroup: ReturnType<typeof gameOf>): number => (versionGroup === "emerald" && !flags.national ? (species.pokedex.hoenn ?? species.dex) : species.dex);

/** Vistos e capturados: a tabela pokedex mais o que o jogador tem agora (que fica registrado na hora). */
export async function pokedexFlags(container: Container, userId: string): Promise<DexFlags> {
  const stored = (await container.pokedex?.get(userId)) ?? { seen: new Set<number>(), caught: new Set<number>() };
  const owned = await container.pokemon.ownedSpecies(userId);
  const missing = [...owned].filter((dex) => !stored.caught.has(dex));
  if (missing.length) await container.pokedex?.markCaught(userId, missing);
  const caught = new Set([...stored.caught, ...owned]);
  return { seen: new Set([...stored.seen, ...caught]), caught, ...(stored.personalities?.size ? { personalities: stored.personalities } : {}), national: await nationalDexEnabled(container, userId) };
}

/** DexScreen_GetDexCount(…, 0): só os 151 de Kanto. */
/** GetHoennPokedexCount: os da Pokédex de Hoenn (202, com Jirachi e Deoxys). */
export function hoennCount(data: Container["gameData"], set: Set<number>): number {
  return [...set].filter((dex) => data.species(dex)?.pokedex.hoenn).length;
}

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
 * os vistos e tipo, mais leves e menores só os capturados, na ordem das tabelas de pokedex_orders.h (os empates de peso
 * e altura seguem a tabela). Com a National Dex as buscas vão até o 386 e aparece a ordem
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
      return dexData().weightOrder.filter((dex) => dex <= max && flags.caught.has(dex)).map(row);
    case "smallest":
      return dexData().heightOrder.filter((dex) => dex <= max && flags.caught.has(dex)).map(row);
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

/** GetUnlockedSeviiAreas: as ilhas já visitadas (FLAG_WORLD_MAP_ONE_ISLAND a SEVEN_ISLAND), da One à Seven. */
export function unlockedSeviiAreas(flags: readonly string[]): boolean[] {
  return ["ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN"].map((n) => flags.includes("FLAG_WORLD_MAP_" + n + "_ISLAND"));
}

/** sRoamerPairs: Entei, Suicune e Raikou (o mapa da Pokédex só mostra o do inicial do jogador, onde ele está). */
const ROAMERS = new Set([243, 244, 245]);

type WildTables = Partial<Record<"land" | "water" | "fishing" | "rockSmash", { mons: { species: string }[] }>>;

export interface AreaContext {
  flags: readonly string[];
  /** O cão lendário do jogador (gSaveBlock1Ptr->roamer). */
  roamer?: { species: number; active: boolean; map: string } | undefined;
  /** Os mapas do bot com as tabelas de encontro (gWildMonHeaders) e a seção de cada um. */
  maps: Record<string, { mapsec?: string; encounters?: WildTables | null } | undefined>;
  /** "SPECIES_MR_MIME" -> 122. */
  dexOf: (species: string) => number | undefined;
}

/**
 * GetSpeciesPokedexAreaMarkers (wild_pokemon_area.c): cada mapa com o Pokémon em alguma tabela (grama, água, pesca,
 * Rock Smash) marca a DEX_AREA da seção dele em Kanto e nas Sevii já liberadas; os cães lendários só aparecem onde
 * estão agora (GetRoamerPokedexAreaMarkers). Devolve as DEX_AREA na ordem do jogo (pode repetir).
 */
export function speciesAreas(dex: number, context: AreaContext): string[] {
  const { kanto, sevii } = dexData().dexAreas;
  const areasOf = (mapsec: string, table: [string, string][]) => table.filter(([id]) => id === mapsec).map(([, area]) => area);
  if (ROAMERS.has(dex)) {
    const roamer = context.roamer;
    if (!roamer?.active || roamer.species !== dex) return [];
    return areasOf(context.maps[roamer.map]?.mapsec ?? "", kanto).slice(0, 1);
  }
  const unlocked = unlockedSeviiAreas(context.flags);
  const areas: string[] = [];
  for (const map of Object.values(context.maps)) {
    const tables = map?.encounters;
    if (!tables || !map.mapsec) continue;
    const found = Object.values(tables).some((table) => table?.mons.some((mon) => context.dexOf(mon.species) === dex));
    if (!found) continue;
    areas.push(...areasOf(map.mapsec, kanto));
    sevii.forEach((table, island) => {
      if (unlocked[island]) areas.push(...areasOf(map.mapsec!, table));
    });
  }
  return areas;
}

/** CreatePokedexAreaMarkers: os marcadores (forma, x, y) das áreas, sem repetir. */
export function areaMarkers(areas: string[]): [number, number, number][] {
  const markers = dexData().areaMarkers;
  return [...new Set(areas)].flatMap((area) => (markers[area] && area !== "DEX_AREA_NONE" ? [markers[area]] : []));
}

/** gPokedexEntries[dex]: escala e deslocamento do Pokémon e do treinador na comparação de tamanho. */
export function sizeComparison(dex: number): { pokemonScale: number; pokemonOffset: number; trainerScale: number; trainerOffset: number } {
  const [pokemonScale, pokemonOffset, trainerScale, trainerOffset] = dexData().sizes[String(dex)] ?? [256, 0, 256, 0];
  return { pokemonScale, pokemonOffset, trainerScale, trainerOffset };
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
