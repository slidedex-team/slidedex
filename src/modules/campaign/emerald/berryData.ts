import { readFileSync } from "node:fs";
import { paths } from "../../../shared/paths.js";

/** struct Berry (src/berry.c gBerries). */
export interface Berry {
  item: string;
  firmness: string;
  /** Milímetros. */
  size: number;
  min: number;
  max: number;
  /** stageDuration: quantas horas dura cada fase da planta. */
  hours: number;
  /** Picante, seco, doce, amargo e azedo. */
  flavors: [number, number, number, number, number];
  smoothness: number;
}

let loaded: Berry[] | undefined;

export function berries(): readonly Berry[] {
  loaded ??= JSON.parse(readFileSync(paths.resolve("data/generated/hoenn/berries.json"), "utf8")) as Berry[];
  return loaded;
}

export const berryOf = (item: string): Berry | undefined => berries().find((berry) => berry.item === item);

/** ITEM_ORAN_BERRY <-> oran-berry */
export const berryConstant = (item: string): string => "ITEM_" + item.toUpperCase().replace(/-/g, "_");
export const berryItem = (constant: string): string => constant.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-");
