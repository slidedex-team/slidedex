import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { AssetWriter } from "./assetWriter.js";
import { scrapeBagAssets, writeBagManifest, type BagAssetManifest } from "./bag.js";
import { scrapePartyAssets, writePartyManifest, type PartyAssetManifest } from "./party.js";
import { DecompSource, type DecompRepo } from "../decomp/source.js";
import {
  crop,
  decodeIndexedPng,
  parseJascPalette,
  renderSprite,
  renderTilemap,
  sliceTiles,
  tilesToImage,
  type IndexedImage,
  type Palette,
  type Rgb,
  type RgbaImage,
} from "./gba.js";
import { FONT_SOURCES, parseCharmap, parseGlyphWidths, type BattleFonts } from "./fonts.js";
import { PIC_COORD_FILES, parseMonPicCoords, type MonPicCoords } from "./picCoords.js";
import { TRAINER_COORD_FILES, parseTrainerFrontPicCoords, trainerFrontPicId, type TrainerPicCoords } from "./trainerCoords.js";

export const DECOMP_COMMITS: Record<DecompRepo, string> = {
  pokefirered: "ce6406d8c2eaf46d543c8a2606de0c3cb1951982",
  pokeemerald: "6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516",
};

export type BattleVersionGroup = "firered-leafgreen" | "emerald";
export type StatusId = "psn" | "par" | "slp" | "frz" | "brn";

export interface TileStrip {
  file: string;
  tileWidth: 8;
  tiles: number;
}

export interface SpriteSheet {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

export interface BattleAssetSet {
  source: { repo: DecompRepo; commit: string };
  screen: { width: 240; height: 160 };
  backgrounds: Record<string, string>;
  // abertura (battle_intro.c HandleIntroSlide): o BG3 inteiro (512 px, as duas metades deslizam) e a camada de
  // entrada do BG1 (DrawBattleEntryBackground), já com a paleta do cenário; terrain escolhe a BattleIntroSlide
  intro: Record<string, BattleIntroAssets>;
  textbox: { message: string; action: string; moves: string; y: number };
  healthbox: Record<"player" | "opponent", { file: string; x: number; y: number }>;
  hpBar: { label: string; leftBorder: string; green: TileStrip; yellow: TileStrip; red: TileStrip; tiles: number };
  expBar: TileStrip & { length: number };
  status: Record<"player" | "opponent", Record<StatusId, string>>;
  ballCaught: string;
  // gSubstituteDollFrontGfx/BackGfx com gSubstituteDollPal (a paleta da frente vale para os dois)
  substitute: { front: string; back: string };
  // FRLG gGhostFrontPic/gGhostPalette: o Fantasma da Pokémon Tower sem a Silph Scope (DecompressGhostFrontPic)
  ghost?: string;
  doubles: DoublesAssets;
  balls: Record<string, SpriteSheet>;
  trainerBacks: Record<string, SpriteSheet>;
  trainerFronts: Record<string, string>;
  // gTrainerFrontPicCoords por id de trainerFronts (OpponentHandleDrawTrainerPic: y = (8 - size) * 4 + 40).
  trainerFrontCoords: Record<string, TrainerPicCoords>;
  partySummary: PartySummaryAssets;
  cursor: string;
  palettes: BattlePalettes;
  fonts: BattleFonts;
  picCoords: MonPicCoords;
}

// Posições de batalhador da dupla (B_POSITION_PLAYER_LEFT, OPPONENT_LEFT, PLAYER_RIGHT, OPPONENT_RIGHT).
export type DoublesBattlerPosition = "player" | "opponent" | "player2" | "opponent2";

export interface DoublesAssets {
  // Canto superior esquerdo do sprite 128x32 (dois OAM 64x32 lado a lado) de cada posição.
  healthbox: Record<DoublesBattlerPosition, { file: string; x: number; y: number }>;
  // Ícones de status das posições 2 e 3 (tiles *_BATTLER2/3, cor 12 + battler); 0 e 1 usam status.player/opponent.
  status: Record<"player2" | "opponent2", Record<StatusId, string>>;
}

// CreatePartyStatusSummarySprites: barra 128x8 (quatro subsprites 32x8, tiles 0..15) e os 4 tiles 8x8 das bolas
// (cheia, vazia, com status, desmaiada = oam.tileNum + 0..3).
export interface PartySummaryAssets {
  bar: string;
  balls: TileStrip;
}

export interface BattlePalettes {
  textbox: Rgb[][];
  menu: Rgb[];
  ppText: Rgb[];
  healthbox: Rgb[];
  healthbar: Rgb[];
}

export interface BattleAssetManifest {
  generatedAt: string;
  versionGroups: Record<BattleVersionGroup, BattleAssetSet>;
}

export interface BattleIntroAssets {
  field: string;
  entry: string;
  /** DrawBattleEntryBackground no Multi da Battle Tower: o cenário dos adversários (BG1) e o do jogador (BG2). */
  multi?: { opponent: string; player: string };
  terrain: number;
}

interface Background {
  id: string;
  dir: string;
  tiles: string;
  tilemap: string;
  palette: string;
  /** sBattleTerrainTable/sBattleEnvironmentTable entryTileset/entryTilemap */
  entry: { tiles: string; tilemap: string; heightTiles: number };
  /** gBattleTerrain/gBattleEnvironment da abertura (BATTLE_TERRAIN_GRASS = 0 ... BATTLE_TERRAIN_PLAIN = 9) */
  terrain: number;
}

/** BATTLE_TERRAIN_* (FRLG) / BATTLE_ENVIRONMENT_* (Emerald) */
const TERRAIN = { grass: 0, "long-grass": 1, sand: 2, underwater: 3, water: 4, pond: 5, mountain: 6, cave: 7, building: 8, plain: 9 } as const;

interface GameConfig {
  versionGroup: BattleVersionGroup;
  repo: DecompRepo;
  backgrounds: Background[];
  textbox: { tiles: string; tilemap: string; palettes: string[] };
  healthbox: {
    player: string;
    opponent: string;
    doublesPlayer: string;
    doublesOpponent: string;
    // InitBattlerHealthboxCoords (ramo IsDoubleBattle): centro do sprite de cada posição.
    doublesCenters: Record<DoublesBattlerPosition, { x: number; y: number }>;
    boxPalette: PaletteRef;
    barPalette: PaletteRef;
    relayout: boolean;
  };
  elements: string[];
  balls: { dir: string; names: Record<string, string> };
  trainerBacks: Record<string, { png: string; palette?: string }>;
  menuPalette: { pal: string } | { overrides: Record<number, [number, number, number]> };
  ppPalette: string;
  // gBattleInterface_PartySummaryBar_Gfx (FRLG) / gBattleInterface_BallStatusBarGfx (Emerald)
  partySummaryBar: string;
  ghostPic?: string;
}

type PaletteRef = { pal: string } | { png: string };

const TRAINER_GRAPHICS_HEADER = "src/data/graphics/trainers.h";

export interface TrainerFrontPic {
  id: string;
  png: string;
  palette: PaletteRef | null;
}

function gfxPath(argument: string): string {
  return argument.replace(/\.4bpp(\.lz)?$/, ".png").replace(/\.gbapal(\.lz)?$/, ".pal");
}

export function parseTrainerFrontPics(header: string): TrainerFrontPic[] {
  const assignment = /gTrainer(FrontPic|Palette)_(\w+)\[\]\s*=\s*INC(?:BIN|GFX)_U\d+\(\s*"([^"]+)"/g;
  const fronts = new Map<string, string>();
  const palettes = new Map<string, string>();
  for (const [, kind, symbol, file] of header.matchAll(assignment)) {
    (kind === "FrontPic" ? fronts : palettes).set(symbol!, gfxPath(file!));
  }
  return [...fronts].map(([symbol, png]) => {
    const palette = palettes.get(symbol);
    const id = trainerFrontPicId(png);
    return { id, png, palette: palette ? (palette.endsWith(".png") ? { png: palette } : { pal: palette }) : null };
  });
}

const BALLS = {
  "poke-ball": "poke",
  "great-ball": "great",
  "ultra-ball": "ultra",
  "master-ball": "master",
  "safari-ball": "safari",
  "net-ball": "net",
  "dive-ball": "dive",
  "nest-ball": "nest",
  "repeat-ball": "repeat",
  "timer-ball": "timer",
  "luxury-ball": "luxury",
  "premier-ball": "premier",
};

function frlgBackgrounds(): Background[] {
  const dir = "graphics/battle_terrain";
  // DrawBattleEntryBackground: cenários de prédio (e os de ginásio/Elite Four, MAP_BATTLE_SCENE_*) usam a entrada do prédio
  const entry = (folder: string) => ({ tiles: `${dir}/${folder}/anim.png`, tilemap: `${dir}/${folder}/anim.bin`, heightTiles: 14 });
  const own = (id: string, folder: string, terrain: number = TERRAIN[id as keyof typeof TERRAIN] ?? TERRAIN.building): Background => ({
    id,
    dir: folder,
    tiles: `${dir}/${folder}/terrain.png`,
    tilemap: `${dir}/${folder}/terrain.bin`,
    palette: `${dir}/${folder}/terrain.pal`,
    entry: entry(folder === "indoor" ? "building" : folder),
    terrain,
  });
  const shared = (id: string, folder: "building" | "indoor", palette: string): Background => ({
    ...own(id, folder, id === "plain" ? TERRAIN.plain : TERRAIN.building),
    entry: entry("building"),
    palette: `${dir}/indoor/${palette}.pal`,
  });
  return [
    own("grass", "grass"),
    own("long-grass", "longgrass"),
    own("sand", "sand"),
    own("underwater", "underwater"),
    own("water", "water"),
    own("pond", "pond"),
    own("mountain", "mountain"),
    own("cave", "cave"),
    own("building", "building"),
    shared("plain", "building", "plain"),
    shared("link", "building", "link"),
    shared("gym", "building", "gym"),
    shared("leader", "building", "leader"),
    shared("indoor-1", "indoor", "1"),
    shared("indoor-2", "indoor", "2"),
    shared("lorelei", "indoor", "lorelei"),
    shared("bruno", "indoor", "bruno"),
    shared("agatha", "indoor", "agatha"),
    shared("lance", "indoor", "lance"),
    shared("champion", "indoor", "champion"),
  ];
}

function emeraldBackgrounds(): Background[] {
  const dir = "graphics/battle_environment";
  // sBattleEnvironmentTable[].entryTileset; prédio/planície, ginásio, líder e Frontier usam a entrada do prédio,
  // Groudon a da caverna, Kyogre a do fundo do mar e Rayquaza a do céu. Kyogre/Groudon abrem com
  // BattleIntroSlide2 como fundo do mar (HandleIntroSlide com BATTLE_TYPE_KYOGRE_GROUDON).
  const ENTRY: Record<string, string> = { tall_grass: "tall_grass", long_grass: "long_grass", sand: "sand", underwater: "underwater", water: "water", pond_water: "pond_water", rock: "rock", cave: "cave", sky: "sky" };
  const env = (id: string, folder: string, palette = `${folder}/palette`): Background => {
    const special = id === "groudon" ? "cave" : id === "kyogre" ? "underwater" : null;
    const entryFolder = special ?? ENTRY[folder] ?? "building";
    const terrain = id === "groudon" || id === "kyogre" ? TERRAIN.underwater : (TERRAIN[id as keyof typeof TERRAIN] ?? (id === "plain" ? TERRAIN.plain : TERRAIN.building));
    return {
      id,
      dir: folder,
      tiles: `${dir}/${folder}/tiles.png`,
      tilemap: `${dir}/${folder}/map.bin`,
      palette: `${dir}/${palette}.pal`,
      entry: { tiles: `${dir}/${entryFolder}/anim_tiles.png`, tilemap: `${dir}/${entryFolder}/anim_map.bin`, heightTiles: 32 },
      terrain,
    };
  };
  const stadium = (id: string) => env(`stadium-${id.replace("_", "-")}`, "stadium", `stadium/${id}`);
  return [
    env("grass", "tall_grass"),
    env("long-grass", "long_grass"),
    env("sand", "sand"),
    env("underwater", "underwater"),
    env("water", "water"),
    env("pond", "pond_water"),
    env("mountain", "rock"),
    env("cave", "cave"),
    env("building", "building"),
    env("plain", "building", "plain/palette"),
    env("gym", "building", "building/gym"),
    env("leader", "building", "building/leader"),
    env("groudon", "cave", "cave/groudon"),
    env("kyogre", "water", "water/kyogre"),
    env("rayquaza", "sky"),
    // DrawMainBattleBackground: link/Frontier usam os tiles do prédio com a paleta do Battle Frontier
    env("link", "building", "stadium/battle_frontier"),
    ...["battle_frontier", "aqua", "magma", "sidney", "phoebe", "glacia", "drake", "wallace"].map(stadium),
  ];
}

const GAMES: GameConfig[] = [
  {
    versionGroup: "firered-leafgreen",
    repo: "pokefirered",
    backgrounds: frlgBackgrounds(),
    textbox: {
      tiles: "graphics/battle_interface/textbox.png",
      tilemap: "graphics/battle_interface/textbox.bin",
      palettes: ["graphics/battle_interface/textbox1.pal", "graphics/battle_interface/textbox2.pal"],
    },
    healthbox: {
      player: "graphics/battle_interface/healthbox_singles_player.png",
      opponent: "graphics/battle_interface/healthbox_singles_opponent.png",
      doublesPlayer: "graphics/battle_interface/healthbox_doubles_player.png",
      doublesOpponent: "graphics/battle_interface/healthbox_doubles_opponent.png",
      // pokefirered battle_interface.c InitBattlerHealthboxCoords: o lado do jogador fica 1 px acima do Emerald
      doublesCenters: { player: { x: 159, y: 75 }, player2: { x: 171, y: 100 }, opponent: { x: 44, y: 19 }, opponent2: { x: 32, y: 44 } },
      boxPalette: { pal: "graphics/battle_interface/healthbox.pal" },
      barPalette: { pal: "graphics/battle_interface/healthbar.pal" },
      relayout: true,
    },
    elements: ["graphics/battle_interface/healthbox_elements.png"],
    balls: { dir: "graphics/interface/ball", names: BALLS },
    trainerBacks: {
      red: { png: "graphics/trainers/back_pics/red_back_pic.png", palette: "graphics/trainers/palettes/red_back_pic.pal" },
      leaf: { png: "graphics/trainers/back_pics/leaf_back_pic.png", palette: "graphics/trainers/palettes/leaf_back_pic.pal" },
      "old-man": { png: "graphics/trainers/back_pics/old_man_back_pic.png", palette: "graphics/trainers/palettes/old_man_back_pic.pal" },
      pokedude: { png: "graphics/trainers/back_pics/pokedude_back_pic.png", palette: "graphics/trainers/palettes/pokedude_back_pic.pal" },
    },
    // battle_bg.c LoadBattleMenuWindowGfx: cores 12..15 do banco 5 definidas em código
    menuPalette: { overrides: { 12: [9, 9, 9], 13: [9, 9, 9], 14: [31, 31, 31], 15: [26, 26, 25] } },
    ppPalette: "graphics/interface/text_pp.pal",
    partySummaryBar: "graphics/battle_interface/party_summary_bar.png",
    ghostPic: "graphics/pokemon/ghost/front.png",
  },
  {
    versionGroup: "emerald",
    repo: "pokeemerald",
    backgrounds: emeraldBackgrounds(),
    textbox: {
      tiles: "graphics/battle_interface/textbox.png",
      tilemap: "graphics/battle_interface/textbox_map.bin",
      palettes: ["graphics/battle_interface/textbox_0.pal", "graphics/battle_interface/textbox_1.pal"],
    },
    healthbox: {
      player: "graphics/battle_interface/healthbox_singles_player.png",
      opponent: "graphics/battle_interface/healthbox_singles_opponent.png",
      doublesPlayer: "graphics/battle_interface/healthbox_doubles_player.png",
      doublesOpponent: "graphics/battle_interface/healthbox_doubles_opponent.png",
      // pokeemerald battle_interface.c InitBattlerHealthboxCoords
      doublesCenters: { player: { x: 159, y: 76 }, player2: { x: 171, y: 101 }, opponent: { x: 44, y: 19 }, opponent2: { x: 32, y: 44 } },
      boxPalette: { png: "graphics/battle_interface/ball_status_bar.png" },
      barPalette: { png: "graphics/battle_interface/ball_display.png" },
      relayout: false,
    },
    elements: [
      "hpbar",
      "expbar",
      "status",
      "misc",
      "hpbar_anim",
      "misc_frameend",
      "ball_display",
      "ball_caught_indicator",
      "status2",
      "status3",
      "status4",
    ].map((name) => `graphics/battle_interface/${name}.png`),
    balls: { dir: "graphics/balls", names: BALLS },
    trainerBacks: {
      brendan: { png: "graphics/trainers/back_pics/brendan.png", palette: "graphics/trainers/palettes/brendan.pal" },
      may: { png: "graphics/trainers/back_pics/may.png", palette: "graphics/trainers/palettes/may.pal" },
      red: { png: "graphics/trainers/back_pics/red.png" },
      leaf: { png: "graphics/trainers/back_pics/leaf.png" },
      wally: { png: "graphics/trainers/back_pics/wally.png" },
      steven: { png: "graphics/trainers/back_pics/steven.png" },
    },
    // battle_bg.c: LoadCompressedPalette(gBattleWindowTextPalette, BG_PLTT_ID(5), ...)
    menuPalette: { pal: "graphics/battle_interface/text.pal" },
    ppPalette: "graphics/battle_interface/text_pp.pal",
    partySummaryBar: "graphics/battle_interface/ball_status_bar.png",
  },
];

const ELEMENT = {
  hpText: 1,
  hpGreen: 3,
  expBar: 12,
  statusPlayer: 21,
  hpYellow: 47,
  hpRed: 56,
  hpLeftBorder: 65,
  // B_INTERFACE_GFX_BALL_PARTY_SUMMARY (FRLG) / HEALTHBOX_GFX_STATUS_BALL (Emerald)
  statusBall: 66,
  ballCaught: 70,
  statusOpponent: 71,
  statusPlayer2: 86,
  statusOpponent2: 101,
} as const;

const STATUS_ORDER: StatusId[] = ["psn", "par", "slp", "frz", "brn"];

const STATUS_COLORS: Record<StatusId, [number, number, number]> = {
  psn: [24, 12, 24],
  par: [23, 23, 3],
  slp: [20, 20, 17],
  frz: [17, 22, 28],
  brn: [28, 14, 10],
};

// InitBattlerHealthboxCoords (centro do sprite). O sprite do jogador é criado com OAM 64x32 e só depois
// vira 64x64, então o centerToCornerVec continua o de 64x32 (-32, -16): o canto fica em (126, 72).
export const SINGLES_HEALTHBOX = {
  player: { x: 158, y: 88, width: 128, height: 64, centerToCornerY: 16 },
  opponent: { x: 44, y: 30, width: 128, height: 32, centerToCornerY: 16 },
} as const;

const TEXTBOX_REGIONS = {
  message: { x: 0, y: 112 },
  action: { x: 256, y: 16 },
  moves: { x: 256, y: 176 },
} as const;

export function rgb5(color: [number, number, number]): Rgb {
  return color.map((value) => Math.floor((value * 255) / 31)) as Rgb;
}

function range(start: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => start + i);
}

function relayoutSprite(image: IndexedImage, widthTiles: number, heightTiles: number): IndexedImage {
  const tiles = sliceTiles(image);
  const perSprite = widthTiles * heightTiles;
  const sprites = tiles.length / perSprite;
  const order: number[] = [];
  for (let ty = 0; ty < heightTiles; ty++) for (let s = 0; s < sprites; s++) for (let tx = 0; tx < widthTiles; tx++) order.push(s * perSprite + ty * widthTiles + tx);
  return tilesToImage(tiles, order, widthTiles * sprites);
}

async function scrapeGame(game: GameConfig): Promise<{ set: BattleAssetSet; files: string[] }> {
  const source = await DecompSource.open(game.repo, path.join(paths.cache, "decomp"), DECOMP_COMMITS[game.repo]);
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file));
  const palette = async (ref: PaletteRef): Promise<Palette> => ("pal" in ref ? (await pal(ref.pal))[0]! : (await png(ref.png)).palette.slice(0, 16));
  const out = new AssetWriter(path.join(paths.assets, "battle", game.versionGroup));

  const backgrounds: Record<string, string> = {};
  const intro: Record<string, BattleIntroAssets> = {};
  for (const background of game.backgrounds) {
    const banks = await pal(background.palette);
    const full = renderTilemap({
      tiles: sliceTiles(await png(background.tiles)),
      tilemap: await source.readBinary(background.tilemap),
      widthTiles: 64,
      heightTiles: 32,
      palettes: (slot) => banks[slot - 2],
    });
    backgrounds[background.id] = await out.write(`backgrounds/${background.id}.png`, crop(full, 0, 0, 240, 112));
    // LoadBattleTerrainEntryGfx: tiles no BG1 com as paletas 2-4 do cenário já carregadas
    const entry = renderTilemap({
      tiles: sliceTiles(await png(background.entry.tiles)),
      tilemap: await source.readBinary(background.entry.tilemap),
      widthTiles: 32,
      heightTiles: background.entry.heightTiles,
      palettes: (slot) => banks[slot - 2],
    });
    intro[background.id] = {
      field: await out.write(`backgrounds/intro/${background.id}-field.png`, crop(full, 0, 0, 512, 112)),
      entry: await out.write(`backgrounds/intro/${background.id}-entry.png`, entry),
      terrain: background.terrain,
    };
    if (game.versionGroup !== "emerald" || background.id !== "link") continue;
    const multi = async (side: "opponent" | "player") =>
      out.write(
        `backgrounds/intro/${background.id}-multi-${side}.png`,
        renderTilemap({ tiles: sliceTiles(await png(background.tiles)), tilemap: await source.readBinary(`graphics/battle_frontier/multi_battle_intro_bg_${side}.bin`), widthTiles: 64, heightTiles: 32, palettes: (slot) => banks[slot - 2] }),
      );
    intro[background.id]!.multi = { opponent: await multi("opponent"), player: await multi("player") };
  }

  const textboxBanks = (await Promise.all(game.textbox.palettes.map(pal))).flat();
  const textbox = renderTilemap({
    tiles: sliceTiles(await png(game.textbox.tiles)),
    tilemap: await source.readBinary(game.textbox.tilemap),
    widthTiles: 64,
    heightTiles: 32,
    palettes: (slot) => textboxBanks[slot],
  });
  const textboxTiles = sliceTiles(await png(game.textbox.tiles));
  // ActionSelectionCreateCursorAt / MoveSelectionCreateCursorAt: tiles 1 e 2 do BG0 (paleta 0x11 = mantém a entrada, banco 0)
  const cursor = await out.write("ui/cursor.png", renderSprite(tilesToImage(textboxTiles, [1, 2], 1), textboxBanks[0]!));
  const textboxFiles = {} as Record<keyof typeof TEXTBOX_REGIONS, string>;
  for (const [id, region] of Object.entries(TEXTBOX_REGIONS) as [keyof typeof TEXTBOX_REGIONS, { x: number; y: number }][]) {
    textboxFiles[id] = await out.write(`ui/textbox-${id}.png`, crop(textbox, region.x, region.y, 240, 48));
  }

  const boxPalette = await palette(game.healthbox.boxPalette);
  const barPalette = await palette(game.healthbox.barPalette);
  const healthbox = {} as BattleAssetSet["healthbox"];
  for (const side of ["player", "opponent"] as const) {
    const layout = SINGLES_HEALTHBOX[side];
    let image = await png(game.healthbox[side]);
    if (game.healthbox.relayout) image = relayoutSprite(image, 8, layout.height / 8);
    healthbox[side] = {
      file: await out.write(`ui/healthbox-${side}.png`, renderSprite(image, boxPalette)),
      x: layout.x - 32,
      y: layout.y - layout.centerToCornerY,
    };
  }

  const elementTiles = (await Promise.all(game.elements.map(async (file) => sliceTiles(await png(file))))).flat();
  if (elementTiles.length < ELEMENT.statusOpponent2 + 15) throw new Error(`${game.repo}: só ${elementTiles.length} tiles de interface`);
  const strip = async (name: string, start: number, count: number, colors: Palette): Promise<TileStrip> => ({
    file: await out.write(`ui/${name}.png`, renderSprite(tilesToImage(elementTiles, range(start, count), count), colors)),
    tileWidth: 8,
    tiles: count,
  });
  const hpBar: BattleAssetSet["hpBar"] = {
    label: (await strip("hp-label", ELEMENT.hpText, 2, barPalette)).file,
    leftBorder: (await strip("hp-left-border", ELEMENT.hpLeftBorder, 1, barPalette)).file,
    green: await strip("hp-bar-green", ELEMENT.hpGreen, 9, barPalette),
    yellow: await strip("hp-bar-yellow", ELEMENT.hpYellow, 9, barPalette),
    red: await strip("hp-bar-red", ELEMENT.hpRed, 9, barPalette),
    tiles: 6,
  };
  const expBar = { ...(await strip("exp-bar", ELEMENT.expBar, 9, boxPalette)), length: 8 };
  const status = { player: {}, opponent: {} } as BattleAssetSet["status"];
  for (const [side, start, colorIndex] of [["player", ELEMENT.statusPlayer, 12], ["opponent", ELEMENT.statusOpponent, 13]] as const) {
    for (const [i, id] of STATUS_ORDER.entries()) {
      const colors = [...boxPalette];
      colors[colorIndex] = rgb5(STATUS_COLORS[id]);
      status[side][id] = (await strip(`status-${id}-${side}`, start + i * 3, 3, colors)).file;
    }
  }
  const ballCaught = (await strip("ball-caught", ELEMENT.ballCaught, 1, boxPalette)).file;
  const doll = await png("graphics/battle_anims/sprites/substitute.png");
  const dollPalette = doll.palette.slice(0, 16);
  const substitute = {
    front: await out.write("ui/substitute-front.png", renderSprite(doll, dollPalette)),
    back: await out.write("ui/substitute-back.png", renderSprite(await png("graphics/battle_anims/sprites/substitute_back.png"), dollPalette)),
  };
  const ghostPic = game.ghostPic ? await png(game.ghostPic) : undefined;
  const ghost = ghostPic ? await out.write("ui/ghost-front.png", renderSprite(ghostPic, ghostPic.palette.slice(0, 16))) : undefined;

  // battle_interface.c CreatePartyStatusSummarySprites: a barra usa a paleta do healthbox (FRLG
  // gBattleInterface_Healthbox_Pal; Emerald gBattleInterface_BallStatusBarPal) e as bolas a da barra de HP
  // (FRLG gBattleInterface_Healthbar_Pal; Emerald gBattleInterface_BallDisplayPal).
  const partySummary: PartySummaryAssets = {
    bar: await out.write("ui/party-summary-bar.png", renderSprite(await png(game.partySummaryBar), boxPalette)),
    balls: await strip("party-summary-balls", ELEMENT.statusBall, 4, barPalette),
  };

  // Dupla: CreateBattlerHealthboxSprites (ramo IsDoubleBattle) cria dois OAM 64x32 (o segundo em x + 64,
  // tileNum + 32), então o centerToCornerVec é (-32, -16). UpdateStatusIconInHealthbox pinta o status com a
  // cor 12 + battler e os tiles de GetStatusIconForBattlerId (BATTLER2 = jogador da direita, BATTLER3 = oponente da direita).
  const doublesHealthbox = {} as DoublesAssets["healthbox"];
  for (const side of ["player", "opponent"] as const) {
    let image = await png(side === "player" ? game.healthbox.doublesPlayer : game.healthbox.doublesOpponent);
    if (game.healthbox.relayout) image = relayoutSprite(image, 8, 4);
    const file = await out.write(`ui/healthbox-doubles-${side}.png`, renderSprite(image, boxPalette));
    for (const position of [side, `${side}2` as const]) {
      const center = game.healthbox.doublesCenters[position];
      doublesHealthbox[position] = { file, x: center.x - 32, y: center.y - 16 };
    }
  }
  const doublesStatus = { player2: {}, opponent2: {} } as DoublesAssets["status"];
  for (const [position, start, colorIndex] of [["player2", ELEMENT.statusPlayer2, 14], ["opponent2", ELEMENT.statusOpponent2, 15]] as const) {
    for (const [i, id] of STATUS_ORDER.entries()) {
      const colors = [...boxPalette];
      colors[colorIndex] = rgb5(STATUS_COLORS[id]);
      doublesStatus[position][id] = (await strip(`status-${id}-${position}`, start + i * 3, 3, colors)).file;
    }
  }

  const menu: Palette = "pal" in game.menuPalette
    ? (await pal(game.menuPalette.pal))[0]!
    : Array.from({ length: 16 }, (_, i) => rgb5((game.menuPalette as { overrides: Record<number, [number, number, number]> }).overrides[i] ?? [0, 0, 0]));
  const palettes: BattlePalettes = {
    textbox: textboxBanks.slice(0, 2),
    menu,
    ppText: (await pal(game.ppPalette))[0]!,
    healthbox: boxPalette,
    healthbar: barPalette,
  };

  const fonts: BattleFonts = {
    charmap: await out.writeRaw("fonts/charmap.json", `${JSON.stringify(parseCharmap(await source.read("charmap.txt")), null, 1)}\n`),
    faces: {},
  };
  for (const font of FONT_SOURCES[game.repo]) {
    const image = await source.readBinary(font.png);
    const decoded = decodeIndexedPng(image);
    const widths = parseGlyphWidths(await source.read(font.widthsFile), font.widthsArray);
    fonts.faces[font.id] = {
      image: await out.writeRaw(`fonts/${path.posix.basename(font.png)}`, image),
      widths: await out.writeRaw(`fonts/${font.id}.json`, `${JSON.stringify({ array: font.widthsArray, widths })}\n`),
      cellWidth: font.cellWidth,
      cellHeight: 16,
      columns: decoded.width / font.cellWidth,
      glyphHeight: font.glyphHeight,
      maxLetterHeight: font.maxLetterHeight,
    };
  }

  const coordFiles = {} as Record<keyof typeof PIC_COORD_FILES, string>;
  for (const [key, file] of Object.entries(PIC_COORD_FILES) as [keyof typeof PIC_COORD_FILES, string][]) coordFiles[key] = await source.read(file);
  const picCoords = parseMonPicCoords(coordFiles);

  const balls: Record<string, SpriteSheet> = {};
  for (const [item, name] of Object.entries(game.balls.names)) {
    const image = await png(`${game.balls.dir}/${name}.png`);
    balls[item] = {
      file: await out.write(`balls/${item}.png`, renderSprite(image)),
      frameWidth: image.width,
      frameHeight: image.width,
      frames: image.height / image.width,
    };
  }

  const trainerBacks: Record<string, SpriteSheet> = {};
  for (const [id, ref] of Object.entries(game.trainerBacks)) {
    const image = await png(ref.png);
    const colors = ref.palette ? (await pal(ref.palette))[0]! : image.palette;
    trainerBacks[id] = {
      file: await out.write(`trainers/${id}-back.png`, renderSprite(image, colors)),
      frameWidth: image.width,
      frameHeight: image.width,
      frames: image.height / image.width,
    };
  }

  const trainerFronts: Record<string, string> = {};
  for (const front of parseTrainerFrontPics(await source.read(TRAINER_GRAPHICS_HEADER))) {
    const image = await png(front.png);
    const colors = front.palette ? await palette(front.palette) : image.palette;
    trainerFronts[front.id] = await out.write(`trainers/front/${front.id}.png`, renderSprite(image, colors));
  }

  const trainerFrontCoords = parseTrainerFrontPicCoords({
    constants: await source.read(TRAINER_COORD_FILES.constants),
    tables: await source.read(TRAINER_COORD_FILES.tables),
    graphics: await source.read(TRAINER_GRAPHICS_HEADER),
  });

  return {
    set: {
      source: { repo: game.repo, commit: DECOMP_COMMITS[game.repo] },
      screen: { width: 240, height: 160 },
      backgrounds,
      intro,
      textbox: { ...textboxFiles, y: 112 },
      healthbox,
      hpBar,
      expBar,
      status,
      ballCaught,
      substitute,
      ...(ghost ? { ghost } : {}),
      doubles: { healthbox: doublesHealthbox, status: doublesStatus },
      balls,
      trainerBacks,
      trainerFronts,
      trainerFrontCoords,
      partySummary,
      cursor,
      palettes,
      fonts,
      picCoords,
    },
    files: out.files,
  };
}

// Só a Mochila (assets/bag + data/generated/bag-assets.json), sem refazer a cena de batalha.
export async function scrapeAllBagAssets(): Promise<number> {
  const bagGroups = {} as BagAssetManifest["versionGroups"];
  let total = 0;
  for (const game of GAMES) {
    const source = await DecompSource.open(game.repo, path.join(paths.cache, "decomp"), DECOMP_COMMITS[game.repo]);
    const { set, files } = await scrapeBagAssets(source, DECOMP_COMMITS[game.repo]);
    bagGroups[game.versionGroup] = set;
    total += files.length;
    console.log(`${game.versionGroup}: ${files.length} imagens da Mochila (${Object.keys(set.icons).length} ícones de item)`);
  }
  await writeBagManifest(bagGroups);
  return total;
}

// Só a tela de Pokémon (assets/party + data/generated/party-assets.json).
export async function scrapeAllPartyAssets(): Promise<number> {
  const partyGroups = {} as PartyAssetManifest["versionGroups"];
  let total = 0;
  for (const game of GAMES) {
    const source = await DecompSource.open(game.repo, path.join(paths.cache, "decomp"), DECOMP_COMMITS[game.repo]);
    const { set, files } = await scrapePartyAssets(source, DECOMP_COMMITS[game.repo]);
    partyGroups[game.versionGroup] = set;
    total += files.length;
    console.log(`${game.versionGroup}: ${files.length} imagens da tela de Pokémon`);
  }
  await writePartyManifest(partyGroups);
  return total;
}

// Só a cena de batalha (assets/battle + data/generated/battle-assets.json), sem refazer Mochila e tela de Pokémon.
export async function scrapeBattleSceneAssets(): Promise<{ manifest: BattleAssetManifest; total: number }> {
  const versionGroups = {} as BattleAssetManifest["versionGroups"];
  let total = 0;
  for (const game of GAMES) {
    const { set, files } = await scrapeGame(game);
    versionGroups[game.versionGroup] = set;
    total += files.length;
    console.log(`${game.versionGroup}: ${files.length} imagens (${Object.keys(set.backgrounds).length} fundos, ${Object.keys(set.trainerFronts).length} treinadores)`);
  }
  const manifest: BattleAssetManifest = { generatedAt: new Date().toISOString(), versionGroups };
  await writeFileAtomic(path.join(paths.generatedData, "battle-assets.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, total };
}

export async function scrapeBattleAssets(): Promise<BattleAssetManifest> {
  const scene = await scrapeBattleSceneAssets();
  const total = scene.total + (await scrapeAllBagAssets()) + (await scrapeAllPartyAssets());
  console.log(`Total: ${total} imagens -> assets/battle, assets/bag e assets/party, manifestos data/generated/battle-assets.json, bag-assets.json e party-assets.json`);
  return scene.manifest;
}
