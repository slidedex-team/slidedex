import { parseList, parseStruct, parseDesignatedArray } from "../decomp/cparse.js";
import type { DecompSource } from "../decomp/source.js";
import { fillBackdrop, layer, type HoennArea, type RgbaImage } from "./kit.js";
import { drawMetatile, IN_PRIMARY, loadTileset, view } from "./metatiles.js";

/** O Trainer Hill (trainer_hill.c): o mapa e a arte de cada andar, que o jogo monta com um pedaço por modo. */

export const HILL_MODES = ["Normal", "Variety", "Unique", "Expert"];
/** HILL_FLOOR_WIDTH, HILL_FLOOR_HEIGHT_MAIN e HILL_FLOOR_HEIGHT_MARGIN: as cinco primeiras linhas são as do mapa do andar. */
const WIDTH = 16;
const HEIGHT = 16;
const MARGIN = 5;
/** DIR_SOUTH a DIR_EAST menos 1, somado a MOVEMENT_TYPE_FACE_UP: a direção escrita na tabela não é a de quem olha. */
const FACES: Record<string, string> = { DIR_SOUTH: "UP", DIR_NORTH: "DOWN", DIR_WEST: "LEFT", DIR_EAST: "RIGHT" };
const ELEVATION = 3;

const floorsOf = (raw: string, mode: string) => [...parseDesignatedArray(raw, "sFloors_" + mode).values()].map((value) => parseStruct(value));
const binOf = (map: Record<string, string>, field: string) => /"([^"]+)"/.exec(map[field]!)![1]!;

/** COORDS_XY, TRAINER_DIRS e TRAINER_RANGE: nos dois últimos o primeiro argumento é o do segundo treinador. */
export function hillPlaces(map: Record<string, string>, unwrap: (value: string) => string) {
  const args = (value: string) => parseList(value).map((entry) => /\(([^)]*)\)/.exec(entry)![1]!.split(",").map((part) => part.trim()));
  const [directions] = args(map.trainerDirections!);
  const [sight] = args(map.trainerRanges!);
  return args(unwrap(map.trainerCoords!)).map(([x, y], index) => ({
    x: Number(x),
    y: Number(y) + MARGIN,
    movement: "MOVEMENT_TYPE_FACE_" + FACES[directions![1 - index]!]!,
    sight: Number(sight![1 - index]),
  }));
}

export const hillAttributes = async (source: DecompSource): Promise<DataView> => view(await source.readBinary("data/tilesets/secondary/trainer_hill/metatile_attributes.bin"));

/** GetMapDataForFloor: as 16 linhas próprias do andar, no formato dos blocos de overworld.json (comportamento, colisão e altura). */
export async function hillCells(source: DecompSource, attributes: DataView, map: Record<string, string>): Promise<number[]> {
  const metatiles = await source.readBinary(binOf(map, "metatileData"));
  const collision = view(await source.readBinary(binOf(map, "collisionData")));
  return Array.from({ length: WIDTH * HEIGHT }, (_, at) => {
    const blocked = (collision.getUint16(Math.floor(at / WIDTH) * 2, true) >> (15 - (at % WIDTH))) & 1;
    return (attributes.getUint16(metatiles[at]! * 2, true) & 0xff) | (blocked << 12) | (ELEVATION << 14);
  });
}

/** Os 16 andares (quatro por modo) e a janela do quadro de tempos (battle_records.c). */
export async function trainerHillArt(area: HoennArea): Promise<void> {
  const primary = await loadTileset(area, "primary/building");
  const secondary = await loadTileset(area, "secondary/trainer_hill");
  const raw = await area.text("src/data/battle_frontier/trainer_hill.h");
  const blank = (): RgbaImage => ({ width: WIDTH * 16, height: (MARGIN + HEIGHT) * 16, data: new Uint8Array(WIDTH * 16 * (MARGIN + HEIGHT) * 16 * 4) });
  for (const [mode, name] of HILL_MODES.entries()) {
    for (const [floor, entry] of floorsOf(raw, name).entries()) {
      const top = view(await area.bin("data/layouts/TrainerHill_" + (floor + 1) + "F/map.bin"));
      const own = await area.bin(binOf(parseStruct(entry.map!), "metatileData"));
      const images = { below: blank(), above: blank() };
      for (let at = 0; at < WIDTH * (MARGIN + HEIGHT); at++) {
        const id = at < WIDTH * MARGIN ? top.getUint16(at * 2, true) & 0x3ff : own[at - WIDTH * MARGIN]! + IN_PRIMARY;
        const drawn = drawMetatile(primary, secondary, id);
        const [left, y] = [(at % WIDTH) * 16, Math.floor(at / WIDTH) * 16];
        for (const part of ["below", "above"] as const) {
          for (let line = 0; line < 16; line++) images[part].data.set(drawn[part].data.subarray(line * 64, (line + 1) * 64), ((y + line) * WIDTH * 16 + left) * 4);
        }
      }
      for (const part of ["below", "above"] as const) await area.write("trainer-hill-" + mode + "-" + floor + "-" + part + ".png", images[part]);
    }
  }
  const records = "graphics/trainer_hill/records_window";
  const colors = await area.pal(records + ".png");
  await area.write("trainer-hill-records.png", fillBackdrop(layer(await area.tiles(records + ".png"), await area.bin(records + ".bin"), colors), colors[0]![0]!));
}
