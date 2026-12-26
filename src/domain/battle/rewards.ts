import { abilityOf } from "../pokemon/stats.js";
import type { PokemonInstance } from "../pokemon/types.js";
import type { BattleCore } from "./core.js";
import { isTrainerState, sideOf, type AnyBattleState, type BattleState } from "./state.js";
import type { BattlerId } from "./types.js";

const MAX_PAYDAY = 0xffff;

/** sPickupItems (pokefirered battle_script_commands.c): o índice 15 (Belue Berry) sobra quando nenhuma chance passa. */
const FRLG_PICKUP: ReadonlyArray<readonly [string, number]> = [
  ["oran-berry", 15],
  ["cheri-berry", 25],
  ["chesto-berry", 35],
  ["pecha-berry", 45],
  ["rawst-berry", 55],
  ["aspear-berry", 65],
  ["persim-berry", 75],
  ["tm10", 80],
  ["pp-up", 85],
  ["rare-candy", 90],
  ["nugget", 95],
  ["spelon-berry", 96],
  ["pamtre-berry", 97],
  ["watmel-berry", 98],
  ["durin-berry", 99],
  ["belue-berry", 1],
];

/** sPickupItems (pokeruby battle_script_commands.c): o último (King's Rock) sobra quando nenhuma chance passa. */
const RS_PICKUP: ReadonlyArray<readonly [string, number]> = [
  ["super-potion", 30],
  ["full-heal", 40],
  ["ultra-ball", 50],
  ["rare-candy", 60],
  ["full-restore", 70],
  ["revive", 80],
  ["nugget", 90],
  ["protein", 95],
  ["pp-up", 99],
  ["kings-rock", 1],
];

/** sPickupItems / sRarePickupItems / sPickupProbabilities (pokeemerald battle_script_commands.c). */
const EMERALD_PICKUP = [
  "potion",
  "antidote",
  "super-potion",
  "great-ball",
  "repel",
  "escape-rope",
  "x-attack",
  "full-heal",
  "ultra-ball",
  "hyper-potion",
  "rare-candy",
  "protein",
  "revive",
  "hp-up",
  "full-restore",
  "max-revive",
  "pp-up",
  "max-elixir",
] as const;
const EMERALD_RARE_PICKUP = [
  "hyper-potion",
  "nugget",
  "kings-rock",
  "full-restore",
  "ether",
  "white-herb",
  "tm44",
  "elixir",
  "tm01",
  "leftovers",
  "tm26",
] as const;
const EMERALD_PICKUP_PROBABILITIES = [30, 40, 50, 60, 70, 80, 90, 94, 98] as const;

export interface BattleWonRewards {
  money: number;
}

/** MOVE_EFFECT_PAYDAY: só o lado do jogador acumula nível × 5, travado em 0xFFFF. */
export function scatterPayDay(core: BattleCore, attacker: BattlerId): void {
  const state = core.state;
  if (isTrainerState(state)) {
    const npc = state.npc;
    if (!npc || sideOf(attacker) !== "player") return;
    npc.paydayMoney = Math.min(npc.paydayMoney + core.combatant(attacker).level * 5, MAX_PAYDAY);
    return;
  }
  if (attacker !== "player") return;
  const total = (state.paydayMoney ?? 0) + core.combatant(attacker).level * 5;
  state.paydayMoney = Math.min(total, MAX_PAYDAY);
}

/**
 * HOLD_EFFECT_DOUBLE_PRIZE em ITEMEFFECT_ON_SWITCH_IN: no Emerald só conta se o portador for do jogador;
 * em FireRed/LeafGreen e Ruby/Sapphire qualquer batalhador liga o multiplicador.
 */
export function amuletCoinOnSwitchIn(state: AnyBattleState, side: BattlerId): void {
  if (state.versionGroup === "emerald" && sideOf(side) !== "player") return;
  if (isTrainerState(state)) {
    if (state.npc) state.npc.moneyMultiplier = 2;
    return;
  }
  state.moneyMultiplier = 2;
}

/** BattleScript_PayDayMoneyAndPickUpItems: givepaydaymoney e pickup ao vencer uma batalha selvagem. */
export function battleWonRewards(core: BattleCore): BattleWonRewards {
  const state = core.state as BattleState;
  let money = 0;
  if (state.paydayMoney) {
    money = state.paydayMoney * (state.moneyMultiplier ?? 1);
    core.message("payday-money", { amount: money });
  }
  // Cmd_pickup: na Battle Pike ninguém acha nada
  if (state.frontier !== "pike") pickup(core);
  return { money };
}

/** Cmd_pickup: Pokémon com Pickup e sem item têm 1/10 de chance de achar um item. */
export function pickup(core: BattleCore, party: PokemonInstance[] = (core.state as BattleState).party): void {
  const state = core.state;
  const pyramid = isTrainerState(state) ? state.npc?.pyramid : state.pyramid;
  party.forEach((instance, partyIndex) => {
    const species = core.data.species(instance.species);
    if (!species || instance.heldItem || abilityOf(instance, species) !== "pickup") return;
    if (core.random() % 10 !== 0) return;
    const roll = core.random() % 100;
    // GetBattlePyramidPickupItemId
    const item = pyramid ? pyramid.pickup.items[pyramid.pickup.chances.findIndex((chance) => chance > roll)]! : pickupItem(state.rubySapphire ? "ruby-sapphire" : state.versionGroup, roll, instance.level);
    instance.heldItem = item;
    core.message("picked-up", { partyIndex, item });
  });
}

export function pickupItem(versionGroup: BattleState["versionGroup"], roll: number, level: number): string {
  if (versionGroup === "emerald") return emeraldPickupItem(roll, level);
  const table = versionGroup === "firered-leafgreen" ? FRLG_PICKUP : RS_PICKUP;
  const index = table.findIndex(([, chance], i) => i < table.length - 1 && chance > roll);
  return table[index === -1 ? table.length - 1 : index]![0];
}

function emeraldPickupItem(roll: number, level: number): string {
  const lvl = Math.min(Math.floor((level - 1) / 10), 9);
  for (let j = 0; j < EMERALD_PICKUP_PROBABILITIES.length; j++) {
    if (EMERALD_PICKUP_PROBABILITIES[j]! > roll) return EMERALD_PICKUP[lvl + j]!;
    if (roll === 99 || roll === 98) return EMERALD_RARE_PICKUP[lvl + (99 - roll)]!;
  }
  return EMERALD_PICKUP[lvl + EMERALD_PICKUP_PROBABILITIES.length - 1]!;
}
