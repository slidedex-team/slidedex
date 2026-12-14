import { defineCommand } from "../../core/commands/types.js";
import { genderStep } from "../../modules/registration/flow.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "cadastro",
  description: "Cria o seu treinador: menino ou menina, o relógio do jogo e o Pokémon inicial.",
  aliases: ["iniciar", "start", "comecar", "começar", "registrar"],
  async execute({ message, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (trainer?.clockOffset != null) {
      await message.reply(errorNotice(`Você já tem cadastro. Veja o seu perfil com \`${prefix}perfil\`.`));
      return;
    }
    const settings = await container.guildSettings.get(message.guildId);
    await message.reply(await genderStep(container, message.author.id, message.member?.displayName ?? message.author.displayName, settings.region));
  },
});
