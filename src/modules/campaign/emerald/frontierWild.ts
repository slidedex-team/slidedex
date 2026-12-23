import { randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import type { CampaignState } from "../state.js";

/** O encontro a cada passo onde o mapa não tem tabela: a sala dos selvagens da Battle Pike e os andares da Battle Pyramid (wild_encounter.c). */

const IMMUNITY_STEPS = 4;
const MAX_ENCOUNTER_RATE = 2880;
/** ENCOUNTER_CHANCE_LAND_MONS_SLOT_* */
const LAND_CHANCES = [20, 40, 50, 60, 70, 80, 85, 90, 94, 98, 99, 100];

export interface WildLead {
  ability?: string;
  heldItem?: string | null;
  level?: number;
}

/** CheckStandardWildEncounter, AllowWildCheckOnNewMetatile e WildEncounterCheck: o passo traz um selvagem? */
export function wildStep(state: Pick<CampaignState, "encounter">, behavior: number, rate: number, lead: WildLead | undefined, rng: Rng, pyramid = false): boolean {
  const counters = state.encounter;
  const changed = counters.prevBehavior !== behavior;
  counters.prevBehavior = behavior;
  if (counters.steps < IMMUNITY_STEPS) {
    counters.steps++;
    return false;
  }
  if (changed && randomCall(rng) % 100 >= 60) return false;
  let odds = rate * 16;
  if (lead?.heldItem === "cleanse-tag") odds = Math.trunc((odds * 2) / 3);
  if (lead?.ability === "stench") odds = Math.trunc(pyramid ? (odds * 3) / 4 : odds / 2);
  else if (lead?.ability === "white-smoke") odds = Math.trunc(odds / 2);
  else if (lead?.ability === "illuminate" || lead?.ability === "arena-trap") odds *= 2;
  return randomCall(rng) % MAX_ENCOUNTER_RATE < Math.min(odds, MAX_ENCOUNTER_RATE);
}

/** ChooseWildMonIndex_Land, com o Magnet Pull e o Static do primeiro da equipe (TryGetAbilityInfluencedWildMonIndex). */
export function wildSlot(rng: Rng, types: readonly (readonly string[])[], lead?: WildLead): number {
  for (const [ability, type] of [["magnet-pull", "steel"], ["static", "electric"]] as const) {
    if (lead?.ability !== ability || randomCall(rng) % 2 !== 0) continue;
    const slots = types.flatMap((own, slot) => (own.includes(type) ? [slot] : []));
    if (slots.length && slots.length < types.length) return slots[randomCall(rng) % slots.length]!;
  }
  const roll = randomCall(rng) % 100;
  return LAND_CHANCES.findIndex((limit) => roll < limit);
}

/** ChooseWildMonLevel: na Pike e na Pyramid o nível da tabela é um só, mas os sorteios acontecem. */
export function wildLevelRolls(rng: Rng, lead?: WildLead): void {
  randomCall(rng);
  if (lead?.ability === "hustle" || lead?.ability === "vital-spirit" || lead?.ability === "pressure") randomCall(rng);
}

/** CanEncounterWildMon e IsAbilityAllowingEncounter: Keen Eye e Intimidate espantam metade dos que têm 5 níveis a menos. */
export function leadScares(rng: Rng, lead: WildLead | undefined, level: number): boolean {
  if (lead?.ability !== "keen-eye" && lead?.ability !== "intimidate") return false;
  const own = lead.level ?? 0;
  return own > 5 && level <= own - 5 && randomCall(rng) % 2 === 0;
}
