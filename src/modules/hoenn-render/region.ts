import { blit, createImage, cropImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import type { MapsecType, RegionMapPlayer, RegionMapWorld } from "../region-map-render/index.js";
import { drawWindow, emeraldKit, hoennImage, hoennManifest, print, rightX, windowBox, windowInk, type EmeraldKit } from "./kit.js";

/**
 * O mapa de Hoenn (region_map.c): 28x15 casas, com a casa (x, y) no pixel (8 * (x + 1), 8 * (y + 2)). É o mesmo do Fly,
 * da ÁREA da Pokédex, do PokéNav e da parede dos Centros Pokémon.
 */

export const HOENN_MAP_WIDTH = 28;
export const HOENN_MAP_HEIGHT = 15;
/** MAPCURSOR_X_MIN e MAPCURSOR_Y_MIN: a borda, em casas, entre a tela e o mapa. */
export const MAP_LEFT = 1;
export const MAP_TOP = 2;

export interface HoennSection {
  id: string;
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

/** GetMapsecType: as cidades com a flag FLAG_VISITED_*, a Battle Frontier e a Southern Island com a flag do lugar. */
export function hoennSectionType(id: string, flags: readonly string[]): MapsecType {
  if (id === "MAPSEC_NONE") return "none";
  const place = id.slice("MAPSEC_".length);
  if (id === "MAPSEC_BATTLE_FRONTIER") return flags.includes("FLAG_LANDMARK_BATTLE_FRONTIER") ? "visited" : "none";
  if (id === "MAPSEC_SOUTHERN_ISLAND") return flags.includes("FLAG_LANDMARK_SOUTHERN_ISLAND") ? "route" : "none";
  if (!/_(TOWN|CITY)$/.test(id)) return "route";
  return flags.includes("FLAG_VISITED_" + place) ? "visited" : "not-visited";
}

/** IsEventIslandMapSecId: nas ilhas de evento o mapa não mostra o jogador. */
const OFF_MAP = ["MAPSEC_BIRTH_ISLAND", "MAPSEC_FARAWAY_ISLAND", "MAPSEC_NAVEL_ROCK"];

export type HoennMapWorld = Record<string, (NonNullable<RegionMapWorld[string]> & { allowEscaping?: boolean }) | undefined>;

/** InitMapBasedOnPlayerLocation: a seção e a casa do jogador (ou da saída guardada, dentro de casas e cavernas). */
export function hoennPlayerCell(world: HoennMapWorld, player: RegionMapPlayer): { mapsec: string; x: number; y: number } | undefined {
  const current = world[player.map];
  if (!current?.mapsec || OFF_MAP.includes(current.mapsec)) return undefined;
  let mapsec = current.mapsec;
  let size: { width: number; height: number } = current;
  let at = { x: player.x, y: player.y };
  const through = (warp: { map: string; x?: number | undefined; y?: number | undefined } | undefined, section: boolean) => {
    const outside = warp && world[warp.map];
    if (!outside) return;
    size = outside;
    at = { x: warp.x ?? 0, y: warp.y ?? 0 };
    if (section) mapsec = outside.mapsec ?? mapsec;
  };
  if (current.type === "MAP_TYPE_UNDERGROUND" || current.type === "MAP_TYPE_UNKNOWN") {
    if (current.allowEscaping === false) [size, at] = [{ width: 1, height: 1 }, { x: 1, y: 1 }];
    else through(player.escapeWarp, true);
  } else if (current.type === "MAP_TYPE_SECRET_BASE") through(player.dynamicWarp, true);
  else if (current.type === "MAP_TYPE_INDOOR") {
    if (mapsec === "MAPSEC_DYNAMIC") through(player.dynamicWarp, true);
    else through(player.escapeWarp, false);
  }
  const info = hoennSection(mapsec);
  if (!info) return undefined;
  const cell = (position: number, length: number, cells: number) => Math.min(cells - 1, Math.floor(position / Math.max(1, Math.floor(length / cells))));
  const steps = (position: number, ...limits: number[]) => limits.filter((limit) => position > limit).length;
  let x = cell(at.x, size.width, info.width);
  let y = cell(at.y, size.height, info.height);
  if (mapsec === "MAPSEC_ROUTE_114" && y !== 0) x = 0;
  if (mapsec === "MAPSEC_ROUTE_126" || mapsec === "MAPSEC_UNDERWATER_126") [x, y] = [steps(player.x, 32, 51), steps(player.y, 37, 56)];
  if (mapsec === "MAPSEC_ROUTE_121") x = steps(at.x, 14, 28, 54);
  return { mapsec: visibleSection(mapsec), x: info.x + x, y: info.y + y };
}

/** O pedaço do mapa que a tela mostra, com o mapa rolado (scrollX, scrollY); fora dele é mar. */
export async function drawHoennMap(target: RgbaImage, offsetX = 0, offsetY = 0): Promise<void> {
  blit(target, await hoennImage("region/map.png"), offsetX, offsetY, { sx: 0, sy: 0, width: 256, height: 256 });
}

/** CreateRegionMapPlayerIcon: o rosto do Brendan ou da May no meio da casa. */
export async function drawHoennPlayer(target: RgbaImage, player: { x: number; y: number }, gender: "male" | "female", offsetY = 0): Promise<void> {
  blit(target, await hoennImage("region/player-" + gender + ".png"), 8 * (player.x + MAP_LEFT) - 4, 8 * (player.y + MAP_TOP) - 4 + offsetY);
}

/** CreateRegionMapCursor sem zoom: o quadro 0 do cursor de 16x16. */
export async function drawHoennCursor(target: RgbaImage, cursor: { x: number; y: number }): Promise<void> {
  blit(target, cropImage(await hoennImage("region/cursor.png"), 0, 0, 16, 16), 8 * (cursor.x + MAP_LEFT) - 4, 8 * (cursor.y + MAP_TOP) - 4);
}

export const HOENN_MAP_TEXT = {
  /** gText_FlyToWhere, gText_PokemonLeague e gText_PokemonCenter. */
  flyTo: "FLY para onde?",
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

export interface HoennFlyScreen {
  cursor: { x: number; y: number };
  player?: { x: number; y: number } | undefined;
  gender: "male" | "female";
  flags: readonly string[];
  frame?: number;
}

/** CB2_OpenFlyMap: o mapa na moldura, as cidades visitadas acesas e o nome do lugar na janela da direita. */
export async function composeHoennFlyMap(screen: HoennFlyScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  await drawHoennMap(target);
  // CreateFlyDestIcons: o sprite de 8x8, 16x8 ou 8x16 no canto da cidade; TryCreateRedOutlineFlyDestIcons: a Frontier
  for (const { id, x, y, width, height } of hoennRegion().sections.slice(0, 16)) {
    const shape = width === 2 ? "16x8" : height === 2 ? "8x16" : "8x8";
    blit(target, await hoennImage("region/fly-" + shape + (hoennSectionType(id, screen.flags) === "visited" ? "" : "-off") + ".png"), 8 * (x + MAP_LEFT), 8 * (y + MAP_TOP));
  }
  const frontier = hoennSection("MAPSEC_BATTLE_FRONTIER")!;
  if (hoennSectionType(frontier.id, screen.flags) === "visited") blit(target, await hoennImage("region/fly-frontier.png"), 8 * (frontier.x + MAP_LEFT) - 4, 8 * (frontier.y + MAP_TOP) - 4);
  if (screen.player) await drawHoennPlayer(target, screen.player, screen.gender);
  blit(target, await hoennImage("region/frame.png"), 0, 0);
  await drawHoennCursor(target, screen.cursor);
  await drawPlaceWindow(target, kit, hoennPlaceNames(screen.cursor.x, screen.cursor.y, screen.flags), screen.frame);
  print(target, kit, "normal", HOENN_MAP_TEXT.flyTo, 8, 145, windowInk(kit));
  return target;
}

/** WIN_MAPSEC_NAME (12x2 em 17,17) ou WIN_MAPSEC_NAME_TALL (12x4 em 17,15), com o segundo nome à direita. */
async function drawPlaceWindow(target: RgbaImage, kit: EmeraldKit, names: string[], frame?: number): Promise<void> {
  const window = { left: 17, top: names.length > 1 ? 15 : 17, width: 12, height: names.length > 1 ? 4 : 2 };
  await drawWindow(target, kit, window, frame);
  const box = windowBox(window);
  if (names[0]) print(target, kit, "normal", names[0], box.x, box.y + 1, windowInk(kit), { clip: box });
  if (names[1]) print(target, kit, "normal", names[1], box.x + rightX(kit, "normal", names[1], 96), box.y + 17, windowInk(kit), { clip: box });
}

export async function renderHoennFlyMap(screen: HoennFlyScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeHoennFlyMap(screen), scale);
}
