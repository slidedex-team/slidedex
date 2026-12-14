import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { BattleAssets } from "../battle-render/assets.js";
import type { Rgb } from "../battle-render/image.js";

export type TrainerCardVersionGroup = "firered-leafgreen" | "emerald";
export type TrainerCardGender = "male" | "female";

// Subconjunto de data/generated/trainer-card-assets.json (gerado por tools/scraper/trainer-card/scrapeTrainerCard.ts).
export interface TrainerCardAssetSetRef {
  background: Record<TrainerCardGender, string[]>;
  card: Record<"front" | "back" | "frontLink", string[]>;
  statMark: Record<TrainerCardGender, string[]>;
  star: string;
  badges: { file: string; size: number; count: number };
  stickers?: string[][];
  trainerPic: Record<TrainerCardGender, string>;
  textPalette: Rgb[];
}

export interface TrainerCardAssetManifestRef {
  generatedAt: string;
  versionGroups: Record<TrainerCardVersionGroup, TrainerCardAssetSetRef>;
}

// Gráficos do Cartão de Treinador + fontes/cache de imagens compartilhados com a cena de batalha.
export class TrainerCardAssets {
  constructor(
    readonly manifest: TrainerCardAssetManifestRef,
    readonly battle: BattleAssets,
  ) {}

  static async load(manifestPath = paths.resolve("data/generated/trainer-card-assets.json"), battle?: BattleAssets): Promise<TrainerCardAssets> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      throw new Error(`Manifesto do Cartão de Treinador não encontrado em ${manifestPath}. Rode "npm run assets".`);
    }
    return new TrainerCardAssets(JSON.parse(raw) as TrainerCardAssetManifestRef, battle ?? (await BattleAssets.load()));
  }

  set(versionGroup: TrainerCardVersionGroup): TrainerCardAssetSetRef {
    const set = this.manifest.versionGroups[versionGroup];
    if (!set) throw new Error(`Sem gráficos do Cartão de Treinador para ${versionGroup}`);
    return set;
  }
}
