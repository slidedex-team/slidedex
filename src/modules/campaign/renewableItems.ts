import { randomCall } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";
import type { CampaignState } from "./state.js";

/**
 * sRenewableHiddenItems (src/renewable_hidden_items.c): os itens escondidos que voltam a aparecer. Cada grupo tem os
 * raros (10%), os incomuns (30%) e os comuns (60%), pelas flags FLAG_HIDDEN_ITEM_*.
 */
const RENEWABLE_HIDDEN_ITEMS: { map: string; rare: string[]; uncommon: string[]; common: string[] }[] = [
  { map: "MAP_ROUTE20", rare: [], uncommon: ["ROUTE20_STARDUST"], common: [] },
  { map: "MAP_ROUTE21_NORTH", rare: [], uncommon: ["ROUTE21_NORTH_PEARL"], common: [] },
  { map: "MAP_UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL", rare: ["UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_ETHER"], uncommon: ["UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_POTION", "UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_ANTIDOTE", "UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_PARALYZE_HEAL", "UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_AWAKENING", "UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_BURN_HEAL", "UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL_ICE_HEAL"], common: [] },
  { map: "MAP_UNDERGROUND_PATH_EAST_WEST_TUNNEL", rare: ["UNDERGROUND_PATH_EAST_WEST_TUNNEL_ETHER"], uncommon: ["UNDERGROUND_PATH_EAST_WEST_TUNNEL_POTION", "UNDERGROUND_PATH_EAST_WEST_TUNNEL_ANTIDOTE", "UNDERGROUND_PATH_EAST_WEST_TUNNEL_PARALYZE_HEAL", "UNDERGROUND_PATH_EAST_WEST_TUNNEL_AWAKENING", "UNDERGROUND_PATH_EAST_WEST_TUNNEL_BURN_HEAL", "UNDERGROUND_PATH_EAST_WEST_TUNNEL_ICE_HEAL"], common: [] },
  { map: "MAP_SEVEN_ISLAND_TANOBY_RUINS", rare: ["SEVEN_ISLAND_TANOBY_RUINS_HEART_SCALE_4", "SEVEN_ISLAND_TANOBY_RUINS_HEART_SCALE", "SEVEN_ISLAND_TANOBY_RUINS_HEART_SCALE_2", "SEVEN_ISLAND_TANOBY_RUINS_HEART_SCALE_3"], uncommon: [], common: [] },
  { map: "MAP_MT_MOON_B1F", rare: ["MT_MOON_B1F_TINY_MUSHROOM", "MT_MOON_B1F_TINY_MUSHROOM_2", "MT_MOON_B1F_TINY_MUSHROOM_3", "MT_MOON_B1F_BIG_MUSHROOM", "MT_MOON_B1F_BIG_MUSHROOM_2", "MT_MOON_B1F_BIG_MUSHROOM_3"], uncommon: ["MT_MOON_B1F_TINY_MUSHROOM", "MT_MOON_B1F_TINY_MUSHROOM_2", "MT_MOON_B1F_TINY_MUSHROOM_3"], common: [] },
  { map: "MAP_THREE_ISLAND_BERRY_FOREST", rare: ["THREE_ISLAND_BERRY_FOREST_BLUK_BERRY", "THREE_ISLAND_BERRY_FOREST_WEPEAR_BERRY", "THREE_ISLAND_BERRY_FOREST_ORAN_BERRY", "THREE_ISLAND_BERRY_FOREST_CHERI_BERRY", "THREE_ISLAND_BERRY_FOREST_ASPEAR_BERRY", "THREE_ISLAND_BERRY_FOREST_PERSIM_BERRY", "THREE_ISLAND_BERRY_FOREST_PINAP_BERRY", "THREE_ISLAND_BERRY_FOREST_LUM_BERRY"], uncommon: ["THREE_ISLAND_BERRY_FOREST_BLUK_BERRY", "THREE_ISLAND_BERRY_FOREST_WEPEAR_BERRY", "THREE_ISLAND_BERRY_FOREST_ORAN_BERRY", "THREE_ISLAND_BERRY_FOREST_CHERI_BERRY", "THREE_ISLAND_BERRY_FOREST_ASPEAR_BERRY", "THREE_ISLAND_BERRY_FOREST_PERSIM_BERRY", "THREE_ISLAND_BERRY_FOREST_PINAP_BERRY"], common: ["THREE_ISLAND_BERRY_FOREST_RAZZ_BERRY", "THREE_ISLAND_BERRY_FOREST_NANAB_BERRY", "THREE_ISLAND_BERRY_FOREST_CHESTO_BERRY", "THREE_ISLAND_BERRY_FOREST_PECHA_BERRY", "THREE_ISLAND_BERRY_FOREST_RAWST_BERRY"] },
  { map: "MAP_ONE_ISLAND_TREASURE_BEACH", rare: ["ONE_ISLAND_TREASURE_BEACH_ULTRA_BALL", "ONE_ISLAND_TREASURE_BEACH_ULTRA_BALL_2", "ONE_ISLAND_TREASURE_BEACH_STAR_PIECE", "ONE_ISLAND_TREASURE_BEACH_BIG_PEARL"], uncommon: ["ONE_ISLAND_TREASURE_BEACH_STARDUST", "ONE_ISLAND_TREASURE_BEACH_STARDUST_2", "ONE_ISLAND_TREASURE_BEACH_PEARL", "ONE_ISLAND_TREASURE_BEACH_PEARL_2", "ONE_ISLAND_TREASURE_BEACH_ULTRA_BALL", "ONE_ISLAND_TREASURE_BEACH_ULTRA_BALL_2"], common: ["ONE_ISLAND_TREASURE_BEACH_ULTRA_BALL", "ONE_ISLAND_TREASURE_BEACH_ULTRA_BALL_2"] },
  { map: "MAP_THREE_ISLAND_BOND_BRIDGE", rare: [], uncommon: ["THREE_ISLAND_BOND_BRIDGE_PEARL", "THREE_ISLAND_BOND_BRIDGE_STARDUST"], common: [] },
  { map: "MAP_FOUR_ISLAND", rare: [], uncommon: ["FOUR_ISLAND_PEARL"], common: ["FOUR_ISLAND_ULTRA_BALL"] },
  { map: "MAP_FIVE_ISLAND_MEMORIAL_PILLAR", rare: ["FIVE_ISLAND_MEMORIAL_PILLAR_BIG_PEARL"], uncommon: [], common: [] },
  { map: "MAP_FIVE_ISLAND_RESORT_GORGEOUS", rare: ["FIVE_ISLAND_RESORT_GORGEOUS_NEST_BALL", "FIVE_ISLAND_RESORT_GORGEOUS_STAR_PIECE"], uncommon: ["FIVE_ISLAND_RESORT_GORGEOUS_STARDUST", "FIVE_ISLAND_RESORT_GORGEOUS_STARDUST_2"], common: [] },
  { map: "MAP_SIX_ISLAND_OUTCAST_ISLAND", rare: ["SIX_ISLAND_OUTCAST_ISLAND_STAR_PIECE", "SIX_ISLAND_OUTCAST_ISLAND_NET_BALL"], uncommon: [], common: [] },
  { map: "MAP_SIX_ISLAND_GREEN_PATH", rare: [], uncommon: [], common: ["SIX_ISLAND_GREEN_PATH_ULTRA_BALL"] },
  { map: "MAP_SEVEN_ISLAND_TRAINER_TOWER", rare: ["SEVEN_ISLAND_TRAINER_TOWER_BIG_PEARL"], uncommon: ["SEVEN_ISLAND_TRAINER_TOWER_PEARL"], common: [] },
];

/** Passos (VAR_RENEWABLE_ITEM_STEP_COUNTER) até os itens poderem voltar. */
export const RENEWABLE_ITEM_STEPS = 1500;
const STEP_VAR = "VAR_RENEWABLE_ITEM_STEP_COUNTER";

const flagOf = (name: string) => "FLAG_HIDDEN_ITEM_" + name;

/** SetAllRenewableItemFlags: todos os itens do grupo somem (o jogo novo começa assim, e antes de cada sorteio). */
export function renewableItemFlags(): string[] {
  return [...new Set(RENEWABLE_HIDDEN_ITEMS.flatMap((group) => [...group.rare, ...group.uncommon, ...group.common]).map(flagOf))];
}

/** IncrementRenewableHiddenItemStepCounter: conta os passos até 1500. */
export function renewableItemStep(state: CampaignState, steps: number): void {
  const counted = Number(state.vars[STEP_VAR] ?? 0);
  if (counted < RENEWABLE_ITEM_STEPS) state.vars[STEP_VAR] = Math.min(RENEWABLE_ITEM_STEPS, counted + steps);
}

/**
 * TryRegenerateRenewableHiddenItems (LoadMapFromWarp e LoadMapFromCameraTransition): entrando num dos mapas da tabela
 * depois de 1500 passos, o contador zera, todos somem e cada grupo sorteia de novo quais aparecem (SampleRenewableItemFlags).
 */
export function tryRegenerateRenewableHiddenItems(state: CampaignState, mapId: string, rng: Rng): void {
  if (!RENEWABLE_HIDDEN_ITEMS.some((group) => group.map === mapId)) return;
  if (Number(state.vars[STEP_VAR] ?? 0) < RENEWABLE_ITEM_STEPS) return;
  state.vars[STEP_VAR] = 0;
  const hidden = new Set([...state.flags, ...renewableItemFlags()]);
  for (const group of RENEWABLE_HIDDEN_ITEMS) {
    const roll = randomCall(rng) % 100;
    const shown = roll >= 90 ? group.rare : roll >= 60 ? group.uncommon : group.common;
    for (const name of shown) hidden.delete(flagOf(name));
  }
  state.flags = [...hidden];
}
