import { MAROGHOST_DEX } from "../../domain/belial.js";
import { readFile } from "node:fs/promises";
import {
  DEFAULT_REGION,
  REGIONS,
  type RegionId,
  type SpriteVersionGroup,
} from "../../domain/games.js";
import type { Gender } from "../../domain/personality.js";
import {
  iconRelativePath,
  spriteRelativePath,
  spriteStem,
  type SpriteFacing,
  type SpriteFormEntry,
  type SpriteManifest,
  type SpritePokemonEntry,
  type SpriteVariant,
} from "../../domain/sprites.js";
import { paths } from "../../shared/paths.js";
import { normalizeName } from "../../shared/text.js";

export { normalizeName };

export interface PokemonFormRef {
  pokemon: SpritePokemonEntry;
  form: SpriteFormEntry;
}

export interface SpriteRequest {
  facing: SpriteFacing;
  shiny: boolean;
  gender: Gender;
  animated: boolean;
  region?: RegionId;
  versionGroup?: SpriteVersionGroup;
}

export type SpriteFallback = "version" | "female" | "animated";

export interface ResolvedSprite {
  path: string;
  versionGroup: SpriteVersionGroup;
  variant: SpriteVariant;
  fallbacks: SpriteFallback[];
}

export class SpriteRepository {
  private readonly bySpecies = new Map<string, SpritePokemonEntry>();
  private readonly byDex = new Map<number, SpritePokemonEntry>();

  constructor(readonly manifest: SpriteManifest) {
    for (const pokemon of manifest.pokemon) {
      this.byDex.set(pokemon.dex, pokemon);
      this.bySpecies.set(pokemon.species, pokemon);
      this.bySpecies.set(normalizeName(pokemon.displayName), pokemon);
    }
  }

  /** O Maroghost do Belial (domain/belial.ts): só a batalha pede, pelo número; nenhuma busca acha. */
  private static readonly maroghost: SpritePokemonEntry = {
    dex: MAROGHOST_DEX,
    species: "maroghost",
    displayName: "Maroghost",
    slug: "maroghost",
    genderRate: 8,
    forms: [{ key: "default", pokemonId: MAROGHOST_DEX, name: "maroghost", isDefault: true, introducedIn: "firered-leafgreen", hasIcon: false, sprites: { "firered-leafgreen": ["front", "front-shiny", "back", "back-shiny"] } }],
  };

  static async load(manifestPath = paths.spriteManifest): Promise<SpriteRepository> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      throw new Error(`Manifesto de sprites não encontrado em ${manifestPath}. Rode "npm run scrape:sprites".`);
    }
    return new SpriteRepository(JSON.parse(raw) as SpriteManifest);
  }

  get size(): number {
    return this.byDex.size;
  }

  getPokemon(query: string | number): SpritePokemonEntry | undefined {
    if (typeof query === "number") return this.byDex.get(query) ?? (query === MAROGHOST_DEX ? SpriteRepository.maroghost : undefined);
    const trimmed = query.trim().replace(/^#/, "");
    if (/^\d+$/.test(trimmed)) return this.byDex.get(Number(trimmed));
    return this.bySpecies.get(normalizeName(trimmed));
  }

  findForm(pokemon: SpritePokemonEntry, formQuery?: string): SpriteFormEntry | undefined {
    if (!formQuery) return pokemon.forms.find((form) => form.isDefault) ?? pokemon.forms[0];
    const key = normalizeName(formQuery);
    const symbolic: Record<string, string> = { "!": "exclamation", "?": "question" };
    const wanted = symbolic[formQuery.trim()] ?? key;
    return pokemon.forms.find((form) => form.key === wanted || form.name === wanted || form.name === `${pokemon.species}-${wanted}`);
  }

  find(query: string, formQuery?: string): PokemonFormRef | undefined {
    const direct = this.getPokemon(query);
    if (direct) {
      const form = this.findForm(direct, formQuery);
      return form ? { pokemon: direct, form } : undefined;
    }
    if (formQuery) return undefined;

    const normalized = normalizeName(query);
    const parts = normalized.split("-");
    for (let cut = parts.length - 1; cut > 0; cut--) {
      const pokemon = this.getPokemon(parts.slice(0, cut).join("-"));
      if (!pokemon) continue;
      const form = this.findForm(pokemon, parts.slice(cut).join("-"));
      if (form) return { pokemon, form };
    }
    return undefined;
  }

  search(query: string, limit = 25): PokemonFormRef[] {
    const needle = normalizeName(query);
    const results: PokemonFormRef[] = [];
    for (const pokemon of this.manifest.pokemon) {
      const dexMatch = /^\d+$/.test(needle) && String(pokemon.dex).startsWith(String(Number(needle)));
      for (const form of pokemon.forms) {
        if (dexMatch || !needle || form.name.includes(needle) || normalizeName(pokemon.displayName).includes(needle)) {
          results.push({ pokemon, form });
          if (results.length >= limit) return results;
        }
      }
    }
    return results;
  }

  iconPath(ref: PokemonFormRef): string | undefined {
    const form = ref.form.hasIcon ? ref.form : ref.pokemon.forms.find((candidate) => candidate.isDefault && candidate.hasIcon);
    return form ? paths.resolve(iconRelativePath(ref.pokemon.slug, form.key)) : undefined;
  }

  resolve(ref: PokemonFormRef, request: SpriteRequest): ResolvedSprite | undefined {
    const regionOrder = REGIONS[request.region ?? DEFAULT_REGION].spritePriority;
    const versionOrder = request.versionGroup
      ? [request.versionGroup, ...regionOrder.filter((vg) => vg !== request.versionGroup)]
      : [...regionOrder];

    const wantsFemale = request.gender === "female";
    const femaleOptions = wantsFemale ? [true, false] : [false];
    const animatedOptions = request.animated ? [true, false] : [false];

    const attempts: { versionGroup: SpriteVersionGroup; variant: SpriteVariant }[] = [];
    const push = (versionGroup: SpriteVersionGroup, animated: boolean) => {
      for (const female of femaleOptions) {
        attempts.push({ versionGroup, variant: { facing: request.facing, shiny: request.shiny, female, animated } });
      }
    };
    if (request.versionGroup) {
      for (const versionGroup of versionOrder) for (const animated of animatedOptions) push(versionGroup, animated);
    } else {
      for (const animated of animatedOptions) for (const versionGroup of versionOrder) push(versionGroup, animated);
    }

    for (const { versionGroup, variant } of attempts) {
      const stem = spriteStem(variant);
      if (!ref.form.sprites[versionGroup]?.includes(stem)) continue;
      const fallbacks: SpriteFallback[] = [];
      if (versionGroup !== versionOrder[0]) fallbacks.push("version");
      if (wantsFemale && !variant.female) fallbacks.push("female");
      if (request.animated && !variant.animated) fallbacks.push("animated");
      return {
        path: paths.resolve(spriteRelativePath(ref.pokemon.slug, ref.form.key, versionGroup, stem)),
        versionGroup,
        variant,
        fallbacks,
      };
    }
    return undefined;
  }
}
