import type { Container } from "../../core/container.js";
import type { MajorStatus } from "../../domain/pokemon/types.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { hpOf } from "../trainers/presentParty.js";
import { hasFlag, SAFARI_FLAG } from "./script.js";
import type { CampaignState } from "./state.js";

/** PSN_STEP_FREQUENCY: a cada 5 passos quem está envenenado perde 1 HP. */
export const POISON_STEPS = 5;
/** SAFARI_ZONE_MAX_STEPS */
export const SAFARI_MAX_STEPS = 600;

/** O texto do resumo do ovo (sEggHatchTimeTexts): 0 vai demorar muito, 1 ainda vai demorar, 2 em breve, 3 quase. */
export function eggHatchStage(cycles: number): 0 | 1 | 2 | 3 {
  if (cycles <= 5) return 3;
  if (cycles <= 10) return 2;
  if (cycles <= 40) return 1;
  return 0;
}

export const EGG_HATCH_TEXT = ["Vai demorar muito para chocar.", "Ainda vai demorar para chocar.", "Às vezes se mexe: deve chocar em breve.", "Está fazendo sons: já está quase chocando!"] as const;

export interface ConditionMon {
  species: number;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  status: MajorStatus | null;
  /** Ovo: o texto do resumo do jogo (eggHatchStage). */
  egg?: 0 | 1 | 2 | 3;
}

/** Como estão as coisas que duram pelo caminho: Repel, veneno, HP da equipe, ovos, Safari Zone, Surf e as Day-Cares. */
export interface Condition {
  /** Passos que o Repel ainda segura (0: sem Repel) e o que é usado de novo quando acabar. */
  repel: { steps: number; again?: string; againLabel?: string };
  /** O próximo passo em que quem está envenenado perde 1 HP. */
  poisonNext: number;
  party: ConditionMon[];
  safari?: { balls: number; steps: number; /** Hoenn: os passos que ainda faltam dos 500 */ left?: number };
  surf?: string;
  daycare: { place: "route5" | "four-island"; species: number; name: string; level: number; steps: number }[];
  /** O velhinho da Day-Care de Four Island está com um Ovo para você. */
  eggWaiting?: boolean;
}

export async function conditionOf(container: Container, userId: string, state: CampaignState, surfer?: string): Promise<Condition> {
  const party = await container.pokemon.party(userId);
  const again = state.journey?.repel ?? (state.options?.autoRepel ? state.lastRepel?.item : undefined);
  const condition: Condition = {
    repel: { steps: Math.max(0, Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0)), ...(again ? { again, againLabel: container.gameData.item(again)?.displayName ?? again } : {}) },
    poisonNext: POISON_STEPS - ((state.stepCounters?.poison ?? 0) % POISON_STEPS),
    party: party.map(({ data }) => {
      const { hp, maxHp } = hpOf(container, data);
      return { species: data.species, name: pokemonName(container, data), level: data.level, hp, maxHp, status: data.isEgg ? null : data.status, ...(data.isEgg ? { egg: eggHatchStage(data.friendship) } : {}) };
    }),
    daycare: [],
  };
  if (hasFlag(state, SAFARI_FLAG)) condition.safari = { balls: Number(state.vars.SLIDEDEX_SAFARI_BALLS ?? 0), steps: Number(state.vars.SLIDEDEX_SAFARI_STEPS ?? 0), ...(state.region === "hoenn" ? { left: Number(state.vars.SLIDEDEX_SAFARI_STEPS ?? 0) } : {}) };
  if (state.surfing && surfer) condition.surf = surfer;
  const away: { place: "route5" | "four-island"; id: number; steps: number }[] = [
    ...(state.daycare ? [{ place: "route5" as const, id: state.daycare.pokemonId, steps: state.daycare.steps }] : []),
    ...(state.eggDaycare?.mons.map((mon) => ({ place: "four-island" as const, id: mon.pokemonId, steps: mon.steps })) ?? []),
  ];
  for (const { place, id, steps } of away) {
    const owned = await container.pokemon.findById(id);
    if (owned) condition.daycare.push({ place, species: owned.data.species, name: pokemonName(container, owned.data), level: owned.data.level, steps });
  }
  if (state.eggDaycare?.offspring) condition.eggWaiting = true;
  return condition;
}
