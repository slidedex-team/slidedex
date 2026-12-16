import { inspect } from "node:util";
import type { LogLevel } from "./logger.js";

const ICONS: Record<LogLevel, string> = { debug: "⚪", info: "🔵", warn: "🟡", error: "🔴" };
const MESSAGE_LIMIT = 1900;
const LINE_LIMIT = 1500;

export interface LogTarget {
  send(options: { content: string; allowedMentions: { parse: [] } }): Promise<unknown>;
}

/** O que vem junto da linha (erro, objeto): a pilha do erro só com as primeiras linhas. */
export function describeMeta(meta: unknown[]): string {
  return meta
    .map((item) => {
      if (item instanceof Error) return (item.stack ?? item.name + ": " + item.message).split("\n").slice(0, 6).join("\n");
      if (typeof item === "string") return item;
      return inspect(item, { depth: 2, breakLength: 120 });
    })
    .join("\n");
}

export function formatEntry(level: LogLevel, line: string, meta: unknown[]): string {
  const extra = meta.length ? "\n" + describeMeta(meta) : "";
  const body = (line + extra).replace(/```/g, "ˋˋˋ");
  const text = ICONS[level] + " " + body;
  return text.length > LINE_LIMIT ? text.slice(0, LINE_LIMIT) + "…" : text;
}

/** Junta as linhas em mensagens de até ~1900 caracteres, cada uma num bloco de código. */
export function chunkEntries(entries: string[], limit = MESSAGE_LIMIT): string[] {
  const messages: string[] = [];
  let current = "";
  for (const entry of entries) {
    if (current && current.length + entry.length + 1 > limit - 8) {
      messages.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + entry;
  }
  if (current) messages.push(current);
  return messages.map((body) => "```\n" + body + "\n```");
}

/**
 * Os logs do bot num canal do Discord (o logdex): as linhas são guardadas e enviadas em lotes a cada poucos
 * segundos, para não esbarrar no limite de mensagens. Antes do bot conectar, elas esperam na fila.
 */
export class ChannelLog {
  private queue: string[] = [];
  private dropped = 0;
  private timer: NodeJS.Timeout | undefined;
  private target: LogTarget | undefined;
  private sending = false;
  private failed = false;

  constructor(private readonly options: { intervalMs?: number; maxQueue?: number; perFlush?: number } = {}) {}

  push(level: LogLevel, line: string, meta: unknown[]): void {
    this.queue.push(formatEntry(level, line, meta));
    const max = this.options.maxQueue ?? 300;
    if (this.queue.length > max) {
      this.dropped += this.queue.length - max;
      this.queue.splice(0, this.queue.length - max);
    }
    this.schedule();
  }

  attach(target: LogTarget): void {
    this.target = target;
    this.schedule();
  }

  private schedule(): void {
    if (this.timer || !this.target || !this.queue.length) return;
    this.timer = setTimeout(() => void this.flush(), this.options.intervalMs ?? 5_000);
    this.timer.unref?.();
  }

  /** Manda o que está na fila (até alguns lotes por vez; o resto vai no próximo). */
  async flush(all = false): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.target || this.sending || !this.queue.length) return;
    this.sending = true;
    try {
      const entries = this.queue.splice(0, this.queue.length);
      if (this.dropped) {
        entries.unshift(formatEntry("warn", `${this.dropped} linha(s) de log descartada(s) (fila cheia).`, []));
        this.dropped = 0;
      }
      const messages = chunkEntries(entries);
      const now = all ? messages.length : (this.options.perFlush ?? 3);
      this.queue.unshift(...messages.slice(now).flatMap((content) => content.slice(4, -4).split("\n")));
      for (const content of messages.slice(0, now)) {
        await this.target.send({ content, allowedMentions: { parse: [] } }).then(
          () => (this.failed = false),
          (error: unknown) => {
            // só no console: logar pelo logger voltaria para esta mesma fila
            if (!this.failed) console.warn("Não consegui mandar o log para o canal do Discord", error);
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
