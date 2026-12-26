import { randomUUID } from "node:crypto";
import type { Container } from "../../core/container.js";

/** Uma coisa que um dono do bot fez, pelo .adm ou pelo painel do site. */
export interface AdminEntry {
  at: number;
  by: string;
  via: "comando" | "site";
  texto: string;
}

const KEEP_MS = 180 * 86_400_000;

/** O texto de uma resposta do Discord sem a formatação dele (as menções ficam: quem mostra põe o nome). */
export const plainLine = (text: string): string =>
  text
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/<t:(\d+)(?::\w)?>/g, (_, at: string) => new Date(Number(at) * 1000).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }))
    .replace(/^(#{1,3} |-# )/gm, "")
    .replace(/[*`]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();

/** Guarda no histórico dos donos (6 meses). Uma falha aqui não desfaz o que já foi feito. */
export async function noteAdmin(container: Pick<Container, "rooms" | "logger">, by: string, texto: string, via: AdminEntry["via"] = "comando", now = Date.now()): Promise<void> {
  const entry: AdminEntry = { at: now, by, via, texto: plainLine(texto).slice(0, 400) };
  await container.rooms?.save("adm-log", now + ":" + randomUUID().slice(0, 8), entry, now + KEEP_MS).catch((error: unknown) => container.logger.warn("Não consegui guardar o histórico do .adm", error));
}

/** O histórico, do mais novo para o mais antigo. */
export async function adminLog(container: Pick<Container, "rooms">, now = Date.now()): Promise<AdminEntry[]> {
  return ((await container.rooms?.list<AdminEntry>("adm-log", now)) ?? []).sort((a, b) => b.at - a.at);
}
