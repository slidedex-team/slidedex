export type Gender = "male" | "female" | "genderless";

const GENDER_THRESHOLDS: Record<number, number> = {
  [-1]: 255,
  0: 0,
  1: 31,
  2: 63,
  4: 127,
  6: 191,
  7: 223,
  8: 254,
};

export function genderThreshold(genderRate: number): number {
  const threshold = GENDER_THRESHOLDS[genderRate];
  if (threshold === undefined) throw new RangeError(`gender_rate inválido: ${genderRate}`);
  return threshold;
}

/** MON_MALE, MON_FEMALE e MON_GENDERLESS: espécies cujo gênero não depende da personalidade. */
export function hasFixedGender(genderRate: number): boolean {
  const threshold = genderThreshold(genderRate);
  return threshold === 0 || threshold === 254 || threshold === 255;
}

export function genderFromPersonality(genderRate: number, personality: number): Gender {
  const threshold = genderThreshold(genderRate);
  if (threshold === 255) return "genderless";
  if (threshold === 254) return "female";
  if (threshold === 0) return "male";
  return threshold > (personality & 0xff) ? "female" : "male";
}

export function isShiny(otId: number, personality: number): boolean {
  const trainerId = otId & 0xffff;
  const secretId = (otId >>> 16) & 0xffff;
  const pHigh = (personality >>> 16) & 0xffff;
  const pLow = personality & 0xffff;
  return (trainerId ^ secretId ^ pHigh ^ pLow) < 8;
}

export const UNOWN_FORMS = [..."abcdefghijklmnopqrstuvwxyz", "exclamation", "question"] as const;

export function unownFormFromPersonality(personality: number): (typeof UNOWN_FORMS)[number] {
  const letter =
    (((personality >>> 24) & 3) << 6) |
    (((personality >>> 16) & 3) << 4) |
    (((personality >>> 8) & 3) << 2) |
    (personality & 3);
  return UNOWN_FORMS[letter % 28]!;
}

export function randomPersonality(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
