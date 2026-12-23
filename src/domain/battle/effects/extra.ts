import { abilityOf } from "../../pokemon/stats.js";
import { POKEMON_TYPES, type PokemonType } from "../../types.js";
import { isArena } from "../arena.js";
import { battleMoves, setBattlePp } from "../battlemon.js";
import { hasType, speciesOf } from "../combatant.js";
import type { MoveEffect } from "../core.js";
import { requireMove } from "../data.js";
import { MoveContext } from "../move.js";
import { MAX_STAT_STAGE, partnerOf, raidOf, sideOf } from "../state.js";
import type { BattlerId, BattleStat } from "../types.js";
import { forceRandomSwitch } from "../switching.js";
import { switchOutAbilities } from "../abilities.js";
import { setTeleportOutcome } from "./builtin.js";
import { hitFromAnimation, hitScript, noAccuracyCalc, safeguardBlocks, statEffect, statusEffect, substituteBlocks, targetHasSubstitute } from "./common.js";
import { effectHandler, registerEffects, type EffectHandler } from "./registry.js";
import { isRooted } from "./multiturn-state.js";

const WEIGHT_TO_POWER: readonly (readonly [number, number])[] = [
  [100, 20],
  [250, 40],
  [500, 60],
  [1000, 80],
  [2000, 100],
];
const FLAIL_HP_TO_POWER: readonly (readonly [number, number])[] = [
  [1, 200],
  [4, 150],
  [9, 100],
  [16, 80],
  [32, 40],
  [48, 20],
];
const MAGNITUDES: readonly (readonly [number, number, number])[] = [
  [5, 10, 4],
  [15, 30, 5],
  [35, 50, 6],
  [65, 70, 7],
  [85, 90, 8],
  [95, 110, 9],
  [100, 150, 10],
];
const HIDDEN_POWER_TYPES = POKEMON_TYPES.filter((type) => type !== "normal" && type !== "mystery");
const BURN_POISON_PARALYSIS = new Set(["poison", "toxic", "burn", "paralysis"]);
export const NATURE_POWER_MOVES: Readonly<Record<string, string>> = {
  grass: "stun-spore",
  "long-grass": "razor-leaf",
  sand: "earthquake",
  underwater: "hydro-pump",
  water: "surf",
  pond: "bubble-beam",
  mountain: "rock-slide",
  cave: "shadow-ball",
  building: "swift",
  plain: "swift",
};

export function scaledHpFraction(hp: number, maxHp: number, scale: number): number {
  const result = Math.trunc((hp * scale) / maxHp);
  return result === 0 && hp > 0 ? 1 : result;
}

export function weightPower(weightHg: number): number {
  for (const [limit, power] of WEIGHT_TO_POWER) if (limit > weightHg) return power;
  return 120;
}

export function flailPower(hp: number, maxHp: number): number {
  const fraction = scaledHpFraction(hp, maxHp, 48);
  for (const [limit, power] of FLAIL_HP_TO_POWER) if (fraction <= limit) return power;
  return 20;
}

export function hiddenPower(ivs: { hp: number; attack: number; defense: number; speed: number; spAttack: number; spDefense: number }): {
  type: PokemonType;
  power: number;
} {
  const order = [ivs.hp, ivs.attack, ivs.defense, ivs.speed, ivs.spAttack, ivs.spDefense];
  const powerBits = order.reduce((bits, iv, index) => bits | (((iv & 2) >> 1) << index), 0);
  const typeBits = order.reduce((bits, iv, index) => bits | ((iv & 1) << index), 0);
  return { type: HIDDEN_POWER_TYPES[Math.trunc((15 * typeBits) / 63)]!, power: Math.trunc((40 * powerBits) / 63) + 30 };
}

const withPower = (ctx: MoveContext, power: number): void => {
  ctx.power = power || ctx.move.power;
};

const lowKick: EffectHandler = (ctx) => {
  withPower(ctx, weightPower(ctx.foe.species.weightHg));
  hitScript(ctx);
};

const flail: EffectHandler = (ctx) => {
  const user = ctx.user;
  withPower(ctx, flailPower(user.hp, user.maxHp));
  hitScript(ctx);
};

const friendshipPower =
  (frustration: boolean): EffectHandler =>
  (ctx) => {
    const friendship = ctx.user.instance.friendship;
    withPower(ctx, Math.trunc((10 * (frustration ? 255 - friendship : friendship)) / 25));
    hitScript(ctx);
  };

const hiddenPowerHit: EffectHandler = (ctx) => {
  const result = hiddenPower(ctx.user.volatile.transform?.ivs ?? ctx.user.instance.ivs);
  ctx.moveType = result.type;
  withPower(ctx, result.power);
  hitScript(ctx);
};

const magnitude: EffectHandler = (ctx) => {
  if (ctx.first) {
    withPower(ctx, ctx.first.power);
    hitScript(ctx);
    return;
  }
  const roll = ctx.random() % 100;
  const [, power, strength] = MAGNITUDES.find(([limit]) => roll < limit)!;
  withPower(ctx, power);
  ctx.message("magnitude", { magnitude: strength });
  hitScript(ctx);
};

const present: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  ctx.typeCalc();
  const roll = ctx.random() & 0xff;
  if (roll < 204) {
    withPower(ctx, roll < 102 ? 40 : roll < 178 ? 80 : 120);
    ctx.critCalc();
    ctx.damageCalc();
    ctx.typeCalc();
    ctx.adjustNormalDamage();
    hitFromAnimation(ctx);
    return;
  }
  const foe = ctx.foe;
  if (foe.hp === foe.maxHp) return ctx.fail("hp-full", ctx.defender);
  ctx.flags.doesntAffect = false;
  ctx.core.heal(ctx.defender, Math.max(Math.trunc(foe.maxHp / 4), 1), "present");
};

const facade: EffectHandler = (ctx) => {
  if (BURN_POISON_PARALYSIS.has(ctx.user.instance.status ?? "")) ctx.dmgMultiplier = 2;
  hitScript(ctx);
};

const smellingSalt: EffectHandler = (ctx) => {
  if (targetHasSubstitute(ctx)) return hitScript(ctx);
  if (ctx.foe.instance.status === "paralysis") ctx.dmgMultiplier = 2;
  hitScript(ctx, { type: "remove-paralysis" }, { certain: true });
};

const sunlightHeal: EffectHandler = (ctx) => {
  const user = ctx.user;
  if (user.hp === user.maxHp) return ctx.fail("hp-full");
  const weather = ctx.core.weather();
  let amount: number;
  if (!weather) amount = Math.trunc(user.maxHp / 2);
  else if (weather === "sun") amount = Math.trunc((20 * user.maxHp) / 30);
  else amount = Math.trunc(user.maxHp / 4);
  ctx.core.heal(ctx.attacker, Math.max(amount, 1), "move");
};

const bellyDrum: EffectHandler = (ctx) => {
  const user = ctx.user;
  const halfHp = Math.max(Math.trunc(user.maxHp / 2), 1);
  const stages = user.volatile.stages;
  if (stages.attack >= MAX_STAT_STAGE || user.hp <= halfHp) return ctx.fail();
  // Cmd_maxattackhalvehp: o estágio vai direto a +6 e o script só imprime STRINGID_PKMNCUTHPMAXEDATTACK (sem statbuffchange).
  stages.attack = MAX_STAT_STAGE;
  ctx.core.damage(ctx.attacker, Math.max(Math.trunc(user.maxHp / 2), 1), "other");
  ctx.message("belly-drum", { side: ctx.attacker });
};

const painSplit: EffectHandler = (ctx) => {
  if (!noAccuracyCalc(ctx, true)) return;
  if (substituteBlocks(ctx)) return;
  const user = ctx.user;
  const foe = ctx.foe;
  const average = Math.trunc((user.hp + foe.hp) / 2);
  const shift = (side: typeof ctx.attacker, hp: number) => {
    if (hp > average) ctx.core.damage(side, hp - average, "other");
    else if (hp < average) ctx.core.heal(side, average - hp, "pain-split");
  };
  shift(ctx.attacker, user.hp);
  shift(ctx.defender, foe.hp);
  ctx.message("shared-pain");
};

const confuseWithBoost =
  (stat: BattleStat, stages: number): EffectHandler =>
  (ctx) => {
    if (targetHasSubstitute(ctx)) {
      ctx.flags.missed = true;
      return ctx.reportMiss();
    }
    if (!ctx.accuracyCheck()) return ctx.reportMiss();
    const foe = ctx.foe;
    if (foe.volatile.confusion > 0 && foe.volatile.stages[stat] === MAX_STAT_STAGE) return ctx.fail();
    ctx.core.changeStat(ctx.defender, stat, stages, { allowMessages: true, byOpponent: false });
    if (foe.ability === "own-tempo") {
      ctx.emit({ type: "ability", side: ctx.defender, ability: "own-tempo", message: "confusion-prevented" });
      return;
    }
    if (safeguardBlocks(ctx)) return;
    ctx.setEffectPrimary({ type: "confusion" });
  };

const fakeOut: EffectHandler = (ctx) => {
  if (!ctx.user.volatile.firstTurn) return ctx.fail();
  hitScript(ctx, { type: "flinch" }, { certain: true });
};

const snore: EffectHandler = (ctx) => {
  if (ctx.user.instance.status !== "sleep") return ctx.fail();
  hitScript(ctx, { type: "flinch" });
};

const roar: EffectHandler = (ctx) => {
  const user = ctx.user;
  const foe = ctx.foe;
  if (foe.ability === "suction-cups") {
    ctx.flags.failed = true;
    ctx.emit({ type: "ability", side: ctx.defender, ability: "suction-cups", message: "anchors-itself" });
    return;
  }
  if (isRooted(ctx.core.state, ctx.defender)) {
    ctx.flags.failed = true;
    return ctx.message("anchored-itself", { side: ctx.defender });
  }
  if (!noAccuracyCalc(ctx, true)) return;
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (isArena(ctx.core.state)) return ctx.fail();
  if (user.level < foe.level) {
    const roll = ctx.random() & 0xff;
    if (((roll * (user.level + foe.level)) >> 8) + 1 <= Math.trunc(foe.level / 4)) return ctx.fail();
  }
  if (ctx.core.isTrainer) {
    if (!forceRandomSwitch(ctx.core, ctx.defender)) ctx.fail();
    return;
  }
  // o Roar e o Whirlwind não tiram ninguém da raid
  if (raidOf(ctx.core.state)) return ctx.fail();
  switchOutAbilities(ctx.core, ctx.defender);
  ctx.message("blown-away", { side: ctx.defender });
  setTeleportOutcome(ctx, ctx.attacker === "player" ? "foe-fled" : "fled");
};

const curse: EffectHandler = (ctx) => {
  const user = ctx.user;
  if (hasType(user, "ghost")) {
    if (substituteBlocks(ctx)) return;
    if (!noAccuracyCalc(ctx, true)) return;
    const target = ctx.foe.volatile;
    if (target.cursed) return ctx.fail();
    target.cursed = true;
    ctx.core.damage(ctx.attacker, Math.max(Math.trunc(user.maxHp / 2), 1), "other");
    ctx.message("curse-start", { side: ctx.attacker });
    ctx.tryFaint(ctx.attacker);
    return;
  }
  const stages = user.volatile.stages;
  if (stages.speed === -MAX_STAT_STAGE && stages.attack === MAX_STAT_STAGE && stages.defense === MAX_STAT_STAGE) return ctx.fail();
  ctx.core.changeStat(ctx.attacker, "speed", -1, { allowMessages: true, byOpponent: false });
  ctx.core.changeStat(ctx.attacker, "attack", 1, { allowMessages: true, byOpponent: false });
  ctx.core.changeStat(ctx.attacker, "defense", 1, { allowMessages: true, byOpponent: false });
};

const meanLook: EffectHandler = (ctx) => {
  if (!noAccuracyCalc(ctx, false)) return;
  const target = ctx.foe.volatile;
  if (target.trappedBy) return ctx.fail();
  if (substituteBlocks(ctx)) return;
  target.trappedBy = ctx.attacker;
  ctx.message("cant-escape-now", { side: ctx.defender });
};

const spite: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  const foe = ctx.foe;
  const last = foe.volatile.lastMove;
  const moves = battleMoves(ctx.core.data, ctx.core.state, ctx.defender);
  const index = last ? moves.findIndex((entry) => entry.move === last) : -1;
  const slot = moves[index];
  if (!slot || slot.pp <= 1) return ctx.fail();
  const amount = Math.min((ctx.random() & 3) + 2, slot.pp);
  setBattlePp(ctx.core.state, ctx.defender, index, slot.pp - amount);
  ctx.message("pp-reduced", { side: ctx.defender, move: slot.move, amount });
};

const psychUp: EffectHandler = (ctx) => {
  Object.assign(ctx.user.volatile.stages, ctx.foe.volatile.stages);
  ctx.message("copied-stat-changes", { side: ctx.attacker });
};

const refresh: EffectHandler = (ctx) => {
  if (!BURN_POISON_PARALYSIS.has(ctx.user.instance.status ?? "")) return ctx.fail();
  ctx.core.cureStatus(ctx.attacker);
};

const healBell: EffectHandler = (ctx) => {
  const core = ctx.core;
  const bell = ctx.move.name === "heal-bell";
  const user = ctx.user;
  // BattleScript_EffectHealBell: o updatestatusicon cura calado; depois de gPartyStatusHealStringIds vem o STRINGID_PKMNSXBLOCKSY
  const blocked: BattlerId[] = [];
  if (bell && user.ability === "soundproof") blocked.push(ctx.attacker);
  else core.cureStatus(ctx.attacker, true);
  const partner = core.allyOf(ctx.attacker);
  if (partner) {
    if (bell && core.combatant(partner).ability === "soundproof") blocked.push(partner);
    else core.cureStatus(partner, true);
  }
  if (ctx.attacker === "player" || core.isTrainer) {
    core.sideParty(ctx.attacker).forEach(({ instance, battler, sleepTurns, partyIndex }) => {
      if (battler || !instance.status) return;
      if (bell && abilityOf(instance, speciesOf(core.data, instance)) === "soundproof") return;
      instance.status = null;
      sleepTurns[partyIndex] = 0;
    });
  }
  ctx.message(bell ? "bell-chimed" : "soothing-aroma", { side: ctx.attacker });
  for (const side of blocked) ctx.emit({ type: "ability", side, ability: "soundproof", message: "blocks-move", move: ctx.move.name });
};

const naturePower: EffectHandler = (ctx) => {
  const called = requireMove(ctx.core.data, NATURE_POWER_MOVES[ctx.core.state.environment] ?? "swift");
  ctx.message("nature-power", { move: called.name });
  const inner = new MoveContext(ctx.core, ctx.attacker, called, ctx.moveSlot);
  const handler = effectHandler(called.effect);
  if (handler) handler(inner);
  else hitScript(inner);
  ctx.flags = inner.flags;
  ctx.moveType = inner.moveType;
  ctx.damage = inner.damage;
  ctx.hpDealt = inner.hpDealt;
  ctx.critical = inner.critical;
  ctx.targetDamaged = inner.targetDamaged;
};

const SECRET_POWER_EFFECTS: Readonly<Record<string, MoveEffect>> = {
  grass: statusEffect("poison"),
  "long-grass": statusEffect("sleep"),
  sand: statEffect("accuracy", -1),
  underwater: statEffect("defense", -1),
  water: statEffect("attack", -1),
  pond: statEffect("speed", -1),
  mountain: { type: "confusion" },
  cave: { type: "flinch" },
};
const WEATHER_BALL_TYPES: Readonly<Record<string, PokemonType>> = { rain: "water", sandstorm: "rock", sun: "fire", hail: "ice" };

const eruption: EffectHandler = (ctx) => {
  const user = ctx.user;
  ctx.power = Math.max(Math.trunc((ctx.move.power * user.hp) / user.maxHp), 1);
  hitScript(ctx);
};

const tickle: EffectHandler = (ctx) => {
  const stages = ctx.foe.volatile.stages;
  if (stages.attack === -MAX_STAT_STAGE && stages.defense === -MAX_STAT_STAGE) return ctx.fail("stats-wont-decrease", ctx.defender);
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  ctx.core.changeStat(ctx.defender, "attack", -1, { allowMessages: true, byOpponent: true });
  ctx.core.changeStat(ctx.defender, "defense", -1, { allowMessages: true, byOpponent: true });
};

const memento: EffectHandler = (ctx) => {
  const stages = ctx.foe.volatile.stages;
  const protectedTarget = ctx.isDefenderProtected();
  if (stages.attack === -MAX_STAT_STAGE && stages.spAttack === -MAX_STAT_STAGE && !protectedTarget) return ctx.fail();
  ctx.core.damage(ctx.attacker, ctx.user.hp, "other");
  if (!protectedTarget && targetHasSubstitute(ctx)) {
    ctx.message("but-no-effect");
  } else if (!protectedTarget) {
    ctx.core.changeStat(ctx.defender, "attack", -2, { allowMessages: true, byOpponent: true });
    ctx.core.changeStat(ctx.defender, "spAttack", -2, { allowMessages: true, byOpponent: true });
  } else {
    ctx.emit({ type: "move-failed", side: ctx.attacker, move: ctx.move.name, reason: "protected", target: ctx.defender });
  }
  ctx.tryFaint(ctx.attacker);
};

const weatherBall: EffectHandler = (ctx) => {
  const weather = ctx.core.weather();
  if (weather) {
    ctx.dmgMultiplier = 2;
    ctx.moveType = WEATHER_BALL_TYPES[weather] ?? ctx.moveType;
  }
  hitScript(ctx);
};

const brickBreak: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  const side = ctx.core.state.sides[sideOf(ctx.defender)];
  if (side.reflect > 0 || side.lightScreen > 0) {
    side.reflect = 0;
    side.lightScreen = 0;
    if (!ctx.noEffect) ctx.message("screens-shattered", { side: ctx.defender });
  }
  hitFromAnimation(ctx);
};

const teeterDance: EffectHandler = (ctx) => {
  const foe = ctx.foe;
  if (foe.ability === "own-tempo") {
    ctx.emit({ type: "ability", side: ctx.defender, ability: "own-tempo", message: "confusion-prevented" });
    return;
  }
  if (substituteBlocks(ctx)) return;
  if (foe.volatile.confusion > 0) return ctx.fail("already-confused", ctx.defender);
  if (foe.hp === 0) return;
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  if (safeguardBlocks(ctx)) return;
  ctx.setEffectPrimary({ type: "confusion" });
};

/** Cmd_trysethelpinghand: só em dupla, com parceiro presente e sem Helping Hand de nenhum dos dois neste turno. */
const helpingHand: EffectHandler = (ctx) => {
  const core = ctx.core;
  const partner = partnerOf(ctx.attacker);
  if (!core.isDouble || !core.isPresent(partner)) return ctx.fail();
  const own = core.state.volatile[ctx.attacker];
  const target = core.state.volatile[partner];
  if (own.helpingHand || target.helpingHand) return ctx.fail();
  target.helpingHand = true;
  ctx.message("ready-to-help", { side: ctx.attacker, target: partner });
};

/** Cmd_setforcedtarget: o usuário vira o alvo dos golpes do outro lado até o fim do turno. */
const followMe: EffectHandler = (ctx) => {
  if (ctx.core.isDouble) ctx.core.state.sides[sideOf(ctx.attacker)].followMe = ctx.attacker;
  ctx.message("center-of-attention", { side: ctx.attacker });
};

const secretPower: EffectHandler = (ctx) => {
  hitScript(ctx, SECRET_POWER_EFFECTS[ctx.core.state.environment] ?? statusEffect("paralysis"));
};

registerEffects({
  OVERHEAT: (ctx) => hitScript(ctx, statEffect("spAttack", -2), { affectsUser: true, certain: true }),
  SUPERPOWER: (ctx) =>
    hitScript(ctx, { type: "stats", changes: [{ stat: "attack", stages: -1 }, { stat: "defense", stages: -1 }] }, { affectsUser: true, certain: true }),
  ERUPTION: eruption,
  TICKLE: tickle,
  MEMENTO: memento,
  WEATHER_BALL: weatherBall,
  SKY_UPPERCUT: (ctx) => hitScript(ctx),
  BRICK_BREAK: brickBreak,
  TEETER_DANCE: teeterDance,
  SECRET_POWER: secretPower,
  PURSUIT: (ctx) => hitScript(ctx),
  HELPING_HAND: helpingHand,
  FOLLOW_ME: followMe,
  NATURE_POWER: naturePower,
  CURSE: curse,
  MEAN_LOOK: meanLook,
  SPITE: spite,
  PSYCH_UP: psychUp,
  REFRESH: refresh,
  HEAL_BELL: healBell,
  GUST: (ctx) => hitScript(ctx),
  TWISTER: (ctx) => hitScript(ctx, { type: "flinch" }),
  THUNDER: (ctx) => hitScript(ctx, statusEffect("paralysis")),
  EARTHQUAKE: (ctx) => hitScript(ctx),
  PAY_DAY: (ctx) => hitScript(ctx, { type: "payday" }),
  LOW_KICK: lowKick,
  FLAIL: flail,
  RETURN: friendshipPower(false),
  FRUSTRATION: friendshipPower(true),
  HIDDEN_POWER: hiddenPowerHit,
  MAGNITUDE: magnitude,
  PRESENT: present,
  FACADE: facade,
  SMELLINGSALT: smellingSalt,
  MORNING_SUN: sunlightHeal,
  SYNTHESIS: sunlightHeal,
  MOONLIGHT: sunlightHeal,
  BELLY_DRUM: bellyDrum,
  PAIN_SPLIT: painSplit,
  SWAGGER: confuseWithBoost("attack", 2),
  FLATTER: confuseWithBoost("spAttack", 1),
  FAKE_OUT: fakeOut,
  SNORE: snore,
  RAPID_SPIN: (ctx) => hitScript(ctx, { type: "rapid-spin" }, { affectsUser: true, certain: true }),
  ROAR: roar,
});
