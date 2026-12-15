import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { BattleAssets, type BattleRenderVersionGroup } from "../battle-render/assets.js";
import type { Rgb } from "../battle-render/image.js";

export type PartySlotState = "default" | "selected" | "fainted" | "fainted-selected";

export interface PartySheetAsset {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

// Subconjunto de data/generated/party-assets.json (gerado por tools/scraper/battle/party.ts).
export interface PartyAssetSetRef {
  background: string;
  cancelSelected: { file: string; x: number; y: number };
  slots: { main: Record<PartySlotState, string>; wide: Record<PartySlotState, string>; wideEmpty: string; mainNoHp?: Record<"default" | "selected", string>; wideNoHp?: Record<"default" | "selected", string> };
  slotPalettes: Record<PartySlotState | "empty", Rgb[]>;
  gender: Record<"male" | "female", [Rgb, Rgb]>;
  hpBar: Record<"green" | "yellow" | "red", [Rgb, Rgb]>;
  pokeball: PartySheetAsset;
  statusIcons: PartySheetAsset;
  heldItem: { item: string; mail: string };
  messageBox: { frame: string; palette: Rgb[] };
}

export interface PartyAssetManifestRef {
  generatedAt: string;
  versionGroups: Record<BattleRenderVersionGroup, PartyAssetSetRef>;
}

// Gráficos da tela de Pokémon + fontes/cache de imagens compartilhados com a cena de batalha.
export class PartyAssets {
  constructor(
    readonly manifest: PartyAssetManifestRef,
    readonly battle: BattleAssets,
  ) {}

  static async load(manifestPath = paths.resolve("data/generated/party-assets.json"), battle?: BattleAssets): Promise<PartyAssets> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      throw new Error(`Manifesto da tela de Pokémon não encontrado em ${manifestPath}. Rode "npm run scrape:battle".`);
    }
    return new PartyAssets(JSON.parse(raw) as PartyAssetManifestRef, battle ?? (await BattleAssets.load()));
  }

  set(versionGroup: BattleRenderVersionGroup): PartyAssetSetRef {
    const set = this.manifest.versionGroups[versionGroup];
    if (!set) throw new Error(`Sem gráficos da tela de Pokémon para ${versionGroup}`);
    return set;
  }
}
