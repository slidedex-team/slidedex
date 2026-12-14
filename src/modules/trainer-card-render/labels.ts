import type { TrainerCardVersionGroup } from "./assets.js";

// Textos do Cartão de Treinador em pt-BR (src/strings.c dos decomps). "TRAINER CARD", "BADGES" e "TRAINER" do FRLG
// e "TRAINER CARD"/"BADGES" do Emerald fazem parte dos tiles do cartão (tiles.png) e ficam como no jogo.
// A marcação segue battle-render/font.ts ({CLEAR_TO n}); ã/õ perdem o til na fonte do jogo (CHAR_FALLBACKS).
export interface TrainerCardText {
  /** gText_TrainerCardName ("NAME: "), seguido do nome do jogador. */
  name: string;
  /** gText_TrainerCardIDNo ("IDNo."), seguido do ID com 5 dígitos. */
  idNo: string;
  /** gText_TrainerCardMoney ("MONEY"). */
  money: string;
  /** gText_TrainerCardPokedex ("POKéDEX"). */
  pokedex: string;
  /** gText_TrainerCardTime ("TIME"). */
  time: string;
  /** gText_HallOfFameDebut ("HALL OF FAME DEBUT  "). */
  hallOfFameDebut: string;
  /** gText_LinkBattles ("LINK BATTLES"). */
  linkBattles: string;
  /** Vitórias/derrotas: FRLG gText_WinLossRatio ("W:{CLEAR_TO 0x30}L:"), Emerald gText_WinsLosses ("W:" + n + "  L:" + n). */
  wins: string;
  losses: string;
  /** gText_PokemonTrades ("POKéMON TRADES"). */
  trades: string;
  /** FRLG: gText_UnionRoomTradesBattles ("UNION TRADES & BATTLES"). */
  unionRoom: string;
  /** FRLG: gText_BerryCrushes ("BERRY CRUSH", nome do minigame). */
  berryCrush: string;
  /** Emerald: gText_Var1sTrainerCard ("{STR_VAR_1}'s TRAINER CARD") no topo do verso. */
  playersCard: (name: string) => string;
  /** Emerald: gText_PokeblocksWithFriends ("{POKEBLOCK}S W/FRIENDS"). */
  pokeblocks: string;
  /** Emerald: gText_WonContestsWFriends ("WON CONTESTS W/FRIENDS"). */
  contests: string;
  /** Emerald: gText_BattlePtsWon ("BATTLE POINTS WON"); o número leva o sufixo gText_NumBP ("BP"). */
  battlePoints: string;
  battlePointsSuffix: string;
}

const COMMON = {
  name: "NOME: ",
  idNo: "IDNº",
  money: "DINHEIRO",
  pokedex: "POKéDEX",
  time: "TEMPO",
  hallOfFameDebut: "ESTREIA NO HALL DA FAMA",
  linkBattles: "BATALHAS LINK",
  wins: "V:",
  losses: "D:",
  trades: "TROCAS DE POKéMON",
  unionRoom: "TROCAS E BATALHAS UNION",
  berryCrush: "BERRY CRUSH",
  playersCard: (name: string) => "CARTÃO DE TREINADOR DE " + name,
  pokeblocks: "POKéBLOCKS C/ AMIGOS",
  contests: "CONTESTS VENCIDOS C/ AMIGOS",
  battlePoints: "BATTLE POINTS GANHOS",
  battlePointsSuffix: "BP",
} satisfies TrainerCardText;

export const TRAINER_CARD_TEXT: Record<TrainerCardVersionGroup, TrainerCardText> = {
  "firered-leafgreen": COMMON,
  emerald: COMMON,
};
