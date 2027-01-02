import { clockTurn } from "../../core/clockLease.js";
import { ContainerBuilder, MessageFlags, type Client, type Guild } from "discord.js";
import { guildNames } from "../../commands/trainer/ranking.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { Activity } from "../activity/activity.js";
import { checkAchievements, payReward, rewardLabel } from "../missions/service.js";
import type { ProgressEvent } from "../missions/rules.js";
import { pauseBlock } from "../ops/pause.js";
import { linkRow } from "../ui/siteLink.js";
import { COLORS, text } from "../ui/v2.js";
import { activityPoints, progressPoints, SEASON_POINTS, seasonEnd, seasonKey, seasonName, seasonWinners } from "./rules.js";

/** Soma pontos na temporada de agora (sem derrubar quem chamou se o banco falhar). */
export async function addSeasonPoints(container: Container, userId: string, points: number, now = Date.now()): Promise<void> {
  if (!container.seasons || points <= 0) return;
  await container.seasons.add(userId, seasonKey(now), points).catch((error: unknown) => container.logger?.warn("Falha ao somar pontos da temporada", error));
}

/** Os pontos de um acontecimento das missões, mais as missões cumpridas e as conquistas novas que ele deu. */
export function seasonPointsOf(event: ProgressEvent, missions: number, achievements: number): number {
  return progressPoints(event) + missions * SEASON_POINTS.mission + achievements * SEASON_POINTS.achievement;
}

/** O que só passa pelo canal de atividade (insígnia, Hall of Fame e batalha entre jogadores). */
export function recordSeasonActivity(container: Container, event: Activity, now = Date.now()): void {
  for (const { userId, points } of activityPoints(event)) void addSeasonPoints(container, userId, points, now);
}

const MEDALS = ["🥇", "🥈", "🥉"];

/**
 * Premia as temporadas que acabaram em cada servidor (o pódio entre quem está nele) e avisa no canal de avisos. Cada
 * pessoa ganha o prêmio uma vez por temporada, mesmo estando no pódio de mais de um servidor.
 */
export async function awardSeasons(client: Client, container: Container, now = Date.now()): Promise<number> {
  const seasons = container.seasons;
  if (!seasons) return 0;
  if ((await clockTurn(container.clock, "temporada", now)) === "skip") return 0;
  let awarded = 0;
  const announce = new Map((await container.guildSettings.withAnnouncements().catch(() => [])).map((settings) => [settings.guildId, settings.announceChannelId]));
  for (const season of await seasons.finished(seasonKey(now))) {
    const ended = seasonEnd(season);
    const pending: Guild[] = [];
    for (const guild of client.guilds.cache.values()) {
      // o servidor que chegou depois da virada não recebe o pódio de uma temporada que já tinha acabado
      if (guild.joinedTimestamp && guild.joinedTimestamp > ended) continue;
      if (!(await seasons.awarded(guild.id, season))) pending.push(guild);
    }
    // todos já tiveram o pódio: a temporada antiga não é lida de novo a cada hora
    if (!pending.length) continue;
    const rows = await seasons.season(season);
    for (const guild of pending) {
      const names = await guildNames(guild, rows.map((row) => row.userId));
      const winners = seasonWinners(rows.filter((row) => names.has(row.userId)));
      // o pódio marcado como feito e os prêmios dele valem juntos: se o bot cai no meio, a próxima hora faz tudo
      const prizes = await atomic(container, async () => {
        if (!(await seasons.markAwarded(guild.id, season, now))) return undefined;
        const paid = new Map<string, string>();
        for (const winner of winners) if (await seasons.claimPlace(winner.userId, season, winner.place)) paid.set(winner.userId, await payReward(container, winner.userId, winner.prize));
        return paid;
      });
      if (!prizes || !winners.length) continue;
      const lines: string[] = [];
      for (const winner of winners) {
        const note = prizes.get(winner.userId);
        const paid = note !== undefined;
        if (paid) await checkAchievements(container, winner.userId, now);
        lines.push(MEDALS[winner.place - 1] + " <@" + winner.userId + "> · " + winner.points.toLocaleString("pt-BR") + " pontos · " + (paid ? "ganhou " + rewardLabel(container, winner.prize) + note : "já levou o prêmio desta temporada em outro servidor"));
      }
      awarded++;
      const channelId = announce.get(guild.id);
      if (!channelId || (await pauseBlock(container, "avisos"))) continue;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isSendable()) continue;
      const card = new ContainerBuilder()
        .setAccentColor(COLORS.shiny)
        .addTextDisplayComponents(
          text(
            "## 🏆 Fim da temporada de " + seasonName(season) + "!",
            "O pódio deste servidor na temporada que acabou:",
            ...lines,
            "-# Os prêmios já estão na mochila. Uma temporada nova começou, com todo mundo do zero: `" + container.config.discord.prefix + "temporada` mostra os pontos.",
          ),
        )
        .addActionRowComponents(linkRow(container, { label: "Ver ranking", path: "/ranking?aba=season" }));
      await channel.send({ components: [card], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: winners.map((winner) => winner.userId) } }).catch(() => undefined);
    }
  }
  return awarded;
}

/** Ao ligar e depois de hora em hora: premia as temporadas que acabaram (inclusive com o bot desligado na virada). */
export function startSeasons(client: Client, container: Container): void {
  const run = () =>
    void awardSeasons(client, container).then(
      (count) => count && container.logger.info("Pódio da temporada feito em " + count + " servidor(es)."),
      (error: unknown) => container.logger.warn("Falha ao premiar a temporada", error),
    );
  run();
  setInterval(run, 3_600_000).unref();
}
