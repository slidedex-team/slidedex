import { ContainerBuilder, MessageFlags, SectionBuilder, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { describeActivity, isRareWild, type Activity } from "../activity/activity.js";
import { lineComponent, type FeedLine } from "../../core/channelLog.js";
import { pauseBlock } from "../ops/pause.js";
import { siteUrl, type SiteLink } from "../ui/siteLink.js";
import { COLORS, text } from "../ui/v2.js";

/** De quanto em quanto tempo o canal de avisos recebe o cartão com o que aconteceu. */
export const ANNOUNCE_INTERVAL_MS = 5 * 60_000;
/** O cartão guarda no máximo isto de linhas (o resto vira "e mais N"): com o botão, cada uma gasta 3 dos 40 componentes. */
export const ANNOUNCE_MAX_LINES = 12;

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
export function announceCard(lines: FeedLine[]): ContainerBuilder {
  const shown = lines.slice(0, ANNOUNCE_MAX_LINES);
  const more = lines.length - shown.length;
  const card = new ContainerBuilder().setAccentColor(COLORS.shiny).addTextDisplayComponents(text("### 📣 Acontecendo no jogo"));
  for (const line of shown.map(lineComponent)) {
    if (line instanceof SectionBuilder) card.addSectionComponents(line);
    else card.addTextDisplayComponents(line);
  }
  if (more > 0) card.addTextDisplayComponents(text("-# e mais " + more + (more === 1 ? " acontecimento" : " acontecimentos") + " no site."));
  return card;
}

/**
 * O "Acontecendo" do site no Discord: os acontecimentos que valem aviso esperam e saem juntos, num cartão a cada poucos
 * minutos, no canal de avisos de cada servidor onde o jogador está (só nos servidores que ligaram o canal). Sem menção:
 * o nome aparece, ninguém é notificado.
 */
export class AnnounceFeed {
  private pending: { userIds: string[]; event: Activity; link: SiteLink | undefined }[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly client: Client,
    private readonly container: Container,
    private readonly intervalMs = ANNOUNCE_INTERVAL_MS,
  ) {}

  /** link: a página do site que o botão da linha abre. */
  push(event: Activity, link?: SiteLink): void {
    if (!isAnnounced(event)) return;
    this.pending.push({ userIds: playersOf(event), event, link });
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
    // o que acontece durante a pausa não sai atrasado quando ela acaba
    if (await pauseBlock(this.container, "avisos")) return 0;
    const lines = await Promise.all(batch.map(async (entry) => ({ userIds: entry.userIds, link: entry.link && { label: entry.link.label, url: siteUrl(this.container, entry.link.path) }, line: await describeActivity(this.container, entry.event, async (userId) => "<@" + userId + ">").catch(() => undefined) })));
    let sent = 0;
    for (const settings of await this.container.guildSettings.withAnnouncements()) {
      const guild = this.client.guilds.cache.get(settings.guildId);
      if (!guild || !settings.announceChannelId) continue;
      const mine: FeedLine[] = [];
      for (const entry of lines) {
        if (!entry.line) continue;
        const members = await Promise.all(entry.userIds.map(async (userId) => guild.members.cache.has(userId) || Boolean(await guild.members.fetch(userId).catch(() => undefined))));
        if (members.some(Boolean)) mine.push({ text: entry.line.replace(/\*\*(<@\w+>)\*\*/g, "$1"), link: entry.link });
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
