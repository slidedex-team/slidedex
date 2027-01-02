import { ContainerBuilder, type Guild } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { chatPlace } from "../../modules/campaign/chatBoost.js";
import { currentStreak } from "../../modules/chat/rules.js";
import { upcomingEvents } from "../../modules/events/rules.js";
import { currentEvent, describeEvent, eventTitle } from "../../modules/events/service.js";
import { guideTips, hoennStep, storyStep } from "../../modules/guide/rules.js";
import { currentMissions } from "../../modules/missions/service.js";
import { seasonKey } from "../../modules/season/rules.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { addHeading, withTabs } from "../../modules/ui/hub.js";
import { sightingIn, sightingLine } from "../../modules/sighting/service.js";
import { raidIn, raidLine } from "../../modules/raid/service.js";
import { regionOf } from "../../db/saves.js";
import { editionOf } from "../../domain/games.js";
import { spotFor, type TwinSpot } from "../../modules/region/twin.js";
import { guildNames } from "./ranking.js";

const ts = (ms: number, style: string) => "<t:" + Math.floor(ms / 1000) + ":" + style + ">";

/** O ".agora": o próximo passo da história, o que vale hoje (evento, missões e temporada) e as dicas do que falta usar. */
export async function guideCard(container: Container, guild: Guild | null, userId: string, now = Date.now(), intro?: string): Promise<V2Payload> {
  const prefix = container.config.discord.prefix;
  const [campaign, [stats], trainer, chat, unlocked, missions] = await Promise.all([
    container.campaigns.get(userId),
    container.trainers.rankingStats(userId),
    container.trainers.find(userId),
    container.chat?.player(userId),
    container.missions?.achievements(userId) ?? Promise.resolve([]),
    currentMissions(container, userId, now),
  ]);
  const flags = new Set(campaign?.state.flags ?? []);
  const step = campaign?.state.region ? hoennStep(flags) : storyStep(flags);

  const season = seasonKey(now);
  const rows = (await container.seasons?.season(season)) ?? [];
  const mine = rows.find((row) => row.userId === userId)?.points ?? 0;
  let seasonLine = "🏆 Temporada: você ainda não fez pontos neste mês.";
  if (mine > 0) {
    const names = guild ? await guildNames(guild, rows.map((row) => row.userId)) : undefined;
    const here = names ? rows.filter((row) => names.has(row.userId)) : rows;
    const position = here.findIndex((row) => row.points === mine) + 1;
    seasonLine = "🏆 Temporada: **" + mine.toLocaleString("pt-BR") + " pontos**" + (guild && position > 0 ? ", " + position + "º lugar neste servidor" : "") + ".";
  }

  const event = currentEvent(now);
  const region = regionOf(userId);
  const audience = { edition: editionOf(campaign?.state ?? {}) };
  const eventLine = event
    ? "🎉 Agora: " + eventTitle(container, event, true, audience) + " até " + ts(event.end, "t") + ". " + describeEvent(container, event, true, audience)
    : "🎉 Próximo evento: " + eventTitle(container, upcomingEvents(now, 1)[0]!, true, audience) + " " + ts(upcomingEvents(now, 1)[0]!.start, "R") + ".";
  const doneOf = (group: { missions: { id: string }[]; saved: { done: string[] } }) => group.missions.filter((mission) => group.saved.done.includes(mission.id)).length;
  const daily = doneOf(missions.daily);
  const weekly = doneOf(missions.weekly);
  const missionLine = "📋 Missões: " + daily + " de " + missions.daily.missions.length + " do dia e " + weekly + " de " + missions.weekly.missions.length + " da semana cumpridas.";

  const tips = guideTips(
    {
      hasPokemon: flags.has("FLAG_SYS_POKEMON_GET"),
      badges: stats?.badges ?? 0,
      linkBattles: (stats?.linkWins ?? 0) + (stats?.linkLosses ?? 0) + (stats?.linkDraws ?? 0),
      achievements: unlocked.length,
      hasTitle: Boolean(trainer?.title),
      chatStreak: currentStreak(chat, now),
      chatMessages: chat?.messages ?? 0,
      seasonPoints: mine,
    },
    prefix,
    chatPlace(container.config),
  ).slice(0, 3);

  const sighting = sightingIn(guild?.id, now);
  const raid = raidIn(guild?.id, now);
  const inReach = (found: TwinSpot | undefined) => found && spotFor(found, region);
  const card = addHeading(new ContainerBuilder().setAccentColor(COLORS.brand), "🧭 O que fazer agora", intro ?? "Jogue com `" + prefix + "jogar`; o botão Ajuda do jogo tem dicas de onde você está.")
    .addTextDisplayComponents(text("### " + step.title, step.text))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        "### Hoje",
        eventLine,
        ...(sighting && inReach(sighting) ? [sightingLine(container, sighting, region) + ". Vá até lá no `" + prefix + "jogar` para enfrentar."] : []),
        ...(raid && inReach(raid) ? [raidLine(container, raid, now, region) + ". Vá até lá no `" + prefix + "jogar` e use **Entrar na raid**."] : []),
        missionLine,
        seasonLine,
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("### Experimente", ...tips.map((tip) => tip.emoji + " " + tip.text)));
  return v2(card);
}

export default defineCommand({
  name: "agora",
  description: "Mostra o que fazer agora: o próximo passo da história, o evento, as missões e a temporada, e dicas do que você ainda não experimentou.",
  aliases: ["guia", "dicas", "oquefazer", "proximo", "próximo"],
  async execute({ message, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (trainer?.clockOffset == null) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\` para criar o seu treinador.`));
      return;
    }
    await message.reply(withTabs(await guideCard(container, message.guild, message.author.id), message.author.id, "agora"));
  },
});
