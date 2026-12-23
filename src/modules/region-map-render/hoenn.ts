import { readFileSync } from "node:fs";
import path from "node:path";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { paths } from "../../shared/paths.js";
import type { MapSection, MapsecType, RegionMapPlayer, RegionMapWorld, RegionPlace } from "./index.js";

/**
 * O mapa da região do Emerald: o da parede dos Centros Pokémon (field_region_map.c) e o do Fly (CB2_OpenFlyMap,
 * region_map.c). As 28x15 casas começam em MAPCURSOR_X_MIN/Y_MIN: a casa (x, y) fica no pixel (8x + 8, 8y + 16).
 */

const DIR = "assets/hoenn/region-map/";
export const HOENN_WIDTH = 28;
export const HOENN_HEIGHT = 15;
const CURSOR_MIN = { x: 1, y: 2 } as const;

interface HoennMapData {
  sections: MapSection[];
  layout: string[][];
}

let data: HoennMapData | undefined;
let sectionsById: Map<string, MapSection> | undefined;
/** data/generated/hoenn/region-map.json (scraper "region-map-hoenn"). */
export function hoennMapData(): HoennMapData {
  data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "hoenn", "region-map.json"), "utf8")) as HoennMapData;
  return data;
}

export function hoennSection(id: string): MapSection | undefined {
  sectionsById ??= new Map(hoennMapData().sections.map((entry) => [entry.id, entry]));
  return sectionsById.get(id);
}

export interface HoennMapPlayer extends RegionMapPlayer {
  vars: Readonly<Record<string, string | number>>;
}

/** GetMapSecIdAt. */
export function hoennMapsecAt(x: number, y: number): string {
  return hoennMapData().layout[y]?.[x] ?? "MAPSEC_NONE";
}

const TOWNS = ["LITTLEROOT_TOWN", "OLDALE_TOWN", "DEWFORD_TOWN", "LAVARIDGE_TOWN", "FALLARBOR_TOWN", "VERDANTURF_TOWN", "PACIFIDLOG_TOWN", "PETALBURG_CITY", "SLATEPORT_CITY", "MAUVILLE_CITY", "RUSTBORO_CITY", "FORTREE_CITY", "LILYCOVE_CITY", "MOSSDEEP_CITY", "SOOTOPOLIS_CITY", "EVER_GRANDE_CITY"];

/** GetMapsecType: a Battle Frontier e a Southern Island só têm nome depois de conhecidas. */
export function hoennMapsecType(mapsec: string, flags: readonly string[]): MapsecType {
  const name = mapsec.replace(/^MAPSEC_/, "");
  if (mapsec === "MAPSEC_NONE") return "none";
  if (TOWNS.includes(name)) return flags.includes("FLAG_VISITED_" + name) ? "visited" : "not-visited";
  if (mapsec === "MAPSEC_BATTLE_FRONTIER") return flags.includes("FLAG_LANDMARK_BATTLE_FRONTIER") ? "visited" : "none";
  if (mapsec === "MAPSEC_SOUTHERN_ISLAND") return flags.includes("FLAG_LANDMARK_SOUTHERN_ISLAND") ? "route" : "none";
  return "route";
}

/** sRegionMap_SpecialPlaceLocations: o lugar fechado mostra o nome da rota onde ele fica (a 125 mostra a 129, como no cartucho). */
const SPECIAL_PLACES: Record<string, string> = {
  MAPSEC_UNDERWATER_105: "MAPSEC_ROUTE_105",
  MAPSEC_UNDERWATER_124: "MAPSEC_ROUTE_124",
  MAPSEC_UNDERWATER_125: "MAPSEC_ROUTE_129",
  MAPSEC_UNDERWATER_126: "MAPSEC_ROUTE_126",
  MAPSEC_UNDERWATER_127: "MAPSEC_ROUTE_127",
  MAPSEC_UNDERWATER_128: "MAPSEC_ROUTE_128",
  MAPSEC_UNDERWATER_129: "MAPSEC_ROUTE_129",
  MAPSEC_UNDERWATER_SOOTOPOLIS: "MAPSEC_SOOTOPOLIS_CITY",
  MAPSEC_UNDERWATER_SEAFLOOR_CAVERN: "MAPSEC_ROUTE_128",
  MAPSEC_AQUA_HIDEOUT: "MAPSEC_LILYCOVE_CITY",
  MAPSEC_AQUA_HIDEOUT_OLD: "MAPSEC_LILYCOVE_CITY",
  MAPSEC_MAGMA_HIDEOUT: "MAPSEC_ROUTE_112",
  MAPSEC_UNDERWATER_SEALED_CHAMBER: "MAPSEC_ROUTE_134",
  MAPSEC_PETALBURG_WOODS: "MAPSEC_ROUTE_104",
  MAPSEC_JAGGED_PASS: "MAPSEC_ROUTE_112",
  MAPSEC_MT_PYRE: "MAPSEC_ROUTE_122",
  MAPSEC_SKY_PILLAR: "MAPSEC_ROUTE_131",
  MAPSEC_MIRAGE_TOWER: "MAPSEC_ROUTE_111",
  MAPSEC_TRAINER_HILL: "MAPSEC_ROUTE_111",
  MAPSEC_DESERT_UNDERPASS: "MAPSEC_ROUTE_114",
  MAPSEC_ALTERING_CAVE: "MAPSEC_ROUTE_103",
  MAPSEC_ARTISAN_CAVE: "MAPSEC_ROUTE_103",
  MAPSEC_ABANDONED_SHIP: "MAPSEC_ROUTE_108",
};

/** sTerraOrMarineCaveMapSecIds, por VAR_ABNORMAL_WEATHER_LOCATION - 1. */
const ABNORMAL_ROUTES = [114, 114, 115, 115, 116, 116, 118, 118, 105, 105, 125, 125, 127, 127, 129, 129];
/** sMarineCaveLocationCoords, de MARINE_CAVE_LOCATIONS_START (9) em diante. */
const MARINE_CAVE_START = 9;
const MARINE_CAVE_COORDS = [[0, 10], [0, 12], [24, 3], [25, 4], [25, 6], [25, 7], [24, 10], [24, 10]] as const;

/** CorrectSpecialMapSecId_Internal. */
export function hoennShownMapsec(mapsec: string, vars: HoennMapPlayer["vars"]): string {
  if (mapsec === "MAPSEC_MARINE_CAVE" || mapsec === "MAPSEC_UNDERWATER_MARINE_CAVE") return "MAPSEC_ROUTE_" + (ABNORMAL_ROUTES[Number(vars.VAR_ABNORMAL_WEATHER_LOCATION ?? 0) - 1] ?? ABNORMAL_ROUTES[0]);
  return SPECIAL_PLACES[mapsec] ?? mapsec;
}

/** GetSSTidalLocation: onde o S.S. Tidal está na viagem (VAR_SS_TIDAL_STATE e os passos dados a bordo). */
function ssTidalSpot(vars: HoennMapPlayer["vars"]): { mapsec: string; map?: string; x?: number } {
  const steps = Number(vars.VAR_CRUISE_STEP_COUNT ?? 0);
  switch (Number(vars.VAR_SS_TIDAL_STATE ?? 0)) {
    case 1:
    case 8:
      return { mapsec: "MAPSEC_SLATEPORT_CITY" };
    case 3:
    case 9:
      return { mapsec: "MAPSEC_ROUTE_131" };
    case 4:
    case 5:
      return { mapsec: "MAPSEC_LILYCOVE_CITY" };
    case 6:
    case 10:
      return { mapsec: "MAPSEC_ROUTE_124" };
    case 7:
      if (steps < 66) return { mapsec: "MAPSEC_ROUTE_132", map: "MAP_ROUTE132", x: 65 - steps };
      if (steps < 146) return { mapsec: "MAPSEC_ROUTE_133", map: "MAP_ROUTE133", x: 145 - steps };
      return { mapsec: "MAPSEC_ROUTE_134", map: "MAP_ROUTE134", x: 224 - steps };
    default:
      if (steps < 60) return { mapsec: "MAPSEC_ROUTE_134", map: "MAP_ROUTE134", x: steps + 19 };
      if (steps < 140) return { mapsec: "MAPSEC_ROUTE_133", map: "MAP_ROUTE133", x: steps - 60 };
      return { mapsec: "MAPSEC_ROUTE_132", map: "MAP_ROUTE132", x: steps - 140 };
  }
}

/** InitMapBasedOnPlayerLocation: a casa do jogador e a seção que o nome mostra ao abrir. */
export function hoennPlayerPosition(world: RegionMapWorld, player: HoennMapPlayer): { mapsec: string; x: number; y: number } {
  const current = world[player.map];
  let mapsec = current?.mapsec ?? "MAPSEC_NONE";
  let where: { map: string; x: number; y: number } = { map: player.map, x: player.x, y: player.y };
  const warp = (target: { map: string; x?: number | undefined; y?: number | undefined } | undefined) => (target && world[target.map] ? { map: target.map, x: target.x ?? 0, y: target.y ?? 0 } : undefined);
  let size: { width: number; height: number } | undefined;
  if (/^MAP_SS_TIDAL_/.test(player.map)) {
    const spot = ssTidalSpot(player.vars);
    mapsec = spot.mapsec;
    where = { map: spot.map ?? "", x: spot.x ?? 0, y: spot.map ? 20 : 0 };
    size = world[where.map] ?? { width: 1, height: 1 };
  } else if (current?.type === "MAP_TYPE_UNDERGROUND" || current?.type === "MAP_TYPE_UNKNOWN") {
    const outside = current.allowEscaping ? warp(player.escapeWarp) : undefined;
    if (outside) {
      where = outside;
      mapsec = world[where.map]!.mapsec ?? mapsec;
    } else {
      where = { map: player.map, x: 1, y: 1 };
      size = { width: 1, height: 1 };
    }
  } else if (current?.type === "MAP_TYPE_SECRET_BASE" || (current?.type === "MAP_TYPE_INDOOR" && mapsec === "MAPSEC_DYNAMIC")) {
    where = warp(player.dynamicWarp) ?? where;
    mapsec = world[where.map]?.mapsec ?? mapsec;
  } else if (current?.type === "MAP_TYPE_INDOOR") where = warp(player.escapeWarp) ?? where;
  size ??= world[where.map];
  const info = hoennSection(mapsec);
  if (!info || !size) return { mapsec, x: 0, y: 0 };
  let x = Math.min(info.width - 1, Math.floor(where.x / Math.max(1, Math.floor(size.width / info.width))));
  let y = Math.min(info.height - 1, Math.floor(where.y / Math.max(1, Math.floor(size.height / info.height))));
  const past = (value: number, limits: number[]) => limits.filter((limit) => value > limit).length;
  if (mapsec === "MAPSEC_ROUTE_114" && y !== 0) x = 0;
  if (mapsec === "MAPSEC_ROUTE_126" || mapsec === "MAPSEC_UNDERWATER_126") {
    x = past(player.x, [32, 51]);
    y = past(player.y, [37, 56]);
  }
  if (mapsec === "MAPSEC_ROUTE_121") x = past(where.x, [14, 28, 54]);
  const shown = hoennShownMapsec(mapsec, player.vars);
  if (mapsec === "MAPSEC_UNDERWATER_MARINE_CAVE") {
    const [caveX, caveY] = MARINE_CAVE_COORDS[Number(player.vars.VAR_ABNORMAL_WEATHER_LOCATION ?? 0) - MARINE_CAVE_START] ?? MARINE_CAVE_COORDS[0];
    return { mapsec: shown, x: caveX, y: caveY };
  }
  return { mapsec: shown, x: info.x + x, y: info.y + y };
}

/** sMapSecIdsOffMap: as ilhas dos eventos não aparecem no mapa, e o ícone do jogador some. */
const OFF_MAP = ["MAPSEC_BIRTH_ISLAND", "MAPSEC_FARAWAY_ISLAND", "MAPSEC_NAVEL_ROCK"];
export function isOffHoennMap(mapsec: string | undefined): boolean {
  return mapsec !== undefined && OFF_MAP.includes(mapsec);
}

/** Os lugares que dá para apontar, sem os que o jogador ainda não conhece. */
export function hoennPlaces(flags: readonly string[]): RegionPlace[] {
  const cells = new Map<string, [number, number][]>();
  hoennMapData().layout.forEach((row, y) =>
    row.forEach((mapsec, x) => {
      if (hoennMapsecType(mapsec, flags) === "none") return;
      cells.set(mapsec, [...(cells.get(mapsec) ?? []), [x, y]]);
    }),
  );
  return [...cells]
    .map(([mapsec, spots]) => {
      const [x, y] = spots[Math.floor((spots.length - 1) / 2)]!;
      const kind: RegionPlace["kind"] = /^MAPSEC_ROUTE_/.test(mapsec) ? "route" : TOWNS.includes(mapsec.replace(/^MAPSEC_/, "")) ? "town" : "dungeon";
      return { name: hoennSection(mapsec)!.name, x, y, kind };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

/** CB_ExitFlyMap: o ponto de chegada de cada cidade visitada (a Ever Grande tem dois depois de conhecer a Liga). */
export function hoennFlyHealLocations(flags: readonly string[], female: boolean): string[] {
  const visited = TOWNS.filter((town) => flags.includes("FLAG_VISITED_" + town)).flatMap((town) => {
    if (town === "LITTLEROOT_TOWN") return ["HEAL_LOCATION_LITTLEROOT_TOWN_" + (female ? "MAYS" : "BRENDANS") + "_HOUSE"];
    if (town === "EVER_GRANDE_CITY" && flags.includes("FLAG_LANDMARK_POKEMON_LEAGUE")) return ["HEAL_LOCATION_EVER_GRANDE_CITY_POKEMON_LEAGUE", "HEAL_LOCATION_EVER_GRANDE_CITY"];
    return ["HEAL_LOCATION_" + town];
  });
  return flags.includes("FLAG_LANDMARK_BATTLE_FRONTIER") ? [...visited, "HEAL_LOCATION_BATTLE_FRONTIER_OUTSIDE_EAST"] : visited;
}

export interface HoennMapScreen {
  mode: "wall" | "fly";
  cursor: { x: number; y: number };
  /** A seção do nome ao abrir (a rota do lugar fechado onde o jogador está); sem ela, a da casa do cursor. */
  mapsec?: string;
  player?: { x: number; y: number } | undefined;
  gender: "male" | "female";
  flags: readonly string[];
}

/** std_menu.pal: branco, cinza e a sombra. */
const TEXT = { bg: [255, 255, 255], fg: [98, 98, 98], shadow: [213, 213, 205] } as const satisfies Record<string, Rgb>;

export async function composeHoennMap(screen: HoennMapScreen): Promise<RgbaImage> {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("emerald");
  const image = (file: string) => battle.image(DIR + file);
  const target = createImage(240, 160);
  blit(target, await image("map.png"), 0, 0);
  const corner = (x: number, y: number) => [8 * (x + CURSOR_MIN.x), 8 * (y + CURSOR_MIN.y)] as const;

  if (screen.mode === "fly") {
    for (const town of TOWNS) {
      const info = hoennSection("MAPSEC_" + town)!;
      const shape = info.width === 2 ? "16x8" : info.height === 2 ? "8x16" : "8x8";
      blit(target, await image("fly-" + (screen.flags.includes("FLAG_VISITED_" + town) ? "visited-" : "not-visited-") + shape + ".png"), ...corner(info.x, info.y));
    }
    if (screen.flags.includes("FLAG_LANDMARK_BATTLE_FRONTIER")) {
      const info = hoennSection("MAPSEC_BATTLE_FRONTIER")!;
      const [x, y] = corner(info.x, info.y);
      blit(target, await image("fly-frontier.png"), x - 4, y - 4);
    }
  }
  if (screen.player) {
    const [x, y] = corner(screen.player.x, screen.player.y);
    blit(target, await image("player-" + screen.gender + ".png"), x - 4, y - 4);
  }
  if (screen.mode === "fly") blit(target, await image("frame.png"), 0, 0);
  const [cursorX, cursorY] = corner(screen.cursor.x, screen.cursor.y);
  blit(target, await image("cursor.png"), cursorX - 4, cursorY - 4);

  const border = await image("window.png");
  const window = (left: number, top: number, width: number, height: number) => {
    for (let y = -1; y <= height; y++) {
      for (let x = -1; x <= width; x++) {
        const sx = x < 0 ? 0 : x === width ? 16 : 8;
        const sy = y < 0 ? 0 : y === height ? 16 : 8;
        blit(target, border, (left + x) * 8, (top + y) * 8, { sx, sy, width: 8, height: 8 });
      }
    }
    fillRect(target, left * 8, top * 8, width * 8, height * 8, TEXT.bg);
  };
  const tokens = (value: string) => encodeText(value, fonts.charmap);
  const print = (value: string, x: number, y: number) => drawText(target, tokens(value), { fonts: fonts.faces, font: "normal", x, y, colors: TEXT });
  const width = (value: string) => measureText(tokens(value), fonts.faces, "normal");

  const mapsec = screen.mapsec ?? hoennMapsecAt(screen.cursor.x, screen.cursor.y);
  const name = hoennMapsecType(mapsec, screen.flags) === "none" ? "" : (hoennSection(mapsec)?.name ?? "");
  if (screen.mode === "fly" && mapsec === "MAPSEC_EVER_GRANDE_CITY" && screen.flags.includes("FLAG_LANDMARK_POKEMON_LEAGUE")) {
    // sMultiNameFlyDestinations: em cima a Liga, embaixo o Centro Pokémon
    window(17, 15, 12, 4);
    print(name, 17 * 8, 15 * 8 + 1);
    const place = screen.cursor.y === hoennSection(mapsec)!.y ? "LIGA POKéMON" : "CENTRO POKéMON";
    print(place, 17 * 8 + 96 - width(place), 15 * 8 + 17);
  } else {
    window(17, 17, 12, 2);
    print(name, 17 * 8, 17 * 8 + 1);
  }
  if (screen.mode === "fly") print("VOAR para onde?", 8, 18 * 8 + 1);
  else {
    window(22, 1, 7, 2);
    print("HOENN", 22 * 8 + Math.floor((7 * 8 - width("HOENN")) / 2), 8 + 1);
  }
  return target;
}

export async function renderHoennMap(screen: HoennMapScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeHoennMap(screen), scale);
}
