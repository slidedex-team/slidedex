import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { addLogSink } from "../../core/logger.js";
import { memoryReport, memorySnapshot } from "./memory.js";
import { PAUSABLE } from "./pause.js";

const HOUR = 3_600_000;
/** Os erros da última hora (só a hora e a linha), para o .adm saude. */
const recent: { at: number; line: string }[] = [];
const KEEP = 500;

export function startHealth(now = Date.now): () => void {
  return addLogSink((level, line) => {
    if (level !== "error") return;
    recent.push({ at: now(), line });
    if (recent.length > KEEP) recent.splice(0, recent.length - KEEP);
  });
}

const ago = (at: number) => "<t:" + Math.floor(at / 1000) + ":R>";

/** Quanto demorou, ou undefined se falhou ou passou do limite. */
async function timed(task: () => Promise<unknown>, limitMs = 5_000): Promise<number | undefined> {
  const started = performance.now();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("demorou demais")), limitMs)));
  try {
    await Promise.race([task(), late]);
    return Math.round(performance.now() - started);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

const light = (ms: number | undefined, slow: number) => (ms === undefined ? "🔴 não respondeu" : (ms > slow ? "🟠 lento, " : "🟢 ") + ms + " ms");

/** .adm saude: o bot, o banco, o site, os erros e o que está pausado, num lugar só. */
export async function healthReport(container: Container, client: Pick<Client, "ws" | "guilds"> | undefined, doFetch: typeof fetch = fetch, now = Date.now()): Promise<string> {
  const siteUrl = container.config.site.url.replace(/\/$/, "") + "/saude";
  const [db, site, active, lastBackup, pauses, open] = await Promise.all([
    timed(() => container.trainers.ids()),
    timed(async () => {
      const reply = await doFetch(siteUrl, { signal: AbortSignal.timeout(5_000) });
      if (!reply.ok) throw new Error("O site respondeu " + reply.status);
    }),
    container.trainers.activeSince(now - 15 * 60_000).catch(() => undefined),
    container.backups?.lastAt().catch(() => undefined),
    container.pauses?.active(now).catch(() => undefined),
    container.access?.isOpen().catch(() => undefined),
  ]);
  const ping = client?.ws.ping;
  const errors = recent.filter((entry) => entry.at > now - HOUR);
  const last = errors.at(-1);
  const uptime = Math.floor(process.uptime() / 60);
  return [
    "### 🩺 Saúde do SlideDex",
    "**Bot:** ligado há " + Math.floor(uptime / 60) + " h " + (uptime % 60) + " min" + (client ? ", em " + client.guilds.cache.size + (client.guilds.cache.size === 1 ? " servidor" : " servidores") : ""),
    "**Discord:** " + light(ping === undefined || ping < 0 ? undefined : Math.round(ping), 400),
    "**Banco:** " + light(db, 500),
    "**Site:** " + light(site, 2_000),
    memoryReport(memorySnapshot(), container.config.memoryLimitMb),
    "**Jogando nos últimos 15 min:** " + (active ? active.length : "não consegui contar"),
    "**Erros na última hora:** " + errors.length + (last ? "\n-# O último, " + ago(last.at) + ": " + last.line.replace(/[`*_~|<>]/g, "").slice(0, 200) : ""),
    "**Último backup:** " + (lastBackup ? ago(lastBackup.getTime()) : "nenhum guardado"),
    "**Portas:** " + (open === undefined ? "não consegui conferir" : open ? "🔓 abertas para todo mundo" : "🔒 só para quem está na lista"),
    "**Pausado:** " + (pauses?.size ? [...pauses].map(([name, pause]) => PAUSABLE[name].label + (pause.until ? " (até " + ago(pause.until) + ")" : "")).join(", ") : "nada"),
  ].join("\n");
}
