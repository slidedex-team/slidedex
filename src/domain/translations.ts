import type { RegionId } from "./games.js";
import type { GameDataBundle } from "./gamedata.js";

export const TRANSLATION_KINDS = ["species-flavor", "species-genus", "moves", "items", "abilities", "effects"] as const;
export type TranslationKind = (typeof TRANSLATION_KINDS)[number];

export interface TranslationEntry {
  en: string;
  pt: string;
}

export type TranslationFile = Record<string, TranslationEntry>;

export interface TranslationSource {
  key: string;
  en: string;
  context?: string;
}

const REGION_FLAVOR_VERSIONS: Record<RegionId, string[]> = {
  kanto: ["firered", "leafgreen", "emerald", "ruby", "sapphire"],
  hoenn: ["emerald", "ruby", "sapphire", "firered", "leafgreen"],
};

export function regionFlavorText(flavor: Partial<Record<string, string>>, region: RegionId): string | undefined {
  return REGION_FLAVOR_VERSIONS[region].map((version) => flavor[version]).find(Boolean);
}

/** O texto da Pokédex do LeafGreen, quando não é o mesmo que o de Kanto (o do FireRed). */
export function leafGreenFlavorText(flavor: Partial<Record<string, string>>): string | undefined {
  return flavor.leafgreen && flavor.leafgreen !== regionFlavorText(flavor, "kanto") ? flavor.leafgreen : undefined;
}

export function moveDescriptionSource(flavor: Partial<Record<string, string>>): string | undefined {
  return flavor["firered-leafgreen"] ?? flavor.emerald ?? flavor["ruby-sapphire"];
}

export const itemDescriptionSource = moveDescriptionSource;

export function collectTranslationSources(data: Pick<GameDataBundle, "species" | "moves" | "items" | "abilities">) {
  const sources: Record<TranslationKind, TranslationSource[]> = {
    "species-flavor": [],
    "species-genus": [],
    moves: [],
    items: [],
    abilities: [],
    effects: [],
  };

  const genera = new Map<string, string[]>();
  for (const species of data.species) {
    for (const region of ["kanto", "hoenn"] as const) {
      const en = regionFlavorText(species.flavorText, region);
      if (en) sources["species-flavor"].push({ key: `${species.dex}.${region}`, en, context: species.displayName });
    }
    const leafGreen = leafGreenFlavorText(species.flavorText);
    if (leafGreen) sources["species-flavor"].push({ key: `${species.dex}.leafgreen`, en: leafGreen, context: species.displayName });
    if (species.genus) genera.set(species.genus, [...(genera.get(species.genus) ?? []), species.displayName]);
  }
  for (const [genus, names] of genera) {
    sources["species-genus"].push({ key: genus, en: genus, context: names.slice(0, 3).join(", ") });
  }

  const effectMoves = new Map<string, string[]>();
  for (const move of data.moves) {
    const en = moveDescriptionSource(move.flavorText);
    if (en) sources.moves.push({ key: String(move.id), en, context: move.displayName });
    effectMoves.set(move.effect, [...(effectMoves.get(move.effect) ?? []), `${move.displayName}${move.effectChance ? ` (${move.effectChance}%)` : ""}`]);
  }
  for (const [effect, moves] of effectMoves) {
    sources.effects.push({ key: effect, en: effect, context: moves.join(", ") });
  }

  for (const item of data.items) {
    const en = itemDescriptionSource(item.flavorText) ?? item.shortEffect;
    if (en) sources.items.push({ key: item.name, en, context: item.displayName });
  }
  for (const ability of data.abilities) {
    if (ability.description) sources.abilities.push({ key: ability.name, en: ability.description, context: ability.displayName });
  }
  return sources;
}
