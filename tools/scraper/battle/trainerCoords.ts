import path from "node:path";
import { arrayBody, parseDefines, splitTopLevel } from "../decomp/cparse.js";

export const TRAINER_COORD_FILES = {
  constants: "include/constants/trainers.h",
  tables: "src/data/trainer_graphics/front_pic_tables.h",
} as const;

// struct MonCoords de gTrainerFrontPicCoords: size em blocos de 8 px (altura útil do pic 64x64) e y_offset.
export interface TrainerPicCoords {
  size: number;
  yOffset: number;
}

// Id do arquivo exportado em assets/battle/<vg>/trainers/front: "leader_brock_front_pic.png" -> "leader-brock".
export function trainerFrontPicId(png: string): string {
  return path.posix.basename(png, ".png").replace(/_front_pic$/, "").replaceAll("_", "-");
}

function frontPicFiles(header: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const [, symbol, file] of header.matchAll(/(gTrainerFrontPic_\w+)\[\]\s*=\s*INC(?:BIN|GFX)_U\d+\(\s*"([^"]+)"/g)) {
    files.set(symbol!, file!.replace(/\.4bpp(\.lz)?$/, ".png"));
  }
  return files;
}

// gTrainerFrontPicCoords (src/data/trainer_graphics/front_pic_tables.h), indexado por TRAINER_PIC_* (include/constants/trainers.h).
// O FRLG usa entradas posicionais e o Emerald designadas ([TRAINER_PIC_X] = ...). gTrainerFrontPicTable liga
// TRAINER_PIC_X ao símbolo gTrainerFrontPic_* (TRAINER_SPRITE), e src/data/graphics/trainers.h liga o símbolo ao PNG.
export function parseTrainerFrontPicCoords(files: { constants: string; tables: string; graphics: string }): Record<string, TrainerPicCoords> {
  const defines = parseDefines(files.constants);
  const coordsByPic = new Map<number, TrainerPicCoords>();
  let next = 0;
  for (const entry of splitTopLevel(arrayBody(files.tables, "gTrainerFrontPicCoords"))) {
    const match = /^(?:\[\s*(\w+)\s*\]\s*=\s*)?\{\s*\.size\s*=\s*(\d+)\s*,\s*\.y_offset\s*=\s*(-?\d+)\s*\}$/.exec(entry.trim());
    if (!match) continue;
    const index = match[1] !== undefined ? defines.get(match[1]) : next;
    if (index === undefined) throw new Error(`gTrainerFrontPicCoords: ${match[1]} sem valor`);
    coordsByPic.set(index, { size: Number(match[2]), yOffset: Number(match[3]) });
    next = index + 1;
  }
  const pngs = frontPicFiles(files.graphics);
  const out: Record<string, TrainerPicCoords> = {};
  for (const [, pic, symbol] of arrayBody(files.tables, "gTrainerFrontPicTable").matchAll(/TRAINER_SPRITE\(\s*(\w+)\s*,\s*(\w+)/g)) {
    const index = defines.get("TRAINER_PIC_" + pic);
    const png = pngs.get(symbol!);
    const coords = index === undefined ? undefined : coordsByPic.get(index);
    if (!png || !coords) continue;
    out[trainerFrontPicId(png)] ??= coords;
  }
  return out;
}
