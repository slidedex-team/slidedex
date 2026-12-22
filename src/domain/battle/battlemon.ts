import type { PokemonInstance } from "../pokemon/types.js";
import type { StatBlock } from "../stats.js";
import type { PokemonType } from "../types.js";
import { isPhysicalType } from "./combatant.js";
import type { BattleCore } from "./core.js";
import type { BattleDataSource } from "./data.js";
import { battlersOf, isTrainerState, sideOf, type AnyBattleState, type PositionState, type TrainerBattleState } from "./state.js";
import type { BattlerId } from "./types.js";

export interface TransformState {
  species: number;
  form: string;
  shiny: boolean;
  /** gTransformedPersonalities (battle_script_commands.c:7416): só guardada quando o alvo é o Spinda, cujo pic depende dela. */
  personality?: number;
  stats: Omit<StatBlock, "hp">;
  ivs: StatBlock;
  moves: { move: string; pp: number }[];
}

export interface BattleMoveSlot {
  move: string;
  pp: number;
  maxPp: number;
  permanent: boolean;
}

const PARTY_SIZE = 6;

export function positionOf(state: TrainerBattleState, battler: BattlerId): PositionState {
  const position = state.positions[battler];
  if (!position) throw new Error(`A posição ${battler} está vazia.`);
  return position;
}

export function battlerInstance(state: AnyBattleState, side: BattlerId): PokemonInstance {
  if (isTrainerState(state)) {
    const position = positionOf(state, side);
    const instance = state.trainers[position.trainer]?.party[position.partyIndex];
    if (!instance) throw new Error(`Não há Pokémon no índice ${position.partyIndex} da equipe.`);
    return instance;
  }
  if (side === "foe") return state.wild;
  const instance = state.party[state.active];
  if (!instance) throw new Error(`Não há Pokémon no índice ${state.active} da equipe.`);
  return instance;
}

/** Batalha salva antes de a equipe guardar a contagem de sono: ela sai da contagem da batalha. */
export function adoptSleepTurns(state: AnyBattleState): void {
  const adopt = (instance: PokemonInstance, turns: number | undefined) => {
    if (instance.status === "sleep" && !instance.sleepTurns && turns) instance.sleepTurns = turns;
  };
  for (const battler of battlersOf(state)) adopt(battlerInstance(state, battler), state.volatile[battler].partySleepTurns);
  if (isTrainerState(state)) {
    for (const trainer of state.trainers) trainer.party.forEach((instance, index) => adopt(instance, trainer.sleepTurns[index]));
    return;
  }
  state.party.forEach((instance, index) => adopt(instance, state.sleepTurns.party[index]));
  adopt(state.wild, state.sleepTurns.foe);
}

export function battlerPartyIndex(state: AnyBattleState, side: BattlerId): number {
  if (isTrainerState(state)) return positionOf(state, side).partyIndex;
  return side === "player" ? state.active : 0;
}

/** Equipe de quem controla a posição (na selvagem, o selvagem é uma equipe de 1). */
export function battlerParty(state: AnyBattleState, side: BattlerId): PokemonInstance[] {
  if (isTrainerState(state)) return state.trainers[state.owners[side]]!.party;
  return side === "foe" ? [state.wild] : state.party;
}

/** Chave da equipe no lado (bit de gWishFutureKnock.knockedOffMons): treinador * 6 + índice na multi. */
export function knockKey(state: AnyBattleState, side: BattlerId): number {
  if (isTrainerState(state)) {
    const position = positionOf(state, side);
    return position.trainer * PARTY_SIZE + position.partyIndex;
  }
  return battlerPartyIndex(state, side);
}

function ppWithBonus(data: BattleDataSource, move: string, ppUps: number, fallback: number): number {
  const base = data.move(move)?.pp ?? fallback;
  return base + Math.trunc((base * 20 * ppUps) / 100);
}

export function battleMoves(data: BattleDataSource, state: AnyBattleState, side: BattlerId): BattleMoveSlot[] {
  const instance = battlerInstance(state, side);
  const volatile = state.volatile[side];
  const transform = volatile.transform ?? null;
  if (transform) {
    return transform.moves.map((slot, index) => ({
      move: slot.move,
      pp: slot.pp,
      maxPp: ppWithBonus(data, slot.move, instance.moves[index]?.ppUps ?? 0, slot.pp),
      permanent: false,
    }));
  }
  const mimicked = volatile.mimicked ?? {};
  return instance.moves.map((slot, index) => {
    const copy = mimicked[index];
    if (copy) return { move: copy.move, pp: copy.pp, maxPp: ppWithBonus(data, copy.move, slot.ppUps, copy.pp), permanent: false };
    return { move: slot.move, pp: slot.pp, maxPp: ppWithBonus(data, slot.move, slot.ppUps, slot.pp), permanent: true };
  });
}

export function setBattlePp(state: AnyBattleState, side: BattlerId, slot: number, pp: number): void {
  const volatile = state.volatile[side];
  const transformed = volatile.transform?.moves[slot];
  if (volatile.transform) {
    if (transformed) transformed.pp = pp;
    return;
  }
  const mimicked = volatile.mimicked?.[slot];
  if (mimicked) {
    mimicked.pp = pp;
    return;
  }
  const entry = battlerInstance(state, side).moves[slot];
  if (entry) entry.pp = pp;
}

export function deductPp(state: AnyBattleState, side: BattlerId, slot: number, amount: number): void {
  const current = battleMovePp(state, side, slot);
  if (current === null) return;
  setBattlePp(state, side, slot, Math.max(current - amount, 0));
}

export function battleMovePp(state: AnyBattleState, side: BattlerId, slot: number): number | null {
  const volatile = state.volatile[side];
  if (volatile.transform) return volatile.transform.moves[slot]?.pp ?? null;
  const mimicked = volatile.mimicked?.[slot];
  if (mimicked) return mimicked.pp;
  return battlerInstance(state, side).moves[slot]?.pp ?? null;
}

export function isKnockedOff(state: AnyBattleState, side: BattlerId): boolean {
  return (state.knockedOff?.[sideOf(side)] ?? []).includes(knockKey(state, side));
}

export function battleItem(state: AnyBattleState, side: BattlerId): string | null {
  if (isKnockedOff(state, side)) return null;
  return battlerInstance(state, side).heldItem;
}

export function consumeHeldItem(state: AnyBattleState, side: BattlerId): string | null {
  const instance = battlerInstance(state, side);
  const item = instance.heldItem;
  if (!item) return null;
  state.usedHeldItems ??= {};
  state.usedHeldItems[side] = item;
  instance.heldItem = null;
  return item;
}

export function hasSubstitute(state: AnyBattleState, side: BattlerId): boolean {
  return (state.volatile[side].substituteHp ?? 0) > 0;
}

export function damageSubstitute(core: BattleCore, side: BattlerId, damage: number, critical: boolean): number {
  const volatile = core.state.volatile[side];
  const hp = volatile.substituteHp ?? 0;
  const dealt = Math.min(Math.max(damage, 0), hp);
  volatile.substituteHp = hp - dealt;
  core.message("substitute-damaged", { side, amount: dealt, critical: critical ? 1 : 0 });
  if (volatile.substituteHp === 0) core.message("substitute-faded", { side });
  return dealt;
}

export function recordMoveDamage(state: AnyBattleState, side: BattlerId, by: BattlerId, amount: number, type: PokemonType): void {
  const volatile = state.volatile[side];
  if (isPhysicalType(type)) {
    volatile.physicalDmg = amount;
    volatile.physicalBy = by;
  } else {
    volatile.specialDmg = amount;
    volatile.specialBy = by;
  }
}
