import type { MoveData } from "../gamedata.js";
import { obedienceLevel } from "../trade/trade.js";
import { battleMoves } from "./battlemon.js";
import type { BattleCore } from "./core.js";
import { isMoveUsable } from "./effects/multiturn.js";
import { uproarActive } from "./effects/multiturn-state.js";
import { isTraded } from "./experience.js";
import { choiceLockedMove } from "./held-items.js";
import { isTrainerState, sideOf } from "./state.js";
import type { BattlerId } from "./types.js";

/** gInobedientStringIds: B_MSG_LOAFING, B_MSG_WONT_OBEY, B_MSG_TURNED_AWAY, B_MSG_PRETEND_NOT_NOTICE */
const LOAF_MESSAGES = ["loafing-around", "wont-obey", "turned-away", "pretended-not-to-notice"] as const;

export type Disobedience = { kind: "obeys" } | { kind: "canceled"; hitsItself?: boolean } | { kind: "random-move"; slot: number };

const OBEYS: Disobedience = { kind: "obeys" };

/**
 * IsMonDisobedient (pokefirered src/battle_util.c), chamado em Cmd_attackcanceler depois da checagem de PP e fora de
 * golpes de vários turnos. Só o Pokémon do jogador que veio de outro treinador (IsOtherTrainer) pode desobedecer:
 * obedece até o nível 10 sem insígnias, 30 com a 2ª, 50 com a 4ª, 70 com a 6ª e sempre com a 8ª. Acima disso:
 * - dormindo e usando Snore/Sleep Talk: ignora as ordens;
 * - às vezes usa outro golpe que pode ser usado ("ignorou as ordens!") ou, sem nenhum, enrola;
 * - às vezes tira uma soneca (sem status, sem Vital Spirit/Insomnia e sem Uproar em campo);
 * - às vezes se fere (Pound de poder 40 contra si mesmo, como na confusão);
 * - senão, enrola com uma das quatro mensagens.
 * Batalhas sem playerBadges (estados antigos, contra outros jogadores) não checam nada.
 */
/** Insígnias do jogador guardadas na batalha (campanha); ausente em batalhas entre jogadores. */
export function playerBadgesOf(core: BattleCore): boolean[] | undefined {
  const state = core.state;
  return (isTrainerState(state) ? state.npc : state)?.playerBadges;
}

/** ShouldGetStatBadgeBoost (pokemon.c:2382): no dano, as insígnias não valem contra o treinador do e-Reader nem contra o dono de uma Secret Base (a de Speed vale). */
export function damageBadgesOf(core: BattleCore): boolean[] | undefined {
  const state = core.state;
  return isTrainerState(state) && (state.npc?.eReader || state.npc?.secretBase) ? undefined : playerBadgesOf(core);
}

export function disobedience(core: BattleCore, side: BattlerId, move: MoveData, slot: number | null): Disobedience {
  const state = core.state;
  const player = isTrainerState(state) ? state.npc : state;
  if (!player?.playerBadges || sideOf(side) !== "player") return OBEYS;
  // IsMonDisobedient (pokeemerald battle_util.c:3922): o Pokémon do parceiro sempre obedece
  if (side === "player2" && isTrainerState(state) && state.npc?.partner !== undefined) return OBEYS;
  const instance = core.instance(side);
  if (!isTraded(instance, player.playerOtId)) return OBEYS;
  const level = obedienceLevel(player.playerBadges);
  if (level === null || instance.level <= level) return OBEYS;
  let calc = ((instance.level + level) * (core.random() & 255)) >> 8;
  if (calc < level) return OBEYS;

  const multiturn = state.volatile[side].multiturn;
  if (move.name === "rage" && multiturn) multiturn.rage = false;
  if (instance.status === "sleep" && (move.name === "snore" || move.name === "sleep-talk")) {
    core.message("ignored-orders-asleep", { side });
    return { kind: "canceled" };
  }

  calc = ((instance.level + level) * (core.random() & 255)) >> 8;
  if (calc < level && move.name !== "focus-punch") {
    // CheckMoveLimitations com o golpe atual já marcado como inutilizável
    const usable = [0, 1, 2, 3].map((index) => {
      if (index === slot) return false;
      if (!isMoveUsable(core, side, index)) return false;
      const entry = battleMoves(core.data, state, side)[index];
      return !entry || choiceLockedMove(core, side, entry.move) === null;
    });
    if (!usable.some(Boolean)) {
      core.message(LOAF_MESSAGES[core.random() & 3]!, { side });
      return { kind: "canceled" };
    }
    let picked: number;
    do picked = core.random() & 3;
    while (!usable[picked]);
    core.message("ignored-orders", { side });
    return { kind: "random-move", slot: picked };
  }

  const gap = instance.level - level;
  calc = core.random() & 255;
  const ability = core.combatant(side).ability;
  if (calc < gap && !instance.status && ability !== "vital-spirit" && ability !== "insomnia" && !uproarActive(state)) {
    core.message("began-to-nap", { side });
    core.setStatus(side, "sleep");
    return { kind: "canceled" };
  }
  calc -= gap;
  if (calc < gap) {
    core.message("wont-obey", { side });
    return { kind: "canceled", hitsItself: true };
  }
  core.message(LOAF_MESSAGES[core.random() & 3]!, { side });
  return { kind: "canceled" };
}
