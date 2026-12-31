import { ClockLease } from "./core/clockLease.js";
import { EventHerald } from "./modules/events/service.js";
import { SightingHerald } from "./modules/sighting/service.js";
import { RaidHerald } from "./modules/raid/herald.js";
import { TournamentHerald } from "./modules/tournament/service.js";
import { Events, type MessageCreateOptions } from "discord.js";
import { existsSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config/env.js";
import { paths } from "./shared/paths.js";
import { buildButtons, buildCommands } from "./commands/index.js";
import { CommandRegistry } from "./core/commands/CommandRegistry.js";
import { queuesIdle } from "./core/playerQueue.js";
import { afterCommit } from "./db/atomic.js";
import { closeDatabase, openDatabase } from "./db/client.js";
import { BagRepository } from "./db/repositories/BagRepository.js";
import { BattleRepository } from "./db/repositories/BattleRepository.js";
import { CampaignRepository } from "./db/repositories/CampaignRepository.js";
import { TeamBattleRepository } from "./db/repositories/TeamBattleRepository.js";
import { GuildSettingsRepository } from "./db/repositories/GuildSettingsRepository.js";
import { PlayerThreadRepository } from "./db/repositories/PlayerThreadRepository.js";
import { PokedexRepository } from "./db/repositories/PokedexRepository.js";
import { PokemonRepository } from "./db/repositories/PokemonRepository.js";
import { RoomRepository } from "./db/repositories/RoomRepository.js";
import { ChatRepository } from "./db/repositories/ChatRepository.js";
import { MissionRepository } from "./db/repositories/MissionRepository.js";
import { SeasonRepository } from "./db/repositories/SeasonRepository.js";
import { UsageRepository } from "./db/repositories/UsageRepository.js";
import { UsageTracker } from "./modules/usage/tracker.js";
import { MysteryGiftRepository } from "./modules/mysteryGift/repository.js";
import { recordProgress } from "./modules/missions/service.js";
import { recordSeasonActivity } from "./modules/season/service.js";
import { TrainerRepository } from "./db/repositories/TrainerRepository.js";
import type { Container } from "./core/container.js";
import { registerEvents } from "./core/events/index.js";
import { ChannelFeed } from "./core/channelLog.js";
import { createLogger } from "./core/logger.js";
import { describeActivity } from "./modules/activity/activity.js";
import { activityLink, spotOf } from "./modules/activity/links.js";
import { siteUrl } from "./modules/ui/siteLink.js";
import { AnnounceFeed } from "./modules/playerThreads/announce.js";
import { SlideDexClient } from "./core/SlideDexClient.js";
import { EmojiRegistry } from "./modules/emojis/EmojiRegistry.js";
import { installPixelEmojis } from "./modules/emojis/pixel.js";
import { installLiteralNames } from "./core/literalNames.js";
import { installQuietChannels, QuietChannels, type PlaceLike } from "./core/quiet.js";
import { errorChannelId } from "./modules/ops/errorChannel.js";
import { GameData } from "./modules/gamedata/GameData.js";
import { Translations } from "./modules/i18n/Translations.js";
import { Permissions } from "./modules/permissions/Permissions.js";
import { Moderation } from "./modules/moderation/moderation.js";
import { SpawnService } from "./modules/spawns/SpawnService.js";
import { SpriteRenderer } from "./modules/sprites/SpriteRenderer.js";
import { SpriteRepository } from "./modules/sprites/SpriteRepository.js";
import { TrainerService } from "./modules/trainers/TrainerService.js";
import { daycareIds } from "./modules/campaign/state.js";
import { warmBattleAnimations } from "./modules/battle-anim/pool.js";
import { SiteSync, type SiteFeedEvent, type SiteSighting, type SiteTournament } from "./modules/site/SiteSync.js";
import { channelGuilds } from "./modules/site/channelGuild.js";
import { siteFeedEvent, siteProfile } from "./modules/site/profile.js";
import { SaveRepository } from "./db/saves.js";
import { siteBlock } from "./modules/site/siteBlock.js";
import { SiteRequests } from "./modules/site/SiteRequests.js";
import { abilitiesOf, REPELS, setJourneyRouteSource } from "./modules/campaign/service.js";
import { conditionOf } from "./modules/campaign/condition.js";
import { siteJourney } from "./modules/campaign/journeyService.js";
import { siteMeet } from "./commands/battle/siteMeet.js";
import { ownerPanel } from "./commands/admin/panel.js";
import { siteEdition } from "./commands/game/edition.js";
import { flushSwaps } from "./modules/ui/stillSwaps.js";
import { startMemoryWatch } from "./modules/ops/memory.js";
import { Backups, nextBackupAt } from "./modules/ops/backup.js";
import { startHealth } from "./modules/ops/health.js";
import { Pauses } from "./modules/ops/pause.js";
import { AccessRepository } from "./db/repositories/AccessRepository.js";
import { AccessList } from "./modules/access/access.js";
import { SiteAccess } from "./modules/access/SiteAccess.js";
import { WaitlistNews } from "./modules/access/news.js";
import { refreshAnnouncements } from "./modules/waitlist/card.js";
import { giftEarlierEntries, giveWaitlistGift } from "./modules/waitlist/waitlist.js";
import { resumeMinigameRooms } from "./commands/game/minigame.js";

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  startHealth();

  if (!existsSync(path.join(paths.assets, "pokemon")) || !existsSync(path.join(paths.assets, "battle"))) {
    logger.warn("Os gráficos do jogo ainda não foram gerados (pasta assets/). Rode `npm run assets` uma vez; até lá o bot responde só com texto.");
  }

  const db = await openDatabase(config.database.url, { tls: config.database.tls, onError: (error) => logger.warn("Conexão com o banco caiu (o pool reconecta na próxima consulta)", error) });
  const backups = new Backups({ db, dir: path.join(paths.root, "storage", "backups") });
  const saves = new SaveRepository(db);
  await saves.load();
  const gameData = await GameData.load();
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const rooms = new RoomRepository(db);
  const permissions = new Permissions(config.ownerIds);
  const container: Container = {
    config,
    logger,
    gameData,
    trainers,
    pokemon,
    bag,
    battles: new BattleRepository(db),
    teamBattles: new TeamBattleRepository(db),
    campaigns: new CampaignRepository(db),
    saves,
    pokedex: new PokedexRepository(db),
    rooms,
    clock: new ClockLease(rooms),
    moderation: new Moderation(rooms),
    chat: new ChatRepository(db),
    missions: new MissionRepository(db),
    seasons: new SeasonRepository(db),
    usage: new UsageTracker(new UsageRepository(db)),
    mysteryGifts: new MysteryGiftRepository(db),
    game: new TrainerService(gameData, trainers, pokemon, bag),
    guildSettings: new GuildSettingsRepository(db),
    playerThreads: new PlayerThreadRepository(db),
    spawns: new SpawnService(gameData),
    permissions,
    // o teste fechado: só quem está na lista (e o dono) usa o bot e o site; o .adm portas abrir (ou SLIDEDEX_ABERTO=1) abre
    // para todo mundo, e os bans continuam valendo no site
    access: new AccessList(new AccessRepository(db), (userId) => permissions.isOwner(userId), config.open),
    pauses: new Pauses(rooms),
    emojis: await EmojiRegistry.load(),
    text: await Translations.load(),
    sprites: await SpriteRepository.load(),
    spriteRenderer: new SpriteRenderer({ scale: 3 }),
    ...(backups ? { backups } : {}),
  };

  // o que os jogadores fazem vai para o canal de atividade (o logdex), em lotes, assim que o bot conectar
  const feed = config.logChannelId ? new ChannelFeed() : undefined;
  let names: (userId: string) => Promise<string> = async (userId) => userId;
  // as missões e conquistas: o fim da batalha, o chat e a viagem mostram o que foi cumprido
  container.progress = (event) =>
    recordProgress(container, event).catch((error: unknown) => {
      logger.warn("Falha nas missões (" + event.kind + ")", error);
      return [];
    });
  // o "Acontecendo" do site recebe os mesmos acontecimentos (liga junto com o envio do progresso, mais abaixo)
  let siteEvent: ((event: SiteFeedEvent) => void) | undefined;
  // as aparições de agora de cada servidor (o mapa do site marca o lugar e mostra o HP)
  let siteSightings: ((list: SiteSighting[]) => void) | undefined;
  // os torneios de cada servidor (a página Torneio do site mostra a chave ao vivo)
  let siteTournaments: ((list: SiteTournament[]) => void) | undefined;
  // o canal de avisos de cada servidor (o .adm canais avisos): o mesmo Acontecendo, em cartão agrupado
  let announce: AnnounceFeed | undefined;
  let notices = Promise.resolve();
  // quem avisa pode estar no meio de uma transação: o aviso (e o que ele soma) só vale com ela gravada
  container.activity = (event) =>
    afterCommit(() => {
      // chocar e evoluir também contam para as missões e conquistas (sem linha para mostrar: elas aparecem no .missoes)
      if (event.kind === "hatched" || event.kind === "evolved") void container.progress?.({ kind: event.kind, userId: event.userId });
      // a insígnia, o Hall of Fame e a batalha entre jogadores somam na temporada (o resto soma junto com as missões)
      recordSeasonActivity(container, event);
      // os avisos saem um de cada vez, na ordem, com o botão que abre no site o lugar, o item ou a ficha de quem foi
      notices = notices
        .then(async () => {
          const spot = await spotOf(container, event);
          const forSite = siteEvent && siteFeedEvent(event, Date.now(), spot);
          if (forSite) siteEvent!(forSite);
          const link = await activityLink(container, event, spot, names);
          announce?.push(event, link);
          if (feed) feed.push(await describeActivity(container, event, names), link && { label: link.label, url: siteUrl(container, link.path) });
        })
        .catch((error: unknown) => logger.warn("Não consegui descrever a atividade " + event.kind, error));
    });

  container.game.daycare = async (userId) => daycareIds((await container.campaigns.get(userId))?.state);

  const waitlistNews = new WaitlistNews(config.discord.prefix);

  // o perfil para o site (nome e servidores) precisa do bot conectado
  let markReady: (client: SlideDexClient) => void = () => {};
  const ready = new Promise<SlideDexClient>((resolve) => (markReady = resolve));
  let siteRequests: SiteRequests | undefined;
  let siteAccess: SiteAccess | undefined;
  if (config.site.syncToken) {
    const campaigns = container.campaigns;
    const profiles = new Map<string, { at: number; value: { name: string; guilds: string[] } }>();
    const profile = async (userId: string) => {
      const cached = profiles.get(userId);
      if (cached && Date.now() - cached.at < 15 * 60_000) return cached.value;
      const client = await ready;
      const user = await client.users.fetch(userId).catch(() => undefined);
      const guilds: string[] = [];
      for (const guild of client.guilds.cache.values()) {
        const member = guild.members.cache.get(userId) ?? (await guild.members.fetch({ user: userId }).catch(() => undefined));
        if (member) guilds.push(guild.id);
      }
      // o nome de usuário do Discord (o @ único que substituiu as tags), não o apelido de exibição
      const value = { name: user?.username ?? "", guilds };
      profiles.set(userId, { at: Date.now(), value });
      return value;
    };
    const channelGuild = channelGuilds(async () => (await ready).channels);
    const sync = new SiteSync({
      url: config.site.url,
      token: config.site.syncToken,
      logger,
      source: {
        campaign: (id) => campaigns.get(id),
        campaigns: () => campaigns.all(),
        female: async (id) => (await trainers.find(id))?.gender === "female",
        profile,
        // a viagem pelo site: os golpes de campo e os Repels da mochila (o caminho depende disso)
        async travel(row) {
          const bag = await container.bag.get(row.userId);
          const repels = [...REPELS].filter((item) => (bag[item] ?? 0) > 0).map((item) => ({ item, label: container.gameData.item(item)?.displayName ?? item, count: bag[item]! }));
          const abilities = await abilitiesOf(container, row.userId, row.state);
          const condition = await conditionOf(container, row.userId, row.state, row.state.surfing ? abilities.moves.surf : undefined);
          // o servidor do jogo (o da viagem, ou o do canal em que ele abriu o jogo): os lugares fechados lá. Só procura o
          // canal se algum lugar fechado depende do servidor (cada envio passa por aqui, para cada jogador)
          const moderation = container.moderation;
          const scoped = Boolean(moderation && !row.state.journey && row.channelId && (await moderation.guildScoped(row.userId).catch(() => true)));
          const guildId = row.state.journey ? (row.state.journey.guildId ?? null) : scoped ? await channelGuild(row.channelId!) : null;
          const closed = [...((await moderation?.closedMaps(row.userId, guildId).catch(() => undefined))?.keys() ?? [])];
          return { abilities, repels, channel: Boolean(row.channelId), condition, ...(closed.length ? { closed } : {}) };
        },
        // o perfil público e o ranking do site: cartão de treinador, equipe, conquistas, Pokédex e o chat da semana
        stats: (row) => siteProfile(container, row),
      },
    });
    siteEvent = (event) => sync.event(event);
    siteSightings = (list) => sync.sightings(list);
    siteTournaments = (list) => sync.tournaments(list);
    // os pedidos feitos no site (partir, continuar, Repel, cancelar a viagem) chegam na hora (long-poll); o progresso
    // novo vai antes da resposta, para o site já mostrar a viagem quando a resposta chegar
    siteRequests = new SiteRequests({
      url: config.site.url,
      token: config.site.syncToken,
      logger,
      handle: async (request) => {
        // alguém entrou na waitlist pelo site: a lista vai e volta agora, já com o número da inscrição
        if (request.acao === "acesso") {
          await siteAccess?.push();
          return { aviso: "ok" };
        }
        if (request.acao === "adm") return ownerPanel(client, container, request.userId, request.dados);
        const closed = await siteBlock(container, request.userId);
        if (closed) return { erro: closed };
        container.usage?.record("site:" + request.acao, request.userId);
        const result = request.acao === "versao" ? await siteEdition(client, container, request) : request.acao === "batalhar" || request.acao === "trocar" ? await siteMeet(client, container, request) : await siteJourney(container, request);
        await sync.flush();
        return result;
      },
    });
    if (container.access)
      siteAccess = new SiteAccess({
        url: config.site.url,
        token: config.site.syncToken,
        access: container.access,
        moderation: container.moderation,
        ownerIds: () => permissions.ownerIds,
        logger,
        onJoin: (entry) => {
          waitlistNews.add(entry);
          giveWaitlistGift(rooms, entry.userId).then(() => refreshAnnouncements(client, container)).catch((error: unknown) => logger.warn("Não consegui guardar o presente da waitlist de " + entry.userId, error));
        },
      });
    campaigns.onSave = (userId) => sync.notify(userId);
    container.syncSite = () => sync.pushAll(true);
    // um lugar fechou ou abriu: o caminho do site desvia (ou volta a passar) na hora
    if (container.moderation) container.moderation.onPlaceChange = (userId) => (userId ? sync.notify(userId) : void sync.pushAll().catch(() => undefined));
    // o .equipe lider/posicao muda a ordem sem salvar o jogo: a equipe do perfil do site acompanha
    container.game.onPartyOrder = (userId) => sync.notify(userId);
    // os pontos do chat da semana mudam sem salvar o jogo: o placar do site acompanha
    if (container.chat) container.chat.onPoints = (userId) => sync.notify(userId);
    if (container.seasons) container.seasons.onPoints = (userId) => sync.notify(userId);
    // as missões mudam sem salvar o jogo (o chat, uma batalha entre jogadores): o mapa do site acompanha
    if (container.missions) container.missions.onSave = (userId) => sync.notify(userId);
    setJourneyRouteSource((userId) => sync.routeImage(userId));
    sync.pushAll().then(
      (count) => logger.info(`Progresso de ${count} jogador(es) enviado ao site.`),
      (error: unknown) => logger.warn("Não consegui mandar o progresso para o site", error),
    );
  }

  const client = new SlideDexClient(container, new CommandRegistry(buildCommands()), buildButtons());
  // nenhum emoji do sistema sai do bot: cada um vira o app emoji em pixel (o texto, os botões e os menus)
  installPixelEmojis(client.rest, (emoji) => container.emojis.pixel(emoji));
  // o _ do nome das pessoas não vira formatação
  installLiteralNames(client.rest);
  // e nada sai para um canal que não é do SlideDex
  container.quiet = new QuietChannels({
    config,
    settings: (guildId) => container.guildSettings.get(guildId),
    place: async (id) => (client.channels.cache.get(id) ?? (await client.channels.fetch(id))) as PlaceLike | null,
    errorChannel: errorChannelId,
  });
  installQuietChannels(client.rest, container.quiet, logger);
  registerEvents(client);
  announce = new AnnounceFeed(client, container);
  const herald = new EventHerald(client, container, (event) => siteEvent?.(event));
  const tournaments = new TournamentHerald(client, container, { event: (event) => siteEvent?.(event), tournaments: (list) => siteTournaments?.(list) });
  // as aparições e as raids vão numa lista só para o mapa do site
  const onMap: { sightings: SiteSighting[]; raids: SiteSighting[] } = { sightings: [], raids: [] };
  const showOnMap = (part: Partial<typeof onMap>) => {
    Object.assign(onMap, part);
    siteSightings?.([...onMap.raids, ...onMap.sightings]);
  };
  const sightings = new SightingHerald(client, container, { event: (event) => siteEvent?.(event), sightings: (list) => showOnMap({ sightings: list }) });
  const raids = new RaidHerald(client, container, { event: (event) => siteEvent?.(event), raids: (list) => showOnMap({ raids: list }) });
  container.startRaid = (guild, map) => raids.startNow(guild, map);
  client.once(Events.ClientReady, () => {
    markReady(client);
    // quem entrou com o bot desligado: o total do anúncio se acerta ao ligar
    refreshAnnouncements(client, container);
    announce?.start();
    herald.start().catch((error: unknown) => logger.warn("Não consegui ligar os avisos de evento", error));
    sightings.start().catch((error: unknown) => logger.warn("Não consegui ligar as aparições", error));
    raids.start().catch((error: unknown) => logger.warn("Não consegui ligar as raids", error));
    container.usage?.start();
    tournaments.start().catch((error: unknown) => logger.warn("Não consegui ligar o torneio", error));
    // a lista vai para o site já com o dono do app; sem saber quem é, vai assim mesmo e se acerta no envio seguinte
    void permissions
      .loadApplicationOwners(client)
      .catch(() => undefined)
      .then(() => siteAccess?.start());
    siteRequests?.start();
    names = async (userId) => (await client.users.fetch(userId.split(".")[0]!).catch(() => undefined))?.username ?? "treinador " + userId.slice(-4);
    if (feed && config.logChannelId) {
      client.channels.fetch(config.logChannelId).then(
        (channel) => {
          if (channel?.isSendable()) feed.attach(channel);
          else logger.warn(`O canal de atividade ${config.logChannelId} não aceita mensagens do bot.`);
        },
        (error: unknown) => logger.warn(`Não consegui abrir o canal de atividade ${config.logChannelId}`, error),
      );
    }
    // salas de minijogo que estavam abertas antes do reinício (as trocas voltam sozinhas no primeiro clique)
    resumeMinigameRooms(client, container).then(
      (count) => count && logger.info(`${count} sala(s) de minijogo restaurada(s) do banco.`),
      (error: unknown) => logger.warn("Não consegui restaurar as salas de minijogo", error),
    );
  });

  // os donos: o dono do app no Developer Portal (lido ao ligar) e os de BOT_OWNER_IDS
  const dmOwners = async (message: string | MessageCreateOptions) => {
    for (const ownerId of container.permissions.ownerIds) await (await client.users.fetch(ownerId).catch(() => undefined))?.send(message).catch(() => undefined);
  };

  // quem entrou na waitlist: um aviso só por DM aos donos, juntando os pedidos que chegam perto um do outro
  waitlistNews.send = dmOwners;
  container.onWaitlist = (entry) => waitlistNews.add(entry);
  if (container.access) giftEarlierEntries(rooms, container.access).catch((error: unknown) => logger.warn("Não consegui guardar os presentes da waitlist", error));

  // backup dos saves: todo dia às 4h de Brasília vai para storage/backups e, compactado, por DM aos donos (fora da
  // Square Cloud); na hora em que liga, se o último tem mais de um dia
  if (backups) {
    const sendBackup = async (why: string) => {
      try {
        const result = await backups.run();
        logger.info(`Backup dos saves: ${path.relative(paths.root, result.file)} (${Math.round(result.bytes / 1024)} KB).`);
        if (result.gzip.length <= 8 * 1024 * 1024) {
          await dmOwners({ content: "💾 **Backup dos saves** (" + why + "): " + Math.round(result.bytes / 1024) + " KB. Para restaurar: desligue o bot e rode `npm run db:copy -- --from <arquivo> --replace`.", files: [{ attachment: result.gzip, name: result.name }] });
        }
      } catch (error) {
        logger.warn("Não consegui fazer o backup dos saves", error);
        await dmOwners("⚠️ O backup dos saves falhou: " + (error instanceof Error ? error.message : String(error)));
      }
    };
    const schedule = () => {
      setTimeout(() => void sendBackup("diário").finally(schedule), nextBackupAt(new Date()).getTime() - Date.now()).unref();
    };
    client.once(Events.ClientReady, () => {
      schedule();
      void backups.lastAt().then((last) => {
        if (!last || Date.now() - last.getTime() > 24 * 60 * 60_000) void sendBackup("o último tinha mais de um dia");
      });
    });
  }

  // memória perto do limite do plano: aviso no log e por mensagem direta para os donos (no máximo 1 por hora)
  startMemoryWatch({
    limitMb: config.memoryLimitMb,
    warn: async (text) => {
      logger.warn(text.replace(/\*\*/g, ""));
      await dmOwners(text);
    },
  });

  if (existsSync(path.join(paths.assets, "battle-anim"))) {
    const started = Date.now();
    warmBattleAnimations().then(
      () => logger.info(`Animações de batalha prontas em ${Date.now() - started} ms.`),
      (error: unknown) => logger.warn("Falha ao preparar as animações de batalha", error),
    );
  }

  const shutdown = async (signal: string) => {
    logger.info(`Recebi ${signal}, desligando...`);
    // quem está no meio de uma ação (a troca, o fim da batalha, uma compra) termina de gravar antes de tudo parar
    const [unfinished] = await Promise.all([queuesIdle(5_000), siteRequests?.stop()]);
    if (unfinished) logger.warn(`Desligando com ${unfinished} ação(ões) de jogador ainda no meio.`);
    // GIFs ainda tocando viram a imagem parada antes de sair (senão ficariam tocando para sempre)
    const swapped = await flushSwaps();
    if (swapped) logger.info(`${swapped} animação(ões) trocada(s) pela imagem parada antes de desligar.`);
    await feed?.flush(true).catch(() => undefined);
    await announce?.flush().catch(() => undefined);
    // os relógios que pagam e anunciam passam na hora para a instância nova (no deploy)
    await container.clock?.release().catch(() => undefined);
    await client.destroy();
    // o que chegou enquanto desligava também termina: o banco só fecha com as filas vazias
    await queuesIdle(3_000);
    await closeDatabase(db).catch(() => undefined);
    process.exit(0);
  };
  // erro que escapou de todo try: fica no log e chega por DM aos donos (o log da Square some quando o processo reinicia)
  const crashed = (kind: string, error: unknown) => {
    logger.error(kind, error);
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    const text = "⚠️ **" + kind + "** no bot:\n```\n" + detail.slice(0, 1800) + "\n```";
    void dmOwners(text);
  };
  process.on("unhandledRejection", (error) => crashed("Promessa rejeitada sem tratamento", error));
  process.on("uncaughtException", (error) => crashed("Exceção sem tratamento", error));
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await client.login(config.discord.token);
  } catch (error) {
    if (error instanceof Error && /disallowed intents/i.test(error.message)) {
      logger.error(
        'O Discord recusou o intent "Message Content". Ative em https://discord.com/developers/applications > seu app > Bot > Privileged Gateway Intents > MESSAGE CONTENT INTENT.',
      );
    }
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
