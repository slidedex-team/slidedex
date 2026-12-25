import type { Container } from "../container.js";
import { playElsewhere, type ChannelLike } from "../../modules/playerThreads/threads.js";
import { commandRateLimit, rateLimitText } from "./rateLimit.js";
import { accessBlock } from "../../modules/access/access.js";
import { bannedText } from "../../modules/moderation/moderation.js";
import { pauseBlock } from "../../modules/ops/pause.js";

/** O que fazer com um comando digitado antes de rodar: seguir, pedir calma ou mandar para o canal de jogo. */
export type CommandGate =
  | { ok: true }
  | { ok: false; kind: "rate"; text: string; warn: boolean }
  | { ok: false; kind: "elsewhere"; text: string; channelId: string }
  | { ok: false; kind: "banned"; text: string }
  | { ok: false; kind: "closed"; text: string };

/** Os comandos que não passam pelo ban: o .adm tem as próprias permissões. */
const MODERATION_FREE = new Set(["adm"]);

/**
 * A porta dos comandos digitados (com ponto e de barra): o ban, a lista do teste fechado (vale para todo comando), o limite de ritmo por pessoa e o canal de jogo (comando de jogo
 * fora dele recebe "Jogue em #canal"). Os cliques nos botões não passam por aqui.
 */
export async function commandGate(container: Container, input: { userId: string; command: string; guildId: string | null; channel: ChannelLike }, now = Date.now()): Promise<CommandGate> {
  if (container.moderation && !MODERATION_FREE.has(input.command)) {
    const ban = await container.moderation.banOf(input.userId, input.guildId, now);
    if (ban) return { ok: false, kind: "banned", text: bannedText(ban) };
  }
  const rate = commandRateLimit.take(input.userId, now);
  if (!rate.ok) return { ok: false, kind: "rate", text: rateLimitText(rate.retryMs), warn: rate.warn };
  // depois do limite de ritmo: quem não está na lista não faz o bot responder sem parar
  const closed = await accessBlock(container, input.userId);
  if (closed) return { ok: false, kind: "closed", text: closed };
  // o .adm continua valendo numa manutenção: a moderação precisa dele
  const paused = MODERATION_FREE.has(input.command) ? undefined : await pauseBlock(container, "tudo", input.userId, now);
  if (paused) return { ok: false, kind: "closed", text: paused };
  const elsewhere = await playElsewhere(container, input.command, input.guildId, input.channel);
  if (elsewhere) return { ok: false, kind: "elsewhere", channelId: elsewhere, text: "🎮 Jogue em <#" + elsewhere + ">: use `" + container.config.discord.prefix + "jogar` para abrir o seu tópico de jogo lá." };
  return { ok: true };
}
