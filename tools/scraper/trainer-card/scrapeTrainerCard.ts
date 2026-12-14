import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { AssetWriter } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type Palette, type Rgb } from "../battle/gba.js";
import { DecompSource, type DecompRepo } from "../decomp/source.js";

/**
 * Cartão de Treinador (src/trainer_card.c dos dois decomps).
 * Camadas como na VRAM do jogo (sTrainerCardBgTemplates):
 * - BG2 (prioridade 3): fundo da tela (bg.bin), sempre na paleta 1 -> muda com o gênero (female_bg.pal);
 * - BG0 (prioridade 2): o cartão (front.bin / back.bin / front_link.bin), paleta 0 -> muda com as estrelas;
 * - BG3 (prioridade 1): estrelas, insígnias, marcas das estatísticas do verso, ícones, adesivos e a foto do treinador;
 * - BG1 (prioridade 0): textos.
 * Os tilemaps têm 30 colunas e são copiados para o buffer 32x20 por DrawCardScreenBackground / DrawCardFrontOrBack.
 */
export type TrainerCardVersionGroup = "firered-leafgreen" | "emerald";
export type TrainerCardGender = "male" | "female";

export interface TrainerCardAssetSet {
  source: { repo: DecompRepo; commit: string };
  /** BG2 já com o backdrop (cor 0 da paleta 0) por gênero e estrelas (0..4). */
  background: Record<TrainerCardGender, string[]>;
  /** BG0 (índice 0 transparente) por estrelas (0..4). */
  card: Record<"front" | "back" | "frontLink", string[]>;
  /** Tiles 141/157 do cartão (marca ao lado de alguns números do verso, DrawCardBackStats), 8x16, por gênero e estrelas. */
  statMark: Record<TrainerCardGender, string[]>;
  /** Tile 143 do cartão na paleta 4 (star.pal), DrawStarsAndBadgesOnCard. */
  star: string;
  /** badges.png com a própria paleta (paleta 3): 8 insígnias de 16x16 lado a lado. */
  badges: { file: string; size: number; count: number };
  /** FRLG: stickers.png (4 tipos 16x16) nas paletas stickers1..4 (níveis 1..4): stickers[tipo][nível - 1]. */
  stickers?: string[][];
  /** Foto do cartão (64x64, índice 0 transparente): FRLG = Red/Leaf, Emerald = Brendan/May. */
  trainerPic: Record<TrainerCardGender, string>;
  /** Paleta 15 da janela de texto (TEXT_COLOR_DARK_GRAY = 2, LIGHT_GRAY = 3, RED = 4, LIGHT_RED = 5). */
  textPalette: Rgb[];
}

export interface TrainerCardAssetManifest {
  generatedAt: string;
  versionGroups: Record<TrainerCardVersionGroup, TrainerCardAssetSet>;
}

type PaletteRef = { pal: string } | { png: string };

interface TrainerCardSource {
  versionGroup: TrainerCardVersionGroup;
  repo: DecompRepo;
  dir: string;
  /** sKantoTrainerCardPals / sHoennTrainerCardPals: paletas 0-2 do cartão por número de estrelas. */
  starPalettes: string[];
  textPalette: PaletteRef;
  pics: Record<TrainerCardGender, { png: string; pal: string }>;
  stickers: boolean;
}

const SOURCES: TrainerCardSource[] = [
  {
    versionGroup: "firered-leafgreen",
    repo: "pokefirered",
    dir: "graphics/trainer_card",
    // pokefirered trainer_card.c, sKantoTrainerCardPals: blue (0), green (1), bronze (2), silver (3), gold (4)
    starPalettes: ["blue", "green", "bronze", "silver", "gold"],
    // LoadStdWindowFrameGfx -> LoadMenuMessageWindowGfx(..., BG_PLTT_ID(15)) = GetTextWindowPalette(0) = stdpal_0
    textPalette: { pal: "graphics/text_window/stdpal_0.pal" },
    // CreateTrainerCardTrainerPic: PlayerGenderToFrontTrainerPicId(gender, TRUE) = FACILITY_CLASS_RED / FACILITY_CLASS_LEAF
    pics: {
      male: { png: "graphics/trainers/front_pics/red_front_pic.png", pal: "graphics/trainers/palettes/red.pal" },
      female: { png: "graphics/trainers/front_pics/leaf_front_pic.png", pal: "graphics/trainers/palettes/leaf.pal" },
    },
    stickers: true,
  },
  {
    versionGroup: "emerald",
    repo: "pokeemerald",
    dir: "graphics/trainer_card",
    // pokeemerald trainer_card.c, sHoennTrainerCardPals: green (0), bronze (1), copper (2), silver (3), gold (4)
    starPalettes: ["green", "bronze", "copper", "silver", "gold"],
    // InitBgsAndWindows -> LoadMessageBoxAndBorderGfx -> LoadMessageBoxGfx(..., BG_PLTT_ID(15)) = gMessageBox_Pal
    textPalette: { png: "graphics/text_window/message_box.png" },
    // sTrainerPicFacilityClass[CARD_TYPE_EMERALD] = FACILITY_CLASS_BRENDAN / FACILITY_CLASS_MAY
    pics: {
      male: { png: "graphics/trainers/front_pics/brendan.png", pal: "graphics/trainers/palettes/brendan.pal" },
      female: { png: "graphics/trainers/front_pics/may.png", pal: "graphics/trainers/palettes/may.pal" },
    },
    stickers: false,
  },
];

const GENDERS: TrainerCardGender[] = ["male", "female"];
const STAR_TILE = 143;
const STAT_MARK_TILES = [141, 157];

/** DrawCardScreenBackground / DrawCardFrontOrBack: linha i do tilemap de 30 colunas vai para dst[32 * i + j]; colunas 30-31 recebem ptr[0]. */
export function expandCardTilemap(tilemap: Uint8Array): Uint8Array {
  if (tilemap.length < 30 * 20 * 2) throw new Error(`Tilemap do cartão com ${tilemap.length} bytes (esperado 1200)`);
  const out = new Uint8Array(32 * 20 * 2);
  for (let i = 0; i < 20; i++) {
    for (let j = 0; j < 32; j++) {
      const src = j < 30 ? (30 * i + j) * 2 : 0;
      out[(32 * i + j) * 2] = tilemap[src]!;
      out[(32 * i + j) * 2 + 1] = tilemap[src + 1]!;
    }
  }
  return out;
}

async function scrapeSet(game: TrainerCardSource): Promise<TrainerCardAssetSet> {
  const source = await DecompSource.open(game.repo, path.join(paths.cache, "decomp"), DECOMP_COMMITS[game.repo]);
  const out = new AssetWriter(path.join(paths.assets, "trainer-card", game.versionGroup));
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file));
  const file = (name: string) => `${game.dir}/${name}`;

  const tiles = sliceTiles(await png(file("tiles.png")));
  const starPalettes = await Promise.all(game.starPalettes.map((name) => pal(file(`${name}.pal`))));
  const femaleBg = (await pal(file("female_bg.pal")))[0]!;
  const starPalette = (await pal(file("star.pal")))[0]!;
  // SetTrainerCardBgsAndPals / SetCardBgsAndPals: 3 paletas das estrelas em 0-2, female_bg na 1 se o jogador não for MALE.
  const cardPalettes = (stars: number, gender: TrainerCardGender): Palette[] => {
    const banks = starPalettes[stars]!.slice(0, 3);
    if (gender === "female") banks[1] = femaleBg;
    return banks;
  };
  const tilemap = async (name: string) => expandCardTilemap(await source.readBinary(file(name)));
  const layer = (map: Uint8Array, banks: Palette[]) =>
    crop(renderTilemap({ tiles, tilemap: map, widthTiles: 32, heightTiles: 20, palettes: (slot) => banks[slot] }), 0, 0, 240, 160);

  const bgMap = await tilemap("bg.bin");
  const background = { male: [], female: [] } as Record<TrainerCardGender, string[]>;
  const statMark = { male: [], female: [] } as Record<TrainerCardGender, string[]>;
  // FRLG: DrawCardBackStats usa a paleta 1 (muda com o gênero); Emerald (CARD_TYPE_EMERALD) usa a paleta 0.
  const markSlot = game.versionGroup === "firered-leafgreen" ? 1 : 0;
  for (const gender of GENDERS) {
    for (let stars = 0; stars < 5; stars++) {
      const banks = cardPalettes(stars, gender);
      background[gender].push(await out.write(`background-${gender}-${stars}.png`, fillBackdrop(layer(bgMap, banks), banks[0]![0]!)));
      if (markSlot === 0 && gender === "female") {
        statMark.female.push(statMark.male[stars]!);
        continue;
      }
      statMark[gender].push(await out.write(`stat-mark-${markSlot === 0 ? "" : `${gender}-`}${stars}.png`, renderSprite(tilesToImage(tiles, STAT_MARK_TILES, 1), banks[markSlot])));
    }
  }

  const card = { front: [], back: [], frontLink: [] } as TrainerCardAssetSet["card"];
  const cardFiles = { front: "front.bin", back: "back.bin", frontLink: "front_link.bin" } as const;
  for (const side of ["front", "back", "frontLink"] as const) {
    const map = await tilemap(cardFiles[side]);
    const name = side === "frontLink" ? "front-link" : side;
    for (let stars = 0; stars < 5; stars++) card[side].push(await out.write(`card-${name}-${stars}.png`, layer(map, cardPalettes(stars, "male"))));
  }

  const badgeSheet = await png(file("badges.png"));
  const badgeImage = renderSprite(badgeSheet, badgeSheet.palette.slice(0, 16));
  const set: TrainerCardAssetSet = {
    source: { repo: game.repo, commit: source.commit },
    background,
    card,
    statMark,
    star: await out.write("star.png", renderSprite(tilesToImage(tiles, [STAR_TILE], 1), starPalette)),
    badges: { file: await out.write("badges.png", badgeImage), size: 16, count: badgeSheet.width / 16 },
    trainerPic: { male: "", female: "" },
    textPalette: [],
  };

  if (game.stickers) {
    // LoadStickerGfx: stickers.png nos tiles 320+ da BG3, paletas stickers1..4 nos slots 11-14.
    // PrintStickersOnCard: adesivo do tipo i = tiles i * 4 + 320 .. + 3 (2x2), paleta sStickerPalSlots[nível - 1].
    const stickerTiles = sliceTiles(await png(file("stickers.png")));
    const stickerPalettes = await Promise.all([1, 2, 3, 4].map(async (level) => (await pal(file(`stickers${level}.pal`)))[0]!));
    set.stickers = [];
    for (let type = 0; type < stickerTiles.length / 4; type++) {
      const row: string[] = [];
      for (let level = 1; level <= 4; level++) {
        row.push(await out.write(`sticker-${type}-${level}.png`, renderSprite(tilesToImage(stickerTiles, [0, 1, 2, 3].map((n) => type * 4 + n), 2), stickerPalettes[level - 1])));
      }
      set.stickers.push(row);
    }
  }

  for (const gender of GENDERS) {
    const pic = game.pics[gender];
    const image = await png(pic.png);
    // CreateTrainerCardSprite: BlitBitmapRectToWindow do quadro 64x64 (o índice 0 fica transparente na janela).
    set.trainerPic[gender] = await out.write(`trainer-${gender}.png`, renderSprite(image, (await pal(pic.pal))[0], { x: 0, y: 0, width: 64, height: 64 }));
  }

  const text = game.textPalette;
  set.textPalette = "pal" in text ? (await pal(text.pal))[0]! : (await png(text.png)).palette.slice(0, 16);
  console.log(`Cartão de Treinador ${game.versionGroup}: ${out.files.length} imagens`);
  return set;
}

export async function scrapeTrainerCardAssets(): Promise<TrainerCardAssetManifest> {
  const versionGroups = {} as TrainerCardAssetManifest["versionGroups"];
  for (const game of SOURCES) versionGroups[game.versionGroup] = await scrapeSet(game);
  const manifest: TrainerCardAssetManifest = { generatedAt: new Date().toISOString(), versionGroups };
  await writeFileAtomic(path.join(paths.generatedData, "trainer-card-assets.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log("Cartão de Treinador -> assets/trainer-card, manifesto data/generated/trainer-card-assets.json");
  return manifest;
}

if (process.argv[1]?.endsWith("scrapeTrainerCard.ts")) await scrapeTrainerCardAssets();
