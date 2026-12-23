import type { PokemonType } from "../../types.js";
import { AI_SCRIPT_DATA } from "./scripts.generated.js";
import { itemId, PARTY_SIZE } from "./constants.js";
import { MOVE_RESULT, type AiWorld } from "./view.js";

/** AI_ITEM_* (include/battle.h) */
export type AiItemType = "full-restore" | "heal-hp" | "cure-condition" | "x-stat" | "guard-spec" | "not-recognizable";

/** Resultado de AI_TrySwitchOrUseItem (B_ACTION_SWITCH / B_ACTION_USE_ITEM / B_ACTION_USE_MOVE). */
export type AiAction =
  | { kind: "move" }
  | { kind: "switch"; partyIndex: number }
  | { kind: "item"; item: string; itemType: AiItemType; flags: number; historyIndex: number };

/** AI_ItemFlags: bits AI_HEAL_* (cura) e AI_X_* (X Items), na ordem do Emerald. */
export const AI_ITEM_FLAG = {
  HEAL_CONFUSION: 1 << 0,
  HEAL_PARALYSIS: 1 << 1,
  HEAL_FREEZE: 1 << 2,
  HEAL_BURN: 1 << 3,
  HEAL_POISON: 1 << 4,
  HEAL_SLEEP: 1 << 5,
  X_ATTACK: 1 << 0,
  X_DEFEND: 1 << 1,
  X_SPEED: 1 << 2,
  X_SPATK: 1 << 3,
  X_ACCURACY: 1 << 5,
  DIRE_HIT: 1 << 7,
} as const;

/** gItemEffectTable[item - ITEM_POTION] (null = sem efeito de uso). */
function itemEffects(world: AiWorld, id: number): readonly number[] | null {
  return AI_SCRIPT_DATA[world.dialect].itemEffects[id] ?? null;
}

/**
 * Batalhador e parceiro em campo (battlerIn1/battlerIn2): na dupla, o parceiro ausente vira o próprio batalhador.
 */
function battlersIn(world: AiWorld, active: number): [number, number] {
  if (!world.isDouble) return [active, active];
  const partner = active ^ 2;
  return [active, world.isAbsent(partner) ? active : partner];
}

function monToSwitchInto(world: AiWorld, battler: number): number {
  return world.npc.monToSwitchInto[world.battlerId(battler)] ?? PARTY_SIZE;
}

/** O membro i da equipe do dono de active está em campo ou já foi escolhido para entrar no lugar de battlerIn (índices de gEnemyParty). */
function takenBy(world: AiWorld, active: number, i: number, battlerIn: number): boolean {
  const slot = world.slotOf(active, i);
  if (slot === world.fieldSlot(battlerIn)) return true;
  const chosen = monToSwitchInto(world, battlerIn);
  return chosen !== PARTY_SIZE && slot === world.slotOf(battlerIn, chosen);
}

/** Contexto de AI_TrySwitchOrUseItem para gActiveBattler. */
class SwitchItemAi {
  /** gBattleStruct->AI_monToSwitchIntoId[gActiveBattler] */
  aiMonToSwitchInto = PARTY_SIZE;

  constructor(
    readonly world: AiWorld,
    readonly active: number,
  ) {}

  private random(): number {
    return this.world.core.random();
  }

  private get emerald(): boolean {
    return this.world.dialect === "emerald";
  }

  /** gEnemyParty / gPlayerParty do batalhador */
  private party() {
    return this.world.party(this.active);
  }

  /** AI_TypeCalc(move, gBattleMons[battler].species, gBattleMons[battler].ability) */
  private typeCalcVs(move: number, battler: number): number {
    return this.world.aiTypeCalc(move, this.world.speciesTypes(battler), this.world.abilityName(battler));
  }

  /** ShouldSwitchIfPerishSong */
  private perishSong(): boolean {
    const mon = this.world.mon(this.active);
    if (mon.status3 & this.world.c("STATUS3_PERISH_SONG") && this.world.disable(this.active).perishSongTimer === 0) {
      this.aiMonToSwitchInto = PARTY_SIZE;
      return true;
    }
    return false;
  }

  /** ShouldSwitchIfWonderGuard (Emerald: posição oposta; FRLG: jogador da esquerda). */
  private wonderGuard(): boolean {
    const world = this.world;
    if (world.isDouble) return false;
    const opposing = this.emerald ? this.active ^ 1 : 0;
    if (world.abilityName(opposing) !== "wonder-guard") return false;
    for (const move of world.mon(this.active).moves) {
      if (move === 0) continue;
      if (this.typeCalcVs(move, opposing) & MOVE_RESULT.SUPER_EFFECTIVE) return false;
    }
    const party = this.party();
    for (let i = 0; i < party.length; i++) {
      const mon = party[i]!;
      if (mon.hp === 0 || i === world.partyIndex(this.active)) continue;
      for (const move of mon.moves) {
        if (move === 0) continue;
        if (this.typeCalcVs(move, opposing) & MOVE_RESULT.SUPER_EFFECTIVE && this.random() % 3 < 2) {
          this.aiMonToSwitchInto = i;
          return true;
        }
      }
    }
    return false;
  }

  /** Candidato válido: vivo, fora de campo e não escolhido para entrar por battlerIn1/battlerIn2. */
  private available(i: number, battlerIn1: number, battlerIn2: number): boolean {
    const world = this.world;
    const mon = this.party()[i];
    if (!mon || mon.hp === 0) return false;
    return !takenBy(world, this.active, i, battlerIn1) && !takenBy(world, this.active, i, battlerIn2);
  }

  /** FindMonThatAbsorbsOpponentsMove */
  private absorbsOpponentsMove(): boolean {
    const world = this.world;
    if (this.hasSuperEffectiveMoveAgainstOpponents(true) && this.random() % 3 !== 0) return false;
    const landed = world.lastLandedMove(this.active);
    if (landed === 0 || landed === 0xffff) return false;
    if (world.movePower(landed) === 0) return false;
    const [battlerIn1, battlerIn2] = battlersIn(world, this.active);
    const type = world.moveType(landed);
    let absorbing: string;
    if (type === world.c("TYPE_FIRE")) absorbing = "flash-fire";
    else if (type === world.c("TYPE_WATER")) absorbing = "water-absorb";
    else if (type === world.c("TYPE_ELECTRIC")) absorbing = "volt-absorb";
    else return false;
    if (world.abilityName(this.active) === absorbing) return false;
    const party = this.party();
    for (let i = 0; i < party.length; i++) {
      if (!this.available(i, battlerIn1, battlerIn2)) continue;
      if (absorbing === party[i]!.abilityName && this.random() & 1) {
        this.aiMonToSwitchInto = i;
        return true;
      }
    }
    return false;
  }

  /** ShouldSwitchIfNaturalCure */
  private naturalCure(): boolean {
    const world = this.world;
    const mon = world.mon(this.active);
    if (!(mon.status1 & world.c("STATUS1_SLEEP"))) return false;
    if (world.abilityName(this.active) !== "natural-cure") return false;
    if (mon.hp < Math.trunc(mon.maxHp / 2)) return false;
    const landed = world.lastLandedMove(this.active);
    if ((landed === 0 || landed === 0xffff) && this.random() & 1) {
      this.aiMonToSwitchInto = PARTY_SIZE;
      return true;
    } else if (world.movePower(landed) === 0 && this.random() & 1) {
      this.aiMonToSwitchInto = PARTY_SIZE;
      return true;
    }
    if (this.findMonWithFlagsAndSuperEffective(MOVE_RESULT.DOESNT_AFFECT_FOE, 1)) return true;
    if (this.findMonWithFlagsAndSuperEffective(MOVE_RESULT.NOT_VERY_EFFECTIVE, 1)) return true;
    if (this.random() & 1) {
      this.aiMonToSwitchInto = PARTY_SIZE;
      return true;
    }
    return false;
  }

  /** HasSuperEffectiveMoveAgainstOpponents (Emerald: oposto e o parceiro dele; FRLG: jogador esquerda e direita). */
  hasSuperEffectiveMoveAgainstOpponents(noRng: boolean): boolean {
    const world = this.world;
    const first = this.emerald ? this.active ^ 1 : 0;
    const check = (opposing: number): boolean => {
      if (world.isAbsent(opposing)) return false;
      for (const move of world.mon(this.active).moves) {
        if (move === 0) continue;
        if (this.typeCalcVs(move, opposing) & MOVE_RESULT.SUPER_EFFECTIVE) {
          if (noRng) return true;
          if (this.random() % 10 !== 0) return true;
        }
      }
      return false;
    };
    if (check(first)) return true;
    if (!world.isDouble) return false;
    return check(first ^ 2);
  }

  /** AreStatsRaised: soma dos estágios acima de 6 maior que 3. */
  private statsRaised(): boolean {
    let buffed = 0;
    for (const stage of this.world.mon(this.active).statStages) if (stage > 6) buffed = (buffed + stage - 6) & 0xff;
    return buffed > 3;
  }

  /** FindMonWithFlagsAndSuperEffective (o decomp reaproveita battlerIn1 para gLastHitBy no primeiro candidato que casa as flags). */
  private findMonWithFlagsAndSuperEffective(flags: number, moduloPercent: number): boolean {
    const world = this.world;
    const landed = world.lastLandedMove(this.active);
    if (landed === 0 || landed === 0xffff) return false;
    const hitBy = world.lastHitBy(this.active);
    if (hitBy === 0xff) return false;
    if (world.movePower(landed) === 0) return false;
    const battlers = battlersIn(world, this.active);
    let battlerIn1 = battlers[0];
    const battlerIn2 = battlers[1];
    const party = this.party();
    for (let i = 0; i < party.length; i++) {
      if (!this.available(i, battlerIn1, battlerIn2)) continue;
      const mon = party[i]!;
      if (world.aiTypeCalc(landed, mon.speciesTypes, mon.abilityName) & flags) {
        battlerIn1 = hitBy;
        for (const move of mon.moves) {
          if (move === 0) continue;
          if (this.typeCalcVs(move, hitBy) & MOVE_RESULT.SUPER_EFFECTIVE && this.random() % moduloPercent === 0) {
            this.aiMonToSwitchInto = i;
            return true;
          }
        }
      }
    }
    return false;
  }

  /** ShouldSwitch */
  shouldSwitch(): boolean {
    const world = this.world;
    const mon = world.mon(this.active);
    if (mon.status2 & (world.c("STATUS2_WRAPPED") | world.c("STATUS2_ESCAPE_PREVENTION"))) return false;
    if (mon.status3 & world.c("STATUS3_ROOTED")) return false;
    // ABILITY_ON_OPPOSING_FIELD (sem checar HP nem Levitate/Flying) e ABILITY_ON_FIELD2 (Magnet Pull em qualquer lado).
    for (let i = 0; i < world.battlersCount; i++) {
      if ((i & 1) === (this.active & 1)) continue;
      const ability = world.abilityName(i);
      if (ability === "shadow-tag" || ability === "arena-trap") return false;
    }
    let magnetPull = false;
    for (let i = 0; i < world.battlersCount; i++) if (world.abilityName(i) === "magnet-pull") magnetPull = true;
    if (magnetPull && mon.typeNames && (mon.typeNames[0] === "steel" || mon.typeNames[1] === "steel")) return false;

    if (world.npc.frontier === "arena") return false;

    const [battlerIn1, battlerIn2] = battlersIn(world, this.active);
    let availableToSwitch = 0;
    for (let i = 0; i < this.party().length; i++) if (this.available(i, battlerIn1, battlerIn2)) availableToSwitch++;
    if (availableToSwitch === 0) return false;
    if (this.perishSong()) return true;
    if (this.wonderGuard()) return true;
    if (this.absorbsOpponentsMove()) return true;
    if (this.naturalCure()) return true;
    if (this.hasSuperEffectiveMoveAgainstOpponents(false)) return false;
    if (this.statsRaised()) return false;
    if (this.findMonWithFlagsAndSuperEffective(MOVE_RESULT.DOESNT_AFFECT_FOE, 2) || this.findMonWithFlagsAndSuperEffective(MOVE_RESULT.NOT_VERY_EFFECTIVE, 3)) {
      return true;
    }
    return false;
  }

  /** ShouldUseItem */
  shouldUseItem(): AiAction | null {
    const world = this.world;
    const history = world.npc.history;
    const mon = world.mon(this.active);
    let validMons = 0;
    for (const { mon: member } of world.sideParty(this.active)) if (member.hp !== 0) validMons++;
    for (let i = 0; i < 4; i++) {
      if (i !== 0 && validMons > history.itemsNo - i + 1) continue;
      const name = history.trainerItems[i] ?? null;
      if (!name) continue;
      const id = itemId(world.core.data, name);
      const effects = itemEffects(world, id);
      if (!effects || name === "enigma-berry") continue;
      const itemType = aiItemType(world, id, effects);
      let shouldUse = false;
      let flags = 0;
      switch (itemType) {
        case "full-restore":
          if (mon.hp >= Math.trunc(mon.maxHp / 4)) break;
          if (mon.hp === 0) break;
          shouldUse = true;
          break;
        case "heal-hp": {
          const paramOffset = healHpParamOffset(world, effects);
          if (paramOffset === 0) break;
          if (mon.hp === 0) break;
          if (mon.hp < Math.trunc(mon.maxHp / 4) || mon.maxHp - mon.hp > (effects[paramOffset] ?? 0)) shouldUse = true;
          break;
        }
        case "cure-condition": {
          const c = (key: string) => world.c(key);
          const status1 = mon.status1;
          if (effects[3]! & c("ITEM3_SLEEP") && status1 & c("STATUS1_SLEEP")) {
            flags |= AI_ITEM_FLAG.HEAL_SLEEP;
            shouldUse = true;
          }
          if (effects[3]! & c("ITEM3_POISON") && (status1 & c("STATUS1_POISON") || status1 & c("STATUS1_TOXIC_POISON"))) {
            flags |= AI_ITEM_FLAG.HEAL_POISON;
            shouldUse = true;
          }
          if (effects[3]! & c("ITEM3_BURN") && status1 & c("STATUS1_BURN")) {
            flags |= AI_ITEM_FLAG.HEAL_BURN;
            shouldUse = true;
          }
          if (effects[3]! & c("ITEM3_FREEZE") && status1 & c("STATUS1_FREEZE")) {
            flags |= AI_ITEM_FLAG.HEAL_FREEZE;
            shouldUse = true;
          }
          if (effects[3]! & c("ITEM3_PARALYSIS") && status1 & c("STATUS1_PARALYSIS")) {
            flags |= AI_ITEM_FLAG.HEAL_PARALYSIS;
            shouldUse = true;
          }
          if (effects[3]! & c("ITEM3_CONFUSION") && mon.status2 & c("STATUS2_CONFUSION")) {
            flags |= AI_ITEM_FLAG.HEAL_CONFUSION;
            shouldUse = true;
          }
          break;
        }
        case "x-stat": {
          const c = (key: string) => world.c(key);
          if (world.disable(this.active).isFirstTurn === 0) break;
          if (effects[0]! & c("ITEM0_X_ATTACK")) flags |= AI_ITEM_FLAG.X_ATTACK;
          if (effects[1]! & c("ITEM1_X_DEFEND")) flags |= AI_ITEM_FLAG.X_DEFEND;
          if (effects[1]! & c("ITEM1_X_SPEED")) flags |= AI_ITEM_FLAG.X_SPEED;
          if (effects[2]! & c("ITEM2_X_SPATK")) flags |= AI_ITEM_FLAG.X_SPATK;
          if (effects[2]! & c("ITEM2_X_ACCURACY")) flags |= AI_ITEM_FLAG.X_ACCURACY;
          if (effects[0]! & c("ITEM0_DIRE_HIT")) flags |= AI_ITEM_FLAG.DIRE_HIT;
          shouldUse = true;
          break;
        }
        case "guard-spec":
          if (world.disable(this.active).isFirstTurn !== 0 && world.mistTimer(this.active) === 0) shouldUse = true;
          break;
        case "not-recognizable":
          return null;
      }
      if (shouldUse) {
        history.trainerItems[i] = null;
        return { kind: "item", item: name, itemType, flags, historyIndex: i };
      }
    }
    return null;
  }
}

/** GetAI_ItemType (recebe o id truncado em u8, como no decomp). */
function aiItemType(world: AiWorld, id: number, effects: readonly number[]): AiItemType {
  const c = (key: string) => world.c(key);
  if ((id & 0xff) === itemId(world.core.data, "full-restore")) return "full-restore";
  if (effects[4]! & c("ITEM4_HEAL_HP")) return "heal-hp";
  if (effects[3]! & c("ITEM3_STATUS_ALL")) return "cure-condition";
  if (effects[0]! & (c("ITEM0_DIRE_HIT") | c("ITEM0_X_ATTACK")) || effects[1] !== 0 || effects[2] !== 0) return "x-stat";
  if (effects[3]! & c("ITEM3_GUARD_SPEC")) return "guard-spec";
  return "not-recognizable";
}

/** GetItemEffectParamOffset(item, 4, ITEM4_HEAL_HP): os bits 0 e 1 do campo 4 (EV HP/Atk) vêm antes na lista de argumentos. */
function healHpParamOffset(world: AiWorld, effects: readonly number[]): number {
  const field4 = effects[4] ?? 0;
  if (!(field4 & world.c("ITEM4_HEAL_HP"))) return 0;
  let offset = 6;
  if (field4 & world.c("ITEM4_EV_HP")) offset++;
  if (field4 & world.c("ITEM4_EV_ATK")) offset++;
  return offset;
}

/** ModulateByTypeEffectiveness: multiplica *var (u8) pela tabela inteira (sem o corte do Foresight). */
function modulateByTypeEffectiveness(world: AiWorld, atkType: PokemonType, defType1: PokemonType, defType2: PokemonType, value: number): number {
  for (const entry of world.core.data.typeChart) {
    if (entry.attacker !== atkType) continue;
    const multiplier = Math.round(entry.multiplier * 10);
    if (entry.defender === defType1) value = Math.trunc((value * multiplier) / 10) & 0xff;
    if (entry.defender === defType2 && defType1 !== defType2) value = Math.trunc((value * multiplier) / 10) & 0xff;
  }
  return value;
}

/**
 * GetMostSuitableMonToSwitchInto: primeiro o tipo que mais apanha do oponente (bug: bestDmg < typeDmg) e que tenha um golpe
 * super efetivo; senão o que causa mais dano, com AI_CalcDmg sobre gCurrentMove (obsoleto) e bestDmg truncado em u8.
 */
export function getMostSuitableMonToSwitchInto(world: AiWorld, active: number, currentMove: number): number {
  const own = monToSwitchInto(world, active);
  if (own !== PARTY_SIZE) return own;
  let opposing: number;
  let battlerIn1: number;
  let battlerIn2: number;
  if (world.isDouble) {
    [battlerIn1, battlerIn2] = battlersIn(world, active);
    opposing = world.core.random() & 2;
    if (world.isAbsent(opposing)) opposing ^= 2;
  } else {
    opposing = world.dialect === "emerald" ? active ^ 1 : 0;
    battlerIn1 = active;
    battlerIn2 = active;
  }
  const party = world.party(active);
  const valid = (i: number) => {
    const mon = party[i];
    return !!mon && mon.hp !== 0 && !takenBy(world, active, i, battlerIn1) && !takenBy(world, active, i, battlerIn2);
  };
  const opposingTypes = world.mon(opposing).typeNames;
  let invalid = 0;
  while (invalid !== (1 << PARTY_SIZE) - 1) {
    let bestDmg = 0;
    let bestMon = PARTY_SIZE;
    for (let i = 0; i < PARTY_SIZE; i++) {
      if (valid(i) && !(invalid & (1 << i))) {
        const [type1, type2] = party[i]!.speciesTypes;
        let typeDmg = 10;
        if (opposingTypes) {
          typeDmg = modulateByTypeEffectiveness(world, opposingTypes[0], type1, type2, typeDmg);
          typeDmg = modulateByTypeEffectiveness(world, opposingTypes[1], type1, type2, typeDmg);
        }
        if (bestDmg < typeDmg) {
          bestDmg = typeDmg;
          bestMon = i;
        }
      } else {
        invalid |= 1 << i;
      }
    }
    if (bestMon !== PARTY_SIZE) {
      const found = party[bestMon]!.moves.some((move) => move !== 0 && world.typeCalc(move, active, opposing, 0).flags & MOVE_RESULT.SUPER_EFFECTIVE);
      if (found) return bestMon;
      invalid |= 1 << bestMon;
    } else {
      invalid = (1 << PARTY_SIZE) - 1;
    }
  }
  let bestDmg = 0;
  let bestMon = PARTY_SIZE;
  for (let i = 0; i < PARTY_SIZE; i++) {
    if (!valid(i)) continue;
    for (const move of party[i]!.moves) {
      let damage = 0;
      if (move !== 0 && world.movePower(move) !== 1) {
        damage = world.calcDamage(active, opposing, currentMove);
        damage = world.typeCalc(move, active, opposing, damage).damage;
      }
      if (bestDmg < damage) {
        bestDmg = damage & 0xff;
        bestMon = i;
      }
    }
  }
  return bestMon;
}

/** Primeiro membro vivo fora de campo (fallback de AI_TrySwitchOrUseItem e OpponentHandleChoosePokemon). */
function firstAvailable(world: AiWorld, active: number, includeChosen: boolean): number {
  const left = active & 1;
  const battler1 = left;
  const battler2 = world.isDouble ? left | 2 : left;
  const party = world.party(active);
  let i = 0;
  for (; i < PARTY_SIZE; i++) {
    const mon = party[i];
    if (!mon || mon.hp === 0) continue;
    const slot = world.slotOf(active, i);
    if (slot === world.fieldSlot(battler1) || slot === world.fieldSlot(battler2)) continue;
    if (includeChosen && (takenBy(world, active, i, battler1) || takenBy(world, active, i, battler2))) continue;
    break;
  }
  return i;
}

/** AI_TrySwitchOrUseItem (battle_ai_switch_items.c), chamado por OpponentHandleChooseAction. */
export function aiTrySwitchOrUseItem(world: AiWorld, active: number, currentMove: number): AiAction {
  const ai = new SwitchItemAi(world, active);
  if (ai.shouldSwitch()) {
    if (ai.aiMonToSwitchInto === PARTY_SIZE) {
      let chosen = getMostSuitableMonToSwitchInto(world, active, currentMove);
      if (chosen === PARTY_SIZE) chosen = firstAvailable(world, active, true);
      ai.aiMonToSwitchInto = chosen;
    }
    return { kind: "switch", partyIndex: ai.aiMonToSwitchInto };
  }
  const item = ai.shouldUseItem();
  if (item) return item;
  return { kind: "move" };
}

/** OpponentHandleChoosePokemon: substituto de um desmaio (ou do Baton Pass). */
export function opponentChoosePokemon(world: AiWorld, active: number, currentMove: number): number {
  let chosen = getMostSuitableMonToSwitchInto(world, active, currentMove);
  if (chosen === PARTY_SIZE) chosen = firstAvailable(world, active, false);
  return chosen;
}
