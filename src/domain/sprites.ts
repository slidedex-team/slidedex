import type { SpriteVersionGroup } from "./games.js";

export type SpriteFacing = "front" | "back";

export interface SpriteVariant {
  facing: SpriteFacing;
  shiny: boolean;
  female: boolean;
  animated: boolean;
}

export function spriteStem(variant: SpriteVariant): string {
  return [
    variant.facing,
    variant.female ? "female" : null,
    variant.shiny ? "shiny" : null,
    variant.animated ? "animated" : null,
  ]
    .filter(Boolean)
    .join("-");
}

export function parseSpriteStem(stem: string): SpriteVariant | null {
  const [facing, ...flags] = stem.split("-");
  if (facing !== "front" && facing !== "back") return null;
  const known = new Set(["female", "shiny", "animated"]);
  if (flags.some((flag) => !known.has(flag))) return null;
  return {
    facing,
    female: flags.includes("female"),
    shiny: flags.includes("shiny"),
    animated: flags.includes("animated"),
  };
}

export type FormSpriteTable = Partial<Record<SpriteVersionGroup, string[]>>;

export interface SpriteFormEntry {
  key: string;
  pokemonId: number;
  name: string;
  isDefault: boolean;
  introducedIn: string;
  hasIcon: boolean;
  sprites: FormSpriteTable;
}

export interface SpritePokemonEntry {
  dex: number;
  species: string;
  displayName: string;
  slug: string;
  genderRate: number;
  forms: SpriteFormEntry[];
}

export interface SpriteManifest {
  schemaVersion: 1;
  generatedAt: string;
  source: string;
  versionGroups: SpriteVersionGroup[];
  pokemon: SpritePokemonEntry[];
}

export function pokemonSlug(dex: number, species: string): string {
  return `${String(dex).padStart(4, "0")}-${species}`;
}

export function spriteRelativePath(slug: string, formKey: string, versionGroup: SpriteVersionGroup, stem: string): string {
  return `assets/pokemon/${slug}/${formKey}/${versionGroup}/${stem}.png`;
}

export function iconRelativePath(slug: string, formKey: string): string {
  return `assets/pokemon/${slug}/${formKey}/icon.png`;
}
