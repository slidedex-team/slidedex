import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../shared/paths.js";
import type { WorldMap } from "../world.js";

/** As Secret Bases e as decorações do pokeemerald (tools/scraper/hoenn/secretBase.ts). */

export type DecorCategory = "DESK" | "CHAIR" | "PLANT" | "ORNAMENT" | "MAT" | "POSTER" | "DOLL" | "CUSHION";

export interface Decoration {
  /** DECOR_* */
  id: string;
  name: string;
  /** Rótulo do texto (DecorDesc_*). */
  description: string;
  /** DECORPERM_*: onde ela pode ficar. */
  permission: "SOLID_FLOOR" | "PASS_FLOOR" | "BEHIND_FLOOR" | "NA_WALL" | "SPRITE";
  shape: [width: number, height: number];
  category: DecorCategory;
  price: number;
  /** Os blocos, da linha de cima para a de baixo. */
  tiles?: number[];
  /** Os bonecos e as almofadas são pessoas do mapa (OBJ_EVENT_GFX_*). */
  gfx?: string;
  icon?: string;
}

interface SecretBaseFile {
  tiles: Record<string, { cell: number; layer: number; below: 0 | 1; above: 0 | 1 | null }>;
  labels: Record<string, number>;
  maps: Record<string, { tileset: string; pc: [number, number]; start: [number, number] }>;
  entrances: Record<string, { tiles: Record<string, string>; metatiles: NonNullable<WorldMap["metatiles"]> }>;
  decorations: Decoration[];
  texts: Record<string, string>;
  /** decoration_menu.pal: as cores das janelas de decorar. */
  menu: [number, number, number][];
}

const EMPTY: SecretBaseFile = { tiles: {}, labels: {}, maps: {}, entrances: {}, decorations: [], texts: {}, menu: [] };
const file = path.join(paths.generatedData, "hoenn", "secret-base.json");
const data: SecretBaseFile = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as SecretBaseFile) : EMPTY;

export const DECORATIONS: readonly Decoration[] = data.decorations;
const byId = new Map(DECORATIONS.map((decoration) => [decoration.id, decoration]));
export const DECOR_MENU_COLORS = data.menu;
export const decorationOf = (id: string): Decoration | undefined => byId.get(id);

/** METATILE_SecretBase_*: o número do bloco. */
export const baseTile = (label: string): number => data.labels[label]!;
const tileLabels = new Map(Object.entries(data.labels).map(([label, tile]) => [tile, label]));
export const baseTileLabel = (tile: number): string | undefined => tileLabels.get(tile);
export const baseLayer = (tile: number): number => data.tiles[tile]?.layer ?? 0;
export const baseBehavior = (tile: number): number => data.tiles[tile]?.cell ?? 0;
/** O nome do bloco em map.metatiles. */
export const baseTileName = (tile: number): string => "SecretBase_" + tile;
export const baseTileId = (name: string | undefined): number | undefined => (name?.startsWith("SecretBase_") ? Number(name.slice(11)) : undefined);

export const secretBaseMap = (map: string) => data.maps[map];
/** Os blocos abertos das entradas de um mapa: "x,y" -> METATILE_*. */
export const openEntrances = (map: string): Record<string, string> => data.entrances[map]?.tiles ?? {};

/** Os blocos das bases e das entradas abertas entram em map.metatiles, como os dos setmetatile; e os textos das decorações. */
export function addSecretBases(maps: Record<string, WorldMap>, texts: Record<string, string>, translated: Record<string, { pt?: string }>): void {
  const art = "assets/hoenn/secret-base/mt/";
  const sets = new Map<string, NonNullable<WorldMap["metatiles"]>>();
  for (const [id, { tileset }] of Object.entries(data.maps)) {
    let set = sets.get(tileset);
    if (!set) {
      const part = (tile: string, name: "below" | "above", own: 0 | 1 | null) => art + (own === null ? "empty" : tile + "-" + name + (own ? "-" + tileset : "")) + ".png";
      set = Object.fromEntries(Object.entries(data.tiles).map(([tile, entry]) => [baseTileName(Number(tile)), { below: part(tile, "below", entry.below), above: part(tile, "above", entry.above), cell: entry.cell }]));
      sets.set(tileset, set);
    }
    if (maps[id]) maps[id]!.metatiles = { ...maps[id]!.metatiles, ...set };
  }
  for (const [id, { metatiles }] of Object.entries(data.entrances)) if (maps[id]) maps[id]!.metatiles = { ...maps[id]!.metatiles, ...metatiles };
  for (const [label, en] of Object.entries(data.texts)) texts[label] = translated[label]?.pt ?? en;
}
