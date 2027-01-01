import { randomInt, randomUUID } from "node:crypto";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { parseDuration } from "../../modules/moderation/moderation.js";
import { plainLine } from "../../modules/ops/adminLog.js";
import type { SiteResult } from "../../modules/site/SiteRequests.js";

/** O que todas as partes do painel dos donos usam: conferir os campos, pôr nome nas contas e perguntar antes. */
export type Input = Record<string, unknown>;
export type Answer = Pick<SiteResult, "erro" | "aviso" | "adm">;
export interface Desk {
  container: Container;
  client: Client;
  by: string;
  now: number;
}

/** Um pedido que não dá para fazer, com o motivo que aparece na tela. */
export class Refused extends Error {}
export const refuse = (text: string): never => {
  throw new Refused(text);
};

const CONFIRM_MS = 5 * 60_000;

export const money = (value: number) => "₽" + value.toLocaleString("pt-BR");
export const people = (count: number) => count + (count === 1 ? " pessoa" : " pessoas");
export const words = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
export const personId = (value: unknown): string => (typeof value === "string" && /^\d{17,20}$/.test(value) ? value : refuse("Escolha um jogador."));
export function whole(value: unknown, min: number, max: number, what: string): number {
  const number = Number(value);
  return value !== "" && value !== null && Number.isInteger(number) && number >= min && number <= max ? number : refuse(what + " vai de " + min.toLocaleString("pt-BR") + " a " + max.toLocaleString("pt-BR") + ".");
}
export function durationOf(value: unknown): number | undefined {
  const text = words(value, 10);
  return text ? (parseDuration(text) ?? refuse("Não entendi o tempo. Use 30m, 2h ou 7d, ou deixe em branco para valer sem prazo.")) : undefined;
}
export const untilNote = (until: number | undefined) => (until ? "até " + new Date(until).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "sem prazo");

export async function identity(client: Client, id: string): Promise<{ id: string; nome: string; usuario?: string; avatar?: string }> {
  const user = await client.users.fetch(id).catch(() => undefined);
  return user ? { id, nome: user.globalName ?? user.username, usuario: user.username, avatar: user.displayAvatarURL({ extension: "png", size: 64 }) } : { id, nome: "Conta " + id.slice(-4) };
}

/** O nome do canal sem o emoji de enfeite da frente ("🎮・jogar" -> "jogar"). */
export const plainChannel = (name: string): string => name.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D]+[・\s|│┃-]*/u, "") || name;
const channelName = (client: Client, id: string): string => plainChannel((client.channels.cache?.get(id) as { name?: string } | undefined)?.name ?? "canal");

/** O texto de uma resposta do .adm para a tela: sem a formatação do Discord e com o nome no lugar da menção. */
export async function readable(client: Client, text: string): Promise<string> {
  const lines = text.split("\n").filter((line) => !line.startsWith("-# ")).map((line) => line.replace(/^(#{1,3} )?\p{Extended_Pictographic}\uFE0F?\s+/u, ""));
  // "até 10/01 (em 2 horas)" do Discord viraria a mesma data duas vezes
  let plain = plainLine(lines.join("\n").replace(/ \(<t:\d+:R>\)/g, ""));
  for (const id of new Set([...plain.matchAll(/<@(\d{17,20})>/g)].map((match) => match[1]!))) plain = plain.replaceAll("<@" + id + ">", (await identity(client, id)).nome);
  return plain.replace(/<#(\d{17,20})>/g, (_, id: string) => "#" + channelName(client, id));
}

/** O que espera o "sim" de cada dono: vale uma vez, por 5 minutos e só para o pedido igual ao que foi mostrado. */
const waiting = new Map<string, { code: string; key: string; at: number }>();

/** A pergunta antes de fazer, que vai para a tela no lugar da resposta. */
export class NeedsYes extends Error {
  constructor(readonly answer: Answer) {
    super("confirmar");
  }
}
/**
 * A primeira vez mostra o que vai acontecer; o pedido só passa daqui com o código que essa tela recebeu. digitar: o dono
 * escreve o código de 4 números, como no .adm zerar, para o que não tem volta.
 */
export function confirm({ by, now }: Desk, input: Input, titulo: string, linhas: string[], digitar = false): void {
  const { codigo, ...rest } = input;
  const key = JSON.stringify(rest);
  const asked = waiting.get(by);
  if (asked && asked.code === codigo && asked.key === key && now - asked.at <= CONFIRM_MS) {
    waiting.delete(by);
    return;
  }
  const code = digitar ? String(randomInt(1000, 10_000)) : randomUUID();
  waiting.set(by, { code, key, at: now });
  throw new NeedsYes({ adm: { confirmar: { titulo, linhas, codigo: code, ...(digitar ? { digitar } : {}) } } });
}
