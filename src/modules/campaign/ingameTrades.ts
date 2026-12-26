import type { PokemonCondition } from "../../domain/pokemon/condition.js";
import type { EditionId } from "../../domain/games.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { editionDetails } from "./editionDetails.js";

/** O Pokémon que o NPC entrega (sInGameTrades, src/data/ingame_trades.h, versão FireRed): quem pede o quê e o que dá. */
export interface InGameTrade {
  wanted: string;
  given: string;
  nickname: string;
  ot: string;
  /** otGender do ingame_trades.h (a ELYSSA está como MALE no original). */
  otGender: "male" | "female";
  /** HP, Ataque, Defesa, Velocidade, Sp. Atk, Sp. Def (a ordem do jogo). */
  ivs: [number, number, number, number, number, number];
  abilityNum: 0 | 1;
  otId: number;
  personality: number;
  heldItem: string | null;
  /** conditions e sheen, só no Emerald. */
  condition?: PokemonCondition;
}

export const INGAME_TRADES: Record<string, InGameTrade> = {
  INGAME_TRADE_MR_MIME: { wanted: "SPECIES_ABRA", given: "SPECIES_MR_MIME", nickname: "MIMIEN", ot: "REYLEY", otGender: "male", ivs: [20, 15, 17, 24, 23, 22], abilityNum: 0, otId: 1985, personality: 0x00009cae, heldItem: null },
  INGAME_TRADE_JYNX: { wanted: "SPECIES_POLIWHIRL", given: "SPECIES_JYNX", nickname: "ZYNX", ot: "DONTAE", otGender: "male", ivs: [18, 17, 18, 22, 25, 21], abilityNum: 0, otId: 36728, personality: 0x498a2e1d, heldItem: "fab-mail" },
  INGAME_TRADE_NIDORAN: { wanted: "SPECIES_NIDORAN_M", given: "SPECIES_NIDORAN_F", nickname: "MS. NIDO", ot: "SAIGE", otGender: "female", ivs: [22, 18, 25, 19, 15, 22], abilityNum: 0, otId: 63184, personality: 0x4c970b89, heldItem: "tiny-mushroom" },
  INGAME_TRADE_FARFETCHD: { wanted: "SPECIES_SPEAROW", given: "SPECIES_FARFETCHD", nickname: "CH'DING", ot: "ELYSSA", otGender: "male", ivs: [20, 25, 21, 24, 15, 20], abilityNum: 0, otId: 8810, personality: 0x151943d7, heldItem: "stick" },
  INGAME_TRADE_NIDORINOA: { wanted: "SPECIES_NIDORINO", given: "SPECIES_NIDORINA", nickname: "NINA", ot: "TURNER", otGender: "male", ivs: [22, 25, 18, 19, 22, 15], abilityNum: 0, otId: 13637, personality: 0x00eeca15, heldItem: null },
  INGAME_TRADE_LICKITUNG: { wanted: "SPECIES_GOLDUCK", given: "SPECIES_LICKITUNG", nickname: "MARC", ot: "HADEN", otGender: "male", ivs: [24, 19, 21, 15, 23, 21], abilityNum: 0, otId: 1239, personality: 0x451308ab, heldItem: null },
  INGAME_TRADE_ELECTRODE: { wanted: "SPECIES_RAICHU", given: "SPECIES_ELECTRODE", nickname: "ESPHERE", ot: "CLIFTON", otGender: "male", ivs: [19, 16, 18, 25, 25, 19], abilityNum: 1, otId: 50298, personality: 0x06341016, heldItem: null },
  INGAME_TRADE_TANGELA: { wanted: "SPECIES_VENONAT", given: "SPECIES_TANGELA", nickname: "TANGENY", ot: "NORMA", otGender: "female", ivs: [22, 17, 25, 16, 23, 20], abilityNum: 0, otId: 60042, personality: 0x5c77ecfa, heldItem: "stardust" },
  INGAME_TRADE_SEEL: { wanted: "SPECIES_PONYTA", given: "SPECIES_SEEL", nickname: "SEELOR", ot: "GARETT", otGender: "male", ivs: [24, 15, 22, 16, 23, 22], abilityNum: 0, otId: 9853, personality: 0x482cac89, heldItem: null },
};

/** sIngameTrades do Emerald (src/data/trade.h). */
export const HOENN_TRADES: Record<string, InGameTrade> = {
  INGAME_TRADE_SEEDOT: { wanted: "SPECIES_RALTS", given: "SPECIES_SEEDOT", nickname: "DOTS", ot: "KOBE", otGender: "male", ivs: [5, 4, 5, 4, 4, 4], abilityNum: 1, otId: 38726, personality: 0x84, heldItem: "chesto-berry", condition: { cool: 30, beauty: 5, cute: 5, smart: 5, tough: 5, sheen: 10 } },
  INGAME_TRADE_PLUSLE: { wanted: "SPECIES_VOLBEAT", given: "SPECIES_PLUSLE", nickname: "PLUSES", ot: "ROMAN", otGender: "male", ivs: [4, 4, 4, 5, 5, 4], abilityNum: 0, otId: 73996, personality: 0x6f, heldItem: "wood-mail", condition: { cool: 5, beauty: 5, cute: 30, smart: 5, tough: 5, sheen: 10 } },
  INGAME_TRADE_HORSEA: { wanted: "SPECIES_BAGON", given: "SPECIES_HORSEA", nickname: "SEASOR", ot: "SKYLAR", otGender: "male", ivs: [5, 4, 4, 4, 5, 4], abilityNum: 0, otId: 46285, personality: 0x7f, heldItem: "wave-mail", condition: { cool: 5, beauty: 5, cute: 5, smart: 5, tough: 30, sheen: 10 } },
  INGAME_TRADE_MEOWTH: { wanted: "SPECIES_SKITTY", given: "SPECIES_MEOWTH", nickname: "MEOWOW", ot: "ISIS", otGender: "female", ivs: [4, 5, 4, 5, 4, 4], abilityNum: 0, otId: 91481, personality: 0x8b, heldItem: "retro-mail", condition: { cool: 5, beauty: 5, cute: 5, smart: 30, tough: 5, sheen: 10 } },
};

/** As trocas que mudam de uma versão para a outra (o #if do ingame_trades.h; as de Ruby e Sapphire são as do pokeruby, iguais nas duas). */
export const EDITION_TRADES: Partial<Record<EditionId, Record<string, InGameTrade>>> = {
  leafgreen: {
    INGAME_TRADE_NIDORAN: { ...INGAME_TRADES.INGAME_TRADE_NIDORAN!, wanted: "SPECIES_NIDORAN_F", given: "SPECIES_NIDORAN_M", nickname: "MR. NIDO", ivs: [19, 25, 18, 22, 22, 15], personality: 0x4c970b9e },
    INGAME_TRADE_NIDORINOA: { ...INGAME_TRADES.INGAME_TRADE_NIDORINOA!, wanted: "SPECIES_NIDORINA", given: "SPECIES_NIDORINO", nickname: "NINO", ivs: [19, 18, 25, 22, 15, 22], personality: 0x00eeca19 },
    INGAME_TRADE_LICKITUNG: { ...INGAME_TRADES.INGAME_TRADE_LICKITUNG!, wanted: "SPECIES_SLOWBRO" },
  },
  ruby: editionDetails("ruby")!.trades,
  sapphire: editionDetails("sapphire")!.trades,
};

export const tradeNamed = (id: string, edition?: EditionId): InGameTrade | undefined => (edition && EDITION_TRADES[edition]?.[id]) ?? INGAME_TRADES[id] ?? HOENN_TRADES[id];

/** O NPC de onde veio um Pokémon de troca: o tradeMon grava o OT ID e a personalidade fixos de cada um. */
export function inGameTradeOf(mon: Pick<PokemonInstance, "otId" | "personality">): InGameTrade | undefined {
  return [...Object.values(INGAME_TRADES), ...Object.values(HOENN_TRADES), ...Object.values(EDITION_TRADES).flatMap((trades) => Object.values(trades))].find((trade) => trade.otId === mon.otId >>> 0 && trade.personality === mon.personality >>> 0);
}
