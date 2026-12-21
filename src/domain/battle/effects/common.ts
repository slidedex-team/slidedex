import type { MajorStatus } from "../../pokemon/types.js";
import { hasSubstitute } from "../battlemon.js";
import { hasType } from "../combatant.js";
import type { MoveEffect } from "../core.js";
import type { MoveContext, SecondaryOptions } from "../move.js";
import { sideOf } from "../state.js";
import type { BattleStat } from "../types.js";
import { perHitMoveEnd } from "../abilities.js";
import { applyTypeCalc } from "../damage.js";
import { hasLockOn, typeChartFor } from "./multiturn-state.js";

export function statusEffect(status: MajorStatus): MoveEffect {
  return { type: "status", status };
}

export function statEffect(stat: BattleStat, stages: number): MoveEffect {
  return { type: "stat", stat, stages };
}

export function hitScript(ctx: MoveContext, secondary: MoveEffect | null = null, options: SecondaryOptions = {}): void {
  if (!ctx.accuracyCheck()) {
    ctx.reportMiss();
    return;
  }
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  hitFromAnimation(ctx, secondary, options);
}

export function hitFromAnimation(ctx: MoveContext, secondary: MoveEffect | null = null, options: SecondaryOptions = {}): void {
  if (ctx.noEffect) reportNoDamage(ctx);
  else ctx.applyDamage();
  ctx.setEffectWithChance(secondary, options);
  ctx.tryFaintTarget();
}

export function reportNoDamage(ctx: MoveContext): void {
  if (ctx.flags.doesntAffect) ctx.reportNoEffect();
  else if (ctx.flags.missed && !ctx.flags.failed) {
    const foe = ctx.foe;
    if (foe.ability !== "wonder-guard" && foe.ability !== "levitate") ctx.reportMiss();
  }
}

export function fixedDamageScript(ctx: MoveContext, compute: (ctx: MoveContext) => number): void {
  if (!ctx.accuracyCheck()) {
    ctx.reportMiss();
    return;
  }
  ctx.typeCalc();
  ctx.clearEffectivenessFlags();
  ctx.damage = compute(ctx);
  ctx.adjustSetDamage();
  hitFromAnimation(ctx);
}

export function multiHitScript(ctx: MoveContext, fixedHits: number | null, effect: MoveEffect | null): void {
  if (!ctx.accuracyCheck()) {
    ctx.reportMiss();
    return;
  }
  let counter: number;
  if (fixedHits !== null) counter = fixedHits;
  else {
    counter = ctx.random() & 3;
    counter = counter > 1 ? (ctx.random() & 3) + 2 : counter + 2;
  }
  let hits = 0;
  let stoppedByNoEffect = false;
  while (counter > 0) {
    if (ctx.user.hp === 0) break;
    if (ctx.foe.hp === 0) break;
    if (ctx.user.instance.status === "sleep" && ctx.move.name !== "sleep-talk") break;
    ctx.flags = { ...ctx.flags, missed: false, doesntAffect: false, failed: false, superEffective: false, notVeryEffective: false, endured: false, hungOn: false };
    ctx.critical = false;
    ctx.dmgMultiplier = 1;
    ctx.focusBanded = false;
    ctx.critCalc();
    ctx.damageCalc();
    ctx.typeCalc();
    if (ctx.noEffect) {
      stoppedByNoEffect = true;
      break;
    }
    ctx.adjustNormalDamage();
    ctx.applyDamage();
    hits++;
    perHitMoveEnd(ctx);
    if (ctx.flags.endured) break;
    counter--;
  }
  if (stoppedByNoEffect) reportNoDamage(ctx);
  if (!ctx.noEffect) ctx.emit({ type: "multi-hit", side: ctx.attacker, hits });
  ctx.setEffectWithChance(effect);
  ctx.tryFaintTarget();
}

export function statUpScript(ctx: MoveContext, stat: BattleStat, stages: number): void {
  const changed = ctx.core.changeStat(ctx.attacker, stat, stages, { allowMessages: true, byOpponent: false });
  if (!changed) ctx.flags.missed = true;
}

export function multiStatUpScript(ctx: MoveContext, first: BattleStat, second: BattleStat): void {
  const stages = ctx.user.volatile.stages;
  if (stages[first] >= 6 && stages[second] >= 6) {
    ctx.fail("stats-wont-increase");
    return;
  }
  ctx.core.changeStat(ctx.attacker, first, 1, { allowMessages: true, byOpponent: false });
  ctx.core.changeStat(ctx.attacker, second, 1, { allowMessages: true, byOpponent: false });
}

export function statDownScript(ctx: MoveContext, stat: BattleStat, stages: number): void {
  if (substituteBlocks(ctx)) return;
  if (!ctx.accuracyCheck()) {
    ctx.reportMiss();
    return;
  }
  ctx.core.changeStat(ctx.defender, stat, -stages, { allowMessages: true, byOpponent: true });
}

/** Cmd_typecalc2: só marca DOESNT_AFFECT/MISSED; super efetivo e pouco efetivo ficam no local `flags` e não chegam ao gMoveResultFlags. */
export function typeCalc2(ctx: MoveContext): void {
  const foe = ctx.foe;
  const result = applyTypeCalc(typeChartFor(ctx.core, ctx.defender), 0, ctx.user, foe, ctx.move.type, ctx.move.power);
  if (result.levitate) {
    ctx.flags.missed = true;
    ctx.flags.doesntAffect = true;
    ctx.groundMiss = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: "levitate", message: "ground-miss" });
    return;
  }
  if (result.noEffect) {
    ctx.flags.doesntAffect = true;
    return;
  }
  if (result.wonderGuard) {
    ctx.flags.missed = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: "wonder-guard", message: "avoided-damage" });
  }
}

/**
 * Cmd_accuracycheck com NO_ACC_CALC / NO_ACC_CALC_CHECK_LOCK_ON indo para BattleScript_ButItFailed: sem sorteio de precisão.
 * O Lock-On de quem usa (só no CHECK_LOCK_ON) acerta antes de tudo, até contra o Protect. O alvo semi-invulnerável
 * (Fly/Dig/Dive/Bounce) faz falhar com "But it failed!"; o Protect marca MOVE_RESULT_MISSED e sai "protected itself!".
 */
export function noAccuracyCalc(ctx: MoveContext, checkLockOn: boolean): boolean {
  const state = ctx.core.state;
  if (checkLockOn && hasLockOn(state, ctx.attacker, ctx.defender)) return true;
  if (state.volatile[ctx.defender].multiturn?.semiInvulnerable) {
    ctx.flags.missed = true;
    ctx.fail();
    return false;
  }
  if (!ctx.protectCheck()) {
    ctx.failMissed();
    return false;
  }
  return true;
}

export function targetHasSubstitute(ctx: MoveContext): boolean {
  return hasSubstitute(ctx.core.state, ctx.defender);
}

export function substituteBlocks(ctx: MoveContext): boolean {
  if (!targetHasSubstitute(ctx)) return false;
  ctx.fail();
  return true;
}

export function safeguardBlocks(ctx: MoveContext): boolean {
  if (ctx.core.state.sides[sideOf(ctx.defender)].safeguard > 0) {
    ctx.fail("safeguard", ctx.defender);
    return true;
  }
  return false;
}

export function notAffected(ctx: MoveContext): void {
  ctx.flags.doesntAffect = true;
  ctx.reportNoEffect();
}

export function isPoisonImmuneType(ctx: MoveContext): boolean {
  const foe = ctx.foe;
  return hasType(foe, "poison") || hasType(foe, "steel");
}
