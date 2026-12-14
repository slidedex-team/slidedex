import type { EmojiRegistry } from "./EmojiRegistry.js";
import { barFilledPixels, hpBarColor } from "../battle-render/layout.js";

export type HpBarColor = "green" | "yellow" | "red";

/**
 * A barra de HP do jogo (rótulo "HP" + borda + 6 tiles de 8 px + ponta) dividida em 5 emojis quadrados de 16 px:
 * label = "HP"; a = borda + tile 1; b = dois tiles (2-3 e 4-5); c = tile 6 + ponta.
 */
export const HP_SEGMENTS = [
  { key: "a", tiles: 1 },
  { key: "b", tiles: 2 },
  { key: "b", tiles: 2 },
  { key: "c", tiles: 1 },
] as const;

const COLOR_KEYS: Record<HpBarColor, string> = { green: "g", yellow: "y", red: "r" };

export const HP_LABEL_EMOJI = "hp_label";

export function hpSegmentEmojiName(key: string, level: number, color: HpBarColor): string {
  return level === 0 ? `hp_${key}0` : `hp_${key}${level}${COLOR_KEYS[color]}`;
}

/** Nomes dos emojis para hp/maxHp, com os pixels e a cor calculados como a barra da batalha (6 tiles = 48 px). */
export function hpBarEmojiNames(hp: number, maxHp: number): string[] {
  const { perTile, total } = barFilledPixels(hp, maxHp, 6);
  const color = hpBarColor(total);
  const names = [HP_LABEL_EMOJI];
  let tile = 0;
  for (const segment of HP_SEGMENTS) {
    const level = perTile.slice(tile, tile + segment.tiles).reduce((sum, value) => sum + value, 0);
    names.push(hpSegmentEmojiName(segment.key, level, color));
    tile += segment.tiles;
  }
  return names;
}

/** Todos os emojis que precisam existir: rótulo + cada nível de cada segmento em cada cor. */
export function allHpBarEmojis(): { name: string; key: string; level: number; color: HpBarColor | null }[] {
  const list: { name: string; key: string; level: number; color: HpBarColor | null }[] = [{ name: HP_LABEL_EMOJI, key: "label", level: 0, color: null }];
  for (const [key, tiles] of [["a", 1], ["b", 2], ["c", 1]] as const) {
    list.push({ name: hpSegmentEmojiName(key, 0, "green"), key, level: 0, color: null });
    for (const color of ["green", "yellow", "red"] as const) {
      for (let level = 1; level <= tiles * 8; level++) list.push({ name: hpSegmentEmojiName(key, level, color), key, level, color });
    }
  }
  return list;
}

/** Barra de HP do jogo em emojis (rótulo HP + 48 px); sem os emojis no manifesto, cai nos quadrados coloridos. */
export function hpBar(emojis: EmojiRegistry, hp: number, maxHp: number, segments = 10): string {
  const parts = hpBarEmojiNames(hp, maxHp).map((name) => emojis.ui(name));
  if (parts.every(Boolean)) return parts.join("");
  const filled = hp <= 0 ? 0 : Math.max(1, Math.round((hp / maxHp) * segments));
  const pixels = Math.ceil((hp * 48) / maxHp);
  const color = pixels > 24 ? "🟩" : pixels > 9 ? "🟨" : "🟥";
  return color.repeat(filled) + "⬛".repeat(segments - filled);
}
