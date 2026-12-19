import { Collection, MessageFlags, MessageFlagsBitField, type ChatInputCommandInteraction, type Message, type MessageFlagsResolvable, type User } from "discord.js";
import type { SlashVisibility } from "./types.js";

const VISIBILITY = Symbol("slidedex.visibility");

type Marked = { [VISIBILITY]?: SlashVisibility };
type Body = Record<string, unknown> & { flags?: MessageFlagsResolvable };

/** No comando de barra, esta resposta fica só para quem usou (no comando com ponto é um reply normal). */
export function personal<T extends object>(payload: T): T {
  return { ...payload, [VISIBILITY]: "personal" };
}

/** No comando de barra, esta resposta fica no canal para todo mundo ver. */
export function publicly<T extends object>(payload: T): T {
  return { ...payload, [VISIBILITY]: "public" };
}

export function visibilityOf(payload: unknown): SlashVisibility | undefined {
  return payload && typeof payload === "object" ? (payload as Marked)[VISIBILITY] : undefined;
}

function bodyOf(payload: unknown): Body {
  const body: Body & Marked = typeof payload === "string" ? { content: payload } : { ...(payload as Body) };
  delete body[VISIBILITY];
  return body;
}

function withFlags(body: Body, visibility: SlashVisibility): Body {
  const flags = (MessageFlagsBitField.resolve(body.flags ?? 0) & ~MessageFlags.Ephemeral) | (visibility === "personal" ? MessageFlags.Ephemeral : 0);
  return { ...body, flags };
}

/** Editar só aceita estas flags (o efêmero vale o que foi reservado; sem notificação só no envio). */
const EDITABLE_FLAGS = MessageFlags.IsComponentsV2 | MessageFlags.SuppressEmbeds;

function withoutEphemeral(body: Body): Body {
  const flags = MessageFlagsBitField.resolve(body.flags ?? 0) & EDITABLE_FLAGS;
  const { flags: _flags, ...rest } = body;
  return flags ? { ...rest, flags } : rest;
}

/** Aviso só de texto (sem cartão nem anexo): num comando público (o /jogar) fica só para quem usou. */
export function isPlainNotice(body: Body): boolean {
  const components = body.components as unknown[] | undefined;
  const files = body.files as unknown[] | undefined;
  const embeds = body.embeds as unknown[] | undefined;
  return typeof body.content === "string" && !components?.length && !files?.length && !embeds?.length;
}

/** O pedaço da interação que o responder usa (os testes passam um falso). */
export type ReplyTarget = Pick<ChatInputCommandInteraction, "deferReply" | "reply" | "editReply" | "followUp" | "deleteReply" | "fetchReply">;

/**
 * As respostas de um comando de barra. A primeira vira reply (ou editReply, se já reservou com deferReply) e as
 * outras followUp; efêmero conforme o comando ou a marca da resposta (personal/publicly). Se a marca não bate com o
 * que já foi reservado, a reserva sai e a resposta vem como followUp do jeito certo.
 */
export class SlashResponder {
  private claimed = false;
  private deferring: Promise<unknown> | undefined;
  private deferredAs: SlashVisibility | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly interaction: ReplyTarget,
    readonly visibility: SlashVisibility,
  ) {}

  get responded(): boolean {
    return this.claimed;
  }

  get deferred(): SlashVisibility | undefined {
    return this.deferredAs;
  }

  /** Reserva a resposta ("pensando…"), efêmera ou não conforme o comando. */
  defer(): Promise<unknown> {
    if (this.claimed || this.deferring) return this.deferring ?? Promise.resolve();
    this.deferredAs = this.visibility;
    this.deferring = this.interaction.deferReply(this.visibility === "personal" ? { flags: MessageFlags.Ephemeral } : {}).catch(() => {
      this.deferredAs = undefined;
    });
    return this.deferring;
  }

  /** Se o handler não respondeu em ms (o Discord dá 3 s), reserva sozinho. */
  autoDefer(ms: number, onAuto?: () => void): void {
    this.timer = setTimeout(() => {
      if (this.claimed || this.deferring) return;
      onAuto?.();
      void this.defer();
    }, ms);
    this.timer.unref?.();
  }

  async send(payload: unknown): Promise<Message> {
    const body = bodyOf(payload);
    const want = visibilityOf(payload) ?? (this.visibility === "public" && isPlainNotice(body) ? "personal" : this.visibility);
    const first = !this.claimed;
    this.claimed = true;
    if (this.deferring) await this.deferring;
    if (!first) return this.wrap(await this.interaction.followUp(withFlags(body, want) as never), want);
    if (this.deferredAs === want) return this.wrap(await this.interaction.editReply(withoutEphemeral(body) as never), want);
    if (this.deferredAs) {
      await this.interaction.deleteReply().catch(() => undefined);
      return this.wrap(await this.interaction.followUp(withFlags(body, want) as never), want);
    }
    const response = await this.interaction.reply({ ...withFlags(body, want), withResponse: true } as never);
    const message = (response as { resource?: { message?: Message | null } | null } | undefined)?.resource?.message ?? (await this.interaction.fetchReply());
    return this.wrap(message, want);
  }

  /** O handler acabou: sem resposta nenhuma, a reserva sai (ou um "Pronto" só para quem usou). */
  async finish(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    if (this.claimed) return;
    this.claimed = true;
    if (this.deferring) {
      await this.deferring;
      if (this.deferredAs) await this.interaction.deleteReply().catch(() => undefined);
      return;
    }
    await this.interaction.reply({ content: "✅ Pronto.", flags: MessageFlags.Ephemeral }).catch(() => undefined);
  }

  /** Mensagem efêmera não se edita pelo canal: o edit e o delete passam pelo webhook da interação. */
  private wrap(message: Message, visibility: SlashVisibility): Message {
    if (visibility !== "personal" || !message) return message;
    const target = message as Message & { edit: unknown; delete: unknown };
    target.edit = ((options: unknown) => this.interaction.editReply({ ...withoutEphemeral(bodyOf(options)), message: message.id } as never)) as Message["edit"];
    target.delete = (async () => {
      await this.interaction.deleteReply(message.id);
      return message;
    }) as Message["delete"];
    return message;
  }
}

const USER_TOKEN = /^<@!?(\d{17,20})>$/;
const CHANNEL_TOKEN = /^<#(\d{17,20})>$/;

/**
 * O "message" que os comandos com ponto recebem, montado a partir do comando de barra: autor, servidor, canal,
 * menções (dos args <@id> e <#id>) e o reply, que responde à interação.
 */
export async function slashMessage(interaction: ChatInputCommandInteraction, responder: SlashResponder, args: string[], prefix: string, name: string): Promise<Message<true>> {
  const users = new Collection<string, User>();
  const channels = new Collection<string, unknown>();
  for (const arg of args) {
    const userId = USER_TOKEN.exec(arg)?.[1];
    if (userId && !users.has(userId)) {
      const user = await interaction.client.users.fetch(userId).catch(() => undefined);
      if (user) users.set(userId, user);
    }
    const channelId = CHANNEL_TOKEN.exec(arg)?.[1];
    if (channelId && !channels.has(channelId)) {
      const channel = interaction.client.channels.cache.get(channelId) ?? (await interaction.client.channels.fetch(channelId).catch(() => undefined));
      if (channel) channels.set(channelId, channel);
    }
  }
  const adapter = {
    id: interaction.id,
    client: interaction.client,
    author: interaction.user,
    member: interaction.member,
    guild: interaction.guild,
    guildId: interaction.guildId,
    channel: interaction.channel,
    channelId: interaction.channelId,
    content: [prefix + name, ...args.map((arg) => (/\s/.test(arg) ? '"' + arg + '"' : arg))].join(" "),
    createdTimestamp: interaction.createdTimestamp,
    createdAt: interaction.createdAt,
    attachments: new Collection(),
    reference: null,
    flags: new MessageFlagsBitField(0),
    mentions: {
      users,
      channels,
      members: new Collection(),
      roles: new Collection(),
      repliedUser: null,
      everyone: false,
      has: (target: { id: string } | string) => users.has(typeof target === "string" ? target : target.id),
    },
    inGuild: () => true,
    reply: (payload: unknown) => responder.send(payload),
    react: async () => undefined,
    delete: async () => adapter,
    fetch: async () => adapter,
  };
  return adapter as unknown as Message<true>;
}
