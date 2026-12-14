import { encodePng, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets, loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { SummaryAssets } from "./assets.js";
import type { SummaryContext, SummaryInput } from "./common.js";
import { composeEmerald } from "./emerald.js";
import { composeFrlg } from "./frlg.js";
import { SUMMARY_TEXT } from "./labels.js";

export interface RenderSummaryOptions {
  /** Ampliação inteira do PNG (vizinho mais próximo). Padrão 1 = 240x160. */
  scale?: number;
  assets?: SummaryAssets;
  sprites?: SpriteRepository;
}

let defaultAssets: Promise<SummaryAssets> | undefined;

export function loadDefaultSummaryAssets(): Promise<SummaryAssets> {
  defaultAssets ??= loadDefaultBattleAssets().then((battle) => SummaryAssets.load(undefined, battle));
  defaultAssets.catch(() => (defaultAssets = undefined));
  return defaultAssets;
}

const PAGES = {
  "firered-leafgreen": ["info", "skills", "moves", "move-detail"],
  emerald: ["info", "skills", "moves", "move-detail", "contest-moves", "contest-detail"],
} as const;

/** Tela de resumo (240x160) da página pedida: FRLG para Kanto, Emerald para Hoenn. */
export async function composeSummaryScreen(input: SummaryInput, options: Omit<RenderSummaryOptions, "scale"> = {}): Promise<RgbaImage> {
  const pages: readonly string[] = PAGES[input.versionGroup];
  if (!pages.includes(input.page)) throw new Error(`Página "${input.page}" não existe no resumo de ${input.versionGroup}`);
  const assets = options.assets ?? (await loadDefaultSummaryAssets());
  const ctx: SummaryContext = {
    input,
    mon: input.mon,
    assets,
    sprites: options.sprites ?? (await loadDefaultSprites()),
    fonts: await assets.battle.fontSet(input.versionGroup),
    text: SUMMARY_TEXT[input.versionGroup],
  };
  return input.versionGroup === "emerald" ? composeEmerald(ctx) : composeFrlg(ctx);
}

export async function renderSummaryScreen(input: SummaryInput, options: RenderSummaryOptions = {}): Promise<Buffer> {
  return encodePng(await composeSummaryScreen(input, options), Math.max(1, Math.trunc(options.scale ?? 1)));
}
