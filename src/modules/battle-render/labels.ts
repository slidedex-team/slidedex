import type { PokemonType } from "../../domain/types.js";
import { TYPE_LABELS } from "../presentation/labels.js";

// Textos da interface de batalha em pt-BR. A marcação segue font.ts ({CLEAR_TO n} = gText_BattleMenu).
export const BATTLE_TEXT = {
  actionPrompt: (name: string) => "O que " + name + "\nvai fazer?",
  actionMenu: "LUTAR{CLEAR_TO 56}MOCHILA\nPOKéMON{CLEAR_TO 56}FUGIR",
  pp: "PP ",
  type: "TIPO/",
  noMove: "-",
};

export function typeLabel(type: PokemonType): string {
  return TYPE_LABELS[type].toUpperCase();
}
