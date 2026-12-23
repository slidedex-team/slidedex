import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MAROGHOST_DEX, type BelialData, type BelialMap } from "../../../src/domain/belial.js";
import type { SpeciesData } from "../../../src/domain/gamedata.js";
import { spriteRelativePath } from "../../../src/domain/sprites.js";
import type { TrainerMonData } from "../../../src/domain/trainers/types.js";
import { encodeGif } from "../../../src/modules/battle-anim/gif.js";
import { createImage, type RgbaImage } from "../../../src/modules/battle-render/image.js";
import { paths } from "../../../src/shared/paths.js";
import { AssetWriter } from "../battle/assetWriter.js";

/**
 * O Collector Belial e a passagem escondida de Lavender Town, da ROM hack "Satanic Lavender Town" (7G06, 2012), que é um
 * FireRed (BPRE, revisão 0) com os símbolos do pokefirered.sym nos mesmos endereços. A ROM não fica no repositório:
 *   BELIAL_ROM=<arquivo.gba> npx tsx tools/scraper/cli.ts belial
 */
const ROM_MD5 = "8f3dc0ebcfed14536ea0a05bec8d48d7";

const SPECIES_SLOT = 252;
const TRAINER_SLOT = 131;
const LAVENDER = { group: 3, map: 4 };
const CAVE = { group: 3, map: 66 };
/** Os índices internos da equipe -> a Pokédex nacional (o 252 é o Maroghost). */
const TEAM_DEX: Record<number, number> = { 229: 229, 244: 244, 252: MAROGHOST_DEX, 94: 94, 6: 6, 150: 150 };
/** gTypesInfo / TYPE_*. */
const TYPES: Record<number, string> = { 7: "ghost", 17: "dark" };

/** encodeGif conta em quadros do GBA. */
const pause = (ms: number) => Math.round(ms / (1000 / 60));

export async function scrapeBelial(symbolsFile = process.env.BELIAL_SYM): Promise<void> {
  const romFile = process.env.BELIAL_ROM;
  if (!romFile || !symbolsFile) throw new Error("Informe a ROM em BELIAL_ROM e o pokefirered.sym em BELIAL_SYM.");
  const rom = await readFile(romFile);
  const md5 = createHash("md5").update(rom).digest("hex");
  if (md5 !== ROM_MD5) throw new Error("A ROM não é a Satanic Lavender Town conhecida (md5 " + md5 + ").");
  const symbols = new Map<string, number>();
  for (const line of (await readFile(symbolsFile, "utf8")).split(/\r?\n/)) {
    const [address, , , name] = line.trim().split(/\s+/);
    if (address?.startsWith("08") && name) symbols.set(name, parseInt(address, 16) - 0x8000000);
  }
  const at = (name: string) => {
    const offset = symbols.get(name);
    if (offset === undefined) throw new Error("Símbolo não achado: " + name);
    return offset;
  };
  const u8 = (offset: number) => rom.readUInt8(offset);
  const u16 = (offset: number) => rom.readUInt16LE(offset);
  const u32 = (offset: number) => rom.readUInt32LE(offset);
  const pointer = (offset: number) => u32(offset) - 0x8000000;

  const lz77 = (offset: number): Uint8Array => {
    if (u8(offset) !== 0x10) throw new Error("Sem LZ77 em 0x" + offset.toString(16));
    const out = new Uint8Array(u32(offset) >>> 8);
    let source = offset + 4;
    let done = 0;
    while (done < out.length) {
      const flags = u8(source++);
      for (let bit = 0x80; bit && done < out.length; bit >>= 1) {
        if (!(flags & bit)) {
          out[done++] = u8(source++);
          continue;
        }
        const pair = (u8(source) << 8) | u8(source + 1);
        source += 2;
        for (let i = (pair >> 12) + 3; i && done < out.length; i--, done++) out[done] = out[done - (pair & 0xfff) - 1]!;
      }
    }
    return out;
  };
  type Rgb = [number, number, number];
  const colors = (raw: Uint8Array): Rgb[] =>
    Array.from({ length: raw.length >> 1 }, (_, i) => {
      const value = raw[2 * i]! | (raw[2 * i + 1]! << 8);
      // a mesma conta dos .pal do decomp (5 bits -> 8 bits)
      return [0, 5, 10].map((shift) => { const c = (value >> shift) & 31; return Math.floor((c * 255) / 31); }) as Rgb;
    });
  const tilePixels = (raw: Uint8Array, tile: number) => Array.from({ length: 64 }, (_, i) => { const byte = raw[tile * 32 + (i >> 1)] ?? 0; return i & 1 ? byte >> 4 : byte & 15; });

  const picture = (data: Uint8Array, palette: Rgb[]): RgbaImage => {
    const image = createImage(64, 64);
    for (let tile = 0; tile < 64; tile++) {
      tilePixels(data, tile).forEach((index, i) => {
        if (!index) return;
        const x = (tile % 8) * 8 + (i % 8);
        const y = (tile >> 3) * 8 + (i >> 3);
        image.data.set([...palette[index]!, 255], (y * 64 + x) * 4);
      });
    }
    return image;
  };

  // --- mapas ---
  const tileset = (header: number) => ({
    tiles: u8(header) ? lz77(pointer(header + 4)) : rom.subarray(pointer(header + 4), pointer(header + 4) + 0x5000),
    palettes: Array.from({ length: 16 }, (_, i) => colors(rom.subarray(pointer(header + 8) + i * 32, pointer(header + 8) + i * 32 + 32))),
    metatiles: pointer(header + 12),
    attributes: pointer(header + 20),
  });
  const headerOf = ({ group, map }: { group: number; map: number }) => pointer(pointer(at("gMapGroups") + group * 4) + map * 4);
  const layoutOf = (header: number) => {
    const layout = pointer(header);
    const sets = [tileset(pointer(layout + 16)), tileset(pointer(layout + 20))] as const;
    const draw = (blocks: number[], blocksWide: number) => {
      const below = createImage(blocksWide * 16, (blocks.length / blocksWide) * 16);
      const above = createImage(below.width, below.height);
      const backdrop = sets[0].palettes[0]![0]!;
      for (let i = 0; i < below.width * below.height; i++) below.data.set([...backdrop, 255], i * 4);
      const cells = blocks.map((raw, position) => {
        const metatile = raw & 0x3ff;
        const [set, local] = metatile < 640 ? [sets[0], metatile] : [sets[1], metatile - 640];
        const attributes = u32(set.attributes + local * 4);
        for (let layer = 0; layer < 2; layer++) {
          const target = layer === 1 && ((attributes >>> 29) & 3) !== 1 ? above : below;
          for (let t = 0; t < 4; t++) {
            const entry = u16(set.metatiles + local * 16 + (layer * 4 + t) * 2);
            const tile = entry & 0x3ff;
            const palette = entry >> 12;
            const pixels = tilePixels(tile < 640 ? sets[0].tiles : sets[1].tiles, tile < 640 ? tile : tile - 640);
            const table = palette < 7 ? sets[0].palettes[palette]! : sets[1].palettes[palette]!;
            pixels.forEach((_, i) => {
              const px = entry & 0x400 ? 7 - (i & 7) : i & 7;
              const py = entry & 0x800 ? 7 - (i >> 3) : i >> 3;
              const index = pixels[py * 8 + px]!;
              if (!index) return;
              const x = (position % blocksWide) * 16 + (t & 1) * 8 + (i & 7);
              const y = Math.floor(position / blocksWide) * 16 + (t >> 1) * 8 + (i >> 3);
              target.data.set([...table[index]!, 255], (y * target.width + x) * 4);
            });
          }
        }
        return (attributes & 0x1ff) | (((attributes >>> 24) & 7) << 9) | (((raw >> 10) & 3) << 12) | (((raw >> 12) & 15) << 14);
      });
      return { below, above, cells };
    };
    const width = u32(layout);
    const height = u32(layout + 4);
    const read = (offset: number, count: number) => Array.from({ length: count }, (_, i) => u16(offset + i * 2));
    return { width, height, draw, blocks: read(pointer(layout + 12), width * height), border: { width: u8(layout + 24), height: u8(layout + 25), blocks: read(pointer(layout + 8), u8(layout + 24) * u8(layout + 25)) } };
  };
  const eventsOf = (header: number) => {
    const events = pointer(header + 4);
    const warps = pointer(events + 8);
    const objects = pointer(events + 4);
    const signs = pointer(events + 16);
    return {
      warps: Array.from({ length: u8(events + 1) }, (_, i) => ({ x: u16(warps + i * 8), y: u16(warps + i * 8 + 2), elevation: u8(warps + i * 8 + 4) })),
      objects: Array.from({ length: u8(events) }, (_, i) => ({ x: u16(objects + i * 24 + 4), y: u16(objects + i * 24 + 6), elevation: u8(objects + i * 24 + 8), sight: u16(objects + i * 24 + 14) })),
      signs: Array.from({ length: u8(events + 3) }, (_, i) => ({ x: u16(signs + i * 12), y: u16(signs + i * 12 + 2) })),
    };
  };

  const overworld = new AssetWriter(path.join(paths.assets, "overworld"));
  const mapOf = async (place: { group: number; map: number }, name: string): Promise<BelialMap & { events: ReturnType<typeof eventsOf>; layout: ReturnType<typeof layoutOf>; flags: number; cycling: boolean }> => {
    const header = headerOf(place);
    const layout = layoutOf(header);
    const drawn = layout.draw(layout.blocks, layout.width);
    const border = layout.draw(layout.border.blocks, layout.border.width);
    return {
      width: layout.width,
      height: layout.height,
      below: await overworld.write("maps/" + name + "-below.png", drawn.below),
      above: await overworld.write("maps/" + name + "-above.png", drawn.above),
      border: { width: layout.border.width, height: layout.border.height, below: await overworld.write("maps/" + name + "-border-below.png", border.below), above: await overworld.write("maps/" + name + "-border-above.png", border.above) },
      cells: drawn.cells,
      events: eventsOf(header),
      layout,
      cycling: u8(header + 24) === 1,
      flags: u8(header + 25),
    };
  };
  const lavender = await mapOf(LAVENDER, "Belial_LavenderTown");
  const cave = await mapOf(CAVE, "Belial_Cave");
  // a pedra que fecha o caminho e a parede que o esconde
  const passage = { x: 22, y: 13 };
  const wallBlock = lavender.layout.blocks[passage.y * lavender.width + passage.x]!;
  const metatile = async (name: string, block: number) => {
    const drawn = lavender.layout.draw([block], 1);
    return { below: await overworld.write("maps/Belial_LavenderTown-mt-" + name + "-below.png", drawn.below), above: await overworld.write("maps/Belial_LavenderTown-mt-" + name + "-above.png", drawn.above), cell: drawn.cells[0]! };
  };

  // --- Maroghost ---
  const base = (JSON.parse(await readFile(path.join(paths.gen3Data, "species.json"), "utf8")) as SpeciesData[]).find((entry) => entry.dex === 105)!;
  const info = at("gSpeciesInfo") + SPECIES_SLOT * 28;
  const evs = u16(info + 10);
  const ev = (index: number) => (evs >> (index * 2)) & 3;
  const species: SpeciesData = {
    ...base,
    dex: MAROGHOST_DEX,
    gen3Index: SPECIES_SLOT,
    name: "maroghost",
    displayName: "Maroghost",
    types: [...new Set([TYPES[u8(info + 6)]!, TYPES[u8(info + 7)]!])] as SpeciesData["types"],
    baseStats: { hp: u8(info), attack: u8(info + 1), defense: u8(info + 2), speed: u8(info + 3), spAttack: u8(info + 4), spDefense: u8(info + 5) },
    evYield: { hp: ev(0), attack: ev(1), defense: ev(2), speed: ev(3), spAttack: ev(4), spDefense: ev(5) },
    // ABILITY_WATER_ABSORB nas duas posições
    abilities: ["water-absorb"],
    catchRate: u8(info + 8),
    expYield: u8(info + 9),
    // MON_FEMALE
    genderRate: 8,
    genderThreshold: u8(info + 16),
    baseFriendship: u8(info + 18),
    evolvesFrom: null,
    forms: [],
    flavorText: {},
  };
  const sprites = new AssetWriter(paths.root);
  const palette = colors(lz77(pointer(at("gMonPaletteTable") + SPECIES_SLOT * 8)));
  const spriteOf = async (table: string, facing: "front" | "back") => {
    const image = picture(lz77(pointer(at(table) + SPECIES_SLOT * 8)), palette);
    for (const stem of [facing, facing + "-shiny"]) await sprites.write(path.relative(paths.root, paths.resolve(spriteRelativePath("maroghost", "default", "firered-leafgreen", stem as "front"))), image);
    return image;
  };
  await spriteOf("gMonFrontPicTable", "front");
  await spriteOf("gMonBackPicTable", "back");

  // --- Belial ---
  const trainerAt = at("gTrainers") + TRAINER_SLOT * 40;
  const pic = u8(trainerAt + 3);
  const front = picture(lz77(pointer(at("gTrainerFrontPicTable") + pic * 8)), colors(lz77(pointer(at("gTrainerFrontPicPaletteTable") + pic * 8))));
  const battle = new AssetWriter(path.join(paths.assets, "battle", "firered-leafgreen"));
  const partyAt = pointer(trainerAt + 36);
  const moves = JSON.parse(await readFile(path.join(paths.gen3Data, "moves.json"), "utf8")) as { name: string }[];
  const all = JSON.parse(await readFile(path.join(paths.gen3Data, "species.json"), "utf8")) as SpeciesData[];
  const bytes = (offset: number, max: number) => {
    let sum = 0;
    for (let i = 0; i < max && u8(offset + i) !== 0xff; i++) sum += u8(offset + i);
    return sum;
  };
  const party: TrainerMonData[] = Array.from({ length: u8(trainerAt + 32) }, (_, i) => {
    const mon = partyAt + i * 16;
    const index = u16(mon + 4);
    const dex = TEAM_DEX[index]!;
    return {
      species: dex,
      speciesConstant: dex === MAROGHOST_DEX ? "SPECIES_OLD_UNOWN_B" : "SPECIES_" + all.find((entry) => entry.dex === dex)!.name.toUpperCase(),
      speciesName: dex === MAROGHOST_DEX ? "maroghost" : all.find((entry) => entry.dex === dex)!.name,
      speciesNameHash: bytes(at("gSpeciesNames") + index * 11, 11),
      level: u16(mon + 2),
      iv: u16(mon) & 0xff,
      heldItem: "leftovers",
      moves: Array.from({ length: 4 }, (_, slot) => moves[u16(mon + 8 + slot * 2) - 1]!.name),
    };
  });

  // --- a cena de quem perde: o rosto dele no escuro, piscando em vermelho e chegando perto ---
  const scene = (zoom: number, light: number, shake = 0): RgbaImage => {
    const image = createImage(240, 160);
    for (let i = 0; i < 240 * 160; i++) image.data.set([0, 0, 0, 255], i * 4);
    if (light <= 0) return image;
    for (let y = 0; y < 160; y++) {
      for (let x = 0; x < 240; x++) {
        const sx = Math.floor((x - 120 - shake) / zoom + 32);
        const sy = Math.floor((y - 80) / zoom + (zoom > 3 ? 14 : 32));
        if (sx < 0 || sy < 0 || sx > 63 || sy > 63) continue;
        const from = (sy * 64 + sx) * 4;
        if (!front.data[from + 3]) continue;
        const gray = (front.data[from]! * 3 + front.data[from + 1]! * 6 + front.data[from + 2]!) / 10;
        image.data.set([Math.min(255, gray * 1.25 * light), gray * 0.16 * light, gray * 0.14 * light, 255], (y * 240 + x) * 4);
      }
    }
    return image;
  };
  const steps: [RgbaImage, number][] = [
    [scene(2, 0), 900], [scene(2, 0.25), 120], [scene(2, 0), 380], [scene(2, 0.45), 100], [scene(2, 0), 260],
    [scene(2, 0.6), 700], [scene(2, 0), 150], [scene(3, 0.8), 90], [scene(3, 0), 90],
    ...[3, -4, 5, -3, 4, -5, 2, -2].map((shake): [RgbaImage, number] => [scene(6, 1, shake), 60]),
    [scene(6, 1), 1500],
  ];
  const last = steps.at(-1)![0];
  const gif = await encodeGif(steps.map(([image]) => image), steps.map(([, ms]) => pause(ms)), 3, 1);

  const data: BelialData = {
    credit: "Satanic Lavender Town, de 7G06 (2012)",
    lavender: { ...strip(lavender), warp: lavender.events.warps[6]!, passage, wall: await metatile("wall", wallBlock & 0x3ff), rocks: await metatile("rocks", ROCKS_METATILE) },
    cave: {
      ...strip(cave),
      entrance: cave.events.warps[0]!,
      exit: cave.events.warps[1]!,
      belial: cave.events.objects[0]!,
      sign: cave.events.signs[0]!,
      allowCycling: cave.cycling,
      allowEscaping: (cave.flags & 1) !== 0,
      allowRunning: (cave.flags & 2) !== 0,
    },
    species,
    picCoords: { front: u8(at("gMonFrontPicCoords") + SPECIES_SLOT * 4 + 1), back: u8(at("gMonBackPicCoords") + SPECIES_SLOT * 4 + 1), elevation: u8(at("gEnemyMonElevation") + SPECIES_SLOT) },
    front: { file: await battle.write("trainers/front/collector-belial.png", front), size: 8, yOffset: u8(at("gTrainerFrontPicCoords") + pic * 4 + 1) },
    scene: { gif: await battle.writeRaw("belial/cena.gif", gif), png: await battle.write("belial/cena.png", last), ms: steps.reduce((sum, [, ms]) => sum + ms, 0) },
    trainer: { nameHash: bytes(trainerAt + 4, 12), party },
  };
  const file = path.join(paths.generatedData, "belial.json");
  await writeFile(file, JSON.stringify(data) + "\n");
  console.log("Belial: Lavender " + lavender.width + "x" + lavender.height + ", caverna " + cave.width + "x" + cave.height + ", " + party.length + " Pokémon -> " + path.relative(paths.root, file));
}

/** A pedra do tileset General. */
const ROCKS_METATILE = Number(process.env.BELIAL_ROCKS ?? 0x0b7);

function strip(map: BelialMap): BelialMap {
  const { width, height, below, above, border, cells } = map;
  return { width, height, below, above, border, cells };
}
