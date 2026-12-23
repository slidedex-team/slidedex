import type { PokemonInstance } from "../../pokemon/types.js";
import { genderFromPersonality } from "../../personality.js";
import type { PokemonType } from "../../types.js";
import { battleMoves, isKnockedOff } from "../battlemon.js";
import { buildCombatant, currentHp, maxHpOf, speciesOf, typesOf, type Combatant } from "../combatant.js";
import type { BattleCore } from "../core.js";
import { calculateBaseDamage, applyTypeCalc } from "../damage.js";
import { chargeMultiplier, typeChartFor } from "../effects/multiturn-state.js";
import { damageBadgesOf } from "../obedience.js";
import { BATTLER_IDS, frontierOf, partySlot, sharesSide, sideOf, type NpcState, type TrainerBattleState } from "../state.js";
import type { BattlerId } from "../types.js";
import {
  abilityId,
  aiConstant,
  itemId,
  moveById,
  moveEffectId,
  moveId,
  typeId,
  type AiDialect,
} from "./constants.js";

/** Índice do batalhador no decomp (B_POSITION_*: 0 jogador esquerda, 1 oponente esquerda, 2 jogador direita, 3 oponente direita). */
export const BATTLER_INDEX: Record<BattlerId, number> = { player: 0, foe: 1, player2: 2, foe2: 3 };
export const BATTLER_AT: readonly BattlerId[] = ["player", "foe", "player2", "foe2"];

export const MOVE_RESULT = {
  MISSED: 1,
  SUPER_EFFECTIVE: 2,
  NOT_VERY_EFFECTIVE: 4,
  DOESNT_AFFECT_FOE: 8,
} as const;

/** MOVE_TARGET_* (include/constants/battle.h). */
export const MOVE_TARGET_FLAGS: Record<string, number> = {
  SELECTED: 0,
  DEPENDS: 1,
  USER_OR_SELECTED: 2,
  RANDOM: 4,
  BOTH: 8,
  USER: 16,
  FOES_AND_ALLY: 32,
  OPPONENTS_FIELD: 64,
};

/** gBattleMons[battler] como a IA o lê (struct BattlePokemon). Posição vazia = tudo zero. */
export interface AiBattleMon {
  present: boolean;
  combatant: Combatant | null;
  hp: number;
  maxHp: number;
  level: number;
  /** gSpeciesInfo[species].abilities */
  speciesAbilities: [number, number];
  ability: number;
  item: number;
  types: [number, number];
  typeNames: [PokemonType, PokemonType] | null;
  moves: number[];
  pp: number[];
  status1: number;
  status2: number;
  status3: number;
  /** statStages[NUM_BATTLE_STATS], 0..12 (6 = neutro), índice STAT_*. */
  statStages: number[];
  gender: number;
}

/** gDisableStructs[battler] (só os campos que a IA lê). */
export interface AiDisableStruct {
  disabledMove: number;
  encoredMove: number;
  tauntTimer: number;
  stockpileCounter: number;
  protectUses: number;
  isFirstTurn: number;
  perishSongTimer: number;
}

/** Membro da equipe (struct Pokemon / GetMonData) como a IA o lê. */
export interface AiPartyMon {
  instance: PokemonInstance;
  hp: number;
  speciesTypes: [PokemonType, PokemonType];
  /** MON_DATA_ABILITY_NUM -> gSpeciesInfo[species].abilities[n] */
  ability: number;
  abilityName: string | null;
  moves: number[];
  status1: number;
}

const ZERO_DISABLE: AiDisableStruct = { disabledMove: 0, encoredMove: 0, tauntTimer: 0, stockpileCounter: 0, protectUses: 0, isFirstTurn: 0, perishSongTimer: 0 };

/** Valor no campo da máscara (como os bitfields STATUS2_*, STATUS3_*). */
function field(mask: number, value: number): number {
  if (value <= 0 || mask === 0) return 0;
  let shift = 0;
  while (((mask >>> shift) & 1) === 0) shift++;
  return ((value << shift) & mask) >>> 0;
}

/**
 * Visão do campo para a IA de treinador (battle_ai_script_commands.c / battle_ai_switch_items.c):
 * converte o estado do motor em gBattleMons, gDisableStructs, gStatuses3, gSideStatuses e gBattleWeather.
 */
export class AiWorld {
  readonly dialect: AiDialect;
  private readonly mons = new Map<number, AiBattleMon>();

  constructor(
    readonly core: BattleCore,
    readonly npc: NpcState,
  ) {
    this.dialect = npc.dialect;
  }

  get state(): TrainerBattleState {
    return this.core.state as TrainerBattleState;
  }

  c(name: string): number {
    return aiConstant(this.dialect, name);
  }

  /** BATTLE_TYPE_DOUBLE */
  get isDouble(): boolean {
    return this.core.isDouble;
  }

  /** gBattlersCount */
  get battlersCount(): number {
    return this.isDouble ? 4 : 2;
  }

  battlerId(index: number): BattlerId {
    return BATTLER_AT[index & 3]!;
  }

  /** gAbsentBattlerFlags */
  isAbsent(index: number): boolean {
    if (index >= this.battlersCount) return true;
    return !this.core.isPresent(this.battlerId(index));
  }

  /** gBattlerPartyIndexes[battler] (-1 para posição vazia). */
  partyIndex(index: number): number {
    if (this.isAbsent(index)) return -1;
    return this.core.partyIndex(this.battlerId(index));
  }

  /** gBattlerPartyIndexes[battler] em gPlayerParty/gEnemyParty (partySlot; -1 para posição vazia). */
  fieldSlot(index: number): number {
    return this.isAbsent(index) ? -1 : this.slotOf(index, this.partyIndex(index));
  }

  /** Índice em gPlayerParty/gEnemyParty de um membro da equipe do dono do batalhador. */
  slotOf(index: number, partyIndex: number): number {
    return partySlot(this.state, this.battlerId(index), partyIndex);
  }

  mon(index: number): AiBattleMon {
    let mon = this.mons.get(index);
    if (!mon) {
      mon = this.buildMon(index);
      this.mons.set(index, mon);
    }
    return mon;
  }

  private buildMon(index: number): AiBattleMon {
    if (this.isAbsent(index)) {
      return {
        present: false,
        combatant: null,
        hp: 0,
        maxHp: 0,
        level: 0,
        speciesAbilities: [0, 0],
        ability: 0,
        item: 0,
        types: [0, 0],
        typeNames: null,
        moves: [0, 0, 0, 0],
        pp: [0, 0, 0, 0],
        status1: 0,
        status2: 0,
        status3: 0,
        statStages: [6, 6, 6, 6, 6, 6, 6, 6],
        gender: 0,
      };
    }
    const core = this.core;
    const battler = this.battlerId(index);
    const combatant = core.combatant(battler);
    const slots = battleMoves(core.data, core.state, battler);
    const moves = [0, 0, 0, 0];
    const pp = [0, 0, 0, 0];
    slots.forEach((slot, i) => {
      if (i < 4) {
        moves[i] = moveId(core.data, slot.move);
        pp[i] = slot.pp;
      }
    });
    const stages = combatant.volatile.stages;
    const abilities = combatant.species.abilities;
    return {
      present: true,
      combatant,
      hp: combatant.hp,
      maxHp: combatant.maxHp,
      level: combatant.level,
      speciesAbilities: [abilityId(abilities[0]), abilityId(abilities[1])],
      ability: abilityId(combatant.ability),
      item: isKnockedOff(core.state, battler) ? 0 : itemId(core.data, combatant.instance.heldItem),
      types: [typeId(this.dialect, combatant.types[0]), typeId(this.dialect, combatant.types[1])],
      typeNames: combatant.types,
      moves,
      pp,
      status1: this.status1Of(combatant.instance, battler),
      status2: this.status2Of(battler),
      status3: this.status3Of(battler),
      statStages: [6, 6 + stages.attack, 6 + stages.defense, 6 + stages.speed, 6 + stages.spAttack, 6 + stages.spDefense, 6 + stages.accuracy, 6 + stages.evasion],
      gender: this.genderValue(combatant.instance, combatant.species.genderRate),
    };
  }

  /** GetGenderFromSpeciesAndPersonality: MON_MALE 0, MON_FEMALE 0xFE, MON_GENDERLESS 0xFF. */
  private genderValue(instance: PokemonInstance, genderRate: number): number {
    const gender = genderFromPersonality(genderRate, instance.personality);
    return gender === "male" ? 0 : gender === "female" ? 0xfe : 0xff;
  }

  /** status1 (STATUS1_*): sono guarda os turnos; TOXIC_COUNTER o contador do Toxic. */
  status1Of(instance: PokemonInstance, battler: BattlerId | null, sleepTurns?: number): number {
    const status = instance.status;
    if (!status) return 0;
    switch (status) {
      case "sleep": {
        const turns = battler ? this.core.sleepTurns(battler) : (sleepTurns ?? 0);
        return Math.max(turns, 0) & this.c("STATUS1_SLEEP");
      }
      case "poison":
        return this.c("STATUS1_POISON");
      case "burn":
        return this.c("STATUS1_BURN");
      case "freeze":
        return this.c("STATUS1_FREEZE");
      case "paralysis":
        return this.c("STATUS1_PARALYSIS");
      case "toxic":
        return (this.c("STATUS1_TOXIC_POISON") | (battler ? field(this.c("STATUS1_TOXIC_COUNTER"), this.state.volatile[battler].toxicCounter) : 0)) >>> 0;
    }
  }

  private status2Of(battler: BattlerId): number {
    const volatile = this.state.volatile[battler];
    const mt = volatile.multiturn;
    const c = (name: string) => this.c(name);
    let value = 0;
    value |= field(c("STATUS2_CONFUSION"), volatile.confusion);
    if (volatile.flinched) value |= c("STATUS2_FLINCHED");
    if (mt) {
      value |= field(c("STATUS2_UPROAR"), mt.uproar);
      value |= field(c("STATUS2_BIDE"), mt.bide);
      value |= field(c("STATUS2_LOCK_CONFUSE"), mt.rampage);
      if (mt.multipleTurns) value |= c("STATUS2_MULTIPLETURNS");
      if (mt.recharge) value |= c("STATUS2_RECHARGE");
      if (mt.rage) value |= c("STATUS2_RAGE");
      if (mt.destinyBond) value |= c("STATUS2_DESTINY_BOND");
      if (mt.nightmare) value |= c("STATUS2_NIGHTMARE");
      if (mt.foresight) value |= c("STATUS2_FORESIGHT");
      if (mt.torment) value |= c("STATUS2_TORMENT");
    }
    if (volatile.wrap) value |= field(c("STATUS2_WRAPPED"), volatile.wrap.turns);
    if (volatile.infatuatedWith) value |= field(c("STATUS2_INFATUATION"), 1 << BATTLER_INDEX[volatile.infatuatedWith]);
    if (volatile.focusEnergy) value |= c("STATUS2_FOCUS_ENERGY");
    if (volatile.transform) value |= c("STATUS2_TRANSFORMED");
    if (volatile.substituteHp > 0) value |= c("STATUS2_SUBSTITUTE");
    if (volatile.trappedBy) value |= c("STATUS2_ESCAPE_PREVENTION");
    if (volatile.cursed) value |= c("STATUS2_CURSED");
    if (volatile.defenseCurl) value |= c("STATUS2_DEFENSE_CURL");
    return value >>> 0;
  }

  private status3Of(battler: BattlerId): number {
    const volatile = this.state.volatile[battler];
    const mt = volatile.multiturn;
    const c = (name: string) => this.c(name);
    let value = 0;
    if (volatile.seededBy) value |= c("STATUS3_LEECHSEED") | (BATTLER_INDEX[volatile.seededBy] & c("STATUS3_LEECHSEED_BATTLER"));
    if (volatile.minimized) value |= c("STATUS3_MINIMIZED");
    if (volatile.mudSport) value |= c("STATUS3_MUDSPORT");
    if (volatile.waterSport) value |= c("STATUS3_WATERSPORT");
    if (mt) {
      value |= field(c("STATUS3_ALWAYS_HITS"), mt.lockOn);
      if (mt.perishSong !== null) value |= c("STATUS3_PERISH_SONG");
      if (mt.semiInvulnerable === "air") value |= c("STATUS3_ON_AIR");
      if (mt.semiInvulnerable === "underground") value |= c("STATUS3_UNDERGROUND");
      if (mt.semiInvulnerable === "underwater") value |= c("STATUS3_UNDERWATER");
      if (mt.charge > 0) value |= c("STATUS3_CHARGED_UP");
      if (mt.rooted) value |= c("STATUS3_ROOTED");
      value |= field(c("STATUS3_YAWN"), mt.yawn);
      if (mt.imprison) value |= c("STATUS3_IMPRISONED_OTHERS");
      if (mt.grudge) value |= c("STATUS3_GRUDGE");
    }
    return value >>> 0;
  }

  disable(index: number): AiDisableStruct {
    if (this.isAbsent(index)) return ZERO_DISABLE;
    const battler = this.battlerId(index);
    const volatile = this.state.volatile[battler];
    const mt = volatile.multiturn;
    const data = this.core.data;
    return {
      disabledMove: mt?.disabledMove ? moveId(data, mt.disabledMove) : 0,
      encoredMove: mt?.encoredMove ? moveId(data, mt.encoredMove) : 0,
      tauntTimer: mt?.taunt ?? 0,
      stockpileCounter: mt?.stockpile ?? 0,
      protectUses: volatile.protectUses,
      isFirstTurn: volatile.firstTurn,
      perishSongTimer: mt?.perishSong ?? 0,
    };
  }

  /** gSideStatuses[GET_BATTLER_SIDE(battler)] */
  sideStatus(index: number): number {
    const side = index & 1 ? "foe" : "player";
    const conditions = this.state.sides[side];
    let value = 0;
    if (conditions.reflect > 0) value |= this.c("SIDE_STATUS_REFLECT");
    if (conditions.lightScreen > 0) value |= this.c("SIDE_STATUS_LIGHTSCREEN");
    if ((conditions.spikes ?? 0) > 0) value |= this.c("SIDE_STATUS_SPIKES");
    if (conditions.safeguard > 0) value |= this.c("SIDE_STATUS_SAFEGUARD");
    if (conditions.mist > 0) value |= this.c("SIDE_STATUS_MIST");
    // Cmd_trysetfutureattack: só o Emerald liga SIDE_STATUS_FUTUREATTACK; no FireRed a IA nunca vê o golpe marcado
    const future = (this.state.versionGroup === "emerald" && this.state.multiturn?.futureSight) || {};
    for (const battler of BATTLER_IDS) {
      if (sideOf(battler) === side && future[battler]) value |= this.c("SIDE_STATUS_FUTUREATTACK");
    }
    return value >>> 0;
  }

  /** gSideTimers[side].mistTimer */
  mistTimer(index: number): number {
    return this.state.sides[index & 1 ? "foe" : "player"].mist;
  }

  /** gBattleWeather (B_WEATHER_*). */
  weatherFlags(): number {
    const weather = this.state.weather;
    if (!weather) return 0;
    const c = (name: string) => this.c(name);
    switch (weather.kind) {
      case "rain":
        return weather.permanent ? c("B_WEATHER_RAIN_PERMANENT") : c("B_WEATHER_RAIN_TEMPORARY");
      case "sandstorm":
        return weather.permanent ? c("B_WEATHER_SANDSTORM_PERMANENT") : c("B_WEATHER_SANDSTORM_TEMPORARY");
      case "sun":
        return weather.permanent ? c("B_WEATHER_SUN_PERMANENT") : c("B_WEATHER_SUN_TEMPORARY");
      case "hail":
        return c("B_WEATHER_HAIL_TEMPORARY");
    }
    return 0;
  }

  /** gLastMoves[battler] */
  lastMove(index: number): number {
    if (this.isAbsent(index)) return 0;
    return moveId(this.core.data, this.state.volatile[this.battlerId(index)].lastMove);
  }

  /** gLastLandedMoves[battler] */
  lastLandedMove(index: number): number {
    if (this.isAbsent(index)) return 0;
    return moveId(this.core.data, this.state.volatile[this.battlerId(index)].lastLandedMove);
  }

  /** gLastHitBy[battler]: 0xFF = ninguém. */
  lastHitBy(index: number): number {
    if (this.isAbsent(index)) return 0xff;
    const by = this.state.volatile[this.battlerId(index)].lastHitBy ?? null;
    return by === null ? 0xff : BATTLER_INDEX[by];
  }

  /** gBattleResources->flags->flags[battler] & RESOURCE_FLAG_FLASH_FIRE */
  flashFire(index: number): boolean {
    if (this.isAbsent(index)) return false;
    return this.state.volatile[this.battlerId(index)].flashFire;
  }

  /** gBattleStruct->usedHeldItems[battler] */
  usedHeldItem(index: number): number {
    if (this.isAbsent(index)) return 0;
    return itemId(this.core.data, this.state.usedHeldItems[this.battlerId(index)] ?? null);
  }

  /** gBattleResults.battleTurnCounter (u8, satura em 0xFF). */
  turnCounter(): number {
    return Math.min(this.state.turn, 0xff);
  }

  /** gPlayerParty / gEnemyParty do lado do batalhador, com as equipes dos dois treinadores. */
  sideParty(index: number): { slot: number; mon: AiPartyMon }[] {
    const owners = sharesSide(this.state, this.battlerId(index)) ? [index & 1, (index & 1) | 2] : [index];
    return owners.flatMap((owner) => this.party(owner).map((mon, i) => ({ slot: this.slotOf(owner, i), mon })));
  }

  /** Equipe do dono do batalhador (firstId..lastId de gPlayerParty / gEnemyParty). */
  party(index: number): AiPartyMon[] {
    const state = this.state;
    const owner = state.owners[this.battlerId(index)];
    const trainer = state.trainers[owner]!;
    return trainer.party.map((instance, partyIndex) => {
      const species = speciesOf(this.core.data, instance);
      const abilities = species.abilities;
      const abilityName = abilities[instance.abilitySlot] ?? abilities[0] ?? null;
      return {
        instance,
        hp: currentHp(this.core.data, instance),
        speciesTypes: typesOf(species, instance.form),
        ability: abilityId(abilityName),
        abilityName,
        moves: [0, 1, 2, 3].map((i) => moveId(this.core.data, instance.moves[i]?.move)),
        status1: this.status1Of(instance, null, trainer.sleepTurns[partyIndex] ?? 0),
      };
    });
  }

  moveEffect(id: number): number {
    return moveEffectId(this.dialect, this.core.data, id);
  }

  movePower(id: number): number {
    return moveById(this.core.data, id)?.power ?? 0;
  }

  moveType(id: number): number {
    const move = moveById(this.core.data, id);
    return move ? typeId(this.dialect, move.type) : 0;
  }

  moveTarget(id: number): number {
    const move = moveById(this.core.data, id);
    return move ? (MOVE_TARGET_FLAGS[move.target] ?? 0) : 0;
  }

  /**
   * AI_CalcDmg (battle_script_commands.c): CalculateBaseDamage com gDynamicBasePower = 0 e dynamicMoveType = 0
   * (poder e tipo da tabela), x gCritMultiplier (1) x dmgMultiplier (1), x2 com Charge em golpe elétrico, x1,5 com Helping Hand.
   */
  calcDamage(attacker: number, defender: number, move: number): number {
    const atk = this.mon(attacker);
    const def = this.mon(defender);
    if (!atk.combatant || !def.combatant) return 2;
    const data = moveById(this.core.data, move);
    const power = data?.power ?? 0;
    const type: PokemonType = data?.type ?? "normal";
    const core = this.core;
    const defenderId = this.battlerId(defender);
    const playerBadges = damageBadgesOf(core);
    let damage = calculateBaseDamage({
      frontier: frontierOf(core.state) !== undefined,
      ...(playerBadges ? { playerBadges } : {}),
      attacker: atk.combatant,
      defender: def.combatant,
      power,
      type,
      critical: false,
      defenderSide: this.state.sides[sideOf(defenderId)],
      doubleBattle: this.isDouble,
      defenderSideCount: core.aliveOnSide(defenderId),
      hitsBothFoes: data?.target === "BOTH",
      weather: core.weather(false),
      explosion: data?.effect === "EXPLOSION",
      solarBeam: data?.name === "solar-beam",
      plusOnField: core.abilityOnField("plus", false),
      minusOnField: core.abilityOnField("minus", false),
    });
    if (data) damage *= chargeMultiplier(core, this.battlerId(attacker), data);
    if (atk.combatant.volatile.helpingHand) damage = Math.trunc((damage * 15) / 10);
    return damage;
  }

  /**
   * TypeCalc(move, attacker, defender) sobre gBattleMoveDamage: STAB, Levitate (só flags), tabela de tipos na ordem
   * do decomp (para no TYPE_FORESIGHT se o alvo tiver Foresight) e Wonder Guard (só flags).
   */
  typeCalc(move: number, attacker: number, defender: number, damage: number): { damage: number; flags: number } {
    const data = moveById(this.core.data, move);
    if (!data || data.name === "struggle") return { damage, flags: 0 };
    const atk = this.mon(attacker);
    const def = this.mon(defender);
    if (!atk.typeNames || !def.combatant) return { damage, flags: 0 };
    const chart = typeChartFor(this.core, this.battlerId(defender));
    const result = applyTypeCalc(chart, damage, { types: atk.typeNames }, def.combatant, data.type, data.power);
    let flags = 0;
    if (result.levitate) flags |= MOVE_RESULT.MISSED | MOVE_RESULT.DOESNT_AFFECT_FOE;
    if (result.superEffective) flags |= MOVE_RESULT.SUPER_EFFECTIVE;
    if (result.notVeryEffective) flags |= MOVE_RESULT.NOT_VERY_EFFECTIVE;
    if (result.noEffect) flags |= MOVE_RESULT.DOESNT_AFFECT_FOE;
    if (result.wonderGuard) flags |= MOVE_RESULT.MISSED;
    return { damage: result.damage, flags };
  }

  /**
   * AI_TypeCalc(move, targetSpecies, targetAbility): tipos da espécie, tabela inteira (pula o separador do Foresight),
   * Levitate = MISSED | DOESNT_AFFECT_FOE, Wonder Guard acrescenta DOESNT_AFFECT_FOE.
   */
  aiTypeCalc(move: number, targetTypes: readonly [PokemonType, PokemonType] | null, targetAbility: string | null): number {
    const data = moveById(this.core.data, move);
    if (!data || data.name === "struggle" || !targetTypes) return 0;
    if (targetAbility === "levitate" && data.type === "ground") return MOVE_RESULT.MISSED | MOVE_RESULT.DOESNT_AFFECT_FOE;
    const result = applyTypeCalc(this.core.data.typeChart, 40, { types: ["mystery", "mystery"] }, { types: [targetTypes[0], targetTypes[1]], ability: "" }, data.type, data.power);
    let flags = 0;
    if (result.superEffective) flags |= MOVE_RESULT.SUPER_EFFECTIVE;
    if (result.notVeryEffective) flags |= MOVE_RESULT.NOT_VERY_EFFECTIVE;
    if (result.noEffect) flags |= MOVE_RESULT.DOESNT_AFFECT_FOE;
    if (targetAbility === "wonder-guard" && (!result.superEffective || result.notVeryEffective) && data.power) flags |= MOVE_RESULT.DOESNT_AFFECT_FOE;
    return flags;
  }

  /** Tipos de gBattleMons[battler] (para AI_TypeCalc com gBattleMons[].species do batalhador). */
  speciesTypes(index: number): [PokemonType, PokemonType] | null {
    const mon = this.mon(index);
    if (!mon.combatant) return null;
    return typesOf(mon.combatant.species, mon.combatant.volatile.transform?.form ?? mon.combatant.instance.form);
  }

  abilityName(index: number): string | null {
    return this.mon(index).combatant?.ability ?? null;
  }

  maxHpOf(instance: PokemonInstance): number {
    return maxHpOf(this.core.data, instance);
  }

  /** Para buildCombatant de membros fora de campo não é necessário: a IA só lê gBattleMons dos batalhadores. */
  combatantOf(battler: BattlerId): Combatant {
    return buildCombatant(this.core.data, battler, this.core.instance(battler), this.state.volatile[battler], { link: this.core.isLink });
  }
}
