import { Events } from "discord.js";
import { defineEvent } from "./types.js";
import { estimateOldPlayTimes } from "../../modules/campaign/playTime.js";

export default defineEvent({
  event: Events.ClientReady,
  once: true,
  async execute(client) {
    const { logger, config, sprites, gameData, emojis, permissions } = client.container;
    await permissions.loadApplicationOwners(client).catch((error) => logger.warn("Não consegui buscar o dono do app", error));
    // o tempo de jogo de quem jogou antes do relógio novo vem do progresso na campanha (uma vez)
    const estimated = await estimateOldPlayTimes(client.container).catch((error: unknown) => {
      logger.warn("Não consegui estimar o tempo de jogo", error);
      return 0;
    });
    if (estimated) logger.info(`Tempo de jogo estimado pelo progresso para ${estimated} save(s).`);
    logger.info(
      `Online como ${client.user?.tag} em ${client.guilds.cache.size} servidor(es). Prefixo "${config.discord.prefix}", ${gameData.allSpecies.length} espécies, ${sprites.size} com sprites, emojis ${emojis.loaded ? "carregados" : "ausentes (rode npm run emojis:sync)"}, ${permissions.ownerIds.length} dono(s).`,
    );
  },
});
