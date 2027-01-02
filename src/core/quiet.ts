import type { AppConfig } from "../config/env.js";
import type { GuildSettings } from "../db/repositories/GuildSettingsRepository.js";
import { inGameChannel } from "../modules/playerThreads/threads.js";
import type { Logger } from "./logger.js";

/** O que a trava precisa saber de um canal do Discord. */
export interface PlaceLike {
  id: string;
  guildId?: string | null;
  parentId?: string | null;
  isThread?: () => boolean;
}

export interface QuietOptions {
  config: Pick<AppConfig, "discord" | "logChannelId" | "replyChannelIds">;
  settings: (guildId: string) => Promise<GuildSettings>;
  /** O canal pelo ID (undefined: não existe ou o bot não vê). */
  place: (id: string) => Promise<PlaceLike | null | undefined>;
  /** O canal de erros escolhido com .adm erros. */
  errorChannel?: () => string | undefined;
}

/** Quantas respostas liberadas de uma vez ficam guardadas. */
const ANSWERS = 200;

/**
 * Onde o bot pode falar. No servidor oficial (e em todo servidor com canal de jogo escolhido) ele só escreve nos canais
 * do SlideDex: jogo, aparições, avisos, atividade, erros, os de REPLY_CHANNEL_IDS e os tópicos deles. O resto do servidor
 * é conversa das pessoas, e a trava não depende das permissões do Discord: um bot administrador passa por cima delas.
 */
export class QuietChannels {
  private readonly answers = new Set<string>();
  private readonly passes = new Set<string>();

  constructor(private readonly options: QuietOptions) {}

  /** O bot pode escrever neste canal? Na dúvida (canal ou ajustes que não abriram), não. */
  async speaks(channelId: string): Promise<boolean> {
    const place = await this.options.place(channelId).catch(() => undefined);
    if (!place) return false;
    if (!place.guildId) return true;
    const { config } = this.options;
    const settings = await this.options.settings(place.guildId).catch(() => undefined);
    if (settings && !settings.gameChannelId && place.guildId !== config.discord.guildId) return true;
    const open = new Set([settings?.gameChannelId, settings?.announceChannelId, ...(settings?.spawnChannelIds ?? []), config.logChannelId, this.options.errorChannel?.(), ...config.replyChannelIds]);
    return open.has(place.id) || Boolean(place.isThread?.() && place.parentId && open.has(place.parentId));
  }

  /** Os comandos de quem joga valem neste canal? No servidor oficial, só no canal de jogo, nos de REPLY_CHANNEL_IDS e nos tópicos deles; nos outros, onde o bot fala. */
  async listens(channelId: string): Promise<boolean> {
    const place = await this.options.place(channelId).catch(() => undefined);
    if (!place) return false;
    const { config } = this.options;
    if (!place.guildId || place.guildId !== config.discord.guildId) return this.speaks(channelId);
    const settings = await this.options.settings(place.guildId).catch(() => undefined);
    return [settings?.gameChannelId, ...config.replyChannelIds].some((id) => Boolean(id) && inGameChannel(id!, place));
  }

  /** O comando de um dono ou da moderação pode ser respondido onde foi digitado (só a resposta a essa mensagem). */
  answer(messageId: string): void {
    this.answers.add(messageId);
    if (this.answers.size > ANSWERS) this.answers.delete(this.answers.values().next().value!);
  }

  /** Um dono mandou publicar neste canal (.teaser): vale para uma mensagem só. */
  passOnce(channelId: string): void {
    this.passes.add(channelId);
  }

  /** Decide um pedido que vai sair para o Discord. */
  async lets(method: string, route: string, body: unknown): Promise<boolean> {
    const channelId = /^\/channels\/(\d+)\//.exec(route)?.[1];
    if (!channelId || (method !== "POST" && method !== "PUT")) return true;
    if (method === "POST" && /^\/channels\/\d+\/messages$/.test(route)) {
      const replied = (body as { message_reference?: { message_id?: string } } | undefined)?.message_reference?.message_id;
      if (replied && this.answers.has(replied)) return true;
      if (this.passes.delete(channelId)) return true;
    }
    return this.speaks(channelId);
  }
}

interface QueuedRequest {
  method: string;
  fullRoute: string;
  body?: unknown;
}

/** Liga a trava na saída do bot: mensagem, tópico ou reação fora dos canais do SlideDex não chega ao Discord. */
export function installQuietChannels(rest: { queueRequest(request: never): Promise<unknown> }, quiet: QuietChannels, logger: Pick<Logger, "info">): void {
  const target = rest as unknown as { queueRequest(request: QueuedRequest): Promise<unknown> };
  const original = target.queueRequest.bind(target);
  target.queueRequest = async (request: QueuedRequest) => {
    if (await quiet.lets(request.method, request.fullRoute, request.body)) return original(request);
    if (!request.fullRoute.includes("/reactions/")) logger.info("Fiquei quieto fora dos canais do SlideDex: " + request.method + " " + request.fullRoute);
    throw new Error("O SlideDex não escreve neste canal (" + request.fullRoute + ").");
  };
}
