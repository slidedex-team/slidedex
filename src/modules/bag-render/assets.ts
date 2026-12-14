import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { BattleAssets, type BattleRenderVersionGroup } from "../battle-render/assets.js";
import type { Rgb } from "../battle-render/image.js";

export type BagPocket = "items" | "key-items" | "poke-balls" | "tm-hm" | "berries";
export type BagGender = "male" | "female";

export interface BagSheetAsset {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

// Subconjunto de data/generated/bag-assets.json (gerado por tools/scraper/battle/bag.ts).
// FRLG: TM Case (tm_case.c) e Berry Pouch (berry_pouch.c), gerados por tools/scraper/battle/bagCases.ts.
export interface TmCaseAssetsRef {
  background: Record<BagGender, string>;
  case: Record<BagGender, string>;
  disc: Record<string, string>;
  hmIcon: string;
  moveInfoLabels: string;
  typeIcons: Record<string, string>;
  listPalette: Rgb[];
  descriptionPalette: Rgb[];
  moveInfoPalette: Rgb[];
}

export interface BerryPouchAssetsRef {
  background: Record<BagGender, string>;
  pouch: string;
  windowPalette: Rgb[];
}

export interface BagAssetSetRef {
  pockets: BagPocket[];
  background: Record<BagGender, string>;
  bag: Record<BagGender, BagSheetAsset>;
  bagFrames: Record<string, number>;
  scrollArrow: BagSheetAsset;
  windowPalette: Record<BagGender, Rgb[]>;
  pocketIndicator?: Record<BagGender, { current: string; other: string }>;
  hmIcon?: Record<BagGender, string>;
  icons: Record<string, string>;
  returnIcon: string;
  important: string[];
  numbers: Record<string, number>;
  hms: string[];
  moneyBox: { frame: string; palette: Rgb[]; label?: string };
  cases?: { tmCase: TmCaseAssetsRef; berryPouch: BerryPouchAssetsRef };
}

export interface BagAssetManifestRef {
  generatedAt: string;
  versionGroups: Record<BattleRenderVersionGroup, BagAssetSetRef>;
}

// Gráficos da Mochila + fontes/cache de imagens compartilhados com a cena de batalha.
export class BagAssets {
  private readonly important = new Map<BattleRenderVersionGroup, Set<string>>();

  constructor(
    readonly manifest: BagAssetManifestRef,
    readonly battle: BattleAssets,
  ) {}

  static async load(manifestPath = paths.resolve("data/generated/bag-assets.json"), battle?: BattleAssets): Promise<BagAssets> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      throw new Error(`Manifesto da Mochila não encontrado em ${manifestPath}. Rode "npm run scrape:battle".`);
    }
    return new BagAssets(JSON.parse(raw) as BagAssetManifestRef, battle ?? (await BattleAssets.load()));
  }

  set(versionGroup: BattleRenderVersionGroup): BagAssetSetRef {
    const set = this.manifest.versionGroups[versionGroup];
    if (!set) throw new Error(`Sem gráficos da Mochila para ${versionGroup}`);
    return set;
  }

  isImportant(versionGroup: BattleRenderVersionGroup, item: string): boolean {
    let set = this.important.get(versionGroup);
    if (!set) this.important.set(versionGroup, (set = new Set(this.set(versionGroup).important)));
    return set.has(item);
  }
}
