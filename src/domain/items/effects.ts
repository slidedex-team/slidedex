import type { SpriteVersionGroup } from "../games.js";

// Máscaras de include/constants/item_effects.h (iguais no pokeemerald e no pokefirered).
export const ITEM0_SACRED_ASH = 0x40;
export const ITEM3_CONFUSION = 0x1;
export const ITEM3_PARALYSIS = 0x2;
export const ITEM3_FREEZE = 0x4;
export const ITEM3_BURN = 0x8;
export const ITEM3_POISON = 0x10;
export const ITEM3_SLEEP = 0x20;
export const ITEM3_LEVEL_UP = 0x40;
export const ITEM3_STATUS_ALL = ITEM3_CONFUSION | ITEM3_PARALYSIS | ITEM3_FREEZE | ITEM3_BURN | ITEM3_POISON | ITEM3_SLEEP;
export const ITEM4_EV_HP = 0x1;
export const ITEM4_EV_ATK = 0x2;
export const ITEM4_HEAL_HP = 0x4;
export const ITEM4_HEAL_PP = 0x8;
export const ITEM4_HEAL_PP_ONE = 0x10;
export const ITEM4_PP_UP = 0x20;
export const ITEM4_REVIVE = 0x40;
export const ITEM4_EVO_STONE = 0x80;
export const ITEM5_EV_DEF = 0x1;
export const ITEM5_EV_SPEED = 0x2;
export const ITEM5_EV_SPDEF = 0x4;
export const ITEM5_EV_SPATK = 0x8;
export const ITEM5_PP_MAX = 0x10;
export const ITEM5_FRIENDSHIP_LOW = 0x20;
export const ITEM5_FRIENDSHIP_MID = 0x40;
export const ITEM5_FRIENDSHIP_HIGH = 0x80;
export const ITEM5_FRIENDSHIP_ALL = ITEM5_FRIENDSHIP_LOW | ITEM5_FRIENDSHIP_MID | ITEM5_FRIENDSHIP_HIGH;
export const ITEM_EFFECT_ARG_START = 6;
export const ITEM6_HEAL_HP_FULL = 0xff;
export const ITEM6_HEAL_HP_HALF = 0xfe;
export const ITEM6_HEAL_HP_LVL_UP = 0xfd;
export const ITEM6_HEAL_PP_FULL = 0x7f;
export const ITEM6_ADD_EV = 10;
export const ITEM6_SUBTRACT_EV = -10;
export const EV_ITEM_RAISE_LIMIT = 100;
export const MAX_TOTAL_EVS = 510;

/**
 * Bytes de um gItemEffect_* (bytes 0–5 são flags, 6 em diante são argumentos na ordem em que
 * PokemonUseItemEffects os consome). Argumentos de amizade e de EV ficam com sinal (s8 no jogo).
 */
export type ItemEffectBytes = readonly number[];

/** Como o item é usado fora da batalha (fieldUseFunc em src/data/items.h / items.json dos decomps). */
export type FieldUse = "medicine" | "pp-recovery" | "pp-up" | "rare-candy" | "evolution-stone" | "reduce-ev";

export interface FieldItem {
  use: FieldUse;
  effect: ItemEffectBytes;
}

function bytes(flags: Partial<Record<0 | 1 | 2 | 3 | 4 | 5, number>>, ...args: number[]): ItemEffectBytes {
  return [flags[0] ?? 0, flags[1] ?? 0, flags[2] ?? 0, flags[3] ?? 0, flags[4] ?? 0, flags[5] ?? 0, ...args];
}

const VITAMIN_FRIENDSHIP = [5, 3, 2] as const;
const EV_BERRY_FRIENDSHIP = [10, 5, 2] as const;

const healHp = (amount: number): FieldItem => ({ use: "medicine", effect: bytes({ 4: ITEM4_HEAL_HP }, amount) });
const cure = (mask: number): FieldItem => ({ use: "medicine", effect: bytes({ 3: mask }) });
const vitamin = (flags: Partial<Record<4 | 5, number>>): FieldItem => ({
  use: "medicine",
  effect: bytes({ 4: flags[4] ?? 0, 5: (flags[5] ?? 0) | ITEM5_FRIENDSHIP_ALL }, ITEM6_ADD_EV, ...VITAMIN_FRIENDSHIP),
});
const evBerry = (flags: Partial<Record<4 | 5, number>>): FieldItem => ({
  use: "reduce-ev",
  effect: bytes({ 4: flags[4] ?? 0, 5: (flags[5] ?? 0) | ITEM5_FRIENDSHIP_ALL }, ITEM6_SUBTRACT_EV, ...EV_BERRY_FRIENDSHIP),
});
const stone: FieldItem = { use: "evolution-stone", effect: bytes({ 4: ITEM4_EVO_STONE }) };

/**
 * gItemEffectTable (src/data/pokemon/item_effects.h), só com os itens que têm uso fora da batalha.
 * X Attack/Defend/Speed/Accuracy/Special, Guard Spec, Dire Hit, Yellow/Red Flute e Persim Berry são
 * ItemUseOutOfBattle_CannotUse (FRLG: FieldUseFunc_OakStopsYou). Enigma Berry (dados do e-Reader) fica de fora.
 * O Sacred Ash vale para a equipe inteira (ItemUseCB_SacredAsh em party_menu.c): quem chama passa por cada Pokémon.
 */
const COMMON_ITEMS: Record<string, FieldItem> = {
  potion: healHp(20),
  antidote: cure(ITEM3_POISON),
  "burn-heal": cure(ITEM3_BURN),
  "ice-heal": cure(ITEM3_FREEZE),
  awakening: cure(ITEM3_SLEEP),
  "paralyze-heal": cure(ITEM3_PARALYSIS),
  "full-restore": { use: "medicine", effect: bytes({ 3: ITEM3_STATUS_ALL, 4: ITEM4_HEAL_HP }, ITEM6_HEAL_HP_FULL) },
  "max-potion": healHp(ITEM6_HEAL_HP_FULL),
  "hyper-potion": healHp(200),
  "super-potion": healHp(50),
  "full-heal": cure(ITEM3_STATUS_ALL),
  revive: { use: "medicine", effect: bytes({ 4: ITEM4_REVIVE | ITEM4_HEAL_HP }, ITEM6_HEAL_HP_HALF) },
  "max-revive": { use: "medicine", effect: bytes({ 4: ITEM4_REVIVE | ITEM4_HEAL_HP }, ITEM6_HEAL_HP_FULL) },
  "fresh-water": healHp(50),
  "soda-pop": healHp(60),
  lemonade: healHp(80),
  "moomoo-milk": healHp(100),
  "energy-powder": { use: "medicine", effect: bytes({ 4: ITEM4_HEAL_HP, 5: ITEM5_FRIENDSHIP_ALL }, 50, -5, -5, -10) },
  "energy-root": { use: "medicine", effect: bytes({ 4: ITEM4_HEAL_HP, 5: ITEM5_FRIENDSHIP_ALL }, 200, -10, -10, -15) },
  "heal-powder": { use: "medicine", effect: bytes({ 3: ITEM3_STATUS_ALL, 5: ITEM5_FRIENDSHIP_ALL }, -5, -5, -10) },
  "revival-herb": {
    use: "medicine",
    effect: bytes({ 4: ITEM4_REVIVE | ITEM4_HEAL_HP, 5: ITEM5_FRIENDSHIP_ALL }, ITEM6_HEAL_HP_FULL, -15, -15, -20),
  },
  ether: { use: "pp-recovery", effect: bytes({ 4: ITEM4_HEAL_PP_ONE | ITEM4_HEAL_PP }, 10) },
  "max-ether": { use: "pp-recovery", effect: bytes({ 4: ITEM4_HEAL_PP_ONE | ITEM4_HEAL_PP }, ITEM6_HEAL_PP_FULL) },
  elixir: { use: "pp-recovery", effect: bytes({ 4: ITEM4_HEAL_PP }, 10) },
  "max-elixir": { use: "pp-recovery", effect: bytes({ 4: ITEM4_HEAL_PP }, ITEM6_HEAL_PP_FULL) },
  "lava-cookie": cure(ITEM3_STATUS_ALL),
  "blue-flute": cure(ITEM3_SLEEP),
  "berry-juice": healHp(20),
  "sacred-ash": { use: "medicine", effect: bytes({ 0: ITEM0_SACRED_ASH, 4: ITEM4_REVIVE | ITEM4_HEAL_HP }, ITEM6_HEAL_HP_FULL) },
  "hp-up": vitamin({ 4: ITEM4_EV_HP }),
  protein: vitamin({ 4: ITEM4_EV_ATK }),
  iron: vitamin({ 5: ITEM5_EV_DEF }),
  carbos: vitamin({ 5: ITEM5_EV_SPEED }),
  calcium: vitamin({ 5: ITEM5_EV_SPATK }),
  "rare-candy": {
    use: "rare-candy",
    effect: bytes({ 3: ITEM3_LEVEL_UP, 4: ITEM4_REVIVE | ITEM4_HEAL_HP, 5: ITEM5_FRIENDSHIP_ALL }, ITEM6_HEAL_HP_LVL_UP, ...VITAMIN_FRIENDSHIP),
  },
  "pp-up": { use: "pp-up", effect: bytes({ 4: ITEM4_PP_UP, 5: ITEM5_FRIENDSHIP_ALL }, ...VITAMIN_FRIENDSHIP) },
  zinc: vitamin({ 5: ITEM5_EV_SPDEF }),
  "pp-max": { use: "pp-up", effect: bytes({ 5: ITEM5_PP_MAX | ITEM5_FRIENDSHIP_ALL }, ...VITAMIN_FRIENDSHIP) },
  "sun-stone": stone,
  "moon-stone": stone,
  "fire-stone": stone,
  "thunder-stone": stone,
  "water-stone": stone,
  "leaf-stone": stone,
  "cheri-berry": cure(ITEM3_PARALYSIS),
  "chesto-berry": cure(ITEM3_SLEEP),
  "pecha-berry": cure(ITEM3_POISON),
  "rawst-berry": cure(ITEM3_BURN),
  "aspear-berry": cure(ITEM3_FREEZE),
  "leppa-berry": { use: "pp-recovery", effect: bytes({ 4: ITEM4_HEAL_PP_ONE | ITEM4_HEAL_PP }, 10) },
  "oran-berry": healHp(10),
  "lum-berry": cure(ITEM3_STATUS_ALL),
  "sitrus-berry": healHp(30),
};

/** Só o Emerald tem gItemEffect_PomegBerry...TamatoBerry (ItemUseOutOfBattle_ReduceEV). */
const EMERALD_ITEMS: Record<string, FieldItem> = {
  "pomeg-berry": evBerry({ 4: ITEM4_EV_HP }),
  "kelpsy-berry": evBerry({ 4: ITEM4_EV_ATK }),
  "qualot-berry": evBerry({ 5: ITEM5_EV_DEF }),
  "hondew-berry": evBerry({ 5: ITEM5_EV_SPATK }),
  "grepa-berry": evBerry({ 5: ITEM5_EV_SPDEF }),
  "tamato-berry": evBerry({ 5: ITEM5_EV_SPEED }),
};

/**
 * Efeito de campo do item na versão do Pokémon. Ruby/Sapphire usa a tabela do Emerald (o pret
 * pokeruby não está entre as fontes fixadas).
 */
export function fieldItem(name: string, versionGroup: SpriteVersionGroup): FieldItem | undefined {
  return COMMON_ITEMS[name] ?? (versionGroup === "firered-leafgreen" ? undefined : EMERALD_ITEMS[name]);
}

export const FLUTES: readonly string[] = ["blue-flute", "yellow-flute", "red-flute"];
