export const SPRITE_VERSION_GROUPS = ["firered-leafgreen", "ruby-sapphire", "emerald"] as const;
export type SpriteVersionGroup = (typeof SPRITE_VERSION_GROUPS)[number];

export const VERSION_GROUP_LABELS: Record<SpriteVersionGroup, string> = {
  "firered-leafgreen": "FireRed / LeafGreen",
  "ruby-sapphire": "Ruby / Sapphire",
  emerald: "Emerald",
};

export const REGIONS = {
  kanto: {
    label: "Kanto",
    spritePriority: ["firered-leafgreen", "emerald", "ruby-sapphire"],
  },
  hoenn: {
    label: "Hoenn",
    spritePriority: ["emerald", "ruby-sapphire", "firered-leafgreen"],
  },
} as const satisfies Record<string, { label: string; spritePriority: readonly SpriteVersionGroup[] }>;

export type RegionId = keyof typeof REGIONS;

export const DEFAULT_REGION: RegionId = "kanto";

export function regionForVersionGroup(versionGroup: SpriteVersionGroup): RegionId {
  return versionGroup === "firered-leafgreen" ? "kanto" : "hoenn";
}

/** O jogo de cada região: o FireRed em Kanto e o Emerald em Hoenn. */
export function versionGroupOf(region: RegionId): "firered-leafgreen" | "emerald" {
  return REGIONS[region].spritePriority[0];
}

export function isSpriteVersionGroup(value: string): value is SpriteVersionGroup {
  return (SPRITE_VERSION_GROUPS as readonly string[]).includes(value);
}
