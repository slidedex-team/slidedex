import type { MoveData } from "../../gamedata.js";
import type { PokemonType } from "../../types.js";
import { isArena, judgedOut } from "../arena.js";
import {
  battleItem,
  battleMovePp,
  battleMoves,
  battlerInstance,
  battlerPartyIndex,
  hasSubstitute,
  knockKey,
  setBattlePp,
} from "../battlemon.js";
import { hasType, speciesOf } from "../combatant.js";
import type { BattleCore } from "../core.js";
import { requireMove } from "../data.js";
import { MoveContext } from "../move.js";
import { BATTLER_IDS, isSecretBaseBattle, frontierOf, isTrainerTowerBattle, opposite, sideOf, type VolatileState } from "../state.js";
import type { BattleEnvironment, BattlerId, FieldEvent } from "../types.js";
import { getMoveTarget, moveTargets, pressureCount } from "../actions.js";
import { SPECIES_SPINDA } from "../../pokemon/types.js";
import { hitFromAnimation, hitScript, noAccuracyCalc, reportNoDamage, typeCalc2 } from "./common.js";
import { MOVES_BY_ID, MOVES_COUNT } from "./move-ids.js";
import { freshMultiTurn, moveRestriction } from "./multiturn-state.js";
import { effectHandler, registerEffects, type EffectHandler } from "./registry.js";

const FORBIDDEN_TO_COPY = [
  "metronome",
  "struggle",
  "sketch",
  "mimic",
  "counter",
  "mirror-coat",
  "protect",
  "detect",
  "endure",
  "destiny-bond",
  "sleep-talk",
  "thief",
  "follow-me",
  "snatch",
  "helping-hand",
  "covet",
  "trick",
  "focus-punch",
] as const;
export const METRONOME_FORBIDDEN: ReadonlySet<string> = new Set(FORBIDDEN_TO_COPY);
export const MIMIC_FORBIDDEN: ReadonlySet<string> = new Set(FORBIDDEN_TO_COPY.slice(0, 4));
const SLEEP_TALK_ASSIST_INVALID: ReadonlySet<string> = new Set(["sleep-talk", "assist", "mirror-move", "metronome"]);
const TWO_TURN_EFFECTS: ReadonlySet<string> = new Set(["SKULL_BASH", "RAZOR_WIND", "SKY_ATTACK", "SOLAR_BEAM", "SEMI_INVULNERABLE", "BIDE"]);
const ENVIRONMENT_TYPES: Readonly<Record<BattleEnvironment, PokemonType>> = {
  grass: "grass",
  "long-grass": "grass",
  sand: "ground",
  underwater: "water",
  water: "water",
  pond: "water",
  mountain: "rock",
  cave: "rock",
  building: "normal",
  plain: "normal",
};
const BATON_PASS_KEPT: readonly (keyof VolatileState)[] = [
  "stages",
  "confusion",
  "focusEnergy",
  "substituteHp",
  "trappedBy",
  "cursed",
  "seededBy",
  "mudSport",
  "waterSport",
];

const unavailable = new WeakSet<MoveContext>();
const noAttackString = new WeakSet<MoveContext>();
const called = new WeakMap<MoveContext, MoveContext>();

export function currentContext(ctx: MoveContext): MoveContext {
  let current = ctx;
  for (let next = called.get(current); next; next = called.get(current)) current = next;
  return current;
}

function chosenUnavailable(ctx: MoveContext): boolean {
  for (let current: MoveContext | undefined = ctx; current; current = called.get(current)) {
    if (unavailable.has(current)) return true;
  }
  return false;
}

function moveUsedIndex(ctx: MoveContext): number {
  const events = ctx.core.events;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.type === "move-used" && event.side === ctx.attacker && event.move === ctx.move.name) return i;
  }
  return -1;
}

function emitBeforeMoveUsed(ctx: MoveContext, event: FieldEvent): void {
  const index = moveUsedIndex(ctx);
  if (index < 0) ctx.emit(event);
  else ctx.core.events.splice(index, 0, event);
}

function retractMoveUsed(ctx: MoveContext): void {
  const index = moveUsedIndex(ctx);
  if (index >= 0) ctx.core.events.splice(index, 1);
}

/** gSpecialStatuses.ppNotAffectedByPressure: devolve o PP extra da Pressure que o ppreduce não tiraria. */
export function refundPressure(ctx: MoveContext): void {
  if (ctx.moveSlot === null) return;
  const extra = pressureCount(ctx.core, ctx.attacker, ctx.move, ctx.defender);
  if (!extra) return;
  const pp = battleMovePp(ctx.core.state, ctx.attacker, ctx.moveSlot);
  if (pp !== null && pp > 0) setBattlePp(ctx.core.state, ctx.attacker, ctx.moveSlot, pp + extra);
}

function pressurePpLose(core: BattleCore, pressureSide: BattlerId, loser: BattlerId, move: string): void {
  if (core.combatant(pressureSide).ability !== "pressure") return;
  const slot = battleMoves(core.data, core.state, loser).findIndex((entry) => entry.move === move);
  if (slot < 0) return;
  const pp = battleMovePp(core.state, loser, slot);
  if (pp) setBattlePp(core.state, loser, slot, pp - 1);
}

export function isSemiInvulnerable(core: BattleCore, side: BattlerId): boolean {
  return Boolean(core.state.volatile[side].multiturn?.semiInvulnerable);
}

function runHandler(ctx: MoveContext): void {
  const handler = interceptMove(ctx) ?? effectHandler(ctx.move.effect);
  if (handler) handler(ctx);
  else {
    ctx.message("effect-not-implemented", { effect: ctx.move.effect, move: ctx.move.name });
    if (ctx.move.power > 1) hitScript(ctx);
  }
}

function adoptResult(ctx: MoveContext, inner: MoveContext): void {
  ctx.flags = inner.flags;
  ctx.moveType = inner.moveType;
  ctx.damage = inner.damage;
  ctx.hpDealt = inner.hpDealt;
  ctx.critical = inner.critical;
  ctx.effectiveness = inner.effectiveness;
  ctx.targetDamaged = inner.targetDamaged;
}

export function callMove(ctx: MoveContext, move: MoveData, slot: number | null, attacker: BattlerId = ctx.attacker): MoveContext {
  ctx.emit({ type: "move-used", side: attacker, move: move.name });
  const core = ctx.core;
  const target = core.isDouble ? getMoveTarget(core, attacker, move) : undefined;
  const inner = new MoveContext(core, attacker, move, slot, target);
  called.set(ctx, inner);
  runHandler(inner);
  adoptResult(ctx, inner);
  if (core.isDouble && target) {
    for (const next of moveTargets(core, attacker, move, target).slice(1)) {
      if (inner.endSpread) break;
      if (core.hp(next) === 0) continue;
      runHandler(new MoveContext(core, attacker, move, slot, next, inner));
    }
  }
  return inner;
}

export function interceptMove(ctx: MoveContext): EffectHandler | undefined {
  const core = ctx.core;
  const state = core.state;
  const move = ctx.move;
  const target = ctx.defender;
  if (move.flags.includes("MAGIC_COAT_AFFECTED") && state.volatile[target].bounceMove && ctx.target !== ctx.attacker) {
    return (outer) => {
      pressurePpLose(core, outer.attacker, target, "magic-coat");
      state.volatile[target].bounceMove = false;
      outer.message("move-bounced", { side: outer.attacker, move: move.name });
      const inner = new MoveContext(core, target, move, outer.moveSlot);
      called.set(outer, inner);
      runHandler(inner);
      adoptResult(outer, inner);
    };
  }
  if (move.flags.includes("SNATCH_AFFECTED")) {
    const order = core.turnOrder.length ? core.turnOrder : core.battlers();
    const snatcher = order.find((side) => state.volatile[side].stealMove);
    if (snatcher && snatcher !== ctx.attacker) {
      return (outer) => {
        pressurePpLose(core, outer.attacker, snatcher, "snatch");
        state.volatile[snatcher].stealMove = false;
        outer.message("snatched-move", { side: snatcher, move: move.name });
        const inner = new MoveContext(core, snatcher, move, outer.moveSlot);
        called.set(outer, inner);
        runHandler(inner);
        adoptResult(outer, inner);
      };
    }
  }
  return undefined;
}

export function beginTurn(core: BattleCore): void {
  const state = core.state;
  for (const side of core.battlers()) {
    const volatile = state.volatile[side];
    volatile.physicalDmg = 0;
    volatile.physicalBy = null;
    volatile.specialDmg = 0;
    volatile.specialBy = null;
    volatile.bounceMove = false;
    volatile.stealMove = false;
  }
  const actions = state.progress?.actions ?? [];
  for (const side of core.battlers()) {
    const action = actions.find((entry) => entry.side === side);
    if (!action || action.kind !== "move" || action.move !== "focus-punch" || action.slot === null) continue;
    const mon = core.combatant(side);
    if (mon.instance.status === "sleep" || (mon.ability === "truant" && mon.volatile.truant)) continue;
    core.message("tightening-focus", { side });
  }
}

/** SwitchInClearSetData/FaintClearSetData: todo outro batalhador (no Emerald, só os do outro lado) perde o lastTakenMove, e todos perdem o que receberam deste (lastTakenMoveFrom[i][este]). */
export function clearLastTakenMoves(core: BattleCore, side: BattlerId): void {
  for (const other of core.battlers()) {
    if (other === side) continue;
    const volatile = core.state.volatile[other];
    if (core.state.versionGroup !== "emerald" || sideOf(other) !== sideOf(side)) volatile.lastTakenMove = null;
    if (volatile.lastTakenMoveFrom) delete volatile.lastTakenMoveFrom[side];
  }
}

export function onSwitchIn(core: BattleCore, side: BattlerId, previous: VolatileState): void {
  const state = core.state;
  clearLastTakenMoves(core, side);
  const pass = state.batonPass;
  if (!pass || (pass.battler ?? "player") !== side) return;
  state.batonPass = null;
  const next = state.volatile[side] as unknown as Record<string, unknown>;
  const old = previous as unknown as Record<string, unknown>;
  for (const key of BATON_PASS_KEPT) next[key] = structuredClone(old[key]);
  const kept = previous.multiturn;
  if (kept) {
    state.volatile[side].multiturn = {
      ...freshMultiTurn(),
      perishSong: kept.perishSong,
      rooted: kept.rooted,
      lockOn: kept.lockOn,
      lockOnBy: kept.lockOnBy,
    };
  }
  for (const other of core.isDouble ? core.battlers() : [opposite(side)]) {
    const foeMt = state.volatile[other].multiturn;
    if (foeMt && foeMt.lockOn > 0 && foeMt.lockOnBy === side) foeMt.lockOn = 2;
  }
  if (pass.foeTrappedBy && !core.isDouble) state.volatile.foe.trappedBy = pass.foeTrappedBy;
}

export function afterMove(core: BattleCore, ctx: MoveContext): void {
  const state = core.state;
  const current = currentContext(ctx);
  const attacker = state.volatile[ctx.attacker];
  const unavailableMove = chosenUnavailable(ctx);
  const chosen = unavailableMove ? null : ctx.move.name;
  if (!noAttackString.has(ctx)) attacker.lastPrintedMove = chosen;
  if (ctx.move.effect === "BATON_PASS") return;
  if (unavailableMove) attacker.lastMove = null;
  attacker.lastResultingMove = current.move.name;
  const targetSide = current.target;
  const target = state.volatile[targetSide];
  // MOVEEND_UPDATE_LAST_MOVES: gLastHitBy[target] = atacante se o alvo não desmaiou.
  if (!core.fainted.has(targetSide) && core.hp(targetSide) > 0) target.lastHitBy = ctx.attacker;
  if (!ctx.noEffect) {
    target.lastLandedMove = unavailableMove ? null : current.move.name;
    if (!unavailableMove) target.lastHitByType = current.moveType;
  } else {
    target.lastLandedMove = null;
  }
  if (
    chosen &&
    ctx.move.flags.includes("MIRROR_MOVE_AFFECTED") &&
    targetSide !== ctx.attacker &&
    !core.fainted.has(targetSide) &&
    core.hp(targetSide) > 0 &&
    !ctx.noEffect
  ) {
    target.lastTakenMove = chosen;
    target.lastTakenMoveFrom = { ...target.lastTakenMoveFrom, [ctx.attacker]: chosen };
  }
}

const transform: EffectHandler = (ctx) => {
  unavailable.add(ctx);
  const core = ctx.core;
  const state = core.state;
  const target = ctx.defender;
  const targetVolatile = state.volatile[target];
  if (targetVolatile.transform || isSemiInvulnerable(core, target)) return ctx.fail();
  const foe = ctx.foe;
  const volatile = state.volatile[ctx.attacker];
  const { hp: _hp, ...stats } = foe.stats;
  volatile.transform = {
    species: foe.instance.species,
    form: targetVolatile.formOverride ?? foe.instance.form,
    shiny: foe.instance.shiny,
    ...(foe.instance.species === SPECIES_SPINDA ? { personality: foe.instance.personality } : {}),
    stats,
    ivs: { ...foe.instance.ivs },
    moves: battleMoves(core.data, state, target).map((slot) => {
      const base = core.data.move(slot.move)?.pp ?? 5;
      return { move: slot.move, pp: base < 5 ? base : 5 };
    }),
  };
  volatile.mimicked = {};
  volatile.types = [...foe.types];
  volatile.ability = foe.ability;
  volatile.stages = { ...targetVolatile.stages };
  if (volatile.multiturn) {
    volatile.multiturn.disabledMove = null;
    volatile.multiturn.disableTimer = 0;
  }
  ctx.message("transformed-into", { side: ctx.attacker, species: foe.instance.species });
};

const metronome: EffectHandler = (ctx) => {
  let move: MoveData;
  for (;;) {
    const id = (ctx.random() & 0x1ff) + 1;
    if (id >= MOVES_COUNT) continue;
    const name = MOVES_BY_ID[id]!;
    if (METRONOME_FORBIDDEN.has(name)) continue;
    move = requireMove(ctx.core.data, name);
    break;
  }
  if (move.target === "USER") refundPressure(ctx);
  callMove(ctx, move, ctx.moveSlot);
};

/** Cmd_trymirrormove: o último golpe recebido; sem ele (uma troca limpou), sorteia entre os recebidos de cada batalhador. */
const mirrorMove: EffectHandler = (ctx) => {
  const volatile = ctx.user.volatile;
  const from = volatile.lastTakenMoveFrom ?? {};
  const valid = BATTLER_IDS.filter((battler) => battler !== ctx.attacker && from[battler]).map((battler) => from[battler]!);
  let last = volatile.lastTakenMove;
  if (!last && valid.length) last = valid[ctx.random() % valid.length]!;
  if (!last) {
    refundPressure(ctx);
    ctx.flags.failed = true;
    ctx.message("mirror-move-failed", { side: ctx.attacker });
    return;
  }
  const move = requireMove(ctx.core.data, last);
  if (move.target === "USER") refundPressure(ctx);
  callMove(ctx, move, ctx.moveSlot);
};

const assist: EffectHandler = (ctx) => {
  const state = ctx.core.state;
  const valid: string[] = [];
  ctx.core.sideParty(ctx.attacker).forEach(({ instance, battler }) => {
    if (battler === ctx.attacker) return;
    for (const slot of instance.moves) {
      if (!slot.move || SLEEP_TALK_ASSIST_INVALID.has(slot.move) || METRONOME_FORBIDDEN.has(slot.move)) continue;
      valid.push(slot.move);
    }
  });
  if (valid.length === 0) return ctx.fail();
  const name = valid[((ctx.random() & 0xff) * valid.length) >> 8]!;
  const move = requireMove(ctx.core.data, name);
  if (move.target === "USER") refundPressure(ctx);
  callMove(ctx, move, ctx.moveSlot);
};

function sleepTalkUnusable(ctx: MoveContext): boolean[] {
  const core = ctx.core;
  const mon = ctx.user;
  const moves = battleMoves(core.data, core.state, ctx.attacker);
  const choiced = mon.hold.effect === "CHOICE_BAND" ? mon.volatile.choicedMove : null;
  return [0, 1, 2, 3].map((index) => {
    const name = moves[index]?.move;
    if (!name || SLEEP_TALK_ASSIST_INVALID.has(name) || name === "focus-punch" || name === "uproar") return true;
    const data = core.data.move(name);
    if (!data || TWO_TURN_EFFECTS.has(data.effect)) return true;
    if (moveRestriction(core.data, core.state, ctx.attacker, index)) return true;
    if (choiced && choiced !== name) return true;
    return false;
  });
}

const sleepTalk: EffectHandler = (ctx) => {
  if (ctx.user.instance.status !== "sleep") return ctx.fail();
  emitBeforeMoveUsed(ctx, { type: "status-tick", side: ctx.attacker, status: "sleep" });
  const unusable = sleepTalkUnusable(ctx);
  if (unusable.every(Boolean)) return ctx.fail();
  let slot: number;
  do slot = ctx.random() % 4;
  while (unusable[slot]);
  const name = battleMoves(ctx.core.data, ctx.core.state, ctx.attacker)[slot]!.move;
  callMove(ctx, requireMove(ctx.core.data, name), slot);
};

const mimic: EffectHandler = (ctx) => {
  unavailable.add(ctx);
  const core = ctx.core;
  if (hasSubstitute(core.state, ctx.defender)) return ctx.fail();
  if (!noAccuracyCalc(ctx, true)) return;
  const last = ctx.foe.volatile.lastMove;
  const volatile = ctx.user.volatile;
  if (!last || MIMIC_FORBIDDEN.has(last) || volatile.transform || ctx.moveSlot === null) return ctx.fail();
  if (battleMoves(core.data, core.state, ctx.attacker).some((slot) => slot.move === last)) return ctx.fail();
  const base = core.data.move(last)?.pp ?? 5;
  volatile.mimicked = { ...(volatile.mimicked ?? {}), [ctx.moveSlot]: { move: last, pp: base < 5 ? base : 5 } };
  ctx.message("learned-move", { side: ctx.attacker, move: last });
};

const sketch: EffectHandler = (ctx) => {
  unavailable.add(ctx);
  const core = ctx.core;
  const state = core.state;
  if (hasSubstitute(state, ctx.defender)) return ctx.fail();
  const last = ctx.foe.volatile.lastPrintedMove;
  const volatile = ctx.user.volatile;
  if (volatile.transform || !last || last === "struggle" || last === "sketch" || ctx.moveSlot === null) return ctx.fail();
  const moves = battleMoves(core.data, state, ctx.attacker);
  if (moves.some((slot) => slot.move !== "sketch" && slot.move === last)) return ctx.fail();
  const slot = ctx.moveSlot;
  const instance = battlerInstance(state, ctx.attacker);
  const pp = requireMove(core.data, last).pp;
  moves[slot] = { move: last, pp, maxPp: pp, permanent: true };
  instance.moves = moves.map((entry, index) => ({ move: entry.move, pp: entry.pp, ppUps: instance.moves[index]?.ppUps ?? 0 }));
  if (volatile.mimicked?.[slot]) delete volatile.mimicked[slot];
  ctx.message("sketched-move", { side: ctx.attacker, move: last });
};

function conversionType(ctx: MoveContext, move: string): PokemonType {
  const type = ctx.core.data.move(move)?.type ?? "normal";
  if (type !== "mystery") return type;
  return hasType(ctx.user, "ghost") ? "ghost" : "normal";
}

function setBattlerType(ctx: MoveContext, type: PokemonType): void {
  ctx.user.volatile.types = [type, type];
  ctx.message("changed-type", { side: ctx.attacker, type });
}

const conversion: EffectHandler = (ctx) => {
  const moves = battleMoves(ctx.core.data, ctx.core.state, ctx.attacker)
    .map((slot) => slot.move)
    .filter(Boolean);
  const types = ctx.user.types;
  const differs = moves.some((move) => {
    const type = conversionType(ctx, move);
    return type !== types[0] && type !== types[1];
  });
  if (!differs) return ctx.fail();
  let type: PokemonType;
  do {
    let index: number;
    do index = ctx.random() % 4;
    while (index >= moves.length);
    type = conversionType(ctx, moves[index]!);
  } while (type === types[0] || type === types[1]);
  setBattlerType(ctx, type);
};

type GameMatchup = { attacker: PokemonType | "foresight" | "end"; defender: PokemonType | "foresight" | "end"; multiplier: number };

function gameTypeTable(ctx: MoveContext): GameMatchup[] {
  const chart = ctx.core.data.typeChart;
  return [
    ...chart.filter((entry) => !entry.ignoredByForesight),
    { attacker: "foresight", defender: "foresight", multiplier: 0 },
    ...chart.filter((entry) => entry.ignoredByForesight),
    { attacker: "end", defender: "end", multiplier: 0 },
  ];
}

const conversion2: EffectHandler = (ctx) => {
  const volatile = ctx.user.volatile;
  const landed = volatile.lastLandedMove;
  if (!landed) return ctx.fail();
  const landedData = ctx.core.data.move(landed);
  if (landedData && TWO_TURN_EFFECTS.has(landedData.effect) && ctx.foe.volatile.multiturn?.multipleTurns) return ctx.fail();
  const table = gameTypeTable(ctx);
  const hitType = volatile.lastHitByType;
  const isOwnType = (type: GameMatchup["defender"] | undefined) => type !== undefined && hasType(ctx.user, type as PokemonType);
  let index = 0;
  for (let tries = 0; tries < 1000; tries++) {
    do index = ctx.random() % 128;
    while (index > table.length);
    const entry = table[index];
    if (entry && entry.attacker === hitType && entry.multiplier <= 0.5 && !isOwnType(entry.defender)) {
      setBattlerType(ctx, entry.defender as PokemonType);
      return;
    }
  }
  for (const entry of table) {
    if (entry.attacker === "end" || entry.attacker === "foresight") continue;
    if (entry.attacker === hitType && entry.multiplier <= 0.5 && !isOwnType(table[index]?.defender)) {
      setBattlerType(ctx, entry.defender as PokemonType);
      return;
    }
  }
  ctx.fail();
};

const camouflage: EffectHandler = (ctx) => {
  const type = ENVIRONMENT_TYPES[ctx.core.state.environment] ?? "normal";
  if (hasType(ctx.user, type)) return ctx.fail();
  setBattlerType(ctx, type);
};

const rolePlay: EffectHandler = (ctx) => {
  if (!noAccuracyCalc(ctx, true)) return;
  const ability = ctx.foe.ability;
  if (!ability || ability === "wonder-guard") return ctx.fail();
  ctx.user.volatile.ability = ability;
  ctx.message("copied-ability", { side: ctx.attacker, ability });
};

const skillSwap: EffectHandler = (ctx) => {
  if (!noAccuracyCalc(ctx, true)) return;
  const user = ctx.user;
  const foe = ctx.foe;
  if ((!user.ability && !foe.ability) || user.ability === "wonder-guard" || foe.ability === "wonder-guard" || ctx.noEffect) {
    return ctx.fail();
  }
  user.volatile.ability = foe.ability;
  foe.volatile.ability = user.ability;
  ctx.message("swapped-abilities", { side: ctx.attacker });
};

const counterLike =
  (kind: "physical" | "special"): EffectHandler =>
  (ctx) => {
    const volatile = ctx.user.volatile;
    const dealt = kind === "physical" ? volatile.physicalDmg : volatile.specialDmg;
    const by = kind === "physical" ? volatile.physicalBy : volatile.specialBy;
    if (!dealt || by === null || sideOf(by) === sideOf(ctx.attacker) || !ctx.core.isPresent(by) || ctx.core.hp(by) === 0) {
      refundPressure(ctx);
      return ctx.fail();
    }
    if (!ctx.accuracyCheck()) return ctx.reportMiss();
    typeCalc2(ctx);
    ctx.damage = dealt * 2;
    ctx.adjustSetDamage();
    hitFromAnimation(ctx);
  };

const revenge: EffectHandler = (ctx) => {
  const volatile = ctx.user.volatile;
  if ((volatile.physicalDmg && volatile.physicalBy === ctx.defender) || (volatile.specialDmg && volatile.specialBy === ctx.defender)) {
    ctx.dmgMultiplier = 2;
  }
  hitScript(ctx);
};

const focusPunch: EffectHandler = (ctx) => {
  const volatile = ctx.user.volatile;
  if (volatile.physicalDmg || volatile.specialDmg) {
    noAttackString.add(ctx);
    retractMoveUsed(ctx);
    ctx.flags.failed = true;
    ctx.message("lost-focus", { side: ctx.attacker });
    return;
  }
  hitScript(ctx);
};

function isMail(item: string): boolean {
  return item.endsWith("-mail");
}

function stickyHold(ctx: MoveContext, side: BattlerId): void {
  ctx.emit({ type: "ability", side, ability: "sticky-hold", message: "made-ineffective", move: ctx.move.name });
}

function clearChoice(ctx: MoveContext, side: BattlerId): void {
  ctx.core.state.volatile[side].choicedMove = null;
}

function knockedOffList(ctx: MoveContext, side: BattlerId): number[] {
  const state = ctx.core.state;
  state.knockedOff ??= { player: [], foe: [] };
  return state.knockedOff[sideOf(side)];
}

const stealItem = (ctx: MoveContext): void => {
  const state = ctx.core.state;
  const attacker = ctx.attacker;
  const target = ctx.defender;
  if (hasSubstitute(state, target)) return;
  // MOVE_EFFECT_STEAL_ITEM: na Trainer Tower ninguém rouba
  if (isTrainerTowerBattle(state)) return;
  // MOVE_EFFECT_STEAL_ITEM: o lado oponente não rouba fora de link battle (selvagem ou treinador NPC), menos o dono de uma
  // Secret Base e o Battle Frontier, onde quem perdeu o item no Knock Off também rouba
  const free = isSecretBaseBattle(state) || frontierOf(state) !== undefined;
  if (!free && sideOf(attacker) === "foe" && !ctx.core.isLink) return;
  if (!free && knockedOffList(ctx, attacker).includes(knockKey(state, attacker))) return;
  const targetItem = battleItem(state, target);
  if (targetItem && ctx.core.combatant(target).ability === "sticky-hold") {
    stickyHold(ctx, target);
    return;
  }
  if (battleItem(state, attacker) || !targetItem || targetItem === "enigma-berry" || isMail(targetItem)) return;
  battlerInstance(state, attacker).heldItem = targetItem;
  battlerInstance(state, target).heldItem = null;
  clearChoice(ctx, target);
  ctx.message("stole-item", { side: attacker, item: targetItem });
};

const knockOffItem = (ctx: MoveContext): void => {
  const state = ctx.core.state;
  const target = ctx.defender;
  const mon = ctx.core.combatant(target);
  if (mon.hp === 0 || hasSubstitute(state, target)) return;
  const item = battleItem(state, target);
  if (mon.ability === "sticky-hold") {
    if (item) stickyHold(ctx, target);
    return;
  }
  if (!item) return;
  knockedOffList(ctx, target).push(knockKey(state, target));
  clearChoice(ctx, target);
  ctx.message("knocked-off", { side: ctx.attacker, item });
};

const itemHit =
  (effect: (ctx: MoveContext) => void): EffectHandler =>
  (ctx) => {
    if (!ctx.accuracyCheck()) return ctx.reportMiss();
    ctx.critCalc();
    ctx.damageCalc();
    ctx.typeCalc();
    ctx.adjustNormalDamage();
    if (ctx.noEffect) reportNoDamage(ctx);
    else ctx.applyDamage();
    if (ctx.rollSecondary()) effect(ctx);
    ctx.tryFaintTarget();
  };

const trick: EffectHandler = (ctx) => {
  const state = ctx.core.state;
  const attacker = ctx.attacker;
  const target = ctx.defender;
  if (hasSubstitute(state, target)) return ctx.fail();
  if (!ctx.accuracyCheck()) return ctx.failMissed();
  // Cmd_tryswapitems: falha na Trainer Tower e, para o lado oponente, fora de link battle, da batalha com o dono de uma
  // Secret Base e do Battle Frontier (onde o Knock Off também não impede).
  const free = isSecretBaseBattle(state) || frontierOf(state) !== undefined;
  if (isTrainerTowerBattle(state) || (!free && sideOf(attacker) === "foe" && !ctx.core.isLink)) return ctx.fail();
  if (
    !free &&
    (knockedOffList(ctx, attacker).includes(knockKey(state, attacker)) || knockedOffList(ctx, target).includes(knockKey(state, target)))
  ) {
    return ctx.fail();
  }
  const mine = battleItem(state, attacker);
  const theirs = battleItem(state, target);
  if ((!mine && !theirs) || mine === "enigma-berry" || theirs === "enigma-berry" || (mine && isMail(mine)) || (theirs && isMail(theirs))) {
    return ctx.fail();
  }
  if (ctx.foe.ability === "sticky-hold") {
    stickyHold(ctx, target);
    return;
  }
  battlerInstance(state, attacker).heldItem = theirs;
  battlerInstance(state, target).heldItem = mine;
  clearChoice(ctx, attacker);
  clearChoice(ctx, target);
  ctx.message("switched-items", { side: attacker });
  if (theirs) ctx.message("obtained-item", { side: attacker, item: theirs });
  if (mine) ctx.message("obtained-item", { side: target, item: mine });
};

const recycle: EffectHandler = (ctx) => {
  const state = ctx.core.state;
  state.usedHeldItems ??= {};
  const used = state.usedHeldItems[ctx.attacker];
  if (!used || battleItem(state, ctx.attacker)) return ctx.fail();
  state.usedHeldItems[ctx.attacker] = null;
  battlerInstance(state, ctx.attacker).heldItem = used;
  const knocked = knockedOffList(ctx, ctx.attacker);
  const index = knocked.indexOf(knockKey(state, ctx.attacker));
  if (index >= 0) knocked.splice(index, 1);
  ctx.message("found-item", { side: ctx.attacker, item: used });
};

const substitute: EffectHandler = (ctx) => {
  const user = ctx.user;
  const volatile = user.volatile;
  if ((volatile.substituteHp ?? 0) > 0) {
    ctx.flags.failed = true;
    ctx.message("has-substitute", { side: ctx.attacker });
    return;
  }
  const cost = Math.max(Math.trunc(user.maxHp / 4), 1);
  if (user.hp <= cost) {
    ctx.flags.failed = true;
    ctx.message("substitute-too-weak", { side: ctx.attacker });
    return;
  }
  volatile.substituteHp = cost;
  volatile.wrap = null;
  ctx.core.damage(ctx.attacker, cost, "other");
  ctx.message("made-substitute", { side: ctx.attacker });
};

const batonPass: EffectHandler = (ctx) => {
  const core = ctx.core;
  const state = core.state;
  if (core.isTrainer) {
    const canSwitch = core.party(ctx.attacker).some((member, index) => !core.battlerHolding(ctx.attacker, index) && (member.hp ?? 1) > 0);
    if (!canSwitch || isArena(state)) return ctx.fail();
    state.batonPass = { foeTrappedBy: null, battler: ctx.attacker };
    return;
  }
  if (ctx.attacker !== "player") return ctx.fail();
  const wild = core.wildState;
  const canSwitch = wild.party.some((member, index) => index !== wild.active && (member.hp ?? 1) > 0);
  if (!canSwitch) return ctx.fail();
  state.batonPass = { foeTrappedBy: state.volatile.foe.trappedBy };
};

const beatUp: EffectHandler = (ctx) => {
  if (!ctx.accuracyCheck()) return ctx.reportMiss();
  const core = ctx.core;
  let hits = 0;
  for (const { instance: member, battler, partyIndex } of core.sideParty(ctx.attacker)) {
    if (ctx.foe.hp === 0) break;
    const hp = battler === ctx.attacker ? core.hp(ctx.attacker) : (member.hp ?? 1);
    if ((hp === 0 && !judgedOut(core.state, ctx.attacker, partyIndex)?.healthy) || member.status) continue;
    ctx.flags = { ...ctx.flags, missed: false, doesntAffect: false, failed: false, superEffective: false, notVeryEffective: false, endured: false, hungOn: false };
    ctx.critical = false;
    ctx.focusBanded = false;
    ctx.effectiveness = 1;
    const species = speciesOf(core.data, member);
    ctx.message("beat-up-attack", { side: ctx.attacker, name: member.nickname ?? species.displayName });
    let damage = species.baseStats.attack * ctx.move.power;
    damage *= Math.trunc((member.level * 2) / 5) + 2;
    damage = Math.trunc(damage / ctx.foe.species.baseStats.defense);
    ctx.damage = ctx.helpingHandBoost(Math.trunc(damage / 50) + 2);
    ctx.critCalc();
    if (ctx.critical) ctx.damage *= 2;
    ctx.adjustNormalDamage();
    ctx.applyDamage();
    ctx.tryFaintTarget();
    hits++;
  }
  if (hits === 0) ctx.fail();
};

const magicCoat: EffectHandler = (ctx) => {
  refundPressure(ctx);
  if (ctx.core.currentAction === ctx.core.turnOrder.length - 1) return ctx.fail();
  ctx.user.volatile.bounceMove = true;
  ctx.message("shrouded-magic-coat", { side: ctx.attacker });
};

const snatch: EffectHandler = (ctx) => {
  refundPressure(ctx);
  if (ctx.core.currentAction === ctx.core.turnOrder.length - 1) return ctx.fail();
  ctx.user.volatile.stealMove = true;
  ctx.message("waits-for-target", { side: ctx.attacker });
};

const sport =
  (kind: "mudSport" | "waterSport"): EffectHandler =>
  (ctx) => {
    const volatile = ctx.user.volatile;
    if (volatile[kind]) return ctx.fail();
    volatile[kind] = true;
    ctx.message("sport-weakened", { side: ctx.attacker, type: kind === "mudSport" ? "electric" : "fire" });
  };

registerEffects({
  TRANSFORM: transform,
  METRONOME: metronome,
  MIRROR_MOVE: mirrorMove,
  ASSIST: assist,
  SLEEP_TALK: sleepTalk,
  MIMIC: mimic,
  SKETCH: sketch,
  CONVERSION: conversion,
  CONVERSION_2: conversion2,
  CAMOUFLAGE: camouflage,
  ROLE_PLAY: rolePlay,
  SKILL_SWAP: skillSwap,
  COUNTER: counterLike("physical"),
  MIRROR_COAT: counterLike("special"),
  REVENGE: revenge,
  FOCUS_PUNCH: focusPunch,
  THIEF: itemHit(stealItem),
  KNOCK_OFF: itemHit(knockOffItem),
  TRICK: trick,
  RECYCLE: recycle,
  SUBSTITUTE: substitute,
  BATON_PASS: batonPass,
  BEAT_UP: beatUp,
  MAGIC_COAT: magicCoat,
  SNATCH: snatch,
  MUD_SPORT: sport("mudSport"),
  WATER_SPORT: sport("waterSport"),
});
