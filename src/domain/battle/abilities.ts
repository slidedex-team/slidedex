import type { MoveData } from "../gamedata.js";
import type { MajorStatus } from "../pokemon/types.js";
import type { PokemonType } from "../types.js";
import { lostByJudgment } from "./arena.js";
import { hasSubstitute } from "./battlemon.js";
import { hasType, type Combatant } from "./combatant.js";
import type { BattleCore } from "./core.js";
import { heldItemEffects, moveEndItemEffects, recordChoiceMove, switchInItemEffects } from "./held-items.js";
import type { MoveContext } from "./move.js";
import { MIN_STAT_STAGE, opposite, partnerOf, sideOf, type Weather } from "./state.js";
import type { BattlerId } from "./types.js";
const CASTFORM = 351;
const WEATHER_ABILITIES: Readonly<Record<string, Weather>> = { drizzle: "rain", drought: "sun", "sand-stream": "sandstorm" };
const CASTFORM_FORMS: Readonly<Record<string, { type: PokemonType; form: string }>> = {
  sun: { type: "fire", form: "sunny" },
  rain: { type: "water", form: "rainy" },
  hail: { type: "ice", form: "snowy" },
};
/** sSoundMovesTable (battle_util.c, Emerald). */
export const SOUND_MOVES: ReadonlySet<string> = new Set([
  "growl",
  "roar",
  "sing",
  "supersonic",
  "screech",
  "snore",
  "uproar",
  "metal-sound",
  "grass-whistle",
  "hyper-voice",
]);
const SYNCHRONIZED: ReadonlySet<MajorStatus> = new Set(["poison", "toxic", "paralysis", "burn"]);
const IMMUNITY_CURES: Readonly<Record<string, (mon: Combatant) => "status" | "confusion" | "love" | null>> = {
  immunity: (mon) => (mon.instance.status === "poison" || mon.instance.status === "toxic" ? "status" : null),
  "own-tempo": (mon) => (mon.volatile.confusion > 0 ? "confusion" : null),
  limber: (mon) => (mon.instance.status === "paralysis" ? "status" : null),
  insomnia: (mon) => (mon.instance.status === "sleep" ? "status" : null),
  "vital-spirit": (mon) => (mon.instance.status === "sleep" ? "status" : null),
  "water-veil": (mon) => (mon.instance.status === "burn" ? "status" : null),
  "magma-armor": (mon) => (mon.instance.status === "freeze" ? "status" : null),
  oblivious: (mon) => (mon.volatile.infatuatedWith ? "love" : null),
};

/** CastformDataTypeChange: troca o tipo (e a forma exibida) do Castform conforme o clima. */
export function castformChange(core: BattleCore, side: BattlerId): boolean {
  const mon = core.combatant(side);
  if (mon.species.dex !== CASTFORM || mon.ability !== "forecast" || mon.hp === 0) return false;
  const weather = core.weather();
  let target: { type: PokemonType; form: string | null } | null = null;
  if (!weather) {
    if (!hasType(mon, "normal")) target = { type: "normal", form: null };
  } else {
    if (weather === "sandstorm" && !hasType(mon, "normal")) target = { type: "normal", form: null };
    const form = CASTFORM_FORMS[weather];
    if (form && !hasType(mon, form.type)) target = form;
  }
  if (!target) return false;
  const volatile = mon.volatile;
  volatile.types = target.form ? [target.type, target.type] : null;
  volatile.formOverride = target.form;
  core.message("castform-transformed", { side, form: target.form ?? "normal" });
  return true;
}

/** ABILITYEFFECT_FORECAST / BattleScript_WeatherFormChanges: confere todos os Castform. */
export function forecastCheck(core: BattleCore): boolean {
  let changed = false;
  for (const side of core.battlers()) changed = castformChange(core, side) || changed;
  return changed;
}

/** ABILITYEFFECT_ON_SWITCHIN, parte imediata (clima, Forecast, Cloud Nine/Air Lock). */
function switchInAbilityEffect(core: BattleCore, side: BattlerId): void {
  const state = core.state;
  const mon = core.combatant(side);
  if (mon.hp === 0) return;
  const weather = WEATHER_ABILITIES[mon.ability];
  if (weather) {
    if (state.weather?.kind === weather && state.weather.permanent) return;
    state.weather = { kind: weather, turns: 0, permanent: true };
    core.emit({ type: "ability", side, ability: mon.ability, message: "weather-started" });
    core.emit({ type: "weather", weather, state: "start", quiet: true });
    forecastCheck(core);
    return;
  }
  if (mon.ability === "forecast") {
    castformChange(core, side);
    return;
  }
  if (mon.ability === "cloud-nine" || mon.ability === "air-lock") {
    for (const other of core.battlers()) if (castformChange(core, other)) break;
  }
}

/** AbilityBattleEffects: contra o Fantasma sem identificação Intimidate e Trace não fazem nada. */
export const hiddenGhost = (core: BattleCore) => core.state.kind === undefined && core.state.ghost === "hidden";

/** BattleScript_IntimidateActivates: trygetintimidatetarget percorre todos os oponentes presentes por índice. */
function intimidate(core: BattleCore, side: BattlerId): void {
  const mon = core.combatant(side);
  if (mon.hp === 0 || mon.ability !== "intimidate" || hiddenGhost(core)) return;
  const targets = core.isDouble ? core.foesOf(side) : [opposite(side)];
  if (!core.isDouble && (core.isFainted(targets[0]!) || hasSubstitute(core.state, targets[0]!))) return;
  core.emit({ type: "ability", side, ability: "intimidate" });
  // BattleScript_IntimidateActivationAnimLoop: Substitute, Mist e Ataque já em -6 falham calados; Clear Body, Hyper Cutter
  // e White Smoke imprimem STRINGID_PREVENTEDFROMWORKING; senão a animação e STRINGID_PKMNCUTSATTACKWITH
  for (const target of targets) {
    if (core.isFainted(target) || hasSubstitute(core.state, target)) continue;
    const foe = core.combatant(target);
    if (foe.ability === "clear-body" || foe.ability === "hyper-cutter" || foe.ability === "white-smoke") {
      core.emit({ type: "ability", side: target, ability: foe.ability, message: "prevented-intimidate", target: side });
      continue;
    }
    if (core.state.sides[sideOf(target)].mist > 0 || foe.volatile.stages.attack === MIN_STAT_STAGE) continue;
    core.changeStat(target, "attack", -1, { certain: true, byOpponent: true, notProtectAffected: true, quiet: true });
    core.message("intimidate-cut", { side, target, ability: "intimidate" });
  }
}

/** ABILITYEFFECT_TRACE: na dupla sorteia entre os dois oponentes com habilidade e HP. */
function trace(core: BattleCore, side: BattlerId): void {
  const mon = core.combatant(side);
  if (mon.hp === 0 || mon.ability !== "trace" || hiddenGhost(core)) return;
  const front = opposite(side);
  let source: BattlerId | null = null;
  if (core.isDouble) {
    const left = sideOf(front) === "player" ? "player" : "foe";
    const right = partnerOf(left);
    const valid = (battler: BattlerId) => core.isPresent(battler) && !!core.combatant(battler).ability && core.hp(battler) > 0;
    if (valid(left) && valid(right)) source = core.random() & 1 ? right : left;
    else if (valid(left)) source = left;
    else if (valid(right)) source = right;
  } else {
    const target = core.combatant(front);
    if (target.ability && target.hp !== 0) source = front;
  }
  if (!source) return;
  const target = core.combatant(source);
  mon.volatile.ability = target.ability;
  core.emit({ type: "ability", side, ability: "trace", message: "traced" });
  core.message("traced", { side, target: target.side, ability: target.ability });
}

/** ABILITYEFFECT_SWITCH_IN_WEATHER: a chuva, a tempestade de areia ou a seca do mapa começa junto com a batalha e não passa. */
function fieldWeatherStarts(core: BattleCore): void {
  const weather = core.state.fieldWeather;
  if (!weather) return;
  delete core.state.fieldWeather;
  core.state.weather = { kind: weather, turns: 0, permanent: true };
  core.emit({ type: "weather", weather, state: "field" });
}

/** TryDoEventsBeforeFirstTurn: o clima do mapa, habilidades de entrada por velocidade, Intimidate e Trace por índice, itens por velocidade. */
export function battleStartEffects(core: BattleCore, order: readonly BattlerId[]): void {
  fieldWeatherStarts(core);
  for (const side of order) switchInAbilityEffect(core, side);
  for (const side of core.battlers()) intimidate(core, side);
  for (const side of core.battlers()) trace(core, side);
  for (const side of order) switchInItemEffects(core, side);
}

/** Cmd_switchineffects + HandleFaintedMonActions: entrada no meio da batalha. */
export function switchInEffects(core: BattleCore, side: BattlerId, midBattle: boolean): void {
  const mon = core.combatant(side);
  if (midBattle && mon.ability === "truant") mon.volatile.truant = !lostByJudgment(core, side);
  if (mon.hp === 0) return;
  switchInAbilityEffect(core, side);
  switchInItemEffects(core, side);
  intimidate(core, side);
  trace(core, side);
}

/** Cmd_switchoutabilities: Natural Cure tira o status de quem volta para a bola (troca, Baton Pass, Pursuit, Roar/Whirlwind). */
export function switchOutAbilities(core: BattleCore, side: BattlerId): void {
  const mon = core.combatant(side);
  if (mon.ability !== "natural-cure" || !mon.instance.status) return;
  core.emit({ type: "ability", side, ability: "natural-cure" });
  core.cureStatus(side, true);
}

/** HandleFaintedMonActions caso 6, depois de cada ação e no fim do turno. */
export function afterActionEffects(core: BattleCore): void {
  if (core.isPresent("player")) heldItemEffects(core, "player", true);
  forecastCheck(core);
}

/** ABILITYEFFECT_MOVES_BLOCK (Soundproof). */
export function soundproofBlocks(core: BattleCore, attacker: BattlerId, move: MoveData, target: BattlerId = opposite(attacker)): boolean {
  if (!SOUND_MOVES.has(move.name)) return false;
  if (core.combatant(target).ability !== "soundproof") return false;
  core.emit({ type: "ability", side: target, ability: "soundproof", message: "blocks-move", move: move.name });
  return true;
}

/** ABILITYEFFECT_ABSORBING (Volt Absorb, Water Absorb, Flash Fire), chamado quando o golpe acertaria. */
export function absorbedByAbility(ctx: MoveContext): boolean {
  if (ctx.target === ctx.attacker) return false;
  const side = ctx.defender;
  const foe = ctx.foe;
  const type = ctx.moveType;
  let heals = false;
  switch (foe.ability) {
    case "volt-absorb":
      heals = type === "electric" && ctx.move.power !== 0;
      break;
    case "water-absorb":
      heals = type === "water" && ctx.move.power !== 0;
      break;
    case "flash-fire":
      if (type !== "fire" || foe.instance.status === "freeze") return false;
      if (!foe.volatile.flashFire) {
        foe.volatile.flashFire = true;
        ctx.emit({ type: "ability", side, ability: "flash-fire", message: "fire-power-raised" });
      } else {
        ctx.emit({ type: "ability", side, ability: "flash-fire", message: "made-ineffective", move: ctx.move.name });
      }
      return true;
    default:
      return false;
  }
  if (!heals) return false;
  if (foe.hp === foe.maxHp) {
    ctx.emit({ type: "ability", side, ability: foe.ability, message: "made-useless", move: ctx.move.name });
  } else {
    ctx.emit({ type: "ability", side, ability: foe.ability, message: "restored-hp" });
    ctx.core.heal(side, Math.max(Math.trunc(foe.maxHp / 4), 1), "ability");
  }
  return true;
}

function contactStatus(core: BattleCore, attacker: BattlerId, holder: BattlerId, status: MajorStatus, ability: string): void {
  const outcome = core.setMoveEffect(
    { type: "status", status },
    { attacker, target: holder, primary: false, certain: false, affectsUser: true, fromAbility: true, statusCause: ability },
  );
  if (!outcome.applied) return;
  if (!SYNCHRONIZED.has(status) || core.combatant(attacker).ability !== "synchronize") return;
  core.setMoveEffect(
    { type: "status", status: status === "toxic" ? "poison" : status },
    { attacker, target: holder, primary: true, certain: false, affectsUser: false, fromAbility: true },
  );
}

/** ABILITYEFFECT_ON_DAMAGE: Color Change e habilidades de contato do alvo. */
export function onDamageAbility(core: BattleCore, ctx: MoveContext): void {
  const holderSide = ctx.defender;
  const attackerSide = ctx.attacker;
  if (holderSide === attackerSide) return;
  const holder = core.combatant(holderSide);
  const attacker = core.combatant(attackerSide);
  const contact = ctx.move.flags.includes("MAKES_CONTACT");
  const landed = !ctx.noEffect && attacker.hp !== 0 && ctx.targetDamaged;
  switch (holder.ability) {
    case "color-change":
      if (!ctx.noEffect && !ctx.isStruggle && ctx.move.power !== 0 && ctx.targetDamaged && !hasType(holder, ctx.moveType) && holder.hp !== 0) {
        holder.volatile.types = [ctx.moveType, ctx.moveType];
        core.emit({ type: "ability", side: holderSide, ability: "color-change", message: "type-changed" });
        core.message("type-changed", { side: holderSide, type: ctx.moveType, ability: "color-change" });
      }
      return;
    case "rough-skin":
      if (landed && contact) {
        core.emit({ type: "ability", side: holderSide, ability: "rough-skin", message: "hurt-attacker", target: attackerSide });
        core.damage(attackerSide, Math.max(Math.trunc(attacker.maxHp / 16), 1), "other");
        core.checkFaint(attackerSide);
      }
      return;
    case "effect-spore":
      if (landed && contact && core.random() % 10 === 0) {
        let roll: number;
        do roll = core.random() & 3;
        while (roll === 0);
        contactStatus(core, attackerSide, holderSide, roll === 1 ? "sleep" : roll === 2 ? "poison" : "paralysis", "effect-spore");
      }
      return;
    case "poison-point":
      if (landed && contact && core.random() % 3 === 0) contactStatus(core, attackerSide, holderSide, "poison", "poison-point");
      return;
    case "static":
      if (landed && contact && core.random() % 3 === 0) contactStatus(core, attackerSide, holderSide, "paralysis", "static");
      return;
    case "flame-body":
      if (landed && contact && core.random() % 3 === 0) contactStatus(core, attackerSide, holderSide, "burn", "flame-body");
      return;
    case "cute-charm": {
      if (!landed || !contact || holder.hp === 0 || core.random() % 3 !== 0) return;
      const attackerGender = attacker.instance.gender;
      const holderGender = holder.instance.gender;
      if (
        attacker.ability === "oblivious" ||
        attackerGender === holderGender ||
        attacker.volatile.infatuatedWith ||
        attackerGender === "genderless" ||
        holderGender === "genderless"
      ) {
        return;
      }
      attacker.volatile.infatuatedWith = holderSide;
      core.emit({ type: "ability", side: holderSide, ability: "cute-charm", message: "infatuated", target: attackerSide });
      return;
    }
  }
}

/** ABILITYEFFECT_IMMUNITY: cura status que a habilidade do batalhador impediria. */
export function immunityCure(core: BattleCore): void {
  for (const side of core.battlers()) {
    const mon = core.combatant(side);
    const cure = IMMUNITY_CURES[mon.ability]?.(mon) ?? null;
    if (!cure) continue;
    // BattleScript_AbilityCuredStatus: só STRINGID_PKMNSXCUREDITSYPROBLEM
    core.emit({ type: "ability", side, ability: mon.ability, message: "cured-problem", status: cure === "status" ? mon.instance.status! : cure });
    if (cure === "status") core.cureStatus(side, true);
    else if (cure === "confusion") {
      mon.volatile.confusion = 0;
      core.emit({ type: "confusion-ended", side, quiet: true });
    } else {
      mon.volatile.infatuatedWith = null;
    }
  }
}

const perHitHandled = new WeakSet<MoveContext>();

/** moveendto MOVEEND_NEXT_TARGET depois de cada acerto de golpe multi-hit (contato, imunidades e berries). */
export function perHitMoveEnd(ctx: MoveContext): void {
  perHitHandled.add(ctx);
  onDamageAbility(ctx.core, ctx);
  immunityCure(ctx.core);
  moveEndItemEffects(ctx.core);
}

/** Cmd_moveend: MOVEEND_ON_DAMAGE_ABILITIES, MOVEEND_IMMUNITY_ABILITIES e MOVEEND_CHOICE_MOVE. */
export function moveEndAbilities(core: BattleCore, ctx: MoveContext, options: { skipOnDamage?: boolean } = {}): void {
  if (!options.skipOnDamage && !perHitHandled.has(ctx)) onDamageAbility(core, ctx);
  immunityCure(core);
  recordChoiceMove(core, ctx.attacker, ctx.move.name);
}

/** CANCELER_IN_LOVE. Devolve false quando o Pokémon fica imobilizado pelo amor. */
export function loveCanceler(core: BattleCore, side: BattlerId): boolean {
  const lover = core.state.volatile[side].infatuatedWith ?? null;
  if (!lover) return true;
  core.message("in-love", { side, target: lover });
  if (core.random() & 1) return true;
  core.message("immobilized-by-love", { side });
  return false;
}
