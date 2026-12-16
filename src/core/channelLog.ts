/** Destino das mensagens (um canal de texto do Discord). */
export interface FeedTarget {
  send(options: { content: string; allowedMentions: { parse: [] } }): Promise<unknown>;
}

const MESSAGE_LIMIT = 2000;
const LINE_LIMIT = 1000;

/** Junta as linhas em mensagens de até 2000 caracteres. */
export function chunkLines(lines: string[], limit = MESSAGE_LIMIT): string[] {
  const messages: string[] = [];
  let current = "";
  for (const raw of lines) {
    const line = raw.length > LINE_LIMIT ? raw.slice(0, LINE_LIMIT) + "…" : raw;
    if (current && current.length + line.length + 1 > limit) {
      messages.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current) messages.push(current);
  return messages;
}

/**
 * Um canal do Discord que recebe linhas em lotes a cada poucos segundos (o feed de atividade do logdex),
 * para não esbarrar no limite de mensagens. Antes do bot conectar, as linhas esperam na fila.
 */
export class ChannelFeed {
  private queue: string[] = [];
  private dropped = 0;
  private timer: NodeJS.Timeout | undefined;
  private target: FeedTarget | undefined;
  private sending = false;
  private failed = false;

  constructor(private readonly options: { intervalMs?: number; maxQueue?: number; perFlush?: number } = {}) {}

  push(line: string): void {
    this.queue.push(line);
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
        lines.unshift(`-# ${this.dropped} acontecimento(s) ficaram de fora (fila cheia).`);
        this.dropped = 0;
      }
      const messages = chunkLines(lines);
      const now = all ? messages.length : (this.options.perFlush ?? 3);
      this.queue.unshift(...messages.slice(now).flatMap((content) => content.split("\n")));
      for (const content of messages.slice(0, now)) {
        await this.target.send({ content, allowedMentions: { parse: [] } }).then(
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
