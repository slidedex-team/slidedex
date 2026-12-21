import type { MoveData } from "../../gamedata.js";
import type { TypeMatchup } from "../../types.js";
import { battleMoves, setBattlePp } from "../battlemon.js";
import type { Combatant } from "../combatant.js";
import type { BattleCore } from "../core.js";
import type { BattleDataSource } from "../data.js";
import { battlersOf, opposite, sideOf, type AnyBattleState, type VolatileState } from "../state.js";
import type { BattlerId } from "../types.js";

/** STATUS3_ON_AIR / STATUS3_UNDERGROUND / STATUS3_UNDERWATER. */
export type SemiInvulnerable = "air" | "underground" | "underwater";

/** Estado por batalhador dos golpes de vários turnos e das restrições (status2/status3/gDisableStructs do decomp). */
export interface MultiTurnVolatile {
  /** gLockedMoves + posição do golpe escolhido. */
  lockedMove: string | null;
  lockedSlot: number | null;
  /** STATUS2_MULTIPLETURNS */
  multipleTurns: boolean;
  /** STATUS2_RECHARGE */
  recharge: boolean;
  semiInvulnerable: SemiInvulnerable | null;
  /** STATUS2_LOCK_CONFUSE (Thrash/Petal Dance/Outrage) */
  rampage: number;
  /** STATUS2_UPROAR */
  uproar: number;
  /** STATUS2_BIDE + gBideDmg/gBideTarget */
  bide: number;
  bideDamage: number;
  bideTarget: BattlerId | null;
  bideRelease: boolean;
  bideStoring: boolean;
  rollout: number;
  furyCutter: number;
  /** STATUS2_RAGE */
  rage: boolean;
  disabledMove: string | null;
  disableTimer: number;
  encoredMove: string | null;
  encoredSlot: number;
  encoreTimer: number;
  taunt: number;
  torment: boolean;
  /** STATUS3_IMPRISONED_OTHERS */
  imprison: boolean;
  destinyBond: boolean;
  grudge: boolean;
  /** STATUS3_ALWAYS_HITS neste batalhador, com battlerWithSureHit = lockOnBy. */
  lockOn: number;
  lockOnBy: BattlerId | null;
  foresight: boolean;
  /** STATUS3_CHARGED_UP + chargeTimer */
  charge: number;
  stockpile: number;
  /** perishSongTimer; null sem STATUS3_PERISH_SONG. */
  perishSong: number | null;
  yawn: number;
  nightmare: boolean;
  /** STATUS3_ROOTED */
  rooted: boolean;
  /** gProtectStructs.targetNotAffected da ação atual (usado por WasUnableToUseMove no fim do turno). */
  notAffected: boolean;
}

export interface FutureAttack {
  move: string;
  by: BattlerId;
  turns: number;
  damage: number;
}

export interface WishState {
  turns: number;
  partyIndex: number;
}

/** gWishFutureKnock e o cursor do fim de turno tardio (HandleWishPerishSongOnTurnEnd). */
export interface MultiTurnField {
  futureSight: Partial<Record<BattlerId, FutureAttack | null>>;
  wish: Partial<Record<BattlerId, WishState | null>>;
  endTurnOrder: BattlerId[] | null;
  late: number | null;
}

export type MoveRestriction = "disabled" | "torment" | "taunt" | "imprison" | "encore";

export function freshMultiTurn(): MultiTurnVolatile {
  return {
    lockedMove: null,
    lockedSlot: null,
    multipleTurns: false,
    recharge: false,
    semiInvulnerable: null,
    rampage: 0,
    uproar: 0,
    bide: 0,
    bideDamage: 0,
    bideTarget: null,
    bideRelease: false,
    bideStoring: false,
    rollout: 0,
    furyCutter: 0,
    rage: false,
    disabledMove: null,
    disableTimer: 0,
    encoredMove: null,
    encoredSlot: 0,
    encoreTimer: 0,
    taunt: 0,
    torment: false,
    imprison: false,
    destinyBond: false,
    grudge: false,
    lockOn: 0,
    lockOnBy: null,
    foresight: false,
    charge: 0,
    stockpile: 0,
    perishSong: null,
    yawn: 0,
    nightmare: false,
    rooted: false,
    notAffected: false,
  };
}

export function multiTurn(volatile: VolatileState): MultiTurnVolatile {
  volatile.multiturn ??= freshMultiTurn();
  return volatile.multiturn;
}

export function multiTurnOf(state: AnyBattleState, side: BattlerId): MultiTurnVolatile {
  return multiTurn(state.volatile[side]);
}

export function multiTurnField(state: AnyBattleState): MultiTurnField {
  state.multiturn ??= {
    futureSight: { player: null, foe: null },
    wish: { player: null, foe: null },
    endTurnOrder: null,
    late: null,
  };
  return state.multiturn;
}

/** CancelMultiTurnMoves */
export function cancelMultiTurnMoves(state: AnyBattleState, side: BattlerId): void {
  const mt = multiTurnOf(state, side);
  mt.multipleTurns = false;
  mt.rampage = 0;
  mt.uproar = 0;
  mt.bide = 0;
  mt.semiInvulnerable = null;
  mt.rollout = 0;
  mt.furyCutter = 0;
}

/** STATUS2_MULTIPLETURNS ou STATUS2_RECHARGE: o batalhador não escolhe ação. */
export function lockedMoveOf(state: AnyBattleState, side: BattlerId): { move: string; slot: number | null } | null {
  const mt = state.volatile[side].multiturn;
  if (!mt || !(mt.multipleTurns || mt.recharge) || !mt.lockedMove) return null;
  return { move: mt.lockedMove, slot: mt.lockedSlot };
}

export function uproarActive(state: AnyBattleState): boolean {
  return battlersOf(state).some((side) => (state.volatile[side].multiturn?.uproar ?? 0) > 0);
}

/** UproarWakeUpCheck: alguém em Uproar e o batalhador sem Soundproof. */
export function uproarKeepsAwake(state: AnyBattleState, ability: string): boolean {
  return ability !== "soundproof" && uproarActive(state);
}

/** Cmd_jumpifcantmakeasleep / UproarWakeUpCheck: mensagem de gUproarAwakeStringIds. */
export function uproarSleepBlock(state: AnyBattleState, side: BattlerId, ability: string): { key: string; params: { side: BattlerId } } | null {
  if (ability === "soundproof") return null;
  const maker = battlersOf(state).find((other) => (state.volatile[other].multiturn?.uproar ?? 0) > 0);
  if (!maker) return null;
  return { key: maker === side ? "cant-sleep-uproar" : "uproar-kept-awake", params: { side } };
}

export function isRooted(state: AnyBattleState, side: BattlerId): boolean {
  return state.volatile[side].multiturn?.rooted ?? false;
}

/** GetImprisonedMovesCount */
export function isImprisoned(data: BattleDataSource, state: AnyBattleState, side: BattlerId, move: string): boolean {
  return battlersOf(state).some(
    (foe) => sideOf(foe) !== sideOf(side) && !!state.volatile[foe].multiturn?.imprison && battleMoves(data, state, foe).some((slot) => slot.move === move),
  );
}

/** Restrição de escolha de um golpe (CheckMoveLimitations sem PP e sem Choice Band). */
export function moveRestriction(data: BattleDataSource, state: AnyBattleState, side: BattlerId, slot: number): MoveRestriction | null {
  const moves = battleMoves(data, state, side);
  const move = moves[slot]?.move;
  if (!move) return null;
  const volatile = state.volatile[side];
  const mt = volatile.multiturn;
  if (mt?.encoreTimer && mt.encoredMove && mt.encoredMove !== move) return "encore";
  if (mt?.disabledMove === move) return "disabled";
  if (mt?.torment && volatile.lastMove === move && move !== "struggle") return "torment";
  if (mt?.taunt && (data.move(move)?.power ?? 0) === 0) return "taunt";
  if (isImprisoned(data, state, side, move)) return "imprison";
  return null;
}

export function restrictedSlots(data: BattleDataSource, state: AnyBattleState, side: BattlerId): boolean[] {
  return battleMoves(data, state, side).map((_, slot) => moveRestriction(data, state, side, slot) !== null);
}

/** TrySetCantSelectMoveBattleScript (parte de Disable/Torment/Taunt/Imprison; o último aplicável vence). */
export function selectionBlock(
  data: BattleDataSource,
  state: AnyBattleState,
  side: BattlerId,
  slot: number,
): { key: string; params: Record<string, string | number> } | null {
  const moves = battleMoves(data, state, side);
  const entry = moves[slot];
  if (!entry || entry.pp === 0) return null;
  const move = entry.move;
  const volatile = state.volatile[side];
  const mt = volatile.multiturn;
  let block: { key: string; params: Record<string, string | number> } | null = null;
  if (mt?.disabledMove === move) block = { key: "move-is-disabled", params: { side, move } };
  if (mt?.torment && volatile.lastMove === move && move !== "struggle") block = { key: "cant-use-torment", params: { side, move } };
  if (mt?.taunt && (data.move(move)?.power ?? 0) === 0) block = { key: "cant-use-taunt", params: { side, move } };
  if (isImprisoned(data, state, side, move)) block = { key: "cant-use-sealed", params: { side, move } };
  return block;
}

/** Encore ativo: posição do golpe forçado (só se ainda estiver na posição). */
export function encoredSlotOf(data: BattleDataSource, state: AnyBattleState, side: BattlerId): number | null {
  const mt = state.volatile[side].multiturn;
  if (!mt?.encoredMove) return null;
  return battleMoves(data, state, side)[mt.encoredSlot]?.move === mt.encoredMove ? mt.encoredSlot : null;
}

/** AccuracyCalcHelper: Lock-On e semi-invulnerabilidade; doubleDamage = sDMG_MULTIPLIER 2 do script. */
export function semiInvulnerableAccuracy(
  core: BattleCore,
  attacker: BattlerId,
  move: MoveData,
  target: BattlerId = opposite(attacker),
): { result: "hit" | "miss" | null; doubleDamage: boolean } {
  const mt = core.state.volatile[target].multiturn;
  const position = mt?.semiInvulnerable ?? null;
  let doubleDamage = false;
  let ignore = false;
  if (position === "air") {
    ignore = move.effect === "GUST" || move.effect === "TWISTER" || move.effect === "THUNDER" || move.effect === "SKY_UPPERCUT";
    doubleDamage = move.effect === "GUST" || move.effect === "TWISTER";
  } else if (position === "underground") {
    ignore = move.effect === "EARTHQUAKE" || move.effect === "MAGNITUDE";
    doubleDamage = ignore;
  } else if (position === "underwater") {
    ignore = move.name === "surf" || move.name === "whirlpool";
    doubleDamage = ignore;
  }
  if (mt && mt.lockOn > 0 && mt.lockOnBy === attacker) return { result: "hit", doubleDamage };
  if (position && !ignore) return { result: "miss", doubleDamage: false };
  return { result: null, doubleDamage };
}

export function hasLockOn(state: AnyBattleState, attacker: BattlerId, target: BattlerId = opposite(attacker)): boolean {
  const mt = state.volatile[target].multiturn;
  return !!mt && mt.lockOn > 0 && mt.lockOnBy === attacker;
}

const foresightCharts = new WeakMap<readonly TypeMatchup[], readonly TypeMatchup[]>();

/** Tabela de tipos do typecalc: com Foresight para no marcador TYPE_FORESIGHT. */
export function typeChartFor(core: BattleCore, target: BattlerId): readonly TypeMatchup[] {
  const chart = core.data.typeChart;
  if (!core.state.volatile[target].multiturn?.foresight) return chart;
  let filtered = foresightCharts.get(chart);
  if (!filtered) {
    filtered = chart.filter((entry) => !entry.ignoredByForesight);
    foresightCharts.set(chart, filtered);
  }
  return filtered;
}

/** Com Foresight o accuracycheck ignora a evasão do alvo. */
export function accuracyDefender(core: BattleCore, defender: Combatant): Combatant {
  if (!core.state.volatile[defender.side].multiturn?.foresight) return defender;
  const volatile = { ...defender.volatile, stages: { ...defender.volatile.stages, evasion: 0 } };
  return { ...defender, volatile };
}

/** STATUS3_CHARGED_UP dobra golpes elétricos (pelo tipo base do golpe). */
export function chargeMultiplier(core: BattleCore, attacker: BattlerId, move: MoveData): number {
  return (core.state.volatile[attacker].multiturn?.charge ?? 0) > 0 && move.type === "electric" ? 2 : 1;
}

/** Cmd_datahpupdate: gBideDmg acumula o dano pedido durante as ações (o fim de turno usa HITMARKER_IGNORE_BIDE). */
export function recordBideDamage(state: AnyBattleState, side: BattlerId, amount: number, attacker: BattlerId | null = null): void {
  if (state.progress?.phase !== "actions") return;
  const mt = state.volatile[side].multiturn;
  if (!mt || mt.bide === 0) return;
  mt.bideDamage += Math.max(amount, 0);
  mt.bideTarget = attacker ?? opposite(side);
}

/** SetMoveEffect de sono e congelamento chama CancelMultiTurnMoves. */
export function onMajorStatusSet(state: AnyBattleState, side: BattlerId, status: string): void {
  if (status === "sleep" || status === "freeze") cancelMultiTurnMoves(state, side);
}

/** Tryfaintmon BS_TARGET durante um golpe: Destiny Bond e Grudge, só se o atacante for do outro lado (TrySetDestinyBondToHappen). */
export function afterTargetFainted(core: BattleCore, attacker: BattlerId, target: BattlerId, move: string, slot: number | null): void {
  if (sideOf(attacker) === sideOf(target)) return;
  const mt = core.state.volatile[target].multiturn;
  if (!mt) return;
  if (mt.destinyBond && core.hp(attacker) > 0) {
    mt.destinyBond = false;
    core.message("destiny-bond-took-foe", { side: target, foe: attacker });
    core.damage(attacker, core.hp(attacker), "other");
    core.checkFaint(attacker);
  }
  if (mt.grudge && core.hp(attacker) > 0 && move !== "struggle" && slot !== null) {
    mt.grudge = false;
    const entry = battleMoves(core.data, core.state, attacker)[slot];
    if (entry) {
      setBattlePp(core.state, attacker, slot, 0);
      core.message("grudge-pp-lost", { side: attacker, move: entry.move });
    }
  }
}

