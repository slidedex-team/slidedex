import { ContainerBuilder, type Guild } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { rewardLabel } from "../../modules/missions/service.js";
import { SEASON_MIN_POINTS, SEASON_PRIZES, SEASON_TABLE, seasonEnd, seasonKey, seasonName } from "../../modules/season/rules.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { addHeading, withTabs } from "../../modules/ui/hub.js";
import { guildNames } from "./ranking.js";

const MEDALS = ["🥇", "🥈", "🥉"];

/** A temporada de agora: os pontos e a posição de quem pediu neste servidor, o pódio, o quadro de pontos e os prêmios. */
export async function seasonCard(container: Container, guild: Guild, userId: string, now = Date.now()): Promise<V2Payload> {
  const season = seasonKey(now);
  const rows = (await container.seasons?.season(season)) ?? [];
  const names = await guildNames(guild, rows.map((row) => row.userId));
  const here = rows.filter((row) => names.has(row.userId));
  const mine = here.findIndex((row) => row.userId === userId);
  const position = mine >= 0 ? here.findIndex((row) => row.points === here[mine]!.points) + 1 : 0;
  const end = Math.floor(seasonEnd(season) / 1000);
  const you = mine >= 0 ? "Você tem **" + here[mine]!.points.toLocaleString("pt-BR") + " pontos** e está em **" + position + "º lugar** neste servidor." : "Você ainda não fez pontos nesta temporada.";
  const podium = here.slice(0, 3).map((row, index) => MEDALS[index] + " <@" + row.userId + "> · " + row.points.toLocaleString("pt-BR") + " pontos");
  const card = addHeading(new ContainerBuilder().setAccentColor(COLORS.shiny), "🏆 Temporada de " + seasonName(season), "O ranking do mês. Acaba <t:" + end + ":R> e todo mundo volta ao zero.", "temporada")
    .addTextDisplayComponents(text(you))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text("### Pódio", ...(podium.length ? podium : ["Ninguém fez pontos ainda. Que tal ser o primeiro?"])),
      text("### Prêmios do dia 1º", ...SEASON_PRIZES.map((prize, index) => MEDALS[index] + " " + rewardLabel(container, prize))),
    );
  return v2(card);
}

/** O Como funciona da temporada: quanto vale cada coisa e a regra do prêmio. */
export function seasonInfo(): string[] {
  return [
    "## 🏆 Temporada",
    "O ranking do mês: jogar dá pontos, e no dia 1º o pódio de cada servidor ganha o prêmio e todo mundo volta ao zero.",
    "### Quanto vale",
    ...SEASON_TABLE.map((row) => row.label + ": **" + row.points + (row.points === 1 ? " ponto" : " pontos") + "**"),
    "-# O pódio precisa de pelo menos " + SEASON_MIN_POINTS + " pontos. Quem está no pódio de mais de um servidor leva o prêmio uma vez só.",
  ];
}

export default defineCommand({
  name: "temporada",
  description: "Mostra a temporada do mês: os seus pontos, o pódio deste servidor, quanto cada coisa vale e os prêmios.",
  aliases: ["season", "temporadas", "mes", "mês"],
  async execute({ message, prefix, container }) {
    if (!message.guild) {
      await message.reply(errorNotice("A temporada é por servidor: use o comando dentro de um servidor."));
      return;
    }
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    await message.reply(withTabs(await seasonCard(container, message.guild, message.author.id), message.author.id, "temporada"));
  },
});
