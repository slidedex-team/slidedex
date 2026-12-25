import { BELIAL_PIC, MAROGHOST_DEX, belialData } from "../../domain/belial.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { FontFace } from "./font.js";
import { decodeIndexed, decodeRgba, type Rgb, type RgbaImage } from "./image.js";
import { localizeFontFace, localizeImage } from "./localize.js";
import { RED_CODE } from "../look/catalog.js";
import { dressedPhoto } from "../look/render.js";
import { parseSpindaPic, withSpindaSpots } from "../sprites/spinda.js";

export type BattleRenderVersionGroup = "firered-leafgreen" | "emerald";

// B_POSITION_PLAYER_LEFT, B_POSITION_OPPONENT_LEFT, B_POSITION_PLAYER_RIGHT, B_POSITION_OPPONENT_RIGHT
export type DoublesHealthboxPosition = "player" | "opponent" | "player2" | "opponent2";

// Subconjunto de data/generated/battle-assets.json (gerado por tools/scraper/battle/scrapeBattleAssets.ts).
export interface TileStripAsset {
  file: string;
  tiles: number;
}

export interface SpriteSheetAsset {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

/** O treinador de costas: "red@código" é a folha do Red com o visual do site (a Leaf de costas ainda é a do jogo). */
export function trainerBackSheet(set: Pick<BattleAssetSetRef, "trainerBacks">, id: string): SpriteSheetAsset | undefined {
  const [base, code] = id.split("@") as [string, string | undefined];
  const sheet = set.trainerBacks[base];
  return sheet && base === "red" && RED_CODE.test(code ?? "") ? { ...sheet, file: sheet.file + "@" + code } : sheet;
}

/**
 * Quadro do treinador de costas parado (anim 0 de gTrainerBackAnimsPtrTable): sAnim_GeneralFrame3 nos do Emerald (Brendan,
 * May, Steven e Wally, com os braços para baixo) e sAnim_GeneralFrame0 no Red e na Leaf.
 */
export function trainerBackIdleFrame(versionGroup: BattleRenderVersionGroup, id: string): number {
  return versionGroup === "emerald" && !/^(red|leaf)(@|$)/.test(id) ? 3 : 0;
}

export interface FontFaceAsset {
  image: string;
  widths: string;
  cellWidth: number;
  cellHeight: number;
  columns: number;
  glyphHeight: number;
  maxLetterHeight: number;
}

export interface BattleAssetSetRef {
  backgrounds: Record<string, string>;
  /** battle_intro.c: BG3 com 512 px de largura, camada de entrada do BG1 e o terreno que escolhe a BattleIntroSlide; multi é o da Battle Tower */
  intro?: Record<string, { field: string; entry: string; terrain: number; multi?: { opponent: string; player: string } }>;
  textbox: { message: string; action: string; moves: string; y: number };
  healthbox: Record<"player" | "opponent", { file: string; x: number; y: number }>;
  hpBar: { label: string; leftBorder: string; green: TileStripAsset; yellow: TileStripAsset; red: TileStripAsset; tiles: number };
  expBar: TileStripAsset & { length: number };
  status: Record<"player" | "opponent", Record<"psn" | "par" | "slp" | "frz" | "brn", string>>;
  ballCaught: string;
  /** boneco do Substitute (64x64), de frente e de costas */
  substitute?: { front: string; back: string };
  /** Fantasma da Pokémon Tower (só FRLG), 64x64 de frente */
  ghost?: string;
  doubles: {
    // Canto do healthbox de dupla (128x32) de cada posição de batalhador (InitBattlerHealthboxCoords).
    healthbox: Record<DoublesHealthboxPosition, { file: string; x: number; y: number }>;
    status: Record<"player2" | "opponent2", Record<"psn" | "par" | "slp" | "frz" | "brn", string>>;
  };
  balls: Record<string, SpriteSheetAsset>;
  trainerBacks: Record<string, SpriteSheetAsset>;
  trainerFronts: Record<string, string>;
  // gTrainerFrontPicCoords por id de trainerFronts (size em blocos de 8 px)
  trainerFrontCoords: Record<string, { size: number; yOffset: number }>;
  // CreatePartyStatusSummarySprites: barra 128x8 e os 4 tiles das bolas (cheia, vazia, status, desmaiada)
  partySummary: { bar: string; balls: TileStripAsset };
  cursor: string;
  palettes: { textbox: Rgb[][]; menu: Rgb[]; ppText: Rgb[]; healthbox: Rgb[]; healthbar: Rgb[] };
  fonts: { charmap: string; faces: Record<string, FontFaceAsset> };
  picCoords: { front: Record<string, number>; back: Record<string, number>; elevation: Record<string, number> };
}

export interface BattleAssetManifestRef {
  generatedAt: string;
  versionGroups: Record<BattleRenderVersionGroup, BattleAssetSetRef>;
}

export interface LoadedFonts {
  charmap: Record<string, number>;
  faces: Record<string, FontFace>;
}

/** O Belial e o Maroghost (domain/belial.ts) usam os gráficos do FireRed. */
function withBelial(set: BattleAssetSetRef | undefined): void {
  if (!set) return;
  const { front, picCoords } = belialData();
  set.trainerFronts[BELIAL_PIC] = front.file;
  set.trainerFrontCoords[BELIAL_PIC] = { size: front.size, yOffset: front.yOffset };
  for (const side of ["front", "back", "elevation"] as const) set.picCoords[side][MAROGHOST_DEX] = picCoords[side];
}

export class BattleAssets {
  private readonly images = new Map<string, Promise<RgbaImage>>();
  private readonly fonts = new Map<BattleRenderVersionGroup, Promise<LoadedFonts>>();

  constructor(readonly manifest: BattleAssetManifestRef) {}

  static async load(manifestPath = paths.resolve("data/generated/battle-assets.json")): Promise<BattleAssets> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      throw new Error(`Manifesto de batalha não encontrado em ${manifestPath}. Rode "npm run scrape:battle".`);
    }
    const manifest = JSON.parse(raw) as BattleAssetManifestRef;
    withBelial(manifest.versionGroups["firered-leafgreen"]);
    return new BattleAssets(manifest);
  }

  set(versionGroup: BattleRenderVersionGroup): BattleAssetSetRef {
    const set = this.manifest.versionGroups[versionGroup];
    if (!set) throw new Error(`Sem gráficos de batalha para ${versionGroup}`);
    return set;
  }

  // Caminho relativo à raiz do projeto ou absoluto (sprites de Pokémon). "foto.png@código": a foto de frente da Leaf com o visual do site.
  // "front.png#spinda=<personalidade>": o pic do Spinda com as manchas (DrawSpindaSpots).
  image(file: string): Promise<RgbaImage> {
    let cached = this.images.get(file);
    if (!cached) {
      const [base, code] = file.split("@") as [string, string | undefined];
      const spinda = parseSpindaPic(file);
      if (spinda) {
        const png = readFile(path.isAbsolute(spinda.file) ? spinda.file : paths.resolve(spinda.file));
        cached = Promise.all([this.image(spinda.file), png]).then(([image, buffer]) => withSpindaSpots(image, new Uint8Array(buffer), spinda.personality));
      } else if (code !== undefined) {
        const dressed = dressedPhoto(file);
        cached = dressed ? Promise.resolve(dressed) : this.image(base);
      } else {
        const absolute = path.isAbsolute(file) ? file : paths.resolve(file);
        cached = readFile(absolute).then(async (buffer) => localizeImage(file, await decodeRgba(new Uint8Array(buffer))));
      }
      cached.catch(() => this.images.delete(file));
      this.images.set(file, cached);
    }
    return cached;
  }

  fontSet(versionGroup: BattleRenderVersionGroup): Promise<LoadedFonts> {
    let cached = this.fonts.get(versionGroup);
    if (!cached) {
      cached = this.loadFonts(versionGroup);
      this.fonts.set(versionGroup, cached);
    }
    return cached;
  }

  private async loadFonts(versionGroup: BattleRenderVersionGroup): Promise<LoadedFonts> {
    const { fonts } = this.set(versionGroup);
    const charmap = JSON.parse(await readFile(paths.resolve(fonts.charmap), "utf8")) as Record<string, number>;
    const faces: Record<string, FontFace> = {};
    const decoded = new Map<string, ReturnType<typeof decodeIndexed>>();
    for (const [id, face] of Object.entries(fonts.faces)) {
      let image = decoded.get(face.image);
      if (!image) {
        image = decodeIndexed(new Uint8Array(await readFile(paths.resolve(face.image))));
        decoded.set(face.image, image);
      }
      const { widths } = JSON.parse(await readFile(paths.resolve(face.widths), "utf8")) as { widths: number[] };
      faces[id] = { ...face, image, widths };
      localizeFontFace(faces[id]!);
    }
    return { charmap, faces };
  }
}
