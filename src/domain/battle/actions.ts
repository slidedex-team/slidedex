import type { MoveData } from "../gamedata.js";
import { hasType } from "./combatant.js";
import type { BattleCore } from "./core.js";
import { applyRandomFactor, calculateBaseDamage, STAT_STAGE_RATIOS } from "./damage.js";
import { NO_HOLD_EFFECT, requireMove, STRUGGLE } from "./data.js";
import { effectHandler } from "./effects/index.js";
import { afterMove, currentContext, interceptMove } from "./effects/copy.js";
import { arenaMoveEnds, arenaMoveStarts } from "./arena.js";
import { battleMoves, consumeHeldItem, deductPp, hasSubstitute } from "./battlemon.js";
import { hitFromAnimation, hitScript } from "./effects/common.js";
import { displayName } from "./view.js";
import { MoveContext } from "./move.js";
import { hiddenGhost, immunityCure, loveCanceler, moveEndAbilities, onDamageAbility, soundproofBlocks } from "./abilities.js";
import { berryCureMessage, heldItemEffects, moveEndItemEffects } from "./held-items.js";
import {
  encoredSlotOf,
  isMoveUsable,
  lockedMoveOf,
  multiTurnCanceler,
  onMoveCanceled,
  rageMoveEnd,
  resolveChosenMove,
  skipsPpDeduction,
  suppressAttackString,
} from "./effects/multiturn.js";
import { absentBattler, BATTLER_IDS, frontierOf, isTrainerState, opposite, partnerOf, sideOf, type QueuedAction } from "./state.js";
import { damageBadgesOf, disobedience, playerBadgesOf } from "./obedience.js";
import { resultsOf } from "./results.js";
import type { BattlerId } from "./types.js";
import type { MoveContext as MoveContextType } from "./move.js";

const UINT_MAX = 0xffffffff;
const STATUS_BERRIES: Record<string, (core: BattleCore, side: BattlerId) => boolean> = {
  CURE_PAR: (core, side) => core.instance(side).status === "paralysis",
  CURE_SLP: (core, side) => core.instance(side).status === "sleep",
  CURE_PSN: (core, side) => core.instance(side).status === "poison" || core.instance(side).status === "toxic",
  CURE_BRN: (core, side) => core.instance(side).status === "burn",
  CURE_FRZ: (core, side) => core.instance(side).status === "freeze",
  CURE_CONFUSION: (core, side) => core.state.volatile[side].confusion > 0,
  CURE_STATUS: (core, side) => core.instance(side).status !== null || core.state.volatile[side].confusion > 0,
};

export interface ChosenMove {
  slot: number | null;
  move: MoveData;
}

export function effectiveSpeed(core: BattleCore, side: BattlerId, randomTurnNumber: number): number {
  const absent = absentBattler(core.state, side);
  // FaintClearSetData e Cmd_cleareffectsonfaint: quem desmaiou fica sem estágios nem status
  const mon = absent
    ? { stats: { speed: absent.speed }, ability: absent.kept?.ability, hold: absent.kept?.hold ?? NO_HOLD_EFFECT, volatile: { stages: { speed: 0 } }, instance: { status: null } }
    : core.combatant(side);
  const weather = core.weather();
  const multiplier =
    (mon.ability === "swift-swim" && weather === "rain") || (mon.ability === "chlorophyll" && weather === "sun") ? 2 : 1;
  const [numerator, denominator] = STAT_STAGE_RATIOS[mon.volatile.stages.speed + 6]!;
  let speed = Math.trunc((mon.stats.speed * multiplier * numerator) / denominator);
  // GetWhoStrikesFirst: a Thunder Badge dá +10% de Speed para o lado do jogador
  if (playerBadgesOf(core)?.[2] && sideOf(side) === "player") speed = Math.trunc((speed * 110) / 100);
  if (mon.hold.effect === "MACHO_BRACE") speed = Math.trunc(speed / 2);
  if (mon.instance.status === "paralysis") speed = Math.trunc(speed / 4);
  if (mon.hold.effect === "QUICK_CLAW" && randomTurnNumber < Math.trunc((0xffff * mon.hold.param) / 100)) speed = UINT_MAX;
  return speed;
}

export function whoStrikesFirst(
  core: BattleCore,
  randomTurnNumber: number,
  priorities: { player: number; foe: number },
): 0 | 1 | 2 {
  return compareBattlers(core, "player", "foe", randomTurnNumber, priorities.player, priorities.foe);
}

/** GetWhoStrikesFirst(battler1, battler2): 0 = battler1 primeiro, 1 = battler2, 2 = empate sorteado para battler2. */
export function compareBattlers(
  core: BattleCore,
  first: BattlerId,
  second: BattlerId,
  randomTurnNumber: number,
  firstPriority: number,
  secondPriority: number,
): 0 | 1 | 2 {
  const speedFirst = effectiveSpeed(core, first, randomTurnNumber);
  const speedSecond = effectiveSpeed(core, second, randomTurnNumber);
  if (firstPriority !== 0 || secondPriority !== 0) {
    if (firstPriority === secondPriority) return speedTie(core, speedFirst, speedSecond);
    return firstPriority < secondPriority ? 1 : 0;
  }
  return speedTie(core, speedFirst, speedSecond);
}

/** Os índices que GetWhoStrikesFirst compara: gBattlersCount conta também as posições vazias, com quem desmaiou nelas. */
function comparedBattlers(core: BattleCore): BattlerId[] {
  return core.isDouble ? BATTLER_IDS.filter((side) => core.isPresent(side) || absentBattler(core.state, side)) : core.battlers();
}

/** gBattleStruct->chosenMovePositions (battle_main.c:3158 e 3287): só muda quando o golpe é escolhido, não com Struggle nem travado. */
export function noteChosenSlots(core: BattleCore, actions: readonly QueuedAction[]): void {
  for (const action of actions) {
    if (action.kind !== "move" || action.slot === null || lockedMoveOf(core.state, action.side)) continue;
    core.state.chosenSlots = { ...core.state.chosenSlots, [action.side]: action.slot };
  }
}

/**
 * SetActionsAndBattlersTurnOrder: fuga/desistência vai primeiro; senão itens e trocas na ordem de índice,
 * depois os golpes, ordenados por trocas sucessivas de pares (GetWhoStrikesFirst != 0 troca).
 */
export function sortTurnOrder(core: BattleCore, actions: QueuedAction[], randomTurnNumber: number): QueuedAction[] {
  const run = actions.find((action) => action.kind === "run");
  if (run) return [run, ...actions.filter((action) => action !== run)];
  type Compared = QueuedAction | { side: BattlerId; kind: "absent" };
  const order: Compared[] = [
    ...actions.filter((action) => action.kind === "item" || action.kind === "switch"),
    // B_ACTION_NOTHING_FAINTED: a posição vazia entra na comparação com prioridade 0
    ...comparedBattlers(core).flatMap((side): Compared[] =>
      core.isPresent(side) ? actions.filter((action) => action.side === side && action.kind !== "item" && action.kind !== "switch") : [{ side, kind: "absent" }],
    ),
  ];
  const priority = (action: Compared) => (action.kind === "move" ? requireMove(core.data, action.move).priority : 0);
  for (let i = 0; i < order.length - 1; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const a = order[i]!;
      const b = order[j]!;
      if (a.kind === "item" || a.kind === "switch" || b.kind === "item" || b.kind === "switch") continue;
      if (compareBattlers(core, a.side, b.side, randomTurnNumber, priority(a), priority(b))) {
        order[i] = b;
        order[j] = a;
      }
    }
  }
  return order.filter((action) => action.kind !== "absent");
}

/**
 * ENDTURN_ORDER (battle_util.c:484): refaz a ordem com GetWhoStrikesFirst, partindo dos índices. A prioridade é a do golpe que está
 * agora na posição escolhida (battle_main.c:3490), então o substituto de quem desmaiou usa o golpe dele naquela posição. Depois do
 * Struggle vale a última posição escolhida (HandleAction_UseMove já desligou o noValidMoves, battle_main.c:3984). As posições
 * vazias também entram: quem usa a ordem confere isPresent.
 */
export function endTurnOrder(core: BattleCore, actions: readonly QueuedAction[]): BattlerId[] {
  const priority = (side: BattlerId) => {
    const action = actions.find((entry) => entry.side === side);
    if (action?.kind !== "move") return 0;
    const moves = absentBattler(core.state, side)?.moves ?? battleMoves(core.data, core.state, side).map((slot) => slot.move);
    const move = moves[core.state.chosenSlots?.[side] ?? action.slot ?? 0];
    return move ? requireMove(core.data, move).priority : 0;
  };
  const order = comparedBattlers(core);
  for (let i = 0; i < order.length - 1; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const a = order[i]!;
      const b = order[j]!;
      if (compareBattlers(core, a, b, core.state.randomTurnNumber, priority(a), priority(b))) {
        order[i] = b;
        order[j] = a;
      }
    }
  }
  return order;
}

function speedTie(core: BattleCore, first: number, second: number): 0 | 1 | 2 {
  if (first === second && core.random() & 1) return 2;
  if (first < second) return 1;
  return 0;
}

export function hasUsableMove(core: BattleCore, side: BattlerId): boolean {
  return battleMoves(core.data, core.state, side).some((slot, index) => slot.pp > 0 && isMoveUsable(core, side, index));
}

/** HandleTurnActionSelectionState: preso a um golpe (STATUS2_MULTIPLETURNS ou RECHARGE), sem golpe usável (Struggle) ou com Encore, o selvagem não chega a OpponentHandleChooseMove. */
export function forcedWildMove(core: BattleCore): ChosenMove | null {
  const locked = lockedMoveOf(core.state, "foe");
  if (locked) return { slot: locked.slot, move: requireMove(core.data, locked.move) };
  if (!hasUsableMove(core, "foe")) return { slot: null, move: requireMove(core.data, STRUGGLE) };
  const encored = encoredSlotOf(core.data, core.state, "foe");
  if (encored !== null) return { slot: encored, move: requireMove(core.data, battleMoves(core.data, core.state, "foe")[encored]!.move) };
  return null;
}

export function chooseWildMove(core: BattleCore): ChosenMove {
  const forced = forcedWildMove(core);
  if (forced) return forced;
  const moves = battleMoves(core.data, core.state, "foe");
  for (;;) {
    const slot = core.random() % 4;
    const entry = moves[slot];
    if (!entry) continue;
    return { slot, move: requireMove(core.data, entry.move) };
  }
}

export function attackCanceler(core: BattleCore, side: BattlerId, move: MoveData): boolean {
  const instance = core.instance(side);
  const volatile = core.state.volatile[side];
  const mon = core.combatant(side);

  multiTurnCanceler(core, side, move, "flags");
  if (instance.status === "sleep") {
    const toSub = mon.ability === "early-bird" ? 2 : 1;
    const turns = core.sleepTurns(side);
    const remaining = turns < toSub ? 0 : turns - toSub;
    const sleepMove = move.name === "snore" || move.name === "sleep-talk";
    core.setSleepTurns(side, remaining, !(sleepMove && remaining > 0));
    if (remaining > 0) {
      if (!sleepMove) {
        core.emit({ type: "status-tick", side, status: "sleep" });
        return false;
      }
    } else {
      core.cureStatus(side);
      core.message("woke-up", { side });
    }
  }

  if (instance.status === "freeze") {
    if (core.random() % 5) {
      if (move.effect !== "THAW_HIT") {
        core.emit({ type: "status-tick", side, status: "freeze" });
        return false;
      }
    } else {
      core.cureStatus(side);
      core.message("defrosted", { side });
    }
  }

  if (mon.ability === "truant" && volatile.truant) {
    core.message("loafing-around", { side });
    return false;
  }
  if (!multiTurnCanceler(core, side, move, "recharge")) return false;

  if (volatile.flinched) {
    volatile.flinched = false;
    core.emit({ type: "flinch", side });
    return false;
  }
  if (!multiTurnCanceler(core, side, move, "restrictions")) return false;

  if (volatile.confusion > 0) {
    volatile.confusion--;
    if (volatile.confusion > 0) {
      core.emit({ type: "status-tick", side, status: "confusion" });
      if (!(core.random() & 1)) {
        confusionSelfHit(core, side, move);
        return false;
      }
    } else {
      core.emit({ type: "confusion-ended", side });
    }
  }

  if (instance.status === "paralysis" && core.random() % 4 === 0) {
    core.emit({ type: "status-tick", side, status: "paralysis" });
    return false;
  }

  // CANCELLER_GHOST (battle_util.c:1451): sem a Silph Scope ninguém consegue atacar
  if (!core.isTrainer && core.wildState.ghost === "hidden") {
    core.message(sideOf(side) === "player" ? "ghost-too-scared" : "ghost-get-out", { side });
    return false;
  }

  if (!loveCanceler(core, side)) return false;
  if (!multiTurnCanceler(core, side, move, "bide")) return false;

  if (instance.status === "freeze" && move.effect === "THAW_HIT") {
    core.cureStatus(side);
    core.message("defrosted-by-move", { side });
  }
  return true;
}

function confusionSelfHit(core: BattleCore, side: BattlerId, move: MoveData, cause: "confusion" | "disobedient" = "confusion"): void {
  const mon = core.combatant(side);
  const battlers = core.battlers();
  const playerBadges = damageBadgesOf(core);
  let damage = calculateBaseDamage({
    frontier: frontierOf(core.state) !== undefined,
    ...(playerBadges ? { playerBadges } : {}),
    mudSport: battlers.some((battler) => core.state.volatile[battler].mudSport),
    waterSport: battlers.some((battler) => core.state.volatile[battler].waterSport),
    attacker: mon,
    defender: mon,
    power: 40,
    type: "normal",
    critical: false,
    defenderSide: null,
    weather: core.weather(false),
    explosion: move.effect === "EXPLOSION",
    solarBeam: move.name === "solar-beam",
    plusOnField: core.abilityOnField("plus", false),
    minusOnField: core.abilityOnField("minus", false),
  });
  damage = applyRandomFactor(damage, core.random());
  const focusBanded = mon.hold.effect === "FOCUS_BAND" && core.random() % 100 < mon.hold.param;
  // Cmd_adjustnormaldamage2 (battle_script_commands.c:1644): com Substitute nada segura o dano
  if (!hasSubstitute(core.state, side) && (mon.volatile.endured || focusBanded) && mon.hp <= damage) {
    damage = mon.hp - 1;
    if (!mon.volatile.endured && focusBanded) {
      core.emit({ type: "held-item", side, item: mon.instance.heldItem ?? "focus-band", message: "hung-on" });
    }
  }
  core.damage(side, damage, cause);
  core.checkFaint(side);
}

export function executeMove(core: BattleCore, side: BattlerId, chosen: ChosenMove, chosenTarget: BattlerId | null = null): void {
  const changed = resolveChosenMove(core, side, chosen);
  let { move, slot } = changed;
  const results = sideOf(side) === "player" ? resultsOf(core.state) : undefined;
  if (results) results.move = move.name;
  const volatile = core.state.volatile[side];
  core.currentAttacker = side;
  arenaMoveStarts(core, side, move);
  if (isTrainerState(core.state) && core.state.npc?.frontier === "dome") (core.state.npc.lastUsed ??= {})[sideOf(side)] = move.name;
  const redirect = core.isDouble
    ? chooseTarget(core, side, move, changed.move.name === chosen.move.name ? chosenTarget : null)
    : { target: opposite(side), lightningRod: false };
  let defender = (core.isDouble ? scriptedTarget(core, side, move) : null) ?? redirect.target;
  if (core.isDouble && move.target === "SELECTED") volatile.moveTarget = defender;

  if (move.target !== "USER" && core.isFainted(defender)) {
    core.message("no-target", { side, move: move.name });
    volatile.lastMove = volatile.lastResultingMove = null;
    return;
  }

  if (!attackCanceler(core, side, move)) {
    volatile.lastMove = volatile.lastResultingMove = null;
    onMoveCanceled(core, side);
    return;
  }

  // Cmd_attackcanceler: IsMonDisobedient depois da checagem de PP e fora de golpes de vários turnos
  const current = slot === null ? null : battleMoves(core.data, core.state, side)[slot];
  if (!skipsPpDeduction(core, side) && !(current && current.pp === 0)) {
    const order = disobedience(core, side, move, slot);
    if (order.kind === "canceled") {
      if (order.hitsItself) confusionSelfHit(core, side, move, "disobedient");
      volatile.lastMove = volatile.lastResultingMove = null;
      onMoveCanceled(core, side);
      return;
    }
    if (order.kind === "random-move") {
      slot = order.slot;
      move = requireMove(core.data, battleMoves(core.data, core.state, side)[slot]!.move);
      defender = core.isDouble ? getMoveTarget(core, side, move) : opposite(side);
      redirect.lightningRod = false;
    }
  }

  const entry = slot === null ? null : battleMoves(core.data, core.state, side)[slot];
  const locked = skipsPpDeduction(core, side);
  const from = core.events.length;
  if (!suppressAttackString(core, side, move)) core.emit({ type: "move-used", side, move: move.name });
  if (redirect.lightningRod) core.emit({ type: "ability", side: defender, ability: "lightning-rod", message: "took-attack" });
  if (entry && entry.pp === 0 && !locked) {
    core.emit({ type: "no-pp", side, move: move.name });
    volatile.lastMove = volatile.lastResultingMove = null;
    return;
  }
  if (entry && !locked) deductPp(core.state, side, slot!, 1 + pressureCount(core, side, move, defender));

  const done = runMoveOnTargets(core, side, move, slot, defender, () => {
    volatile.lastMove = move.name;
  });
  arenaMoveEnds(core, side, from, done && currentContext(done));
}

/** Roda o script do golpe em cada alvo (MOVEEND_NEXT_TARGET / jumpifnexttargetvalid), com moveend por alvo. */
export function runMoveOnTargets(
  core: BattleCore,
  side: BattlerId,
  move: MoveData,
  slot: number | null,
  defender: BattlerId,
  beforeMoveEnd: () => void = () => {},
): MoveContextType | null {
  const volatile = core.state.volatile[side];
  const targets = moveTargets(core, side, move, defender);
  let first: MoveContextType | null = null;
  let landed = false;
  for (const [index, target] of targets.entries()) {
    if (first?.endSpread) break;
    if (targets.length > 1 && core.hp(target) === 0) continue;
    if (soundproofBlocks(core, side, move, target)) continue;
    const ctx = new MoveContext(core, side, move, slot, target, first);
    ctx.lastTarget = !targets.slice(index + 1).some((next) => core.hp(next) > 0);
    const handler = interceptMove(ctx) ?? effectHandler(move.effect);
    if (handler) handler(ctx);
    else {
      core.message("effect-not-implemented", { effect: move.effect, move: move.name });
      if (move.power > 1) hitScript(ctx);
    }
    if (!landed) beforeMoveEnd();
    landed = true;
    moveEnd(core, ctx);
    afterMove(core, ctx);
    first ??= ctx;
  }
  if (!landed) volatile.lastMove = volatile.lastResultingMove = null;
  return first;
}

/** Alvos em ordem: MOVE_TARGET_BOTH = alvo e parceiro; FOES_AND_ALLY = todos menos o usuário por índice. */
export function moveTargets(core: BattleCore, side: BattlerId, move: MoveData, defender: BattlerId): BattlerId[] {
  if (!core.isDouble || move.target === "USER") return [defender];
  if (move.target === "FOES_AND_ALLY") return core.battlers().filter((battler) => battler !== side);
  if (move.target === "BOTH" && sideOf(defender) !== sideOf(side)) {
    const partner = partnerOf(defender);
    return core.isPresent(partner) ? [defender, partner] : [defender];
  }
  return [defender];
}

/**
 * BattleScript_ActionSwitch: antes do batalhador sair, quem escolheu Pursuit contra ele ataca primeiro
 * (Cmd_jumpifnopursuitswitchdmg, na dupla o da direita e depois o da esquerda) e perde a própria ação do turno
 * (B_ACTION_TRY_FINISH). O printstring STRINGID_RETURNMON vem antes do Pursuit (a volta do Pokémon, "return-mon") e o
 * returnatktoball depois: com Pursuit, `announced` diz que a frase já saiu e a troca só recolhe. `fainted` quando quem
 * ia sair desmaiou com o golpe.
 */
export function pursuitOnSwitchOut(core: BattleCore, switcher: BattlerId): { fainted: boolean; announced: boolean } {
  const progress = core.state.progress;
  if (!progress) return { fainted: false, announced: false };
  let announced = false;
  const foes: BattlerId[] = sideOf(switcher) === "player" ? (core.isDouble ? ["foe2", "foe"] : ["foe"]) : core.isDouble ? ["player2", "player"] : ["player"];
  for (const pursuer of foes) {
    if (core.hp(switcher) === 0 || !core.isPresent(pursuer) || core.hp(pursuer) === 0) continue;
    const action = progress.actions.find((queued, index) => index >= progress.next && queued.side === pursuer && !queued.skipped);
    if (action?.kind !== "move" || action.move !== "pursuit") continue;
    const target = core.isDouble ? (action.target ?? core.state.volatile[pursuer].moveTarget) : opposite(pursuer);
    if (target !== switcher) continue;
    const mon = core.combatant(pursuer);
    if (mon.instance.status === "sleep" || mon.instance.status === "freeze" || mon.volatile.truant) continue;
    action.skipped = true;
    if (!announced) {
      core.message("return-mon", { side: switcher, name: displayName(core.data, core.instance(switcher)) });
      announced = true;
    }
    pursuitDamageOnSwitchOut(core, pursuer, switcher, action.slot);
  }
  return { fainted: core.hp(switcher) === 0, announced };
}

/**
 * BattleScript_PursuitDmgOnSwitchOut: sem attackcanceler nem accuracycheck; ppreduce, critcalc, damagecalc com
 * sDMG_MULTIPLIER 2, typecalc, adjustnormaldamage, tryfaintmon (com trysetdestinybondtohappen) e
 * moveendfromto MOVEEND_ON_DAMAGE_ABILITIES até MOVEEND_CHOICE_MOVE.
 */
function pursuitDamageOnSwitchOut(core: BattleCore, pursuer: BattlerId, target: BattlerId, slot: number | null): void {
  const move = requireMove(core.data, "pursuit");
  core.currentAttacker = pursuer;
  core.emit({ type: "move-used", side: pursuer, move: move.name });
  if (slot !== null) deductPp(core.state, pursuer, slot, 1 + pressureCount(core, pursuer, move, target));
  const ctx = new MoveContext(core, pursuer, move, slot, target);
  ctx.dmgMultiplier = 2;
  ctx.critCalc();
  ctx.damageCalc();
  ctx.typeCalc();
  ctx.adjustNormalDamage();
  hitFromAnimation(ctx);
  onDamageAbility(core, ctx);
  immunityCure(core);
}

/** Cmd_ppreduce: PP extra por Pressure conforme o tipo de alvo do golpe. */
export function pressureCount(core: BattleCore, side: BattlerId, move: MoveData, defender: BattlerId): number {
  const pressure = (battler: BattlerId) => core.combatant(battler).ability === "pressure";
  switch (move.target) {
    case "USER":
      return 0;
    case "FOES_AND_ALLY":
      return core.battlers().filter((battler) => battler !== side && pressure(battler)).length;
    case "BOTH":
    case "OPPONENTS_FIELD":
      return core.foesOf(side).filter(pressure).length;
    default:
      return defender !== side && pressure(defender) ? 1 : 0;
  }
}

/** Alvos decididos pelo script: Counter/Mirror Coat (quem causou o dano, ou o Follow Me) e a liberação do Bide (gBideTarget). */
function scriptedTarget(core: BattleCore, side: BattlerId, move: MoveData): BattlerId | null {
  const volatile = core.state.volatile[side];
  const valid = (battler: BattlerId | null): battler is BattlerId => !!battler && core.isPresent(battler) && core.hp(battler) > 0;
  if (move.effect === "COUNTER" || move.effect === "MIRROR_COAT") {
    const by = move.effect === "COUNTER" ? volatile.physicalBy : volatile.specialBy;
    if (!valid(by) || sideOf(by) === sideOf(side)) return null;
    const followMe = core.state.sides[sideOf(by)].followMe ?? null;
    return valid(followMe) ? followMe : by;
  }
  const mt = volatile.multiturn;
  if (move.effect === "BIDE" && mt && mt.bide === 1 && valid(mt.bideTarget)) return mt.bideTarget;
  return null;
}

/** GetMoveTarget(move, NO_TARGET_OVERRIDE): DEPENDS, BOTH, FOES_AND_ALLY e OPPONENTS_FIELD miram a posição da esquerda do outro lado (ou a da direita, se ela estiver vazia). */
export function getMoveTarget(core: BattleCore, side: BattlerId, move: MoveData): BattlerId {
  const foeSide = sideOf(opposite(side));
  const followMe = core.state.sides[foeSide].followMe ?? null;
  const foes = core.foesOf(side);
  switch (move.target) {
    case "SELECTED": {
      if (followMe && core.hp(followMe) > 0) return followMe;
      if (foes.length === 0) return opposite(side);
      let target: BattlerId;
      do target = core.battlers()[core.random() % core.battlers().length]!;
      while (target === side || sideOf(target) === sideOf(side));
      if (move.type === "electric" && foes.some((foe) => core.combatant(foe).ability === "lightning-rod") && core.combatant(target).ability !== "lightning-rod") {
        target = partnerOf(target);
      }
      return target;
    }
    case "RANDOM": {
      if (followMe && core.hp(followMe) > 0) return followMe;
      const pick = core.random() & 1 ? partnerOf(opposite(side)) : opposite(side);
      return core.isPresent(pick) ? pick : partnerOf(pick);
    }
    case "USER":
      return side;
    default: {
      const left: BattlerId = sideOf(side) === "player" ? "foe" : "player";
      return core.isPresent(left) ? left : partnerOf(left);
    }
  }
}

/** HandleAction_UseMove, "choose target": Follow Me, Lightning Rod, golpes aleatórios e posição vazia. */
export function chooseTarget(core: BattleCore, side: BattlerId, move: MoveData, chosen: BattlerId | null): { target: BattlerId; lightningRod: boolean } {
  const moveTarget = chosen && move.target === "SELECTED" ? chosen : getMoveTarget(core, side, move);
  const foeSide = sideOf(opposite(side));
  const followMe = core.state.sides[foeSide].followMe ?? null;
  const randomFoe = () => {
    const pick = core.random() & 1 ? partnerOf(opposite(side)) : opposite(side);
    return !core.isPresent(pick) ? partnerOf(pick) : pick;
  };
  const absentFix = (target: BattlerId): BattlerId => {
    if (core.isPresent(target)) return target;
    if (sideOf(target) !== sideOf(side)) return partnerOf(target);
    const front = opposite(side);
    return core.isPresent(front) ? front : partnerOf(front);
  };
  if (followMe && move.target === "SELECTED" && sideOf(followMe) !== sideOf(side) && core.hp(followMe) > 0) {
    return { target: followMe, lightningRod: false };
  }
  if (!followMe && (move.power !== 0 || move.target !== "USER") && move.type === "electric" && (!core.isPresent(moveTarget) || core.combatant(moveTarget).ability !== "lightning-rod")) {
    const order = core.turnOrder.length ? core.turnOrder : core.battlers();
    const rod = order.find(
      (battler) => sideOf(battler) !== sideOf(side) && battler !== moveTarget && core.isPresent(battler) && core.combatant(battler).ability === "lightning-rod",
    );
    if (rod) return { target: rod, lightningRod: true };
    if (move.target === "RANDOM") return { target: randomFoe(), lightningRod: false };
    return { target: absentFix(moveTarget), lightningRod: false };
  }
  if (move.target === "RANDOM") return { target: randomFoe(), lightningRod: false };
  return { target: absentFix(moveTarget), lightningRod: false };
}

function moveEnd(core: BattleCore, ctx: MoveContext): void {
  rageMoveEnd(core, ctx);
  const defender = ctx.defender;
  const target = core.combatant(defender);
  if (
    target.instance.status === "freeze" &&
    target.hp !== 0 &&
    ctx.targetDamaged &&
    !ctx.noEffect &&
    ctx.moveType === "fire"
  ) {
    core.cureStatus(defender);
    core.message("defrosted", { side: defender });
  }

  moveEndAbilities(core, ctx);
  moveEndItemEffects(core);

  if (ctx.damage) {
    const user = core.combatant(ctx.attacker);
    if (
      user.hold.effect === "FLINCH" &&
      !ctx.noEffect &&
      ctx.targetDamaged &&
      core.random() % 100 < user.hold.param &&
      ctx.move.flags.includes("KINGS_ROCK_AFFECTED") &&
      core.hp(defender) > 0
    ) {
      core.setMoveEffect({ type: "flinch" }, { attacker: ctx.attacker, target: defender, primary: false, certain: false, affectsUser: false });
    } else if (
      user.hold.effect === "SHELL_BELL" &&
      !ctx.noEffect &&
      ctx.hpDealt > 0 &&
      user.hp !== user.maxHp &&
      user.hp !== 0
    ) {
      core.emit({ type: "held-item", side: ctx.attacker, item: user.instance.heldItem ?? "shell-bell", message: "restored-hp-a-little" });
      core.heal(ctx.attacker, Math.max(Math.trunc(ctx.hpDealt / user.hold.param), 1), "item", true);
    }
  }
}

export function statusBerry(core: BattleCore, side: BattlerId): boolean {
  const mon = core.combatant(side);
  if (mon.hp === 0 || !mon.hold.effect) return false;
  const check = STATUS_BERRIES[mon.hold.effect];
  if (!check || !check(core, side)) return false;
  const item = mon.instance.heldItem!;
  const effect = mon.hold.effect;
  const confused = (effect === "CURE_CONFUSION" || effect === "CURE_STATUS") && core.state.volatile[side].confusion > 0;
  core.emit({ type: "held-item", side, item, ...berryCureMessage(effect, mon.instance.status, confused, true) });
  if (confused) {
    core.state.volatile[side].confusion = 0;
    core.emit({ type: "confusion-ended", side, quiet: true });
  }
  if (effect !== "CURE_CONFUSION") core.cureStatus(side, true);
  consumeHeldItem(core.state, side);
  return true;
}

export function endTurnItems(core: BattleCore, side: BattlerId, moveTurn: boolean): void {
  heldItemEffects(core, side, moveTurn);
}

export function endTurnAbility(core: BattleCore, side: BattlerId): void {
  const mon = core.combatant(side);
  if (mon.hp === 0) return;
  switch (mon.ability) {
    case "rain-dish":
      if (core.weather() === "rain" && mon.maxHp > mon.hp) {
        core.emit({ type: "ability", side, ability: "rain-dish", message: "restored-hp-a-little" });
        core.heal(side, Math.max(Math.trunc(mon.maxHp / 16), 1), "ability", true);
      }
      return;
    case "shed-skin":
      if (mon.instance.status && core.random() % 3 === 0) {
        core.emit({ type: "ability", side, ability: "shed-skin", message: "cured-problem", status: mon.instance.status });
        core.cureStatus(side, true);
      }
      return;
    case "speed-boost":
      if (mon.volatile.stages.speed < 6 && mon.volatile.firstTurn !== 2) {
        core.emit({ type: "ability", side, ability: "speed-boost", message: "raised-speed" });
        core.changeStat(side, "speed", 1, { certain: true, byOpponent: false, quiet: true });
      }
      return;
    case "truant":
      mon.volatile.truant = !mon.volatile.truant;
      return;
  }
}

/** Cmd_weatherdamage: o lado do Fantasma sem Silph Scope não sofre, nem quem está em Dig ou Dive (STATUS3_UNDERGROUND/UNDERWATER). */
export function weatherDamage(core: BattleCore, side: BattlerId): void {
  const weather = core.weather();
  const mon = core.combatant(side);
  if (mon.hp === 0 || !weather) return;
  if (hiddenGhost(core) && sideOf(side) === "foe") return;
  const position = mon.volatile.multiturn?.semiInvulnerable;
  const hidden = position === "underground" || position === "underwater";
  let damage = 0;
  if (weather === "sandstorm") {
    const immune = mon.types.some((type) => type === "rock" || type === "steel" || type === "ground") || mon.ability === "sand-veil" || hidden;
    if (!immune) damage = Math.max(Math.trunc(mon.maxHp / 16), 1);
  } else if (weather === "hail") {
    if (!hasType(mon, "ice") && !hidden) damage = Math.max(Math.trunc(mon.maxHp / 16), 1);
  }
  if (damage === 0) return;
  core.message(weather === "sandstorm" ? "buffeted-by-sandstorm" : "pelted-by-hail", { side });
  core.damage(side, damage, "weather");
  core.checkFaint(side);
}
