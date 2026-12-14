import type { SpriteVersionGroup } from "../../games.js";
import type { PokemonType } from "../../types.js";
import type { BattleDataSource } from "../data.js";
import { ABILITY_NAMES_BY_ID, AI_SCRIPT_DATA, ITEM_NAMES_BY_ID, MOVE_NAMES_BY_ID } from "./scripts.generated.js";

/**
 * Dialeto dos scripts de IA: Emerald usa o battle_ai_scripts.s do pokeemerald; FireRed/LeafGreen o do pokefirered.
 * Ruby/Sapphire não tem decomp local: usa o de FireRed/LeafGreen (os comandos e scripts de FRLG vêm de RS).
 */
export type AiDialect = "emerald" | "frlg";

export function aiDialectOf(versionGroup: SpriteVersionGroup): AiDialect {
  return versionGroup === "emerald" ? "emerald" : "frlg";
}

/** Nomes aceitos para os bits de aiFlags (AI_SCRIPT_* de include/constants/battle_ai.h de cada decomp). */
export type AiFlagName =
  | "CHECK_BAD_MOVE"
  | "TRY_TO_FAINT"
  | "CHECK_VIABILITY"
  | "SETUP_FIRST_TURN"
  | "RISKY"
  | "PREFER_STRONGEST_MOVE"
  | "PREFER_POWER_EXTREMES"
  | "PREFER_BATON_PASS"
  | "DOUBLE_BATTLE"
  | "HP_AWARE"
  | "TRY_SUNNY_DAY_START"
  | "UNKNOWN"
  | "ROAMING"
  | "SAFARI"
  | "FIRST_BATTLE";

/** PREFER_STRONGEST_MOVE (FRLG) e PREFER_POWER_EXTREMES (Emerald) são o mesmo bit 5; TRY_SUNNY_DAY_START = AI_SCRIPT_UNKNOWN no FRLG. */
const FLAG_ALIASES: Record<AiDialect, Partial<Record<AiFlagName, string>>> = {
  emerald: { PREFER_STRONGEST_MOVE: "PREFER_POWER_EXTREMES", UNKNOWN: "TRY_SUNNY_DAY_START" },
  frlg: { PREFER_POWER_EXTREMES: "PREFER_STRONGEST_MOVE", TRY_SUNNY_DAY_START: "UNKNOWN" },
};

export function aiFlagsValue(dialect: AiDialect, flags: number | readonly (AiFlagName | string)[]): number {
  if (typeof flags === "number") return flags >>> 0;
  let value = 0;
  for (const raw of flags) {
    const name = raw.replace(/^AI_SCRIPT_/, "").replace(/^AI_FLAG_/, "") as AiFlagName;
    const constant = FLAG_ALIASES[dialect][name] ?? name;
    const bit = aiConstant(dialect, "AI_SCRIPT_" + constant);
    value |= bit;
  }
  return value >>> 0;
}

export interface AiScriptBytes {
  bytes: Uint8Array;
  table: readonly number[];
  constants: Readonly<Record<string, number>>;
}

const decoded = new Map<AiDialect, AiScriptBytes>();

export function aiScript(dialect: AiDialect): AiScriptBytes {
  let entry = decoded.get(dialect);
  if (!entry) {
    const data = AI_SCRIPT_DATA[dialect];
    entry = { bytes: Uint8Array.from(Buffer.from(data.bytes, "base64")), table: data.table, constants: data.constants };
    decoded.set(dialect, entry);
  }
  return entry;
}

export function aiConstant(dialect: AiDialect, name: string): number {
  const value = AI_SCRIPT_DATA[dialect].constants[name];
  if (value === undefined) throw new Error("Constante " + name + " não existe no decomp (" + dialect + ").");
  return value;
}

export function constantOr(dialect: AiDialect, name: string, fallback: number): number {
  return AI_SCRIPT_DATA[dialect].constants[name] ?? fallback;
}

export const MOVE_NONE = 0;
export const ITEM_NONE = 0;
export const PARTY_SIZE = 6;

export function moveId(data: BattleDataSource, move: string | null | undefined): number {
  if (!move) return MOVE_NONE;
  return data.move(move)?.id ?? MOVE_NONE;
}

export function moveById(data: BattleDataSource, id: number) {
  const name = MOVE_NAMES_BY_ID[id];
  return name ? data.move(name) : undefined;
}

export function moveNameById(id: number): string | null {
  return MOVE_NAMES_BY_ID[id] || null;
}

/** gBattleMoves[move].effect como número (EFFECT_*); MOVE_NONE tem EFFECT_HIT (0). */
export function moveEffectId(dialect: AiDialect, data: BattleDataSource, id: number): number {
  const move = moveById(data, id);
  if (!move) return 0;
  return constantOr(dialect, "EFFECT_" + move.effect, 0);
}

export function typeId(dialect: AiDialect, type: PokemonType): number {
  return constantOr(dialect, "TYPE_" + type.toUpperCase(), 0);
}

const abilityIds = new Map<string, number>(ABILITY_NAMES_BY_ID.map((name, id) => [name, id] as const).filter(([name]) => name !== ""));

export function abilityId(ability: string | null | undefined): number {
  if (!ability) return 0;
  return abilityIds.get(ability) ?? 0;
}

export function abilityNameById(id: number): string | null {
  return ABILITY_NAMES_BY_ID[id] || null;
}

export function itemId(data: BattleDataSource, item: string | null | undefined): number {
  if (!item) return ITEM_NONE;
  return data.item(item)?.id ?? ITEM_NONE;
}

export function itemNameById(id: number): string | null {
  return ITEM_NAMES_BY_ID[id] || null;
}

export function holdEffectId(dialect: AiDialect, holdEffect: string | null | undefined): number {
  if (!holdEffect) return 0;
  return constantOr(dialect, "HOLD_EFFECT_" + holdEffect, 0);
}

/** GetItemHoldEffect(itemId). */
export function itemHoldEffectById(dialect: AiDialect, data: BattleDataSource, id: number): number {
  const name = itemNameById(id);
  return holdEffectId(dialect, name ? data.item(name)?.holdEffect : null);
}
