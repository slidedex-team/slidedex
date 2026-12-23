import type { BattlerId } from "../types.js";
import { aiConstant, moveNameById, type AiDialect } from "./constants.js";
import { AI_CHOICE_FLEE, AI_CHOICE_WATCH, AiScriptRunner } from "./script.js";
import { BATTLER_INDEX, MOVE_TARGET_FLAGS, type AiWorld } from "./view.js";

export { AiWorld, BATTLER_INDEX, BATTLER_AT } from "./view.js";
export { aiTrySwitchOrUseItem, getMostSuitableMonToSwitchInto, opponentChoosePokemon, type AiAction, type AiItemType } from "./switch-items.js";
export { aiDialectOf, aiFlagsValue, type AiDialect, type AiFlagName } from "./constants.js";

/** Resultado de OpponentHandleChooseMove. */
export type AiMoveChoice =
  | { kind: "move"; slot: number; move: string; target: BattlerId }
  | { kind: "flee" }
  | { kind: "watch" };

/** gTrainers[].aiFlags do turno: o Emerald liga AI_SCRIPT_DOUBLE_BATTLE na dupla (BattleAI_SetupAIData); o FRLG não. */
export function turnAiFlags(dialect: AiDialect, aiFlags: number, double: boolean): number {
  if (dialect === "emerald" && double) return (aiFlags | aiConstant(dialect, "AI_SCRIPT_DOUBLE_BATTLE")) >>> 0;
  return aiFlags >>> 0;
}

/**
 * OpponentHandleChooseMove (battle_controller_opponent.c) com BattleAI_SetupAIData + BattleAI_ChooseMoveOrAction
 * (battle_ai_script_commands.c). Devolve também o gCurrentMove que sobra: o Emerald o restaura, o FRLG não.
 */
export function aiChooseMove(world: AiWorld, battler: BattlerId, currentMove: number, defaultScoreMoves = 0b1111): { choice: AiMoveChoice; currentMove: number } {
  const ai = BATTLER_INDEX[battler];
  const dialect = world.dialect;
  const flags = turnAiFlags(dialect, world.npc.aiFlags, world.isDouble);
  const runner = new AiScriptRunner(world, ai);
  runner.currentMove = currentMove;
  runner.setup(flags, defaultScoreMoves);

  let index: number;
  if (dialect === "emerald" && world.isDouble) {
    const result = chooseMoveOrActionDoubles(world, runner, flags, defaultScoreMoves);
    if (result === AI_CHOICE_FLEE) return { choice: { kind: "flee" }, currentMove };
    if (result === AI_CHOICE_WATCH) return { choice: { kind: "watch" }, currentMove };
    index = result;
  } else {
    // ChooseMoveOrAction_Singles (Emerald) / BattleAI_ChooseMoveOrAction (FRLG, que também cobre a dupla)
    runner.recordLastUsedMoveByTarget();
    runner.runFlags();
    if (runner.fled) return { choice: { kind: "flee" }, currentMove: leftover(dialect, runner, currentMove) };
    if (runner.watched) return { choice: { kind: "watch" }, currentMove: leftover(dialect, runner, currentMove) };
    index = runner.pickBest().index;
  }

  const mon = world.mon(ai);
  const moveId = mon.moves[index] ?? 0;
  const move = moveNameById(moveId);
  if (!move) {
    // actionOrMoveIndex 0xFF (nenhum alvo válido): o decomp leria lixo; aqui usa o primeiro golpe.
    index = 0;
  }
  let target = runner.target;
  const targetFlags = world.moveTarget(mon.moves[index] ?? 0);
  if (targetFlags & (MOVE_TARGET_FLAGS.USER_OR_SELECTED! | MOVE_TARGET_FLAGS.USER!)) target = ai;
  if (targetFlags & MOVE_TARGET_FLAGS.BOTH!) {
    target = 0;
    if (world.isAbsent(target)) target = 2;
  }
  const name = moveNameById(mon.moves[index] ?? 0) ?? "struggle";
  return { choice: { kind: "move", slot: index, move: name, target: world.battlerId(target) }, currentMove: leftover(dialect, runner, currentMove) };
}

function leftover(dialect: AiDialect, runner: AiScriptRunner, saved: number): number {
  return dialect === "emerald" ? saved : runner.currentMove;
}

/** ChooseMoveOrAction_Doubles (Emerald): roda os scripts contra cada batalhador e escolhe o alvo com o maior score. */
function chooseMoveOrActionDoubles(world: AiWorld, runner: AiScriptRunner, flags: number, defaultScoreMoves: number): number {
  const ai = runner.ai;
  const bestMovePointsForTarget = [-1, -1, -1, -1];
  const actionOrMoveIndex = [0xff, 0xff, 0xff, 0xff];
  for (let i = 0; i < 4; i++) {
    if (i === ai || world.mon(i).hp === 0) continue;
    runner.setup(flags, defaultScoreMoves);
    runner.target = i;
    if ((i & 1) !== (ai & 1)) runner.recordLastUsedMoveByTarget();
    runner.runFlags();
    if (runner.fled) actionOrMoveIndex[i] = AI_CHOICE_FLEE;
    else if (runner.watched) actionOrMoveIndex[i] = AI_CHOICE_WATCH;
    else {
      const { index, best } = runner.pickBest();
      actionOrMoveIndex[i] = index;
      bestMovePointsForTarget[i] = best;
      // Não usa golpe no parceiro com menos de 100 pontos.
      if (i === (ai ^ 2) && best < 100) bestMovePointsForTarget[i] = -1;
    }
  }
  let mostMovePoints = bestMovePointsForTarget[0]!;
  const targets = [0];
  for (let i = 1; i < 4; i++) {
    const points = bestMovePointsForTarget[i]!;
    if (mostMovePoints === points) targets.push(i);
    if (mostMovePoints < points) {
      mostMovePoints = points;
      targets.length = 0;
      targets.push(i);
    }
  }
  runner.target = targets[world.core.random() % targets.length]!;
  return actionOrMoveIndex[runner.target]!;
}
