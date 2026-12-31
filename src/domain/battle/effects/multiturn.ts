import type { MoveData } from "../../gamedata.js";
import type { ChosenMove } from "../actions.js";
import { battleMoves, damageSubstitute, deductPp, hasSubstitute } from "../battlemon.js";
import type { BattleCore } from "../core.js";
import { applyTypeCalc } from "../damage.js";
import { requireMove } from "../data.js";
import { MoveContext } from "../move.js";
import { BATTLER_IDS, MAX_STAT_STAGE, opposite, type QueuedAction } from "../state.js";
import type { BattlerId } from "../types.js";
import { displayName } from "../view.js";
import { hitFromAnimation, hitScript, noAccuracyCalc, reportNoDamage, safeguardBlocks, statusEffect, typeCalc2 } from "./common.js";
import {
  cancelMultiTurnMoves,
  encoredSlotOf,
  hasLockOn,
  isImprisoned,
  lockedMoveOf,
  moveRestriction,
  multiTurnField,
  multiTurnOf,
  typeChartFor,
  uproarKeepsAwake,
  type SemiInvulnerable,
} from "./multiturn-state.js";
import { registerEffects, type EffectHandler } from "./registry.js";

export * from "./multiturn-state.js";

const SIDES = ["player", "foe"] as const satisfies readonly BattlerId[];
const TWO_TURN_EFFECTS = new Set(["RAZOR_WIND", "SKY_ATTACK", "SKULL_BASH", "SOLAR_BEAM", "SEMI_INVULNERABLE"]);
/** gFirstTurnOfTwoStringIds */
const FIRST_TURN_MESSAGES: Record<string, string> = {
  RAZOR_WIND: "charge-razor-wind",
  SOLAR_BEAM: "charge-solar-beam",
  SKULL_BASH: "charge-skull-bash",
  SKY_ATTACK: "charge-sky-attack",
  fly: "charge-fly",
  dig: "charge-dig",
  dive: "charge-dive",
  bounce: "charge-bounce",
};
const SEMI_INVULNERABLE_POSITION: Record<string, SemiInvulnerable> = {
  fly: "air",
  bounce: "air",
  dig: "underground",
  dive: "underwater",
};

// ---------------------------------------------------------------------------
// Utilitários de script

/** Cmd_seteffectwithchance para MOVE_EFFECTs que o core não conhece (RECHARGE, THRASH, UPROAR). */
function customEffectWithChance(ctx: MoveContext, certain: boolean, apply: () => void): void {
  if (certain && !ctx.noEffect) {
    apply();
    return;
  }
  if (ctx.rollSecondary()) apply();
}

function lockMove(ctx: MoveContext): void {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  mt.multipleTurns = true;
  mt.lockedMove = ctx.move.name;
  mt.lockedSlot = ctx.moveSlot;
}

/** BattleScript_HitFromCritCalc */
function hitFromCritCalc(ctx: MoveContext, secondary: () => void): void {
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  if (ctx.noEffect) reportNoDamage(ctx);
  else ctx.applyDamage();
  secondary();
  ctx.tryFaintTarget();
}

function failWithMessage(ctx: MoveContext, key: string, params?: Record<string, string | number>): void {
  ctx.flags.failed = true;
  ctx.message(key, params);
}

/** PressurePPLoseOnUsingImprison / PressurePPLoseOnUsingPerishSong */
function pressurePpLoss(ctx: MoveContext): void {
  if (ctx.foe.ability !== "pressure") return;
  const slot = battleMoves(ctx.core.data, ctx.core.state, ctx.attacker).findIndex((entry) => entry.move === ctx.move.name);
  if (slot >= 0) deductPp(ctx.core.state, ctx.attacker, slot, 1);
}

// ---------------------------------------------------------------------------
// Carga, semi-invulnerável e recarga

/** BattleScriptFirstChargingTurn */
function firstChargingTurn(ctx: MoveContext): void {
  ctx.endSpread = true;
  lockMove(ctx);
  const key = FIRST_TURN_MESSAGES[ctx.move.effect === "SEMI_INVULNERABLE" ? ctx.move.name : ctx.move.effect] ?? "charge-dig";
  ctx.message(key, { side: ctx.attacker });
}

/** RAZOR_WIND, SKY_ATTACK, SKULL_BASH e SOLAR_BEAM */
const twoTurnAttack: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (!mt.multipleTurns) {
    if (ctx.move.effect === "SOLAR_BEAM" && ctx.core.weather() === "sun") {
      lockMove(ctx);
    } else {
      firstChargingTurn(ctx);
      if (ctx.move.effect === "SKULL_BASH") ctx.core.changeStat(ctx.attacker, "defense", 1, { allowMessages: false, byOpponent: false });
      return;
    }
  }
  mt.multipleTurns = false;
  hitScript(ctx, ctx.move.effect === "SKY_ATTACK" ? { type: "flinch" } : null);
};

/** BattleScript_EffectSemiInvulnerable (Fly, Dig, Dive, Bounce) */
const semiInvulnerable: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (!mt.multipleTurns) {
    firstChargingTurn(ctx);
    mt.semiInvulnerable = SEMI_INVULNERABLE_POSITION[ctx.move.name] ?? null;
    return;
  }
  mt.multipleTurns = false;
  if (!ctx.accuracyCheck()) {
    mt.semiInvulnerable = null;
    ctx.reportMiss();
    return;
  }
  mt.semiInvulnerable = null;
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  hitFromAnimation(ctx, ctx.move.name === "bounce" ? statusEffect("paralysis") : null);
};

/** BattleScript_EffectRecharge: MOVE_EFFECT_RECHARGE | AFFECTS_USER | CERTAIN */
const recharge: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  hitFromCritCalc(ctx, () =>
    customEffectWithChance(ctx, true, () => {
      if (ctx.user.hp === 0) return;
      const mt = multiTurnOf(ctx.core.state, ctx.attacker);
      mt.recharge = true;
      mt.lockedMove = ctx.move.name;
      mt.lockedSlot = ctx.moveSlot;
    }),
  );
};

// ---------------------------------------------------------------------------
// Golpes que travam

/** BattleScript_EffectRampage + MOVE_EFFECT_THRASH */
const rampage: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  const starting = mt.rampage === 0;
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  if (ctx.noEffect) reportNoDamage(ctx);
  else ctx.applyDamage();
  if (starting) {
    customEffectWithChance(ctx, false, () => {
      if (ctx.user.hp === 0 || mt.rampage > 0) return;
      lockMove(ctx);
      mt.rampage = (ctx.random() & 1) + 2;
    });
  } else {
    ctx.setEffectWithChance(null);
  }
  if (ctx.flags.doesntAffect) mt.notAffected = true;
  ctx.tryFaintTarget();
};

/** BattleScript_EffectRollout + Cmd_rolloutdamagecalculation */
const rollout: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  ctx.accuracyCheck();
  if (!ctx.flags.missed) typeCalc2(ctx);
  if (ctx.noEffect) {
    cancelMultiTurnMoves(ctx.core.state, ctx.attacker);
    if (ctx.flags.doesntAffect && !ctx.protectedTarget) ctx.reportNoEffect();
    else ctx.reportMiss();
    return;
  }
  if (!mt.multipleTurns) {
    mt.rollout = 5;
    lockMove(ctx);
  }
  if (--mt.rollout === 0) mt.multipleTurns = false;
  let power = ctx.move.power;
  for (let i = 1; i < 5 - mt.rollout; i++) power *= 2;
  if (ctx.user.volatile.defenseCurl) power *= 2;
  ctx.power = power;
  hitFromCritCalc(ctx, () => ctx.setEffectWithChance(null));
};

/** BattleScript_EffectFuryCutter + Cmd_furycuttercalc */
const furyCutter: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  ctx.accuracyCheck();
  if (ctx.noEffect) {
    mt.furyCutter = 0;
    ctx.reportMiss();
    return;
  }
  if (mt.furyCutter !== 5) mt.furyCutter++;
  let power = ctx.move.power;
  for (let i = 1; i < mt.furyCutter; i++) power *= 2;
  ctx.power = power;
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  // jumpifmovehadnoeffect BattleScript_FuryCutterHit: o furycuttercalc roda de novo, vê MOVE_RESULT_NO_EFFECT e zera o contador.
  if (ctx.noEffect) {
    mt.furyCutter = 0;
    reportNoDamage(ctx);
    return;
  }
  ctx.adjustNormalDamage();
  hitFromAnimation(ctx);
};

/** BattleScript_EffectUproar + MOVE_EFFECT_UPROAR */
const uproar: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  if (ctx.noEffect) reportNoDamage(ctx);
  else ctx.applyDamage();
  customEffectWithChance(ctx, false, () => {
    if (ctx.user.hp === 0 || mt.uproar > 0) return;
    lockMove(ctx);
    mt.uproar = (ctx.random() & 3) + 2;
    ctx.message("uproar-start", { side: ctx.attacker });
  });
  if (ctx.flags.doesntAffect) mt.notAffected = true;
  ctx.tryFaintTarget();
};

/** BattleScript_EffectBide (setbide) e BattleScript_BideAttack / BattleScript_BideNoEnergyToAttack */
const bide: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (!mt.bideRelease) {
    lockMove(ctx);
    mt.bideDamage = 0;
    mt.bideTarget = null;
    mt.bide = 2;
    return;
  }
  mt.bideRelease = false;
  mt.multipleTurns = false;
  const stored = mt.bideDamage;
  mt.bideDamage = 0;
  ctx.message("bide-unleashed", { side: ctx.attacker });
  if (stored === 0) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  ctx.typeCalc();
  ctx.clearEffectivenessFlags();
  ctx.damage = stored * 2;
  ctx.adjustSetDamage();
  if (ctx.noEffect) reportNoDamage(ctx);
  else ctx.applyDamage();
  ctx.tryFaintTarget();
};

/** BattleScript_EffectRage */
const rage: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (!ctx.accuracyCheck()) {
    mt.rage = false;
    return ctx.reportMiss();
  }
  if (ctx.foe.hp > 0 && !hasSubstitute(ctx.core.state, ctx.defender)) mt.rage = true;
  hitFromCritCalc(ctx, () => ctx.setEffectWithChance(null));
};

// ---------------------------------------------------------------------------
// Estados com contador

/** Cmd_trysetfutureattack */
const futureSight: EffectHandler = (ctx) => {
  const field = multiTurnField(ctx.core.state);
  const current = field.futureSight[ctx.defender];
  if (current && current.turns !== 0) return ctx.fail();
  field.futureSight[ctx.defender] = {
    move: ctx.move.name,
    by: ctx.attacker,
    turns: 3,
    damage: ctx.helpingHandBoost(ctx.baseDamage(ctx.user, ctx.foe, ctx.move.power, ctx.move.type, false)),
  };
  ctx.message(ctx.move.name === "doom-desire" ? "chose-doom-desire" : "foresaw-attack", { side: ctx.attacker });
};

/** Cmd_trywish (0) */
const wish: EffectHandler = (ctx) => {
  const field = multiTurnField(ctx.core.state);
  const current = field.wish[ctx.attacker];
  if (current && current.turns !== 0) return ctx.fail();
  field.wish[ctx.attacker] = { turns: 2, partyIndex: ctx.core.partyIndex(ctx.attacker) };
};

/** BattleScript_EffectYawn */
const yawn: EffectHandler = (ctx) => {
  const core = ctx.core;
  const foe = ctx.foe;
  if (foe.ability === "vital-spirit" || foe.ability === "insomnia") {
    ctx.flags.failed = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: foe.ability, message: "made-ineffective" });
    return;
  }
  if (hasSubstitute(core.state, ctx.defender)) return ctx.fail();
  if (safeguardBlocks(ctx)) return;
  if (!noAccuracyCalc(ctx, true)) return;
  if (uproarKeepsAwake(core.state, foe.ability)) return ctx.fail();
  const target = multiTurnOf(core.state, ctx.defender);
  if (target.yawn > 0 || foe.instance.status) return ctx.fail();
  target.yawn = 2;
  ctx.message("made-drowsy", { side: ctx.attacker, foe: ctx.defender });
};

/** Cmd_trysetperishsong */
const perishSong: EffectHandler = (ctx) => {
  const core = ctx.core;
  let notAffected = 0;
  const battlers = core.battlers();
  for (const side of battlers) {
    const mt = multiTurnOf(core.state, side);
    if (mt.perishSong !== null || core.combatant(side).ability === "soundproof") notAffected++;
    else mt.perishSong = 3;
  }
  pressurePpLoss(ctx);
  if (notAffected === battlers.length) return ctx.fail();
  ctx.message("perish-song-start");
  for (const side of battlers) {
    if (core.combatant(side).ability === "soundproof") {
      ctx.emit({ type: "ability", side, ability: "soundproof", message: "blocks-move", move: ctx.move.name });
    }
  }
};

/** BattleScript_EffectNightmare */
const nightmare: EffectHandler = (ctx) => {
  const target = multiTurnOf(ctx.core.state, ctx.defender);
  if (hasSubstitute(ctx.core.state, ctx.defender) || target.nightmare) return ctx.fail();
  if (ctx.foe.instance.status !== "sleep") return ctx.fail();
  target.nightmare = true;
  ctx.message("nightmare-start", { side: ctx.defender });
};

/** Cmd_trysetroots */
const ingrain: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (mt.rooted) return ctx.fail();
  mt.rooted = true;
  ctx.message("planted-roots", { side: ctx.attacker });
};

/** Cmd_stockpile */
const stockpile: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (mt.stockpile === 3) {
    ctx.flags.missed = true;
    ctx.message("cant-stockpile", { side: ctx.attacker });
    return;
  }
  mt.stockpile++;
  ctx.message("stockpiled", { side: ctx.attacker, count: mt.stockpile });
};

/** BattleScript_EffectSpitUp + Cmd_stockpiletobasedamage */
const spitUp: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (ctx.isDefenderProtected()) {
    if (mt.stockpile === 0) return failWithMessage(ctx, "failed-to-spit-up", { side: ctx.attacker });
    mt.stockpile = 0;
    ctx.protectCheck();
    ctx.reportMiss();
    return;
  }
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (mt.stockpile === 0) return failWithMessage(ctx, "failed-to-spit-up", { side: ctx.attacker });
  ctx.damage = ctx.helpingHandBoost(ctx.baseDamage(ctx.user, ctx.foe, ctx.move.power, ctx.move.type, false) * mt.stockpile);
  mt.stockpile = 0;
  ctx.typeCalc();
  ctx.adjustSetDamage();
  hitFromAnimation(ctx);
};

/** BattleScript_EffectSwallow + Cmd_stockpiletohpheal */
const swallow: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  const user = ctx.user;
  if (mt.stockpile === 0) return failWithMessage(ctx, "failed-to-swallow", { side: ctx.attacker });
  if (user.hp === user.maxHp) {
    mt.stockpile = 0;
    return ctx.fail("hp-full");
  }
  const amount = Math.max(Math.trunc(user.maxHp / (1 << (3 - mt.stockpile))), 1);
  mt.stockpile = 0;
  ctx.core.heal(ctx.attacker, amount, "move");
};

const destinyBond: EffectHandler = (ctx) => {
  multiTurnOf(ctx.core.state, ctx.attacker).destinyBond = true;
  ctx.message("destiny-bond-start", { side: ctx.attacker });
};

const grudge: EffectHandler = (ctx) => {
  const mt = multiTurnOf(ctx.core.state, ctx.attacker);
  if (mt.grudge) return ctx.fail();
  mt.grudge = true;
  ctx.message("grudge-start", { side: ctx.attacker });
};

/** BattleScript_EffectLockOn + Cmd_setalwayshitflag */
const lockOn: EffectHandler = (ctx) => {
  if (hasSubstitute(ctx.core.state, ctx.defender)) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  const target = multiTurnOf(ctx.core.state, ctx.defender);
  target.lockOn = 2;
  target.lockOnBy = ctx.attacker;
  ctx.message("took-aim", { side: ctx.attacker, foe: ctx.defender });
};

const foresight: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  multiTurnOf(ctx.core.state, ctx.defender).foresight = true;
  ctx.message("identified", { side: ctx.defender });
};

const charge: EffectHandler = (ctx) => {
  multiTurnOf(ctx.core.state, ctx.attacker).charge = 2;
  ctx.message("charging-power", { side: ctx.attacker });
};

// ---------------------------------------------------------------------------
// Restrições de escolha

/** Cmd_disablelastusedattack */
const disable: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  const target = multiTurnOf(ctx.core.state, ctx.defender);
  const last = ctx.foe.volatile.lastMove;
  const moves = battleMoves(ctx.core.data, ctx.core.state, ctx.defender);
  const slot = moves.findIndex((entry) => entry.move === last);
  if (target.disabledMove !== null || slot < 0 || moves[slot]!.pp === 0) return ctx.fail();
  target.disabledMove = moves[slot]!.move;
  target.disableTimer = (ctx.random() & 3) + 2;
  ctx.message("move-disabled", { side: ctx.defender, move: target.disabledMove });
};

/** Cmd_trysetencore */
const encore: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  const target = multiTurnOf(ctx.core.state, ctx.defender);
  const last = ctx.foe.volatile.lastMove;
  const moves = battleMoves(ctx.core.data, ctx.core.state, ctx.defender);
  let slot = moves.findIndex((entry) => entry.move === last);
  if (last === "struggle" || last === "encore" || last === "mirror-move") slot = -1;
  if (target.encoredMove !== null || slot < 0 || moves[slot]!.pp === 0) return ctx.fail();
  target.encoredMove = moves[slot]!.move;
  target.encoredSlot = slot;
  target.encoreTimer = (ctx.random() & 3) + 3;
  ctx.message("got-encore", { side: ctx.defender });
};

const taunt: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  const target = multiTurnOf(ctx.core.state, ctx.defender);
  if (target.taunt !== 0) return ctx.fail();
  target.taunt = 2;
  ctx.message("fell-for-taunt", { side: ctx.defender });
};

const torment: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  const target = multiTurnOf(ctx.core.state, ctx.defender);
  if (target.torment) return ctx.fail();
  target.torment = true;
  ctx.message("subjected-to-torment", { side: ctx.defender });
};

/**
 * Cmd_tryimprison: PressurePPLoseOnUsingImprison tira 1 PP por oponente com Pressure; depois procura golpe em comum com
 * qualquer oponente (na Gen 3 falha se não houver nenhum).
 */
const imprison: EffectHandler = (ctx) => {
  const core = ctx.core;
  const mt = multiTurnOf(core.state, ctx.attacker);
  if (mt.imprison) return ctx.fail();
  const foes = core.foesOf(ctx.attacker);
  const slot = battleMoves(core.data, core.state, ctx.attacker).findIndex((entry) => entry.move === ctx.move.name);
  for (const foe of foes) {
    if (slot >= 0 && core.combatant(foe).ability === "pressure") deductPp(core.state, ctx.attacker, slot, 1);
  }
  const own = battleMoves(core.data, core.state, ctx.attacker).map((entry) => entry.move);
  const shares = (foe: BattlerId) => battleMoves(core.data, core.state, foe).some((entry) => own.includes(entry.move));
  if (!foes.some(shares)) return ctx.fail();
  mt.imprison = true;
  ctx.message("sealed-moves", { side: ctx.attacker });
};

/** Cmd_tryinfatuating */
const attract: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  const foe = ctx.foe;
  if (foe.ability === "oblivious") {
    ctx.flags.failed = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: "oblivious", message: "prevents-romance" });
    return;
  }
  const userGender = ctx.user.instance.gender;
  const foeGender = foe.instance.gender;
  if (userGender === foeGender || foe.volatile.infatuatedWith || userGender === "genderless" || foeGender === "genderless") {
    return ctx.fail();
  }
  foe.volatile.infatuatedWith = ctx.attacker;
  ctx.message("fell-in-love", { side: ctx.defender });
};

// ---------------------------------------------------------------------------
// Jump Kick e Triple Kick

/** BattleScript_EffectRecoilIfMiss */
const recoilIfMiss: EffectHandler = (ctx) => {
  if (ctx.accuracyCheck()) {
    hitFromCritCalc(ctx, () => ctx.setEffectWithChance(null));
    return;
  }
  ctx.reportMiss();
  if (ctx.flags.doesntAffect) return;
  ctx.message("kept-going-and-crashed", { side: ctx.attacker });
  ctx.critical = false;
  ctx.damageCalc();
  ctx.damage = applyTypeCalc(typeChartFor(ctx.core, ctx.defender), ctx.damage, ctx.user, ctx.foe, ctx.moveType, ctx.move.power).damage;
  ctx.adjustNormalDamage();
  let crash = Math.max(Math.trunc(ctx.damage / 2), 1);
  crash = Math.min(crash, Math.trunc(ctx.foe.maxHp / 2));
  ctx.core.damage(ctx.attacker, crash, "recoil");
  ctx.tryFaint(ctx.attacker);
};

/** BattleScript_EffectTripleKick */
const tripleKick: EffectHandler = (ctx) => {
  let power = 0;
  let hits = 0;
  let remaining = 3;
  let stopped = false;
  for (;;) {
    if (ctx.user.hp === 0) break;
    if (ctx.foe.hp === 0 || (ctx.user.instance.status === "sleep" && ctx.move.name !== "sleep-talk")) {
      stopped = true;
      break;
    }
    if (!ctx.accuracyCheck()) {
      stopped = true;
      break;
    }
    ctx.flags = { ...ctx.flags, missed: false, doesntAffect: false, failed: false, superEffective: false, notVeryEffective: false, endured: false, hungOn: false };
    ctx.critical = false;
    ctx.dmgMultiplier = 1;
    ctx.focusBanded = false;
    power += 10;
    hits++;
    ctx.power = power;
    ctx.critCalc();
    ctx.damageCalc();
    ctx.typeCalc();
    ctx.adjustNormalDamage();
    if (ctx.noEffect) {
      stopped = true;
      break;
    }
    ctx.applyDamage();
    if (ctx.flags.endured) break;
    if (--remaining === 0) break;
  }
  if (stopped) {
    if (hits === 0) {
      if (ctx.flags.missed && !ctx.flags.doesntAffect) ctx.reportMiss();
      else reportNoDamage(ctx);
    } else {
      ctx.flags.missed = false;
      if (ctx.flags.doesntAffect) reportNoDamage(ctx);
    }
  }
  if (hits > 0 && !ctx.flags.doesntAffect) ctx.emit({ type: "multi-hit", side: ctx.attacker, hits });
  ctx.setEffectWithChance(null);
  ctx.tryFaintTarget();
};

registerEffects({
  RECHARGE: recharge,
  SEMI_INVULNERABLE: semiInvulnerable,
  RAZOR_WIND: twoTurnAttack,
  SOLAR_BEAM: twoTurnAttack,
  SKULL_BASH: twoTurnAttack,
  SKY_ATTACK: twoTurnAttack,
  RAMPAGE: rampage,
  ROLLOUT: rollout,
  FURY_CUTTER: furyCutter,
  UPROAR: uproar,
  BIDE: bide,
  RAGE: rage,
  FUTURE_SIGHT: futureSight,
  WISH: wish,
  YAWN: yawn,
  PERISH_SONG: perishSong,
  NIGHTMARE: nightmare,
  INGRAIN: ingrain,
  STOCKPILE: stockpile,
  SPIT_UP: spitUp,
  SWALLOW: swallow,
  DESTINY_BOND: destinyBond,
  GRUDGE: grudge,
  LOCK_ON: lockOn,
  FORESIGHT: foresight,
  CHARGE: charge,
  DISABLE: disable,
  ENCORE: encore,
  TAUNT: taunt,
  TORMENT: torment,
  IMPRISON: imprison,
  ATTRACT: attract,
  RECOIL_IF_MISS: recoilIfMiss,
  TRIPLE_KICK: tripleKick,
});

// ---------------------------------------------------------------------------
// Ganchos chamados por actions.ts / engine.ts

/** Primeiro turno de golpe de carga: o script não imprime "X usou Y!" (sem attackstring). */
export function isChargingTurn(core: BattleCore, side: BattlerId, move: MoveData): boolean {
  if (!TWO_TURN_EFFECTS.has(move.effect)) return false;
  if (multiTurnOf(core.state, side).multipleTurns) return false;
  return !(move.effect === "SOLAR_BEAM" && core.weather() === "sun");
}

/** Antes do "X usou Y!": primeiro turno de carga e liberação do Bide não têm attackstring. */
export function suppressAttackString(core: BattleCore, side: BattlerId, move: MoveData): boolean {
  return isChargingTurn(core, side, move) || multiTurnOf(core.state, side).bideRelease;
}

/** HITMARKER_NO_PPDEDUCT / STATUS2_MULTIPLETURNS: turnos seguintes não gastam PP nem checam PP 0. */
export function skipsPpDeduction(core: BattleCore, side: BattlerId): boolean {
  return core.state.volatile[side].multiturn?.multipleTurns ?? false;
}

/** HandleAction_UseMove: golpe travado (MULTIPLETURNS/RECHARGE) e Encore trocam o golpe na hora de executar. */
export function resolveChosenMove(core: BattleCore, side: BattlerId, chosen: ChosenMove): ChosenMove {
  if (chosen.slot === null && chosen.move.name === "struggle") return chosen;
  const locked = lockedMoveOf(core.state, side);
  if (locked) return locked.move === chosen.move.name && locked.slot === chosen.slot ? chosen : { slot: locked.slot, move: requireMove(core.data, locked.move) };
  const mt = core.state.volatile[side].multiturn;
  if (!mt?.encoredMove) return chosen;
  const slot = encoredSlotOf(core.data, core.state, side);
  if (slot !== null) return slot === chosen.slot ? chosen : { slot, move: requireMove(core.data, mt.encoredMove) };
  const moves = battleMoves(core.data, core.state, side);
  const replaced = moves[mt.encoredSlot]?.move;
  const encoredSlot = mt.encoredSlot;
  mt.encoredMove = null;
  mt.encoredSlot = 0;
  mt.encoreTimer = 0;
  return replaced ? { slot: encoredSlot, move: requireMove(core.data, replaced) } : chosen;
}

/** Ação forçada quando o batalhador não escolhe nada (STATUS2_MULTIPLETURNS ou STATUS2_RECHARGE). */
export function lockedAction(core: BattleCore, side: BattlerId): Extract<QueuedAction, { kind: "move" }> | null {
  const locked = lockedMoveOf(core.state, side);
  if (!locked) return null;
  return { side, kind: "move", slot: locked.slot, move: locked.move };
}

/** CheckMoveLimitations (sem Choice Band, que fica com held-items.ts). */
export function isMoveUsable(core: BattleCore, side: BattlerId, slot: number): boolean {
  const entry = battleMoves(core.data, core.state, side)[slot];
  return !!entry && entry.pp > 0 && moveRestriction(core.data, core.state, side, slot) === null;
}

/** TryClearRageStatuses: no início do turno, Rage só continua se o golpe escolhido for Rage. */
export function clearRageStatuses(core: BattleCore, actions: readonly QueuedAction[]): void {
  for (const side of core.battlers()) {
    const mt = core.state.volatile[side].multiturn;
    if (!mt?.rage) continue;
    const action = actions.find((entry) => entry.side === side);
    if (!action || action.kind !== "move" || action.move !== "rage") mt.rage = false;
  }
}

export type CancelerStage = "flags" | "recharge" | "restrictions" | "bide";

/** Etapas de AtkCanceler_UnableToUseMove que pertencem aos golpes de vários turnos. false = não age. */
export function multiTurnCanceler(core: BattleCore, side: BattlerId, move: MoveData, stage: CancelerStage): boolean {
  const state = core.state;
  const mt = multiTurnOf(state, side);
  switch (stage) {
    case "flags": {
      mt.destinyBond = false;
      mt.grudge = false;
      mt.bideStoring = false;
      mt.bideRelease = false;
      mt.notAffected = false;
      const mon = core.combatant(side);
      if (mon.instance.status === "sleep" && uproarKeepsAwake(state, mon.ability)) {
        core.cureStatus(side);
        mt.nightmare = false;
        core.message("woke-up-uproar", { side });
      }
      return true;
    }
    case "recharge":
      if (core.instance(side).status !== "sleep") mt.nightmare = false;
      if (!mt.recharge) return true;
      mt.recharge = false;
      cancelMultiTurnMoves(state, side);
      core.message("must-recharge", { side });
      return false;
    case "restrictions":
      if (mt.disabledMove !== null && mt.disabledMove === move.name) {
        core.message("move-is-disabled", { side, move: move.name });
        return false;
      }
      if (mt.taunt && move.power === 0) {
        core.message("cant-use-taunt", { side, move: move.name });
        return false;
      }
      if (isImprisoned(core.data, state, side, move.name)) {
        core.message("cant-use-sealed", { side, move: move.name });
        return false;
      }
      return true;
    case "bide": {
      if (mt.bide > 0) {
        mt.bide--;
        if (mt.bide > 0) {
          mt.bideStoring = true;
          core.message("bide-storing", { side });
          return false;
        }
        mt.bideRelease = true;
      }
      return true;
    }
  }
}

/** Quem não consegue agir cancela os golpes de vários turnos (CancelMultiTurnMoves em cada script de falha). */
export function onMoveCanceled(core: BattleCore, side: BattlerId): void {
  const mt = core.state.volatile[side].multiturn;
  if (!mt || mt.bideStoring) return;
  cancelMultiTurnMoves(core.state, side);
}

/** MOVEEND_RAGE */
export function rageMoveEnd(core: BattleCore, ctx: MoveContext): void {
  const target = ctx.defender;
  const mt = core.state.volatile[target].multiturn;
  if (!mt?.rage || target === ctx.attacker) return;
  const stages = core.state.volatile[target].stages;
  if (core.hp(target) === 0 || ctx.noEffect || !ctx.targetDamaged || ctx.move.power === 0 || stages.attack >= MAX_STAT_STAGE) return;
  stages.attack++;
  core.message("rage-building", { side: target });
}

/** Troca do jogador sem Baton Pass (SwitchInClearSetData): o selvagem perde o Lock-On do Pokémon que saiu. */
export function onPlayerSwitchIn(core: BattleCore): void {
  if (core.isTrainer) return;
  const mt = core.state.volatile.foe.multiturn;
  if (mt?.lockOnBy === "player") {
    mt.lockOn = 0;
    mt.lockOnBy = null;
  }
}

/** ClearFuryCutterDestinyBondGrudge (usar item, falhar ao fugir). */
export function clearFuryCutterDestinyBondGrudge(core: BattleCore, side: BattlerId): void {
  const mt = core.state.volatile[side].multiturn;
  if (!mt) return;
  mt.furyCutter = 0;
  mt.destinyBond = false;
  mt.grudge = false;
}

// ---------------------------------------------------------------------------
// Fim de turno

/** ENDTURN_WISH (entre Safeguard e o clima), na ordem de fim de turno. */
export function fieldEndTurn(core: BattleCore, order: readonly BattlerId[]): void {
  const field = multiTurnField(core.state);
  field.endTurnOrder = [...order];
  for (const side of order) {
    const wishState = field.wish[side];
    if (!wishState || wishState.turns === 0) continue;
    if (--wishState.turns !== 0) continue;
    field.wish[side] = null;
    if (!core.isPresent(side)) continue;
    const mon = core.combatant(side);
    if (mon.hp === 0) continue;
    core.message("wish-came-true", { side, partyIndex: wishState.partyIndex, name: displayName(core.data, core.party(side)[wishState.partyIndex]!) });
    if (mon.hp === mon.maxHp) core.message("hp-full", { side });
    else core.heal(side, Math.max(Math.trunc(mon.maxHp / 2), 1), "wish");
  }
}

/** ENDTURN_INGRAIN (antes das habilidades). */
export function endTurnIngrain(core: BattleCore, side: BattlerId): void {
  const mt = core.state.volatile[side].multiturn;
  const mon = core.combatant(side);
  if (!mt?.rooted || mon.hp === mon.maxHp || mon.hp === 0) return;
  core.message("ingrain-heal", { side });
  core.heal(side, Math.max(Math.trunc(mon.maxHp / 16), 1), "ingrain");
}

/** ENDTURN_NIGHTMARES (depois de queimadura, antes de Curse). true = causou dano. */
export function endTurnNightmare(core: BattleCore, side: BattlerId): boolean {
  const mt = core.state.volatile[side].multiturn;
  if (!mt?.nightmare || core.hp(side) === 0) return false;
  if (core.instance(side).status !== "sleep") {
    mt.nightmare = false;
    return false;
  }
  core.message("nightmare-damage", { side });
  core.damage(side, Math.max(Math.trunc(core.combatant(side).maxHp / 4), 1), "other");
  core.checkFaint(side);
  return true;
}

/** ENDTURN_UPROAR até ENDTURN_YAWN (depois de Wrap, antes de ITEMS2). */
export function endTurnLate(core: BattleCore, side: BattlerId): void {
  const state = core.state;
  const mt = state.volatile[side].multiturn;
  if (!mt) return;

  if (mt.uproar > 0) {
    for (const sleeper of core.battlers()) {
      const mon = core.combatant(sleeper);
      if (mon.instance.status !== "sleep" || mon.ability === "soundproof") continue;
      core.cureStatus(sleeper);
      const sleeperMt = state.volatile[sleeper].multiturn;
      if (sleeperMt) sleeperMt.nightmare = false;
      core.message("woke-up-in-uproar", { side: sleeper });
    }
    mt.uproar--;
    if (mt.notAffected) {
      cancelMultiTurnMoves(state, side);
      core.message("uproar-ends", { side });
    } else if (mt.uproar > 0) {
      mt.multipleTurns = true;
      core.message("uproar-continues", { side });
    } else {
      core.message("uproar-ends", { side });
      cancelMultiTurnMoves(state, side);
    }
  }

  if (mt.rampage > 0) {
    mt.rampage--;
    if (mt.notAffected) cancelMultiTurnMoves(state, side);
    else if (mt.rampage === 0 && mt.multipleTurns) {
      mt.multipleTurns = false;
      const volatile = state.volatile[side];
      const mon = core.combatant(side);
      if (volatile.confusion === 0 && mon.hp !== 0 && mon.ability !== "own-tempo") {
        volatile.confusion = (core.random() % 4) + 2;
        core.message("fatigue-confusion", { side });
      }
    }
  }

  if (mt.disableTimer > 0) {
    const moves = battleMoves(core.data, state, side);
    if (!moves.some((entry) => entry.move === mt.disabledMove)) {
      mt.disabledMove = null;
      mt.disableTimer = 0;
    } else if (--mt.disableTimer === 0) {
      mt.disabledMove = null;
      core.message("disable-ended", { side });
    }
  }

  if (mt.encoreTimer > 0) {
    const entry = battleMoves(core.data, state, side)[mt.encoredSlot];
    if (entry?.move !== mt.encoredMove) {
      mt.encoredMove = null;
      mt.encoreTimer = 0;
    } else if (--mt.encoreTimer === 0 || entry.pp === 0) {
      mt.encoredMove = null;
      mt.encoreTimer = 0;
      core.message("encore-ended", { side });
    }
  }

  if (mt.lockOn > 0 && --mt.lockOn === 0) mt.lockOnBy = null;
  if (mt.charge > 0) mt.charge--;
  if (mt.taunt > 0) mt.taunt--;

  if (mt.yawn > 0) {
    mt.yawn--;
    const mon = core.combatant(side);
    if (
      mt.yawn === 0 &&
      !mon.instance.status &&
      mon.ability !== "vital-spirit" &&
      mon.ability !== "insomnia" &&
      !uproarKeepsAwake(state, mon.ability)
    ) {
      cancelMultiTurnMoves(state, side);
      core.setStatus(side, "sleep", "yawn");
    }
  }
}

/** HandleWishPerishSongOnTurnEnd: Future Sight/Doom Desire e Perish Song, depois das trocas por desmaio. */
export function runLateEndTurn(core: BattleCore, handleFaints: () => boolean): boolean {
  const field = multiTurnField(core.state);
  const indexes: readonly BattlerId[] = core.isDouble ? BATTLER_IDS : SIDES;
  const order = field.endTurnOrder ?? [...indexes];
  const count = indexes.length;
  let step = field.late ?? 0;
  while (step < count * 2) {
    const current = step++;
    field.late = step;
    let acted = false;
    if (current < count) {
      const target = indexes[current]!;
      if (core.isPresent(target)) acted = futureAttackHits(core, target);
    } else {
      const side = order[current - count];
      if (side && core.isPresent(side)) acted = perishCountDown(core, side);
    }
    if (acted && handleFaints()) return true;
  }
  field.late = null;
  field.endTurnOrder = null;
  return false;
}

/**
 * BattleTurnPassed (battle_main.c:2965-2969): HandleWishPerishSongOnTurnEnd não olha o gBattleOutcome, então o que falta do
 * fim de turno tardio ainda roda com a batalha decidida. Quem cair agora só muda o resultado (vitória vira empate).
 */
export function runDecidedLateEndTurn(core: BattleCore): void {
  runLateEndTurn(core, () => false);
}

function futureAttackHits(core: BattleCore, target: BattlerId): boolean {
  const field = multiTurnField(core.state);
  const attack = field.futureSight[target];
  if (!attack || attack.turns === 0) return false;
  if (--attack.turns !== 0) return false;
  field.futureSight[target] = null;
  if (core.hp(target) === 0) return false;
  const move = requireMove(core.data, attack.move);
  core.message("took-future-attack", { side: target, move: attack.move });
  const attacker = !core.isDouble ? opposite(target) : core.isPresent(attack.by) ? attack.by : (core.foesOf(target)[0] ?? attack.by);
  const ctx = new MoveContext(core, attacker, move, 0, target);
  if (!ctx.accuracyCheck()) {
    core.emit({ type: "move-failed", side: ctx.attacker, move: move.name, reason: "failed" });
    return false;
  }
  ctx.damage = attack.damage;
  ctx.adjustNormalDamage();
  if (hasSubstitute(core.state, target)) damageSubstitute(core, target, ctx.damage, false);
  else core.damage(target, ctx.damage, "other");
  ctx.resultMessages();
  core.checkFaint(target);
  return true;
}

function perishCountDown(core: BattleCore, side: BattlerId): boolean {
  const mt = core.state.volatile[side].multiturn;
  if (!mt || mt.perishSong === null) return false;
  const count = mt.perishSong;
  core.message("perish-count", { side, count });
  if (count > 0) {
    mt.perishSong = count - 1;
    return false;
  }
  mt.perishSong = null;
  core.damage(side, core.hp(side), "other");
  core.checkFaint(side);
  return true;
}
