import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import { genderStep } from "../../modules/registration/flow.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "cadastro",
  description: "Cria o seu treinador: menino ou menina e o relógio do jogo. Depois é só usar o comando de jogar.",
  aliases: ["iniciar", "start", "comecar", "começar", "registrar"],
  slash: defineSlash({ data: slashCommand("cadastro", "Cria o seu treinador: menino ou menina e o relógio do jogo") }),
  async execute({ message, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (trainer?.clockOffset != null) {
      await message.reply(errorNotice(`Você já tem cadastro. Veja o seu perfil com \`${prefix}perfil\`.`));
      return;
    }
    await message.reply(await genderStep(container, message.author.id, message.author.username, "kanto"));
  },
});
