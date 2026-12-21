import type { PokemonInstance } from "../../domain/pokemon/types.js";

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

/** O NPC de onde veio um Pokémon de troca: o tradeMon grava o OT ID e a personalidade fixos de cada um. */
export function inGameTradeOf(mon: Pick<PokemonInstance, "otId" | "personality">): InGameTrade | undefined {
  return Object.values(INGAME_TRADES).find((trade) => trade.otId === mon.otId >>> 0 && trade.personality === mon.personality >>> 0);
}
