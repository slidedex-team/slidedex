import { readFile } from "node:fs/promises";
import path from "node:path";
import { EDITIONS, type EditionId, type RegionId } from "../../domain/games.js";
import type { AbilityData, ItemData, MoveData, SpeciesData } from "../../domain/gamedata.js";
import {
  editionFlavorText,
  itemDescriptionSource,
  moveDescriptionSource,
  regionFlavorText,
  TRANSLATION_KINDS,
  type TranslationFile,
  type TranslationKind,
} from "../../domain/translations.js";
import { paths } from "../../shared/paths.js";

export class Translations {
  constructor(private readonly files: Partial<Record<TranslationKind, TranslationFile>> = {}) {}

  static async load(locale = "pt-BR"): Promise<Translations> {
    const files: Partial<Record<TranslationKind, TranslationFile>> = {};
    await Promise.all(
      TRANSLATION_KINDS.map(async (kind) => {
        try {
          files[kind] = JSON.parse(await readFile(path.join(paths.translations, locale, `${kind}.json`), "utf8")) as TranslationFile;
        } catch {
          files[kind] = {};
        }
      }),
    );
    return new Translations(files);
  }

  get(kind: TranslationKind, key: string, fallback?: string): string | undefined {
    const entry = this.files[kind]?.[key];
    if (!entry?.pt) return fallback;
    if (fallback !== undefined && kind !== "effects" && entry.en !== fallback) return fallback;
    return entry.pt;
  }

  /** O texto da Pokédex da região; com a versão, o dela, quando não é o mesmo da região. */
  speciesFlavor(species: SpeciesData, region: RegionId, edition?: EditionId): string | undefined {
    const own = edition && EDITIONS[edition].region === region ? editionFlavorText(species.flavorText, edition) : undefined;
    if (own) return this.get("species-flavor", `${species.dex}.${edition}`, own);
    const en = regionFlavorText(species.flavorText, region);
    return en && this.get("species-flavor", `${species.dex}.${region}`, en);
  }

  genus(species: SpeciesData): string {
    return this.get("species-genus", species.genus, species.genus) ?? species.genus;
  }

  moveDescription(move: MoveData): string | undefined {
    const en = moveDescriptionSource(move.flavorText);
    return en && this.get("moves", String(move.id), en);
  }

  moveEffect(move: MoveData): string | undefined {
    return this.get("effects", move.effect)?.replace(/\{chance\}/g, String(move.effectChance));
  }

  itemDescription(item: ItemData): string | undefined {
    const en = itemDescriptionSource(item.flavorText) ?? (item.shortEffect || undefined);
    return en && this.get("items", item.name, en);
  }

  abilityDescription(ability: AbilityData): string | undefined {
    return ability.description ? this.get("abilities", ability.name, ability.description) : undefined;
  }

  isTranslated(kind: TranslationKind, key: string): boolean {
    return Boolean(this.files[kind]?.[key]?.pt);
  }

  count(kind: TranslationKind): number {
    return Object.values(this.files[kind] ?? {}).filter((entry) => entry.pt).length;
  }
}
