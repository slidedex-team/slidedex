import { hasType } from "../combatant.js";
import type { MoveContext } from "../move.js";
import { raidOf, sideOf } from "../state.js";
import type { BattleStat } from "../types.js";
import {
  fixedDamageScript,
  hitFromAnimation,
  hitScript,
  isPoisonImmuneType,
  multiHitScript,
  multiStatUpScript,
  noAccuracyCalc,
  notAffected,
  reportNoDamage,
  safeguardBlocks,
  statDownScript,
  statEffect,
  statusEffect,
  statUpScript,
  substituteBlocks,
  targetHasSubstitute,
} from "./common.js";
import { registerEffects, type EffectHandler } from "./registry.js";
import { hasLockOn, uproarSleepBlock } from "./multiturn-state.js";

const PROTECT_SUCCESS_RATES = [0xffff, 0x7fff, 0x3fff, 0x1fff];
const PROTECT_LIKE = new Set(["protect", "detect", "endure"]);
const SCREEN_MESSAGES = { reflect: "reflect-start", lightScreen: "light-screen-start", mist: "mist-start", safeguard: "safeguard-start" } as const;

const hit: EffectHandler = (ctx) => hitScript(ctx);

const statUp =
  (stat: BattleStat, stages: number): EffectHandler =>
  (ctx) =>
    statUpScript(ctx, stat, stages);

const statDown =
  (stat: BattleStat, stages: number): EffectHandler =>
  (ctx) =>
    statDownScript(ctx, stat, stages);

const statDownHit =
  (stat: BattleStat): EffectHandler =>
  (ctx) =>
    hitScript(ctx, statEffect(stat, -1));

const sleep: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (substituteBlocks(ctx)) return;
  if (foe.instance.status === "sleep") return ctx.fail("already-asleep", ctx.defender);
  const uproar = uproarSleepBlock(ctx.core.state, ctx.defender, foe.ability);
  if (uproar) {
    ctx.flags.failed = true;
    return ctx.message(uproar.key, uproar.params);
  }
  if (foe.ability === "insomnia" || foe.ability === "vital-spirit") {
    ctx.flags.failed = true;
    ctx.emit({ type: "status-blocked", side: ctx.defender, status: "sleep", reason: foe.ability });
    return;
  }
  if (foe.instance.status) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary(statusEffect("sleep"));
};

const poison: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (foe.ability === "immunity") {
    ctx.flags.failed = true;
    ctx.emit({ type: "status-blocked", side: ctx.defender, status: "poison", reason: "immunity" });
    return;
  }
  if (substituteBlocks(ctx)) return;
  if (foe.instance.status === "poison" || foe.instance.status === "toxic") return ctx.fail("already-poisoned", ctx.defender);
  if (isPoisonImmuneType(ctx)) return notAffected(ctx);
  if (foe.instance.status) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary(statusEffect("poison"));
};

const toxic: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (foe.ability === "immunity") {
    ctx.flags.failed = true;
    ctx.emit({ type: "status-blocked", side: ctx.defender, status: "toxic", reason: "immunity" });
    return;
  }
  if (substituteBlocks(ctx)) return;
  if (foe.instance.status === "poison" || foe.instance.status === "toxic") return ctx.fail("already-poisoned", ctx.defender);
  if (foe.instance.status) return ctx.fail();
  if (isPoisonImmuneType(ctx)) return notAffected(ctx);
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary(statusEffect("toxic"));
};

const paralyze: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (foe.ability === "limber") {
    ctx.flags.failed = true;
    ctx.emit({ type: "status-blocked", side: ctx.defender, status: "paralysis", reason: "limber" });
    return;
  }
  if (substituteBlocks(ctx)) return;
  ctx.typeCalc();
  if (ctx.noEffect) {
    reportNoDamage(ctx);
    return;
  }
  if (foe.instance.status === "paralysis") return ctx.fail("already-paralyzed", ctx.defender);
  if (foe.instance.status) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary(statusEffect("paralysis"));
};

const confuse: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (foe.ability === "own-tempo") {
    ctx.flags.failed = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: "own-tempo", message: "confusion-prevented" });
    return;
  }
  if (substituteBlocks(ctx)) return;
  if (foe.volatile.confusion > 0) return ctx.fail("already-confused", ctx.defender);
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary({ type: "confusion" });
};

const willOWisp: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (substituteBlocks(ctx)) return;
  if (foe.instance.status === "burn") return ctx.fail("already-burned", ctx.defender);
  if (hasType(foe, "fire")) return notAffected(ctx);
  if (foe.ability === "water-veil") {
    ctx.flags.failed = true;
    ctx.emit({ type: "status-blocked", side: ctx.defender, status: "burn", reason: "water-veil" });
    return;
  }
  if (foe.instance.status) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary(statusEffect("burn"));
};

const drain =
  (dreamEater: boolean): EffectHandler =>
  (ctx) => {
    if (dreamEater && targetHasSubstitute(ctx)) return notAffected(ctx);
    if (dreamEater && ctx.foe.instance.status !== "sleep") return ctx.fail("not-affected", ctx.defender);
    if (!ctx.accuracyCheck()) return ctx.reportMiss();
    ctx.critCalc();
    ctx.damageCalc();
    ctx.typeCalc();
    ctx.adjustNormalDamage();
    if (ctx.noEffect) reportNoDamage(ctx);
    else ctx.applyDamage();
    if (!ctx.noEffect) {
      const amount = Math.max(Math.trunc(ctx.hpDealt / 2), 1);
      if (!dreamEater && ctx.foe.ability === "liquid-ooze") {
        ctx.core.damage(ctx.attacker, amount, "other");
        ctx.emit({ type: "ability", side: ctx.defender, ability: "liquid-ooze", message: "sucked-up-ooze" });
      } else {
        ctx.core.heal(ctx.attacker, amount, dreamEater ? "dream-eater" : "absorb");
        ctx.message(dreamEater ? "dream-eaten" : "energy-drained", { side: ctx.defender });
      }
    }
    if (!dreamEater) ctx.tryFaint(ctx.attacker);
    ctx.tryFaintTarget();
  };

const explosion: EffectHandler = (ctx) => {
  if (!ctx.first) {
    if (ctx.core.abilityOnField("damp", false)) {
      const damp = ctx.core.battlers().find((battler) => ctx.core.combatant(battler).ability === "damp");
      const side = ctx.core.isDouble ? (damp ?? ctx.attacker) : ctx.foe.ability === "damp" ? ctx.defender : ctx.attacker;
      ctx.emit({ type: "ability", side, ability: "damp" });
      ctx.fail("damp", side, "damp");
      ctx.endSpread = true;
      return;
    }
    ctx.core.damage(ctx.attacker, ctx.user.hp, "other");
  }
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  if (!ctx.accuracyCheck()) ctx.reportMiss();
  else if (ctx.noEffect) reportNoDamage(ctx);
  else ctx.applyDamage();
  ctx.tryFaintTarget();
  if (ctx.lastTarget) ctx.tryFaint(ctx.attacker);
};

const ohko: EffectHandler = (ctx) => {
  if (!noAccuracyCalc(ctx, true)) return;
  ctx.typeCalc();
  if (ctx.noEffect) return hitFromAnimation(ctx);
  const user = ctx.user;
  const foe = ctx.foe;
  if (foe.hold.effect === "FOCUS_BAND" && ctx.random() % 100 < foe.hold.param) ctx.focusBanded = true;
  if (foe.ability === "sturdy") {
    ctx.flags.missed = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: "sturdy", message: "ohko-prevented" });
    return;
  }
  const chance = (ctx.move.accuracy + (user.level - foe.level)) & 0xffff;
  const success = hasLockOn(ctx.core.state, ctx.attacker, ctx.defender)
    ? user.level >= foe.level
    : (ctx.random() % 100) + 1 < chance && user.level >= foe.level;
  if (!success) {
    ctx.flags.missed = true;
    if (user.level >= foe.level) ctx.reportMiss();
    else ctx.fail("ohko-unaffected", ctx.defender);
    return;
  }
  if (ctx.core.state.volatile[ctx.defender].endured) {
    ctx.damage = foe.hp - 1;
    ctx.flags.endured = true;
  } else if (ctx.focusBanded) {
    ctx.damage = foe.hp - 1;
    ctx.flags.hungOn = true;
  } else {
    ctx.damage = foe.hp;
    ctx.flags.ohko = true;
  }
  hitFromAnimation(ctx);
};

const psywave = (ctx: MoveContext): number => {
  let roll: number;
  do roll = ctx.random() % 16;
  while (roll > 10);
  return Math.trunc((ctx.user.level * (roll * 10 + 50)) / 100);
};

const endeavor: EffectHandler = (ctx) => {
  const user = ctx.user;
  const foe = ctx.foe;
  if (foe.hp <= user.hp) return ctx.fail();
  const difference = foe.hp - user.hp;
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  ctx.typeCalc();
  if (ctx.noEffect) return hitFromAnimation(ctx);
  ctx.clearEffectivenessFlags();
  ctx.damage = difference;
  ctx.adjustSetDamage();
  hitFromAnimation(ctx);
};

const restoreHp: EffectHandler = (ctx) => {
  const user = ctx.user;
  if (user.hp === user.maxHp) return ctx.fail("hp-full");
  ctx.core.heal(ctx.attacker, Math.max(Math.trunc(user.maxHp / 2), 1), "move");
};

const rest: EffectHandler = (ctx) => {
  const user = ctx.user;
  if (user.instance.status === "sleep") return ctx.fail("already-asleep");
  const uproar = uproarSleepBlock(ctx.core.state, ctx.attacker, user.ability);
  if (uproar) {
    ctx.flags.failed = true;
    return ctx.message(uproar.key, uproar.params);
  }
  if (user.ability === "insomnia" || user.ability === "vital-spirit") {
    ctx.flags.failed = true;
    ctx.emit({ type: "status-blocked", side: ctx.attacker, status: "sleep", reason: user.ability });
    return;
  }
  if (user.hp === user.maxHp) return ctx.fail("hp-full");
  if (user.instance.status) ctx.core.cureStatus(ctx.attacker);
  user.instance.status = "sleep";
  ctx.core.setSleepTurns(ctx.attacker, 3);
  ctx.emit({ type: "status", side: ctx.attacker, status: "sleep", cause: "rest" });
  ctx.core.heal(ctx.attacker, user.maxHp, "rest");
};

const focusEnergy: EffectHandler = (ctx) => {
  const volatile = ctx.user.volatile;
  if (volatile.focusEnergy) return ctx.fail();
  volatile.focusEnergy = true;
  ctx.message("getting-pumped", { side: ctx.attacker });
};

const haze: EffectHandler = (ctx) => {
  for (const side of ctx.core.battlers()) {
    const stages = ctx.core.state.volatile[side].stages;
    for (const stat of Object.keys(stages) as BattleStat[]) stages[stat] = 0;
  }
  ctx.message("stat-changes-eliminated");
};

const leechSeed: EffectHandler = (ctx) => {
  if (substituteBlocks(ctx)) return;
  ctx.accuracyCheck();
  const foe = ctx.foe;
  if (ctx.noEffect || foe.volatile.seededBy) {
    ctx.flags.missed = true;
    ctx.message("leech-seed-miss", { side: ctx.defender });
    return;
  }
  if (hasType(foe, "grass")) {
    ctx.flags.missed = true;
    ctx.message("leech-seed-fail", { side: ctx.defender });
    return;
  }
  foe.volatile.seededBy = ctx.attacker;
  ctx.message("leech-seed-start", { side: ctx.defender });
};

const screen =
  (kind: "reflect" | "lightScreen" | "mist" | "safeguard"): EffectHandler =>
  (ctx) => {
    const side = ctx.core.state.sides[sideOf(ctx.attacker)];
    if (side[kind] > 0) return ctx.fail();
    side[kind] = 5;
    ctx.message(SCREEN_MESSAGES[kind], { side: ctx.attacker });
  };

const protectLike =
  (kind: "protect" | "endure"): EffectHandler =>
  (ctx) => {
    const volatile = ctx.user.volatile;
    // Cmd_setprotectlike olha gLastResultingMoves (Sleep Talk que chamou Protect conta), não gLastMoves.
    const last = volatile.lastResultingMove === undefined ? volatile.lastMove : volatile.lastResultingMove;
    if (!last || !PROTECT_LIKE.has(last)) volatile.protectUses = 0;
    const notLastTurn = ctx.core.currentAction !== ctx.core.turnOrder.length - 1;
    const rate = PROTECT_SUCCESS_RATES[Math.min(volatile.protectUses, PROTECT_SUCCESS_RATES.length - 1)]!;
    if (rate >= ctx.random() && notLastTurn) {
      if (kind === "protect") volatile.protected = true;
      else volatile.endured = true;
      volatile.protectUses++;
      ctx.message(kind === "protect" ? "protected-itself" : "braced-itself", { side: ctx.attacker });
    } else {
      volatile.protectUses = 0;
      ctx.flags.missed = true;
      ctx.fail("protect-failed");
    }
  };

const weatherMove =
  (kind: "rain" | "sun" | "sandstorm" | "hail"): EffectHandler =>
  (ctx) => {
    const state = ctx.core.state;
    if (state.weather?.kind === kind) {
      ctx.flags.missed = true;
      ctx.fail("weather-failed");
      return;
    }
    state.weather = { kind, turns: 5, permanent: false };
    ctx.emit({ type: "weather", weather: kind, state: "start" });
  };

const triAttack: EffectHandler = (ctx) => hitScript(ctx, { type: "tri-attack" });

const flinchMinimizeHit: EffectHandler = (ctx) => {
  if (ctx.foe.volatile.minimized) ctx.dmgMultiplier = 2;
  hitScript(ctx, { type: "flinch" });
};

/** setoutcomeonteleport BS_ATTACKER: só o Emerald guarda quem usou. */
export function setTeleportOutcome(ctx: MoveContext, type: "fled" | "foe-fled"): void {
  const state = ctx.core.wildState;
  state.outcome = { type };
  if (state.versionGroup === "emerald") state.teleportedBy = ctx.attacker === "player" ? "player" : "foe";
}

const teleport: EffectHandler = (ctx) => {
  // na raid ninguém encerra a batalha com Teleport: o chefe não sai, e o jogador sai pelo Fugir
  if (ctx.core.isTrainer || raidOf(ctx.core.state)) return ctx.fail();
  const check = ctx.core.escapeCheck(ctx.attacker);
  if (check.result === "forbidden") return ctx.fail();
  if (check.result === "failure") {
    if (check.ability) ctx.emit({ type: "ability", side: check.side, ability: check.ability });
    return ctx.fail("made-ineffective", check.side, check.ability);
  }
  ctx.message("fled-from-battle", { side: ctx.attacker });
  setTeleportOutcome(ctx, ctx.attacker === "player" ? "fled" : "foe-fled");
};

registerEffects({
  HIT: hit,
  ALWAYS_HIT: hit,
  HIGH_CRITICAL: hit,
  QUICK_ATTACK: hit,
  VITAL_THROW: hit,
  FALSE_SWIPE: hit,
  EVASION_DOWN_HIT: hit,
  POISON_HIT: (ctx) => hitScript(ctx, statusEffect("poison")),
  BURN_HIT: (ctx) => hitScript(ctx, statusEffect("burn")),
  FREEZE_HIT: (ctx) => hitScript(ctx, statusEffect("freeze")),
  PARALYZE_HIT: (ctx) => hitScript(ctx, statusEffect("paralysis")),
  THAW_HIT: (ctx) => hitScript(ctx, statusEffect("burn")),
  BLAZE_KICK: (ctx) => hitScript(ctx, statusEffect("burn")),
  POISON_TAIL: (ctx) => hitScript(ctx, statusEffect("poison")),
  POISON_FANG: (ctx) => hitScript(ctx, statusEffect("toxic")),
  FLINCH_HIT: (ctx) => hitScript(ctx, { type: "flinch" }),
  FLINCH_MINIMIZE_HIT: flinchMinimizeHit,
  CONFUSE_HIT: (ctx) => hitScript(ctx, { type: "confusion" }),
  TRI_ATTACK: triAttack,
  TRAP: (ctx) => hitScript(ctx, { type: "wrap" }),
  ATTACK_DOWN_HIT: statDownHit("attack"),
  DEFENSE_DOWN_HIT: statDownHit("defense"),
  SPEED_DOWN_HIT: statDownHit("speed"),
  SPECIAL_ATTACK_DOWN_HIT: statDownHit("spAttack"),
  SPECIAL_DEFENSE_DOWN_HIT: statDownHit("spDefense"),
  ACCURACY_DOWN_HIT: statDownHit("accuracy"),
  ATTACK_UP_HIT: (ctx) => hitScript(ctx, statEffect("attack", 1), { affectsUser: true }),
  DEFENSE_UP_HIT: (ctx) => hitScript(ctx, statEffect("defense", 1), { affectsUser: true }),
  ALL_STATS_UP_HIT: (ctx) => hitScript(ctx, { type: "all-stats-up" }, { affectsUser: true }),
  RECOIL: (ctx) => hitScript(ctx, { type: "recoil", divisor: 4 }, { affectsUser: true, certain: true }),
  DOUBLE_EDGE: (ctx) => hitScript(ctx, { type: "recoil", divisor: 3 }, { affectsUser: true, certain: true }),
  MULTI_HIT: (ctx) => multiHitScript(ctx, null, null),
  DOUBLE_HIT: (ctx) => multiHitScript(ctx, 2, null),
  TWINEEDLE: (ctx) => multiHitScript(ctx, 2, statusEffect("poison")),
  ABSORB: drain(false),
  DREAM_EATER: drain(true),
  EXPLOSION: explosion,
  OHKO: ohko,
  SUPER_FANG: (ctx) => fixedDamageScript(ctx, (c) => Math.max(Math.trunc(c.foe.hp / 2), 1)),
  DRAGON_RAGE: (ctx) => fixedDamageScript(ctx, () => 40),
  SONICBOOM: (ctx) => fixedDamageScript(ctx, () => 20),
  LEVEL_DAMAGE: (ctx) => fixedDamageScript(ctx, (c) => c.user.level),
  PSYWAVE: (ctx) => fixedDamageScript(ctx, psywave),
  ENDEAVOR: endeavor,
  SLEEP: sleep,
  POISON: poison,
  TOXIC: toxic,
  PARALYZE: paralyze,
  CONFUSE: confuse,
  WILL_O_WISP: willOWisp,
  ATTACK_UP: statUp("attack", 1),
  DEFENSE_UP: statUp("defense", 1),
  SPECIAL_ATTACK_UP: statUp("spAttack", 1),
  EVASION_UP: statUp("evasion", 1),
  ATTACK_UP_2: statUp("attack", 2),
  DEFENSE_UP_2: statUp("defense", 2),
  SPEED_UP_2: statUp("speed", 2),
  SPECIAL_ATTACK_UP_2: statUp("spAttack", 2),
  SPECIAL_DEFENSE_UP_2: statUp("spDefense", 2),
  DEFENSE_CURL: (ctx) => {
    ctx.user.volatile.defenseCurl = true;
    statUpScript(ctx, "defense", 1);
  },
  MINIMIZE: (ctx) => {
    ctx.user.volatile.minimized = true;
    statUpScript(ctx, "evasion", 1);
  },
  BULK_UP: (ctx) => multiStatUpScript(ctx, "attack", "defense"),
  CALM_MIND: (ctx) => multiStatUpScript(ctx, "spAttack", "spDefense"),
  DRAGON_DANCE: (ctx) => multiStatUpScript(ctx, "attack", "speed"),
  COSMIC_POWER: (ctx) => multiStatUpScript(ctx, "defense", "spDefense"),
  ATTACK_DOWN: statDown("attack", 1),
  DEFENSE_DOWN: statDown("defense", 1),
  SPEED_DOWN: statDown("speed", 1),
  ACCURACY_DOWN: statDown("accuracy", 1),
  EVASION_DOWN: statDown("evasion", 1),
  ATTACK_DOWN_2: statDown("attack", 2),
  DEFENSE_DOWN_2: statDown("defense", 2),
  SPEED_DOWN_2: statDown("speed", 2),
  SPECIAL_DEFENSE_DOWN_2: statDown("spDefense", 2),
  RESTORE_HP: restoreHp,
  SOFTBOILED: restoreHp,
  REST: rest,
  FOCUS_ENERGY: focusEnergy,
  HAZE: haze,
  SPLASH: (ctx) => ctx.message("nothing-happened"),
  LEECH_SEED: leechSeed,
  REFLECT: screen("reflect"),
  LIGHT_SCREEN: screen("lightScreen"),
  MIST: screen("mist"),
  SAFEGUARD: screen("safeguard"),
  PROTECT: protectLike("protect"),
  ENDURE: protectLike("endure"),
  RAIN_DANCE: weatherMove("rain"),
  SUNNY_DAY: weatherMove("sun"),
  SANDSTORM: weatherMove("sandstorm"),
  HAIL: weatherMove("hail"),
  TELEPORT: teleport,
});
