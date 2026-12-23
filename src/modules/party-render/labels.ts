import type { BattleRenderVersionGroup } from "../battle-render/assets.js";

// Textos da tela de Pokémon em pt-BR.
// gText_ChoosePokemon ("Choose a POKéMON.") e gText_ChoosePokemonCancel ("Choose POKéMON or CANCEL.", quando só resta
// um Pokémon de pé: ShouldUseChooseMonText). Botão: gFameCheckerText_Cancel (FRLG) / gText_Cancel (Emerald), como a Mochila.
export const PARTY_TEXT: Record<BattleRenderVersionGroup, { chooseMon: string; chooseMonOrCancel: string; cancel: string }> = {
  "firered-leafgreen": { chooseMon: "Escolha um POKéMON.", chooseMonOrCancel: "Escolha POKéMON ou CANCELAR.", cancel: "CANCELAR" },
  emerald: { chooseMon: "Escolha um POKéMON.", chooseMonOrCancel: "Escolha POKéMON ou CANCELAR.", cancel: "CANCELAR" },
};

// sDescriptionStringTable: gText_Able3 ("ABLE!"), gText_NotAble2 ("NOT ABLE!"), gText_Learned, gText_NoUse e
// gText_TeachWhichPokemon ("Teach which POKéMON?").
export const PARTY_DESCRIPTIONS = { able: "APTO!", notAble: "NÃO APTO!", learned: "APRENDIDO", noUse: "Sem uso.", teachWhich: "Ensinar a qual POKéMON?", ableToBattle: "APTO", notAbleToBattle: "NÃO APTO", have: "TEM ITEM", dontHave: "SEM ITEM" } as const;
