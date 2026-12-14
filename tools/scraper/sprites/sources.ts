import type { SpriteVersionGroup } from "../../../src/domain/games.js";
import { spriteStem, type SpriteFacing, type SpriteVariant } from "../../../src/domain/sprites.js";

export const POKEAPI_SPRITES_BASE =
  "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions";

interface VersionGroupSourceConfig {
  generationDir: string;
  hasAnimated: boolean;
  hasFemale: boolean;
}

export const SPRITE_SOURCES: Record<SpriteVersionGroup, VersionGroupSourceConfig> = {
  "firered-leafgreen": { generationDir: "generation-iii", hasAnimated: false, hasFemale: false },
  "ruby-sapphire": { generationDir: "generation-iii", hasAnimated: false, hasFemale: false },
  emerald: { generationDir: "generation-iii", hasAnimated: true, hasFemale: false },
};

export const ICON_SOURCE_DIR = `${POKEAPI_SPRITES_BASE}/generation-iii/icons`;

export interface SpriteTarget {
  versionGroup: SpriteVersionGroup;
  variant: SpriteVariant;
  stem: string;
  url: string;
}

export function remoteSpriteDir(versionGroup: SpriteVersionGroup, variant: SpriteVariant): string {
  const config = SPRITE_SOURCES[versionGroup];
  const segments = [
    config.generationDir,
    versionGroup,
    variant.animated ? "animated" : null,
    variant.facing === "back" ? "back" : null,
    variant.shiny ? "shiny" : null,
    variant.female ? "female" : null,
  ].filter(Boolean);
  return `${POKEAPI_SPRITES_BASE}/${segments.join("/")}`;
}

export function spriteTargetsFor(
  fileKey: string,
  versionGroups: readonly SpriteVersionGroup[],
  options: { animated: boolean },
): SpriteTarget[] {
  const targets: SpriteTarget[] = [];
  for (const versionGroup of versionGroups) {
    const config = SPRITE_SOURCES[versionGroup];
    for (const animated of config.hasAnimated && options.animated ? [false, true] : [false]) {
      for (const female of config.hasFemale ? [false, true] : [false]) {
        for (const facing of ["front", "back"] satisfies SpriteFacing[]) {
          for (const shiny of [false, true]) {
            const variant: SpriteVariant = { facing, shiny, female, animated };
            targets.push({
              versionGroup,
              variant,
              stem: spriteStem(variant),
              url: `${remoteSpriteDir(versionGroup, variant)}/${fileKey}.png`,
            });
          }
        }
      }
    }
  }
  return targets;
}
