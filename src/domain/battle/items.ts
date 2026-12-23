import { attemptCatch, isGen3Ball } from "../pokemon/catch.js";
import type { MajorStatus, MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { currentHp, maxHpOf, speciesOf, typesOf } from "./combatant.js";
import type { BattleCore } from "./core.js";
import type { BattleDataSource } from "./data.js";
import { applyFriendshipChange, friendshipTier } from "./friendship.js";
import { abilityOf } from "../pokemon/stats.js";
import { resultsOf } from "./results.js";
import { isTrainerState, MAX_STAT_STAGE, sideOf } from "./state.js";
import type { BattlerId, BattleStat } from "./types.js";

type HealAmount = number | "full" | "half";
type StatusCure = MajorStatus | "confusion";

export interface ItemEffect {
  heal?: HealAmount;
  revive?: boolean;
  cure?: readonly StatusCure[];
  pp?: { amount: number | "full"; one: boolean };
  stat?: BattleStat;
  direHit?: boolean;
  guardSpec?: boolean;
  infatuation?: boolean;
  friendship?: readonly [number, number, number];
}

const ALL_STATUS: readonly StatusCure[] = ["sleep", "poison", "toxic", "burn", "freeze", "paralysis", "confusion"];
const POISON: readonly StatusCure[] = ["poison", "toxic"];
const STAT_BOOST_FRIENDSHIP = [1, 1, 0] as const;

export const ITEM_EFFECTS: Readonly<Record<string, ItemEffect>> = {
  potion: { heal: 20 },
  "super-potion": { heal: 50 },
  "hyper-potion": { heal: 200 },
  "max-potion": { heal: "full" },
  "full-restore": { heal: "full", cure: ALL_STATUS },
  "fresh-water": { heal: 50 },
  "soda-pop": { heal: 60 },
  lemonade: { heal: 80 },
  "moomoo-milk": { heal: 100 },
  "energy-powder": { heal: 50, friendship: [-5, -5, -10] },
  "energy-root": { heal: 200, friendship: [-10, -10, -15] },
  "berry-juice": { heal: 20 },
  "oran-berry": { heal: 10 },
  "sitrus-berry": { heal: 30 },
  antidote: { cure: POISON },
  "burn-heal": { cure: ["burn"] },
  "ice-heal": { cure: ["freeze"] },
  awakening: { cure: ["sleep"] },
  "paralyze-heal": { cure: ["paralysis"] },
  "full-heal": { cure: ALL_STATUS },
  "lava-cookie": { cure: ALL_STATUS },
  "heal-powder": { cure: ALL_STATUS, friendship: [-5, -5, -10] },
  "cheri-berry": { cure: ["paralysis"] },
  "chesto-berry": { cure: ["sleep"] },
  "pecha-berry": { cure: POISON },
  "rawst-berry": { cure: ["burn"] },
  "aspear-berry": { cure: ["freeze"] },
  "persim-berry": { cure: ["confusion"] },
  "lum-berry": { cure: ALL_STATUS },
  "blue-flute": { cure: ["sleep"] },
  "yellow-flute": { cure: ["confusion"] },
  "red-flute": { infatuation: true },
  revive: { revive: true, heal: "half" },
  "max-revive": { revive: true, heal: "full" },
  "revival-herb": { revive: true, heal: "full", friendship: [-15, -15, -20] },
  ether: { pp: { amount: 10, one: true } },
  "max-ether": { pp: { amount: "full", one: true } },
  elixir: { pp: { amount: 10, one: false } },
  "max-elixir": { pp: { amount: "full", one: false } },
  "leppa-berry": { pp: { amount: 10, one: true } },
  "x-attack": { stat: "attack", friendship: STAT_BOOST_FRIENDSHIP },
  "x-defense": { stat: "defense", friendship: STAT_BOOST_FRIENDSHIP },
  "x-speed": { stat: "speed", friendship: STAT_BOOST_FRIENDSHIP },
  "x-accuracy": { stat: "accuracy", friendship: STAT_BOOST_FRIENDSHIP },
  "x-sp-atk": { stat: "spAttack", friendship: STAT_BOOST_FRIENDSHIP },
  "dire-hit": { direHit: true, friendship: STAT_BOOST_FRIENDSHIP },
  "guard-spec": { guardSpec: true, friendship: STAT_BOOST_FRIENDSHIP },
};

export const ESCAPE_ITEMS: ReadonlySet<string> = new Set(["poke-doll", "fluffy-tail"]);

export type ItemKind = "ball" | "escape" | "flute" | "party" | "battler" | "unusable";

export interface ItemTarget {
  partyIndex: number | null;
  moveIndex: number | null;
  /** Quem usa o item (na selvagem, sempre "player"). */
  user?: BattlerId;
}

/** HandleAction_UseItem: a Poké Flute (item-chave) roda BattleScript_UsePokeFlute e não sai da mochila. */
export const POKE_FLUTE = "poke-flute";

export function itemKind(item: string): ItemKind {
  if (isGen3Ball(item)) return "ball";
  if (ESCAPE_ITEMS.has(item)) return "escape";
  if (item === POKE_FLUTE) return "flute";
  const effect = ITEM_EFFECTS[item];
  if (!effect) return "unusable";
  if (effect.stat || effect.direHit || effect.guardSpec) return "battler";
  return "party";
}

export function itemNeedsMove(item: string): boolean {
  return ITEM_EFFECTS[item]?.pp?.one ?? false;
}

export function maxPp(data: BattleDataSource, slot: MoveSlot): number {
  const base = data.move(slot.move)?.pp ?? slot.pp;
  return base + Math.trunc((base * 20 * slot.ppUps) / 100);
}

export function itemHasEffect(core: BattleCore, item: string, target: ItemTarget): boolean {
  const effect = ITEM_EFFECTS[item];
  if (!effect) return false;
  return applyItemEffect(core, item, effect, target, true);
}

export function useItemEffect(core: BattleCore, item: string, target: ItemTarget): boolean {
  const effect = ITEM_EFFECTS[item];
  if (!effect) return false;
  return applyItemEffect(core, item, effect, target, false);
}

function applyItemEffect(core: BattleCore, item: string, effect: ItemEffect, target: ItemTarget, dryRun: boolean): boolean {
  const state = core.state;
  const user = target.user ?? "player";
  const partyIndex = target.partyIndex ?? core.partyIndex(user);
  const instance = core.party(user)[partyIndex];
  if (!instance) return false;
  const holder = core.battlerHolding(user, partyIndex);
  const volatile = state.volatile[user];
  const side = sideOf(user);
  let used = false;

  if (effect.direHit && !volatile.focusEnergy) {
    if (!dryRun) {
      volatile.focusEnergy = true;
      core.message("getting-pumped", { side: user });
    }
    used = true;
  }
  if (effect.stat && volatile.stages[effect.stat] < MAX_STAT_STAGE) {
    if (!dryRun) {
      volatile.stages[effect.stat] = Math.min(volatile.stages[effect.stat] + 1, MAX_STAT_STAGE);
      core.emit({ type: "stat-change", side: user, stat: effect.stat, stages: 1, capped: false });
    }
    used = true;
  }
  if (effect.guardSpec && state.sides[side].mist === 0) {
    if (!dryRun) {
      state.sides[side].mist = 5;
      core.message("mist-start", { side: user });
    }
    used = true;
  }
  if (effect.cure) used = cureStatuses(core, user, instance, partyIndex, holder, effect.cure, dryRun) || used;
  if (effect.heal !== undefined) used = healHp(core, user, instance, partyIndex, holder, effect, dryRun) || used;
  if (effect.pp) used = restorePp(core.data, instance, effect.pp, target.moveIndex, dryRun) || used;

  if (used && effect.friendship && !dryRun) {
    const change = effect.friendship[friendshipTier(instance.friendship)]!;
    if (change !== 0) applyFriendshipChange(core.data, instance, change, core.state.location);
  }
  return used;
}

function cureStatuses(
  core: BattleCore,
  user: BattlerId,
  instance: PokemonInstance,
  partyIndex: number,
  holder: BattlerId | null,
  cures: readonly StatusCure[],
  dryRun: boolean,
): boolean {
  let used = false;
  const status = instance.status;
  if (status && currentHp(core.data, instance) > 0 && cures.includes(status)) {
    if (!dryRun) {
      if (holder) core.cureStatus(holder);
      else {
        instance.status = null;
        if (status === "sleep") core.partySleepTurns(user)[partyIndex] = 0;
        core.emit({ type: "status-cured", side: user, status });
      }
    }
    used = true;
  }
  if (cures.includes("confusion") && holder && core.state.volatile[holder].confusion > 0) {
    if (!dryRun) {
      core.state.volatile[holder].confusion = 0;
      core.emit({ type: "confusion-ended", side: holder });
    }
    used = true;
  }
  return used;
}

function healHp(
  core: BattleCore,
  user: BattlerId,
  instance: PokemonInstance,
  partyIndex: number,
  holder: BattlerId | null,
  effect: ItemEffect,
  dryRun: boolean,
): boolean {
  const maxHp = maxHpOf(core.data, instance);
  const hp = currentHp(core.data, instance);
  if (effect.revive ? hp !== 0 : hp === 0) return false;
  if (hp === maxHp) return false;
  let amount: number;
  if (effect.heal === "full") amount = maxHp - hp;
  else if (effect.heal === "half") amount = Math.max(Math.trunc(maxHp / 2), 1);
  else amount = effect.heal ?? 0;
  if (dryRun) return true;
  const healed = Math.min(amount, maxHp - hp);
  instance.hp = hp + healed;
  if (effect.revive) {
    core.partySleepTurns(user)[partyIndex] = 0;
    core.message("revived", core.isTrainer ? { partyIndex, side: user } : { partyIndex });
  }
  const results = holder && !effect.revive && sideOf(user) === "player" ? resultsOf(core.state) : undefined;
  if (results) results.heals = Math.min(255, results.heals + 1);
  if (holder) core.emit({ type: "heal", side: holder, amount: healed, hp: instance.hp, maxHp, cause: "item" });
  else core.message("party-healed", core.isTrainer ? { partyIndex, amount: healed, hp: instance.hp, maxHp, side: user } : { partyIndex, amount: healed, hp: instance.hp, maxHp });
  return true;
}

function restorePp(
  data: BattleDataSource,
  instance: PokemonInstance,
  pp: NonNullable<ItemEffect["pp"]>,
  moveIndex: number | null,
  dryRun: boolean,
): boolean {
  const slots = pp.one ? (moveIndex === null ? [] : [moveIndex]) : instance.moves.map((_, index) => index);
  let used = false;
  for (const index of slots) {
    const slot = instance.moves[index];
    if (!slot) continue;
    const max = maxPp(data, slot);
    if (slot.pp === max) continue;
    used = true;
    if (!dryRun) slot.pp = pp.amount === "full" ? max : Math.min(slot.pp + pp.amount, max);
  }
  return used;
}

export interface BallResult {
  caught: boolean;
  shakes: 0 | 1 | 2 | 3;
}

export function throwBall(core: BattleCore, ball: string): BallResult {
  const state = core.wildState;
  const wild = state.wild;
  const species = speciesOf(core.data, wild);
  const maxHp = maxHpOf(core.data, wild);
  const result = attemptCatch(
    {
      catchRate: species.catchRate,
      maxHp,
      hp: currentHp(core.data, wild),
      status: wild.status,
      ball,
      context: {
        targetTypes: typesOf(species, wild.form),
        targetLevel: wild.level,
        turn: Math.min(state.turn, 0xff),
        underwater: state.environment === "underwater",
        alreadyCaught: state.wildAlreadyCaught,
        ...(state.safari ? { safariCatchFactor: state.safari.catchFactor } : {}),
      },
    },
    core.asRng(),
  );
  core.emit({ type: "ball-thrown", ball, shakes: result.shakes, caught: result.caught });
  return result;
}

/**
 * VARIOUS_CHECK_POKEFLUTE (BattleScript_UsePokeFlute): acorda quem está em campo (e tira o Nightmare) e quem dorme
 * nas duas equipes, menos quem tem Soundproof. A mensagem de que os Pokémon acordaram só sai quando alguém da equipe
 * do jogador dormia; senão é só "que música animada!".
 */
export function usePokeFlute(core: BattleCore): void {
  const state = core.state;
  for (const battler of core.battlers()) {
    if (core.combatant(battler).ability === "soundproof") continue;
    const mt = state.volatile[battler].multiturn;
    if (mt) mt.nightmare = false;
  }
  const parties = (side: "player" | "foe"): { instance: PokemonInstance; wake: () => void }[] => {
    if (isTrainerState(state)) {
      return state.trainers
        .filter((trainer) => trainer.side === side)
        .flatMap((trainer) => trainer.party.map((instance, index) => ({ instance, wake: () => (trainer.sleepTurns[index] = 0) })));
    }
    if (side === "foe") return [{ instance: state.wild, wake: () => (state.sleepTurns.foe = 0) }];
    return state.party.map((instance, index) => ({ instance, wake: () => (state.sleepTurns.party[index] = 0) }));
  };
  const sleepers = (side: "player" | "foe") =>
    parties(side).filter(({ instance }) => instance.status === "sleep" && currentHp(core.data, instance) > 0 && abilityOf(instance, speciesOf(core.data, instance)) !== "soundproof");
  const player = sleepers("player");
  const foe = sleepers("foe");
  core.message(player.length ? "poke-flute-played" : "poke-flute-catchy", { item: POKE_FLUTE });
  if (player.length) core.message("poke-flute-awoke");
  for (const { instance, wake } of [...player, ...foe]) {
    const battler = core.battlers().find((side) => core.instance(side) === instance);
    if (battler && core.combatant(battler).ability === "soundproof") continue;
    instance.status = null;
    wake();
    if (battler) core.emit({ type: "status-cured", side: battler, status: "sleep", quiet: true });
  }
}
