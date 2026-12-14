import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";

/** Dados extraídos do pokefirered por tools/scraper/overworld (npm run assets). */
export interface WorldObject {
  /** LOCALID_* do decomp, ou "obj<n>" (posição na lista, como o local id do jogo) */
  id: string;
  gfx: string;
  x: number;
  y: number;
  elevation: number;
  movement: string;
  script: string;
  flag: string | null;
}

export interface WorldMap {
  id: string;
  name: string;
  type: string;
  width: number;
  height: number;
  below: string;
  above: string;
  /** Bloco repetido fora do mapa (border.bin), como o GBA desenha além da borda. */
  border: { width: number; height: number; below: string; above: string };
  connections: { map: string; offset: number; direction: "up" | "down" | "left" | "right" }[];
  warps: { x: number; y: number; elevation: number; dest: string; destWarp: number }[];
  objects: WorldObject[];
  coords: { x: number; y: number; elevation: number; script: string; var: string; value: string }[];
  bgs: { type: string; x: number; y: number; script: string | null; item?: string; flag?: string; facing?: string }[];
  cells: number[];
  encounters: { land?: EncounterTable; water?: EncounterTable } | null;
}

export interface EncounterTable {
  rate: number;
  mons: { min: number; max: number; species: string }[];
}

export interface WorldGraphics {
  file: string;
  width: number;
  height: number;
  frames: number;
}

/** Mapa vizinho que só aparece na paisagem (ainda não jogável). */
export interface WorldScenery {
  width: number;
  height: number;
  below: string;
  above: string;
}

interface Manifest {
  scenery?: Record<string, WorldScenery>;
  maps: Record<string, Omit<WorldMap, "objects"> & { objects: (Omit<WorldObject, "id"> & { localId: string | null })[] }>;
  graphics: Record<string, WorldGraphics>;
  behaviors: Record<string, number>;
}

export interface ScriptBundle {
  scripts: Record<string, string[][]>;
  texts: Record<string, string>;
  next: Record<string, string>;
}

export interface World {
  maps: Record<string, WorldMap>;
  scenery: Record<string, WorldScenery>;
  graphics: Record<string, WorldGraphics>;
  behaviors: Record<string, number>;
  scripts: ScriptBundle;
  /** rótulo do texto -> texto em português */
  texts: Record<string, string>;
}

let cached: World | undefined;

export function loadWorld(): World {
  if (cached) return cached;
  const manifest = JSON.parse(readFileSync(path.join(paths.generatedData, "overworld.json"), "utf8")) as Manifest;
  const scripts = JSON.parse(readFileSync(path.join(paths.generatedData, "campaign-scripts.json"), "utf8")) as ScriptBundle;
  const translated = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "campaign.json"), "utf8")) as Record<string, { en: string; pt?: string }>;
  const maps: Record<string, WorldMap> = {};
  for (const [id, map] of Object.entries(manifest.maps)) {
    maps[id] = {
      ...map,
      objects: map.objects.map(({ localId, ...object }, index) => ({ ...object, id: localId ?? "obj" + (index + 1) })),
    };
  }
  const texts: Record<string, string> = {};
  for (const [label, en] of Object.entries(scripts.texts)) texts[label] = translated[label]?.pt ?? en;
  cached = { maps, scenery: manifest.scenery ?? {}, graphics: manifest.graphics, behaviors: manifest.behaviors, scripts, texts };
  return cached;
}

export const cellBehavior = (cell: number) => cell & 0x1ff;
export const cellEncounter = (cell: number) => (cell >> 9) & 0x7;
export const cellCollision = (cell: number) => (cell >> 12) & 0x3;
export const cellElevation = (cell: number) => (cell >> 14) & 0xf;

export function cellAt(map: WorldMap, x: number, y: number): number | undefined {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return undefined;
  return map.cells[y * map.width + x];
}

/** Nomes dos lugares como aparecem na tela (lugares ficam em inglês, como no glossário). */
export const MAP_LABELS: Record<string, string> = {
  MAP_PALLET_TOWN: "Pallet Town",
  MAP_PALLET_TOWN_PLAYERS_HOUSE_1F: "Sua casa",
  MAP_PALLET_TOWN_PLAYERS_HOUSE_2F: "Seu quarto",
  MAP_PALLET_TOWN_RIVALS_HOUSE: "Casa do rival",
  MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB: "Laboratório do Prof. Oak",
  MAP_ROUTE1: "Route 1",
  MAP_VIRIDIAN_CITY: "Viridian City",
  MAP_VIRIDIAN_CITY_HOUSE: "Casa em Viridian City",
  MAP_VIRIDIAN_CITY_MART: "Poké Mart de Viridian",
  MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F: "Centro Pokémon de Viridian",
  MAP_VIRIDIAN_CITY_SCHOOL: "Escola de Treinadores",
  MAP_ROUTE22: "Route 22",
  MAP_ROUTE2: "Route 2",
  MAP_ROUTE21_NORTH: "Route 21",
  MAP_ROUTE23: "Route 23",
  MAP_VIRIDIAN_CITY_GYM: "Ginásio de Viridian",
  MAP_ROUTE22_NORTH_ENTRANCE: "Portão da Liga Pokémon",
  MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F: "Centro Pokémon (2º andar)",
};

export function mapLabel(id: string): string {
  return MAP_LABELS[id] ?? id.replace(/^MAP_/, "").toLowerCase().replace(/(^|_)(\w)/g, (_, space: string, letter: string) => (space ? " " : "") + letter.toUpperCase());
}
