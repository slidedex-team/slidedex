import { ButtonBuilder, ButtonStyle, MessageFlags, SectionBuilder, TextDisplayBuilder } from "discord.js";

/** Uma linha do canal, com o botão que abre a página dela no site (url inteira). */
export interface FeedLine {
  text: string;
  link?: { label: string; url: string } | undefined;
}

/** Destino das mensagens (um canal de texto do Discord). */
export interface FeedTarget {
  send(options: { components: (TextDisplayBuilder | SectionBuilder)[]; flags: MessageFlags.IsComponentsV2; allowedMentions: { parse: [] } }): Promise<unknown>;
}

/** O Discord aceita 40 componentes e 4000 letras por mensagem; a linha com botão gasta 3 (a seção, o texto e o botão). */
const MESSAGE_LIMIT = 3800;
const COMPONENT_LIMIT = 40;
const LINE_LIMIT = 1000;

/** Junta as linhas em mensagens que cabem no Discord. */
export function chunkLines(lines: FeedLine[], limit = MESSAGE_LIMIT): FeedLine[][] {
  const messages: FeedLine[][] = [];
  let size = 0;
  let parts = 0;
  for (const raw of lines) {
    const line = raw.text.length > LINE_LIMIT ? { ...raw, text: raw.text.slice(0, LINE_LIMIT) + "…" } : raw;
    const cost = line.link ? 3 : 1;
    if (!messages.length || size + line.text.length > limit || parts + cost > COMPONENT_LIMIT) {
      messages.push([]);
      size = parts = 0;
    }
    messages.at(-1)!.push(line);
    size += line.text.length;
    parts += cost;
  }
  return messages;
}

/** A linha com o botão do lado (ou só o texto, sem página para abrir). */
export function lineComponent({ text, link }: FeedLine): TextDisplayBuilder | SectionBuilder {
  const content = new TextDisplayBuilder().setContent(text);
  return link ? new SectionBuilder().addTextDisplayComponents(content).setButtonAccessory(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(link.label).setURL(link.url)) : content;
}

/**
 * Um canal do Discord que recebe linhas em lotes a cada poucos segundos (o feed de atividade do logdex),
 * para não esbarrar no limite de mensagens. Antes do bot conectar, as linhas esperam na fila.
 */
export class ChannelFeed {
  private queue: FeedLine[] = [];
  private dropped = 0;
  private timer: NodeJS.Timeout | undefined;
  private target: FeedTarget | undefined;
  private sending = false;
  private failed = false;

  constructor(private readonly options: { intervalMs?: number; maxQueue?: number; perFlush?: number } = {}) {}

  push(text: string, link?: FeedLine["link"]): void {
    this.queue.push({ text, link });
    const max = this.options.maxQueue ?? 300;
    if (this.queue.length > max) {
      this.dropped += this.queue.length - max;
      this.queue.splice(0, this.queue.length - max);
    }
    this.schedule();
  }

  attach(target: FeedTarget): void {
    this.target = target;
    this.schedule();
  }

  private schedule(): void {
    if (this.timer || !this.target || !this.queue.length) return;
    this.timer = setTimeout(() => void this.flush(), this.options.intervalMs ?? 5_000);
    this.timer.unref?.();
  }

  /** Manda o que está na fila (alguns lotes por vez; o resto vai no próximo). */
  async flush(all = false): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.target || this.sending || !this.queue.length) return;
    this.sending = true;
    try {
      const lines = this.queue.splice(0, this.queue.length);
      if (this.dropped) {
        lines.unshift({ text: `-# ${this.dropped} acontecimento(s) ficaram de fora (fila cheia).` });
        this.dropped = 0;
      }
      const messages = chunkLines(lines);
      const now = all ? messages.length : (this.options.perFlush ?? 3);
      this.queue.unshift(...messages.slice(now).flat());
      for (const message of messages.slice(0, now)) {
        await this.target.send({ components: message.map(lineComponent), flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).then(
          () => (this.failed = false),
          (error: unknown) => {
            if (!this.failed) console.warn("Não consegui mandar a mensagem para o canal de atividade", error);
            this.failed = true;
          },
        );
      }
    } finally {
      this.sending = false;
      this.schedule();
    }
  }
}
