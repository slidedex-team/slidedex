import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { BattleAssets } from "../battle-render/assets.js";
import type { Rgb } from "../battle-render/image.js";
import { decode4bpp } from "./vram.js";

export type SummaryVersionGroup = "firered-leafgreen" | "emerald";

export interface SummarySheetRef {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  direction: "vertical" | "horizontal";
}

// Subconjunto de data/generated/summary-assets.json (gerado por tools/scraper/summary/scrapeSummary.ts).
export interface SummaryFrlgAssetsRef {
  tiles: string;
  bgPalettes: Rgb[][];
  tilemaps: Record<"pageInfo" | "pageSkills" | "pageMoves" | "pageMovesInfo" | "pageEgg" | "bgMovesInfoPage" | "bgMovesPage", string>;
  textPalettes: Record<"6" | "7" | "8", Rgb[]>;
  hpBar: Record<"green" | "yellow" | "red", SummarySheetRef>;
  expBar: SummarySheetRef;
  statusIcons: SummarySheetRef;
  shinyStar: string;
  pokerusCured: string;
  moveCursor: Record<"left" | "right", Record<"red" | "blue", string>>;
  markings: SummarySheetRef;
  typeIcons: Record<string, string>;
  keypadIcons: Record<"aButton" | "dpadLeft" | "dpadRight" | "dpadUpDown" | "dpadLeftRight", { file: string; width: number }>;
}

export interface SummaryContestMoveRef {
  category: string;
  effect: string;
}

export interface SummaryContestEffectRef {
  appeal: number;
  jam: number;
  description: string;
}

export interface SummaryEmeraldAssetsRef {
  tiles: string;
  bgPalettes: Rgb[][];
  tilemaps: Record<"pageInfo" | "pageInfoEgg" | "pageSkills" | "pageBattleMoves" | "pageContestMoves" | "effectBattle" | "effectContest" | "effectCancel" | "status", string>;
  statusIcons: SummarySheetRef;
  moveSelector: SummarySheetRef;
  typeIcons: Record<string, string>;
  markings: SummarySheetRef;
  buttons: Record<"a" | "b", string>;
  contestMoves: Record<string, SummaryContestMoveRef>;
  contestEffects: Record<string, SummaryContestEffectRef>;
}

export interface SummaryAssetManifestRef {
  generatedAt: string;
  noFlip: Record<SummaryVersionGroup, number[]>;
  versionGroups: {
    "firered-leafgreen": SummaryFrlgAssetsRef;
    emerald: SummaryEmeraldAssetsRef;
  };
}

// Gráficos da tela de resumo + fontes, bolas e cache de imagens compartilhados com a cena de batalha.
export class SummaryAssets {
  private readonly binaries = new Map<string, Promise<Uint8Array>>();
  private readonly tilesets = new Map<string, Promise<Uint8Array>>();

  constructor(
    readonly manifest: SummaryAssetManifestRef,
    readonly battle: BattleAssets,
  ) {}

  static async load(manifestPath = paths.resolve("data/generated/summary-assets.json"), battle?: BattleAssets): Promise<SummaryAssets> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      throw new Error(`Manifesto da tela de resumo não encontrado em ${manifestPath}. Rode "npm run assets".`);
    }
    return new SummaryAssets(JSON.parse(raw) as SummaryAssetManifestRef, battle ?? (await BattleAssets.load()));
  }

  frlg(): SummaryFrlgAssetsRef {
    return this.manifest.versionGroups["firered-leafgreen"];
  }

  emerald(): SummaryEmeraldAssetsRef {
    return this.manifest.versionGroups.emerald;
  }

  /** Arquivo binário (tilemap .bin) relativo à raiz do projeto. */
  binary(file: string): Promise<Uint8Array> {
    let cached = this.binaries.get(file);
    if (!cached) {
      cached = readFile(paths.resolve(file)).then((buffer) => new Uint8Array(buffer));
      cached.catch(() => this.binaries.delete(file));
      this.binaries.set(file, cached);
    }
    return cached;
  }

  /** Tiles .4bpp já expandidos para 64 índices de cor por tile. */
  tileset(file: string): Promise<Uint8Array> {
    let cached = this.tilesets.get(file);
    if (!cached) {
      cached = this.binary(file).then(decode4bpp);
      cached.catch(() => this.tilesets.delete(file));
      this.tilesets.set(file, cached);
    }
    return cached;
  }
}
