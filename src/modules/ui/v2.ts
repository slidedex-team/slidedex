import {
  AttachmentBuilder,
  ContainerBuilder,
  MediaGalleryBuilder,
  MessageFlags,
  parseEmoji,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  type ActionRowBuilder,
  type MessageActionRowComponentBuilder,
} from "discord.js";

/** Emoji de botão/opção de menu a partir do texto do registro ("<:nome:id>" ou unicode); vazio vira undefined. */
export function componentEmoji(value: string | undefined): { id?: string; name?: string; animated?: boolean } | undefined {
  if (!value) return undefined;
  const parsed = parseEmoji(value);
  if (!parsed) return undefined;
  return { ...(parsed.id ? { id: parsed.id } : {}), ...(parsed.name ? { name: parsed.name } : {}), ...(parsed.animated ? { animated: true } : {}) };
}

export const COLORS = {
  brand: 0xd64541,
  shiny: 0xf7c948,
  success: 0x4caf50,
  warning: 0xf0a020,
  error: 0xc0392b,
  neutral: 0x5865f2,
} as const;

export type V2Payload = {
  components: (ContainerBuilder | TextDisplayBuilder | MediaGalleryBuilder | ActionRowBuilder<MessageActionRowComponentBuilder>)[];
  files: AttachmentBuilder[];
  flags: MessageFlags.IsComponentsV2;
  allowedMentions: { parse: []; repliedUser: false };
};

export function v2(
  components: V2Payload["components"] | ContainerBuilder,
  files: AttachmentBuilder[] = [],
): V2Payload {
  return {
    components: Array.isArray(components) ? components : [components],
    files,
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false },
  };
}

export function text(...lines: (string | null | undefined | false)[]): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(lines.filter((line): line is string => Boolean(line)).join("\n"));
}

export function separator(options: { divider?: boolean; large?: boolean } = {}): SeparatorBuilder {
  return new SeparatorBuilder()
    .setDivider(options.divider ?? true)
    .setSpacing(options.large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

export function section(content: string | TextDisplayBuilder | TextDisplayBuilder[], thumbnailUrl: string, description?: string): SectionBuilder {
  const displays = Array.isArray(content) ? content : [typeof content === "string" ? text(content) : content];
  return new SectionBuilder()
    .addTextDisplayComponents(...displays)
    .setThumbnailAccessory((thumbnail) => {
      thumbnail.setURL(thumbnailUrl);
      if (description) thumbnail.setDescription(description);
      return thumbnail;
    });
}

export function gallery(...items: { url: string; description?: string; spoiler?: boolean }[]): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    ...items.map((item) => (builder: import("discord.js").MediaGalleryItemBuilder) => {
      builder.setURL(item.url);
      if (item.description) builder.setDescription(item.description);
      if (item.spoiler) builder.setSpoiler(true);
      return builder;
    }),
  );
}

export function attachment(buffer: Buffer, name: string): { file: AttachmentBuilder; url: string } {
  return { file: new AttachmentBuilder(buffer, { name }), url: `attachment://${name}` };
}

/** Mensagem só de texto (avisos e erros): sem container, como uma mensagem normal do Discord. */
export type TextPayload = {
  content: string;
  components: [];
  files: [];
  allowedMentions: { parse: []; repliedUser: false };
};

/** Qualquer resposta do bot: o cartão (Components V2, com imagem e botões) ou texto puro. */
export type Payload = V2Payload | TextPayload;

export function notice(message: string, _color?: number): TextPayload {
  return { content: message.slice(0, 2000), components: [], files: [], allowedMentions: { parse: [], repliedUser: false } };
}

export const errorNotice = (message: string): TextPayload => notice(message);

/**
 * O aviso dentro de um cartão: só para trocar o conteúdo de uma mensagem que já é Components V2 (interaction.update,
 * edit), porque o Discord não deixa uma mensagem V2 voltar a ser texto.
 */
export function noticeCard(message: string, color: number = COLORS.neutral): V2Payload {
  return v2(new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(text(message)));
}

export const errorCard = (message: string) => noticeCard(message, COLORS.error);

/** O aviso em texto virando cartão, para quando a resposta edita uma mensagem que já é Components V2. */
export function asCard(payload: Payload): V2Payload {
  return "content" in payload ? noticeCard(payload.content) : payload;
}

/** Resposta efêmera: com a flag de Components V2 só quando a mensagem tem componentes. */
export function ephemeral<T extends { components: unknown[] }>(payload: T): T & { flags: number } {
  return { ...payload, flags: payload.components.length ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral : MessageFlags.Ephemeral };
}
