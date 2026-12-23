import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../shared/paths.js";
import { hoennSectionName } from "../../hoenn-render/region.js";
import { mapsecOf } from "../questLog.js";
import type { World, WorldMap } from "../world.js";
import type { ShowKind } from "./tvShows.js";

/** A televisão do pokeemerald (tools/scraper/hoenn/tv.ts): o bloco ligado e desligado e os textos dos programas. */

interface TvFile {
  tiles: NonNullable<WorldMap["metatiles"]>;
  texts: Record<string, string>;
}

const file = path.join(paths.generatedData, "hoenn", "tv.json");
const data: TvFile = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as TvFile) : { tiles: {}, texts: {} };

export const TV_ON = "METATILE_Building_TV_On";
export const TV_OFF = "METATILE_Building_TV_Off";

/** SetTVMetatilesOnMap: todos os blocos MB_TELEVISION do mapa, "x,y". */
export function televisions(world: Pick<World, "behaviors">, map: Pick<WorldMap, "cells" | "width">): string[] {
  const television = world.behaviors.MB_TELEVISION;
  return map.cells.flatMap((cell, index) => ((cell & 0x1ff) === television ? [(index % map.width) + "," + Math.floor(index / map.width)] : []));
}

/** Os blocos da TV entram em map.metatiles dos mapas que têm uma, e os textos dos programas em world.texts. */
export function addTelevisions(maps: Record<string, WorldMap>, behaviors: Record<string, number>, texts: Record<string, string>, translated: Record<string, { pt?: string }>): void {
  for (const map of Object.values(maps)) if (televisions({ behaviors }, map).length) map.metatiles = { ...map.metatiles, ...data.tiles };
  for (const [label, en] of Object.entries(data.texts)) texts[label] = translated[label]?.pt ?? en;
}

/** GetMapName: o nome da região do mapa, com a capitalização normal ("ROUTE 119" -> "Route 119"). */
export const placeName = (world: World, map: string): string =>
  hoennSectionName(mapsecOf(world, map)).toLowerCase().replace(/(^|[\s.-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()).replace(/\bPok[eé]mon\b/i, "Pokémon");

/** TVSHOW_*: os programas que passam sem mistura de registros (TVGROUP_NORMAL) e os que só passam na TV dos outros (TVGROUP_RECORD_MIX). */
const NORMAL_SHOWS: Partial<Record<number, ShowKind>> = {
  1: "FAN_CLUB_LETTER", 2: "RECENT_HAPPENINGS", 3: "PKMN_FAN_CLUB_OPINIONS", 5: "NAME_RATER_SHOW", 6: "BRAVO_TRAINER_POKEMON_PROFILE", 7: "BRAVO_TRAINER_BATTLE_TOWER_PROFILE",
  8: "CONTEST_LIVE_UPDATES", 9: "3_CHEERS_FOR_POKEBLOCKS", 10: "BATTLE_UPDATE", 11: "FAN_CLUB_SPECIAL", 12: "LILYCOVE_CONTEST_LADY",
};
const RECORD_MIX_SHOWS: readonly ShowKind[] = [
  "POKEMON_TODAY_CAUGHT", "SMART_SHOPPER", "POKEMON_TODAY_FAILED", "FISHING_ADVICE", "WORLD_OF_MASTERS", "TODAYS_RIVAL_TRAINER", "TREND_WATCHER", "TREASURE_INVESTIGATORS", "FIND_THAT_GAMER", "BREAKING_NEWS",
  "SECRET_BASE_VISIT", "LOTTO_WINNER", "BATTLE_SEMINAR", "TRAINER_FAN_CLUB", "CUTIES", "FRONTIER", "NUMBER_ONE", "SECRET_BASE_SECRETS", "SAFARI_FAN_CLUB",
];
const NUMBERS = new Map<ShowKind, number>([
  ...Object.entries(NORMAL_SHOWS).map(([id, kind]) => [kind!, Number(id)] as const),
  ...RECORD_MIX_SHOWS.map((kind, index) => [kind, 21 + index] as const),
  ["MASS_OUTBREAK", 41],
]);
export const showNumber = (kind: ShowKind): number => NUMBERS.get(kind)!;
/** O programa normal de um número TVSHOW_* (as entrevistas). */
export const normalShow = (id: number): ShowKind | undefined => NORMAL_SHOWS[id];

/** sPokeOutbreakSpeciesList */
export const OUTBREAKS: readonly { species: string; moves: string[]; level: number; map: string }[] = [
  { species: "SPECIES_SEEDOT", moves: ["bide", "harden", "leech-seed"], level: 3, map: "MAP_ROUTE102" },
  { species: "SPECIES_NUZLEAF", moves: ["harden", "growth", "nature-power", "leech-seed"], level: 15, map: "MAP_ROUTE114" },
  { species: "SPECIES_SEEDOT", moves: ["harden", "growth", "nature-power", "leech-seed"], level: 13, map: "MAP_ROUTE117" },
  { species: "SPECIES_SEEDOT", moves: ["giga-drain", "frustration", "solar-beam", "leech-seed"], level: 25, map: "MAP_ROUTE120" },
  { species: "SPECIES_SKITTY", moves: ["growl", "tackle", "tail-whip", "attract"], level: 8, map: "MAP_ROUTE116" },
];

/** sNumberOneVarsAndThresholds: quantas vezes no dia bastam para o programa dos números 1. */
export const NUMBER_ONE: readonly [name: string, least: number][] = [
  ["VAR_DAILY_SLOTS", 100], ["VAR_DAILY_ROULETTE", 50], ["VAR_DAILY_WILDS", 100], ["VAR_DAILY_BLENDER", 20], ["VAR_DAILY_PLANTED_BERRIES", 20], ["VAR_DAILY_PICKED_BERRIES", 20], ["VAR_DAILY_BP", 30],
];

/** POKENEWS_*: o nome dos textos de cada notícia (gPokeNewsText<nome>_Upcoming, _Ongoing e _Ending). */
export const POKENEWS = ["", "Slateport", "GameCorner", "Lilycove", "BlendMaster"] as const;
export const POKENEWS_SLATEPORT = 1;
export const POKENEWS_GAME_CORNER = 2;
export const POKENEWS_LILYCOVE = 3;
export const POKENEWS_BLENDMASTER = 4;
