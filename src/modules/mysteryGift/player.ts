import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { openSession, PREFIX as PLAY_PREFIX, saveSession, withCampaignLock, type Session } from "../campaign/service.js";
import { attachment, COLORS, ephemeral, errorNotice, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import type { MysteryGiftRepository } from "./repository.js";
import { newsScrollEnd, renderMysteryGiftMenu } from "./render.js";
import { mysteryGiftEnabled, savedCardId, savedNewsId, saveWonderCard, saveWonderNews, tossWonderCard, tossWonderNews } from "./script.js";
import type { MysteryGift, MysteryGiftKind } from "./types.js";
import { giftImage, newsLines, rewardLabel } from "./view.js";
import { pauseBlock } from "../ops/pause.js";

/**
 * O menu do Mystery Gift (mystery_gift_menu.c) no .jogar: WONDER CARDS e WONDER NEWS. Sem cartão/notícia, um novo é
 * recebido na hora (MG_STATE_DONT_HAVE_ANY); com um, o jogador lê e escolhe RECEBER ou JOGAR FORA (o ENVIAR para um
 * amigo não existe aqui). O "adaptador sem fio" é o próprio bot: o que chega são as distribuições do dono.
 */
export const MYSTERY_GIFT_PREFIX = "mgift";

/** Os textos do menu (gText_* de src/strings.c). */
export const MG_TEXT = {
  cardsInPossession: "Leia os Wonder Cards que você tem.",
  newsArrived: "Leia as notícias que chegaram.",
  noCard: "Você não tem um Wonder Card, então um cartão novo vai ser recebido.",
  noNews: "Você não tem Wonder News, então uma notícia nova vai ser recebida.",
  cardReceived: "Um Wonder Card novo foi recebido.",
  newsReceived: "Uma Wonder News nova foi recebida.",
  alreadyCard: "Você já tinha esse Wonder Card.",
  alreadyNews: "Você já tinha essa Wonder News.",
  nothing: "Nada foi enviado…",
  whatCard: "O que você quer fazer com o Wonder Card?",
  whatNews: "O que você quer fazer com a Wonder News?",
  throwAwayForNew: "Jogar fora o Wonder Card e receber um cartão novo?",
  notReceivedForNew: "Você ainda não recebeu o presente do cartão. Receber um cartão novo mesmo assim?",
  tossCard: "Se você jogar fora o cartão, o evento dele não vai acontecer. Tudo bem?",
  tossNotReceived: "Você ainda não recebeu o presente. Pode jogar fora?",
  tossNews: "Pode jogar fora esta notícia?",
  cardTossed: "O Wonder Card foi jogado fora.",
  newsTossed: "A Wonder News foi jogada fora.",
} as const;

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId(MYSTERY_GIFT_PREFIX, userId, ...args)).setLabel(label).setStyle(style);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...buttons: ButtonBuilder[]): Row {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...buttons);
}

/** Voltar ao mapa: o "stay" do .jogar. */
function backToMap(userId: string): ButtonBuilder {
  return new ButtonBuilder().setCustomId(customId(PLAY_PREFIX, userId, "stay")).setLabel("Voltar").setStyle(ButtonStyle.Secondary);
}

interface ScreenParts {
  image?: ReturnType<typeof attachment>;
  lines: (string | undefined)[];
  rows: Row[];
}

function screen(parts: ScreenParts): V2Payload {
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  if (parts.image) card.addMediaGalleryComponents(gallery({ url: parts.image.url, description: "Mystery Gift" }));
  card.addTextDisplayComponents(text(...parts.lines));
  card.addActionRowComponents(...parts.rows);
  return v2(card, parts.image ? [parts.image.file] : []);
}

/** O menu principal (WONDER CARDS / WONDER NEWS / sair). */
export async function homeScreen(userId: string, notice?: string): Promise<V2Payload> {
  return screen({
    image: attachment(await renderMysteryGiftMenu(), "mystery-gift.png"),
    lines: ["### 🎁 Mystery Gift", "**Wonder Cards**: " + MG_TEXT.cardsInPossession, "**Wonder News**: " + MG_TEXT.newsArrived, notice && "> " + notice],
    rows: [row(button(userId, "Wonder Cards", ["card"], ButtonStyle.Primary, "🎴"), button(userId, "Wonder News", ["news"], ButtonStyle.Primary, "📰"), backToMap(userId))],
  });
}

export type NextGift = { kind: "nothing" } | { kind: "already"; gift: MysteryGift } | { kind: "new"; gift: MysteryGift };

/**
 * O que o servidor manda agora (gMysteryGiftServerScript_SendWonderCard/News): a distribuição mais antiga que o jogador
 * ainda não recebeu; se já recebeu todas, "você já tinha".
 */
export async function nextGift(repo: MysteryGiftRepository, userId: string, kind: MysteryGiftKind, now = Date.now()): Promise<NextGift> {
  const open = await repo.receivable(kind, now);
  if (!open.length) return { kind: "nothing" };
  const got = await repo.received(userId, open.map((gift) => gift.id));
  const fresh = open.find((gift) => !got.has(gift.id));
  return fresh ? { kind: "new", gift: fresh } : { kind: "already", gift: open.at(-1)! };
}

function random16(session: Session): number {
  const rng = session.host.rng;
  return rng?.next16?.() ?? (rng ? rng.next32() >>> 16 : Math.floor(Math.random() * 0x10000));
}

/** Guarda o cartão/notícia no save e conta como recebido. */
export async function receiveGift(session: Session, gift: MysteryGift): Promise<void> {
  await session.container.mysteryGifts!.receive(session.userId, gift.id);
  if (gift.kind === "card") saveWonderCard(session.state, gift.id);
  else saveWonderNews(session.state, gift.id, () => random16(session));
}

async function savedGift(session: Session, kind: MysteryGiftKind): Promise<MysteryGift | undefined> {
  const id = kind === "card" ? savedCardId(session.state) : savedNewsId(session.state);
  const gift = id ? await session.container.mysteryGifts?.find(id) : undefined;
  return gift && gift.kind === kind && (kind === "news" || gift.reward) ? gift : undefined;
}

async function cardScreen(session: Session, gift: MysteryGift, message: string): Promise<V2Payload> {
  const { container, userId } = session;
  const delivered = await container.mysteryGifts!.delivered(userId, gift.id);
  return screen({
    image: await giftImage(container, gift),
    lines: [message, "-# Prêmio: " + rewardLabel(container, gift.reward) + (delivered ? " · já entregue" : " · retire com o entregador no 2º andar do Centro Pokémon")],
    rows: [row(button(userId, "Receber", ["crecv"], ButtonStyle.Primary, "📡"), button(userId, "Jogar fora", ["ctoss"], ButtonStyle.Danger), button(userId, "Voltar", ["home"]))],
  });
}

async function newsScreen(session: Session, gift: MysteryGift, message: string, scroll = 0): Promise<V2Payload> {
  const { container, userId } = session;
  const end = newsScrollEnd((await newsLines(gift)).length);
  const at = Math.max(0, Math.min(end, scroll));
  const rows: Row[] = [];
  if (end) rows.push(row(button(userId, "Subir", ["news", at - 1], ButtonStyle.Secondary, "🔼").setDisabled(at === 0), button(userId, "Descer", ["news", at + 1], ButtonStyle.Secondary, "🔽").setDisabled(at >= end)));
  rows.push(row(button(userId, "Receber", ["nrecv"], ButtonStyle.Primary, "📡"), button(userId, "Jogar fora", ["ntoss"], ButtonStyle.Danger), button(userId, "Voltar", ["home"])));
  return screen({ image: await giftImage(container, gift, at), lines: [message], rows });
}

function question(userId: string, message: string, yes: (string | number)[], no: (string | number)[], image?: ScreenParts["image"]): V2Payload {
  return screen({ ...(image ? { image } : {}), lines: [message], rows: [row(button(userId, "Sim", yes, ButtonStyle.Primary), button(userId, "Não", no))] });
}

/** Recebe o que o servidor mandou e mostra (ou diz que nada veio / que já tinha). */
async function receive(session: Session, kind: MysteryGiftKind, intro?: string): Promise<V2Payload> {
  const { container, userId } = session;
  const next = await nextGift(container.mysteryGifts!, userId, kind);
  const prefix = intro ? intro + "\n" : "";
  if (next.kind === "nothing") return homeScreen(userId, prefix + MG_TEXT.nothing);
  if (next.kind === "already") return homeScreen(userId, prefix + (kind === "card" ? MG_TEXT.alreadyCard : MG_TEXT.alreadyNews));
  // recebido e guardado no save juntos: senão o cartão contaria como recebido sem estar com o jogador
  await atomic(container, async () => {
    await receiveGift(session, next.gift);
    await saveSession(session);
  });
  const message = prefix + (kind === "card" ? MG_TEXT.cardReceived : MG_TEXT.newsReceived);
  return kind === "card" ? cardScreen(session, next.gift, message) : newsScreen(session, next.gift, message);
}

/** As telas do Mystery Gift a partir de uma ação dos botões. */
export async function mysteryGiftAction(session: Session, action: string, arg: string | undefined): Promise<V2Payload> {
  const { container, userId, state } = session;
  if (!container.mysteryGifts || !mysteryGiftEnabled(state)) return homeScreen(userId, "O Mystery Gift ainda não está disponível.");
  switch (action) {
    case "card": {
      const gift = await savedGift(session, "card");
      return gift ? cardScreen(session, gift, MG_TEXT.whatCard) : receive(session, "card", MG_TEXT.noCard);
    }
    case "crecv": {
      const current = await savedGift(session, "card");
      if (!current) return receive(session, "card");
      const next = await nextGift(container.mysteryGifts, userId, "card");
      if (next.kind !== "new") return cardScreen(session, current, next.kind === "nothing" ? MG_TEXT.nothing : MG_TEXT.alreadyCard);
      // MG_STATE_CLIENT_ASK_TOSS e, sem o prêmio retirado, MG_STATE_CLIENT_ASK_TOSS_UNRECEIVED
      return question(userId, MG_TEXT.throwAwayForNew, ["crecv2"], ["card"]);
    }
    case "crecv2": {
      const current = await savedGift(session, "card");
      if (current && !(await container.mysteryGifts.delivered(userId, current.id))) return question(userId, MG_TEXT.notReceivedForNew, ["crecvok"], ["card"]);
      return receive(session, "card");
    }
    case "crecvok":
      return receive(session, "card");
    case "ctoss":
      if (!(await savedGift(session, "card"))) return homeScreen(userId);
      return question(userId, MG_TEXT.tossCard, ["ctoss2"], ["card"]);
    case "ctoss2": {
      const current = await savedGift(session, "card");
      if (current && !(await container.mysteryGifts.delivered(userId, current.id))) return question(userId, MG_TEXT.tossNotReceived, ["ctossok"], ["card"]);
      return mysteryGiftAction(session, "ctossok", undefined);
    }
    case "ctossok":
      tossWonderCard(state);
      await saveSession(session);
      return homeScreen(userId, MG_TEXT.cardTossed);
    case "news": {
      const gift = await savedGift(session, "news");
      return gift ? newsScreen(session, gift, MG_TEXT.whatNews, Number(arg) || 0) : receive(session, "news", MG_TEXT.noNews);
    }
    case "nrecv": {
      const current = await savedGift(session, "news");
      if (!current) return receive(session, "news");
      const next = await nextGift(container.mysteryGifts, userId, "news");
      // sClientScript_SaveNews: a notícia nova entra no lugar da antiga sem perguntar
      if (next.kind === "new") return receive(session, "news");
      return newsScreen(session, current, next.kind === "nothing" ? MG_TEXT.nothing : MG_TEXT.alreadyNews);
    }
    case "ntoss":
      if (!(await savedGift(session, "news"))) return homeScreen(userId);
      return question(userId, MG_TEXT.tossNews, ["ntossok"], ["news"]);
    case "ntossok":
      tossWonderNews(state);
      await saveSession(session);
      return homeScreen(userId, MG_TEXT.newsTossed);
    default:
      return homeScreen(userId);
  }
}

/** Abre o Mystery Gift na mensagem do jogo (a opção do menu do .jogar). */
export async function openMysteryGift(session: Session, interaction: ComponentInteraction): Promise<void> {
  await respond(interaction, await homeScreen(session.userId));
}

async function respond(interaction: ComponentInteraction, payload: V2Payload): Promise<void> {
  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
  await interaction.editReply({ ...payload, attachments: [] });
}

export const mysteryGiftButton = defineButton({
  prefix: MYSTERY_GIFT_PREFIX,
  async execute(interaction, [userId, action, arg], container: Container) {
    if (!userId || interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Esse jogo não é seu. Use `" + container.config.discord.prefix + "jogar` para abrir o seu.")));
      return;
    }
    const paused = await pauseBlock(container, "presentes", userId);
    if (paused) {
      await interaction.reply(ephemeral(errorNotice(paused)));
      return;
    }
    await withCampaignLock(userId, async () => {
      const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
      if ("error" in opened) {
        await interaction.reply(ephemeral(errorNotice(opened.error)));
        return;
      }
      if (opened.state.script || opened.state.frames.length || opened.state.battle || opened.state.travel) {
        await interaction.reply(ephemeral(errorNotice("Agora não dá: termine o que está fazendo no jogo e abra o Mystery Gift pelo menu.")));
        return;
      }
      await respond(interaction, await mysteryGiftAction(opened, action ?? "home", arg));
    });
  },
});

