import { Events } from "discord.js";
import { defineEvent } from "./types.js";

export default defineEvent({
  event: Events.ClientReady,
  once: true,
  async execute(client) {
    const { logger, config, sprites, gameData, emojis, permissions } = client.container;
    await permissions.loadApplicationOwners(client).catch((error) => logger.warn("Não consegui buscar o dono do app", error));
    logger.info(
      `Online como ${client.user?.tag} em ${client.guilds.cache.size} servidor(es). Prefixo "${config.discord.prefix}", ${gameData.allSpecies.length} espécies, ${sprites.size} com sprites, emojis ${emojis.loaded ? "carregados" : "ausentes (rode npm run emojis:sync)"}, ${permissions.ownerIds.length} dono(s).`,
    );
  },
});
