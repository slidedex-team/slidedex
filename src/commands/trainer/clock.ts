import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import { trainerGender, viewClockCard } from "../../modules/registration/flow.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "relogio",
  description: "Mostra o relógio do jogo (a hora é acertada uma vez só, no cadastro).",
  aliases: ["relógio", "clock", "hora"],
  slash: defineSlash({ data: slashCommand("relogio", "Mostra o relógio do jogo"), defer: true }),
  async execute({ message, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer || trainer.clockOffset == null) {
      await message.reply(errorNotice(trainer ? `Termine o cadastro com \`${prefix}cadastro\` para acertar o relógio.` : `Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    await message.reply(await viewClockCard(container, trainer.userId, trainerGender(trainer.gender), trainer.clockOffset));
  },
});
