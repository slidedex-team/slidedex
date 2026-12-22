import type { CampaignState } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { attachment } from "../ui/v2.js";
import { hoennPlayerPosition, isOffHoennMap, renderHoennMap, type HoennMapScreen } from "./hoenn.js";
import { dungeonUnderCursor, mapsecName, mapsecUnderCursor, placeLabel, playerPosition, regionOfMapsec, renderRegionMap, type RegionKey, type RegionMapPlayer, type RegionMapScreen, type RegionMapWorld } from "./index.js";

/** Para onde o cursor aponta: um dos mapas e uma casa. Sem nada, o mapa e a casa do jogador (como o jogo abre). */
export type TownMapView = { region: RegionKey; x: number; y: number } | undefined;

export function regionMapPlayer(state: CampaignState): RegionMapPlayer {
  return { flags: state.flags, map: state.map, x: state.player.x, y: state.player.y, escapeWarp: state.escapeWarp, dynamicWarp: state.dynamicWarp };
}

const worldMaps = () => loadWorld().maps as unknown as RegionMapWorld;

/** Onde o jogador está no mapa da região: o mapa (InitRegionMapType) e a casa (GetPlayerPositionOnRegionMap_HandleOverrides). */
export function playerOnRegionMap(state: CampaignState): { region: RegionKey; x: number; y: number } {
  const maps = worldMaps();
  const player = regionMapPlayer(state);
  return { region: regionOfMapsec(maps[state.map]?.mapsec), ...playerPosition(maps, player) };
}

/** A tela do mapa da região com o cursor numa casa (Town Map ou o mapa do Fly). */
export function regionMapScreen(state: CampaignState, gender: "male" | "female", mode: RegionMapScreen["mode"], view?: TownMapView): RegionMapScreen {
  const here = playerOnRegionMap(state);
  const at = view ?? here;
  const switchButton = mode === "town" && state.flags.includes("FLAG_SYS_SEVII_MAP_123");
  return { mode, region: at.region, cursor: { x: at.x, y: at.y }, ...(at.region === here.region ? { player: { x: here.x, y: here.y } } : {}), gender, flags: state.flags, switchButton };
}

/** O nome (e a caverna) na casa do cursor, como as duas janelas de cima mostram. */
export function placeUnderCursor(state: CampaignState, region: RegionKey, x: number, y: number): string[] {
  const player = { flags: state.flags };
  return [mapsecUnderCursor(region, x, y, player), dungeonUnderCursor(region, x, y, player)].filter((id) => id !== "MAPSEC_NONE").map((id) => placeLabel(mapsecName(id)));
}

/** O mapa de Hoenn com o cursor no jogador (como abre) ou numa casa. */
export function hoennMapScreen(state: CampaignState, gender: "male" | "female", mode: HoennMapScreen["mode"], view?: { x: number; y: number }): HoennMapScreen {
  const maps = loadWorld("hoenn").maps as unknown as RegionMapWorld;
  const { mapsec, ...here } = hoennPlayerPosition(maps, { ...regionMapPlayer(state), vars: state.vars });
  return { mode, cursor: view ?? here, ...(view ? {} : { mapsec }), ...(isOffHoennMap(maps[state.map]?.mapsec) ? {} : { player: here }), gender, flags: state.flags };
}

/** O mapa da parede dos Centros Pokémon de Hoenn (FieldShowRegionMap). */
export async function wallMapImage(state: CampaignState, female: boolean, view?: { x: number; y: number }): Promise<ReturnType<typeof attachment>> {
  return attachment(await renderHoennMap(hoennMapScreen(state, female ? "female" : "male", "wall", view)), "hoenn-map.png");
}

/** O mapa do Fly (CB2_OpenFlyMap, REGIONMAP_TYPE_FLY): o mapa onde o jogador está, com as asas nas cidades visitadas. */
export async function flyMapImage(state: CampaignState, female: boolean): Promise<ReturnType<typeof attachment>> {
  if (state.region === "hoenn") return attachment(await renderHoennMap(hoennMapScreen(state, female ? "female" : "male", "fly")), "fly-map.png");
  return attachment(await renderRegionMap(regionMapScreen(state, female ? "female" : "male", "fly")), "fly-map.png");
}
