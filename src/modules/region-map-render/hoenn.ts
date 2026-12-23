import { blit, createImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { drawWindow, emeraldKit, hoennImage, print, rightX, centerX, type TileWindow } from "../hoenn-render/kit.js";
import { drawHoennCursor, drawHoennMap, drawHoennPlayer, hoennPlaceNames, hoennRegion, hoennSection, hoennSectionAt, hoennSectionName, hoennSectionType, hoennTowns, MAP_LEFT, MAP_TOP } from "../hoenn-render/region.js";
import type { RegionPlace } from "./index.js";

/**
 * As duas telas do mapa de Hoenn: a da parede dos Centros Pokémon (field_region_map.c) e a do Fly (CB2_OpenFlyMap,
 * region_map.c). Os dados, a casa do jogador e as peças do desenho são de hoenn-render/region.ts.
 */

/** Os lugares que dá para apontar, sem os que o jogador ainda não conhece. */
export function hoennPlaces(flags: readonly string[]): RegionPlace[] {
  const towns = new Set(hoennTowns().map((town) => town.id));
  const cells = new Map<string, [number, number][]>();
  hoennRegion().layout.forEach((row, y) =>
    row.forEach((mapsec, x) => {
      if (hoennSectionType(mapsec, flags) === "none") return;
      cells.set(mapsec, [...(cells.get(mapsec) ?? []), [x, y]]);
    }),
  );
  return [...cells]
    .map(([mapsec, spots]) => {
      const [x, y] = spots[Math.floor((spots.length - 1) / 2)]!;
      const kind: RegionPlace["kind"] = /^MAPSEC_ROUTE_/.test(mapsec) ? "route" : towns.has(mapsec) ? "town" : "dungeon";
      return { name: hoennSectionName(mapsec), x, y, kind };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

/** CB_ExitFlyMap: o ponto de chegada de cada cidade visitada (a Ever Grande tem dois depois de conhecer a Liga). */
export function hoennFlyHealLocations(flags: readonly string[], female: boolean): string[] {
  const visited = hoennTowns().filter((town) => hoennSectionType(town.id, flags) === "visited").flatMap(({ id }) => {
    const town = id.slice("MAPSEC_".length);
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
  /** A moldura das janelas (OPTION, de 1 a 20). */
  frame?: number | undefined;
}

/** std_menu.pal: branco, cinza e a sombra. */
const TEXT = { bg: [255, 255, 255], fg: [98, 98, 98], shadow: [213, 213, 205] } as const satisfies Record<string, Rgb>;

export async function composeHoennMap(screen: HoennMapScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const fly = screen.mode === "fly";
  const target = createImage(240, 160);
  await drawHoennMap(target);
  if (fly) {
    // CreateFlyDestIcons: o sprite de 8x8, 16x8 ou 8x16 no canto da cidade; TryCreateRedOutlineFlyDestIcons: a Frontier
    for (const { id, x, y, width, height } of hoennTowns()) {
      const shape = width === 2 ? "16x8" : height === 2 ? "8x16" : "8x8";
      blit(target, await hoennImage("region/fly-" + shape + (hoennSectionType(id, screen.flags) === "visited" ? "" : "-off") + ".png"), 8 * (x + MAP_LEFT), 8 * (y + MAP_TOP));
    }
    const frontier = hoennSection("MAPSEC_BATTLE_FRONTIER")!;
    if (hoennSectionType(frontier.id, screen.flags) === "visited") blit(target, await hoennImage("region/fly-frontier.png"), 8 * (frontier.x + MAP_LEFT) - 4, 8 * (frontier.y + MAP_TOP) - 4);
  }
  if (screen.player) await drawHoennPlayer(target, screen.player, screen.gender);
  if (fly) blit(target, await hoennImage("region/frame.png"), 0, 0);
  await drawHoennCursor(target, screen.cursor);

  const open = (window: TileWindow) => drawWindow(target, kit, window, screen.frame, TEXT.bg);
  const write = (value: string, x: number, y: number) => print(target, kit, "normal", value, x, y, TEXT);
  const mapsec = screen.mapsec ?? hoennSectionAt(screen.cursor.x, screen.cursor.y);
  const name = hoennSectionType(mapsec, screen.flags) === "none" ? "" : hoennSectionName(mapsec);
  // sMultiNameFlyDestinations: na Ever Grande, em cima a cidade e embaixo a Liga ou o Centro Pokémon
  const place = fly && mapsec === "MAPSEC_EVER_GRANDE_CITY" ? hoennPlaceNames(screen.cursor.x, screen.cursor.y, screen.flags)[1] : undefined;
  const top = place ? 15 : 17;
  await open({ left: 17, top, width: 12, height: place ? 4 : 2 });
  write(name, 17 * 8, top * 8 + 1);
  if (place) write(place, 17 * 8 + rightX(kit, "normal", place, 96), top * 8 + 17);
  if (fly) write("VOAR para onde?", 8, 18 * 8 + 1);
  else {
    await open({ left: 22, top: 1, width: 7, height: 2 });
    write("HOENN", 22 * 8 + centerX(kit, "normal", "HOENN", 7 * 8), 8 + 1);
  }
  return target;
}

export async function renderHoennMap(screen: HoennMapScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeHoennMap(screen), scale);
}
