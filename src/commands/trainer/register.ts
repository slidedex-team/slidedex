import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import { registrationStep } from "../../modules/registration/flow.js";
import { guideCard } from "./guide.js";
import { withTabs } from "../../modules/ui/hub.js";

export default defineCommand({
  name: "cadastro",
  description: "Cria o seu treinador: menino ou menina e o relógio do jogo. Depois é só usar o comando de jogar.",
  aliases: ["iniciar", "start", "comecar", "começar", "registrar"],
  slash: defineSlash({ data: slashCommand("cadastro", "Cria o seu treinador: menino ou menina e o relógio do jogo") }),
  async execute({ message, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (trainer?.clockOffset != null) {
      // quem já começou e digitou "começar" quer saber o que fazer: o guia, em vez de um erro
      await message.reply(withTabs(await guideCard(container, message.guild, message.author.id, Date.now(), "Você já tem cadastro: o seu cartão está na aba Cartão."), message.author.id, "agora"));
      return;
    }
    await message.reply(await registrationStep(container, message.author.id, message.author.username));
  },
});
