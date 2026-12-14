import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { CATEGORY_LABELS, TYPE_COLORS } from "../../modules/presentation/labels.js";
import { errorNotice, separator, text, v2 } from "../../modules/ui/v2.js";
import { typeLine } from "./dex.js";

const TARGET_LABELS: Record<string, string> = {
  SELECTED: "Um alvo",
  DEPENDS: "Depende",
  USER_OR_SELECTED: "Usuário ou alvo",
  RANDOM: "Alvo aleatório",
  BOTH: "Ambos os oponentes",
  USER: "Usuário",
  FOES_AND_ALLY: "Todos os outros",
  OPPONENTS_FIELD: "Campo dos oponentes",
};

const FLAG_LABELS: Record<string, string> = {
  MAKES_CONTACT: "Faz contato",
  PROTECT_AFFECTED: "Bloqueado por Protect",
  MIRROR_MOVE_AFFECTED: "Copiável por Mirror Move",
  KINGS_ROCK_AFFECTED: "Ativa King's Rock",
  SNATCH_AFFECTED: "Roubável por Snatch",
  MAGIC_COAT_AFFECTED: "Refletido por Magic Coat",
};

const CONTEST_LABELS: Record<string, string> = {
  cool: "Estilo",
  beauty: "Beleza",
  cute: "Fofura",
  smart: "Inteligência",
  tough: "Força",
};

export default defineCommand({
  name: "move",
  description: "Mostra os dados de um golpe como na Gen 3.",
  aliases: ["golpe", "mv"],
  usage: "<golpe>",
  async execute({ message, args, prefix, container }) {
    const query = args.join(" ");
    if (!query) {
      await message.reply(errorNotice(`Uso: \`${prefix}move <golpe>\``));
      return;
    }
    const move = container.gameData.move(query);
    if (!move) {
      const suggestions = container.gameData.suggestMoves(query).map((m) => `\`${m.name}\``);
      await message.reply(errorNotice(`Não encontrei o golpe **${query}**.${suggestions.length ? ` Você quis dizer: ${suggestions.join(", ")}?` : ""}`));
      return;
    }
    const flavor = container.text.moveDescription(move);
    const effect = container.text.moveEffect(move);
    const card = new ContainerBuilder()
      .setAccentColor(TYPE_COLORS[move.type])
      .addTextDisplayComponents(text(`## ${move.displayName}`, `${typeLine(container, [move.type])} · ${CATEGORY_LABELS[move.category]}`));
    if (flavor) card.addTextDisplayComponents(text(`> ${flavor}`));
    card
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          `**Poder** ${move.power > 1 ? move.power : "—"} · **Precisão** ${move.accuracy > 0 ? `${move.accuracy}%` : "—"} · **PP** ${move.pp} (máx. ${Math.floor((move.pp * 8) / 5)})`,
          `**Prioridade** ${move.priority > 0 ? `+${move.priority}` : move.priority} · **Alvo** ${TARGET_LABELS[move.target] ?? move.target}`,
        ),
      )
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          "### Efeito",
          effect ?? "—",
          [move.effectChance ? `Chance do efeito: ${move.effectChance}%` : null, ...move.flags.map((flag) => FLAG_LABELS[flag] ?? flag)].filter(Boolean).map((line) => "-# " + line).join("\n") || null,
        ),
      )
      .addTextDisplayComponents(text(`-# Golpe #${move.id} • Gen 3${move.contestType ? ` • Concurso: ${CONTEST_LABELS[move.contestType] ?? move.contestType}` : ""}`));
    await message.reply(v2(card));
  },
});
