import { Events } from "discord.js";
import { defineEvent } from "./types.js";
import { estimateOldPlayTimes } from "../../modules/campaign/playTime.js";
import { resumeJourneys } from "../../modules/campaign/journeyService.js";
import { startChat } from "../../modules/chat/engine.js";
import { startSeasons } from "../../modules/season/service.js";
import { resumeUnionChats } from "../../modules/unionRoomChat/service.js";
import { startErrorChannel } from "../../modules/ops/errorChannel.js";
import { clearSlashOnReady, registerSlashOnReady, SLASH_ENABLED, type SlashRest } from "../slash/register.js";

export default defineEvent({
  event: Events.ClientReady,
  once: true,
  async execute(client) {
    const { logger, config, sprites, gameData, emojis, permissions } = client.container;
    // o canal de erros (.adm erros) primeiro: o que der errado daqui em diante já chega lá
    await startErrorChannel(client, client.container).catch((error: unknown) => logger.warn("Não consegui ligar o canal de erros", error));
    await permissions.loadApplicationOwners(client).catch((error) => logger.warn("Não consegui buscar o dono do app", error));
    // os comandos de barra: no servidor do DISCORD_GUILD_ID (na hora) se o bot estiver nele, senão globais; só reenvia se mudou.
    // Desligados (SLASH_ENABLED), saem do Discord os que já estavam lá.
    const slashGuild = config.discord.guildId && client.guilds.cache.has(config.discord.guildId) ? config.discord.guildId : undefined;
    const clientId = client.application?.id ?? config.discord.clientId;
    if (!SLASH_ENABLED) void clearSlashOnReady(client.rest as unknown as SlashRest, { clientId, guildIds: slashGuild ? [slashGuild] : [], logger });
    else
      void registerSlashOnReady(client.rest as unknown as SlashRest, {
        clientId,
        guildId: slashGuild,
        commands: client.commands.all(),
        logger,
        otherGuilds: slashGuild ? client.guilds.cache.size - 1 : 0,
      });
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
    // a Hora do Rush e os selvagens do chat que estavam valendo, e o pódio de cada semana que acabou (de hora em hora)
    const chat = await startChat(client, client.container).catch((error: unknown) => {
      logger.warn("Não consegui retomar a conversa", error);
      return undefined;
    });
    if (chat && (chat.rushes || chat.wilds)) logger.info(`Conversa retomada: ${chat.rushes} Hora(s) do Rush e ${chat.wilds} selvagem(ns) no chat.`);
    // o relógio de cada bate-papo da Union Room (o que venceu com o bot desligado fecha e perde os botões)
    const unionChats = await resumeUnionChats(client, client.container).catch((error: unknown) => {
      logger.warn("Não consegui retomar os bate-papos da Union Room", error);
      return 0;
    });
    if (unionChats) logger.info(`${unionChats} bate-papo(s) da Union Room retomado(s).`);
    // o pódio de cada temporada (o mês) que acabou, de hora em hora
    startSeasons(client, client.container);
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
