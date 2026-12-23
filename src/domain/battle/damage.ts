import type { MoveData } from "../gamedata.js";
import type { PokemonType, TypeMatchup } from "../types.js";
import { isPhysicalType, isSpecialType, type Combatant } from "./combatant.js";
import { SPECIES } from "./data.js";
import { sideOf, type SideConditions, type Weather } from "./state.js";

export const STAT_STAGE_RATIOS: readonly (readonly [number, number])[] = [
  [10, 40],
  [10, 35],
  [10, 30],
  [10, 25],
  [10, 20],
  [10, 15],
  [10, 10],
  [15, 10],
  [20, 10],
  [25, 10],
  [30, 10],
  [35, 10],
  [40, 10],
];

export const ACCURACY_STAGE_RATIOS: readonly (readonly [number, number])[] = [
  [33, 100],
  [36, 100],
  [43, 100],
  [50, 100],
  [60, 100],
  [75, 100],
  [1, 1],
  [133, 100],
  [166, 100],
  [2, 1],
  [233, 100],
  [133, 50],
  [3, 1],
];

export const CRITICAL_HIT_CHANCE: readonly number[] = [16, 8, 4, 3, 2];

const TYPE_POWER_ITEMS: Record<string, PokemonType> = {
  BUG_POWER: "bug",
  STEEL_POWER: "steel",
  GROUND_POWER: "ground",
  ROCK_POWER: "rock",
  GRASS_POWER: "grass",
  DARK_POWER: "dark",
  FIGHTING_POWER: "fighting",
  ELECTRIC_POWER: "electric",
  WATER_POWER: "water",
  FLYING_POWER: "flying",
  POISON_POWER: "poison",
  ICE_POWER: "ice",
  GHOST_POWER: "ghost",
  PSYCHIC_POWER: "psychic",
  FIRE_POWER: "fire",
  DRAGON_POWER: "dragon",
  NORMAL_POWER: "normal",
};

const PINCH_ABILITIES: Record<string, PokemonType> = {
  overgrow: "grass",
  blaze: "fire",
  torrent: "water",
  swarm: "bug",
};

export function applyStage(value: number, stage: number): number {
  const [numerator, denominator] = STAT_STAGE_RATIOS[stage + 6]!;
  return Math.trunc((value * numerator) / denominator);
}

export interface BaseDamageParams {
  /** Insígnias do jogador (campanha): Boulder +10% de Attack, Soul de Defense e Volcano dos especiais, só do lado dele. */
  playerBadges?: boolean[];
  mudSport?: boolean;
  waterSport?: boolean;
  attacker: Combatant;
  defender: Combatant;
  power: number;
  type: PokemonType;
  critical: boolean;
  defenderSide: SideConditions | null;
  weather: Weather | null;
  explosion: boolean;
  solarBeam: boolean;
  plusOnField: boolean;
  minusOnField: boolean;
  /** BATTLE_TYPE_FRONTIER: o Soul Dew não faz nada. */
  frontier?: boolean;
  /** BATTLE_TYPE_DOUBLE */
  doubleBattle?: boolean;
  /** CountAliveMonsInBattle(BATTLE_ALIVE_DEF_SIDE) */
  defenderSideCount?: number;
  /** gBattleMoves[move].target == MOVE_TARGET_BOTH */
  hitsBothFoes?: boolean;
}

export function calculateBaseDamage(p: BaseDamageParams): number {
  const { attacker, defender, type } = p;
  let power = p.power;
  let attack = attacker.stats.attack;
  let defense = defender.stats.defense;
  let spAttack = attacker.stats.spAttack;
  let spDefense = defender.stats.spDefense;
  const atkHold = attacker.hold;
  const defHold = defender.hold;

  if (attacker.ability === "huge-power" || attacker.ability === "pure-power") attack *= 2;

  // ShouldGetStatBadgeBoost: fora de batalhas link, a insígnia vale para quem está do lado do jogador
  const badge = (index: number, who: Combatant) => Boolean(p.playerBadges?.[index]) && sideOf(who.side) === "player";
  if (badge(0, attacker)) attack = Math.trunc((110 * attack) / 100);
  if (badge(4, defender)) defense = Math.trunc((110 * defense) / 100);
  if (badge(6, attacker)) spAttack = Math.trunc((110 * spAttack) / 100);
  if (badge(6, defender)) spDefense = Math.trunc((110 * spDefense) / 100);

  if (atkHold.effect && TYPE_POWER_ITEMS[atkHold.effect] === type) {
    if (isPhysicalType(type)) attack = Math.trunc((attack * (atkHold.param + 100)) / 100);
    else spAttack = Math.trunc((spAttack * (atkHold.param + 100)) / 100);
  }

  if (atkHold.effect === "CHOICE_BAND") attack = Math.trunc((150 * attack) / 100);
  if (!p.frontier && atkHold.effect === "SOUL_DEW" && isLati(attacker.species.dex)) spAttack = Math.trunc((150 * spAttack) / 100);
  if (!p.frontier && defHold.effect === "SOUL_DEW" && isLati(defender.species.dex)) spDefense = Math.trunc((150 * spDefense) / 100);
  if (atkHold.effect === "DEEP_SEA_TOOTH" && attacker.species.dex === SPECIES.clamperl) spAttack *= 2;
  if (defHold.effect === "DEEP_SEA_SCALE" && defender.species.dex === SPECIES.clamperl) spDefense *= 2;
  if (atkHold.effect === "LIGHT_BALL" && attacker.species.dex === SPECIES.pikachu) spAttack *= 2;
  if (defHold.effect === "METAL_POWDER" && defender.species.dex === SPECIES.ditto) defense *= 2;
  if (atkHold.effect === "THICK_CLUB" && (attacker.species.dex === SPECIES.cubone || attacker.species.dex === SPECIES.marowak)) attack *= 2;

  if (defender.ability === "thick-fat" && (type === "fire" || type === "ice")) spAttack = Math.trunc(spAttack / 2);
  if (attacker.ability === "hustle") attack = Math.trunc((150 * attack) / 100);
  if (attacker.ability === "plus" && p.minusOnField) spAttack = Math.trunc((150 * spAttack) / 100);
  if (attacker.ability === "minus" && p.plusOnField) spAttack = Math.trunc((150 * spAttack) / 100);
  if (attacker.ability === "guts" && attacker.instance.status) attack = Math.trunc((150 * attack) / 100);
  if (defender.ability === "marvel-scale" && defender.instance.status) defense = Math.trunc((150 * defense) / 100);
  const mudSport = p.mudSport ?? (attacker.volatile.mudSport || defender.volatile.mudSport);
  const waterSport = p.waterSport ?? (attacker.volatile.waterSport || defender.volatile.waterSport);
  if (type === "electric" && mudSport) power = Math.trunc(power / 2);
  if (type === "fire" && waterSport) power = Math.trunc(power / 2);
  if (PINCH_ABILITIES[attacker.ability] === type && attacker.hp <= Math.trunc(attacker.maxHp / 3)) {
    power = Math.trunc((150 * power) / 100);
  }

  if (p.explosion) defense = Math.trunc(defense / 2);

  const levelFactor = Math.trunc((2 * attacker.level) / 5) + 2;
  const atkStages = attacker.volatile.stages;
  const defStages = defender.volatile.stages;
  let damage = 0;
  const twoDefenders = (p.doubleBattle ?? false) && p.defenderSideCount === 2;
  const screen = (value: number) => (twoDefenders ? 2 * Math.trunc(value / 3) : Math.trunc(value / 2));

  if (isPhysicalType(type)) {
    damage = p.critical && atkStages.attack <= 0 ? attack : applyStage(attack, atkStages.attack);
    damage *= power;
    damage *= levelFactor;
    const helper = p.critical && defStages.defense >= 0 ? defense : applyStage(defense, defStages.defense);
    damage = Math.trunc(damage / helper);
    damage = Math.trunc(damage / 50);
    if (attacker.instance.status === "burn" && attacker.ability !== "guts") damage = Math.trunc(damage / 2);
    if (p.defenderSide && p.defenderSide.reflect > 0 && !p.critical) damage = screen(damage);
    if (twoDefenders && p.hitsBothFoes) damage = Math.trunc(damage / 2);
    if (damage === 0) damage = 1;
  }

  if (type === "mystery") damage = 0;

  if (isSpecialType(type)) {
    damage = p.critical && atkStages.spAttack <= 0 ? spAttack : applyStage(spAttack, atkStages.spAttack);
    damage *= power;
    damage *= levelFactor;
    const helper = p.critical && defStages.spDefense >= 0 ? spDefense : applyStage(spDefense, defStages.spDefense);
    damage = Math.trunc(damage / helper);
    damage = Math.trunc(damage / 50);
    if (p.defenderSide && p.defenderSide.lightScreen > 0 && !p.critical) damage = screen(damage);
    if (twoDefenders && p.hitsBothFoes) damage = Math.trunc(damage / 2);
    if (p.weather === "rain") {
      if (type === "fire") damage = Math.trunc(damage / 2);
      else if (type === "water") damage = Math.trunc((15 * damage) / 10);
    }
    if ((p.weather === "rain" || p.weather === "sandstorm" || p.weather === "hail") && p.solarBeam) damage = Math.trunc(damage / 2);
    if (p.weather === "sun") {
      if (type === "fire") damage = Math.trunc((15 * damage) / 10);
      else if (type === "water") damage = Math.trunc(damage / 2);
    }
    if (attacker.volatile.flashFire && type === "fire") damage = Math.trunc((15 * damage) / 10);
  }

  return damage + 2;
}

function isLati(dex: number): boolean {
  return dex === SPECIES.latias || dex === SPECIES.latios;
}

export interface TypeCalcResult {
  damage: number;
  effectiveness: number;
  superEffective: boolean;
  notVeryEffective: boolean;
  noEffect: boolean;
  levitate: boolean;
  wonderGuard: boolean;
}

export function applyTypeCalc(
  chart: readonly TypeMatchup[],
  damage: number,
  attacker: Pick<Combatant, "types">,
  defender: Pick<Combatant, "types" | "ability">,
  moveType: PokemonType,
  movePower: number,
): TypeCalcResult {
  const result: TypeCalcResult = {
    damage,
    effectiveness: 1,
    superEffective: false,
    notVeryEffective: false,
    noEffect: false,
    levitate: false,
    wonderGuard: false,
  };
  if (attacker.types[0] === moveType || attacker.types[1] === moveType) {
    result.damage = Math.trunc((result.damage * 15) / 10);
  }
  if (defender.ability === "levitate" && moveType === "ground") {
    result.levitate = true;
    result.noEffect = true;
    result.effectiveness = 0;
    return result;
  }
  const [type1, type2] = defender.types;
  for (const entry of chart) {
    if (entry.attacker !== moveType) continue;
    if (entry.defender === type1) modulate(result, entry.multiplier, movePower);
    if (entry.defender === type2 && type1 !== type2) modulate(result, entry.multiplier, movePower);
  }
  if (
    defender.ability === "wonder-guard" &&
    movePower > 0 &&
    (!result.superEffective || (result.superEffective && result.notVeryEffective))
  ) {
    result.wonderGuard = true;
  }
  return result;
}

function modulate(result: TypeCalcResult, multiplier: number, movePower: number): void {
  const tenths = Math.round(multiplier * 10);
  result.damage = Math.trunc((result.damage * tenths) / 10);
  if (result.damage === 0 && tenths !== 0) result.damage = 1;
  result.effectiveness *= multiplier;
  if (tenths === 0) {
    result.noEffect = true;
    result.notVeryEffective = false;
    result.superEffective = false;
  } else if (tenths === 5) {
    if (movePower && !result.noEffect) {
      if (result.superEffective) result.superEffective = false;
      else result.notVeryEffective = true;
    }
  } else if (tenths === 20) {
    if (movePower && !result.noEffect) {
      if (result.notVeryEffective) result.notVeryEffective = false;
      else result.superEffective = true;
    }
  }
}

export function applyRandomFactor(damage: number, random: number): number {
  if (damage === 0) return 0;
  const percent = 100 - (random % 16);
  const result = Math.trunc((damage * percent) / 100);
  return result === 0 ? 1 : result;
}

export function critStage(attacker: Combatant, move: MoveData): number {
  const effect = move.effect;
  const hold = attacker.hold.effect;
  const stage =
    2 * (attacker.volatile.focusEnergy ? 1 : 0) +
    (effect === "HIGH_CRITICAL" ? 1 : 0) +
    (effect === "SKY_ATTACK" ? 1 : 0) +
    (effect === "BLAZE_KICK" ? 1 : 0) +
    (effect === "POISON_TAIL" ? 1 : 0) +
    (hold === "SCOPE_LENS" ? 1 : 0) +
    2 * (hold === "LUCKY_PUNCH" && attacker.species.dex === SPECIES.chansey ? 1 : 0) +
    2 * (hold === "STICK" && attacker.species.dex === SPECIES.farfetchd ? 1 : 0);
  return Math.min(stage, CRITICAL_HIT_CHANCE.length - 1);
}

export interface AccuracyParams {
  move: MoveData;
  moveType: PokemonType;
  attacker: Combatant;
  defender: Combatant;
  weather: Weather | null;
}

export function accuracyThreshold(p: AccuracyParams): number {
  const buff = Math.min(Math.max(p.attacker.volatile.stages.accuracy - p.defender.volatile.stages.evasion + 6, 0), 12);
  let moveAcc = p.move.accuracy;
  if (p.weather === "sun" && p.move.effect === "THUNDER") moveAcc = 50;
  const [dividend, divisor] = ACCURACY_STAGE_RATIOS[buff]!;
  let calc = Math.trunc((dividend * moveAcc) / divisor) & 0xffff;
  if (p.attacker.ability === "compound-eyes") calc = Math.trunc((calc * 130) / 100) & 0xffff;
  if (p.weather === "sandstorm" && p.defender.ability === "sand-veil") calc = Math.trunc((calc * 80) / 100);
  if (p.attacker.ability === "hustle" && isPhysicalType(p.moveType)) calc = Math.trunc((calc * 80) / 100);
  if (p.defender.hold.effect === "EVASION_UP") calc = Math.trunc((calc * (100 - p.defender.hold.param)) / 100);
  return calc;
}
