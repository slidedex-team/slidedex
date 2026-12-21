import { afterActionEffects } from "./abilities.js";
import { endTurnAbility, endTurnItems, weatherDamage } from "./actions.js";
import type { BattleCore } from "./core.js";
import { endTurnIngrain, endTurnLate, endTurnNightmare, fieldEndTurn } from "./effects/multiturn.js";
import type { BattlerId } from "./types.js";

const SIDE_TIMERS = [
  ["reflect", "reflect-end"],
  ["lightScreen", "light-screen-end"],
  ["mist", "mist-end"],
  ["safeguard", "safeguard-end"],
] as const;

/** DoFieldEndTurnEffects + DoBattlerEndTurnEffects, na ordem de ação do turno. */
export function runEndTurn(core: BattleCore, order: readonly BattlerId[]): void {
  const state = core.state;
  for (const side of core.battlers()) {
    state.volatile[side].protected = false;
    state.volatile[side].endured = false;
  }

  for (const [timer, message] of SIDE_TIMERS) {
    for (const side of ["player", "foe"] as const) {
      const sideState = state.sides[side];
      if (sideState[timer] > 0 && --sideState[timer] === 0) core.message(message, { side });
    }
  }

  fieldEndTurn(core, order);

  const weather = state.weather;
  if (weather) {
    const ends = !weather.permanent && --weather.turns === 0;
    if (ends) {
      state.weather = null;
      core.emit({ type: "weather", weather: weather.kind, state: "end" });
    } else {
      core.emit({ type: "weather", weather: weather.kind, state: "continue" });
      if (weather.kind === "sandstorm" || weather.kind === "hail") {
        for (const side of order) if (core.isPresent(side)) weatherDamage(core, side);
      }
    }
  }

  for (const side of order) if (core.isPresent(side)) battlerEndTurn(core, side);
  afterActionEffects(core);
}

function battlerEndTurn(core: BattleCore, side: BattlerId): void {
  const alive = () => !core.isFainted(side);
  const volatile = core.state.volatile[side];
  if (!alive()) return;

  endTurnIngrain(core, side);
  endTurnAbility(core, side);
  if (alive()) endTurnItems(core, side, false);

  const seeder = volatile.seededBy;
  if (seeder && alive() && core.isPresent(seeder) && !core.isFainted(seeder)) {
    const mon = core.combatant(side);
    const amount = Math.max(Math.trunc(mon.maxHp / 8), 1);
    // gLeechSeedStringIds: com Liquid Ooze sai só o B_MSG_LEECH_SEED_OOZE
    const ooze = mon.ability === "liquid-ooze";
    core.damage(side, amount, "leech-seed", { quiet: ooze });
    if (ooze) {
      core.emit({ type: "ability", side, ability: "liquid-ooze", message: "sucked-up-ooze" });
      core.damage(seeder, amount, "leech-seed");
      core.checkFaint(seeder);
    } else {
      core.heal(seeder, amount, "leech-seed");
    }
    core.checkFaint(side);
  }

  const status = core.instance(side).status;
  if (alive() && (status === "poison" || status === "burn")) {
    const mon = core.combatant(side);
    core.emit({ type: "status-tick", side, status });
    core.damage(side, Math.max(Math.trunc(mon.maxHp / 8), 1), "status");
    core.checkFaint(side);
  }
  if (alive() && status === "toxic") {
    const mon = core.combatant(side);
    if (volatile.toxicCounter < 15) volatile.toxicCounter++;
    core.emit({ type: "status-tick", side, status });
    core.damage(side, Math.max(Math.trunc(mon.maxHp / 16), 1) * volatile.toxicCounter, "status");
    core.checkFaint(side);
  }

  if (alive()) endTurnNightmare(core, side);

  if (alive() && volatile.cursed) {
    core.message("curse-damage", { side });
    core.damage(side, Math.max(Math.trunc(core.combatant(side).maxHp / 4), 1), "other");
    core.checkFaint(side);
  }

  if (alive() && volatile.wrap) {
    const wrap = volatile.wrap;
    wrap.turns--;
    if (wrap.turns > 0) {
      core.message("wrap-damage", { side, move: wrap.move });
      core.damage(side, Math.max(Math.trunc(core.combatant(side).maxHp / 16), 1), "other");
      core.checkFaint(side);
    } else {
      volatile.wrap = null;
      core.message("wrap-end", { side, move: wrap.move });
    }
  }

  if (alive()) endTurnLate(core, side);
  if (alive()) endTurnItems(core, side, true);
}
