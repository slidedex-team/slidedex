import { Events } from "discord.js";
import { defineEvent } from "./types.js";
import { estimateOldPlayTimes } from "../../modules/campaign/playTime.js";
import { resumeJourneys } from "../../modules/campaign/journeyService.js";
import { startChatWeeks } from "../../modules/chat/engine.js";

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
    // as viagens a pé que estavam andando antes do reinício voltam a ter hora marcada
    const journeys = await resumeJourneys(client, client.container).catch((error: unknown) => {
      logger.warn("Não consegui retomar as viagens", error);
      return 0;
    });
    if (journeys) logger.info(`${journeys} viagem(ns) retomada(s).`);
    // o pódio da conversa de cada semana que acabou (de hora em hora)
    startChatWeeks(client, client.container);
    // os app emojis deste bot: o manifesto passa a usar os ids dele (funciona em outro app depois do npm run emojis:setup)
    const appEmojis = await client.application?.emojis.fetch().catch((error: unknown) => {
      logger.warn("Não consegui buscar os app emojis", error);
      return undefined;
    });
    const emojiCount = appEmojis ? emojis.useApplicationEmojis(appEmojis.values()) : undefined;
    // de novo a cada 2 minutos: o npm run emojis:setup troca emojis com o bot ligado (o id muda), e emoji apagado num
    // botão ou select derruba a mensagem inteira
    setInterval(() => {
      client.application?.emojis.fetch().then(
        (list) => emojis.useApplicationEmojis(list.values()),
        () => undefined,
      );
    }, 120_000).unref();
    logger.info(
      `Online como ${client.user?.tag} em ${client.guilds.cache.size} servidor(es). Prefixo "${config.discord.prefix}", ${gameData.allSpecies.length} espécies, ${sprites.size} com sprites, ${emojiCount === undefined ? (emojis.loaded ? "emojis do manifesto" : "sem emojis") : emojiCount ? emojiCount + " emojis do app" : "sem app emojis (rode npm run emojis:setup)"}, ${permissions.ownerIds.length} dono(s).`,
    );
  },
});
