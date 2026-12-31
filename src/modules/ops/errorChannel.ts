import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { addLogSink } from "../../core/logger.js";

/** Os avisos e erros do bot num canal do Discord (escolhido com .adm erros), em lotes para não virar spam. */
export const ERROR_BATCH_MS = 15_000;
const MAX_CHARS = 1_900;
/** O ajuste fica nas salas do banco, sem vencer. */
const FOREVER = Date.UTC(9999, 0, 1);

/** O texto do que veio junto do log (o erro com a pilha, ou o valor). */
export function describeMeta(meta: unknown[]): string {
  return meta
    .map((value) => (value instanceof Error ? (value.stack ?? value.message) : typeof value === "string" ? value : JSON.stringify(value)))
    .filter(Boolean)
    .join("\n");
}

/** Junta as linhas do lote (repetidas viram "×N") e corta no tamanho de uma mensagem. */
export function errorBatch(entries: { level: "warn" | "error"; line: string; detail: string }[]): string | undefined {
  if (!entries.length) return undefined;
  const counted = new Map<string, { text: string; count: number }>();
  for (const entry of entries) {
    const text = (entry.level === "error" ? "🔴 " : "🟠 ") + entry.line + (entry.detail ? "\n" + entry.detail.split("\n").slice(0, 6).join("\n") : "");
    const seen = counted.get(text) ?? { text, count: 0 };
    seen.count++;
    counted.set(text, seen);
  }
  let body = "";
  for (const { text, count } of counted.values()) {
    const block = (count > 1 ? "(×" + count + ") " : "") + text + "\n\n";
    if ((body + block).length > MAX_CHARS - 40) {
      body += "… e mais " + (entries.length - body.split("\n\n").length + 1) + " linha(s) no log.";
      break;
    }
    body += block;
  }
  return "```\n" + body.trim().replaceAll("```", "'''") + "\n```";
}

let channelId: string | undefined;
let pending: { level: "warn" | "error"; line: string; detail: string }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** O canal de erros escolhido agora. */
export const errorChannelId = (): string | undefined => channelId;

async function flush(client: Client): Promise<void> {
  timer = undefined;
  const entries = pending;
  pending = [];
  const content = errorBatch(entries);
  if (!content || !channelId) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  // se nem o canal de erros funciona, fica só no log (sem logar de novo e cair aqui num laço)
  if (channel?.isSendable()) await channel.send({ content, allowedMentions: { parse: [] } }).catch(() => undefined);
}

/** Liga o canal de erros guardado e passa a mandar os avisos e erros para ele. */
export async function startErrorChannel(client: Client, container: Container): Promise<void> {
  channelId = (await container.rooms?.get<{ channelId: string }>("config", "errors"))?.channelId;
  addLogSink((level, line, meta) => {
    if (!channelId) return;
    pending.push({ level, line, detail: describeMeta(meta) });
    timer ??= setTimeout(() => void flush(client), ERROR_BATCH_MS);
    timer.unref?.();
  });
}

/** .adm erros: este canal passa a receber os erros (ou para de receber com "off"). */
export async function setErrorChannel(container: Container, id: string | undefined): Promise<void> {
  channelId = id;
  if (id) await container.rooms?.save("config", "errors", { channelId: id }, FOREVER);
  else await container.rooms?.delete("config", "errors");
}
