import type { Container } from "../../core/container.js";
import { checkGiftText, MAX_VALID_DAYS, OT_NAME_LENGTH, parseItemReward, parsePokemonReward } from "../../modules/mysteryGift/admin.js";
import { BACKGROUND_NAMES, type MysteryGift, type MysteryGiftReward } from "../../modules/mysteryGift/types.js";
import { giftImage, rewardLabel } from "../../modules/mysteryGift/view.js";
import { confirm, refuse, whole, words, type Desk, type Input } from "./desk.js";
import { giftStatus } from "./evento.js";

/** A aba Mystery Gift do painel: o que o .evento faz (o rascunho com a imagem, publicar e encerrar). */
const repoOf = ({ mysteryGifts }: Container) => mysteryGifts ?? refuse("O Mystery Gift não está ligado neste bot.");
const idOf = (value: unknown) => whole(value, 1, 2_147_483_647, "O número");
const nameOf = (gift: MysteryGift) => (gift.kind === "card" ? "Wonder Card" : "Wonder News") + " #" + gift.id + " (" + gift.title + ")";

async function opened(container: Container, gift: MysteryGift) {
  const { file } = await giftImage(container, gift);
  const { reward } = gift;
  const species = reward?.kind === "pokemon" ? container.gameData.species(reward.species) : undefined;
  return {
    subtitulo: gift.subtitle,
    texto: gift.body,
    dias: gift.validDays ? String(gift.validDays) : "",
    cor: gift.background,
    imagem: "data:image/png;base64," + (file.attachment as Buffer).toString("base64"),
    ...(reward?.kind === "item" ? { item: { slug: reward.item, nome: container.gameData.item(reward.item)?.displayName ?? reward.item, quantidade: reward.quantity } } : {}),
    ...(reward?.kind === "pokemon" && species ? { pokemon: { slug: species.name, nome: species.displayName, nivel: reward.level, golpes: reward.moves.map((name) => container.gameData.move(name)?.displayName ?? name).join(", "), ot: reward.otName, otid: String(reward.otId) } } : {}),
  };
}

async function events({ container, now }: Desk, input: Input) {
  const repo = repoOf(container);
  const gifts = await repo.list(50);
  const one = input.id === undefined ? undefined : ((await repo.find(idOf(input.id))) ?? refuse("Essa distribuição não existe mais."));
  const view = async (gift: MysteryGift) => {
    const stats = gift.status === "draft" ? undefined : await repo.stats(gift.id);
    return { id: gift.id, tipo: gift.kind, estado: gift.status, situacao: giftStatus(gift, now), titulo: gift.title, ...(gift.kind === "card" ? { premio: rewardLabel(container, gift.reward) } : {}), ...(stats ? { receberam: stats.received, retiraram: stats.delivered } : {}) };
  };
  return { lista: await Promise.all(gifts.map(view)), cores: BACKGROUND_NAMES, limites: { dias: MAX_VALID_DAYS, ot: OT_NAME_LENGTH }, ...(one ? { aberto: { ...(await view(one)), ...(await opened(container, one)) } } : {}) };
}

export const EVENT_READS = { eventos: events };

/** O prêmio escolhido na tela (null: ainda sem prêmio, e o rascunho aceita). */
function rewardFrom(container: Container, input: Input, giftId: number): MysteryGiftReward | null {
  const raw = input.premio as Input | undefined;
  if (!raw || typeof raw !== "object") return null;
  const text = (key: string, max: number) => words(raw[key] === undefined ? "" : String(raw[key]), max);
  const reward =
    raw.tipo === "item"
      ? parseItemReward(container, text("item", 40), text("quantidade", 3))
      : raw.tipo === "pokemon"
        ? parsePokemonReward(container, { species: text("especie", 40), level: text("nivel", 3), moves: text("golpes", 100), otName: text("ot", 20), otId: text("otid", 5) }, giftId)
        : refuse("Escolha um item ou um Pokémon de prêmio.");
  return "error" in reward ? refuse(reward.error) : reward;
}

async function draftOf(container: Container, id: unknown): Promise<MysteryGift> {
  const gift = await repoOf(container).find(idOf(id));
  return gift?.status === "draft" ? gift : refuse("Só dá para mudar um rascunho.");
}

export const EVENT_ACTIONS: Record<string, (desk: Desk, input: Input) => Promise<string | { text: string; id: number }>> = {
  async rascunho({ container, by }, input) {
    const repo = repoOf(container);
    const before = input.id === undefined ? undefined : await draftOf(container, input.id);
    const kind = before?.kind ?? (input.tipo === "news" ? "news" : input.tipo === "card" ? "card" : refuse("Escolha Wonder Card ou Wonder News."));
    const body = typeof input.texto === "string" ? input.texto.slice(0, 2_000) : "";
    const checked = await checkGiftText(kind, { title: words(input.titulo, 200), subtitle: words(input.subtitulo, 200), body, days: words(input.dias, 5) });
    if ("error" in checked) return refuse(checked.error);
    const background = whole(input.cor ?? 0, 0, BACKGROUND_NAMES.length - 1, "A cor");
    // o prêmio é conferido antes de criar; sem o ID do treinador original, vale o número do cartão, que só existe depois
    if (kind === "card") rewardFrom(container, input, before?.id ?? 0);
    const gift = before ?? (await repo.create({ kind, ...checked, background, createdBy: by }));
    const saved = (await repo.update(gift.id, { ...checked, background, reward: kind === "card" ? rewardFrom(container, input, gift.id) : null })) ?? refuse("Esse rascunho não existe mais.");
    return { text: (before ? "Salvei o rascunho do " : "Criei o rascunho do ") + nameOf(saved) + ".", id: saved.id };
  },
  async publicar(desk, input) {
    const { container, now } = desk;
    const gift = await draftOf(container, input.id);
    if (gift.kind === "card" && !gift.reward) refuse("Escolha o prêmio antes de publicar.");
    confirm(desk, input, "Publicar “" + gift.title + "”?", [
      "Quem joga recebe pelo Mystery Gift do menu do .jogar, depois de ganhar a Pokédex" + (gift.reward ? ": " + rewardLabel(container, gift.reward) + ", uma vez por pessoa" : "") + ".",
      gift.validDays ? "Vale por " + gift.validDays + (gift.validDays === 1 ? " dia." : " dias.") : "Vale até vocês encerrarem.",
      "Depois de publicar não dá mais para mudar, só encerrar.",
    ]);
    await repoOf(container).update(gift.id, { status: "active", publishedAt: new Date(now) });
    return "Publiquei o " + nameOf(gift) + ".";
  },
  async encerrar(desk, input) {
    const repo = repoOf(desk.container);
    const gift = await repo.find(idOf(input.id));
    if (gift?.status !== "active") return refuse("Essa distribuição não está publicada.");
    confirm(desk, input, "Encerrar “" + gift.title + "”?", [gift.kind === "card" ? "Ninguém mais recebe este cartão. Quem já tem ainda pode retirar o prêmio." : "Ninguém mais recebe esta notícia."]);
    await repo.update(gift.id, { status: "ended" });
    return "Encerrei o " + nameOf(gift) + ".";
  },
  async descartar(desk, input) {
    const gift = await draftOf(desk.container, input.id);
    confirm(desk, input, "Apagar o rascunho “" + gift.title + "”?", ["Ninguém recebeu ele ainda."]);
    await repoOf(desk.container).remove(gift.id);
    return "Apaguei o rascunho do " + nameOf(gift) + ".";
  },
};
