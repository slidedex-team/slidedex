import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, type MessageActionRowComponentBuilder, type ModalSubmitInteraction } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { checkGiftText, MAX_VALID_DAYS, OT_NAME_LENGTH, parseItemReward, parsePokemonReward } from "../../modules/mysteryGift/admin.js";
import type { MysteryGiftRepository } from "../../modules/mysteryGift/repository.js";
import { WONDER_TEXT_LENGTH } from "../../modules/mysteryGift/render.js";
import { BACKGROUND_NAMES, giftExpiry, isReceivable, type MysteryGift, type MysteryGiftKind } from "../../modules/mysteryGift/types.js";
import { giftImage, rewardLabel } from "../../modules/mysteryGift/view.js";
import { noteAdmin } from "../../modules/ops/adminLog.js";
import { foldOptions, foldPage, selectMenu } from "../../modules/ui/picker.js";
import { COLORS, ephemeral, errorNotice, gallery, text, v2, type V2Payload } from "../../modules/ui/v2.js";

/**
 * .evento: o dono do bot cria as distribuições do Mystery Gift. Um Wonder Card (título, subtítulo, texto, cor e um
 * prêmio: item ou Pokémon de evento) que o entregador do Centro Pokémon dá uma vez a cada jogador, ou uma Wonder News só
 * com texto. Rascunho → Publicar → Encerrar; os jogadores recebem pelo Mystery Gift do .jogar.
 */
export const EVENT_PREFIX = "evento";

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;

function button(ownerId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId(EVENT_PREFIX, ownerId, ...args)).setLabel(label).setStyle(style);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...components: (ButtonBuilder | ReturnType<typeof selectMenu>)[]): Row {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

const date = (value: Date) => value.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const kindLabel = (kind: MysteryGiftKind) => (kind === "card" ? "Wonder Card" : "Wonder News");
const kindEmoji = (kind: MysteryGiftKind) => (kind === "card" ? "🎴" : "📰");

export function giftStatus(gift: MysteryGift, now = Date.now()): string {
  if (gift.status === "draft") return "rascunho";
  if (gift.status === "ended") return "encerrada";
  const expiry = giftExpiry(gift);
  if (!isReceivable(gift, now)) return "vencida em " + date(expiry!);
  return expiry ? "ativa até " + date(expiry) : "ativa, sem prazo";
}

export async function listScreen(container: Container, ownerId: string, notice?: string, page = 0): Promise<V2Payload> {
  const repo = container.mysteryGifts!;
  const gifts = await repo.list();
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const lines = await Promise.all(gifts.slice(0, 12).map(async (gift) => {
    const stats = gift.status === "draft" ? undefined : await repo.stats(gift.id);
    return kindEmoji(gift.kind) + " `#" + gift.id + "` **" + gift.title + "** · " + giftStatus(gift) + (stats ? " · recebida por " + stats.received + (gift.kind === "card" ? ", prêmio entregue a " + stats.delivered : "") : "");
  }));
  card.addTextDisplayComponents(text("### 🎁 Mystery Gift: distribuições", "Os jogadores recebem pela opção **Mystery Gift** do menu do `.jogar` (depois de ganhar a Pokédex). O prêmio do Wonder Card sai com o entregador do 2º andar do Centro Pokémon, uma vez por jogador.", "", ...(lines.length ? lines : ["Nenhuma distribuição ainda."]), notice && "\n> " + notice));
  if (gifts.length) card.addActionRowComponents(row(selectMenu(customId(EVENT_PREFIX, ownerId, "open"), "Abrir uma distribuição…", foldOptions(gifts.map((gift) => ({ label: "#" + gift.id + " " + gift.title, value: String(gift.id), description: kindLabel(gift.kind) + " · " + giftStatus(gift), emoji: { name: kindEmoji(gift.kind) } })), page))));
  card.addActionRowComponents(row(button(ownerId, "Novo Wonder Card", ["new", "card"], ButtonStyle.Primary, "🎴"), button(ownerId, "Nova Wonder News", ["new", "news"], ButtonStyle.Primary, "📰")));
  return v2(card);
}

export async function giftScreen(container: Container, ownerId: string, gift: MysteryGift, notice?: string, confirmEnd = false): Promise<V2Payload> {
  const image = await giftImage(container, gift);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  card.addMediaGalleryComponents(gallery({ url: image.url, description: kindLabel(gift.kind) }));
  const reward = gift.reward;
  const stats = gift.status === "draft" ? undefined : await container.mysteryGifts!.stats(gift.id);
  card.addTextDisplayComponents(text(
    "### " + kindEmoji(gift.kind) + " " + kindLabel(gift.kind) + " #" + gift.id + " · " + giftStatus(gift),
    gift.kind === "card" && "**Prêmio:** " + (reward ? rewardLabel(container, reward) + (reward.kind === "pokemon" ? " (OT " + reward.otName + ", ID " + String(reward.otId).padStart(5, "0") + (reward.moves.length ? ", golpes: " + reward.moves.map((name) => container.gameData.move(name)?.displayName ?? name).join(", ") : "") + ")" : "") : "escolha um item ou um Pokémon"),
    "**Validade:** " + (gift.validDays ? gift.validDays + (gift.validDays === 1 ? " dia" : " dias") + " depois de publicar" : "sem prazo (até encerrar)"),
    stats && "**Recebida por:** " + stats.received + (stats.received === 1 ? " jogador" : " jogadores") + (gift.kind === "card" ? " · **prêmio entregue a:** " + stats.delivered : ""),
    notice && "> " + notice,
  ));
  if (gift.status === "draft") {
    const edits = [button(ownerId, "Editar texto", ["edit", gift.id], ButtonStyle.Secondary, "✏️")];
    if (gift.kind === "card") edits.push(button(ownerId, "Prêmio: item", ["item", gift.id], ButtonStyle.Secondary, "🎒"), button(ownerId, "Prêmio: Pokémon", ["mon", gift.id], ButtonStyle.Secondary, "🐾"));
    card.addActionRowComponents(row(...edits));
    card.addActionRowComponents(row(selectMenu(customId(EVENT_PREFIX, ownerId, "bg", gift.id), "Cor do " + (gift.kind === "card" ? "cartão" : "jornal"), BACKGROUND_NAMES.map((name, index) => ({ label: name, value: String(index) })), String(gift.background))));
    card.addActionRowComponents(row(button(ownerId, "Publicar", ["pub", gift.id], ButtonStyle.Success, "📡").setDisabled(gift.kind === "card" && !reward), button(ownerId, "Apagar rascunho", ["del", gift.id], ButtonStyle.Danger), button(ownerId, "Voltar", ["list"])));
  } else if (gift.status === "active" && confirmEnd) {
    card.addActionRowComponents(row(button(ownerId, "Sim, encerrar", ["endok", gift.id], ButtonStyle.Danger), button(ownerId, "Não", ["open", gift.id])));
  } else if (gift.status === "active") {
    card.addActionRowComponents(row(button(ownerId, "Encerrar", ["end", gift.id], ButtonStyle.Danger), button(ownerId, "Voltar", ["list"])));
  } else card.addActionRowComponents(row(button(ownerId, "Voltar", ["list"])));
  return v2(card, [image.file]);
}

function input(id: string, label: string, options: { value?: string; max: number; required?: boolean; paragraph?: boolean; placeholder?: string }): ActionRowBuilder<TextInputBuilder> {
  const field = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(options.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(options.max).setRequired(options.required ?? false);
  if (options.value) field.setValue(options.value.slice(0, options.max));
  if (options.placeholder) field.setPlaceholder(options.placeholder.slice(0, 100));
  return new ActionRowBuilder<TextInputBuilder>().addComponents(field);
}

function textModal(ownerId: string, kind: MysteryGiftKind, gift?: MysteryGift): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(customId(EVENT_PREFIX, ownerId, "text", kind, gift?.id ?? 0)).setTitle(kindLabel(kind));
  modal.addComponents(input("title", "Título", { value: gift?.title, max: WONDER_TEXT_LENGTH, required: true }));
  if (kind === "card") modal.addComponents(input("subtitle", "Subtítulo (opcional, à direita)", { value: gift?.subtitle ?? "SlideDex", max: WONDER_TEXT_LENGTH }));
  modal.addComponents(input("body", kind === "card" ? "Texto do cartão (até 4 linhas)" : "Notícia (até 10 linhas)", { value: gift?.body, max: kind === "card" ? 4 * WONDER_TEXT_LENGTH : 10 * WONDER_TEXT_LENGTH, required: true, paragraph: true }));
  modal.addComponents(input("days", "Validade em dias (vazio = sem prazo)", { value: gift?.validDays ? String(gift.validDays) : undefined, max: 3, placeholder: "1 a " + MAX_VALID_DAYS }));
  return modal;
}

function itemModal(ownerId: string, gift: MysteryGift): ModalBuilder {
  const reward = gift.reward?.kind === "item" ? gift.reward : undefined;
  return new ModalBuilder()
    .setCustomId(customId(EVENT_PREFIX, ownerId, "item", gift.id))
    .setTitle("Prêmio: item")
    .addComponents(input("item", "Item (nome em inglês)", { value: reward?.item, max: 40, required: true, placeholder: "Rare Candy" }), input("quantity", "Quantidade (1 a 99)", { value: reward ? String(reward.quantity) : "1", max: 2 }));
}

function monModal(ownerId: string, gift: MysteryGift): ModalBuilder {
  const reward = gift.reward?.kind === "pokemon" ? gift.reward : undefined;
  return new ModalBuilder()
    .setCustomId(customId(EVENT_PREFIX, ownerId, "mon", gift.id))
    .setTitle("Prêmio: Pokémon de evento")
    .addComponents(
      input("species", "Espécie (nome ou número)", { value: reward ? String(reward.species) : undefined, max: 20, required: true, placeholder: "Mew" }),
      input("level", "Nível (1 a 100)", { value: reward ? String(reward.level) : "10", max: 3 }),
      input("moves", "Golpes (opcional, separados por vírgula)", { value: reward?.moves.join(", "), max: 100, placeholder: "Psychic, Ancient Power" }),
      input("ot", "Treinador original (OT, até " + OT_NAME_LENGTH + " letras)", { value: reward?.otName ?? "EVENTO", max: OT_NAME_LENGTH, required: true }),
      input("otid", "ID do OT (0 a 65535; vazio = nº do cartão)", { value: reward ? String(reward.otId) : undefined, max: 5 }),
    );
}

async function respond(interaction: ComponentInteraction | ModalSubmitInteraction, payload: V2Payload): Promise<void> {
  if (interaction.isModalSubmit() && !interaction.isFromMessage()) {
    await interaction.reply(payload);
    return;
  }
  if (interaction.deferred || interaction.replied) await interaction.editReply({ ...payload, attachments: [] });
  else await interaction.update({ ...payload, attachments: [] });
}

async function draft(repo: MysteryGiftRepository, id: number): Promise<MysteryGift | undefined> {
  const gift = await repo.find(id);
  return gift?.status === "draft" ? gift : undefined;
}

export const eventButton = defineButton({
  prefix: EVENT_PREFIX,
  async execute(interaction, [ownerId, action, ...rest], container) {
    const repo = container.mysteryGifts;
    if (!ownerId || interaction.user.id !== ownerId || !container.permissions.isOwner(ownerId) || !repo) {
      await interaction.reply(ephemeral(errorNotice("Só o dono do bot cria as distribuições do Mystery Gift.")));
      return;
    }
    const id = Number(interaction.isStringSelectMenu() && action === "open" ? interaction.values[0] : rest[0]) || 0;
    const log = (what: string) => container.logger.info("[evento] " + ownerId + " " + what);
    switch (action) {
      case "list":
        return respond(interaction, await listScreen(container, ownerId));
      case "new":
        await interaction.showModal(textModal(ownerId, rest[0] === "news" ? "news" : "card"));
        return;
      case "open": {
        const page = interaction.isStringSelectMenu() ? foldPage(interaction.values[0]) : undefined;
        if (page !== undefined) return respond(interaction, await listScreen(container, ownerId, undefined, page));
        const gift = await repo.find(id);
        return respond(interaction, gift ? await giftScreen(container, ownerId, gift) : await listScreen(container, ownerId, "Essa distribuição não existe mais."));
      }
      case "edit":
      case "item":
      case "mon": {
        const gift = await draft(repo, id);
        if (!gift) return respond(interaction, await listScreen(container, ownerId, "Só dá para mudar um rascunho."));
        await interaction.showModal(action === "edit" ? textModal(ownerId, gift.kind, gift) : action === "item" ? itemModal(ownerId, gift) : monModal(ownerId, gift));
        return;
      }
      case "bg": {
        const gift = await draft(repo, id);
        const background = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : NaN;
        if (!gift || !Number.isInteger(background)) return respond(interaction, await listScreen(container, ownerId));
        return respond(interaction, await giftScreen(container, ownerId, (await repo.update(id, { background })) ?? gift));
      }
      case "pub": {
        const gift = await draft(repo, id);
        if (!gift) return respond(interaction, await listScreen(container, ownerId));
        if (gift.kind === "card" && !gift.reward) return respond(interaction, await giftScreen(container, ownerId, gift, "Escolha o prêmio antes de publicar."));
        const published = (await repo.update(id, { status: "active", publishedAt: new Date() }))!;
        log("publicou o " + kindLabel(gift.kind) + " #" + id + " (" + gift.title + ")");
        await noteAdmin(container, ownerId, "Publiquei o " + kindLabel(gift.kind) + " #" + id + " (" + gift.title + ").");
        return respond(interaction, await giftScreen(container, ownerId, published, "📡 Publicado! Os jogadores já recebem pelo Mystery Gift do `.jogar`."));
      }
      case "del": {
        await repo.remove(id);
        return respond(interaction, await listScreen(container, ownerId, "Rascunho apagado."));
      }
      case "end": {
        const gift = await repo.find(id);
        if (!gift || gift.status !== "active") return respond(interaction, await listScreen(container, ownerId));
        return respond(interaction, await giftScreen(container, ownerId, gift, "Encerrar? Ninguém mais recebe " + (gift.kind === "card" ? "este cartão; quem já tem ainda pode retirar o prêmio." : "esta notícia."), true));
      }
      case "endok": {
        const gift = await repo.find(id);
        if (!gift || gift.status !== "active") return respond(interaction, await listScreen(container, ownerId));
        const ended = (await repo.update(id, { status: "ended" }))!;
        log("encerrou o " + kindLabel(gift.kind) + " #" + id);
        await noteAdmin(container, ownerId, "Encerrei o " + kindLabel(gift.kind) + " #" + id + " (" + gift.title + ").");
        return respond(interaction, await giftScreen(container, ownerId, ended, "Encerrado."));
      }
      default:
        return respond(interaction, await listScreen(container, ownerId));
    }
  },
  async modal(interaction, [ownerId, action, ...rest], container) {
    const repo = container.mysteryGifts;
    if (!ownerId || interaction.user.id !== ownerId || !container.permissions.isOwner(ownerId) || !repo) return;
    const field = (name: string) => {
      try {
        return interaction.fields.getTextInputValue(name);
      } catch {
        return "";
      }
    };
    const fail = (error: string) => interaction.reply(ephemeral(errorNotice(error))).then(() => undefined);
    if (action === "text") {
      const kind: MysteryGiftKind = rest[0] === "news" ? "news" : "card";
      const checked = await checkGiftText(kind, { title: field("title"), subtitle: field("subtitle"), body: field("body"), days: field("days") });
      if ("error" in checked) return fail(checked.error);
      const id = Number(rest[1]) || 0;
      const gift = id ? await draft(repo, id) : undefined;
      if (id && !gift) return fail("Só dá para mudar um rascunho.");
      const saved = gift ? await repo.update(gift.id, checked) : await repo.create({ kind, ...checked, createdBy: ownerId });
      if (!gift) container.logger.info("[evento] " + ownerId + " criou o rascunho #" + saved!.id);
      return respond(interaction, await giftScreen(container, ownerId, saved!));
    }
    const gift = await draft(repo, Number(rest[0]) || 0);
    if (!gift || gift.kind !== "card") return fail("Só dá para mudar o prêmio de um Wonder Card em rascunho.");
    const reward = action === "item"
      ? parseItemReward(container, field("item"), field("quantity"))
      : parsePokemonReward(container, { species: field("species"), level: field("level"), moves: field("moves"), otName: field("ot"), otId: field("otid") }, gift.id);
    if ("error" in reward) return fail(reward.error);
    return respond(interaction, await giftScreen(container, ownerId, (await repo.update(gift.id, { reward }))!));
  },
});

export default defineCommand({
  name: "evento",
  description: "Mystery Gift: o dono do bot cria Wonder Cards (com prêmio) e Wonder News para os jogadores.",
  aliases: ["mysterygift"],
  async execute({ message, container }) {
    if (!container.permissions.isOwner(message.author.id)) {
      await message.reply(errorNotice("Só o dono do bot pode usar esse comando."));
      return;
    }
    if (!container.mysteryGifts) {
      await message.reply(errorNotice("O Mystery Gift não está ligado neste bot."));
      return;
    }
    await message.reply(await listScreen(container, message.author.id));
  },
});
