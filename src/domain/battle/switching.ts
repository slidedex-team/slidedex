import { switchInEffects, switchOutAbilities } from "./abilities.js";
import { currentHp } from "./combatant.js";
import type { BattleCore } from "./core.js";
import { clearLastTakenMoves, onSwitchIn } from "./effects/copy.js";
import { npcOnSwitchIn } from "./npc-state.js";
import { spikesOnSwitchIn } from "./effects/spikes.js";
import { freshVolatile, isTrainerState, type TrainerBattleState } from "./state.js";
import type { BattlerId } from "./types.js";
import { displayName } from "./view.js";

export interface SwitchOptions {
  /** Troca escolhida (imprime a volta do Pokémon e ativa Natural Cure). */
  voluntary: boolean;
  /** Arrastado por Roar/Whirlwind (STRINGID_PKMNWASDRAGGEDOUT). */
  dragged?: boolean;
  /** A volta do Pokémon já foi dita antes do Pursuit (STRINGID_RETURNMON): agora só o returnatktoball. */
  announced?: boolean;
}

function trainerState(core: BattleCore): TrainerBattleState {
  if (!isTrainerState(core.state)) throw new Error("Troca por posição só existe em batalha entre treinadores.");
  return core.state;
}

/** Pokémon da equipe do dono da posição que estão em campo agora. */
export function activePartyIndexes(state: TrainerBattleState, battler: BattlerId): number[] {
  const owner = state.owners[battler];
  return Object.entries(state.positions)
    .filter(([position, entry]) => entry && state.owners[position as BattlerId] === owner)
    .map(([, entry]) => entry!.partyIndex);
}

/**
 * Troca o Pokémon de uma posição (Cmd_switchindataupdate + SwitchInClearSetData + Cmd_switchineffects).
 * Sem Baton Pass, quem estava preso/mirado por este batalhador é liberado.
 */
export function switchBattler(core: BattleCore, battler: BattlerId, partyIndex: number, options: SwitchOptions): void {
  const state = trainerState(core);
  const owner = state.owners[battler];
  const occupied = state.positions[battler];
  if (options.voluntary && occupied) {
    const out = core.combatant(battler);
    core.emit({ type: "withdraw", side: battler, partyIndex: occupied.partyIndex, name: displayName(core.data, out.instance), ...(options.announced ? { announced: true as const } : {}) });
  }
  if ((options.voluntary || options.dragged) && occupied) switchOutAbilities(core, battler);
  const batonPass = state.batonPass && (state.batonPass.battler ?? "player") === battler;
  for (const other of core.battlers()) {
    if (other === battler) continue;
    const volatile = state.volatile[other];
    if (volatile.wrap?.by === battler) volatile.wrap = null;
    if (volatile.infatuatedWith === battler) volatile.infatuatedWith = null;
    if (batonPass) continue;
    if (volatile.trappedBy === battler) volatile.trappedBy = null;
    const mt = volatile.multiturn;
    if (mt?.lockOnBy === battler) {
      mt.lockOn = 0;
      mt.lockOnBy = null;
    }
  }
  state.positions[battler] = { trainer: owner, partyIndex };
  const previous = state.volatile[battler];
  state.volatile[battler] = freshVolatile();
  onSwitchIn(core, battler, previous);
  core.fainted.delete(battler);
  const instance = core.instance(battler);
  core.emit({ type: "send-out", side: battler, partyIndex, name: displayName(core.data, instance), ...(options.dragged ? { quiet: true as const } : {}) });
  if (options.dragged) core.message("dragged-out", { side: battler });
  npcOnSwitchIn(core, battler);
  spikesOnSwitchIn(core, battler);
  switchInEffects(core, battler, state.started);
}

/** FaintClearSetData: quem estava preso, apaixonado ou enrolado pelo batalhador que desmaiou fica livre. */
export function clearFaintedReferences(core: BattleCore, battler: BattlerId): void {
  clearLastTakenMoves(core, battler);
  for (const other of core.battlers()) {
    if (other === battler) continue;
    const volatile = core.state.volatile[other];
    if (volatile.trappedBy === battler) volatile.trappedBy = null;
    if (volatile.infatuatedWith === battler) volatile.infatuatedWith = null;
    if (volatile.wrap?.by === battler) volatile.wrap = null;
  }
}

/** Cmd_forcerandomswitch em batalha de treinador: falha se o dono não tiver reserva (dupla precisa de 3 vivos, multi de 2). */
export function forceRandomSwitch(core: BattleCore, target: BattlerId): boolean {
  const state = trainerState(core);
  const party = core.party(target);
  const active = activePartyIndexes(state, target);
  const alive = (index: number) => !!party[index] && currentHp(core.data, party[index]!) > 0;
  const valid = party.filter((_, index) => alive(index)).length;
  const minNeeded = state.format === "double" ? 2 : 1;
  if (valid <= minNeeded) return false;
  // Random() % monsCount: PARTY_SIZE na simples/dupla, PARTY_SIZE / 2 na multi (cada treinador tem a sua metade).
  const monsCount = state.format === "multi" ? 3 : 6;
  let index: number;
  do index = core.random() % monsCount;
  while (active.includes(index) || !alive(index));
  switchBattler(core, target, index, { voluntary: false, dragged: true });
  return true;
}
