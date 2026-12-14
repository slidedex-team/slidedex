import type { BattleRenderVersionGroup } from "../battle-render/assets.js";
import type { BagPocket } from "./assets.js";

// Textos da Mochila em pt-BR (nomes de itens e golpes continuam em inglês).
export const BAG_POCKET_NAMES: Record<BagPocket, string> = {
  items: "ITENS",
  "key-items": "ITENS-CHAVE",
  "poke-balls": "POKé BALLS",
  "tm-hm": "TMs E HMs",
  berries: "BERRIES",
};

// FRLG: gFameCheckerText_Cancel na lista e gText_CloseBag na descrição.
// Emerald: gText_CloseBag na lista e gText_ReturnToVar1 ("Return to\nFIELD.") na descrição.
// FRLG: gText_TrainerCardMoney ("MONEY") na caixa de dinheiro; no Emerald o rótulo é um sprite.
// FRLG: título (gText_TMCase / gText_BerryPouch, nomes de item em inglês), gText_Close na lista e
// gText_TMCaseWillBePutAway / gText_TheBerryPouchWillBePutAway na descrição.
export const CASE_TEXT: Record<"tm-hm" | "berries", { title: string; cancel: string; cancelDescription: string }> = {
  "tm-hm": { title: "TM CASE", cancel: "FECHAR", cancelDescription: "A TM CASE será\nguardada." },
  berries: { title: "BERRY POUCH", cancel: "FECHAR", cancelDescription: "A BERRY POUCH será\nguardada." },
};

export const BAG_TEXT: Record<BattleRenderVersionGroup, { cancel: string; cancelDescription: string; money?: string }> = {
  "firered-leafgreen": { cancel: "CANCELAR", cancelDescription: "FECHAR MOCHILA", money: "DINHEIRO" },
  emerald: { cancel: "FECHAR MOCHILA", cancelDescription: "Voltar ao\nCAMPO." },
};
