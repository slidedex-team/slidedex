import { battleMoves } from "./battlemon.js";
import type { BattleCore } from "./core.js";
import { applyTypeCalc, calculateBaseDamage } from "./damage.js";
import { requireMove, STRUGGLE } from "./data.js";
import { chargeMultiplier, typeChartFor } from "./effects/multiturn-state.js";
import { damageBadgesOf } from "./obedience.js";
import { isTrainerState, sideOf, type AnyBattleState } from "./state.js";
import type { BattlerId, FieldEvent } from "./types.js";

/** gBattleResults do Emerald: o que a TV, a Gabby e o Ty contam da batalha. */
export interface BattleResults {
  /** lastOpponentSpecies: o selvagem, ou o último Pokémon do oponente que desmaiou. */
  foe: number;
  /** lastUsedMovePlayer */
  move?: string;
  damaged: boolean;
  faints: number;
  heals: number;
  /** catchAttempts, sem a Master Ball. */
  balls: number;
  master?: true;
  /** gLastUsedItem quando ele foi uma Poké Ball. */
  ball?: string;
  /** GAME_STAT_USED_SPLASH e GAME_STAT_USED_STRUGGLE */
  splashes?: number;
  struggles?: number;
  /** pokeblockThrows */
  pokeblocks?: number;
  /** TryPutBattleSeminarOnAir: o primeiro golpe mal escolhido da batalha e o que teria tirado mais. */
  seminar?: BattleSeminar;
}

export interface BattleSeminar {
  foeSpecies: number;
  species: number;
  move: string;
  others: string[];
  better: string;
}

/** Só o Emerald guarda isso, e as batalhas de link não vão para a TV. */
export function resultsOf(state: AnyBattleState): BattleResults | undefined {
  if (state.versionGroup !== "emerald" || (isTrainerState(state) && !state.npc)) return undefined;
  return (state.results ??= { foe: isTrainerState(state) ? 0 : state.wild.species, damaged: false, faints: 0, heals: 0, balls: 0 });
}

/** O que o jogo da campanha recebe no fim da batalha; sem nada quando ela não conta para a TV. */
export interface BattleReport extends BattleResults {
  /** playerMon1Species e playerMon2Species (0 na batalha simples): quem estava em campo do lado do jogador quando ela acabou. */
  mons: [number, number];
  /** battleTurnCounter */
  turns: number;
  /** shinyWildMon */
  shiny?: true;
  /** A primeira batalha e as da Safari Zone não vão para a TV. */
  offAir?: true;
}

export function battleReport(state: AnyBattleState): BattleReport | undefined {
  const { results } = state;
  if (!results) return undefined;
  const wild = isTrainerState(state) ? undefined : state;
  return {
    ...results,
    mons: lastBattlers(state),
    turns: Math.min(255, state.turn),
    ...(wild?.wild.shiny ? { shiny: true as const } : {}),
    ...(wild?.safari || wild?.firstBattle ? { offAir: true as const } : {}),
  };
}

function lastBattlers(state: AnyBattleState): [number, number] {
  if (!isTrainerState(state)) return [state.party[state.active]?.species ?? 0, 0];
  const species = (battler: "player" | "player2") => {
    const position = state.positions[battler];
    return (position && state.trainers[position.trainer]?.party[position.partyIndex]?.species) ?? 0;
  };
  return state.format === "single" ? [species("player"), 0] : [species("player"), species("player2")];
}

export function noteEvent(core: BattleCore, event: FieldEvent): void {
  const results = resultsOf(core.state);
  if (!results) return;
  switch (event.type) {
    case "move-used":
      if (sideOf(event.side) !== "player") return;
      if (event.move === "splash") results.splashes = (results.splashes ?? 0) + 1;
      else if (event.move === STRUGGLE) results.struggles = (results.struggles ?? 0) + 1;
      return;
    case "damage":
      // Cmd_healthbarupdate: o dano que o Substitute segura não conta
      if (sideOf(event.side) === "player" && event.amount > 0) results.damaged = true;
      return;
    case "faint":
      if (sideOf(event.side) === "player") results.faints = Math.min(255, results.faints + 1);
      else results.foe = core.instance(event.side).species;
      return;
    case "ball-thrown":
      results.ball = event.ball;
      if (event.ball === "master-ball") results.master = true;
      else if (event.ball !== "safari-ball") results.balls++;
      return;
  }
}

const VARIABLE_DAMAGE = new Set([
  "counter", "fissure", "bide", "mirror-coat", "horn-drill", "flail", "reversal", "hidden-power", "sheer-cold", "focus-punch", "eruption",
  "water-spout", "dream-eater", "weather-ball", "snore", "pain-split", "guillotine", "frustration", "return", "endeavor", "present", "revenge",
]);

/** TrySetBattleSeminarShow: o golpe foi pouco eficaz ou não afetou, e outro do mesmo Pokémon teria tirado mais. */
export function noteSeminar(core: BattleCore, attacker: BattlerId, defender: BattlerId, used: string): void {
  const results = resultsOf(core.state);
  if (!results || results.seminar || core.isDouble || sideOf(attacker) !== "player") return;
  const { volatile } = core.state;
  if (volatile[attacker].stages.accuracy < 0 || volatile[defender].stages.evasion > 0 || used === "hidden-power" || used === "weather-ball") return;
  const moves = battleMoves(core.data, core.state, attacker).map((slot) => requireMove(core.data, slot.move));
  const cursor = core.state.chosenSlots?.[attacker] ?? 0;
  const chosen = moves[cursor];
  if (!chosen?.power || VARIABLE_DAMAGE.has(chosen.name)) return;
  const user = core.combatant(attacker);
  const foe = core.combatant(defender);
  const playerBadges = damageBadgesOf(core);
  const damages = moves.map((move) => {
    if (!move.power || VARIABLE_DAMAGE.has(move.name)) return 0;
    if (move.name === "psywave") return Math.trunc(user.instance.level / 2);
    const base = calculateBaseDamage({
      ...(playerBadges ? { playerBadges } : {}),
      attacker: user,
      defender: foe,
      power: move.name === "magnitude" ? 10 : move.power,
      type: move.type,
      critical: false,
      defenderSide: core.state.sides[sideOf(defender)],
      weather: core.weather(false),
      explosion: move.effect === "EXPLOSION",
      solarBeam: move.name === "solar-beam",
      plusOnField: core.abilityOnField("plus", false),
      minusOnField: core.abilityOnField("minus", false),
    });
    const typed = applyTypeCalc(typeChartFor(core, defender), base * chargeMultiplier(core, attacker, move), user, foe, move.type, move.power);
    return typed.damage === 0 && !typed.noEffect && !typed.wonderGuard ? 1 : typed.damage;
  });
  if (!damages.some((damage, slot) => slot !== cursor && damage > damages[cursor]!)) return;
  let best = cursor === 0 ? 1 : 0;
  for (const [slot, damage] of damages.entries()) if (slot !== cursor && damage > damages[best]!) best = slot;
  results.seminar = {
    foeSpecies: core.instance(defender).species,
    species: core.instance(attacker).species,
    move: chosen.name,
    others: moves.filter((_, slot) => slot !== cursor).map((move) => move.name),
    better: moves[best]!.name,
  };
}
