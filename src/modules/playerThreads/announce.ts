import { ContainerBuilder, MessageFlags, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { describeActivity, isRareWild, type Activity } from "../activity/activity.js";
import { COLORS, text } from "../ui/v2.js";

/** De quanto em quanto tempo o canal de avisos recebe o cartão com o que aconteceu. */
export const ANNOUNCE_INTERVAL_MS = 5 * 60_000;
/** O cartão guarda no máximo isto de linhas (o resto vira "e mais N"). */
export const ANNOUNCE_MAX_LINES = 15;

/** O que vale aviso no servidor: captura rara (shiny ou lendário), shiny chocado, insígnia e campeão. */
export function isAnnounced(event: Activity): boolean {
  switch (event.kind) {
    case "caught":
      return isRareWild(event.pokemon);
    case "hatched":
      return Boolean(event.pokemon.shiny);
    case "badge":
    case "hall-of-fame":
      return true;
    default:
      return false;
  }
}

const playersOf = (event: Activity): string[] => ("userId" in event ? [event.userId] : []);

/** O cartão agrupado (as linhas na ordem em que aconteceram). */
export function announceCard(lines: string[]): ContainerBuilder {
  const shown = lines.slice(0, ANNOUNCE_MAX_LINES);
  const more = lines.length - shown.length;
  return new ContainerBuilder().setAccentColor(COLORS.shiny).addTextDisplayComponents(text("### 📣 Acontecendo no jogo", ...shown, more > 0 ? "-# e mais " + more + (more === 1 ? " acontecimento" : " acontecimentos") + " no site." : null));
}

/**
 * O "Acontecendo" do site no Discord: os acontecimentos que valem aviso esperam e saem juntos, num cartão a cada poucos
 * minutos, no canal de avisos de cada servidor onde o jogador está (só nos servidores que ligaram o canal). Sem menção:
 * o nome aparece, ninguém é notificado.
 */
export class AnnounceFeed {
  private pending: { userIds: string[]; event: Activity }[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly client: Client,
    private readonly container: Container,
    private readonly intervalMs = ANNOUNCE_INTERVAL_MS,
  ) {}

  push(event: Activity): void {
    if (!isAnnounced(event)) return;
    this.pending.push({ userIds: playersOf(event), event });
    if (this.pending.length > 500) this.pending.splice(0, this.pending.length - 500);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush().catch((error: unknown) => this.container.logger?.warn("Falha no canal de avisos", error)), this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Manda o cartão de cada servidor; devolve quantos cartões saíram. */
  async flush(): Promise<number> {
    if (!this.pending.length) return 0;
    const batch = this.pending.splice(0, this.pending.length);
    const lines = await Promise.all(batch.map(async (entry) => ({ userIds: entry.userIds, line: await describeActivity(this.container, entry.event, async (userId) => "<@" + userId + ">").catch(() => undefined) })));
    let sent = 0;
    for (const settings of await this.container.guildSettings.withAnnouncements()) {
      const guild = this.client.guilds.cache.get(settings.guildId);
      if (!guild || !settings.announceChannelId) continue;
      const mine: string[] = [];
      for (const entry of lines) {
        if (!entry.line) continue;
        const members = await Promise.all(entry.userIds.map(async (userId) => guild.members.cache.has(userId) || Boolean(await guild.members.fetch(userId).catch(() => undefined))));
        if (members.some(Boolean)) mine.push(entry.line.replace(/\*\*(<@\w+>)\*\*/g, "$1"));
      }
      if (!mine.length) continue;
      const channel = await this.client.channels.fetch(settings.announceChannelId).catch(() => null);
      if (!channel?.isSendable()) continue;
      const ok = await channel.send({ components: [announceCard(mine)], flags: MessageFlags.IsComponentsV2 | MessageFlags.SuppressNotifications, allowedMentions: { parse: [] } }).then(() => true, () => false);
      if (ok) sent++;
    }
    return sent;
  }
}
