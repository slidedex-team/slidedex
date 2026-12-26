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

/** As versões de cada região: a pessoa escolhe a dela ao começar (docs/versoes.md). A primeira é a de quem nunca escolheu. */
export const EDITIONS = {
  firered: { label: "FireRed", region: "kanto" },
  leafgreen: { label: "LeafGreen", region: "kanto" },
  emerald: { label: "Emerald", region: "hoenn" },
  ruby: { label: "Ruby", region: "hoenn" },
  sapphire: { label: "Sapphire", region: "hoenn" },
} as const satisfies Record<string, { label: string; region: RegionId }>;

export type EditionId = keyof typeof EDITIONS;

export const isEdition = (value: unknown): value is EditionId => typeof value === "string" && Object.hasOwn(EDITIONS, value);

export const editionsOf = (region: RegionId): EditionId[] => (Object.keys(EDITIONS) as EditionId[]).filter((id) => EDITIONS[id].region === region);

/** A versão de base da região: a que o mundo gravado já é, e a de quem ainda não escolheu. */
export const baseEdition = (region: RegionId): EditionId => (region === "hoenn" ? "emerald" : "firered");

/** A versão de um save: a escolhida, se for da região dele, ou a de base. */
export function editionOf(save: { region?: "hoenn"; edition?: string }): EditionId {
  const region = save.region ?? "kanto";
  return isEdition(save.edition) && EDITIONS[save.edition].region === region ? save.edition : baseEdition(region);
}

export const isRubySapphire = (edition: EditionId | undefined): boolean => edition === "ruby" || edition === "sapphire";

export function isSpriteVersionGroup(value: string): value is SpriteVersionGroup {
  return (SPRITE_VERSION_GROUPS as readonly string[]).includes(value);
}
