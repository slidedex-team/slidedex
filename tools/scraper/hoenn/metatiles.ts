import type { HoennArea, Palette, RgbaImage } from "./kit.js";

export const IN_PRIMARY = 512;
const PALS_IN_PRIMARY = 6;

export interface Tileset {
  tiles: Uint8Array[];
  palettes: Palette[];
  metatiles: DataView;
  attributes: DataView;
}

export const view = (data: Uint8Array): DataView => new DataView(data.buffer, data.byteOffset, data.byteLength);

/** Um tileset de data/tilesets; blocks é a pasta dos blocos, quando vários tilesets dividem os mesmos. */
export const loadTileset = async (area: HoennArea, dir: string, blocks = dir): Promise<Tileset> => ({
  tiles: await area.tiles("data/tilesets/" + dir + "/tiles.png"),
  palettes: await Promise.all(Array.from({ length: 16 }, async (_, n) => (await area.pal("data/tilesets/" + dir + "/palettes/" + String(n).padStart(2, "0") + ".pal"))[0]!)),
  metatiles: view(await area.bin("data/tilesets/" + blocks + "/metatiles.bin")),
  attributes: view(await area.bin("data/tilesets/" + blocks + "/metatile_attributes.bin")),
});

/** METATILE_<Tileset>_<nome> -> o número do bloco. */
export async function metatileLabels(area: HoennArea): Promise<Record<string, number>> {
  const labels: Record<string, number> = {};
  for (const [, name, value] of (await area.text("include/constants/metatile_labels.h")).matchAll(/#define METATILE_(\w+)\s+(0x[0-9A-Fa-f]+|\d+)/g)) labels[name!] = Number(value);
  return labels;
}

/** Um bloco nas duas camadas: a de cima só cobre as pessoas fora do METATILE_LAYER_TYPE_COVERED (1). */
export function drawMetatile(primary: Tileset, secondary: Tileset, id: number): { below: RgbaImage; above: RgbaImage; behavior: number; layer: number } {
  const set = id < IN_PRIMARY ? primary : secondary;
  const local = id % IN_PRIMARY;
  const attributes = set.attributes.getUint16(local * 2, true);
  const layer = attributes >> 12;
  const below: RgbaImage = { width: 16, height: 16, data: new Uint8Array(1024) };
  const above: RgbaImage = { width: 16, height: 16, data: new Uint8Array(1024) };
  const backdrop = primary.palettes[0]![0]!;
  for (let i = 0; i < 256; i++) below.data.set([...backdrop, 255], i * 4);
  for (let t = 0; t < 8; t++) {
    const entry = set.metatiles.getUint16(local * 16 + t * 2, true);
    const tile = entry & 0x3ff;
    const pixels = tile < IN_PRIMARY ? primary.tiles[tile] : secondary.tiles[tile - IN_PRIMARY];
    const colors = (entry >> 12 < PALS_IN_PRIMARY ? primary : secondary).palettes[entry >> 12];
    if (!pixels || !colors) continue;
    const target = t >= 4 && layer !== 1 ? above : below;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const index = pixels[(entry & 0x800 ? 7 - y : y) * 8 + (entry & 0x400 ? 7 - x : x)]!;
        if (index) target.data.set([...colors[index]!, 255], (((t & 3) >> 1) * 8 + y) * 64 + ((t & 1) * 8 + x) * 4);
      }
    }
  }
  return { below, above, behavior: attributes & 0xff, layer };
}
