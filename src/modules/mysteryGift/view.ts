import type { Container } from "../../core/container.js";
import { attachment } from "../ui/v2.js";
import { renderWonderCard, renderWonderNews, wrapWonderText, type WonderCardView } from "./render.js";
import { CARD_BODY_LINES, NEWS_BODY_LINES, type MysteryGift, type MysteryGiftReward } from "./types.js";

/** O prêmio em poucas palavras ("Rare Candy ×5", "Mew Nv. 10"). */
export function rewardLabel(container: Pick<Container, "gameData">, reward: MysteryGiftReward | null): string {
  if (!reward) return "sem prêmio";
  if (reward.kind === "item") return (container.gameData.item(reward.item)?.displayName ?? reward.item) + (reward.quantity > 1 ? " ×" + reward.quantity : "");
  return (container.gameData.species(reward.species)?.displayName ?? "???") + " Nv. " + reward.level;
}

/** O rodapé do cartão de prêmio: o que é e onde retirar (o entregador fica no 2º andar dos Centros Pokémon). */
export function cardFooter(container: Pick<Container, "gameData">, gift: MysteryGift): [string, string] {
  return ["Prêmio: " + rewardLabel(container, gift.reward), "Retire no 2º andar do Centro Pokémon."];
}

export async function cardView(container: Pick<Container, "gameData" | "sprites">, gift: MysteryGift): Promise<WonderCardView> {
  const reward = gift.reward;
  const ref = reward?.kind === "pokemon" ? container.sprites.find(String(reward.species)) : undefined;
  const icon = ref ? container.sprites.iconPath(ref) : undefined;
  return {
    background: gift.background,
    title: gift.title,
    subtitle: gift.subtitle,
    idNumber: gift.id,
    body: (await wrapWonderText(gift.body, CARD_BODY_LINES)).lines,
    footer: cardFooter(container, gift),
    ...(icon ? { icon } : {}),
  };
}

export async function newsLines(gift: MysteryGift): Promise<string[]> {
  return (await wrapWonderText(gift.body, NEWS_BODY_LINES)).lines;
}

/** A imagem do cartão ou da notícia (com a rolagem) para anexar na mensagem. */
export async function giftImage(container: Pick<Container, "gameData" | "sprites">, gift: MysteryGift, scroll = 0) {
  const png = gift.kind === "card" ? await renderWonderCard(await cardView(container, gift)) : await renderWonderNews({ background: gift.background, title: gift.title, body: await newsLines(gift), scroll });
  return attachment(png, gift.kind === "card" ? "wonder-card.png" : "wonder-news.png");
}
