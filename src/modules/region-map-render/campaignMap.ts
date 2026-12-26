import type { CampaignState } from "../campaign/state.js";
import { editionOf } from "../../domain/games.js";
import { withEdition } from "../campaign/edition.js";
import { loadWorld } from "../campaign/world.js";
import { attachment } from "../ui/v2.js";
import { hoennPlayerPosition, isOffHoennMap } from "../hoenn-render/region.js";
import { renderHoennMap, type HoennMapScreen } from "./hoenn.js";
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
  const maps = withEdition(loadWorld("hoenn"), editionOf(state)).maps as unknown as RegionMapWorld;
  const { mapsec, ...here } = hoennPlayerPosition(maps, { ...regionMapPlayer(state), vars: state.vars });
  return { mode, cursor: view ?? here, ...(view ? {} : { mapsec }), ...(isOffHoennMap(maps[state.map]?.mapsec) ? {} : { player: here }), gender, flags: state.flags, frame: state.options?.windowFrame };
}

/** A casa do mapa da região onde fica um ponto de chegada do Fly. */
export function flySpot(state: Pick<CampaignState, "region">, id: string): { x: number; y: number } | undefined {
  const world = loadWorld(state.region);
  const location = world.healLocations.find((entry) => entry.id === id);
  if (!location) return undefined;
  const maps = world.maps as unknown as RegionMapWorld;
  const at = { flags: [], map: location.map, x: location.x, y: location.y, escapeWarp: undefined, dynamicWarp: undefined };
  if (state.region === "hoenn") {
    const { x, y } = hoennPlayerPosition(maps, { ...at, vars: {} });
    return { x, y };
  }
  return playerPosition(maps, at);
}

/**
 * O mapa do Fly (CB2_OpenFlyMap, REGIONMAP_TYPE_FLY): o mapa onde o jogador está, com as asas nas cidades visitadas. O
 * cursor abre no jogador e vai para a cidade escolhida.
 */
export async function flyMapImage(state: CampaignState, female: boolean, target?: string): Promise<ReturnType<typeof attachment>> {
  const gender = female ? "female" : "male";
  const spot = target ? flySpot(state, target) : undefined;
  if (state.region === "hoenn") return attachment(await renderHoennMap(hoennMapScreen(state, gender, "fly", spot)), "fly-map.png");
  return attachment(await renderRegionMap(regionMapScreen(state, gender, "fly", spot && { region: playerOnRegionMap(state).region, ...spot })), "fly-map.png");
}
