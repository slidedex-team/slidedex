import { defineCommand } from "../../core/commands/types.js";
import { trainerGender, viewClockCard } from "../../modules/registration/flow.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "relogio",
  description: "Mostra o relógio do jogo e deixa acertar a hora, como o relógio de parede do Emerald.",
  aliases: ["relógio", "clock", "hora"],
  async execute({ message, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer || trainer.clockOffset == null) {
      await message.reply(errorNotice(trainer ? `Termine o cadastro com \`${prefix}cadastro\` para acertar o relógio.` : `Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    await message.reply(await viewClockCard(container, trainer.userId, trainerGender(trainer.gender), trainer.clockOffset));
  },
});
