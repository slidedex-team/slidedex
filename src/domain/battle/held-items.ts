import type { MajorStatus } from "../pokemon/types.js";
import type { Nature } from "../stats.js";
import { NATURES } from "../stats.js";
import { battleMoves, consumeHeldItem, isKnockedOff } from "./battlemon.js";
import type { Combatant } from "./combatant.js";
import type { BattleCore } from "./core.js";
import { maxPp } from "./items.js";
import { amuletCoinOnSwitchIn } from "./rewards.js";
import { MAX_STAT_STAGE } from "./state.js";
import type { BattleStat, BattlerId } from "./types.js";

export type BerryFlavor = "spicy" | "dry" | "sweet" | "bitter" | "sour";

const FLAVOR_STATS: Record<BerryFlavor, BattleStat> = {
  spicy: "attack",
  dry: "spAttack",
  sweet: "speed",
  bitter: "spDefense",
  sour: "defense",
};

const CONFUSE_BERRIES: Record<string, BerryFlavor> = {
  CONFUSE_SPICY: "spicy",
  CONFUSE_DRY: "dry",
  CONFUSE_SWEET: "sweet",
  CONFUSE_BITTER: "bitter",
  CONFUSE_SOUR: "sour",
};

const STAT_UP_BERRIES: Record<string, BattleStat> = {
  ATTACK_UP: "attack",
  DEFENSE_UP: "defense",
  SPEED_UP: "speed",
  SP_ATTACK_UP: "spAttack",
  SP_DEFENSE_UP: "spDefense",
};

const RANDOM_STAT_ORDER: readonly BattleStat[] = ["attack", "defense", "speed", "spAttack", "spDefense"];
const NATURE_STAT_ORDER: readonly BattleStat[] = ["attack", "defense", "speed", "spAttack", "spDefense"];


const STATUS_CURES: Record<string, (status: MajorStatus | null) => boolean> = {
  CURE_PAR: (status) => status === "paralysis",
  CURE_PSN: (status) => status === "poison" || status === "toxic",
  CURE_BRN: (status) => status === "burn",
  CURE_FRZ: (status) => status === "freeze",
  CURE_SLP: (status) => status === "sleep",
};

/** GetFlavorRelationByPersonality: -1 quando a natureza diminui o atributo ligado ao sabor. */
export function flavorRelation(nature: Nature, flavor: BerryFlavor): -1 | 0 | 1 {
  const index = NATURES.indexOf(nature);
  const increased = NATURE_STAT_ORDER[Math.floor(index / 5)];
  const decreased = NATURE_STAT_ORDER[index % 5];
  if (increased === decreased) return 0;
  const stat = FLAVOR_STATS[flavor];
  if (stat === decreased) return -1;
  if (stat === increased) return 1;
  return 0;
}

function itemName(mon: Combatant): string {
  return mon.instance.heldItem ?? "";
}

function hasNegativeStage(mon: Combatant): boolean {
  return Object.values(mon.volatile.stages).some((stage) => stage < 0);
}

/** HOLD_EFFECT_RESTORE_STATS (White Herb): zera os estágios negativos e consome o item. */
function whiteHerb(core: BattleCore, side: BattlerId, mon: Combatant): boolean {
  if (!hasNegativeStage(mon)) return false;
  const stages = mon.volatile.stages;
  for (const stat of Object.keys(stages) as BattleStat[]) if (stages[stat] < 0) stages[stat] = 0;
  core.emit({ type: "held-item", side, item: itemName(mon), message: "restored-status" });
  consumeHeldItem(core.state, side);
  return true;
}

/** HOLD_EFFECT_CURE_ATTRACT (Mental Herb). */
function mentalHerb(core: BattleCore, side: BattlerId, mon: Combatant): boolean {
  if (!mon.volatile.infatuatedWith) return false;
  mon.volatile.infatuatedWith = null;
  core.emit({ type: "held-item", side, item: itemName(mon), message: "cured-infatuation" });
  consumeHeldItem(core.state, side);
  return true;
}

/** Berries de status (Cheri, Chesto, Pecha, Rawst, Aspear, Persim, Lum). */
function statusBerryEffect(core: BattleCore, side: BattlerId, mon: Combatant, moveEnd = false): boolean {
  const effect = mon.hold.effect;
  const status = mon.instance.status;
  const confused = mon.volatile.confusion > 0;
  const item = itemName(mon);
  if (effect && STATUS_CURES[effect]) {
    if (!STATUS_CURES[effect](status)) return false;
    core.emit({ type: "held-item", side, item, ...berryCureMessage(effect, status, false, moveEnd) });
    core.cureStatus(side, true);
    consumeHeldItem(core.state, side);
    return true;
  }
  if (effect === "CURE_CONFUSION") {
    if (!confused) return false;
    core.emit({ type: "held-item", side, item, ...berryCureMessage(effect, status, true, moveEnd) });
    mon.volatile.confusion = 0;
    core.emit({ type: "confusion-ended", side, quiet: true });
    consumeHeldItem(core.state, side);
    return true;
  }
  if (effect === "CURE_STATUS") {
    if (!status && !confused) return false;
    core.emit({ type: "held-item", side, item, ...berryCureMessage(effect, status, confused, moveEnd) });
    core.cureStatus(side, true);
    if (confused) {
      mon.volatile.confusion = 0;
      core.emit({ type: "confusion-ended", side, quiet: true });
    }
    consumeHeldItem(core.state, side);
    return true;
  }
  return false;
}

/** Frase da berry de status: BattleScript_BerryCure*Ret, ou gBerryEffectStringIds (Lum) com o último problema copiado no B_BUFF1. */
export function berryCureMessage(effect: string, status: MajorStatus | null, confused: boolean, moveEnd: boolean): { message: string; status: MajorStatus | "confusion" } {
  if (effect === "CURE_STATUS" && status && confused && !moveEnd) return { message: "normalized-status", status };
  return { message: "cured-problem", status: confused && (effect === "CURE_STATUS" || effect === "CURE_CONFUSION") ? "confusion" : status! };
}

function pinchThreshold(mon: Combatant): number {
  return Math.trunc(mon.maxHp / (mon.hold.param || 1));
}

/** ItemBattleEffects(ITEMEFFECT_NORMAL, battler, moveTurn), battle_util.c. */
export function heldItemEffects(core: BattleCore, side: BattlerId, moveTurn: boolean): boolean {
  const mon = core.combatant(side);
  if (mon.hp === 0 || !mon.hold.effect || isKnockedOff(core.state, side)) return false;
  const effect = mon.hold.effect;
  const item = itemName(mon);

  switch (effect) {
    case "RESTORE_HP": {
      if (mon.hp > Math.trunc(mon.maxHp / 2) || moveTurn) return false;
      core.emit({ type: "held-item", side, item, message: "restored-health" });
      core.heal(side, Math.min(mon.hold.param, mon.maxHp - mon.hp), "item", true);
      consumeHeldItem(core.state, side);
      return true;
    }
    case "RESTORE_PP": {
      if (moveTurn) return false;
      const index = mon.instance.moves.findIndex((slot) => slot.move && slot.pp === 0);
      if (index < 0) return false;
      const slot = mon.instance.moves[index]!;
      const max = maxPp(core.data, slot);
      const restored = Math.min(slot.pp + mon.hold.param, max);
      core.emit({ type: "held-item", side, item, message: "restored-pp" });
      core.message("pp-restored", { side, move: slot.move, amount: restored - slot.pp });
      slot.pp = restored;
      consumeHeldItem(core.state, side);
      return true;
    }
    case "RESTORE_STATS":
      return whiteHerb(core, side, mon);
    case "LEFTOVERS": {
      if (mon.hp >= mon.maxHp || moveTurn) return false;
      core.emit({ type: "held-item", side, item, message: "restored-hp-a-little" });
      core.heal(side, Math.max(Math.trunc(mon.maxHp / 16), 1), "item", true);
      return true;
    }
    case "CONFUSE_SPICY":
    case "CONFUSE_DRY":
    case "CONFUSE_SWEET":
    case "CONFUSE_BITTER":
    case "CONFUSE_SOUR": {
      if (mon.hp > Math.trunc(mon.maxHp / 2) || moveTurn) return false;
      const flavor = CONFUSE_BERRIES[effect]!;
      const amount = Math.min(Math.max(Math.trunc(mon.maxHp / (mon.hold.param || 1)), 1), mon.maxHp - mon.hp);
      core.emit({ type: "held-item", side, item, message: "restored-health" });
      core.heal(side, amount, "item", true);
      if (flavorRelation(mon.instance.nature, flavor) < 0) {
        core.message("berry-disliked", { side, item, flavor });
        core.setMoveEffect({ type: "confusion" }, { attacker: side, target: side, primary: true, certain: false, affectsUser: true });
      }
      consumeHeldItem(core.state, side);
      return true;
    }
    case "ATTACK_UP":
    case "DEFENSE_UP":
    case "SPEED_UP":
    case "SP_ATTACK_UP":
    case "SP_DEFENSE_UP": {
      const stat = STAT_UP_BERRIES[effect]!;
      if (mon.hp > pinchThreshold(mon) || moveTurn || mon.volatile.stages[stat] >= MAX_STAT_STAGE) return false;
      core.emit({ type: "held-item", side, item, message: "stat-rose", stat });
      core.changeStat(side, stat, 1, { certain: true, allowMessages: true, byOpponent: false, quiet: true });
      consumeHeldItem(core.state, side);
      return true;
    }
    case "CRITICAL_UP": {
      if (mon.hp > pinchThreshold(mon) || moveTurn || mon.volatile.focusEnergy) return false;
      mon.volatile.focusEnergy = true;
      core.emit({ type: "held-item", side, item, message: "getting-pumped" });
      consumeHeldItem(core.state, side);
      return true;
    }
    case "RANDOM_STAT_UP": {
      if (moveTurn || mon.hp > pinchThreshold(mon)) return false;
      const stages = mon.volatile.stages;
      if (RANDOM_STAT_ORDER.every((stat) => stages[stat] >= MAX_STAT_STAGE)) return false;
      let stat: BattleStat;
      do stat = RANDOM_STAT_ORDER[core.random() % RANDOM_STAT_ORDER.length]!;
      while (stages[stat] === MAX_STAT_STAGE);
      core.emit({ type: "held-item", side, item, message: "stat-rose-sharply", stat });
      core.changeStat(side, stat, 2, { certain: true, allowMessages: true, byOpponent: false, quiet: true });
      consumeHeldItem(core.state, side);
      return true;
    }
    case "CURE_ATTRACT":
      return mentalHerb(core, side, mon);
    default:
      return statusBerryEffect(core, side, mon);
  }
}

/** ItemBattleEffects(ITEMEFFECT_ON_SWITCH_IN): White Herb (Amulet Coin só afeta dinheiro, fora do motor). */
export function switchInItemEffects(core: BattleCore, side: BattlerId): boolean {
  const mon = core.combatant(side);
  if (isKnockedOff(core.state, side)) return false;
  if (mon.hold.effect === "RESTORE_STATS") return whiteHerb(core, side, mon);
  if (mon.hold.effect === "DOUBLE_PRIZE") amuletCoinOnSwitchIn(core.state, side);
  return false;
}

/** ItemBattleEffects(ITEMEFFECT_MOVE_END): roda para todos os batalhadores, na ordem do índice. */
export function moveEndItemEffects(core: BattleCore): void {
  for (const side of core.battlers()) {
    const mon = core.combatant(side);
    if (mon.hp === 0 || !mon.hold.effect || isKnockedOff(core.state, side)) continue;
    switch (mon.hold.effect) {
      case "RESTORE_STATS":
        whiteHerb(core, side, mon);
        break;
      case "CURE_ATTRACT":
        mentalHerb(core, side, mon);
        break;
      default:
        statusBerryEffect(core, side, mon, true);
    }
  }
}

/** MOVEEND_CHOICE_MOVE: grava o golpe travado pela Choice Band. */
export function recordChoiceMove(core: BattleCore, side: BattlerId, move: string): void {
  const mon = core.combatant(side);
  const volatile = mon.volatile;
  if (mon.hold.effect === "CHOICE_BAND" && move !== "struggle" && !volatile.choicedMove) volatile.choicedMove = move;
  if (volatile.choicedMove && !battleMoves(core.data, core.state, side).some((slot) => slot.move === volatile.choicedMove)) volatile.choicedMove = null;
}

/** TrySetCantSelectMoveBattleScript: com Choice Band só o golpe travado pode ser escolhido. */
export function choiceLockedMove(core: BattleCore, side: BattlerId, move: string): string | null {
  const mon = core.combatant(side);
  const locked = mon.volatile.choicedMove ?? null;
  if (mon.hold.effect !== "CHOICE_BAND" || !locked || locked === move) return null;
  if (!battleMoves(core.data, core.state, side).some((slot) => slot.move === locked)) return null;
  return locked;
}

/** CheckMoveLimitations com Choice Band: true se o golpe travado ainda pode ser usado. */
export function choiceAllowsAnyMove(core: BattleCore, side: BattlerId): boolean {
  const mon = core.combatant(side);
  const slots = battleMoves(core.data, core.state, side);
  const locked = mon.volatile.choicedMove ?? null;
  const slot = mon.hold.effect === "CHOICE_BAND" && locked ? slots.find((entry) => entry.move === locked) : undefined;
  if (!slot) return slots.some((entry) => entry.pp > 0);
  return slot.pp > 0;
}
