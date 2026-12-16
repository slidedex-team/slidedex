export const STAT_KEYS = ["hp", "attack", "defense", "speed", "spAttack", "spDefense"] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type StatBlock = Record<StatKey, number>;

export const NATURES = [
  "hardy", "lonely", "brave", "adamant", "naughty",
  "bold", "docile", "relaxed", "impish", "lax",
  "timid", "hasty", "serious", "jolly", "naive",
  "modest", "mild", "quiet", "bashful", "rash",
  "calm", "gentle", "sassy", "careful", "quirky",
] as const;
export type Nature = (typeof NATURES)[number];

/** Os nomes oficiais das naturezas nos jogos em português do Brasil. */
export const NATURE_NAMES: Record<Nature, string> = {
  hardy: "Esforçada",
  lonely: "Carente",
  brave: "Valente",
  adamant: "Firme",
  naughty: "Sapeca",
  bold: "Audaciosa",
  docile: "Dócil",
  relaxed: "Tranquila",
  impish: "Rebelde",
  lax: "Negligente",
  timid: "Tímida",
  hasty: "Agitada",
  serious: "Séria",
  jolly: "Alegre",
  naive: "Ingênua",
  modest: "Modesta",
  mild: "Tranquila",
  quiet: "Quieta",
  bashful: "Tímida",
  rash: "Rabugenta",
  calm: "Calma",
  gentle: "Gentil",
  sassy: "Atrevida",
  careful: "Cuidadosa",
  quirky: "Peculiar",
};

const NATURE_STATS: Exclude<StatKey, "hp">[] = ["attack", "defense", "speed", "spAttack", "spDefense"];

export function natureFromPersonality(personality: number): Nature {
  return NATURES[(personality >>> 0) % 25]!;
}

export function natureModifiers(nature: Nature): { increased: StatKey | null; decreased: StatKey | null } {
  const index = NATURES.indexOf(nature);
  const increased = NATURE_STATS[Math.floor(index / 5)]!;
  const decreased = NATURE_STATS[index % 5]!;
  return increased === decreased ? { increased: null, decreased: null } : { increased, decreased };
}

export function calcStat(
  stat: StatKey,
  base: number,
  iv: number,
  ev: number,
  level: number,
  nature: Nature,
  options: { shedinja?: boolean } = {},
): number {
  const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
  if (stat === "hp") return options.shedinja ? 1 : core + level + 10;
  const { increased, decreased } = natureModifiers(nature);
  const value = core + 5;
  if (stat === increased) return Math.floor((value * 110) / 100);
  if (stat === decreased) return Math.floor((value * 90) / 100);
  return value;
}
