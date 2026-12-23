import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { partySlotOption, slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { EXPORT_BUTTON, pk3Card } from "../../modules/pokemon/exportPk3.js";
import { pokemonName } from "../../modules/pokemon/presentPokemon.js";
import { row, selectMenu } from "../../modules/ui/picker.js";
import { COLORS, componentEmoji, ephemeral, errorNotice, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { plainName } from "../../shared/text.js";
import { partyChoices } from "../slashChoices.js";
import { partySlot } from "./party.js";

const WHOLE_PARTY = "equipe";

/** `.exportar` sem a posição: um select com a equipe e, no fim, a equipe inteira. */
function exportPicker(container: Container, userId: string, party: readonly OwnedPokemon[]): V2Payload {
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### 📤 Exportar Pokémon", "Escolha quem vai para um arquivo **.pk3**. O Pokémon continua com você."));
  card.addActionRowComponents(
    row(
      selectMenu(customId(EXPORT_BUTTON, userId, "pick"), "Escolha um Pokémon", [
        ...party.map((owned, slot) => ({
          label: slot + 1 + ". " + pokemonName(container, owned.data) + (owned.data.isEgg ? "" : " · Nv. " + owned.data.level),
          value: String(owned.id),
          emoji: componentEmoji(container.emojis.pokemon(owned.data.species)),
        })),
        ...(party.length > 1 ? [{ label: "A equipe inteira", value: WHOLE_PARTY, emoji: componentEmoji("📦") }] : []),
      ]),
    ),
  );
  return v2(card);
}

// pk3:<userId>:<pokemonId> é o botão do resumo; pk3:<userId>:pick, o select do .exportar
export const exportButton = defineButton({
  prefix: EXPORT_BUTTON,
  async execute(interaction, [userId, target], container) {
    if (!userId || interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Esse Pokémon não é seu. Use `" + container.config.discord.prefix + "exportar` para exportar os seus.")));
      return;
    }
    const picked = target === "pick" && interaction.isStringSelectMenu() ? interaction.values[0] : target;
    const owned = picked === WHOLE_PARTY ? undefined : await container.pokemon.findById(Number(picked));
    const list = picked === WHOLE_PARTY ? await container.game.party(userId) : owned?.ownerId === userId ? [owned] : [];
    if (!list.length) {
      await interaction.reply(ephemeral(errorNotice("Esse Pokémon não está mais com você.")));
      return;
    }
    await interaction.reply(ephemeral(await pk3Card(container, list, interaction.user.username)));
  },
});

export default defineCommand({
  name: "exportar",
  description: "Manda um Pokémon seu num arquivo .pk3, para abrir no PKHeX e pôr num save dos jogos oficiais. Ele continua com você. Pela posição na equipe (1 a 6), pelo nome, ou a equipe inteira. Ex.: .exportar 2, .exportar charizard, .exportar equipe.",
  aliases: ["pk3", "export"],
  usage: "[posição | nome | equipe]",
  slash: defineSlash({
    data: slashCommand("exportar", "Um Pokémon da equipe num arquivo .pk3, para os jogos oficiais").addIntegerOption((option) => partySlotOption(option, false)),
    args: (options) => argsOf(options, "posicao"),
    defer: true,
    autocomplete: (focus, { userId, container }) => partyChoices(container, userId, focus.value),
  }),
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice("Você ainda não começou! Use `" + prefix + "cadastro`."));
      return;
    }
    const party = await container.game.party(trainer.userId);
    if (!party.length) {
      await message.reply(errorNotice("Sua equipe está vazia."));
      return;
    }
    const wanted = args.join(" ");
    if (!wanted) {
      await message.reply(exportPicker(container, trainer.userId, party));
      return;
    }
    if (["equipe", "todos", "tudo", "time"].includes(plainName(wanted))) {
      await message.reply(await pk3Card(container, party, message.author.username));
      return;
    }
    const slot = partySlot(container, wanted, party);
    if (typeof slot === "string") {
      await message.reply(errorNotice(slot === "usage" ? "Use `" + prefix + "exportar <posição>`, por exemplo `" + prefix + "exportar 2`, ou `" + prefix + "exportar equipe`. Quem está no PC você exporta pelo Resumo dele, no PC do Centro Pokémon." : slot));
      return;
    }
    await message.reply(await pk3Card(container, [party[slot]!], message.author.username));
  },
});
