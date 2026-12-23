import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { gameOf } from "../../db/saves.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { renderMailScreen, type MailScreen } from "../mail-render/index.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { attachment, COLORS, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { row } from "../ui/picker.js";
import type { CampaignState } from "../campaign/state.js";
import { heldMail, MAIL_LINE_WORDS, MAIL_TEXT, MAIL_WORD_LENGTH, type MailMessage } from "./mail.js";

/** Prefixo dos botões e da janela das cartas: mail:<userId>:<ação>:... */
export const MAIL_PREFIX = "mail";

/** O ícone da espécie de quem segurava (MailSpeciesToIconSpecies), para a Bead Mail e a Dream Mail. */
function iconOf(container: Container, mail: Pick<MailMessage, "species" | "form">): string | undefined {
  const ref = (mail.form ? container.sprites.find(String(mail.species), mail.form) : undefined) ?? container.sprites.find(String(mail.species));
  return ref ? container.sprites.iconPath(ref) : undefined;
}

/** ReadMail: a carta com a mensagem, ou só o papel (sem mensagem, como o VER da mochila). */
export function mailScreen(container: Container, item: string, gender: "male" | "female", mail?: MailMessage): MailScreen {
  const icon = mail ? iconOf(container, mail) : undefined;
  return { item, gender, ...(mail ? { message: { words: mail.words, author: mail.author } } : {}), ...(icon ? { icon } : {}) };
}

export async function mailImage(container: Container, screen: MailScreen) {
  const png = await renderMailScreen(screen).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a carta", error);
    return undefined;
  });
  return png ? attachment(png, "carta.png") : undefined;
}

/**
 * DoEasyChatScreen(EASY_CHAT_TYPE_MAIL): 9 palavras em 5 linhas (sLayout_5x2), cada linha num campo; as 4 primeiras com
 * 2 palavras e a última com 1, até 12 letras cada (como as do Easy Chat).
 */
export function mailModal(id: string, paper: string, lines: readonly string[] = []): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(id).setTitle(("Escrever a carta (" + paper + ")").slice(0, 45));
  MAIL_LINE_WORDS.forEach((count, index) => {
    const label = index + 1 + "ª linha" + (count === 1 ? " (1 palavra)" : " (2 palavras)");
    const input = new TextInputBuilder()
      .setCustomId("l" + index)
      .setLabel(label)
      .setStyle(TextInputStyle.Short)
      .setMaxLength(count * MAIL_WORD_LENGTH + count - 1)
      .setRequired(index === 0)
      .setValue(lines[index] ?? "");
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  });
  return modal;
}

function mailButton(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId(MAIL_PREFIX, userId, ...args)).setLabel(label.slice(0, 80)).setStyle(style);
  return emoji ? built.setEmoji(emoji) : built;
}

function backToParty(userId: string, owned: OwnedPokemon): ButtonBuilder {
  return new ButtonBuilder().setCustomId(customId("partyact", userId, owned.id, "party")).setLabel("Equipe").setStyle(ButtonStyle.Secondary).setEmoji("🐾");
}

export type HeldMailStep = "read" | "take" | "lose";

/**
 * MAIL da tela de equipe (CursorCB_Mail): READ mostra a carta e TAKE pergunta se ela vai para o PC
 * (gText_SendMailToPC); sem mandar, avisa que a mensagem se perde (gText_MailMessageWillBeLost).
 */
export async function heldMailCard(container: Container, owned: OwnedPokemon, state: CampaignState | undefined, gender: "male" | "female", step: HeldMailStep = "read", notice?: string): Promise<V2Payload> {
  const userId = owned.ownerId;
  const item = owned.data.heldItem ?? "orange-mail";
  const mail = heldMail(state, owned);
  const name = pokemonName(container, owned.data);
  const paper = container.gameData.item(item)?.displayName ?? item;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### " + container.emojis.item(item, "✉️") + " Carta de " + name));
  const image = await mailImage(container, { ...mailScreen(container, item, gender, mail), versionGroup: gameOf(userId) });
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: paper }));
  card.addTextDisplayComponents(text(mail ? name + " está segurando uma **" + paper + "** escrita por **" + mail.author + "**." : name + " está segurando uma **" + paper + "** sem mensagem."));
  if (notice) card.addTextDisplayComponents(text(notice));
  if (step === "take") {
    card.addSeparatorComponents(separator()).addTextDisplayComponents(text("✉️ " + MAIL_TEXT.sendToPc));
    card.addActionRowComponents(row(mailButton(userId, "Sim, mandar para o PC", ["topc", owned.id], ButtonStyle.Primary, "💻"), mailButton(userId, "Não", ["take", owned.id, "lose"])));
  } else if (step === "lose") {
    card.addSeparatorComponents(separator()).addTextDisplayComponents(text("⚠️ " + MAIL_TEXT.willBeLost));
    card.addActionRowComponents(row(mailButton(userId, "Sim, tirar a carta", ["tobag", owned.id], ButtonStyle.Danger), mailButton(userId, "Não", ["read", owned.id])));
  } else {
    card.addActionRowComponents(row(mailButton(userId, "Tirar a carta", ["take", owned.id], ButtonStyle.Secondary, "📤"), backToParty(userId, owned)));
  }
  return v2(card, image ? [image.file] : []);
}

/** VER da mochila (FieldUseFunc_Mail): o papel da carta, sem mensagem. */
export async function paperCard(container: Container, userId: string, item: string, gender: "male" | "female"): Promise<V2Payload> {
  const paper = container.gameData.item(item)?.displayName ?? item;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### " + container.emojis.item(item, "✉️") + " " + paper));
  const image = await mailImage(container, { ...mailScreen(container, item, gender), versionGroup: gameOf(userId) });
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: paper }));
  card.addTextDisplayComponents(text("-# Dê a carta a um Pokémon para escrever a mensagem (9 palavras)."));
  card.addActionRowComponents(row(new ButtonBuilder().setCustomId(customId("bag", userId, container.gameData.item(item)?.pocket ?? "items", item)).setLabel("Mochila").setStyle(ButtonStyle.Secondary).setEmoji("🎒")));
  return v2(card, image ? [image.file] : []);
}

/** O botão que abre a janela da carta para dar o papel a um Pokémon (de onde ele sai: a mochila ou a tela de equipe). */
export function writeMailButton(userId: string, pokemonId: number, item: string, from: "bag" | "party", label: string): ButtonBuilder {
  return mailButton(userId, label, ["write", pokemonId, item, from], ButtonStyle.Primary, "✍️");
}
