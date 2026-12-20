import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import type { Container } from "../../core/container.js";
import { CHAT_COOLDOWN_MS, CHAT_MIN_LETTERS } from "../../modules/campaign/chatBoost.js";
import { chatStatus, rewardText } from "../../modules/chat/engine.js";
import {
  CHAT_DAY_GOAL,
  CHAT_EGG_STEPS,
  CHAT_FRIENDSHIP_DAILY,
  currentStreak,
  dayKey,
  RUSH_MESSAGES,
  RUSH_PEOPLE,
  streakReward,
  WEEK_MIN_POINTS,
  WEEK_PRIZES,
  weekEnd,
  weekKey,
} from "../../modules/chat/rules.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { addHeading, withTabs } from "../../modules/ui/hub.js";

const TOP = 5;

/** A conversa como motor do jogo: a sequência de dias, a amizade de hoje, o placar da semana e a Hora do Rush. */
export async function chatCard(container: Container, guildId: string, userId: string, now = Date.now()): Promise<V2Payload> {
  const chat = container.chat;
  const day = await chat?.player(userId);
  const today = dayKey(now);
  const streak = currentStreak(day, now);
  const doneToday = day?.streakDay === today;
  const messagesToday = day?.day === today ? day.dayMessages : 0;
  const friendshipToday = day?.day === today ? day.friendshipDay : 0;
  const nextStreak = streak + 1;
  const week = weekKey(now);
  const rows = (await chat?.week(guildId, week)) ?? [];
  const mine = rows.findIndex((row) => row.userId === userId);
  const medals = ["🥇", "🥈", "🥉"];
  const status = chatStatus(guildId, now);
  const ts = (ms: number, style: string) => "<t:" + Math.floor(ms / 1000) + ":" + style + ">";

  const streakLines = [
    "### 🔥 Sequência",
    streak
      ? "**" + streak + (streak === 1 ? " dia" : " dias seguidos") + "** conversando" + (day?.bestStreak && day.bestStreak > streak ? " (recorde: " + day.bestStreak + ")" : "") + "."
      : "Nenhuma sequência agora" + (day?.bestStreak ? " (recorde: " + day.bestStreak + " dias)" : "") + ".",
    doneToday
      ? "✅ Meta de hoje cumprida. Amanhã, o dia " + nextStreak + " vale " + rewardText(container, streakReward(nextStreak)) + "."
      : "Hoje: **" + messagesToday + "/" + CHAT_DAY_GOAL + "** mensagens. Cumprindo a meta, o dia " + nextStreak + " vale " + rewardText(container, streakReward(nextStreak)) + ".",
  ];
  const partyLines = [
    "### 💕 Equipe",
    "Amizade de hoje para o primeiro da equipe: **+" + friendshipToday + "/" + CHAT_FRIENDSHIP_DAILY + "**. Os ovos andam " + CHAT_EGG_STEPS + " passos por mensagem.",
  ];
  const weekLines = [
    "### 🏆 Semana neste servidor",
    rows.length
      ? rows
          .slice(0, TOP)
          .map((row, index) => (medals[index] ?? index + 1 + "º") + " <@" + row.userId + "> · " + row.points.toLocaleString("pt-BR") + " pts")
          .join("\n")
      : "Ninguém pontuou ainda nesta semana.",
    mine >= TOP ? "Você: " + (mine + 1) + "º com " + rows[mine]!.points.toLocaleString("pt-BR") + " pts." : mine < 0 && rows.length ? "Você ainda não pontuou nesta semana." : null,
    "-# Acaba " + ts(weekEnd(week), "R") + " e o pódio ganha prêmio.",
  ];
  const rushLines = [
    "### 🔥 Hora do Rush",
    status.rushUntil
      ? "**Agora!** Até " + ts(status.rushUntil, "t") + " a conversa vale o dobro e os Pokémon selvagens aparecem mais."
      : "Agora: " + status.messages + "/" + RUSH_MESSAGES + " mensagens de " + status.people + "/" + RUSH_PEOPLE + " pessoas na última meia hora.",
  ];
  const card = addHeading(new ContainerBuilder().setAccentColor(status.rushUntil ? COLORS.warning : COLORS.brand), "💬 Conversa", "Conversar no chat move o seu jogo: viagem, ovos, amizade e pontos da semana.", "conversa")
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(...streakLines), text(...partyLines), text(...weekLines), text(...rushLines));
  return v2(card);
}

/** O Como funciona da conversa: o que conta, a sequência, os prêmios da semana e a Hora do Rush. */
export function chatInfo(container: Container): string[] {
  const medals = ["🥇", "🥈", "🥉"];
  return [
    "## 💬 Conversa",
    "Conversar no chat move o seu jogo: adianta a viagem, choca ovos, aumenta a amizade, mantém a sequência e soma pontos na semana. Quando o papo de um canal anima, aparece Pokémon selvagem para quem clicar primeiro.",
    "### O que conta",
    "Uma mensagem a cada " + CHAT_COOLDOWN_MS / 1000 + " s, com pelo menos " + CHAT_MIN_LETTERS + " letras (sem contar menções, emojis e links), sem repetir a anterior e sem ser comando. Responder ou mencionar outra pessoa vale o dobro.",
    "### Sequência",
    CHAT_DAY_GOAL + " mensagens por dia mantêm a sequência. Rare Candy a cada 7 dias seguidos e Master Ball a cada 30. Pular um dia zera; o dia vira à meia-noite de Brasília.",
    "### Equipe",
    "O primeiro da equipe ganha até +" + CHAT_FRIENDSHIP_DAILY + " de amizade por dia. Cada mensagem conta " + CHAT_EGG_STEPS + " passos para os ovos (" + CHAT_EGG_STEPS * 2 + " conversando com alguém); o ovo pronto choca no próximo passo no jogo.",
    "### Semana",
    "O pódio de cada servidor (com pelo menos " + WEEK_MIN_POINTS + " pts) ganha " + WEEK_PRIZES.map((prize, index) => medals[index] + " " + rewardText(container, prize)).join(" · ") + ".",
    "### Hora do Rush",
    "Quando o servidor junta " + RUSH_MESSAGES + " mensagens de " + RUSH_PEOPLE + " pessoas ou mais em meia hora, por 20 minutos tudo vale o dobro e os Pokémon selvagens aparecem mais.",
  ];
}

export default defineCommand({
  name: "conversa",
  description: "Mostra o que a conversa no chat já fez pelo seu jogo: a sequência de dias, a amizade, o placar da semana e a Hora do Rush.",
  aliases: ["chat", "papo", "sequencia", "sequência"],
  slash: defineSlash({ data: slashCommand("conversa", "O que a conversa no chat fez pelo seu jogo: sequência, amizade e semana"), defer: true }),
  async execute({ message, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    await message.reply(withTabs(await chatCard(container, message.guildId!, message.author.id), message.author.id, "conversa"));
  },
});
