import { plainQuote } from "./commands.js";

const FIRST_MS = 30_000;
const EVERY_MS = 10 * 60_000;
const SHOWN = 10;

interface Entry {
  userId: string;
  number: number;
  reason: string;
}

/** O aviso de quem entrou na waitlist, por DM aos donos: o primeiro sai em 30 s e os seguintes juntos, no máximo um a cada 10 minutos. */
export class WaitlistNews {
  private entries: Entry[] = [];
  private timer: NodeJS.Timeout | undefined;
  private lastAt = 0;
  /** Quem manda a mensagem (ligado quando o bot sabe quem são os donos). */
  send: ((text: string) => Promise<unknown>) | undefined;

  constructor(private readonly prefix: string) {}

  add(entry: Entry, now = Date.now()): void {
    this.entries.push(entry);
    if (this.timer) return;
    this.timer = setTimeout(() => void this.flush(), Math.max(FIRST_MS, this.lastAt + EVERY_MS - now));
    this.timer.unref?.();
  }

  async flush(now = Date.now()): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const list = this.entries.splice(0);
    if (!list.length) return;
    this.lastAt = now;
    const lines = list.slice(0, SHOWN).map((entry) => "**nº " + entry.number + "** <@" + entry.userId + "> `" + entry.userId + "`" + (entry.reason ? "\n-# " + plainQuote(entry.reason.slice(0, 120)) : ""));
    const text = ["⏳ **" + (list.length === 1 ? "Mais um treinador entrou" : list.length + " treinadores entraram") + " na waitlist**", ...lines, ...(list.length > SHOWN ? ["-# e mais " + (list.length - SHOWN) + "."] : []), "-# Veja todos com `" + this.prefix + "adm fila` e convoque com `" + this.prefix + "adm permitir <id>`."].join("\n");
    await this.send?.(text.slice(0, 1990));
  }
}
