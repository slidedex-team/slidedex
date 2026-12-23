import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { enumValues } from "../overworld/emerald.js";
import { HoennArea, renderSprite, type Palette, type RgbaImage } from "./kit.js";

const IN_PRIMARY = 512;
const PALS_IN_PRIMARY = 6;
const SHAPES: Record<string, [width: number, height: number]> = { "1x1": [1, 1], "2x1": [2, 1], "3x1": [3, 1], "4x2": [4, 2], "2x2": [2, 2], "1x2": [1, 2], "1x3": [1, 3], "2x4": [2, 4], "3x3": [3, 3], "3x2": [3, 2] };
/** sSecretBaseEntranceMetatiles (secret_base.c): a entrada fechada, a aberta e o tileset em que ela fica. */
const ENTRANCES: [closed: string, open: string][] = [
  ["General_SecretBase_TreeLeft", "General_SecretBase_VineLeft"],
  ["General_SecretBase_TreeRight", "General_SecretBase_VineRight"],
  ["General_RedCaveIndent", "General_RedCaveOpen"],
  ["General_YellowCaveIndent", "General_YellowCaveOpen"],
  ["General_BlueCaveIndent", "General_BlueCaveOpen"],
  ["Fallarbor_BrownCaveIndent", "Fallarbor_BrownCaveOpen"],
  ["Fortree_SecretBase_Shrub", "Fortree_SecretBase_ShrubOpen"],
];
/** Os seis tilesets das bases: os mesmos blocos, com os desenhos e as cores de cada tipo de lugar. */
const BASES = ["red_cave", "brown_cave", "blue_cave", "yellow_cave", "tree", "shrub"];

interface Tileset {
  tiles: Uint8Array[];
  palettes: Palette[];
  metatiles: DataView;
  attributes: DataView;
}

const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

/** decorations.h, os blocos de src/data/tilesets do secret_base e as entradas abertas nas rotas (secret_base.c, decoration.c). */
export async function scrapeHoennSecretBase(): Promise<void> {
  const area = await HoennArea.open("secret-base");
  const load = async (dir: string, blocks = dir): Promise<Tileset> => ({
    tiles: await area.tiles("data/tilesets/" + dir + "/tiles.png"),
    palettes: await Promise.all(Array.from({ length: 16 }, async (_, n) => (await area.pal("data/tilesets/" + dir + "/palettes/" + String(n).padStart(2, "0") + ".pal"))[0]!)),
    metatiles: view(await area.bin("data/tilesets/" + blocks + "/metatiles.bin")),
    attributes: view(await area.bin("data/tilesets/" + blocks + "/metatile_attributes.bin")),
  });
  const labels: Record<string, number> = {};
  for (const [, name, value] of (await area.text("include/constants/metatile_labels.h")).matchAll(/#define METATILE_(\w+)\s+(0x[0-9A-Fa-f]+|\d+)/g)) labels[name!] = Number(value);

  /** Um bloco nas duas camadas: a de cima só cobre as pessoas fora do METATILE_LAYER_TYPE_COVERED (1). */
  const draw = (primary: Tileset, secondary: Tileset, id: number) => {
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
  };
  const visible = (image: RgbaImage) => image.data.some((value, i) => i % 4 === 3 && value > 0);
  const same = (images: RgbaImage[]) => images.every((image) => Buffer.compare(Buffer.from(image.data), Buffer.from(images[0]!.data)) === 0);

  const primary = await load("primary/secret_base");
  const bases: Tileset[] = [];
  for (const name of BASES) bases.push(await load("secondary/secret_base/" + name, "secondary/secret_base"));
  await area.write("mt/empty.png", { width: 16, height: 16, data: new Uint8Array(1024) });
  const tiles: Record<number, { cell: number; layer: number; below: 0 | 1; above: 0 | 1 | null }> = {};
  for (let local = 0; local < bases[0]!.attributes.byteLength / 2; local++) {
    const id = IN_PRIMARY + local;
    const drawn = bases.map((base) => draw(primary, base, id));
    // 1: cada tipo de lugar tem o seu desenho; 0: os seis são iguais; null: nada por cima
    const save = async (part: "below" | "above") => {
      const images = drawn.map((entry) => entry[part]);
      const shared = same(images);
      if (shared) await area.write("mt/" + id + "-" + part + ".png", images[0]!);
      else for (const [n, image] of images.entries()) await area.write("mt/" + id + "-" + part + "-" + BASES[n] + ".png", image);
      return shared ? 0 : 1;
    };
    tiles[id] = { cell: drawn[0]!.behavior, layer: drawn[0]!.layer, below: await save("below"), above: drawn.some((entry) => visible(entry.above)) ? await save("above") : null };
  }

  const layouts: { id: string; width: number; height: number; secondary_tileset: string; blockdata_filepath: string }[] = JSON.parse(await area.text("data/layouts/layouts.json")).layouts;
  const layoutOf = async (map: string) => {
    const json = JSON.parse(await area.text("data/maps/" + map + "/map.json"));
    const layout = layouts.find((entry) => entry.id === json.layout)!;
    return { json, layout, blocks: view(await area.bin(layout.blockdata_filepath)) };
  };
  const groups = JSON.parse(await area.text("data/maps/map_groups.json")) as Record<string, unknown>;
  const names = Object.values(groups).filter(Array.isArray).flat() as string[];

  // sSecretBaseEntrancePositions: o lugar na frente do computador, onde o jogador aparece quando a base é nova
  const positions = Object.fromEntries([...(await area.text("src/secret_base.c")).matchAll(/MAP_NUM\((MAP_SECRET_BASE_\w+)\),\s*0,\s*(\d+),\s*(\d+)/g)].map(([, map, x, y]) => [map!, [Number(x), Number(y)]]));
  const maps: Record<string, { tileset: string; pc: number[]; start: number[] }> = {};
  const entrances: Record<string, { tiles: Record<string, string>; metatiles: Record<string, { below: string; above: string; cell: number }> }> = {};
  const general = await load("primary/general");
  for (const name of names) {
    if (/^SecretBase_/.test(name)) {
      const { json, layout, blocks } = await layoutOf(name);
      const at = Array.from({ length: layout.width * layout.height }, (_, i) => blocks.getUint16(i * 2, true) & 0x3ff).indexOf(labels.SecretBase_PC!);
      maps[json.id] = {
        tileset: layout.secondary_tileset.replace("gTileset_SecretBase", "").replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase(),
        pc: [at % layout.width, Math.floor(at / layout.width)],
        start: positions[json.id]!,
      };
      continue;
    }
    if (!/^Route\d+$/.test(name)) continue;
    const { json, layout, blocks } = await layoutOf(name);
    const spots = (json.bg_events as { type: string; x: number; y: number }[]).filter((bg) => bg.type === "secret_base");
    if (!spots.length) continue;
    const secondary = await load("secondary/" + layout.secondary_tileset.replace("gTileset_", "").toLowerCase());
    const entry: (typeof entrances)[string] = { tiles: {}, metatiles: {} };
    for (const spot of spots) {
      const id = blocks.getUint16((spot.y * layout.width + spot.x) * 2, true) & 0x3ff;
      const pair = ENTRANCES.find(([closed]) => labels[closed] === id);
      if (!pair) throw new Error("Entrada de Secret Base sem bloco: " + name + " " + spot.x + "," + spot.y);
      const open = "METATILE_" + pair[1];
      entry.tiles[spot.x + "," + spot.y] = open;
      if (entry.metatiles[open]) continue;
      const drawn = draw(general, secondary, labels[pair[1]]!);
      const file = "entrance/" + pair[1].toLowerCase() + (pair[1].startsWith("General") ? "" : "-" + name.toLowerCase());
      entry.metatiles[open] = { below: await area.write(file + "-below.png", drawn.below), above: visible(drawn.above) ? await area.write(file + "-above.png", drawn.above) : "assets/hoenn/secret-base/mt/empty.png", cell: drawn.behavior };
    }
    entrances[json.id] = entry;
  }

  const gfx = Object.fromEntries([...(await area.text("src/data/decoration/tiles.h")).matchAll(/const u16 (DecorGfx_\w+)\[\] = \{([^}]*)\}/g)].map(([, name, body]) => [name!, body!.split(",").map((part) => part.trim()).filter(Boolean)]));
  const icons = Object.fromEntries([...(await area.text("src/data/decoration/icon.h")).matchAll(/\[(DECOR_\w+)\]\s*=\s*\{(\w+),/g)].map(([, id, symbol]) => [id!, symbol!]));
  const iconFiles = Object.fromEntries([...(await area.text("src/data/graphics/decorations.h")).matchAll(/(gDecorIcon_\w+)\[\] = INC\w+\("([^"]+)\.(?:png|4bpp\.lz)"/g)].map(([, symbol, file]) => [symbol!, file! + ".png"]));
  const order = Object.keys(gfxOrder(await area.text("include/constants/decorations.h")));
  const decorations = [];
  const texts: Record<string, string> = {};
  const header = await area.text("src/data/decoration/header.h");
  const descriptions = Object.fromEntries([...(await area.text("src/data/decoration/description.h")).matchAll(/const u8 (DecorDesc_\w+)\[\] = _\(([\s\S]*?)\);/g)].map(([, name, body]) => [name!, [...body!.matchAll(/"([^"]*)"/g)].map((part) => part[1]).join("")]));
  for (const id of order) {
    if (id === "DECOR_NONE") continue;
    const body = new RegExp("\\[" + id + "\\] =\\s*\\{([\\s\\S]*?)\\n    \\}").exec(header)?.[1];
    if (!body) throw new Error("Decoração sem dados: " + id);
    const field = (key: string) => new RegExp("\\." + key + " = ([^\\n]+),").exec(body)![1]!;
    const parts = gfx[field("tiles")]!;
    const symbol = icons[id];
    const icon = symbol && symbol !== "NULL" ? await area.png(iconFiles[symbol]!) : undefined;
    texts[field("description")] = descriptions[field("description")]!;
    decorations.push({
      id,
      name: properName(/"([^"]+)"/.exec(field("name"))![1]!),
      description: field("description"),
      permission: field("permission").replace("DECORPERM_", ""),
      shape: SHAPES[field("shape").replace("DECORSHAPE_", "")]!,
      category: field("category").replace("DECORCAT_", ""),
      price: Number(field("price")),
      ...(parts[0]!.startsWith("OBJ_EVENT_GFX_") ? { gfx: parts[0] } : { tiles: parts.map((part) => labels["SecretBase_" + /DECOR_TILE\((\w+)\)/.exec(part)![1]!]!) }),
      ...(icon ? { icon: await area.write("icons/" + id.replace("DECOR_", "").toLowerCase() + ".png", renderSprite(icon)) } : {}),
    });
  }
  const used = Object.fromEntries(Object.entries(labels).filter(([name]) => name.startsWith("SecretBase_")).map(([name, id]) => [name.replace("SecretBase_", ""), id]));
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "secret-base.json"), JSON.stringify({ tiles, labels: used, maps, entrances, decorations, texts }) + "\n");
  console.log("Hoenn/secret-base: " + Object.keys(tiles).length + " blocos, " + Object.keys(maps).length + " bases, " + decorations.length + " decorações, " + area.writer.files.length + " imagens");
}

/** DECOR_* na ordem do jogo, seja enum ou #define. */
function gfxOrder(source: string): Record<string, number> {
  const values = Object.keys(enumValues(source)).length ? enumValues(source) : Object.fromEntries([...source.matchAll(/#define\s+(DECOR_\w+)\s+(\d+)/g)].map(([, name, value]) => [name!, Number(value)]));
  return Object.fromEntries(Object.entries(values).filter(([name]) => name.startsWith("DECOR_")).sort((a, b) => a[1] - b[1]));
}

/** "POKéMON DESK" -> "Pokémon Desk", "C LOW NOTE MAT" -> "C Low Note Mat" (GLOSSARY.md: itens em inglês, sem CAIXA ALTA). */
const properName = (name: string) => name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()).replace(/\bTv\b/, "TV");
