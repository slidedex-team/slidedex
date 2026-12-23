import { abilityId, holdEffectId } from "./ai/constants.js";
import type { BattleCore } from "./core.js";
import { holdEffectOf, type BattleDataSource } from "./data.js";
import { arenaSwitchIn } from "./arena.js";
import { palaceSwitchIn } from "./palace.js";
import { BATTLER_IDS, isTrainerState, partySlot, sideOf, type NpcState, type TrainerBattleState } from "./state.js";
import type { BattlerId, FieldEvent } from "./types.js";

/** Índice do batalhador no decomp (0 jogador esquerda, 1 oponente esquerda, 2 jogador direita, 3 oponente direita). */
export const NPC_BATTLER_INDEX: Record<BattlerId, number> = { player: 0, foe: 1, player2: 2, foe2: 3 };

export function npcStateOf(core: BattleCore): { state: TrainerBattleState; npc: NpcState } | null {
  const state = core.state;
  if (!isTrainerState(state) || !state.npc) return null;
  return { state, npc: state.npc };
}

/** Bits (gBitTable[gBattlerPartyIndexes[i]]) dos batalhadores do jogador presentes. */
function playerBits(core: BattleCore, state: TrainerBattleState): number {
  let bits = 0;
  for (const battler of BATTLER_IDS) {
    if (sideOf(battler) !== "player") continue;
    const position = state.positions[battler];
    if (position && core.isPresent(battler)) bits |= 1 << partySlot(state, battler, position.partyIndex);
  }
  return bits;
}

/** ResetSentPokesToOpponentValue (TryDoEventsBeforeFirstTurn e resetsentmonsvalue). */
export function resetSentPokes(core: BattleCore): void {
  const found = npcStateOf(core);
  if (!found) return;
  const bits = playerBits(core, found.state);
  found.npc.sentPokes = core.isDouble ? [bits, bits] : [bits, 0];
}

/** OpponentSwitchInResetSentPokesToOpponentValue: o flanco do oponente volta a contar só quem está em campo. */
export function opponentResetSentPokes(core: BattleCore, battler: BattlerId): void {
  const found = npcStateOf(core);
  if (!found || sideOf(battler) !== "foe") return;
  const flank = (NPC_BATTLER_INDEX[battler] & 2) >> 1;
  found.npc.sentPokes[flank] = playerBits(core, found.state);
}

/** UpdateSentPokesToOpponentValue (Cmd_switchineffects): quem entra do lado do jogador passa a valer para os flancos. */
export function npcOnSwitchIn(core: BattleCore, battler: BattlerId): void {
  const found = npcStateOf(core);
  if (!found) return;
  if (found.npc.frontier === "palace") palaceSwitchIn(core, found.npc, battler);
  if (found.npc.arena) arenaSwitchIn(core, found.npc.arena);
  if (sideOf(battler) === "foe") {
    opponentResetSentPokes(core, battler);
    return;
  }
  const position = found.state.positions[battler];
  if (!position) return;
  const bit = 1 << partySlot(found.state, battler, position.partyIndex);
  const count = core.isDouble ? 4 : 2;
  for (let i = 1; i < count; i++) found.npc.sentPokes[(i & 2) >> 1] = (found.npc.sentPokes[(i & 2) >> 1]! | bit) >>> 0;
}

/** Índices (partySlot) da equipe do jogador marcados em gSentPokesToOpponent[flanco do derrotado]. */
export function sentPokesFor(npc: NpcState, battler: BattlerId): number[] {
  const bits = npc.sentPokes[(NPC_BATTLER_INDEX[battler] & 2) >> 1] ?? 0;
  const indexes: number[] = [];
  for (let i = 0; i < 6; i++) if (bits & (1 << i)) indexes.push(i);
  return indexes;
}

/**
 * BATTLE_HISTORY a partir dos eventos (aproximação: o decomp chama RecordAbilityBattle / RecordItemEffectBattle em cada
 * ponto que revela a habilidade ou o item; aqui vale qualquer evento "ability" / "held-item").
 * Emerald: por batalhador, e SwitchInClearSetData / FaintClearSetData limpam golpes e habilidade (ClearBattlerMoveHistory,
 * ClearBattlerAbilityHistory). FRLG sem BUGFIX: só o lado do jogador, no índice 0, e nada é limpo (ClearBattlerMoveHistory não é usado).
 */
export function recordAiHistory(npc: NpcState, data: BattleDataSource, event: FieldEvent): void {
  if (!("side" in event) || !event.side) return;
  const index = NPC_BATTLER_INDEX[event.side as BattlerId];
  if (index === undefined) return;
  const emerald = npc.dialect === "emerald";
  const history = npc.history;
  switch (event.type) {
    case "ability": {
      const id = abilityId(event.ability);
      if (emerald) history.abilities[index] = id;
      else if ((index & 1) === 0) history.abilities[0] = id;
      return;
    }
    case "held-item": {
      const effect = holdEffectId(npc.dialect, holdEffectOf(data, event.item).effect);
      if (emerald) history.itemEffects[index] = effect;
      else if ((index & 1) === 0) history.itemEffects[0] = effect;
      return;
    }
    case "send-out":
    case "faint":
      if (!emerald) return;
      for (let i = 0; i < 4; i++) history.usedMoves[index * 8 + i] = 0;
      history.abilities[index] = 0;
      return;
  }
}
