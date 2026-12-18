/**
 * Mystery Gift (mystery_gift.c): o dono do bot faz as distribuições. Um WONDER CARD (struct WonderCard: título,
 * subtítulo, 4 linhas de texto, o rodapé e o fundo bgType) traz um prêmio que o entregador do Centro Pokémon dá (o
 * script RAM do cartão, trywondercardscript); a WONDER NEWS (struct WonderNews) é só texto (título e até 10 linhas).
 */
export type MysteryGiftKind = "card" | "news";
export type MysteryGiftStatus = "draft" | "active" | "ended";

export interface ItemReward {
  kind: "item";
  /** Nome do item nos dados ("rare-candy"). */
  item: string;
  quantity: number;
}

/** O Pokémon de evento: espécie, nível e golpes fixos e o treinador original da distribuição. */
export interface PokemonReward {
  kind: "pokemon";
  species: number;
  level: number;
  /** Golpes nos dados ("psychic"); vazio = os do nível, como o CreateMon. */
  moves: string[];
  otName: string;
  otId: number;
  shiny?: boolean;
  heldItem?: string | null;
}

export type MysteryGiftReward = ItemReward | PokemonReward;

export interface MysteryGift {
  id: number;
  kind: MysteryGiftKind;
  status: MysteryGiftStatus;
  title: string;
  subtitle: string;
  /** O texto como o dono escreveu; quebra em linhas na hora de desenhar (wrapWonderText). */
  body: string;
  /** bgType: 0 a 7 (NUM_WONDER_BGS). */
  background: number;
  reward: MysteryGiftReward | null;
  /** Dias para receber depois de publicada; null = até o dono encerrar. */
  validDays: number | null;
  createdBy: string;
  createdAt: Date;
  publishedAt: Date | null;
}

/** NUM_WONDER_BGS: os 8 fundos de graphics/wonder_card e graphics/wonder_news. */
export const NUM_WONDER_BGS = 8;
/** WONDER_CARD_BODY_TEXT_LINES e WONDER_NEWS_BODY_TEXT_LINES. */
export const CARD_BODY_LINES = 4;
export const NEWS_BODY_LINES = 10;
/** Nomes dos fundos para o dono escolher (pela cor do cabeçalho). */
export const BACKGROUND_NAMES = ["Creme", "Azul listrado", "Vermelho", "Verde", "Azul", "Oliva", "Dourado", "Prata"] as const;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Até quando dá para receber (null = sem prazo). */
export function giftExpiry(gift: Pick<MysteryGift, "publishedAt" | "validDays">): Date | null {
  if (!gift.publishedAt || !gift.validDays) return null;
  return new Date(gift.publishedAt.getTime() + gift.validDays * DAY_MS);
}

/** Publicada, não encerrada e dentro do prazo. */
export function isReceivable(gift: MysteryGift, now = Date.now()): boolean {
  if (gift.status !== "active") return false;
  const expiry = giftExpiry(gift);
  return !expiry || expiry.getTime() > now;
}
