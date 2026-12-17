import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { FontFace } from "./font.js";
import { decodeIndexed, decodeRgba, type Rgb, type RgbaImage } from "./image.js";
import { localizeFontFace, localizeImage } from "./localize.js";
import { decodeLook, lookTarget } from "../campaign/look.js";
import { dressPicture } from "../campaign/lookPhoto.js";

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

/** O treinador de costas: "red@código" é o Red com o visual do site (a mesma folha, com as cores trocadas). */
export function trainerBackSheet(set: Pick<BattleAssetSetRef, "trainerBacks">, id: string): SpriteSheetAsset | undefined {
  const [base, code] = id.split("@") as [string, string | undefined];
  const sheet = set.trainerBacks[base];
  return sheet && code ? { ...sheet, file: sheet.file + "@" + code } : sheet;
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
  /** battle_intro.c: BG3 com 512 px de largura, camada de entrada do BG1 e o terreno que escolhe a BattleIntroSlide */
  intro?: Record<string, { field: string; entry: string; terrain: number }>;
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
    return new BattleAssets(JSON.parse(raw) as BattleAssetManifestRef);
  }

  set(versionGroup: BattleRenderVersionGroup): BattleAssetSetRef {
    const set = this.manifest.versionGroups[versionGroup];
    if (!set) throw new Error(`Sem gráficos de batalha para ${versionGroup}`);
    return set;
  }

  // Caminho relativo à raiz do projeto ou absoluto (sprites de Pokémon). "foto.png@código": a foto do jogador com o visual do site.
  image(file: string): Promise<RgbaImage> {
    let cached = this.images.get(file);
    if (!cached) {
      const [base, code] = file.split("@") as [string, string | undefined];
      if (code !== undefined) {
        const target = lookTarget(base);
        const look = decodeLook(code);
        cached = this.image(base).then((image) => (target && look ? dressPicture(image, target, look, base) : image));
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
