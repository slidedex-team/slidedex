import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import type { Container } from "../../core/container.js";
import { dayStart, shiftDay, dayKey, weekEnd, weekKey } from "../../modules/chat/rules.js";
import { monMention } from "../../modules/pokemon/monEmoji.js";
import { currentMissions, missionLabel, rewardLabel } from "../../modules/missions/service.js";
import { FEATURED_WEIGHT, type Mission, type MissionProgress } from "../../modules/missions/rules.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { addHeading, withTabs } from "../../modules/ui/hub.js";

function bar(value: number, target: number): string {
  const filled = Math.round((Math.min(value, target) / target) * 8);
  return "▰".repeat(filled) + "▱".repeat(8 - filled);
}

function missionLines(container: Container, missions: Mission[], saved: MissionProgress): string[] {
  return missions.map((mission) => {
    const done = saved.done.includes(mission.id);
    const value = done ? mission.target : (saved.progress[mission.id] ?? 0);
    return (done ? "✅ ~~" + missionLabel(container, mission) + "~~" : "▫️ " + missionLabel(container, mission)) + "\n-# " + bar(value, mission.target) + " " + value + "/" + mission.target + " · " + rewardLabel(container, mission.reward);
  });
}

/** As missões do dia e da semana do jogador, com o Pokémon da semana. */
export async function missionsCard(container: Container, userId: string, now = Date.now()): Promise<V2Payload> {
  const current = await currentMissions(container, userId, now);
  const ts = (ms: number) => "<t:" + Math.floor(ms / 1000) + ":R>";
  const card = addHeading(new ContainerBuilder().setAccentColor(COLORS.brand), "📋 Missões", "Os prêmios caem na hora, e fechar todas paga um bônus.", "missoes");
  if (current.featured !== undefined) {
    const name = container.gameData.species(current.featured)?.displayName ?? "Pokémon";
    card.addTextDisplayComponents(text("⭐ Pokémon da semana: " + monMention(container, current.featured, name) + ", " + FEATURED_WEIGHT + "× mais comum no chat até " + ts(weekEnd(weekKey(now))) + "."));
  }
  card
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text("### Do dia", ...missionLines(container, current.daily.missions, current.daily.saved), "-# Todas as do dia: " + rewardLabel(container, current.daily.bonus) + ". Novas " + ts(dayStart(shiftDay(dayKey(now), 1))) + "."),
      text("### Da semana", ...missionLines(container, current.weekly.missions, current.weekly.saved), "-# Todas as da semana: " + rewardLabel(container, current.weekly.bonus) + ". Novas " + ts(weekEnd(weekKey(now))) + "."),
    );
  return v2(card);
}

/** O Como funciona das missões. */
export function missionsInfo(): string[] {
  return [
    "## 📋 Missões",
    "Todo dia tem 3 missões do dia e toda semana 3 da semana. Elas se cumprem sozinhas enquanto você joga: capturar, vencer treinadores, conversar no chat, viajar. O prêmio cai na hora, e fechar todas do dia ou da semana paga um bônus.",
    "### Pokémon da semana",
    "Uma espécie por semana aparece " + FEATURED_WEIGHT + " vezes mais nos Pokémon selvagens do chat. Capturar um cumpre a missão da semana.",
    "-# As do dia trocam à meia-noite de Brasília e as da semana no domingo à noite.",
  ];
}

export default defineCommand({
  name: "missoes",
  description: "Mostra as suas missões do dia e da semana, o Pokémon da semana e os prêmios.",
  aliases: ["missões", "missao", "missão", "tarefas", "quests"],
  slash: defineSlash({ data: slashCommand("missoes", "Suas missões do dia e da semana, o Pokémon da semana e os prêmios"), defer: true }),
  async execute({ message, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    await message.reply(withTabs(await missionsCard(container, message.author.id), message.author.id, "missoes"));
  },
});
