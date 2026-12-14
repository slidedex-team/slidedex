// Estrelas do Cartão de Treinador (0..4). Cada estrela troca a cor do cartão (sKantoTrainerCardPals /
// sHoennTrainerCardPals) e é desenhada como o tile 143 na linha de estrelas (DrawStarsAndBadgesOnCard).
//
// FireRed/LeafGreen (pokefirered src/trainer_card.c, TrainerCard_GenerateCardForLinkPlayer, que monta o cartão
// do próprio jogador em ShowPlayerTrainerCard):
//   1. entrou no Hall da Fama (hofDebutHours/Minutes/Seconds != 0, GAME_STAT_FIRST_HOF_PLAY_TIME);
//   2. capturou todos da Pokédex de Kanto (HasAllKantoMons: nº 1-150, Mew fica de fora);
//   3. capturou todos da Pokédex Nacional (HasAllMons: 1-150, 152-248 e 252-384; ficam de fora Mew, Lugia,
//      Ho-Oh, Celebi, Jirachi e Deoxys);
//   4. recorde de 200+ em Dodrio Berry Picking E 200+ pulos seguidos no Pokémon Jump
//      (berryPick.berriesPicked >= 200 && pokeJump.jumpsInRow >= 200, minigames do Wireless Club).
//   Cores: azul (0), verde (1), bronze (2), prata (3), ouro (4).
//
// Emerald (pokeemerald src/trainer_card.c, TrainerCard_GenerateCardForPlayer -> SetPlayerCardData(CARD_TYPE_EMERALD)
// -> GetRubyTrainerStars, mais HasAllFrontierSymbols):
//   1. entrou no Hall da Fama (hofDebut != 0);
//   2. capturou todos da Pokédex de Hoenn (HasAllHoennMons: nº regional 1-200, Jirachi e Deoxys ficam de fora);
//   3. tem as 5 pinturas no Museu de Lilycove (CountPlayerMuseumPaintings() >= CONTEST_CATEGORIES_COUNT:
//      vencer o Master Rank de cada categoria de Contest);
//   4. tem os 7 Símbolos de Ouro da Battle Frontier (HasAllFrontierSymbols: prata e ouro de cada instalação).
//   A estrela de "50+ vitórias seguidas na Battle Tower" (battleTowerStraightWins > 49) é do Ruby/Sapphire: no
//   Emerald SetPlayerCardData zera battleTowerStraightWins antes, então ela nunca conta.
//   Cores: verde (0), bronze (1), cobre (2), prata (3), ouro (4).

export interface FrlgStarInput {
  versionGroup: "firered-leafgreen";
  hallOfFame: boolean;
  /** Pokédex de Kanto completa (veja hasAllKantoMons). */
  pokedexComplete: boolean;
  /** Pokédex Nacional completa (veja hasAllMons). */
  nationalDexComplete: boolean;
  /** Recorde do Dodrio Berry Picking (berryPick.berriesPicked). */
  berriesPicked?: number;
  /** Recorde de pulos seguidos no Pokémon Jump (pokeJump.jumpsInRow). */
  jumpsInRow?: number;
}

export interface EmeraldStarInput {
  versionGroup: "emerald";
  hallOfFame: boolean;
  /** Pokédex de Hoenn completa (veja hasAllHoennMons). */
  pokedexComplete: boolean;
  /** Pinturas expostas no Museu de Lilycove (0..5). */
  museumPaintings?: number;
  /** Todos os Símbolos de Ouro da Battle Frontier. */
  frontierGoldSymbols?: boolean;
}

export type TrainerCardStarInput = FrlgStarInput | EmeraldStarInput;

// CONTEST_CATEGORIES_COUNT (include/constants/contest.h)
const CONTEST_CATEGORIES_COUNT = 5;

export function trainerCardStars(input: TrainerCardStarInput): number {
  let stars = input.hallOfFame ? 1 : 0;
  if (input.versionGroup === "firered-leafgreen") {
    if (input.pokedexComplete) stars++;
    if (input.nationalDexComplete) stars++;
    if ((input.berriesPicked ?? 0) >= 200 && (input.jumpsInRow ?? 0) >= 200) stars++;
    return stars;
  }
  if (input.pokedexComplete) stars++;
  if ((input.museumPaintings ?? 0) >= CONTEST_CATEGORIES_COUNT) stars++;
  if (input.frontierGoldSymbols) stars++;
  return stars;
}

// KANTO_DEX_COUNT = 151, JOHTO_DEX_COUNT = 251, NATIONAL_DEX_COUNT = 386, HOENN_DEX_COUNT = 202 (include/constants/pokedex.h)
const KANTO_DEX_COUNT = 151;
const JOHTO_DEX_COUNT = 251;
const NATIONAL_DEX_COUNT = 386;
const HOENN_DEX_COUNT = 202;

function hasRange(caught: ReadonlySet<number>, from: number, to: number): boolean {
  for (let dex = from; dex <= to; dex++) if (!caught.has(dex)) return false;
  return true;
}

/** HasAllKantoMons (pokedex.c): nº nacional 1..150 capturados ("-1 excludes Mew"). */
export function hasAllKantoMons(caughtNational: ReadonlySet<number>): boolean {
  return hasRange(caughtNational, 1, KANTO_DEX_COUNT - 1);
}

/** HasAllMons (pokedex.c): Kanto sem Mew, Johto sem Lugia/Ho-Oh/Celebi, Hoenn sem Jirachi/Deoxys (nº nacional). */
export function hasAllMons(caughtNational: ReadonlySet<number>): boolean {
  return hasRange(caughtNational, 1, KANTO_DEX_COUNT - 1) && hasRange(caughtNational, KANTO_DEX_COUNT + 1, JOHTO_DEX_COUNT - 3) && hasRange(caughtNational, JOHTO_DEX_COUNT + 1, NATIONAL_DEX_COUNT - 2);
}

/** HasAllHoennMons (pokedex.c): nº regional de Hoenn 1..200 ("-2 excludes Jirachi and Deoxys"). */
export function hasAllHoennMons(caughtHoenn: ReadonlySet<number>): boolean {
  return hasRange(caughtHoenn, 1, HOENN_DEX_COUNT - 2);
}

/**
 * Nível do adesivo (1..4) que o Sticker Man da Four Island (FRLG, data/scripts/trainer_card.inc) cola no verso
 * quando o jogador se gaba; 0 = sem adesivo. Tipos (TrainerCard_GenerateCardForLinkPlayer):
 * - "hall-of-fame" (VAR_HOF_BRAG_STATE, GAME_STAT_ENTERED_HOF): até 39, até 99, até 199, 200+;
 * - "eggs" (VAR_EGG_BRAG_STATE, GAME_STAT_HATCHED_EGGS): até 99, até 199, até 299, 300+;
 * - "link-wins" (VAR_LINK_WIN_BRAG_STATE, GAME_STAT_LINK_BATTLE_WINS): até 19, até 49, até 99, 100+.
 * No jogo o nível fica no que foi contado na última vez em que ele se gabou (não sobe sozinho).
 */
export type TrainerCardStickerKind = "hall-of-fame" | "eggs" | "link-wins";

const STICKER_THRESHOLDS: Record<TrainerCardStickerKind, [number, number, number]> = {
  "hall-of-fame": [39, 99, 199],
  eggs: [99, 199, 299],
  "link-wins": [19, 49, 99],
};

export function trainerCardStickerLevel(kind: TrainerCardStickerKind, count: number): number {
  if (count <= 0) return 0;
  const [low, mid, high] = STICKER_THRESHOLDS[kind];
  return count <= low ? 1 : count <= mid ? 2 : count <= high ? 3 : 4;
}

