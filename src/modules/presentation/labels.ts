import type { StatKey } from "../../domain/stats.js";
import type { MoveCategory, PokemonType } from "../../domain/types.js";

export const TYPE_LABELS: Record<PokemonType, string> = {
  normal: "Normal",
  fighting: "Lutador",
  flying: "Voador",
  poison: "Venenoso",
  ground: "Terrestre",
  rock: "Pedra",
  bug: "Inseto",
  ghost: "Fantasma",
  steel: "Aço",
  mystery: "???",
  fire: "Fogo",
  water: "Água",
  grass: "Planta",
  electric: "Elétrico",
  psychic: "Psíquico",
  ice: "Gelo",
  dragon: "Dragão",
  dark: "Sombrio",
};

export const STAT_LABELS: Record<StatKey, string> = {
  hp: "PS",
  attack: "Ataque",
  defense: "Defesa",
  spAttack: "At. Esp.",
  spDefense: "Def. Esp.",
  speed: "Velocidade",
};

export const CATEGORY_LABELS: Record<MoveCategory, string> = {
  physical: "Físico",
  special: "Especial",
  status: "Status",
};

export const GROWTH_LABELS: Record<string, string> = {
  "medium-fast": "Médio-rápido",
  erratic: "Errático",
  fluctuating: "Flutuante",
  "medium-slow": "Médio-lento",
  fast: "Rápido",
  slow: "Lento",
};

export const EGG_GROUP_LABELS: Record<string, string> = {
  monster: "Monstro",
  "water-1": "Água 1",
  "water-2": "Água 2",
  "water-3": "Água 3",
  bug: "Inseto",
  flying: "Voador",
  field: "Campo",
  fairy: "Fada",
  grass: "Planta",
  "human-like": "Humanoide",
  mineral: "Mineral",
  amorphous: "Amorfo",
  ditto: "Ditto",
  dragon: "Dragão",
  "no-eggs-discovered": "Desconhecido",
};

export const POCKET_LABELS: Record<string, string> = {
  items: "Itens",
  "key-items": "Itens-chave",
  "poke-balls": "Poké Balls",
  "tm-hm": "TMs e HMs",
  berries: "Berries",
};

export const TYPE_COLORS: Record<PokemonType, number> = {
  normal: 0xa8a878,
  fighting: 0xc03028,
  flying: 0xa890f0,
  poison: 0xa040a0,
  ground: 0xe0c068,
  rock: 0xb8a038,
  bug: 0xa8b820,
  ghost: 0x705898,
  steel: 0xb8b8d0,
  mystery: 0x68a090,
  fire: 0xf08030,
  water: 0x6890f0,
  grass: 0x78c850,
  electric: 0xf8d030,
  psychic: 0xf85888,
  ice: 0x98d8d8,
  dragon: 0x7038f8,
  dark: 0x705848,
};

export function genderLabel(genderRate: number): string {
  if (genderRate === -1) return "Sem gênero";
  const female = (genderRate / 8) * 100;
  return `♂ ${100 - female}% · ♀ ${female}%`;
}
