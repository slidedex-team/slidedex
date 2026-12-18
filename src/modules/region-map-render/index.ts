import { readFileSync } from "node:fs";
import path from "node:path";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { paths } from "../../shared/paths.js";

/**
 * O mapa da região do FireRed (src/region_map.c): o Town Map (REGIONMAP_TYPE_NORMAL, depois da animação de abrir) e o
 * mapa do Fly (REGIONMAP_TYPE_FLY). Os quatro mapas (Kanto e as Sevii Islands 1-3, 4-5 e 6-7) têm 22x15 casas; a casa
 * (x, y) fica no pixel (8x + 32, 8y + 32) e os sprites de 16x16 (cursor, jogador, Fly) ficam centrados em (8x + 36, 8y + 36).
 */

const DIR = "assets/region-map/";
export const MAP_WIDTH = 22;
export const MAP_HEIGHT = 15;
/** SWITCH_BUTTON_X/Y: a casa do botão de trocar de mapa. */
export const SWITCH_BUTTON = { x: 21, y: 11 } as const;

export const REGIONS = ["kanto", "sevii-123", "sevii-45", "sevii-67"] as const;
export type RegionKey = (typeof REGIONS)[number];

export interface MapSection {
  id: string;
  value: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RegionMapData {
  sections: MapSection[];
  layouts: Record<RegionKey, { map: string[][]; dungeon: string[][] }>;
  sevii: string[][];
  mapNums: Record<string, number>;
}

let data: RegionMapData | undefined;
let sectionsById: Map<string, MapSection> | undefined;
/** data/generated/region-map.json (scraper "region-map"). */
export function regionMapData(): RegionMapData {
  data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "region-map.json"), "utf8")) as RegionMapData;
  return data;
}

export function section(id: string): MapSection | undefined {
  sectionsById ??= new Map(regionMapData().sections.map((entry) => [entry.id, entry]));
  return sectionsById.get(id);
}

/** O que o mapa precisa saber do jogador: as flags, onde ele está e as saídas guardadas (gSaveBlock1Ptr). */
export interface RegionMapPlayer {
  flags: readonly string[];
  map: string;
  x: number;
  y: number;
  escapeWarp?: { map: string; x: number; y: number } | undefined;
  dynamicWarp?: { map: string; x?: number | undefined; y?: number | undefined } | undefined;
}

/** Os mapas do mundo que a posição usa (tipo, tamanho e a seção do mapa da região). */
export type RegionMapWorld = Record<string, { type: string; width: number; height: number; mapsec?: string } | undefined>;

const has = (player: Pick<RegionMapPlayer, "flags">, flag: string) => player.flags.includes(flag);

/** GetSelectedMapSection: a seção na casa (x, y) de um dos mapas, na camada do mapa ou das cavernas. */
export function mapsecAt(region: RegionKey, layer: "map" | "dungeon", x: number, y: number): string {
  if (x < 0 || y < 0 || x >= MAP_WIDTH || y >= MAP_HEIGHT) return "MAPSEC_NONE";
  return regionMapData().layouts[region][layer][y]?.[x] ?? "MAPSEC_NONE";
}

/** InitRegionMapType: o mapa em que o jogador está (as Sevii pelas listas de sSeviiMapsecs, o resto é Kanto). */
export function regionOfMapsec(mapsec: string | undefined): RegionKey {
  const at = regionMapData().sevii.findIndex((list) => list.includes(mapsec ?? ""));
  return at >= 0 ? REGIONS[at + 1]! : "kanto";
}

/** InitSwitchMapMenu: Kanto e as Sevii 1-3 com FLAG_SYS_SEVII_MAP_123, as quatro com FLAG_SYS_SEVII_MAP_4567. */
export function availableRegions(player: Pick<RegionMapPlayer, "flags">): RegionKey[] {
  if (has(player, "FLAG_SYS_SEVII_MAP_4567")) return [...REGIONS];
  if (has(player, "FLAG_SYS_SEVII_MAP_123")) return ["kanto", "sevii-123"];
  return ["kanto"];
}

export type MapsecType = "none" | "route" | "visited" | "not-visited";

/** As cidades de GetMapsecType e a flag de cada uma (FLAG_WORLD_MAP_*). */
const TOWN_FLAGS: Record<string, string> = {
  MAPSEC_PALLET_TOWN: "PALLET_TOWN",
  MAPSEC_VIRIDIAN_CITY: "VIRIDIAN_CITY",
  MAPSEC_PEWTER_CITY: "PEWTER_CITY",
  MAPSEC_CERULEAN_CITY: "CERULEAN_CITY",
  MAPSEC_LAVENDER_TOWN: "LAVENDER_TOWN",
  MAPSEC_VERMILION_CITY: "VERMILION_CITY",
  MAPSEC_CELADON_CITY: "CELADON_CITY",
  MAPSEC_FUCHSIA_CITY: "FUCHSIA_CITY",
  MAPSEC_CINNABAR_ISLAND: "CINNABAR_ISLAND",
  MAPSEC_INDIGO_PLATEAU: "INDIGO_PLATEAU_EXTERIOR",
  MAPSEC_SAFFRON_CITY: "SAFFRON_CITY",
  MAPSEC_ONE_ISLAND: "ONE_ISLAND",
  MAPSEC_TWO_ISLAND: "TWO_ISLAND",
  MAPSEC_THREE_ISLAND: "THREE_ISLAND",
  MAPSEC_FOUR_ISLAND: "FOUR_ISLAND",
  MAPSEC_FIVE_ISLAND: "FIVE_ISLAND",
  MAPSEC_SEVEN_ISLAND: "SEVEN_ISLAND",
  MAPSEC_SIX_ISLAND: "SIX_ISLAND",
  MAPSEC_ROUTE_10_POKECENTER: "ROUTE10_POKEMON_CENTER_1F",
};

/** GetMapsecType: cidades visitadas ou não; o Centro da Route 4 só conta no mapa do Fly (MAPPERM_HAS_FLY_DESTINATIONS). */
export function mapsecType(mapsec: string, player: Pick<RegionMapPlayer, "flags">, fly = false): MapsecType {
  if (mapsec === "MAPSEC_NONE") return "none";
  if (mapsec === "MAPSEC_ROUTE_4_POKECENTER") return fly ? (has(player, "FLAG_WORLD_MAP_ROUTE4_POKEMON_CENTER_1F") ? "visited" : "not-visited") : "none";
  const flag = TOWN_FLAGS[mapsec];
  if (!flag) return "route";
  return has(player, "FLAG_WORLD_MAP_" + flag) ? "visited" : "not-visited";
}

/** GetDungeonMapsecType: a flag de cada caverna ou lugar fechado (FLAG_WORLD_MAP_* do primeiro andar). */
const DUNGEON_FLAGS: Record<string, string> = {
  MAPSEC_VIRIDIAN_FOREST: "VIRIDIAN_FOREST",
  MAPSEC_MT_MOON: "MT_MOON_1F",
  MAPSEC_S_S_ANNE: "SSANNE_EXTERIOR",
  MAPSEC_UNDERGROUND_PATH: "UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL",
  MAPSEC_UNDERGROUND_PATH_2: "UNDERGROUND_PATH_EAST_WEST_TUNNEL",
  MAPSEC_DIGLETTS_CAVE: "DIGLETTS_CAVE_B1F",
  MAPSEC_KANTO_VICTORY_ROAD: "VICTORY_ROAD_1F",
  MAPSEC_ROCKET_HIDEOUT: "ROCKET_HIDEOUT_B1F",
  MAPSEC_SILPH_CO: "SILPH_CO_1F",
  MAPSEC_POKEMON_MANSION: "POKEMON_MANSION_1F",
  MAPSEC_KANTO_SAFARI_ZONE: "SAFARI_ZONE_CENTER",
  MAPSEC_POKEMON_LEAGUE: "POKEMON_LEAGUE_LORELEIS_ROOM",
  MAPSEC_ROCK_TUNNEL: "ROCK_TUNNEL_1F",
  MAPSEC_SEAFOAM_ISLANDS: "SEAFOAM_ISLANDS_1F",
  MAPSEC_POKEMON_TOWER: "POKEMON_TOWER_1F",
  MAPSEC_CERULEAN_CAVE: "CERULEAN_CAVE_1F",
  MAPSEC_POWER_PLANT: "POWER_PLANT",
  MAPSEC_NAVEL_ROCK: "NAVEL_ROCK_EXTERIOR",
  MAPSEC_MT_EMBER: "MT_EMBER_EXTERIOR",
  MAPSEC_BERRY_FOREST: "THREE_ISLAND_BERRY_FOREST",
  MAPSEC_ICEFALL_CAVE: "FOUR_ISLAND_ICEFALL_CAVE_ENTRANCE",
  MAPSEC_ROCKET_WAREHOUSE: "FIVE_ISLAND_ROCKET_WAREHOUSE",
  MAPSEC_TRAINER_TOWER_2: "TRAINER_TOWER_LOBBY",
  MAPSEC_DOTTED_HOLE: "SIX_ISLAND_DOTTED_HOLE_1F",
  MAPSEC_LOST_CAVE: "FIVE_ISLAND_LOST_CAVE_ENTRANCE",
  MAPSEC_PATTERN_BUSH: "SIX_ISLAND_PATTERN_BUSH",
  MAPSEC_ALTERING_CAVE: "SIX_ISLAND_ALTERING_CAVE",
  MAPSEC_TANOBY_CHAMBERS: "SEVEN_ISLAND_TANOBY_RUINS_MONEAN_CHAMBER",
  MAPSEC_THREE_ISLE_PATH: "THREE_ISLAND_DUNSPARCE_TUNNEL",
  MAPSEC_TANOBY_KEY: "SEVEN_ISLAND_SEVAULT_CANYON_TANOBY_KEY",
  MAPSEC_BIRTH_ISLAND: "BIRTH_ISLAND_EXTERIOR",
};

export function dungeonType(mapsec: string, player: Pick<RegionMapPlayer, "flags">): MapsecType {
  if (mapsec === "MAPSEC_NONE") return "none";
  const flag = DUNGEON_FLAGS[mapsec];
  if (!flag) return "route";
  return has(player, "FLAG_WORLD_MAP_" + flag) ? "visited" : "not-visited";
}

/** GetMapsecUnderCursor: a Navel Rock e a Birth Island só aparecem com FLAG_WORLD_MAP_NAVEL_ROCK_EXTERIOR (as duas). */
export function mapsecUnderCursor(region: RegionKey, x: number, y: number, player: Pick<RegionMapPlayer, "flags">): string {
  const mapsec = mapsecAt(region, "map", x, y);
  if ((mapsec === "MAPSEC_NAVEL_ROCK" || mapsec === "MAPSEC_BIRTH_ISLAND") && !has(player, "FLAG_WORLD_MAP_NAVEL_ROCK_EXTERIOR")) return "MAPSEC_NONE";
  return mapsec;
}

/** GetDungeonMapsecUnderCursor: a Cerulean Cave só aparece com FLAG_SYS_CAN_LINK_WITH_RS. */
export function dungeonUnderCursor(region: RegionKey, x: number, y: number, player: Pick<RegionMapPlayer, "flags">): string {
  const mapsec = mapsecAt(region, "dungeon", x, y);
  if (mapsec === "MAPSEC_CERULEAN_CAVE" && !has(player, "FLAG_SYS_CAN_LINK_WITH_RS")) return "MAPSEC_NONE";
  return mapsec;
}

/** sMapNames: o nome da seção (o Centro da Route 4 e o da 10 repetem o nome da rota). */
export function mapsecName(mapsec: string): string {
  return section(mapsec)?.name ?? "";
}

/** "MT. MOON" -> "Mt. Moon", "POKéMON TOWER" -> "Pokémon Tower", "S.S. ANNE" -> "S.S. Anne" (para os selects e o texto). */
export function placeLabel(name: string): string {
  return name
    .toLowerCase()
    .split(" ")
    .map((word) => (/^(\w\.)+$/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

/** GetPlayerPositionOnRegionMap: a casa pela posição no mapa (ou na saída guardada), dividida pelo tamanho da seção. */
function positionOnRegionMap(world: RegionMapWorld, player: RegionMapPlayer): { x: number; y: number } {
  const current = world[player.map];
  let mapsec = current?.mapsec ?? "MAPSEC_NONE";
  let where: { map: string; x: number; y: number } = { map: player.map, x: player.x, y: player.y };
  const warp = (target: { map: string; x?: number | undefined; y?: number | undefined } | undefined) => (target && world[target.map] ? { map: target.map, x: target.x ?? 0, y: target.y ?? 0 } : undefined);
  switch (current?.type) {
    case "MAP_TYPE_UNDERGROUND":
    case "MAP_TYPE_UNKNOWN": {
      where = warp(player.escapeWarp) ?? where;
      mapsec = world[where.map]?.mapsec ?? mapsec;
      break;
    }
    case "MAP_TYPE_SECRET_BASE":
      where = warp(player.dynamicWarp) ?? where;
      mapsec = world[where.map]?.mapsec ?? mapsec;
      break;
    case "MAP_TYPE_INDOOR":
      if (mapsec !== "MAPSEC_SPECIAL_AREA") where = warp(player.escapeWarp) ?? where;
      else {
        where = warp(player.dynamicWarp) ?? where;
        mapsec = world[where.map]?.mapsec ?? mapsec;
      }
      break;
  }
  const info = section(mapsec);
  const layout = world[where.map];
  if (!info || !layout) return { x: 0, y: 0 };
  const width = Math.max(1, info.width);
  const height = Math.max(1, info.height);
  const x = Math.min(width - 1, Math.floor(where.x / Math.max(1, Math.floor(layout.width / width))));
  const y = Math.min(height - 1, Math.floor(where.y / Math.max(1, Math.floor(layout.height / height))));
  return { x: x + info.x, y: y + info.y };
}

/** GetPlayerPositionOnRegionMap_HandleOverrides: as casas fixas de cada lugar fechado e os portões das rotas. */
export function playerPosition(world: RegionMapWorld, player: RegionMapPlayer): { x: number; y: number } {
  const mapsec = world[player.map]?.mapsec;
  const num = regionMapData().mapNums[player.map];
  const numOf = (id: string) => regionMapData().mapNums[id];
  const fixed: Record<string, [number, number]> = {
    MAPSEC_KANTO_SAFARI_ZONE: [12, 12],
    MAPSEC_SILPH_CO: [14, 6],
    MAPSEC_POKEMON_MANSION: [4, 14],
    MAPSEC_POKEMON_TOWER: [18, 6],
    MAPSEC_POWER_PLANT: [18, 4],
    MAPSEC_S_S_ANNE: [14, 9],
    MAPSEC_POKEMON_LEAGUE: [2, 3],
    MAPSEC_ROCKET_HIDEOUT: [11, 6],
    MAPSEC_BIRTH_ISLAND: [18, 13],
    MAPSEC_NAVEL_ROCK: [10, 8],
    MAPSEC_TRAINER_TOWER_2: [5, 6],
    MAPSEC_MT_EMBER: [2, 3],
    MAPSEC_BERRY_FOREST: [14, 12],
    MAPSEC_PATTERN_BUSH: [17, 3],
    MAPSEC_ROCKET_WAREHOUSE: [17, 11],
    MAPSEC_DILFORD_CHAMBER: [9, 12],
    MAPSEC_LIPTOO_CHAMBER: [9, 12],
    MAPSEC_MONEAN_CHAMBER: [9, 12],
    MAPSEC_RIXY_CHAMBER: [9, 12],
    MAPSEC_SCUFIB_CHAMBER: [9, 12],
    MAPSEC_TANOBY_CHAMBERS: [9, 12],
    MAPSEC_VIAPOIS_CHAMBER: [9, 12],
    MAPSEC_WEEPTH_CHAMBER: [9, 12],
    MAPSEC_DOTTED_HOLE: [16, 8],
    MAPSEC_VIRIDIAN_FOREST: [4, 6],
  };
  const at = (x: number, y: number) => ({ x, y });
  const point = mapsec ? fixed[mapsec] : undefined;
  if (point) return at(point[0], point[1]);
  // as comparações do jogo usam só o número do mapa dentro do grupo (gSaveBlock1Ptr->location.mapNum)
  const same = (id: string) => num !== undefined && num === numOf(id);
  switch (mapsec) {
    case "MAPSEC_UNDERGROUND_PATH":
      return same("MAP_UNDERGROUND_PATH_NORTH_ENTRANCE") ? at(14, 5) : at(14, 7);
    case "MAPSEC_UNDERGROUND_PATH_2":
      return same("MAP_UNDERGROUND_PATH_EAST_ENTRANCE") ? at(15, 6) : at(12, 6);
    case "MAPSEC_ROUTE_2":
      if (same("MAP_PALLET_TOWN")) return at(4, 7);
      if (same("MAP_CERULEAN_CITY")) return at(4, 5);
      break;
    case "MAPSEC_ROUTE_21":
      if (player.map === "MAP_ROUTE21_NORTH") return at(4, 12);
      if (player.map === "MAP_ROUTE21_SOUTH") return at(4, 13);
      break;
    case "MAPSEC_ROUTE_5":
      if (same("MAP_VIRIDIAN_CITY")) return at(14, 5);
      break;
    case "MAPSEC_ROUTE_6":
      if (same("MAP_PALLET_TOWN")) return at(14, 7);
      break;
    case "MAPSEC_ROUTE_7":
      if (same("MAP_PALLET_TOWN")) return at(13, 6);
      break;
    case "MAPSEC_ROUTE_8":
      if (same("MAP_PALLET_TOWN")) return at(15, 6);
      break;
  }
  return positionOnRegionMap(world, player);
}

/** Um lugar do mapa para os selects: o nome e a casa onde o cursor para (a do meio da seção). */
export interface RegionPlace {
  name: string;
  x: number;
  y: number;
  kind: "town" | "route" | "dungeon";
}

/** Os lugares que dá para apontar num dos mapas (cidades, rotas e cavernas, sem repetir o nome). */
export function regionPlaces(region: RegionKey, player: Pick<RegionMapPlayer, "flags">): RegionPlace[] {
  const cells = new Map<string, { kind: RegionPlace["kind"]; cells: [number, number][] }>();
  for (const layer of ["map", "dungeon"] as const) {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const mapsec = layer === "map" ? mapsecUnderCursor(region, x, y, player) : dungeonUnderCursor(region, x, y, player);
        const name = mapsecName(mapsec);
        if (mapsec === "MAPSEC_NONE" || !name) continue;
        const type = layer === "map" ? mapsecType(mapsec, player, true) : "dungeon";
        const kind = type === "dungeon" ? "dungeon" : type === "route" ? "route" : "town";
        const entry = cells.get(name) ?? { kind, cells: [] };
        // o Centro da Route 4 e o da 10 têm o nome da rota: o lugar continua sendo a rota
        if (kind === "route") entry.kind = "route";
        entry.cells.push([x, y]);
        cells.set(name, entry);
      }
    }
  }
  return [...cells]
    .map(([name, entry]) => {
      const [x, y] = entry.cells[Math.floor((entry.cells.length - 1) / 2)]!;
      return { name, x, y, kind: entry.kind };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

export interface RegionMapScreen {
  mode: "town" | "fly";
  region: RegionKey;
  cursor: { x: number; y: number };
  /** A casa do jogador, se ele estiver neste mapa (o ícone some nos outros). */
  player?: { x: number; y: number } | undefined;
  gender: "male" | "female";
  flags: readonly string[];
  /** O botão de trocar de mapa (MAPPERM_HAS_SWITCH_BUTTON: Town Map com FLAG_SYS_SEVII_MAP_123). */
  switchButton: boolean;
  labels: { move: string; ok: string; switchMap: string };
}

interface TopBarColors {
  topBar: Rgb[];
}
let colors: TopBarColors | undefined;
const palette = () => (colors ??= JSON.parse(readFileSync(paths.resolve(DIR + "colors.json"), "utf8")) as TopBarColors);

/** O texto da direita da barra de cima: {A}TROCAR no botão de trocar, {A}OK numa cidade visitada no Fly. */
export function topBarRight(screen: Pick<RegionMapScreen, "mode" | "region" | "cursor" | "flags" | "switchButton" | "labels">): string {
  const { x, y } = screen.cursor;
  if (screen.mode === "fly") return mapsecType(mapsecUnderCursor(screen.region, x, y, screen), screen, true) === "visited" ? screen.labels.ok : "";
  if (screen.switchButton && x === SWITCH_BUTTON.x && y === SWITCH_BUTTON.y) return screen.labels.switchMap;
  return "";
}

export async function composeRegionMap(screen: RegionMapScreen): Promise<RgbaImage> {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("firered-leafgreen");
  const image = (file: string) => battle.image(DIR + file);
  const { topBar } = palette();
  const player = { flags: screen.flags };
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, topBar[15]!);
  const fly = screen.mode === "fly";
  blit(target, await image(fly ? "fly-bg.png" : "frame.png"), 0, 0);
  const variant = screen.region === "sevii-45" && screen.flags.includes("FLAG_WORLD_MAP_NAVEL_ROCK_EXTERIOR") ? "sevii-45-navel" : screen.region === "sevii-67" && screen.flags.includes("FLAG_WORLD_MAP_BIRTH_ISLAND_EXTERIOR") ? "sevii-67-birth" : screen.region;
  blit(target, await image(variant + ".png"), 0, 0);
  if (screen.switchButton && !fly) blit(target, await image("switch.png"), 24 * 8, 14 * 8);

  // sprites (prioridade 2, na frente do BG0): cavernas (subprioridade 3), jogador (2), Fly (1) e o cursor (0)
  const dungeonIcon = await image("dungeon-icon.png");
  for (let y = 0; y < MAP_HEIGHT; y++) {
    for (let x = 0; x < MAP_WIDTH; x++) {
      const mapsec = mapsecAt(screen.region, "dungeon", x, y);
      if (mapsec === "MAPSEC_NONE" || (mapsec === "MAPSEC_CERULEAN_CAVE" && !screen.flags.includes("FLAG_SYS_CAN_LINK_WITH_RS"))) continue;
      const town = mapsecType(mapsecAt(screen.region, "map", x, y), player, fly);
      const offset = (town === "visited" || town === "not-visited") && mapsecAt(screen.region, "map", x, y) !== "MAPSEC_ROUTE_10_POKECENTER" ? 2 : 0;
      // CreateDungeonIcons: quadro 1 se visitada (sAnim_DungeonIconVisited), 0 se não
      const frame = dungeonType(mapsec, player) === "visited" ? 1 : 0;
      blit(target, cropImage(dungeonIcon, 0, frame * 8, 8, 8), 8 * x + 32 + offset, 8 * y + 32 + offset);
    }
  }
  if (screen.player) blit(target, await image("player-" + screen.gender + ".png"), 8 * screen.player.x + 28, 8 * screen.player.y + 28);
  if (fly) {
    const flyIcon = await image("fly-icon.png");
    for (let y = 0; y < MAP_HEIGHT; y++) for (let x = 0; x < MAP_WIDTH; x++) if (mapsecType(mapsecAt(screen.region, "map", x, y), player, true) === "visited") blit(target, flyIcon, 8 * x + 28, 8 * y + 28);
  }
  blit(target, await image("cursor.png"), 8 * screen.cursor.x + 28, 8 * screen.cursor.y + 28);

  // sMapsecNameWindowDims: as janelas 0 e 1 escurecem o BG0 e os sprites (BLDCNT_EFFECT_DARKEN, BLDY 6) atrás do nome
  const { x, y } = screen.cursor;
  const mapsec = mapsecUnderCursor(screen.region, x, y, player);
  const dungeon = dungeonUnderCursor(screen.region, x, y, player);
  const white = { fg: topBar[1]!, shadow: topBar[2]!, bg: null };
  const print = (text: string, px: number, py: number, font: string, textColors: { fg: Rgb; shadow: Rgb; bg: Rgb | null }) => drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x: px, y: py, colors: textColors });
  if (mapsec !== "MAPSEC_NONE") {
    darken(target, 24, 16, 120, 16, 6);
    print(mapsecName(mapsec), 24 + 2, 16 + 2, "normal", white);
  }
  if (dungeon !== "MAPSEC_NONE") {
    darken(target, 24, 32, 120, 16, 6);
    // sTextColorTable: verde se já foi visitada, a cor dinâmica 1 (laranja da top_bar.pal) se não
    const visited = dungeonType(dungeon, player) === "visited";
    print(mapsecName(dungeon), 24 + 12, 32 + 2, "normal", { fg: topBar[visited ? 7 : 10]!, shadow: topBar[2]!, bg: null });
  }

  // a barra de cima: WIN_TOPBAR_LEFT (18,0) e WIN_TOPBAR_RIGHT (24,0), 5x2 tiles, FONT_SMALL branca com fundo da cor 15
  const barColors = { fg: topBar[1]!, shadow: topBar[2]!, bg: topBar[15]! };
  const keys: Record<string, RgbaImage> = { A: await image("keypad-a.png"), DPAD: await image("keypad-dpad.png") };
  const bar = (text: string, left: number) => {
    let px = left;
    for (const part of text.split(/(\{(?:A|DPAD)\})/).filter(Boolean)) {
      const key = /^\{(\w+)\}$/.exec(part)?.[1];
      if (key && keys[key]) {
        fillRect(target, px, 0, keys[key].width, 16, topBar[15]!);
        blit(target, keys[key], px, 0);
        px += keys[key].width;
      } else {
        print(part, px, 0, "small", barColors);
        px += measureText(encodeText(part, fonts.charmap), fonts.faces, "small");
      }
    }
  };
  bar(screen.labels.move, 18 * 8);
  bar(topBarRight(screen), 24 * 8);
  return target;
}

/** BLDCNT_EFFECT_DARKEN: cada canal perde canal * evy / 16. */
function darken(target: RgbaImage, x: number, y: number, width: number, height: number, evy: number): void {
  for (let py = y; py < y + height; py++) {
    for (let px = x; px < x + width; px++) {
      const at = (py * target.width + px) * 4;
      for (let c = 0; c < 3; c++) {
        const value = target.data[at + c]! >> 3;
        target.data[at + c] = (value - ((value * evy) >> 4)) << 3;
      }
    }
  }
}

export async function renderRegionMap(screen: RegionMapScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeRegionMap(screen), scale);
}
