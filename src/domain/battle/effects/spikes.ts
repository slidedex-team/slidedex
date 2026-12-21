import { hasType, maxHpOf } from "../combatant.js";
import type { BattleCore } from "../core.js";
import { opposite, sideOf } from "../state.js";
import type { BattlerId } from "../types.js";
import { refundPressure } from "./copy.js";
import { registerEffect } from "./registry.js";

export const MAX_SPIKES = 3;

/** Cmd_trysetspikes: até 3 camadas no lado do oponente; a quarta falha sem o PP extra da Pressure (ppNotAffectedByPressure). */
registerEffect("SPIKES", (ctx) => {
  const target = opposite(ctx.attacker);
  const side = ctx.core.state.sides[sideOf(target)];
  if ((side.spikes ?? 0) >= MAX_SPIKES) {
    refundPressure(ctx);
    return ctx.fail();
  }
  side.spikes = (side.spikes ?? 0) + 1;
  ctx.message("spikes-scattered", { side: target });
});

/** Cmd_switchineffects: dano de maxHP / ((5 - camadas) * 2) em quem entra, exceto Flying e Levitate. */
export function spikesOnSwitchIn(core: BattleCore, side: BattlerId): void {
  const layers = core.state.sides[sideOf(side)].spikes ?? 0;
  if (!layers) return;
  const mon = core.combatant(side);
  if (hasType(mon, "flying") || mon.ability === "levitate") return;
  const damage = Math.max(1, Math.floor(maxHpOf(core.data, mon.instance) / ((5 - layers) * 2)));
  core.message("spikes-hurt", { side });
  core.damage(side, damage, "other");
}
