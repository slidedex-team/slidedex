import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { AssetWriter } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { decodeIndexedPng, parseJascPalette, renderSprite, sliceTiles, type IndexedImage, type Palette, type RgbaImage, type Rgb } from "../battle/gba.js";
import { parseDefines, parseDesignatedArray, parseStruct } from "../decomp/cparse.js";
import { DecompSource, type DecompRepo } from "../decomp/source.js";

/**
 * Tela de resumo do Pokémon (src/pokemon_summary_screen.c dos dois decomps).
 * O fundo de cada página é montado em tempo de execução como na VRAM: tiles 4bpp (.4bpp) + tilemaps (.bin, entradas u16
 * little-endian em blocos de 32 colunas) + paletas. Os sprites pequenos (barras, ícones, cursor) saem prontos em PNG
 * com a paleta que o jogo carrega para eles.
 */
export type SummaryVersionGroup = "firered-leafgreen" | "emerald";

/** Folha com quadros do mesmo tamanho empilhados (vertical) ou lado a lado (horizontal). */
export interface SummarySheet {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  direction: "vertical" | "horizontal";
}

export interface SummaryFrlgAssets {
  /** gSummaryScreen_Bg_Gfx (graphics/summary_screen/bg.png) como tiles 4bpp. */
  tiles: string;
  /** gSummaryScreen_Bg_Pal: 7 bancos (0-4 normais; 5 e 6 entram nos slots 1 e 0 quando o Pokémon é shiny). */
  bgPalettes: Rgb[][];
  /** Tilemaps 32 colunas: páginas (BG1/BG2) e fundos da BG3 (moves_info_page / moves_page). */
  tilemaps: Record<"pageInfo" | "pageSkills" | "pageMoves" | "pageMovesInfo" | "pageEgg" | "bgMovesInfoPage" | "bgMovesPage", string>;
  /** Paletas de texto: 6 = gMenuInfoElements2_Pal (pokemon_types.pal), 7 = text_header.pal, 8 = text_moves.pal. */
  textPalettes: Record<"6" | "7" | "8", Rgb[]>;
  /** hp_bar.png (12 quadros 8x8) nas paletas sHpBarPals (verde = exp_bar.gbapal, amarela, vermelha). */
  hpBar: Record<"green" | "yellow" | "red", SummarySheet>;
  /** exp_bar.png (12 quadros 8x8) com gSummaryScreen_HpExpBar_Pal. */
  expBar: SummarySheet;
  /** status_ailment_icons.png: 8 quadros 32x8 (PSN, PRZ, SLP, FRZ, BRN, PKRS, FNT, vazio). */
  statusIcons: SummarySheet;
  /** shiny_star.png, quadro 1 (sStarObjAnim0 = ANIMCMD_FRAME(1, 20)). */
  shinyStar: string;
  /** pokerus_cured.png (8x8). */
  pokerusCured: string;
  /** move_selection_cursor_left/right.png, quadro vermelho (tile 0) e azul (tile 0x20), 64x32 cada. */
  moveCursor: Record<"left" | "right", Record<"red" | "blue", string>>;
  /** graphics/misc/mon_markings.png com sMonMarkingSpritePalette: 16 combinações 32x8. */
  markings: SummarySheet;
  /** menu_info.png (sMenuInfoIcons de list_menu.c) na paleta 6: ícones de tipo 32x12. */
  typeIcons: Record<string, string>;
  /** keypad_icons.png (sKeypadIcons de text.c) na paleta 7 da janela dos controles. */
  keypadIcons: Record<"aButton" | "dpadLeft" | "dpadRight" | "dpadUpDown" | "dpadLeftRight", { file: string; width: number }>;
}

export interface SummaryContestMove {
  /** CONTEST_CATEGORY_* em minúsculas (cool, beauty, cute, smart, tough). */
  category: string;
  /** CONTEST_EFFECT_* da tabela gContestMoves. */
  effect: string;
}

export interface SummaryContestEffect {
  appeal: number;
  jam: number;
  /** gContestEffectDescriptionPointers (inglês, data/text/contest_strings.inc). */
  description: string;
}

export interface SummaryEmeraldAssets {
  /** gSummaryScreen_Gfx (graphics/summary_screen/tiles.png) como tiles 4bpp. */
  tiles: string;
  /** gSummaryScreen_Pal (8 bancos) + banco 8 com gPPTextPalette nas cores 1-15 (LoadPalette(..., BG_PLTT_ID(8) + 1, ...)). */
  bgPalettes: Rgb[][];
  tilemaps: Record<"pageInfo" | "pageInfoEgg" | "pageSkills" | "pageBattleMoves" | "pageContestMoves" | "effectBattle" | "effectContest" | "effectCancel" | "status", string>;
  /** gStatusGfx_Icons (graphics/interface/status_icons.png): 7 quadros 32x8 (PSN, PAR, SLP, FRZ, BRN, PKRS, FNT). */
  statusIcons: SummarySheet;
  /** gSummaryMoveSelect_Gfx: quadros 16x16 (esquerda = tile 16, meio = tile 20; a direita é a esquerda espelhada). */
  moveSelector: SummarySheet;
  /** gMoveTypes_Gfx: tipos (TYPE_*) e categorias de concurso, 32x16, cada um na paleta de sMoveTypeToOamPaletteNum. */
  typeIcons: Record<string, string>;
  /** graphics/interface/mon_markings.png com sMarkings_Pal (summary_screen/markings.pal): 16 combinações 32x8. */
  markings: SummarySheet;
  /** sButtons_Gfx (a_button.png / b_button.png) na paleta 7 das janelas de prompt. */
  buttons: Record<"a" | "b", string>;
  /** gContestMoves por golpe (nome do data/generated/gen3/moves.json) e gContestEffects por efeito. */
  contestMoves: Record<string, SummaryContestMove>;
  contestEffects: Record<string, SummaryContestEffect>;
}

export interface SummaryAssetManifest {
  generatedAt: string;
  source: Record<DecompRepo, string>;
  /** Espécies (nº nacional) com gSpeciesInfo[].noFlip = TRUE: as demais aparecem espelhadas (hFlip) no resumo. */
  noFlip: Record<SummaryVersionGroup, number[]>;
  versionGroups: {
    "firered-leafgreen": SummaryFrlgAssets;
    emerald: SummaryEmeraldAssets;
  };
}

/** Tiles 8x8 de 4 bits -> formato .4bpp do gbagfx (32 bytes por tile, pixel da esquerda no nibble baixo). */
export function encode4bpp(tiles: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(tiles.length * 32);
  tiles.forEach((tile, n) => {
    for (let i = 0; i < 32; i++) out[n * 32 + i] = (tile[i * 2]! & 0xf) | ((tile[i * 2 + 1]! & 0xf) << 4);
  });
  return out;
}

/** gSpeciesInfo[SPECIES_*].noFlip = TRUE (species_info.h) -> constantes SPECIES_*. */
export function parseNoFlipSpecies(speciesInfo: string): string[] {
  const out: string[] = [];
  for (const [key, value] of parseDesignatedArray(speciesInfo, "gSpeciesInfo")) {
    if (parseStruct(value).noFlip === "TRUE") out.push(key);
  }
  return out;
}

/** Linhas `.string "..."` de cada rótulo de um .inc (data/text/contest_strings.inc), juntando as quebras do jogo. */
export function parseIncStrings(source: string): Map<string, string> {
  const strings = new Map<string, string>();
  let label: string | undefined;
  for (const raw of source.split(/\r?\n/)) {
    const labelMatch = /^(\w+)::?\s*$/.exec(raw.trim());
    if (labelMatch) {
      label = labelMatch[1]!;
      strings.set(label, "");
      continue;
    }
    const text = /^\s*\.string\s+"((?:[^"\\]|\\.)*)"/.exec(raw);
    if (label && text) strings.set(label, strings.get(label)! + text[1]!);
  }
  for (const [key, value] of strings) strings.set(key, value.replace(/\$$/, "").replace(/\\[nlp]/g, "\n"));
  return strings;
}

const TYPE_ORDER = ["normal", "fighting", "flying", "poison", "ground", "rock", "bug", "ghost", "steel", "mystery", "fire", "water", "grass", "electric", "psychic", "ice", "dragon", "dark"] as const;

// pokefirered list_menu.c sMenuInfoIcons: [TYPE_X + 1] = { largura, altura, offset em tiles no menu_info.png }.
const FRLG_TYPE_ICON_OFFSETS: Record<(typeof TYPE_ORDER)[number], number> = {
  normal: 0x20,
  fighting: 0x64,
  flying: 0x60,
  poison: 0x80,
  ground: 0x48,
  rock: 0x44,
  bug: 0x6c,
  ghost: 0x68,
  steel: 0x88,
  mystery: 0xa4,
  fire: 0x24,
  water: 0x28,
  grass: 0x2c,
  electric: 0x40,
  psychic: 0x84,
  ice: 0x4c,
  dragon: 0xa0,
  dark: 0x8c,
};

// pokefirered text.c sKeypadIcons: { tileOffset, largura, altura 12 } no keypad_icons.png (128 px de largura).
const FRLG_KEYPAD_ICONS = {
  aButton: { tile: 0x0, width: 8 },
  dpadUpDown: { tile: 0x20, width: 8 },
  dpadLeft: { tile: 0xe, width: 8 },
  dpadRight: { tile: 0xf, width: 8 },
  dpadLeftRight: { tile: 0x21, width: 8 },
} as const;

// pokeemerald pokemon_summary_screen.c sMoveTypeToOamPaletteNum: paleta OBJ 13/14/15 = move_types_1/2/3.pal.
const EMERALD_TYPE_PALETTE: Record<string, 1 | 2 | 3> = {
  normal: 1,
  fighting: 1,
  flying: 2,
  poison: 2,
  ground: 1,
  rock: 1,
  bug: 3,
  ghost: 2,
  steel: 1,
  mystery: 3,
  fire: 1,
  water: 2,
  grass: 3,
  electric: 1,
  psychic: 2,
  ice: 2,
  dragon: 3,
  dark: 1,
  cool: 1,
  beauty: 2,
  cute: 2,
  smart: 3,
  tough: 1,
};

// graphics_file_rules.mk: move_types.4bpp = $(types) + contest_$(contest_types), um PNG 32x16 por tipo.
const EMERALD_TYPE_FILES: Record<string, string> = {
  ...Object.fromEntries(TYPE_ORDER.map((type) => [type, type === "fighting" ? "fight" : type])),
  cool: "contest_cool",
  beauty: "contest_beauty",
  cute: "contest_cute",
  smart: "contest_smart",
  tough: "contest_tough",
};

/** Recorta uma região (em pixels) de uma imagem indexada. */
function region(image: IndexedImage, x: number, y: number, width: number, height: number): IndexedImage {
  const indices = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) indices[row * width + col] = image.indices[(y + row) * image.width + x + col]! & 0xf;
  return { width, height, indices, palette: image.palette };
}

function banks(palette: Palette, count: number): Rgb[][] {
  const out: Rgb[][] = [];
  for (let i = 0; i < count; i++) out.push(palette.slice(i * 16, i * 16 + 16).map((color) => [...color] as Rgb));
  return out;
}

/** SPECIES_* -> nº nacional (include/constants/species.h + gen3Index do data/generated/gen3/species.json). */
async function speciesToDex(source: DecompSource): Promise<(constant: string) => number> {
  const defines = parseDefines(await source.read("include/constants/species.h"));
  const species = JSON.parse(await readFile(path.join(paths.gen3Data, "species.json"), "utf8")) as { dex: number; gen3Index: number }[];
  const byIndex = new Map(species.map((entry) => [entry.gen3Index, entry.dex]));
  return (constant) => {
    const index = defines.get(constant);
    const dex = index === undefined ? undefined : byIndex.get(index);
    if (dex === undefined) throw new Error(`Espécie ${constant} sem nº nacional`);
    return dex;
  };
}

async function noFlipDex(source: DecompSource): Promise<number[]> {
  const toDex = await speciesToDex(source);
  return parseNoFlipSpecies(await source.read("src/data/pokemon/species_info.h")).map(toDex).sort((a, b) => a - b);
}

async function open(repo: DecompRepo): Promise<DecompSource> {
  return DecompSource.open(repo, path.join(paths.cache, "decomp"), DECOMP_COMMITS[repo]);
}

async function scrapeFrlg(source: DecompSource): Promise<SummaryFrlgAssets> {
  const out = new AssetWriter(path.join(paths.assets, "summary", "firered-leafgreen"));
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file))[0]!;
  const dir = "graphics/summary_screen";
  const write = (name: string, image: RgbaImage) => out.write(name, image);

  // PokeSum_HandleLoadBgGfx: DecompressAndCopyTileDataToVram(2, gSummaryScreen_Bg_Gfx) + gSummaryScreen_Bg_Pal.
  const bg = await png(`${dir}/bg.png`);
  const tiles = await out.writeRaw("bg.4bpp", encode4bpp(sliceTiles(bg)));
  const bin = async (name: string) => out.writeRaw(`${name}.bin`, await source.readBinary(`${dir}/${name}.bin`));
  const tilemaps: SummaryFrlgAssets["tilemaps"] = {
    pageInfo: await bin("page_info"),
    pageSkills: await bin("page_skills"),
    pageMoves: await bin("page_moves"),
    pageMovesInfo: await bin("page_moves_info"),
    pageEgg: await bin("page_egg"),
    bgMovesInfoPage: await bin("moves_info_page"),
    bgMovesPage: await bin("moves_page"),
  };

  const textPalettes = {
    // ListMenuLoadStdPalAt(BG_PLTT_ID(6), 1) = gMenuInfoElements2_Pal; sTextHeaderPalette (7); sTextMovesPalette (8).
    "6": await pal("graphics/interface/pokemon_types.pal"),
    "7": await pal(`${dir}/text_header.pal`),
    "8": await pal(`${dir}/text_moves.pal`),
  };

  // CreateHpBarObjs / CreateExpBarObjs: 12 quadros 8x8 (sHpOrExpBarAnimTable); sHpBarPals = {exp_bar, amarela, vermelha}.
  const hpBarImage = await png(`${dir}/hp_bar.png`);
  const expBarImage = await png(`${dir}/exp_bar.png`);
  const hpExpPalette = expBarImage.palette.slice(0, 16);
  const strip = async (name: string, image: IndexedImage, palette: Palette): Promise<SummarySheet> => ({
    file: await write(name, renderSprite(image, palette)),
    frameWidth: 8,
    frameHeight: 8,
    frames: image.width / 8,
    direction: "horizontal",
  });
  const hpBar = {
    green: await strip("hp-bar-green.png", hpBarImage, hpExpPalette),
    yellow: await strip("hp-bar-yellow.png", hpBarImage, await pal(`${dir}/hp_bar_yellow.pal`)),
    red: await strip("hp-bar-red.png", hpBarImage, await pal(`${dir}/hp_bar_red.pal`)),
  };
  const expBar = await strip("exp-bar.png", expBarImage, hpExpPalette);

  const statusImage = await png(`${dir}/status_ailment_icons.png`);
  const statusIcons: SummarySheet = { file: await write("status-icons.png", renderSprite(statusImage)), frameWidth: 32, frameHeight: 8, frames: statusImage.height / 8, direction: "vertical" };

  const star = await png(`${dir}/shiny_star.png`);
  const shinyStar = await write("shiny-star.png", renderSprite(region(star, 0, 8, 8, 8), star.palette.slice(0, 16)));
  const pokerusCured = await write("pokerus-cured.png", renderSprite(await png(`${dir}/pokerus_cured.png`)));

  const cursorPalette = await pal(`${dir}/move_selection_cursor.pal`);
  const moveCursor = {} as SummaryFrlgAssets["moveCursor"];
  for (const side of ["left", "right"] as const) {
    const image = await png(`${dir}/move_selection_cursor_${side}.png`);
    // sMoveSelectionCursorOamAnim_Red = ANIMCMD_FRAME(0) e _Blue = ANIMCMD_FRAME(0x20): sprite 64x32 em mapeamento 1D.
    moveCursor[side] = {
      red: await write(`move-cursor-${side}-red.png`, renderSprite(region(image, 0, 0, 64, 32), cursorPalette)),
      blue: await write(`move-cursor-${side}-blue.png`, renderSprite(region(image, 0, 32, 64, 32), cursorPalette)),
    };
  }

  // mon_markings.c CreateMarkingComboSprite: sMonMarkings_Gfx (graphics/misc/mon_markings.png), 0x80 bytes (32x8) por combinação.
  const markingImage = await png("graphics/misc/mon_markings.png");
  if (markingImage.width !== 32) throw new Error(`mon_markings.png com ${markingImage.width} px de largura (esperado 32)`);
  const markings: SummarySheet = {
    file: await write("markings.png", renderSprite(markingImage, await pal(`${dir}/marking.pal`))),
    frameWidth: 32,
    frameHeight: 8,
    frames: markingImage.height / 8,
    direction: "vertical",
  };

  // BlitMenuInfoIcon: BlitBitmapRectToWindow do menu_info.png (128 px de largura) a partir de offset * 32 bytes.
  const menuInfo = await png("graphics/interface/menu_info.png");
  const typeIcons: Record<string, string> = {};
  for (const type of TYPE_ORDER) {
    const offset = FRLG_TYPE_ICON_OFFSETS[type];
    typeIcons[type] = await write(`type-${type}.png`, renderSprite(region(menuInfo, (offset % 16) * 8, Math.floor(offset / 16) * 8, 32, 12), textPalettes["6"]));
  }

  // DrawKeypadIcon: BlitBitmapRectToWindow do keypad_icons.png (128 px) com largura x 12 a partir de tileOffset * 32 bytes.
  const keypad = await png("graphics/fonts/keypad_icons.png");
  const keypadIcons = {} as SummaryFrlgAssets["keypadIcons"];
  for (const [name, icon] of Object.entries(FRLG_KEYPAD_ICONS) as [keyof typeof FRLG_KEYPAD_ICONS, { tile: number; width: number }][]) {
    const image = region(keypad, (icon.tile % 16) * 8, Math.floor(icon.tile / 16) * 8, icon.width, 12);
    keypadIcons[name] = { file: await write(`keypad-${name}.png`, renderSprite(image, textPalettes["7"])), width: icon.width };
  }

  console.log(`Resumo firered-leafgreen: ${out.files.length} arquivos`);
  return {
    tiles,
    bgPalettes: banks(bg.palette, Math.floor(bg.palette.length / 16)),
    tilemaps,
    textPalettes,
    hpBar,
    expBar,
    statusIcons,
    shinyStar,
    pokerusCured,
    moveCursor,
    markings,
    typeIcons,
    keypadIcons,
  };
}

async function scrapeContest(source: DecompSource): Promise<Pick<SummaryEmeraldAssets, "contestMoves" | "contestEffects">> {
  const moveDefines = parseDefines(await source.read("include/constants/moves.h"));
  const moves = JSON.parse(await readFile(path.join(paths.gen3Data, "moves.json"), "utf8")) as { id: number; name: string }[];
  const moveName = new Map(moves.map((move) => [move.id, move.name]));
  const contestFile = await source.read("src/data/contest_moves.h");
  const contestMoves: Record<string, SummaryContestMove> = {};
  for (const [key, value] of parseDesignatedArray(contestFile, "gContestMoves")) {
    const fields = parseStruct(value);
    const id = moveDefines.get(key);
    const name = id === undefined ? undefined : moveName.get(id);
    if (!name || !fields.effect || !fields.contestCategory) continue;
    contestMoves[name] = { category: fields.contestCategory.replace(/^CONTEST_CATEGORY_/, "").toLowerCase(), effect: fields.effect };
  }

  const strings = parseIncStrings(await source.read("data/text/contest_strings.inc"));
  const pointers = parseDesignatedArray(await source.read("src/data/contest_text_tables.h"), "gContestEffectDescriptionPointers");
  const contestEffects: Record<string, SummaryContestEffect> = {};
  for (const [key, value] of parseDesignatedArray(contestFile, "gContestEffects")) {
    const fields = parseStruct(value);
    const label = pointers.get(key);
    contestEffects[key] = { appeal: Number(fields.appeal ?? 0), jam: Number(fields.jam ?? 0), description: (label && strings.get(label)) || "" };
  }
  return { contestMoves, contestEffects };
}

async function scrapeEmerald(source: DecompSource): Promise<SummaryEmeraldAssets> {
  const out = new AssetWriter(path.join(paths.assets, "summary", "emerald"));
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file))[0]!;
  const dir = "graphics/summary_screen";
  const write = (name: string, image: RgbaImage) => out.write(name, image);

  // DecompressGraphics: gSummaryScreen_Gfx na BG1-3 (charBase 2), LoadCompressedPalette(gSummaryScreen_Pal, 0, 8 * 32)
  // e LoadPalette(&gPPTextPalette, BG_PLTT_ID(8) + 1, 15 cores).
  const tileImage = await png(`${dir}/tiles.png`);
  const tiles = await out.writeRaw("tiles.4bpp", encode4bpp(sliceTiles(tileImage)));
  const bgPalettes = banks(tileImage.palette, 8);
  const ppText = await pal("graphics/battle_interface/text_pp.pal");
  bgPalettes.push([[0, 0, 0], ...ppText.slice(0, 15).map((color) => [...color] as Rgb)]);

  const bin = async (name: string) => out.writeRaw(`${name}.bin`, await source.readBinary(`${dir}/${name}.bin`));
  const tilemaps: SummaryEmeraldAssets["tilemaps"] = {
    pageInfo: await bin("page_info"),
    pageInfoEgg: await bin("page_info_egg"),
    pageSkills: await bin("page_skills"),
    pageBattleMoves: await bin("page_battle_moves"),
    pageContestMoves: await bin("page_contest_moves"),
    effectBattle: await bin("effect_battle"),
    effectContest: await bin("effect_contest"),
    effectCancel: await bin("effect_cancel"),
    status: await bin("status_tilemap"),
  };

  // sStatusIconsSpriteSheet.size = 0x380: 7 quadros 32x8 (sSpriteAnimTable_StatusCondition).
  const statusImage = await png("graphics/interface/status_icons.png");
  const statusIcons: SummarySheet = { file: await write("status-icons.png", renderSprite(statusImage)), frameWidth: 32, frameHeight: 8, frames: 7, direction: "vertical" };

  const selectorImage = await png(`${dir}/move_select.png`);
  const moveSelector: SummarySheet = { file: await write("move-selector.png", renderSprite(selectorImage)), frameWidth: 16, frameHeight: 16, frames: selectorImage.height / 16, direction: "vertical" };

  const typePalettes = { 1: await pal("graphics/types/move_types_1.pal"), 2: await pal("graphics/types/move_types_2.pal"), 3: await pal("graphics/types/move_types_3.pal") };
  const typeIcons: Record<string, string> = {};
  for (const [type, file] of Object.entries(EMERALD_TYPE_FILES)) {
    typeIcons[type] = await write(`type-${type}.png`, renderSprite(await png(`graphics/types/${file}.png`), typePalettes[EMERALD_TYPE_PALETTE[type]!]));
  }

  // CreateMonMarkingsSprite: CreateMonMarkingAllCombosSprite com sMarkings_Pal (graphics/summary_screen/markings.pal).
  const markingImage = await png("graphics/interface/mon_markings.png");
  if (markingImage.width !== 32) throw new Error(`mon_markings.png com ${markingImage.width} px de largura (esperado 32)`);
  const markings: SummarySheet = {
    file: await write("markings.png", renderSprite(markingImage, await pal(`${dir}/markings.pal`))),
    frameWidth: 32,
    frameHeight: 8,
    frames: markingImage.height / 8,
    direction: "vertical",
  };

  // PrintAOrBButtonIcon: BlitBitmapToWindow 16x16 nas janelas de prompt (paleta 7).
  const button = async (name: "a" | "b") => write(`button-${name}.png`, renderSprite(await png(`${dir}/${name}_button.png`), bgPalettes[7]));

  console.log(`Resumo emerald: ${out.files.length} arquivos`);
  return {
    tiles,
    bgPalettes,
    tilemaps,
    statusIcons,
    moveSelector,
    typeIcons,
    markings,
    buttons: { a: await button("a"), b: await button("b") },
    ...(await scrapeContest(source)),
  };
}

export async function scrapeSummaryAssets(): Promise<SummaryAssetManifest> {
  const frlg = await open("pokefirered");
  const emerald = await open("pokeemerald");
  const manifest: SummaryAssetManifest = {
    generatedAt: new Date().toISOString(),
    source: { pokefirered: frlg.commit, pokeemerald: emerald.commit },
    noFlip: { "firered-leafgreen": await noFlipDex(frlg), emerald: await noFlipDex(emerald) },
    versionGroups: { "firered-leafgreen": await scrapeFrlg(frlg), emerald: await scrapeEmerald(emerald) },
  };
  await writeFileAtomic(path.join(paths.generatedData, "summary-assets.json"), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log("Resumo do Pokémon -> assets/summary, manifesto data/generated/summary-assets.json");
  return manifest;
}

if (process.argv[1]?.endsWith("scrapeSummary.ts")) await scrapeSummaryAssets();
