import { arrayBody, stripComments } from "../decomp/cparse.js";

export interface MonPicCoords {
  front: Record<string, number>;
  back: Record<string, number>;
  elevation: Record<string, number>;
}

export const PIC_COORD_FILES = {
  pokedex: "include/constants/pokedex.h",
  front: "src/data/pokemon_graphics/front_pic_coordinates.h",
  back: "src/data/pokemon_graphics/back_pic_coordinates.h",
  elevation: "src/data/pokemon_graphics/enemy_mon_elevation.h",
  animMons: "src/battle_anim_mons.c",
} as const;

const UNOWN_FORMS: Record<string, string> = { EMARK: "exclamation", QMARK: "question" };
const CASTFORM_FORMS: Record<string, string> = { CASTFORM_NORMAL: "default", CASTFORM_FIRE: "sunny", CASTFORM_WATER: "rainy", CASTFORM_ICE: "snowy" };

export function parseNationalDex(header: string): Map<string, number> {
  const body = /enum\s*\{([\s\S]*?)\}/.exec(stripComments(header))?.[1];
  if (!body) throw new Error("enum NATIONAL_DEX_* não encontrado");
  const dex = new Map<string, number>();
  let next = 0;
  for (const raw of body.split(",")) {
    const entry = raw.trim();
    if (!entry) continue;
    const [name, value] = entry.split("=").map((part) => part.trim());
    if (value !== undefined) next = Number(value);
    if (name?.startsWith("NATIONAL_DEX_")) dex.set(name.slice("NATIONAL_DEX_".length), next);
    next++;
  }
  return dex;
}

function speciesKey(constant: string, dex: Map<string, number>): string | undefined {
  const name = constant.replace(/^SPECIES_/, "");
  const unown = /^UNOWN_([A-Z]|EMARK|QMARK)$/.exec(name);
  if (unown) return `${dex.get("UNOWN")}-${UNOWN_FORMS[unown[1]!] ?? unown[1]!.toLowerCase()}`;
  const number = dex.get(name);
  return number === undefined || name.startsWith("OLD_UNOWN") ? undefined : String(number);
}

export function parseYOffsets(source: string, arrayName: string, dex: Map<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  const entry = /\[(SPECIES_\w+)\]\s*=\s*\{[^}]*?\.y_offset\s*=\s*(-?\d+)/g;
  for (const [, constant, value] of arrayBody(source, arrayName).matchAll(entry)) {
    const key = speciesKey(constant!, dex);
    if (key) out[key] = Number(value);
  }
  return out;
}

export function parseElevations(source: string, dex: Map<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [, constant, value] of arrayBody(source, "gEnemyMonElevation").matchAll(/\[(SPECIES_\w+)\]\s*=\s*(\d+)/g)) {
    const key = speciesKey(constant!, dex);
    if (key) out[key] = Number(value);
  }
  return out;
}

function parseCastformTable(source: string, arrayName: string, field?: string): Record<string, number> {
  const out: Record<string, number> = {};
  const pattern = field
    ? new RegExp(String.raw`\[(CASTFORM_\w+)\]\s*=\s*\{[^}]*?\.${field}\s*=\s*(-?\d+)`, "g")
    : /\[(CASTFORM_\w+)\]\s*=\s*(-?\d+)/g;
  for (const [, form, value] of arrayBody(source, arrayName).matchAll(pattern)) {
    const key = CASTFORM_FORMS[form!];
    if (key) out[`351-${key}`] = Number(value);
  }
  return out;
}

// Chaves: "<dex>" ou "<dex>-<forma>" (Unown a..z/exclamation/question, Castform default/sunny/rainy/snowy).
export function parseMonPicCoords(files: Record<keyof typeof PIC_COORD_FILES, string>): MonPicCoords {
  const dex = parseNationalDex(files.pokedex);
  const front = parseYOffsets(files.front, "gMonFrontPicCoords", dex);
  const back = parseYOffsets(files.back, "gMonBackPicCoords", dex);
  const elevation = parseElevations(files.elevation, dex);
  Object.assign(front, parseCastformTable(files.animMons, "gCastformFrontSpriteCoords", "y_offset"));
  Object.assign(back, parseCastformTable(files.animMons, "sCastformBackSpriteYCoords"));
  Object.assign(elevation, parseCastformTable(files.animMons, "sCastformElevations"));
  return { front, back, elevation };
}
