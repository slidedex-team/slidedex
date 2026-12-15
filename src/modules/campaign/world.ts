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
  /** TRAINER_TYPE_NORMAL: vê o jogador a até `sight` blocos na direção em que olha. */
  trainerType?: string;
  sight?: string;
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
  bgs: { type: string; x: number; y: number; script: string | null; item?: string; flag?: string; facing?: string; quantity?: number; underfoot?: boolean }[];
  cells: number[];
  encounters: { land?: EncounterTable; water?: EncounterTable; fishing?: EncounterTable; rockSmash?: EncounterTable } | null;
  /** Caverna escura (Rock Tunnel): sem Flash, só um pouquinho em volta do jogador aparece. */
  requiresFlash?: boolean;
  allowCycling?: boolean;
  /** Escape Rope e Dig funcionam aqui (cavernas e prédios como a Silph Co.). */
  allowEscaping?: boolean;
  allowRunning?: boolean;
  /** Blocos trocados por setmetatile: imagens 16x16 e o bloco (sem colisão). */
  metatiles?: Record<string, { below: string; above: string; cell: number }>;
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

/** src/data/heal_locations.json: onde o Fly e o Teleport deixam o jogador e o Centro (ou a casa) onde ele acorda. */
export interface HealLocation {
  id: string;
  map: string;
  x: number;
  y: number;
  respawnMap: string;
  respawnNpc: string;
}

interface Manifest {
  healLocations?: HealLocation[];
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
  healLocations: HealLocation[];
  scripts: ScriptBundle;
  /** rótulo do texto -> texto em português */
  texts: Record<string, string>;
}

let cached: World | undefined;

/** EventScript_AccessProfOaksPC (data/scripts/pc.inc): avaliação da Pokédex pelo PC, depois volta ao menu do PC. */
const OAKS_PC_SCRIPTS: Record<string, string[][]> = {
  SlideDex_EventScript_OaksPC: [
    ["msgbox", "SlideDex_Text_AccessedProfOaksPC"],
    ["msgbox", "SlideDex_Text_HavePokedexRated", "MSGBOX_YESNO"],
    ["goto_if_eq", "VAR_RESULT", "NO", "SlideDex_EventScript_ExitOaksPC"],
    ["setflag", "FLAG_OAKS_RATING_IS_VIA_PC"],
    ["call", "PokedexRating_EventScript_Rate"],
    ["clearflag", "FLAG_OAKS_RATING_IS_VIA_PC"],
    ["goto", "SlideDex_EventScript_ExitOaksPC"],
  ],
  SlideDex_EventScript_ExitOaksPC: [["msgbox", "SlideDex_Text_ClosedLinkToProfOaksPC"], ["special", "SlideDexPCMenu"], ["end"]],
};
const OAKS_PC_TEXTS: Record<string, string> = {
  SlideDex_Text_AccessedProfOaksPC: "Acessou o PC do Prof. Oak.",
  SlideDex_Text_HavePokedexRated: "Quer que avaliem a sua Pokédex?",
  SlideDex_Text_ClosedLinkToProfOaksPC: "Conexão com o PC do Prof. Oak encerrada.",
};

export function loadWorld(): World {
  if (cached) return cached;
  const manifest = JSON.parse(readFileSync(path.join(paths.generatedData, "overworld.json"), "utf8")) as Manifest;
  const scripts = JSON.parse(readFileSync(path.join(paths.generatedData, "campaign-scripts.json"), "utf8")) as ScriptBundle;
  const translated = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "campaign.json"), "utf8")) as Record<string, { en: string; pt?: string }>;
  const maps: Record<string, WorldMap> = {};
  for (const [id, map] of Object.entries(manifest.maps)) {
    maps[id] = {
      ...map,
      // objetos "clone" (cópias dos vizinhos na divisa) não têm script nem posição dentro do mapa
      objects: map.objects.flatMap(({ localId, ...object }, index) => (object.script === undefined ? [] : [{ ...object, id: localId ?? "obj" + (index + 1) }])),
    };
  }
  const texts: Record<string, string> = {};
  for (const [label, en] of Object.entries(scripts.texts)) texts[label] = translated[label]?.pt ?? en;
  Object.assign(scripts.scripts, OAKS_PC_SCRIPTS);
  Object.assign(texts, OAKS_PC_TEXTS);
  cached = { maps, scenery: manifest.scenery ?? {}, graphics: manifest.graphics, behaviors: manifest.behaviors, healLocations: manifest.healLocations ?? [], scripts, texts };
  return cached;
}

export const cellBehavior = (cell: number) => cell & 0x1ff;

const SURFABLE = ["MB_POND_WATER", "MB_FAST_WATER", "MB_DEEP_WATER", "MB_WATERFALL", "MB_OCEAN_WATER", "MB_SEMI_DEEP_WATER", "MB_EASTWARD_CURRENT", "MB_WESTWARD_CURRENT", "MB_NORTHWARD_CURRENT", "MB_SOUTHWARD_CURRENT"];

/** MetatileBehavior_IsSurfable: água onde só dá para entrar surfando. */
export function isSurfable(world: Pick<World, "behaviors">, cell: number): boolean {
  const behavior = cellBehavior(cell);
  return SURFABLE.some((name) => world.behaviors[name] === behavior);
}

/** IsMapTypeOutdoors / Overworld_MapTypeAllowsTeleportAndFly: rotas, cidades e o mar. */
export function isOutdoors(map: Pick<WorldMap, "type">): boolean {
  return map.type === "MAP_TYPE_ROUTE" || map.type === "MAP_TYPE_TOWN" || map.type === "MAP_TYPE_CITY" || map.type === "MAP_TYPE_OCEAN_ROUTE";
}
export const cellEncounter = (cell: number) => (cell >> 9) & 0x7;
export const cellCollision = (cell: number) => (cell >> 12) & 0x3;
export const cellElevation = (cell: number) => (cell >> 14) & 0xf;

export function cellAt(map: WorldMap, x: number, y: number): number | undefined {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return undefined;
  return map.cells[y * map.width + x];
}

/** Bloco trocado por setmetatile neste mapa: posição "x,y" -> metatile e colisão. */
export type TileOverrides = Record<string, { metatile: string; collision: number }>;

/** O bloco como está agora: o do mapa ou o que um script colocou (setmetatile) com a colisão pedida. */
export function liveCell(map: WorldMap, tiles: TileOverrides | undefined, x: number, y: number): number | undefined {
  const override = tiles?.[x + "," + y];
  const swapped = override ? map.metatiles?.[override.metatile] : undefined;
  if (!override || !swapped) return cellAt(map, x, y);
  return (swapped.cell & ~(0x3 << 12)) | ((override.collision & 0x3) << 12);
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
  MAP_ROUTE2_VIRIDIAN_FOREST_SOUTH_ENTRANCE: "Portaria sul da Viridian Forest",
  MAP_ROUTE2_VIRIDIAN_FOREST_NORTH_ENTRANCE: "Portaria norte da Viridian Forest",
  MAP_ROUTE2_HOUSE: "Casa da troca na Route 2",
  MAP_ROUTE2_EAST_BUILDING: "Prédio da Route 2",
  MAP_VIRIDIAN_FOREST: "Viridian Forest",
  MAP_PEWTER_CITY: "Pewter City",
  MAP_PEWTER_CITY_MUSEUM_1F: "Museu de Ciências de Pewter",
  MAP_PEWTER_CITY_MUSEUM_2F: "Museu de Ciências (2º andar)",
  MAP_PEWTER_CITY_GYM: "Ginásio de Pewter",
  MAP_PEWTER_CITY_MART: "Poké Mart de Pewter",
  MAP_PEWTER_CITY_HOUSE1: "Casa com o Nidoran",
  MAP_PEWTER_CITY_HOUSE2: "Casa em Pewter City",
  MAP_PEWTER_CITY_POKEMON_CENTER_1F: "Centro Pokémon de Pewter",
  MAP_PEWTER_CITY_POKEMON_CENTER_2F: "Centro Pokémon (2º andar)",
  MAP_ROUTE3: "Route 3",
  MAP_ROUTE4: "Route 4",
  MAP_ROUTE4_POKEMON_CENTER_1F: "Centro Pokémon da Route 4",
  MAP_ROUTE4_POKEMON_CENTER_2F: "Centro Pokémon (2º andar)",
  MAP_MT_MOON_1F: "Mt. Moon",
  MAP_MT_MOON_B1F: "Mt. Moon (B1F)",
  MAP_MT_MOON_B2F: "Mt. Moon (B2F)",
  MAP_CERULEAN_CITY: "Cerulean City",
  MAP_CERULEAN_CITY_POKEMON_CENTER_1F: "Centro Pokémon de Cerulean",
  MAP_CERULEAN_CITY_POKEMON_CENTER_2F: "Centro Pokémon (2º andar)",
  MAP_CERULEAN_CITY_MART: "Poké Mart de Cerulean",
  MAP_CERULEAN_CITY_GYM: "Ginásio de Cerulean",
  MAP_CERULEAN_CITY_BIKE_SHOP: "Loja de bicicletas",
  MAP_CERULEAN_CITY_HOUSE1: "Casa do fã de insígnias",
  MAP_CERULEAN_CITY_HOUSE2: "Casa assaltada",
  MAP_CERULEAN_CITY_HOUSE3: "Casa da troca do Jynx",
  MAP_CERULEAN_CITY_HOUSE4: "Casa das novidades",
  MAP_CERULEAN_CITY_HOUSE5: "Casa do Berry Powder",
  MAP_CERULEAN_CAVE_1F: "Cerulean Cave",
  MAP_ROUTE24: "Route 24",
  MAP_ROUTE25: "Route 25",
  MAP_ROUTE25_SEA_COTTAGE: "Sea Cottage (casa do Bill)",
  MAP_ROUTE5: "Route 5",
  MAP_ROUTE9: "Route 9",
  MAP_DIGLETTS_CAVE_NORTH_ENTRANCE: "Diglett's Cave (lado da Route 2)",
  MAP_ROUTE21_NORTH: "Route 21",
  MAP_ROUTE23: "Route 23",
  MAP_VIRIDIAN_CITY_GYM: "Ginásio de Viridian",
  MAP_ROUTE22_NORTH_ENTRANCE: "Portão da Liga Pokémon",
  MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F: "Centro Pokémon (2º andar)",
  MAP_ROUTE5_SOUTH_ENTRANCE: "Portão da Route 5",
  MAP_ROUTE5_POKEMON_DAY_CARE: "Day-Care Pokémon",
  MAP_UNDERGROUND_PATH_NORTH_ENTRANCE: "Underground Path (entrada norte)",
  MAP_UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL: "Underground Path",
  MAP_UNDERGROUND_PATH_SOUTH_ENTRANCE: "Underground Path (entrada sul)",
  MAP_ROUTE6: "Route 6",
  MAP_ROUTE6_NORTH_ENTRANCE: "Portão da Route 6",
  MAP_VERMILION_CITY: "Vermilion City",
  MAP_VERMILION_CITY_POKEMON_CENTER_1F: "Centro Pokémon de Vermilion",
  MAP_VERMILION_CITY_POKEMON_CENTER_2F: "Centro Pokémon (2º andar)",
  MAP_VERMILION_CITY_MART: "Poké Mart de Vermilion",
  MAP_VERMILION_CITY_POKEMON_FAN_CLUB: "Fã-Clube Pokémon",
  MAP_VERMILION_CITY_HOUSE1: "Casa do Fishing Guru",
  MAP_VERMILION_CITY_HOUSE2: "Casa da troca do Farfetch'd",
  MAP_VERMILION_CITY_HOUSE3: "Casa do Pidgey carteiro",
  MAP_VERMILION_CITY_GYM: "Ginásio de Vermilion",
  MAP_SSANNE_EXTERIOR: "S.S. Anne",
  MAP_SSANNE_1F_CORRIDOR: "S.S. Anne (1º andar)",
  MAP_SSANNE_1F_ROOM1: "S.S. Anne (cabine 1)",
  MAP_SSANNE_1F_ROOM2: "S.S. Anne (cabine 2)",
  MAP_SSANNE_1F_ROOM3: "S.S. Anne (cabine 3)",
  MAP_SSANNE_1F_ROOM4: "S.S. Anne (cabine 4)",
  MAP_SSANNE_1F_ROOM5: "S.S. Anne (cabine 5)",
  MAP_SSANNE_1F_ROOM6: "S.S. Anne (cabine 6)",
  MAP_SSANNE_1F_ROOM7: "S.S. Anne (cabine 7)",
  MAP_SSANNE_2F_CORRIDOR: "S.S. Anne (2º andar)",
  MAP_SSANNE_2F_ROOM1: "S.S. Anne (cabine 2F-1)",
  MAP_SSANNE_2F_ROOM2: "S.S. Anne (cabine 2F-2)",
  MAP_SSANNE_2F_ROOM3: "S.S. Anne (cabine 2F-3)",
  MAP_SSANNE_2F_ROOM4: "S.S. Anne (cabine 2F-4)",
  MAP_SSANNE_2F_ROOM5: "S.S. Anne (cabine 2F-5)",
  MAP_SSANNE_2F_ROOM6: "S.S. Anne (cabine 2F-6)",
  MAP_SSANNE_3F_CORRIDOR: "S.S. Anne (3º andar)",
  MAP_SSANNE_B1F_CORRIDOR: "S.S. Anne (porão)",
  MAP_SSANNE_B1F_ROOM1: "S.S. Anne (cabine B1F-1)",
  MAP_SSANNE_B1F_ROOM2: "S.S. Anne (cabine B1F-2)",
  MAP_SSANNE_B1F_ROOM3: "S.S. Anne (cabine B1F-3)",
  MAP_SSANNE_B1F_ROOM4: "S.S. Anne (cabine B1F-4)",
  MAP_SSANNE_B1F_ROOM5: "S.S. Anne (cabine B1F-5)",
  MAP_SSANNE_DECK: "S.S. Anne (convés)",
  MAP_SSANNE_KITCHEN: "S.S. Anne (cozinha)",
  MAP_SSANNE_CAPTAINS_OFFICE: "S.S. Anne (cabine do Capitão)",
  MAP_ROUTE11: "Route 11",
  MAP_ROUTE11_EAST_ENTRANCE_1F: "Portão da Route 11",
  MAP_ROUTE11_EAST_ENTRANCE_2F: "Portão da Route 11 (2º andar)",
  MAP_DIGLETTS_CAVE_B1F: "Diglett's Cave (túnel)",
  MAP_DIGLETTS_CAVE_SOUTH_ENTRANCE: "Diglett's Cave (lado da Route 11)",
  MAP_ROUTE12: "Route 12",
  MAP_ROUTE7: "Route 7",
  MAP_ROUTE8: "Route 8",
  MAP_SAFFRON_CITY: "Saffron City",
  MAP_UNDERGROUND_PATH_EAST_WEST_TUNNEL: "Underground Path (leste-oeste)",
};

/** Escada de caverna entre andares (Mt. Moon 1F, B1F, B2F): para cima ou para baixo, pelo nome do mapa (1F = 1, B1F = -1). */
export function caveLadder(world: World, from: WorldMap, dest: string): "up" | "down" | undefined {
  const floor = (id: string) => {
    const match = /_(B?)(\d+)F$/.exec(id);
    return match ? (match[1] ? -1 : 1) * Number(match[2]) : undefined;
  };
  const here = floor(from.id);
  const there = floor(dest);
  if (from.type !== "MAP_TYPE_UNDERGROUND" || world.maps[dest]?.type !== "MAP_TYPE_UNDERGROUND" || here === undefined || there === undefined || here === there) return undefined;
  return there > here ? "up" : "down";
}

export function mapLabel(id: string): string {
  return MAP_LABELS[id] ?? id.replace(/^MAP_/, "").toLowerCase().replace(/(^|_)(\w)/g, (_, space: string, letter: string) => (space ? " " : "") + letter.toUpperCase());
}
