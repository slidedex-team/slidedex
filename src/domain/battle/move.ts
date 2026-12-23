import type { MoveData } from "../gamedata.js";
import type { PokemonType } from "../types.js";
import type { Combatant } from "./combatant.js";
import type { BattleCore, MoveEffect } from "./core.js";
import {
  accuracyThreshold,
  applyRandomFactor,
  applyTypeCalc,
  calculateBaseDamage,
  CRITICAL_HIT_CHANCE,
  critStage,
} from "./damage.js";
import { damageSubstitute, hasSubstitute, recordMoveDamage } from "./battlemon.js";
import { absorbedByAbility } from "./abilities.js";
import { accuracyDefender, afterTargetFainted, chargeMultiplier, semiInvulnerableAccuracy, typeChartFor } from "./effects/multiturn-state.js";
import { frontierOf, isFirstBattle, sideOf } from "./state.js";
import { damageBadgesOf } from "./obedience.js";
import { noteSeminar } from "./results.js";
import type { BattlerId, FieldEvent } from "./types.js";

export interface MoveResultFlags {
  missed: boolean;
  doesntAffect: boolean;
  failed: boolean;
  superEffective: boolean;
  notVeryEffective: boolean;
  endured: boolean;
  hungOn: boolean;
  ohko: boolean;
}

export interface SecondaryOptions {
  affectsUser?: boolean;
  certain?: boolean;
}

function emptyFlags(): MoveResultFlags {
  return {
    missed: false,
    doesntAffect: false,
    failed: false,
    superEffective: false,
    notVeryEffective: false,
    endured: false,
    hungOn: false,
    ohko: false,
  };
}

export class MoveContext {
  /** gBattlerTarget efetivo do script: o próprio usuário em golpes MOVE_TARGET_USER. */
  readonly target: BattlerId;
  /** Batalhador atingido (na simples, sempre o oponente). */
  readonly defender: BattlerId;
  /** Em golpes de vários alvos, o contexto do primeiro alvo (HITMARKER_NO_ATTACKSTRING nos seguintes). */
  readonly first: MoveContext | null;
  /** Interrompe o laço de alvos (falha antes de atingir, turno de carga). */
  endSpread = false;
  /** Último alvo do laço (jumpifnexttargetvalid não salta mais). */
  lastTarget = true;
  flags: MoveResultFlags = emptyFlags();
  moveType: PokemonType;
  power: number;
  damage = 0;
  critical = false;
  hpDealt = 0;
  effectiveness = 1;
  dmgMultiplier = 1;
  focusBanded = false;
  targetDamaged = false;
  protectedTarget = false;
  /** MISS_TYPE = B_MSG_GROUND_MISS: o resultmessage imprime a frase do Levitate no lugar do "não afeta" */
  groundMiss = false;
  absorbed = false;

  constructor(
    readonly core: BattleCore,
    readonly attacker: BattlerId,
    readonly move: MoveData,
    readonly moveSlot: number | null,
    defender?: BattlerId,
    first: MoveContext | null = null,
  ) {
    this.defender = defender ?? core.defaultTarget(attacker);
    this.target = move.target === "USER" ? attacker : this.defender;
    this.first = first;
    this.moveType = move.type;
    this.power = move.power;
  }

  get user(): Combatant {
    return this.core.combatant(this.attacker);
  }

  get foe(): Combatant {
    return this.core.combatant(this.defender);
  }

  get noEffect(): boolean {
    return this.flags.missed || this.flags.doesntAffect || this.flags.failed;
  }

  get isStruggle(): boolean {
    return this.moveSlot === null;
  }

  random(): number {
    return this.core.random();
  }

  emit(event: FieldEvent): void {
    this.core.emit(event);
  }

  message(key: string, params?: Record<string, string | number>): void {
    this.core.message(key, params);
  }

  fail(reason = "failed", target?: BattlerId, ability?: string): void {
    this.flags.failed = true;
    this.emit({ type: "move-failed", side: this.attacker, move: this.move.name, reason, ...(target ? { target } : {}), ...(ability ? { ability } : {}) });
  }

  /** BattleScript_ButItFailed depois de um accuracycheck que marcou MOVE_RESULT_MISSED: o resultmessage imprime a frase do gMissStringIds. */
  failMissed(): void {
    if (this.protectedTarget) this.fail("protected", this.defender);
    else this.fail("missed");
  }

  reportMiss(): void {
    if (this.protectedTarget) {
      this.emit({ type: "move-failed", side: this.attacker, move: this.move.name, reason: "protected", target: this.defender });
      return;
    }
    if (this.flags.doesntAffect) {
      this.reportNoEffect();
      return;
    }
    this.emit({ type: "move-missed", side: this.attacker, move: this.move.name });
  }

  reportNoEffect(): void {
    if (this.absorbed) return;
    this.emit({ type: "effectiveness", side: this.defender, effectiveness: 0, ...(this.groundMiss ? { quiet: true as const } : {}) });
    if (!this.groundMiss) noteSeminar(this.core, this.attacker, this.defender, this.move.name);
  }

  isDefenderProtected(): boolean {
    return this.core.state.volatile[this.defender].protected && this.move.flags.includes("PROTECT_AFFECTED");
  }

  protectCheck(): boolean {
    if (this.isDefenderProtected()) {
      this.flags.missed = true;
      this.protectedTarget = true;
      return false;
    }
    return true;
  }

  accuracyCheck(): boolean {
    if (!this.protectCheck()) return false;
    const sureHit = semiInvulnerableAccuracy(this.core, this.attacker, this.move, this.defender);
    if (sureHit.doubleDamage) this.dmgMultiplier = 2;
    if (sureHit.result === "hit") return this.absorbCheck();
    if (sureHit.result === "miss") {
      this.flags.missed = true;
      return false;
    }
    const weather = this.core.weather();
    if ((weather === "rain" && this.move.effect === "THUNDER") || this.move.effect === "ALWAYS_HIT" || this.move.effect === "VITAL_THROW") {
      return this.absorbCheck();
    }
    const calc = accuracyThreshold({
      move: this.move,
      moveType: this.moveType,
      attacker: this.user,
      defender: accuracyDefender(this.core, this.foe),
      weather,
    });
    if ((this.random() % 100) + 1 > calc) {
      this.flags.missed = true;
      this.checkWonderGuardAndLevitate();
      return false;
    }
    return this.absorbCheck();
  }

  private absorbCheck(): boolean {
    if (!absorbedByAbility(this)) return true;
    this.absorbed = true;
    this.flags.doesntAffect = true;
    return false;
  }

  private checkWonderGuardAndLevitate(): void {
    if (this.isStruggle || !this.move.power) return;
    const foe = this.foe;
    if (foe.ability === "levitate" && this.moveType === "ground") return;
    const result = applyTypeCalc(typeChartFor(this.core, this.defender), 0, { types: [this.moveType, this.moveType] }, foe, this.moveType, this.move.power);
    if (result.noEffect) this.flags.doesntAffect = true;
  }

  critCalc(): void {
    const user = this.user;
    const foe = this.foe;
    if (foe.ability === "battle-armor" || foe.ability === "shell-armor" || isFirstBattle(this.core.state)) {
      this.critical = false;
      return;
    }
    this.critical = this.random() % CRITICAL_HIT_CHANCE[critStage(user, this.move)]! === 0;
  }

  damageCalc(): void {
    this.damage = this.baseDamage(this.user, this.foe, this.power, this.moveType, this.critical) * (this.critical ? 2 : 1) * this.dmgMultiplier * chargeMultiplier(this.core, this.attacker, this.move);
    this.damage = this.helpingHandBoost(this.damage);
  }

  /** Cmd_damagecalc: gProtectStructs.helpingHand multiplica por 15/10. */
  helpingHandBoost(damage: number): number {
    return this.user.volatile.helpingHand ? Math.trunc((damage * 15) / 10) : damage;
  }

  baseDamage(attacker: Combatant, defender: Combatant, power: number, type: PokemonType, critical: boolean): number {
    const playerBadges = damageBadgesOf(this.core);
    return calculateBaseDamage({
      frontier: frontierOf(this.core.state) !== undefined,
      ...(playerBadges ? { playerBadges } : {}),
      attacker,
      defender,
      power,
      type,
      critical,
      defenderSide: attacker.side === defender.side ? null : this.core.state.sides[sideOf(defender.side)],
      doubleBattle: this.core.isDouble,
      defenderSideCount: this.core.aliveOnSide(defender.side),
      hitsBothFoes: this.move.target === "BOTH",
      weather: this.core.weather(false),
      explosion: this.move.effect === "EXPLOSION",
      solarBeam: this.move.name === "solar-beam",
      plusOnField: this.core.abilityOnField("plus", false),
      minusOnField: this.core.abilityOnField("minus", false),
    });
  }

  typeCalc(): void {
    if (this.isStruggle) return;
    const foe = this.foe;
    const result = applyTypeCalc(typeChartFor(this.core, this.defender), this.damage, this.user, foe, this.moveType, this.move.power);
    this.damage = result.damage;
    this.effectiveness = result.effectiveness;
    if (result.levitate) {
      this.flags.missed = true;
      this.flags.doesntAffect = true;
      this.groundMiss = true;
      this.emit({ type: "ability", side: foe.side, ability: "levitate", message: "ground-miss" });
      return;
    }
    if (result.noEffect) {
      this.flags.doesntAffect = true;
      this.flags.superEffective = false;
      this.flags.notVeryEffective = false;
    } else {
      this.flags.superEffective = result.superEffective;
      this.flags.notVeryEffective = result.notVeryEffective;
    }
    if (result.wonderGuard) {
      this.flags.missed = true;
      this.emit({ type: "ability", side: foe.side, ability: "wonder-guard", message: "avoided-damage" });
    }
  }

  clearEffectivenessFlags(): void {
    this.flags.superEffective = false;
    this.flags.notVeryEffective = false;
    if (!this.flags.doesntAffect) this.effectiveness = 1;
  }

  private rollFocusBand(): void {
    const foe = this.foe;
    if (foe.hold.effect === "FOCUS_BAND" && this.random() % 100 < foe.hold.param) this.focusBanded = true;
  }

  private surviveCheck(allowFalseSwipe: boolean): void {
    const foe = this.foe;
    const endured = this.core.state.volatile[foe.side].endured;
    if (
      !hasSubstitute(this.core.state, foe.side) &&
      (endured || this.focusBanded || (allowFalseSwipe && this.move.effect === "FALSE_SWIPE")) &&
      foe.hp <= this.damage
    ) {
      this.damage = foe.hp - 1;
      if (endured) this.flags.endured = true;
      else if (this.focusBanded) this.flags.hungOn = true;
    }
  }

  adjustNormalDamage(): void {
    this.damage = applyRandomFactor(this.damage, this.random());
    this.rollFocusBand();
    this.surviveCheck(true);
  }

  adjustSetDamage(): void {
    this.rollFocusBand();
    this.surviveCheck(true);
  }

  applyDamage(): number {
    if (this.noEffect) {
      this.hpDealt = 0;
      return 0;
    }
    const side = this.defender;
    if (hasSubstitute(this.core.state, side)) {
      this.hpDealt = damageSubstitute(this.core, side, this.damage, this.critical);
      this.resultMessages();
      return this.hpDealt;
    }
    this.hpDealt = this.core.damage(side, this.damage, "move", { effectiveness: this.effectiveness, critical: this.critical });
    if (this.hpDealt > 0 || this.damage > 0) this.targetDamaged = true;
    recordMoveDamage(this.core.state, side, this.attacker, this.hpDealt, this.move.effect === "HIDDEN_POWER" ? this.move.type : this.moveType);
    this.resultMessages();
    return this.hpDealt;
  }

  resultMessages(): void {
    if (this.flags.superEffective || this.flags.notVeryEffective) {
      this.emit({ type: "effectiveness", side: this.defender, effectiveness: this.effectiveness });
    }
    if (this.flags.notVeryEffective && !this.core.isFainted(this.defender)) noteSeminar(this.core, this.attacker, this.defender, this.move.name);
    if (this.flags.endured) this.message("endured-hit", { side: this.defender });
    if (this.flags.hungOn) {
      const item = this.foe.instance.heldItem ?? "focus-band";
      this.emit({ type: "held-item", side: this.defender, item, message: "hung-on" });
    }
    if (this.flags.ohko) this.message("one-hit-ko");
  }

  /** Chance do efeito secundário, dobrada pela Serene Grace. */
  private get secondaryChance(): number {
    return this.user.ability === "serene-grace" ? this.move.effectChance * 2 : this.move.effectChance;
  }

  /** Cmd_seteffectwithchance: sempre gasta um Random(); o FireRed compara com <= (battle_script_commands.c:2789) e o Emerald com <. */
  rollSecondary(): boolean {
    const roll = this.random() % 100;
    const chance = this.secondaryChance;
    return (this.core.state.versionGroup === "emerald" ? roll < chance : roll <= chance) && !this.noEffect;
  }

  setEffectWithChance(effect: MoveEffect | null, options: SecondaryOptions = {}): void {
    if (effect && options.certain && !this.noEffect) {
      this.setMoveEffect(effect, { primary: false, certain: true, affectsUser: options.affectsUser ?? false });
      return;
    }
    if (this.rollSecondary() && effect) {
      this.setMoveEffect(effect, { primary: false, certain: this.secondaryChance >= 100, affectsUser: options.affectsUser ?? false });
    }
  }

  setEffectPrimary(effect: MoveEffect, options: SecondaryOptions = {}): boolean {
    return this.setMoveEffect(effect, { primary: true, certain: false, affectsUser: options.affectsUser ?? false });
  }

  setMoveEffect(effect: MoveEffect, options: { primary: boolean; certain: boolean; affectsUser: boolean }): boolean {
    const outcome = this.core.setMoveEffect(effect, {
      attacker: this.attacker,
      target: this.defender,
      primary: options.primary,
      certain: options.certain,
      affectsUser: options.affectsUser,
      move: this.move.name,
      hpDealt: this.hpDealt,
    });
    if (outcome.doesntAffect) {
      this.flags.doesntAffect = true;
      this.reportNoEffect();
    }
    return outcome.applied;
  }

  tryFaint(side: BattlerId): boolean {
    const already = this.core.fainted.has(side);
    const fainted = this.core.checkFaint(side);
    if (fainted && !already && side === this.defender) afterTargetFainted(this.core, this.attacker, side, this.move.name, this.moveSlot);
    return fainted;
  }

  tryFaintTarget(): boolean {
    return this.tryFaint(this.defender);
  }
}
