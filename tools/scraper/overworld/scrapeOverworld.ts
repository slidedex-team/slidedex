import { createHash } from "node:crypto";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { DecompSource } from "../decomp/source.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { AssetWriter } from "../battle/assetWriter.js";
import { compileCampaignScripts, writeCampaignScripts } from "./scripts.js";
import { decodeIndexedPng, parseJascPalette, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";

/**
 * Mapas da campanha: Kanto, as Sevii Islands (com o 2º andar dos Centros, o Cable Club) e as ilhas dos bilhetes
 * (Navel Rock e Birth Island, que a versão de Switch abre depois do Hall of Fame), menos as salas de link e as casas sem uso.
 */
export async function campaignMaps(source: DecompSource): Promise<string[]> {
  const groups = JSON.parse(await source.read("data/maps/map_groups.json")) as Record<string, string[]> & { group_order: string[] };
  const names: string[] = [];
  for (const group of groups.group_order) {
    for (const name of groups[group] ?? []) {
      // salas de link: Union Room, Trade Center e os Colosseums (o Record Corner não existe no FRLG: o script é um nop)
      if (group === "gMapGroup_Link" && name === "RecordCorner") continue;
      // SaffronCity_Connection: a Saffron murada que as rotas 5 a 8 mostram na divisa (só cenário)
      if (/Unused|SaffronCity_Connection/.test(name)) continue;
      names.push(name);
    }
  }
  return names;
}

/** Gráficos de personagem que o bot desenha além dos NPCs dos mapas (o jogador). */
const FIELD_SCRIPT_ROOTS = [
  "EventScript_EggHatch",
  "SafariZone_EventScript_TimesUp",
  "SafariZone_EventScript_OutOfBalls",
  "SafariZone_EventScript_OutOfBallsMidBattle",
  "SafariZone_EventScript_RetirePrompt",
  // overworld.c nas salas de link: sair pela porta (CreateConfirmLeaveTradeRoomPrompt), todos saindo
  // (KeyInterCB_WaitForPlayersToExit) e falar com o outro jogador (TryInteractWithPlayer)
  "TradeCenter_ConfirmLeaveRoom",
  "CableClub_EventScript_DoLinkRoomExit",
  "CableClub_EventScript_ReadTrainerCard",
  "CableClub_EventScript_ReadTrainerCardColored",
  "CableClub_EventScript_TooBusyToNotice",
];

const EXTRA_GRAPHICS = [
  "OBJ_EVENT_GFX_RED_NORMAL",
  "OBJ_EVENT_GFX_GREEN_NORMAL",
  "OBJ_EVENT_GFX_OLD_MAN_LYING_DOWN",
  "OBJ_EVENT_GFX_RED_SURF",
  "OBJ_EVENT_GFX_GREEN_SURF",
  "OBJ_EVENT_GFX_RED_BIKE",
  "OBJ_EVENT_GFX_GREEN_BIKE",
  "OBJ_EVENT_GFX_PUSHABLE_BOULDER",
  "OBJ_EVENT_GFX_ROCK_SMASH_ROCK",
  // o Poké Dude da Teachy TV
  "OBJ_EVENT_GFX_TEACHY_TV_HOST",
  // o Deoxys da Birth Island (OBJ_EVENT_GFX_VAR_0, que o script do mapa troca)
  "OBJ_EVENT_GFX_DEOXYS_N",
  // ícones dos fatos do Fame Checker (sFameCheckerArrayNpcGraphicsIds) que não aparecem como NPC nos mapas
  "OBJ_EVENT_GFX_SIGN",
  "OBJ_EVENT_GFX_GYM_SIGN",
];

// include/fieldmap.h
const NUM_TILES_IN_PRIMARY = 640;
const NUM_METATILES_IN_PRIMARY = 640;
const NUM_PALS_IN_PRIMARY = 7;

export interface OverworldObject {
  localId: string | null;
  gfx: string;
  x: number;
  y: number;
  elevation: number;
  movement: string;
  script: string;
  flag: string | null;
  trainerType: string;
  sight: string;
  /** movement_range_x/y: até quantos blocos do lugar de origem quem anda sozinho pode ir. */
  rangeX?: number;
  rangeY?: number;
}

export interface OverworldMap {
  id: string;
  name: string;
  type: string;
  mapsec: string;
  width: number;
  height: number;
  /** BG3+BG2: tudo o que fica atrás dos personagens */
  below: string;
  /** BG1: a parte de cima das camadas NORMAL/SPLIT, por cima dos personagens */
  above: string;
  /** Bloco de borda repetido fora do mapa (em metatiles). */
  border: { width: number; height: number; below: string; above: string; anim?: number[] };
  /** Os blocos animados (água, flores, areia na beira, fontes): x, y, variante e camada (0 de baixo, 1 de cima). */
  anim?: number[];
  connections: { map: string; offset: number; direction: "up" | "down" | "left" | "right" }[];
  warps: { x: number; y: number; elevation: number; dest: string; destWarp: number; landing?: true }[];
  objects: OverworldObject[];
  coords: { x: number; y: number; elevation: number; script: string; var: string; value: string }[];
  bgs: { type: string; x: number; y: number; script: string | null; item?: string; flag?: string; facing?: string; quantity?: number; underfoot?: boolean }[];
  /** map.json: precisa de Flash (Rock Tunnel), dá para andar de Bicycle, usar Escape Rope/Dig e correr. */
  requiresFlash?: boolean;
  /** map.json battle_scene (GetBattleTerrainByMapScene): o fundo da batalha do mapa ("gym", "indoor-1", "lorelei"…); sem ele, o do chão. */
  battleScene?: string;
  /** map.json weather: WEATHER_SHADE escurece o mapa (Viridian Forest, Pokémon Mansion) e WEATHER_FOG_HORIZONTAL põe a névoa (Pokémon Tower, Lost Cave). */
  weather?: "shade" | "fog";
  allowCycling?: boolean;
  allowEscaping?: boolean;
  allowRunning?: boolean;
  /**
   * Um número por bloco: comportamento (bits 0-8, MB_*), tipo de encontro (bits 9-11: 1 = mato, 2 = água),
   * colisão (bits 12-13) e elevação (bits 14-17).
   */
  cells: number[];
  encounters: OverworldEncounters | null;
  /** Blocos que os scripts trocam com setmetatile (as barreiras do Ginásio de Vermilion): imagens 16x16 e o bloco sem colisão. */
  metatiles?: Record<string, { below: string; above: string; cell: number }>;
  /** setmaplayoutindex: os blocos que mudam em cada layout alternativo. */
  layouts?: Record<string, { x: number; y: number; metatile: string; collision: number }[]>;
}

export interface OverworldEncounters {
  land?: { rate: number; mons: { min: number; max: number; species: string }[] };
  water?: { rate: number; mons: { min: number; max: number; species: string }[] };
  /** fishing_mons: 10 espaços (Old Rod 0-1, Good Rod 2-4, Super Rod 5-9). */
  fishing?: { rate: number; mons: { min: number; max: number; species: string }[] };
  /** rock_smash_mons: o que sai da pedra quebrada com Rock Smash. */
  rockSmash?: { rate: number; mons: { min: number; max: number; species: string }[] };
}

/** src/data/heal_locations.json: onde o Fly pousa (x, y no mapa) e o Centro (ou a casa) onde o jogador acorda. */
export interface OverworldHealLocation {
  id: string;
  map: string;
  x: number;
  y: number;
  respawnMap: string;
  respawnNpc: string;
}

export interface OverworldGraphics {
  file: string;
  width: number;
  height: number;
  frames: number;
}

/** Mapa vizinho só para a paisagem (ainda não jogável). */
export interface OverworldScenery {
  width: number;
  height: number;
  below: string;
  above: string;
  anim?: number[];
}

/**
 * src/tileset_anims.c: os blocos animados de cada tileset. A cada `period` quadros do GBA (com o contador em `phase`) o
 * jogo copia o próximo desenho da sequência por cima dos `count` tiles a partir de `start` na VRAM.
 */
export interface OverworldTileAnims {
  /** A imagem com cada quadro de cada variante (16x16), `columns` por linha. */
  atlas: string;
  columns: number;
  anims: { period: number; phase: number; length: number }[];
  /** Um bloco (metatile numa camada) com os quadros de todas as combinações das animações que ele usa. */
  variants: { anims: number[]; start: number }[];
}

const TILESET_ANIMS: Record<string, { dir: string; start: number; count: number; period: number; phase: number; sequence: number[] }[]> = {
  InitTilesetAnim_General: [
    { dir: "data/tilesets/primary/general/anim/sandwatersedge", start: 464, count: 18, period: 8, phase: 0, sequence: [0, 1, 2, 3, 4, 5, 6, 7] },
    { dir: "data/tilesets/primary/general/anim/water_current_landwatersedge", start: 416, count: 48, period: 16, phase: 1, sequence: [0, 1, 2, 3, 4, 5, 6, 7] },
    { dir: "data/tilesets/primary/general/anim/flower", start: 508, count: 4, period: 16, phase: 2, sequence: [0, 1, 2, 3, 4] },
  ],
  InitTilesetAnim_CeladonCity: [{ dir: "data/tilesets/secondary/celadon_city/anim/fountain", start: 744, count: 8, period: 12, phase: 0, sequence: [0, 1, 2, 3, 4] }],
  InitTilesetAnim_SilphCo: [{ dir: "data/tilesets/secondary/silph_co/anim/fountain", start: 976, count: 8, period: 10, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_MtEmber: [{ dir: "data/tilesets/secondary/mt_ember/anim/steam", start: 896, count: 8, period: 16, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_VermilionGym: [{ dir: "data/tilesets/secondary/vermilion_gym/anim/motorizeddoor", start: 880, count: 7, period: 2, phase: 0, sequence: [0, 1] }],
  InitTilesetAnim_CeladonGym: [{ dir: "data/tilesets/secondary/celadon_gym/anim/flowers", start: 739, count: 4, period: 16, phase: 0, sequence: [0, 1, 2, 1] }],
};
const ANIM_COLUMNS = 64;

export interface OverworldManifest {
  generatedAt: string;
  maps: Record<string, OverworldMap>;
  scenery: Record<string, OverworldScenery>;
  graphics: Record<string, OverworldGraphics>;
  behaviors: Record<string, number>;
  healLocations: OverworldHealLocation[];
  tileAnims: OverworldTileAnims;
}


export async function scrapeOverworld(): Promise<OverworldManifest> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const writer = new AssetWriter(path.join(paths.assets, "overworld"));
  const layouts: {
    id: string;
    width: number;
    height: number;
    border_width?: number;
    border_height?: number;
    primary_tileset: string;
    secondary_tileset: string;
    blockdata_filepath: string;
    border_filepath: string;
  }[] = JSON.parse(await source.read("data/layouts/layouts.json")).layouts;

  // src/data/tilesets/headers.h + graphics.h + metatiles.h: gTileset_X -> arquivos
  const headers = await source.read("src/data/tilesets/headers.h");
  const graphics = (await source.read("src/data/tilesets/graphics.h")) + (await source.read("src/graphics.c"));
  const metatiles = await source.read("src/data/tilesets/metatiles.h");
  const incbin = (text: string, symbol: string) => {
    const match = new RegExp(symbol + "\\[\\]\\s*=\\s*INCBIN_U(?:16|32)\\(\"([^\"]+)\"\\)").exec(text);
    if (!match) throw new Error("INCBIN não achado: " + symbol);
    return match[1]!;
  };
  const tilesetCache = new Map<string, Promise<{ tiles: Uint8Array[]; palettes: Palette[]; metatiles: Uint8Array; attributes: Uint8Array }>>();
  const tileset = (name: string) => {
    let cached = tilesetCache.get(name);
    if (!cached) {
      cached = (async () => {
        const body = new RegExp("const struct Tileset " + name + " =\\s*\\{([\\s\\S]*?)\\};").exec(headers)?.[1];
        if (!body) throw new Error("Tileset não achado: " + name);
        const field = (key: string) => new RegExp("\\." + key + " = (\\w+)").exec(body)![1]!;
        const tilesFile = incbin(graphics, field("tiles")).replace(/\.4bpp(\.lz)?$/, ".png");
        const paletteBlock = new RegExp(field("palettes") + "\\[\\]\\[16\\]\\s*=\\s*\\{([\\s\\S]*?)\\};").exec(graphics)![1]!;
        const paletteFiles = [...paletteBlock.matchAll(/"([^"]+)\.gbapal"/g)].map((m) => m[1] + ".pal");
        const palettes = await Promise.all(paletteFiles.map(async (file) => parseJascPalette(await source.read(file))[0]!));
        return {
          tiles: sliceTiles(decodeIndexedPng(await source.readBinary(tilesFile))),
          palettes,
          metatiles: await source.readBinary(incbin(metatiles, field("metatiles"))),
          attributes: await source.readBinary(incbin(metatiles, field("metatileAttributes"))),
        };
      })();
      tilesetCache.set(name, cached);
    }
    return cached;
  };

  // as animações de cada tileset (o .callback do header) com os desenhos de cada quadro, e as variantes já desenhadas
  const animDefs: { period: number; phase: number; length: number; start: number; count: number; frames: Uint8Array[][]; sequence: number[] }[] = [];
  const animsByTileset = new Map<string, Promise<number[]>>();
  const animsOf = (name: string) => {
    let cached = animsByTileset.get(name);
    if (!cached) {
      cached = (async () => {
        const body = new RegExp("const struct Tileset " + name + " =\\s*\\{([\\s\\S]*?)\\};").exec(headers)?.[1] ?? "";
        const callback = /\.callback = (\w+)/.exec(body)?.[1] ?? "NULL";
        const ids: number[] = [];
        for (const def of TILESET_ANIMS[callback] ?? []) {
          const files = [...new Set(def.sequence)].sort((a, b) => a - b);
          const tiles = new Map<number, Uint8Array[]>();
          for (const file of files) tiles.set(file, sliceTiles(decodeIndexedPng(await source.readBinary(def.dir + "/" + file + ".png"))));
          ids.push(animDefs.push({ period: def.period, phase: def.phase, length: def.sequence.length, start: def.start, count: def.count, sequence: def.sequence, frames: def.sequence.map((file) => tiles.get(file)!) }) - 1);
        }
        return ids;
      })();
      animsByTileset.set(name, cached);
    }
    return cached;
  };
  const variants: { anims: number[]; start: number }[] = [];
  const variantIds = new Map<string, number>();
  const variantByPixels = new Map<string, number>();
  const atlasFrames: RgbaImage[] = [];

  const wild = JSON.parse(await source.read("src/data/wild_encounters.json"));
  const encounterGroup = wild.wild_encounter_groups.find((group: { label: string }) => group.label === "gWildMonHeaders");
  const encountersOf = (mapId: string): OverworldEncounters | null => {
    const entry = encounterGroup.encounters.find((e: { map: string; base_label: string }) => e.map === mapId && /FireRed/.test(e.base_label));
    if (!entry) return null;
    const pick = (block: { encounter_rate: number; mons: { min_level: number; max_level: number; species: string }[] } | undefined) =>
      block ? { rate: block.encounter_rate, mons: block.mons.map((mon) => ({ min: mon.min_level, max: mon.max_level, species: mon.species })) } : undefined;
    const result: OverworldEncounters = {};
    const land = pick(entry.land_mons);
    const water = pick(entry.water_mons);
    const fishing = pick(entry.fishing_mons);
    const rockSmash = pick(entry.rock_smash_mons);
    if (land) result.land = land;
    if (water) result.water = water;
    if (fishing) result.fishing = fishing;
    if (rockSmash) result.rockSmash = rockSmash;
    return result;
  };

  /** Desenha uma grade de metatiles (o mapa ou o bloco de borda) nas camadas de baixo e de cima. */
  const drawLayout = async (layout: (typeof layouts)[number], file: string | Uint8Array, blocksWide: number, blocksHigh: number) => {
    const primary = await tileset(layout.primary_tileset);
    const secondary = await tileset(layout.secondary_tileset);
    const blocks = typeof file === "string" ? await source.readBinary(file) : file;
    const blockView = new DataView(blocks.buffer, blocks.byteOffset, blocks.byteLength);
    const width = blocksWide * 16;
    const height = blocksHigh * 16;
    const below: RgbaImage = { width, height, data: new Uint8Array(width * height * 4) };
    const above: RgbaImage = { width, height, data: new Uint8Array(width * height * 4) };
    const backdrop = primary.palettes[0]![0]!;
    for (let i = 0; i < width * height; i++) below.data.set([backdrop[0], backdrop[1], backdrop[2], 255], i * 4);
    const palette = (n: number) => (n < NUM_PALS_IN_PRIMARY ? primary.palettes[n] : secondary.palettes[n]);
    const tile = (n: number) => (n < NUM_TILES_IN_PRIMARY ? primary.tiles[n] : secondary.tiles[n - NUM_TILES_IN_PRIMARY]);
    const cells: number[] = [];
    const anim: number[] = [];
    const animIds = [...(await animsOf(layout.primary_tileset)), ...(await animsOf(layout.secondary_tileset))];
    const drawTile = (target: RgbaImage, entry: number, ox: number, oy: number, pixels = tile(entry & 0x3ff)) => {
      const colors = palette(entry >> 12);
      if (!pixels || !colors) return;
      const hflip = (entry & 0x400) !== 0;
      const vflip = (entry & 0x800) !== 0;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const index = pixels[(vflip ? 7 - y : y) * 8 + (hflip ? 7 - x : x)]!;
          if (index === 0) continue;
          const color = colors[index]!;
          target.data.set([color[0], color[1], color[2], 255], ((oy + y) * target.width + ox + x) * 4);
        }
      }
    };
    const animOfTile = (n: number) => animIds.find((id) => n >= animDefs[id]!.start && n < animDefs[id]!.start + animDefs[id]!.count);
    /** O bloco numa camada em cada combinação dos quadros das animações que ele usa (entries: tile | posição << 16). */
    const variantFor = (metatile: number, into: number, entries: number[], used: number[]) => {
      const key = layout.primary_tileset + "|" + layout.secondary_tileset + "|" + metatile + "|" + into;
      const known = variantIds.get(key);
      if (known !== undefined) return known;
      const start = atlasFrames.length;
      const total = used.reduce((product, id) => product * animDefs[id]!.length, 1);
      const hash = createHash("sha1").update(used.join(","));
      for (let combo = 0; combo < total; combo++) {
        const picture: RgbaImage = { width: 16, height: 16, data: new Uint8Array(16 * 16 * 4) };
        if (into === 0) for (let i = 0; i < 256; i++) picture.data.set([backdrop[0], backdrop[1], backdrop[2], 255], i * 4);
        let rest = combo;
        const frame = new Map<number, number>();
        for (const id of used) {
          frame.set(id, rest % animDefs[id]!.length);
          rest = Math.floor(rest / animDefs[id]!.length);
        }
        for (const packed of entries) {
          const entry = packed & 0xffff;
          const t = packed >> 16;
          const n = entry & 0x3ff;
          const id = animOfTile(n);
          const pixels = id === undefined ? tile(n) : animDefs[id]!.frames[frame.get(id)!]![n - animDefs[id]!.start];
          drawTile(picture, entry, (t & 1) * 8, (t >> 1) * 8, pixels);
        }
        atlasFrames.push(picture);
        hash.update(picture.data);
      }
      // a parte de cima parada e vazia não precisa ser desenhada
      if (into === 1 && !used.length && !atlasFrames[start]!.data.some((value, index) => index % 4 === 3 && value > 0)) {
        atlasFrames.length = start;
        variantIds.set(key, -1);
        return -1;
      }
      // o mesmo desenho em outro par de tilesets (a água do General em cada cidade) usa a mesma variante
      const digest = hash.digest("hex");
      const same = variantByPixels.get(digest);
      if (same !== undefined) {
        atlasFrames.length = start;
        variantIds.set(key, same);
        return same;
      }
      variantIds.set(key, variants.push({ anims: used, start }) - 1);
      variantByPixels.set(digest, variants.length - 1);
      return variants.length - 1;
    };
    for (let by = 0; by < blocksHigh; by++) {
      for (let bx = 0; bx < blocksWide; bx++) {
        const raw = blockView.getUint16((by * blocksWide + bx) * 2, true);
        const metatile = raw & 0x3ff;
        const set = metatile < NUM_METATILES_IN_PRIMARY ? primary : secondary;
        const local = metatile < NUM_METATILES_IN_PRIMARY ? metatile : metatile - NUM_METATILES_IN_PRIMARY;
        const view = new DataView(set.metatiles.buffer, set.metatiles.byteOffset, set.metatiles.byteLength);
        const attributes = new DataView(set.attributes.buffer, set.attributes.byteOffset, set.attributes.byteLength).getUint32(local * 4, true);
        const behavior = attributes & 0x1ff;
        const encounter = (attributes >> 24) & 0x7;
        const layer = (attributes >> 29) & 0x3;
        cells.push(behavior | (encounter << 9) | (((raw >> 10) & 0x3) << 12) | (((raw >> 12) & 0xf) << 14));
        // METATILE_LAYER_TYPE_NORMAL: de baixo no BG2, de cima no BG1; COVERED: BG3 e BG2; SPLIT: BG3 e BG1
        const entries: number[][] = [[], []];
        for (let layerIndex = 0; layerIndex < 2; layerIndex++) {
          const into = layerIndex === 1 && layer !== 1 ? 1 : 0;
          for (let t = 0; t < 4; t++) {
            const entry = view.getUint16(local * 16 + (layerIndex * 4 + t) * 2, true);
            drawTile(into ? above : below, entry, bx * 16 + (t & 1) * 8, by * 16 + (t >> 1) * 8);
            entries[into]!.push(entry | (t << 16));
          }
        }
        // um bloco animado vai inteiro (as duas camadas): o site desenha ele por cima do mapa parado, com as pessoas no meio
        const used = [0, 1].map((into) => animIds.filter((id) => entries[into]!.some((packed) => animOfTile(packed & 0x3ff) === id)));
        if (used[0]!.length || used[1]!.length) {
          for (const into of [0, 1]) {
            const variant = variantFor(metatile, into, entries[into]!, used[into]!);
            if (variant >= 0) anim.push(bx, by, variant, into);
          }
        }
      }
    }
    return { below, above, cells, anim };
  };
  const layoutOf = (json: { layout: string }) => {
    const layout = layouts.find((entry) => entry.id === json.layout);
    if (!layout) throw new Error("Layout não achado: " + json.layout);
    return layout;
  };
  /** Bloco de borda (border.bin): o que o GBA desenha fora do mapa, repetido. */
  const drawBorder = async (name: string, layout: (typeof layouts)[number]) => {
    const width = layout.border_width ?? 2;
    const height = layout.border_height ?? 2;
    const border = await drawLayout(layout, layout.border_filepath, width, height);
    return { width, height, below: await writer.write("maps/" + name + "-border-below.png", border.below), above: await writer.write("maps/" + name + "-border-above.png", border.above), ...(border.anim.length ? { anim: border.anim } : {}) };
  };

  const maps: Record<string, OverworldMap> = {};
  const usedGraphics = new Set<string>(EXTRA_GRAPHICS);
  const CAMPAIGN_MAPS = await campaignMaps(source);
  for (const name of CAMPAIGN_MAPS) {
    const json = JSON.parse(await source.read("data/maps/" + name + "/map.json"));
    const layout = layoutOf(json);
    const { below, above, cells, anim } = await drawLayout(layout, layout.blockdata_filepath, layout.width, layout.height);
    const objects: OverworldObject[] = (json.object_events ?? []).map((o: Record<string, string | number>) => ({
      localId: (o.local_id as string) ?? null,
      gfx: String(o.graphics_id),
      x: Number(o.x),
      y: Number(o.y),
      elevation: Number(o.elevation),
      movement: String(o.movement_type),
      script: String(o.script),
      flag: o.flag && o.flag !== "0" ? String(o.flag) : null,
      trainerType: String(o.trainer_type),
      sight: String(o.trainer_sight_or_berry_tree_id),
      ...(Number(o.movement_range_x) ? { rangeX: Number(o.movement_range_x) } : {}),
      ...(Number(o.movement_range_y) ? { rangeY: Number(o.movement_range_y) } : {}),
    }));
    for (const object of objects) usedGraphics.add(object.gfx);
    maps[json.id] = {
      id: json.id,
      name,
      type: json.map_type,
      mapsec: json.region_map_section,
      width: layout.width,
      height: layout.height,
      below: await writer.write("maps/" + name + "-below.png", below),
      above: await writer.write("maps/" + name + "-above.png", above),
      border: await drawBorder(name, layout),
      ...(anim.length ? { anim } : {}),
      connections: (json.connections ?? []).map((c: { map: string; offset: number; direction: string }) => ({ map: c.map, offset: c.offset, direction: c.direction })),
      warps: (json.warp_events ?? []).map((w: { x: number; y: number; elevation: number; dest_map: string; dest_warp_id: string | number }) => ({ x: w.x, y: w.y, elevation: w.elevation, dest: w.dest_map, destWarp: Number(w.dest_warp_id) })),
      objects,
      coords: (json.coord_events ?? []).map((c: { x: number; y: number; elevation: number; script: string; var: string; var_value: string }) => ({ x: c.x, y: c.y, elevation: c.elevation, script: c.script, var: c.var, value: String(c.var_value) })),
      bgs: (json.bg_events ?? []).map((b: Record<string, string | number>) => ({
        type: String(b.type),
        x: Number(b.x),
        y: Number(b.y),
        script: b.script ? String(b.script) : null,
        ...(b.item ? { item: String(b.item) } : {}),
        ...(b.flag ? { flag: String(b.flag) } : {}),
        ...(b.player_facing_dir ? { facing: String(b.player_facing_dir) } : {}),
        ...(b.type === "hidden_item" ? { quantity: Number(b.quantity ?? 1) || 1, underfoot: String(b.underfoot) === "true" } : {}),
      })),
      cells,
      encounters: encountersOf(json.id),
      ...(json.requires_flash ? { requiresFlash: true } : {}),
      ...(json.weather === "WEATHER_SHADE" ? { weather: "shade" as const } : json.weather === "WEATHER_FOG_HORIZONTAL" ? { weather: "fog" as const } : {}),
      ...(json.battle_scene && json.battle_scene !== "MAP_BATTLE_SCENE_NORMAL" ? { battleScene: String(json.battle_scene).replace(/^MAP_BATTLE_SCENE_/, "").toLowerCase().replace(/_/g, "-") } : {}),
      allowCycling: json.allow_cycling !== false,
      allowEscaping: json.allow_escaping === true,
      allowRunning: json.allow_running !== false,
    };
  }

  // Personagens: OBJ_EVENT_GFX_X -> gObjectEventGraphicsInfo_X -> sPicTable_X -> gObjectEventPic_Y -> png
  const pointers = await source.read("src/data/object_events/object_event_graphics_info_pointers.h");
  const infos = await source.read("src/data/object_events/object_event_graphics_info.h");
  const picTables = await source.read("src/data/object_events/object_event_pic_tables.h");
  const objectGraphics = await source.read("src/data/object_events/object_event_graphics.h");
  const movement = await source.read("src/event_object_movement.c");
  const paletteFiles = new Map<string, string>();
  for (const match of movement.matchAll(/\{(gObjectEventPal_\w+),\s*(OBJ_EVENT_PAL_TAG_\w+)\}/g)) {
    const file = new RegExp(match[1] + "\\[\\]\\s*=\\s*INCBIN_U16\\(\"([^\"]+)\\.gbapal\"\\)").exec(objectGraphics)?.[1];
    if (file && !paletteFiles.has(match[2]!)) paletteFiles.set(match[2]!, file + ".pal");
  }
  const graphicsManifest: Record<string, OverworldGraphics> = {};
  for (const gfx of usedGraphics) {
    const info = new RegExp("\\[" + gfx + "\\]\\s*=\\s*&(\\w+)").exec(pointers)?.[1];
    if (!info) {
      // OBJ_EVENT_GFX_VAR_*: o gráfico vem de uma variável no script
      continue;
    }
    const body = new RegExp("const struct ObjectEventGraphicsInfo " + info + " = \\{([\\s\\S]*?)\\};").exec(infos)?.[1];
    if (!body) throw new Error("GraphicsInfo não achado: " + info);
    const value = (key: string) => new RegExp("\\." + key + " = ([\\w&]+)").exec(body)![1]!;
    const tableName = value("images");
    const table = new RegExp(tableName + "\\[\\] = \\{([\\s\\S]*?)\\};").exec(picTables)?.[1] ?? "";
    const pics = [...table.matchAll(/(?:overworld_frame|obj_frame_tiles)\((gObjectEventPic_\w+)/g)].map((m) => m[1]!);
    const pic = pics[0];
    if (!pic) throw new Error("Sem imagem para " + gfx);
    const picFile = new RegExp(pic + "\\[\\]\\s*=\\s*INCBIN_U(?:16|32)\\(\"([^\"]+)\\.4bpp\"\\)").exec(objectGraphics)?.[1];
    if (!picFile) throw new Error("INCBIN da imagem não achado: " + pic);
    const paletteFile = paletteFiles.get(value("paletteTag"));
    if (!paletteFile) throw new Error("Paleta não achada para " + gfx);
    const image = decodeIndexedPng(await source.readBinary(picFile + ".png"));
    const colors = parseJascPalette(await source.read(paletteFile))[0]!;
    const rgba: RgbaImage = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height * 4) };
    for (let i = 0; i < image.indices.length; i++) {
      const index = image.indices[i]! & 0xf;
      if (index === 0) continue;
      const color = colors[index]!;
      rgba.data.set([color[0], color[1], color[2], 255], i * 4);
    }
    const width = Number(value("width"));
    const height = Number(value("height"));
    graphicsManifest[gfx] = {
      file: await writer.write("objects/" + gfx.replace(/^OBJ_EVENT_GFX_/, "").toLowerCase() + ".png", rgba),
      width,
      height,
      frames: Math.max(1, Math.round(image.width / width) * Math.round(image.height / height)),
    };
  }

  const behaviorSource = await source.read("include/constants/metatile_behaviors.h");
  const behaviors: Record<string, number> = {};
  for (const match of behaviorSource.matchAll(/#define (MB_\w+) (0x[0-9a-fA-F]+|\d+)/g)) behaviors[match[1]!] = Number(match[2]);
  // onde se cai de um buraco (MB_FALL_WARP): o bloco de chegada não é uma passagem de volta
  for (const map of Object.values(maps)) {
    for (const warp of map.warps) {
      if (((map.cells[warp.y * map.width + warp.x] ?? 0) & 0x1ff) !== behaviors.MB_FALL_WARP) continue;
      const landing = maps[warp.dest]?.warps[warp.destWarp];
      if (landing) landing.landing = true;
    }
  }

  const roots = new Set<string>();
  for (const map of Object.values(maps)) {
    roots.add(map.name + "_MapScripts");
    for (const object of map.objects) if (object.script !== "0x0") roots.add(object.script);
    for (const bg of map.bgs) if (bg.script) roots.add(bg.script);
    for (const coord of map.coords) roots.add(coord.script);
  }
  // scripts que o jogo chama do código C (safari_zone.c: tempo acabou, Safari Balls acabaram, desistir)
  for (const label of FIELD_SCRIPT_ROOTS) roots.add(label);
  const compiled = await compileCampaignScripts(source, CAMPAIGN_MAPS, [...roots]);
  // #define numéricos dos headers (B_OUTCOME_WON, PLAYER_HAS_TWO_USABLE_MONS...) que os scripts usam como valor
  const HEADERS = ["battle.h", "battle_setup.h", "cable_club.h", "coins.h", "daycare.h", "fame_checker.h", "field_effects.h", "field_specials.h", "game_stat.h", "global.h", "help_system.h", "menu.h", "mystery_gift.h", "party_menu.h", "pokemon.h", "quest_log.h", "seagallop.h", "trainer_card.h", "trainer_fan_club.h", "trainer_tower.h", "union_room.h", "event_object_movement.h"];
  const raw = new Map<string, string>();
  for (const header of HEADERS) {
    const text = await source.read("include/constants/" + header).catch(() => "");
    for (const match of text.matchAll(/^#define\s+([A-Z][A-Z0-9_]+)\s+([^\n/]+?)\s*(?:\/\/.*|\/\*.*)?$/gm)) if (!raw.has(match[1]!)) raw.set(match[1]!, match[2]!.trim());
  }
  const resolved = new Map<string, number>();
  const evaluate = (name: string, depth = 0): number | undefined => {
    if (resolved.has(name)) return resolved.get(name);
    const expression = raw.get(name);
    if (expression === undefined || depth > 8) return undefined;
    const replaced = expression.replace(/[A-Z][A-Z0-9_]+/g, (token) => String(evaluate(token, depth + 1) ?? "NaN"));
    if (!/^[\d\sxa-fA-F()<>|+\-*]+$/.test(replaced)) return undefined;
    const result = Number(new Function("return (" + replaced + ")")());
    if (!Number.isFinite(result)) return undefined;
    resolved.set(name, result);
    return result;
  };
  const constants: Record<string, number> = {};
  const skip = /^(VAR_|FLAG_|SPECIES_|ITEM_|MAP_|MOVE_|TRAINER_|LOCALID_|OBJ_EVENT_|MULTICHOICE_|LISTMENU_|STDSTRING_|MOVETUTOR_|INGAME_TRADE_|HEAL_LOCATION_|METATILE_|LAYOUT_)/;
  for (const commands of Object.values(compiled.scripts)) {
    for (const [, ...args] of commands) {
      for (const arg of args) {
        if (!/^[A-Z][A-Z0-9_]+$/.test(arg) || skip.test(arg) || arg in constants) continue;
        const value = evaluate(arg);
        if (value !== undefined) constants[arg] = value;
      }
    }
  }
  await writeCampaignScripts({ scripts: compiled.scripts, texts: compiled.texts, next: compiled.next, constants });
  console.log("Constantes: " + Object.keys(constants).length);
  console.log("Scripts: " + Object.keys(compiled.scripts).length + " rótulos, " + Object.keys(compiled.texts).length + " textos; sem definição: " + compiled.missing.filter((name) => !name.startsWith("METATILE_")).join(", "));

  // setmetatile: cada bloco trocado pelos scripts do mapa, desenhado com o tileset do mapa
  const CODE_METATILES: Record<string, string[]> = { FourIsland_IcefallCave_1F: ["METATILE_SeafoamIslands_CrackedIce", "METATILE_SeafoamIslands_IceHole"] };
  const metatileLabels = await source.read("include/constants/metatile_labels.h");
  const metatileId = (name: string) => {
    const match = new RegExp("#define " + name + "\\s+(0x[0-9a-fA-F]+|\\d+)").exec(metatileLabels);
    return match ? Number(match[1]) : undefined;
  };
  for (const map of Object.values(maps)) {
    const json = JSON.parse(await source.read("data/maps/" + map.name + "/map.json"));
    const layout = layoutOf(json);
    // METATILE_SilphCo_Floor só vale nos mapas com o tileset SilphCo (as portas da Card Key são scripts comuns)
    const tilesets = new Set(["General", String(layout.primary_tileset).replace(/^gTileset_/, ""), String(layout.secondary_tileset).replace(/^gTileset_/, "")]);
    const names = new Set<string>();
    const altLayouts = new Set<string>();
    const queue = [map.name + "_MapScripts", ...map.objects.map((object) => object.script), ...map.bgs.flatMap((bg) => (bg.script ? [bg.script] : [])), ...map.coords.map((coord) => coord.script)];
    const seen = new Set<string>();
    while (queue.length) {
      const label = queue.pop()!;
      if (seen.has(label)) continue;
      seen.add(label);
      for (const [op, ...args] of compiled.scripts[label] ?? []) {
        const metatile = args[2];
        // o script do próprio mapa vale mesmo com o rótulo de outro tileset: METATILE_MtEmber_CaveEntrance (0x346) é
        // usado no Mt. Ember Exterior, que tem o tileset SeviiIslands123, e o jogo troca pelo número do bloco
        const own = label.startsWith(map.name + "_");
        if (op === "setmetatile" && metatile && (own || tilesets.has(metatile.replace(/^METATILE_/, "").split("_")[0]!))) names.add(metatile);
        if (op === "setmaplayoutindex" && args[0]) altLayouts.add(args[0]);
        for (const arg of args) if (compiled.scripts[arg]) queue.push(arg);
      }
      const next = compiled.next[label];
      if (next) queue.push(next);
    }
    // trocados pelo código C e não pelos scripts (field_tasks.c: o gelo fino da Icefall Cave racha e vira buraco)
    for (const name of CODE_METATILES[map.name] ?? []) names.add(name);
    // trainer_tower.c (InitTrainerTowerFloor): cada andar troca para o layout de dupla ou de eliminatória
    const towerFloor = /^TrainerTower_(\d)F$/.exec(map.name);
    if (towerFloor) for (const kind of ["DOUBLES", "KNOCKOUT"]) altLayouts.add("LAYOUT_TRAINER_TOWER_" + towerFloor[1] + "F_" + kind);
    if (!names.size && !altLayouts.size) continue;
    map.metatiles = {};
    // setmaplayoutindex (as correntezas paradas das Seafoam Islands): os blocos que mudam viram trocas de metatile
    for (const id of altLayouts) {
      const alt = layouts.find((entry) => entry.id === id);
      if (!alt || alt.width !== layout.width || alt.height !== layout.height) throw new Error("Layout alternativo inválido: " + id);
      const base = await source.readBinary(layout.blockdata_filepath);
      const other = await source.readBinary(alt.blockdata_filepath);
      const baseView = new DataView(base.buffer, base.byteOffset, base.byteLength);
      const otherView = new DataView(other.buffer, other.byteOffset, other.byteLength);
      const changes: { x: number; y: number; metatile: string; collision: number }[] = [];
      for (let i = 0; i < layout.width * layout.height; i++) {
        const before = baseView.getUint16(i * 2, true);
        const after = otherView.getUint16(i * 2, true);
        if (before === after) continue;
        // o bloco inteiro (metatile, colisão e elevação), para liveCell devolver a célula como no layout novo
        const name = "LAYOUT_BLOCK_0x" + after.toString(16);
        if (!map.metatiles[name]) {
          const block = new Uint8Array(2);
          new DataView(block.buffer).setUint16(0, after, true);
          const drawn = await drawLayout(alt, block, 1, 1);
          const file = "maps/" + map.name + "-mt-" + name.toLowerCase();
          map.metatiles[name] = { below: await writer.write(file + "-below.png", drawn.below), above: await writer.write(file + "-above.png", drawn.above), cell: drawn.cells[0]! };
        }
        changes.push({ x: i % layout.width, y: Math.floor(i / layout.width), metatile: name, collision: (after >> 10) & 0x3 });
      }
      map.layouts = { ...map.layouts, [id]: changes };
    }
    for (const name of names) {
      const id = metatileId(name);
      if (id === undefined) throw new Error("Metatile sem valor: " + name);
      const block = new Uint8Array(2);
      new DataView(block.buffer).setUint16(0, id, true);
      const drawn = await drawLayout(layout, block, 1, 1);
      const file = "maps/" + map.name + "-mt-" + name.replace(/^METATILE_/, "").toLowerCase();
      map.metatiles[name] = { below: await writer.write(file + "-below.png", drawn.below), above: await writer.write(file + "-above.png", drawn.above), cell: drawn.cells[0]! };
    }
  }

  // Mapas vizinhos que ainda não são jogáveis: só a imagem, para a tela não ficar preta na divisa
  const scenery: Record<string, OverworldScenery> = {};
  // MAP_ROUTE21_NORTH <- Route21_North, MAP_VIRIDIAN_CITY <- ViridianCity
  const mapNames = new Map<string, string>();
  for (const group of Object.values(JSON.parse(await source.read("data/maps/map_groups.json")) as Record<string, unknown>)) {
    if (!Array.isArray(group)) continue;
    for (const name of group as string[]) mapNames.set("MAP_" + name.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase(), name);
  }
  for (const map of Object.values(maps)) {
    for (const connection of map.connections) {
      if (maps[connection.map] || scenery[connection.map]) continue;
      const name = mapNames.get(connection.map);
      if (!name) {
        console.warn("Mapa vizinho sem pasta: " + connection.map);
        continue;
      }
      const json = JSON.parse(await source.read("data/maps/" + name + "/map.json")) as { id: string; layout: string };
      const layout = layoutOf(json);
      const drawn = await drawLayout(layout, layout.blockdata_filepath, layout.width, layout.height);
      const file = json.id.replace(/^MAP_/, "").toLowerCase();
      scenery[json.id] = {
        width: layout.width,
        height: layout.height,
        below: await writer.write("maps/scenery-" + file + "-below.png", drawn.below),
        above: await writer.write("maps/scenery-" + file + "-above.png", drawn.above),
        ...(drawn.anim.length ? { anim: drawn.anim } : {}),
      };
    }
  }

  const healLocations: OverworldHealLocation[] = (JSON.parse(await source.read("src/data/heal_locations.json")).heal_locations as { id: string; map: string; x: number; y: number; respawn_map: string; respawn_npc: string }[]).map((entry) => ({ id: entry.id, map: entry.map, x: entry.x, y: entry.y, respawnMap: entry.respawn_map, respawnNpc: entry.respawn_npc }));

  // a prancha azul do Surf (gObjectEventPic_SurfBlob, 32x32, 6 quadros): sem paleta própria, usa a do jogador
  for (const [key, playerInfo] of [["SURF_BLOB_RED", "gObjectEventGraphicsInfo_RedNormal"], ["SURF_BLOB_GREEN", "gObjectEventGraphicsInfo_GreenNormal"]] as const) {
    const body = new RegExp("const struct ObjectEventGraphicsInfo " + playerInfo + " = \\{([\\s\\S]*?)\\};").exec(infos)?.[1] ?? "";
    const paletteFile = paletteFiles.get(/\.paletteTag = (\w+)/.exec(body)?.[1] ?? "");
    if (!paletteFile) throw new Error("Paleta do jogador não achada para a prancha do Surf");
    const image = decodeIndexedPng(await source.readBinary("graphics/object_events/pics/misc/surf_blob.png"));
    const colors = parseJascPalette(await source.read(paletteFile))[0]!;
    const rgba: RgbaImage = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height * 4) };
    for (let i = 0; i < image.indices.length; i++) {
      const index = image.indices[i]! & 0xf;
      if (index === 0) continue;
      const color = colors[index]!;
      rgba.data.set([color[0], color[1], color[2], 255], i * 4);
    }
    graphicsManifest[key] = { file: await writer.write("objects/" + key.toLowerCase() + ".png", rgba), width: 32, height: 32, frames: Math.max(1, Math.round(image.width / 32) * Math.round(image.height / 32)) };
  }

  // o mato alto (gFieldEffectObjectPic_TallGrass, 16x16, 5 quadros, paleta general_1): a folhagem que cobre as pernas de
  // quem está parado num bloco de mato alto
  {
    const image = decodeIndexedPng(await source.readBinary("graphics/field_effects/pics/tall_grass.png"));
    const colors = parseJascPalette(await source.read("graphics/field_effects/palettes/general_1.pal"))[0]!;
    const rgba: RgbaImage = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height * 4) };
    for (let i = 0; i < image.indices.length; i++) {
      const index = image.indices[i]! & 0xf;
      if (index === 0) continue;
      const color = colors[index]!;
      rgba.data.set([color[0], color[1], color[2], 255], i * 4);
    }
    graphicsManifest.TALL_GRASS = { file: await writer.write("objects/tall_grass.png", rgba), width: 16, height: 16, frames: Math.max(1, Math.round(image.width / 16) * Math.round(image.height / 16)) };
  }

  // WEATHER_FOG_HORIZONTAL (gWeatherFogHorizontalTiles, 64x64, paleta gDefaultWeatherSpritePalette): a névoa da Pokémon
  // Tower e da Lost Cave, repetida pela tela e misturada com o mapa (EVA 12, EVB 8)
  {
    const image = decodeIndexedPng(await source.readBinary("graphics/weather/fog_horizontal.png"));
    const colors = parseJascPalette(await source.read("graphics/weather/default.pal"))[0]!;
    const rgba: RgbaImage = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height * 4) };
    for (let i = 0; i < image.indices.length; i++) {
      const index = image.indices[i]! & 0xf;
      if (index === 0) continue;
      const color = colors[index]!;
      rgba.data.set([color[0], color[1], color[2], 255], i * 4);
    }
    graphicsManifest.FOG_HORIZONTAL = { file: await writer.write("objects/fog_horizontal.png", rgba), width: 64, height: 64, frames: 1 };
  }

  // OpenMuseumFossilPic: os fósseis do Museu de Pewter (64x64, a paleta vem no próprio PNG)
  for (const fossil of ["kabutops", "aerodactyl"]) {
    const image = decodeIndexedPng(await source.readBinary("graphics/script_menu/" + fossil + "_fossil.png"));
    const rgba: RgbaImage = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height * 4) };
    for (let i = 0; i < image.indices.length; i++) {
      const index = image.indices[i]! & 0xf;
      if (index === 0) continue;
      const color = image.palette[index]!;
      rgba.data.set([color[0], color[1], color[2], 255], i * 4);
    }
    await writer.write("fossils/" + fossil + ".png", rgba);
  }

  const atlas: RgbaImage = { width: ANIM_COLUMNS * 16, height: Math.max(1, Math.ceil(atlasFrames.length / ANIM_COLUMNS)) * 16, data: new Uint8Array(0) };
  atlas.data = new Uint8Array(atlas.width * atlas.height * 4);
  atlasFrames.forEach((frame, index) => {
    const ox = (index % ANIM_COLUMNS) * 16;
    const oy = Math.floor(index / ANIM_COLUMNS) * 16;
    for (let y = 0; y < 16; y++) atlas.data.set(frame.data.subarray(y * 64, y * 64 + 64), ((oy + y) * atlas.width + ox) * 4);
  });
  const tileAnims: OverworldTileAnims = {
    atlas: await writer.write("maps/anim-atlas.png", atlas),
    columns: ANIM_COLUMNS,
    anims: animDefs.map((def) => ({ period: def.period, phase: def.phase, length: def.length })),
    variants,
  };
  const manifest: OverworldManifest = { generatedAt: new Date().toISOString(), maps, scenery, graphics: graphicsManifest, behaviors, healLocations, tileAnims };
  await writeFileAtomic(path.join(paths.generatedData, "overworld.json"), JSON.stringify(manifest));
  console.log("Overworld: " + Object.keys(maps).length + " mapas, " + Object.keys(graphicsManifest).length + " gráficos -> data/generated/overworld.json");
  return manifest;
}
