import { composite, fillBackdrop, layer, renderSprite, type HoennArea, type Palette, type RgbaImage } from "./kit.js";
import { arrayBody, parseList, parseStruct, splitTopLevel } from "../decomp/cparse.js";

/** A Battle Pyramid (battle_pyramid.c e battle_pyramid_bag.c): as tabelas dos andares e a arte deles. */

/** O que a Battle Pyramid lê dos headers: o número das constantes, os itens e as espécies. */
interface PyramidReader {
  num(constant: string): number;
  item(constant: string | undefined): string | null;
  species(constant: string): { dex: number };
}

interface WildHeader {
  land_mons: { encounter_rate: number; mons: { species: string }[] };
}

export function pyramidTables(raw: string, reader: PyramidReader, headers: WildHeader[]) {
  const source = raw.replace(/\/\/.*$/gm, "");
  const rows = (name: string) => splitTopLevel(arrayBody(source, name)).map((row) => parseList(row));
  const numbers = (name: string) => splitTopLevel(arrayBody(source, name)).map((value) => reader.num(value));
  const pickup = (name: string) => rows(name).map((round) => round.map((item) => reader.item(item)!));
  const names = (name: string) => splitTopLevel(arrayBody(source, name));
  return {
    templates: splitTopLevel(arrayBody(source, "sPyramidFloorTemplates")).map((entry) => {
      const template = parseStruct(entry);
      return {
        items: reader.num(template.numItems!),
        trainers: reader.num(template.numTrainers!),
        itemPositions: reader.num(template.itemPositions!),
        trainerPositions: reader.num(template.trainerPositions!),
        run: reader.num(template.runMultiplier!),
        squares: parseList(template.layoutOffsets!).map(Number),
      };
    }),
    options: rows("sPyramidFloorTemplateOptions").map((row) => row.map(Number)),
    optionOffsets: numbers("sFloorTemplateOffsets"),
    bordered: rows("sBorderedSquareIds").map((row) => row.map(Number).filter((square) => square >= 0)),
    pickup: [pickup("sPickupItemsLvl50"), pickup("sPickupItemsLvlOpen")],
    pickupSlots: rows("sPickupItemSlots").map((row) => row.map(Number)),
    pickupOffsets: numbers("sPickupItemOffsets"),
    pickupChances: numbers("sPickupPercentages"),
    textGroups: Object.fromEntries(rows("sTrainerTextGroups").map(([facilityClass, group]) => [facilityClass!, Number(group)])),
    hints: numbers("sHintTextTypes"),
    hintTexts: names("sPostBattleTexts").map((group) => names(group).map((kind) => names(kind))),
    wildRates: headers.map((header) => header.land_mons.encounter_rate),
    // a espécie da tabela é só o número do Pokémon da rodada (GenerateBattlePyramidWildMon)
    wildSlots: headers.map((header) => header.land_mons.mons.map(({ species }) => reader.species(species).dex - 1)),
  };
}

const SQUARES = 16;
const SIDE = 8;
const FLOORS = 7;
const IN_PRIMARY = 512;
const PALS_IN_PRIMARY = 6;
const FLOOR_PALETTE = 6;

/** Cada andar tem as cores dele (gBattlePyramidFloor_Pal): os 16 pedaços lado a lado e, no fim, o bloco que cobre a saída dos outros. */
async function pyramidFloors(area: HoennArea): Promise<void> {
  const folder = "data/tilesets/";
  const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);
  const load = async (dir: string) => ({
    tiles: await area.tiles(folder + dir + "/tiles.png"),
    palettes: await Promise.all(Array.from({ length: 16 }, async (_, n) => (await area.pal(folder + dir + "/palettes/" + String(n).padStart(2, "0") + ".pal"))[0]!)),
    metatiles: view(await area.bin(folder + dir + "/metatiles.bin")),
    attributes: view(await area.bin(folder + dir + "/metatile_attributes.bin")),
  });
  const primary = await load("primary/building");
  const secondary = await load("secondary/battle_pyramid");
  const colors = await area.pal("graphics/battle_frontier/pyramid_floor.pal");
  const floorTile = Number(/METATILE_BattlePyramid_Floor\s+(0x[0-9A-Fa-f]+)/.exec(await area.text("include/constants/metatile_labels.h"))![1]);
  const maps = await Promise.all(Array.from({ length: SQUARES }, async (_, n) => view(await area.bin("data/layouts/BattlePyramidSquare" + String(n + 1).padStart(2, "0") + "/map.bin"))));

  const paint = (below: RgbaImage, above: RgbaImage, id: number, left: number, top: number, palettes: (slot: number) => Palette) => {
    const set = id < IN_PRIMARY ? primary : secondary;
    const local = id % IN_PRIMARY;
    const covered = set.attributes.getUint16(local * 2, true) >> 12 === 1;
    for (let t = 0; t < 8; t++) {
      const entry = set.metatiles.getUint16(local * 16 + t * 2, true);
      const tile = entry & 0x3ff;
      const pixels = tile < IN_PRIMARY ? primary.tiles[tile] : secondary.tiles[tile - IN_PRIMARY];
      if (!pixels) continue;
      const target = t >= 4 && !covered ? above : below;
      for (let i = 0; i < 64; i++) {
        const [x, y] = [i & 7, i >> 3];
        const index = pixels[(entry & 0x800 ? 7 - y : y) * 8 + (entry & 0x400 ? 7 - x : x)]!;
        if (index) target.data.set([...palettes(entry >> 12)[index]!, 255], ((top + ((t & 3) >> 1) * 8 + y) * target.width + left + (t & 1) * 8 + x) * 4);
      }
    }
  };
  for (let floor = 0; floor < FLOORS; floor++) {
    const palettes = (slot: number) => (slot === FLOOR_PALETTE ? colors[floor]! : (slot < PALS_IN_PRIMARY ? primary : secondary).palettes[slot]!);
    const blank = (): RgbaImage => ({ width: (SQUARES * SIDE + 1) * 16, height: SIDE * 16, data: new Uint8Array((SQUARES * SIDE + 1) * 16 * SIDE * 16 * 4) });
    const below = fillBackdrop(blank(), primary.palettes[0]![0]!);
    const above = blank();
    maps.forEach((blocks, square) => {
      for (let i = 0; i < SIDE * SIDE; i++) paint(below, above, blocks.getUint16(i * 2, true) & 0x3ff, (square * SIDE + (i % SIDE)) * 16, Math.floor(i / SIDE) * 16, palettes);
    });
    paint(below, above, floorTile, SQUARES * SIDE * 16, 0, palettes);
    await area.write("pyramid-floor-" + floor + "-below.png", below);
    await area.write("pyramid-floor-" + floor + "-above.png", above);
  }
}

/** battle_pyramid_bag.c: o fundo e a bolsa, que muda de cor com o nível do desafio (LoadPyramidBagPalette). */
export async function pyramidScreens(area: HoennArea): Promise<void> {
  await pyramidFloors(area);
  const colors = await area.pal("graphics/bag/menu_pyramid.pal");
  await area.write("pyramid-bag.png", fillBackdrop(layer(await area.tiles("graphics/bag/menu.png"), await area.bin("graphics/bag/menu_pyramid.bin"), colors), colors[0]![0]!));
  const bag = await area.png("graphics/bag/bag_pyramid.png");
  const palettes = await area.pal("graphics/bag/bag_pyramid.pal");
  for (const [level, name] of ["50", "open"].entries()) await area.write("pyramid-bag-" + name + ".png", renderSprite(bag, palettes[level]!));
  await area.write("pyramid-swap-line.png", renderSprite(await area.png("graphics/interface/swap_line.png")));
}
