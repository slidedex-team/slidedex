import { defineCommand } from "../../core/commands/types.js";
import { catchUpJourney, markJourneySeen } from "../../modules/campaign/journeyService.js";
import { journeyStatus, openSession, saveSession, withCampaignLock } from "../../modules/campaign/service.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "viagem",
  description: "Mostra a sua viagem como um trajeto: o mapa com o caminho, onde você está, os passos dados e os que faltam e o que tem no caminho. As viagens começam pelo mapa do site.",
  aliases: ["viajar", "trajeto", "rota"],
  async execute({ message, container }) {
    const userId = message.author.id;
    await withCampaignLock(userId, async () => {
      const opened = await openSession(container, userId, message.author.username, message.guildId, message.guild);
      if ("error" in opened) {
        await message.reply(errorNotice(opened.error));
        return;
      }
      markJourneySeen(opened.state);
      const notice = opened.state.journey?.until !== undefined ? (await catchUpJourney(opened))?.notice : undefined;
      await saveSession(opened);
      await message.reply(await journeyStatus(opened, notice));
    });
  },
});
