import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../../modules/battle/BattleService.js";
import { COLORS, errorNotice, text, v2 } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "centro",
  description: "Leva sua equipe ao Centro Pokémon: recupera HP, PP e status de graça.",
  aliases: ["center", "curar", "pc-center"],
  async execute({ message, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    if (await inBattle(container, trainer.userId)) {
      await message.reply(errorNotice(IN_BATTLE_MESSAGE));
      return;
    }
    const party = await container.game.party(trainer.userId);
    await container.game.healParty(trainer.userId);
    const icons = party.map((owned) => container.emojis.pokemon(owned.data.species)).join(" ");
    const card = new ContainerBuilder()
      .setAccentColor(COLORS.success)
      .addTextDisplayComponents(
        text(
          "## 🏥 Centro Pokémon",
          "*Bem-vindo ao Centro Pokémon! Vamos cuidar dos seus Pokémon.*",
          `${icons}`,
          "*Pronto! Seus Pokémon estão em perfeita forma. Esperamos ver você de novo!*",
        ),
      );
    await message.reply(v2(card));
  },
});
