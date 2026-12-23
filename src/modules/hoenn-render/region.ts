import { blit, cropImage, type RgbaImage } from "../battle-render/image.js";
import type { MapsecType, RegionMapPlayer, RegionMapWorld } from "../region-map-render/index.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { hoennImage, hoennManifest } from "./kit.js";

/**
 * O mapa de Hoenn (region_map.c): 28x15 casas, com a casa (x, y) no pixel (8 * (x + 1), 8 * (y + 2)). Tudo o que o
 * Fly, a ÁREA da Pokédex, o PokéNav e o mapa da parede dos Centros Pokémon têm em comum: os dados, a casa do jogador e
 * as peças do desenho. A tela da parede e a do Fly ficam em region-map-render/hoenn.ts.
 */

export const HOENN_MAP_WIDTH = 28;
export const HOENN_MAP_HEIGHT = 15;
/** MAPCURSOR_X_MIN e MAPCURSOR_Y_MIN: a borda, em casas, entre a tela e o mapa. */
export const MAP_LEFT = 1;
export const MAP_TOP = 2;

export interface HoennSection {
  id: string;
  /** O número da seção no jogo (o byte do metLocation). */
  value: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RegionManifest {
  sections: HoennSection[];
  layout: string[][];
  places: Record<string, string>;
  weather: string[];
  groups: Record<"towns" | "dungeons" | "special", string[]>;
}

export const hoennRegion = (): RegionManifest => hoennManifest<RegionManifest>("region");

let byId: Map<string, HoennSection> | undefined;
export function hoennSection(id: string): HoennSection | undefined {
  byId ??= new Map(hoennRegion().sections.map((entry) => [entry.id, entry]));
  return byId.get(id);
}

/** GetMapSecIdAt, com a casa contada a partir do canto do mapa. */
export const hoennSectionAt = (x: number, y: number): string => hoennRegion().layout[y]?.[x] ?? "MAPSEC_NONE";

/** gRegionMapEntries[].name: os nomes dos lugares ficam em inglês, como em Kanto. */
export const hoennSectionName = (id: string): string => hoennSection(id)?.name ?? "";

const MARINE_CAVES = ["MAPSEC_MARINE_CAVE", "MAPSEC_UNDERWATER_MARINE_CAVE"];

/** CorrectSpecialMapSecId: a seção que o mapa mostra no lugar de um subsolo ou de uma caverna. weather é VAR_ABNORMAL_WEATHER_LOCATION. */
export function visibleSection(id: string, weather = 1): string {
  const { places, weather: caves } = hoennRegion();
  if (MARINE_CAVES.includes(id)) return caves[weather - 1] ?? caves[0]!;
  return places[id] ?? id;
}

/** As 16 cidades: as primeiras seções do jogo (de MAPSEC_LITTLEROOT_TOWN a MAPSEC_EVER_GRANDE_CITY). */
export const hoennTowns = (): HoennSection[] => hoennRegion().sections.slice(0, 16);

/** GetMapsecType: as cidades com a flag FLAG_VISITED_*, a Battle Frontier e a Southern Island só depois de conhecidas. */
export function hoennSectionType(id: string, flags: readonly string[]): MapsecType {
  if (id === "MAPSEC_NONE") return "none";
  if (id === "MAPSEC_BATTLE_FRONTIER") return flags.includes("FLAG_LANDMARK_BATTLE_FRONTIER") ? "visited" : "none";
  if (id === "MAPSEC_SOUTHERN_ISLAND") return flags.includes("FLAG_LANDMARK_SOUTHERN_ISLAND") ? "route" : "none";
  if (!hoennTowns().some((town) => town.id === id)) return "route";
  return flags.includes("FLAG_VISITED_" + id.slice("MAPSEC_".length)) ? "visited" : "not-visited";
}

export interface HoennMapPlayer extends RegionMapPlayer {
  vars: Readonly<Record<string, string | number>>;
}

/** sMarineCaveLocationCoords, de MARINE_CAVE_LOCATIONS_START (9) em diante. */
const MARINE_CAVE_START = 9;
const MARINE_CAVE_COORDS = [[0, 10], [0, 12], [24, 3], [25, 4], [25, 6], [25, 7], [24, 10], [24, 10]] as const;

/** GetSSTidalLocation: onde o S.S. Tidal está na viagem (VAR_SS_TIDAL_STATE e os passos dados a bordo). */
export function ssTidalLocation(vars: HoennMapPlayer["vars"]): { mapsec: string; map?: string; x?: number } {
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
    const spot = ssTidalLocation(player.vars);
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
  const shown = visibleSection(mapsec, Number(player.vars.VAR_ABNORMAL_WEATHER_LOCATION ?? 0));
  if (mapsec === "MAPSEC_UNDERWATER_MARINE_CAVE") {
    const [caveX, caveY] = MARINE_CAVE_COORDS[Number(player.vars.VAR_ABNORMAL_WEATHER_LOCATION ?? 0) - MARINE_CAVE_START] ?? MARINE_CAVE_COORDS[0];
    return { mapsec: shown, x: caveX, y: caveY };
  }
  return { mapsec: shown, x: info.x + x, y: info.y + y };
}

/** sMapSecIdsOffMap (IsEventIslandMapSecId): as ilhas dos eventos não aparecem no mapa, e o ícone do jogador some. */
const OFF_MAP = ["MAPSEC_BIRTH_ISLAND", "MAPSEC_FARAWAY_ISLAND", "MAPSEC_NAVEL_ROCK"];
export const isOffHoennMap = (id: string | undefined): boolean => id !== undefined && OFF_MAP.includes(id);

/** O pedaço do mapa que a tela mostra, com o mapa rolado (scrollX, scrollY); fora dele é mar. */
export async function drawHoennMap(target: RgbaImage, offsetX = 0, offsetY = 0): Promise<void> {
  blit(target, await hoennImage("region/map.png"), offsetX, offsetY, { sx: 0, sy: 0, width: 256, height: 256 });
}

/** O rosto do Red ou da Leaf (o personagem é o mesmo nas duas regiões). */
export const playerIcon = async (gender: "male" | "female"): Promise<RgbaImage> => (await loadDefaultBattleAssets()).image("assets/region-map/player-" + gender + ".png");

/** CreateRegionMapPlayerIcon: o rosto de quem joga no meio da casa. */
export async function drawHoennPlayer(target: RgbaImage, player: { x: number; y: number }, gender: "male" | "female", offsetY = 0): Promise<void> {
  blit(target, await playerIcon(gender), 8 * (player.x + MAP_LEFT) - 4, 8 * (player.y + MAP_TOP) - 4 + offsetY);
}

/** CreateRegionMapCursor sem zoom: o quadro 0 do cursor de 16x16. */
export async function drawHoennCursor(target: RgbaImage, cursor: { x: number; y: number }): Promise<void> {
  blit(target, cropImage(await hoennImage("region/cursor.png"), 0, 0, 16, 16), 8 * (cursor.x + MAP_LEFT) - 4, 8 * (cursor.y + MAP_TOP) - 4);
}

export const HOENN_MAP_TEXT = {
  /** gText_PokemonLeague e gText_PokemonCenter. */
  league: "LIGA POKéMON",
  center: "CENTRO POKéMON",
} as const;

/** GetPositionOfCursorWithinMapSec: a ordem da casa dentro da seção, da esquerda para a direita e de cima para baixo. */
export function cellInSection(x: number, y: number): number {
  const id = hoennSectionAt(x, y);
  return hoennRegion().layout.flat().slice(0, y * HOENN_MAP_WIDTH + x).filter((other) => other === id).length;
}

/** O nome na casa do cursor; em Ever Grande City, com a Liga já visitada, também qual dos dois lugares (sMultiNameFlyDestinations). */
export function hoennPlaceNames(x: number, y: number, flags: readonly string[]): string[] {
  const id = hoennSectionAt(x, y);
  if (hoennSectionType(id, flags) === "none") return [];
  if (id === "MAPSEC_EVER_GRANDE_CITY" && flags.includes("FLAG_LANDMARK_POKEMON_LEAGUE")) return [hoennSectionName(id), cellInSection(x, y) === 0 ? HOENN_MAP_TEXT.league : HOENN_MAP_TEXT.center];
  return [hoennSectionName(id)];
}
