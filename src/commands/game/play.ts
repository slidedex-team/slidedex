import { gameOf, regionOf } from "../../db/saves.js";
import { advanceClock, clockOffsetFor } from "../../domain/clock.js";
import { shinyRolls } from "../../modules/events/service.js";
import { ActionRowBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, TextDisplayBuilder, TextInputBuilder, TextInputStyle, type ButtonInteraction, type Client, type Guild, type Message, type ModalSubmitInteraction, type StringSelectMenuInteraction } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { busyOf } from "../../core/interactions/busy.js";
import { createWildMon } from "../../modules/campaign/wildMon.js";
import { roamerAfterBattle } from "../../modules/campaign/roamer.js";
import { battleAction, battleCard, cardOptions, currentBattleView, expireIfIdle, scheduleStillSwap, startBattle, startRaidReward, withBattleLock } from "../../modules/battle/BattleService.js";
import { monMention } from "../../modules/pokemon/monEmoji.js";
import { startEReaderBattle, startNpcBattle, startSecretBaseBattle, startFrontierBattle, startHillBattle, startTowerBattle, stevenPartner, trainerCatalog } from "../../modules/battle/npcBattle.js";
import type { BattleField } from "../../domain/battle/types.js";
import { openTradeInvite } from "../trade/trade.js";
import { cableSelect, cableTick, seatLeave } from "./cableClub.js";
import { challengeBlocker, openChallenge } from "../battle/challenge.js";
import { meetTarget } from "../../modules/campaign/meet.js";
import { openMinigameRoom } from "./minigame.js";
import { activeRoomOf, type RoomInput } from "../../modules/minigames/MinigameService.js";
import { TITLES as MINIGAME_TITLES } from "../../modules/minigames/info.js";
import { createLobby, lobbyCard } from "../../modules/multibattle/MultiBattleService.js";
import type { CampaignState, FieldMove } from "../../modules/campaign/state.js";
import { towerBattle } from "../../modules/campaign/trainerTower.js";
import { canEnter, entryProblem } from "../../modules/campaign/emerald/frontier.js";
import { pikeWildMon } from "../../modules/campaign/emerald/pike.js";
import { inBattlePyramid, pyramidRules, pyramidWildMon } from "../../modules/campaign/emerald/pyramid.js";
import { pyramidBagItems, removePyramidItem } from "../../modules/campaign/emerald/pyramidBag.js";
import { feederNature } from "../../modules/campaign/emerald/safari.js";
import { emeraldAct } from "../../modules/campaign/emerald/screens.js";
import { countBattle } from "../../modules/campaign/emerald/rematches.js";
import type { EmeraldAnswer } from "../../modules/campaign/emerald/screen.js";
import { arrive, battleField, finishCredits, finishHallOfFame, GRASS_SEARCH_MS, grassRoute, mapEntry, resumeScript, returnToField, safariOutOfBallsMidBattle, settle, stepMs, travelMs, walk, whiteOut, type Route, type WildEncounter } from "../../modules/campaign/engine.js";
import { answerScript, halfPartyOf, hasFlag, profileOf, SAFARI_FLAG, snapshot, startScript, submitEasyChat, visitingTrainerOf } from "../../modules/campaign/script.js";
import { secretBaseOwner } from "../../modules/campaign/emerald/baseRegistry.js";
import { decorInput } from "../../modules/campaign/emerald/decorating.js";
import { countDaily, countStat } from "../../modules/campaign/emerald/tv.js";
import { countBattleStats, countGamble, martPrice, recordPurchase, stopGambling, televiseBattle, televiseNickname, televiseRival, televiseShopping } from "../../modules/campaign/emerald/tvEvents.js";
import { addDecoration, hasDecorationSpace } from "../../modules/campaign/emerald/decorations.js";
import { decorationOf } from "../../modules/campaign/emerald/secretBaseData.js";
import { useVsSeeker, vsSeekerText } from "../../modules/campaign/vsSeeker.js";
import { flyTo, useFieldAction } from "../../modules/campaign/field.js";
import { questLogDue, questLogLeaveShop, questLogOf, questLogShop, noteQuestLogActivity } from "../../modules/campaign/questLog.js";
import { noteQuestLogBattle, noteQuestLogFieldMove, questLogScreen, QUEST_LOG_FIELD_MOVES } from "../../modules/campaign/questLogService.js";
import { pokemonSummaryCard } from "../../modules/pokemon/summary.js";
import { movePc, pcNeighbors, releaseBlock, releaseFromPc } from "../../modules/campaign/pcMoves.js";
import { parsePcSpot } from "../../modules/trainers/pcSlots.js";
import { buildScreen, stopAtLight, journeyStatus, fieldAbilities, fieldParty, VS_SEEKER_ITEM, VS_SEEKER_KEY, frameGroup, itemNameOf, openSession, pcStorage, saveFieldParty, PC_ITEM_MAX, PC_ITEM_SLOTS, pcBoxName, pcBoxWallpaper, pcItems, PREFIX, setPcBox, saveSession, wallClockTime, visibleRoutes, withCampaignLock, UNION_ROOM, unionRoomPlayers, meetPlayers, type PcScreenName, type ScreenOptions, type Session } from "../../modules/campaign/service.js";
import { PC_BOX_NAME_LENGTH, PC_TEXT } from "../../modules/pc-render/index.js";
import { needsForget, relearnableMoves, teachTutorMove, tutorCheck } from "../../modules/campaign/tutor.js";
import { mapLabel } from "../../modules/campaign/world.js";
import { currentMapsec } from "../../modules/pokemon/metLocation.js";
import { cancelJourney, catchUpJourney, clearJourneyQueue, continueJourney, journeyRepel, markJourneySeen, queueJourney, refreshJourney } from "../../modules/campaign/journeyService.js";
import { bringToThread, ensurePlayerThread, pointTo, type ChannelLike } from "../../modules/playerThreads/threads.js";
import { NOTIFY_MODES, notifyMode, retireScreen, type NotifyMode } from "../../modules/playerThreads/notify.js";
import { premierBallBonus } from "../../modules/shop/catalog.js";
import { addBagItem, canAddBagItem } from "../../modules/items/bagSpace.js";
import { errorNotice, type V2Payload, ephemeral } from "../../modules/ui/v2.js";
import { helpCard, screenHelpContext } from "../../modules/help/index.js";
import { bagCard } from "../../modules/trainers/presentBag.js";
import { cleanNickname } from "../../domain/pokemon/nickname.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
import { nextBattleEvolution } from "../../modules/evolution/afterBattle.js";
import { currentHour, startBattleEvolution } from "../../modules/items/itemFlow.js";
import { giveHeldItem, heldChangeNotice } from "../../modules/items/heldItems.js";
import { giveMail, isMail, MAIL_LINE_WORDS, MAIL_TEXT, mailboxToBag, mailboxToPokemon, mailWordsFromLines } from "../../modules/mail/mail.js";
import { mailModal } from "../../modules/mail/present.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { gameRngState } from "../../modules/campaign/gameRng.js";
import { addCoins, placeBet, startSpin, stopReel } from "../../modules/campaign/slots.js";
import { scheduleSwap } from "../../modules/ui/stillSwaps.js";
import { pokemonName } from "../../modules/pokemon/presentPokemon.js";
import { PARTY_SIZE } from "../../modules/trainers/TrainerService.js";
import { openMysteryGift } from "../../modules/mysteryGift/player.js";
import { giftLines, giftsOf, takeGift } from "../../modules/gifts/gifts.js";
import { chatLink, chatOpened, startUnionChat } from "../../modules/unionRoomChat/service.js";
import { profileCard } from "../trainer/profile.js";
import { claimSighting, releaseSighting } from "../../modules/sighting/service.js";
import { WINDOW_FRAMES } from "../../modules/hoenn-render/kit.js";
import type { Sighting } from "../../modules/sighting/rules.js";
import { enterRaid, raidChanged, raidClaims, raidsReady } from "../../modules/raid/service.js";
import type { Raid } from "../../modules/raid/rules.js";

const money = (value: number) => "₽" + value.toLocaleString("pt-BR");

type Respond = (payload: V2Payload) => Promise<unknown>;

/**
 * Um passo do jogo (o script, a loja, o PC) e o save dele valem juntos: se o bot cai no meio, o item, o ovo ou o dinheiro
 * do passo não fica sem o save, que o daria de novo. Nada de Discord dentro do task. Com um encontro, o save é o do
 * começo da batalha (startWild): antes dela, o selvagem ainda está na chegada guardada.
 */
function kept<T>(session: Session, task: () => Promise<T>): Promise<T> {
  return atomic(session.container, async () => {
    const result = await task();
    if (!(result as { encounter?: unknown } | undefined)?.encounter) await saveSession(session);
    return result;
  });
}

/** A caminhada terminou: aplica a chegada (cena, porta, encontro). */
/**
 * Union Room: o convite de troca ou de batalha para o outro jogador da sala vai logo abaixo da tela, no tópico de jogo de
 * quem chamou (o outro jogador entra no tópico e é marcado lá, nunca no canal da conversa).
 */
async function unionAction(session: Session, interaction: ComponentInteraction, action: string, [otherId, format]: string[]): Promise<void> {
  const { container, state, userId } = session;
  if (state.map !== UNION_ROOM || (!otherId && action !== "uchat")) return present(session, interaction);
  const other = otherId ? (await unionRoomPlayers(session)).find((player) => player.userId === otherId) : undefined;
  if (otherId && !other) return present(session, interaction, { notice: "⚠️ Esse treinador já saiu da Union Room." });
  if (action === "uchat") return unionChat(session, interaction, other);
  if (!other) return present(session, interaction);
  if (action === "ucard") {
    // Script_ShowLinkTrainerCard: o cartão dele (o mesmo do .perfil, com a frase do perfil), só para quem pediu
    const trainer = await container.trainers.find(other.userId);
    if (!trainer) return present(session, interaction, { notice: "⚠️ " + other.name + " ainda não tem Cartão de Treinador." });
    await present(session, interaction);
    await interaction.followUp(ephemeral(await profileCard(container, trainer, other.name, interaction.guildId, "front", userId, true))).catch((error: unknown) => container.logger?.warn("Cartão da Union Room falhou", error));
    return;
  }
  if (action === "utrade") {
    const opened = await openTradeInvite(container, container.config.discord.prefix, { userId, name: session.playerName }, { userId: other.userId, name: other.name }, { union: true });
    if ("error" in opened) return present(session, interaction, { notice: "⚠️ " + opened.error });
    await present(session, interaction, { notice: "🔁 O convite de troca para **" + other.name + "** está logo abaixo." });
    await bringToThread(interaction.channel, [other.userId]);
    await interaction.followUp(opened.payload).catch((error: unknown) => container.logger?.warn("Convite de troca da Union Room falhou", error));
    return;
  }
  const created = await createLobby(container, {
    guildId: interaction.guildId ?? "",
    channelId: interaction.channelId,
    versionGroup: gameOf(userId),
    players: [{ userId, name: session.playerName }, { userId: other.userId, name: other.name }],
    format: format === "double" ? "double" : "single",
    union: true,
  });
  if ("error" in created) return present(session, interaction, { notice: "⚠️ " + created.error });
  await present(session, interaction, { notice: "⚔️ A sala da batalha com **" + other.name + "** está logo abaixo." });
  await bringToThread(interaction.channel, [other.userId]);
  const sent = await interaction.followUp({ ...lobbyCard(container, created.row), allowedMentions: { users: [other.userId] } }).catch((error: unknown) => {
    container.logger?.warn("Sala de batalha da Union Room falhou", error);
    return undefined;
  });
  if (sent) await container.teamBattles.setMessage(created.row.id, sent.id);
}

/**
 * Outro jogador encontrado no mapa (meet.ts): a sala do Colosseum (openChallenge, com os bloqueios dele), o convite do
 * Trade Center (openTradeInvite) e o cartão da Union Room. A lista continua na tela com o aviso do que foi mandado.
 */
async function meetAction(session: Session, interaction: ComponentInteraction, action: string, [otherId, format]: string[]): Promise<void> {
  const { container, state, userId } = session;
  if (state.script || state.frames.length || !otherId) return present(session, interaction);
  const other = (await meetPlayers(session)).find((player) => player.userId === otherId);
  if (!other) return present(session, interaction, { notice: "👥 Esse treinador não está mais por aqui." });
  const meet = other.userId;
  if (action === "mcard") {
    const trainer = await container.trainers.find(other.userId);
    if (!trainer) return present(session, interaction, { meet, notice: "⚠️ " + other.name + " ainda não tem Cartão de Treinador." });
    await present(session, interaction, { meet });
    await interaction.followUp(ephemeral(await profileCard(container, trainer, other.name, interaction.guildId, "front", userId, true))).catch((error: unknown) => container.logger?.warn("Cartão do jogador do mapa falhou", error));
    return;
  }
  if (action === "mtrade") {
    const opened = await openTradeInvite(container, container.config.discord.prefix, { userId, name: session.playerName }, { userId: other.userId, name: other.name });
    if ("error" in opened) return present(session, interaction, { meet, notice: "⚠️ " + opened.error });
    await present(session, interaction, { meet, notice: "🔁 O convite de troca para **" + other.name + "** está logo abaixo." });
    await bringToThread(interaction.channel, [other.userId]);
    await interaction.followUp(opened.payload).catch((error: unknown) => container.logger?.warn("Convite de troca do mapa falhou", error));
    return;
  }
  const problem = await challengeBlocker(container, container.config.discord.prefix, { userId }, { userId: other.userId, name: other.name, bot: false });
  if (problem) return present(session, interaction, { meet, notice: "⚠️ " + problem });
  // a sala vai como mensagem nova logo abaixo, no tópico de quem chamou (followUp); a tela do jogo é editada depois
  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
  await bringToThread(interaction.channel, [other.userId]);
  const opened = await openChallenge(container, interaction, userId, other.userId, format === "double" ? "double" : "single").catch((error: unknown) => {
    container.logger?.warn("Sala de batalha do mapa falhou", error);
    return { error: "Não consegui abrir a sala da batalha." };
  });
  return present(session, interaction, { meet, notice: "error" in opened ? "⚠️ " + opened.error : "⚔️ A sala da batalha com **" + other.name + "** está logo abaixo." });
}

/** A mesa do Berry Blender com os NPCs: a sala do minijogo logo abaixo da tela, já com a Berry escolhida. */
async function blenderRoom(session: Session, interaction: ComponentInteraction, { berry, npcs }: NonNullable<EmeraldAnswer["blender"]>): Promise<void> {
  const { container, userId } = session;
  const send = async (payload: V2Payload) => {
    await present(session, interaction, { notice: "🌀 O Berry Blender está logo abaixo." });
    return interaction.followUp(payload).catch((error: unknown) => {
      container.logger?.warn("Sala do Berry Blender falhou", error);
      return undefined;
    });
  };
  const error = await openMinigameRoom(container, { kind: "berry-blender", guildId: interaction.guildId ?? "", channelId: interaction.channelId, players: [{ userId, name: session.playerName, berry }], npcs }, send, interaction.client);
  if (error) await present(session, interaction, { notice: "⚠️ " + error });
}

/** Union Room: o bate-papo (union_room_chat.c). Entra no que está aberto ou abre um novo logo abaixo da tela. */
async function unionChat(session: Session, interaction: ComponentInteraction, other: { userId: string; name: string } | undefined): Promise<void> {
  const { container, userId } = session;
  const started = await startUnionChat(interaction.client, container, { guildId: interaction.guildId ?? "", channelId: interaction.channelId, user: { userId, name: session.playerName }, ...(other ? { other: { userId: other.userId, name: other.name } } : {}) });
  if ("error" in started) return present(session, interaction, { notice: "💬 " + started.error });
  if ("joined" in started) return present(session, interaction, { notice: "💬 Você entrou no bate-papo: " + chatLink(started.joined) });
  await present(session, interaction, { notice: "💬 O bate-papo está aberto logo abaixo" + (other ? " e **" + other.name + "** foi chamado." : ". Quem está na Union Room pode entrar.") });
  if (other) await bringToThread(interaction.channel, [other.userId]);
  const sent = await interaction.followUp({ ...started.payload, allowedMentions: { users: started.mention ? [started.mention] : [] } }).catch((error: unknown) => {
    container.logger?.warn("Bate-papo da Union Room falhou", error);
    return undefined;
  });
  if (sent) chatOpened(interaction.client, container, started.created, sent.id);
}

async function finishTravel(session: Session): Promise<{ encounter?: WildEncounter; notice?: string; meet?: string }> {
  const travel = session.state.travel;
  if (!travel) return {};
  session.state.travel = undefined;
  // o selvagem da parada da viagem (e o treinador, no trajeto que enfrenta todos): quando a batalha acabar, a viagem continua sozinha
  const challenged = travel.arrival.kind === "trainer" && session.state.journey?.via === "desafiar";
  if (travel.hold && (travel.arrival.kind === "encounter" || challenged) && session.state.journey) session.state.journey.resume = true;
  const result = await arrive(session.host, travel.arrival);
  // a rodada no mato acabou sem nada: os passos andados (com Repel, só passa quem tem nível para isso)
  const quiet = travel.search && travel.arrival.kind === "none" && !result.encounter;
  const notice = quiet ? "🌿 Nenhum Pokémon apareceu em " + (travel.steps ?? 0) + " passos." : result.closed ? result.closed : result.soon ? "🚧 **" + result.soon + "** chega em breve!" : undefined;
  // chegou do lado de outro jogador: a lista do que fazer com ele
  const meet = meetTarget(travel.arrival);
  return { ...(result.encounter ? { encounter: result.encounter } : {}), ...(notice ? { notice } : {}), ...(meet ? { meet } : {}) };
}

/** O gRngValue do jogador (gameRng.ts). */
function rngOf(session: Session): Rng {
  return session.host.rng ?? cryptoRng;
}

function seedOf(session: Session): { seed?: number } {
  const seed = gameRngState(session.host.rng);
  return seed === undefined ? {} : { seed };
}

/** O terreno, o fundo e o clima da batalha que começa onde o jogador está. */
function fieldOf(session: Session, legendary?: number): BattleField {
  return battleField(session.host.world, session.state, { days: session.host.localTime?.().days ?? 0, ...(legendary ? { legendary } : {}) });
}

const pyramidBattle = (state: CampaignState) => ({ bag: pyramidBagItems(state), pyramid: pyramidRules(state) });

/** Começa a batalha selvagem na própria mensagem do jogo. */
async function startWild(session: Session, interaction: { channelId: string; guildId: string | null }, encounter: { species: number; level: number; marowak?: boolean; legendary?: boolean; scripted?: boolean; roamer?: boolean; first?: boolean; letter?: number; moves?: readonly string[]; sighting?: Sighting; raid?: Raid }, respond: Respond): Promise<boolean> {
  const { container, userId } = session;
  // StartWildBattle/StartMarowakBattle: na Pokémon Tower sem a Silph Scope o selvagem é um Fantasma
  const scope = await session.host.hasItem("ITEM_SILPH_SCOPE", 1);
  const ghost = encounter.marowak ? (scope ? "unveiled" : "hidden") : /^MAP_POKEMON_TOWER_[1-7]F$/.test(session.state.map) && !scope ? "hidden" : undefined;
  // StartWildBattle: no jogo Safari é a batalha da Safari Zone (DoSafariBattle)
  const safari = hasFlag(session.state, SAFARI_FLAG) ? { balls: Number(session.state.vars.SLIDEDEX_SAFARI_BALLS ?? 0), ...(session.state.region === "hoenn" ? { pokeblocks: session.state.pokeblocks ?? [] } : {}) } : undefined;
  const species = container.gameData.species(encounter.species);
  const team = session.state.frontier?.team;
  const party = team ?? (await container.game.party(userId)).map((owned) => owned.data);
  if (!species || !party.some((mon) => (mon.hp ?? 1) > 0)) return false;
  // CreateWildMon: o selvagem nasce com o ID/SID do jogador, e é isso que decide se ele é shiny
  const trainer = await container.trainers.find(userId);
  const otId = trainer ? container.game.otId(trainer) : 0;
  const rng = rngOf(session);
  const roamer = encounter.roamer ? session.state.roamer : undefined;
  const metLocation = currentMapsec(session.host.world, session.state.map);
  // a aparição do servidor: o mesmo Pokémon para todo mundo, com o HP e o status de como a última batalha acabou
  // (e o chefe da raid, o mesmo na batalha de cada um)
  const { raid } = encounter;
  const shared = encounter.sighting ?? raid;
  const nature = safari && session.state.region && !shared ? feederNature(session.state, rng) : undefined;
  const pokemon = shared
    ? { ...shared.pokemon, metLocation }
    : createWildMon(container.gameData, { species, level: encounter.level, versionGroup: gameOf(userId), otId, metLocation, ...(encounter.marowak ? { marowak: true, mother: ghost === "unveiled" } : {}), ...(encounter.legendary ? { legendary: true } : {}), ...(encounter.scripted ? { scripted: true } : {}), ...(roamer ? { roamer: roamer.pokemon } : {}), ...(encounter.letter !== undefined ? { letter: encounter.letter } : {}), ...(nature ? { nature } : {}), ...(encounter.moves ? { moves: encounter.moves } : {}), rolls: shinyRolls() }, rng);
  const pyramid = team && inBattlePyramid(session.state.map) ? pyramidBattle(session.state) : undefined;
  const wild = team ? (pyramid ? pyramidWildMon : pikeWildMon)(session.state, container.gameData, pokemon, rng) : pokemon;
  const field = fieldOf(session, encounter.legendary ? species.dex : undefined);
  // a batalha continua do gRngValue do jogador (o jogo não troca de gerador ao entrar na batalha)
  const seed = gameRngState(session.host.rng);
  const started = await startBattle(container, userId, { guildId: interaction.guildId ?? "", channelId: interaction.channelId, region: regionOf(userId), versionGroup: gameOf(userId), species, pokemon: wild, spawnedAt: Date.now() }, interaction.channelId, { ...(team ? { frontier: { facility: pyramid ? ("pyramid" as const) : ("pike" as const), team, ...pyramid } } : {}), ...(ghost ? { ghost } : {}), ...(safari ? { safari } : {}), ...(seed !== undefined ? { seed } : {}), ...(roamer ? { roamer: true } : {}), ...(encounter.legendary ? { legendary: true } : {}), ...(encounter.first ? { firstBattle: true } : {}), ...(encounter.sighting ? { sighting: encounter.sighting.id } : {}), ...(raid ? { raid: { id: raid.id, bars: raid.bars, dealt: raid.fighters[userId]?.damage ?? 0 } } : {}), field: team ? { ...field, background: "link" } : field, location: currentMapsec(session.host.world, session.state.map) });
  if ("error" in started) return false;
  session.state.battle = { kind: "wild", early: false, species: species.dex, ...(roamer ? { roamer: true } : {}) };
  // IncrementDailyWildBattles
  if (session.state.region) countDaily(session.state, "WILDS");
  if (session.state.region && !safari && !shared) countBattle(session.host, "WILD");
  session.state.battleResult = undefined;
  await saveSession(session);
  const sent = (await respond(started.payload)) as { id?: string } | undefined;
  await container.battles.setMessage(userId, { messageId: sent?.id ?? null });
  scheduleStillSwap(userId, started.payload, (still) => respond(still));
  return true;
}

/** A EXP guardada da raid: a tela do fim da batalha, com os níveis e os golpes novos de quem lutou. */
async function raidReward(session: Session, interaction: ComponentInteraction, raidId: string | undefined): Promise<void> {
  const { container, userId, state } = session;
  if (state.script || state.frames.length || state.journey) return present(session, interaction);
  await raidsReady(container);
  const claim = raidClaims(userId).find((entry) => entry.raidId === raidId);
  if (!claim) return present(session, interaction, { notice: "🔥 Essa EXP já foi recebida." });
  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
  // o save já sabe da batalha quando o fim dela for gravado (o Continuar e a evolução dependem disso)
  state.battle = { kind: "wild", early: false, species: claim.pokemon.species };
  state.battleResult = undefined;
  await saveSession(session);
  const given = await startRaidReward(container, userId, claim, { guildId: interaction.guildId ?? "", channelId: interaction.channelId, field: fieldOf(session), location: currentMapsec(session.host.world, state.map) });
  if ("error" in given) {
    state.battle = undefined;
    return present(session, interaction, { notice: "🔥 " + given.error });
  }
  const sent = await interaction.editReply({ ...given.payload, attachments: [] });
  if (await container.battles.get(userId)) await container.battles.setMessage(userId, { messageId: sent.id });
}

/** trainerbattle_* do script: o rival (ou treinador) na mesma mensagem. */
async function startTrainer(session: Session, interaction: { channelId: string; guildId: string | null }, respond: Respond): Promise<string | undefined> {
  const { container, userId, state } = session;
  const pause = state.script?.pause;
  if (pause?.kind !== "battle") return undefined;
  if (pause.ereader || pause.secretBase) return startSpecial(session, interaction, respond);
  if (pause.tower) return startTower(session, interaction, respond);
  const cat = await trainerCatalog();
  const trainer = cat.trainer(gameOf(userId), pause.trainer);
  if (!trainer) {
    container.logger?.warn("Treinador da campanha não encontrado: " + pause.trainer);
    await kept(session, () => resumeScript(session.host));
    return undefined;
  }
  // no Emerald, o segundo treinador que viu o jogador e o Steven do Centro Espacial, com os Pokémon escolhidos
  const trainer2 = pause.trainer2 ? cat.trainer(gameOf(userId), pause.trainer2) : undefined;
  const partner = pause.partner ? { partner: stevenPartner(container), members: halfPartyOf(state) } : {};
  const started = await startNpcBattle(container, { userId, playerName: session.playerName, guildId: interaction.guildId ?? "", channelId: interaction.channelId, versionGroup: gameOf(userId), trainer, ...(trainer2 ? { trainer2 } : {}), ...partner, early: pause.early, battleStyle: state.options?.battleStyle ?? "shift", field: fieldOf(session), location: currentMapsec(session.host.world, state.map), ...seedOf(session) });
  if ("error" in started) return started.error;
  state.battle = { kind: "trainer", early: pause.early };
  if (state.region) countBattle(session.host, "TRAINER");
  state.battleResult = undefined;
  await saveSession(session);
  const { view, npc } = currentBattleView(container, started.row);
  const payload = await battleCard(container, userId, view, started.row.log, await cardOptions(container, userId, started.row.state, view, npc));
  const sent = (await respond(payload)) as { id?: string } | undefined;
  await container.battles.setMessage(userId, { messageId: sent?.id ?? null });
  scheduleStillSwap(userId, payload, (still) => respond(still));
  return undefined;
}

/** StartSpecialBattle e DoSpecialTrainerBattle: o treinador do e-Reader de Seven Island contra os 3 que o jogador escolheu, e o dono da Secret Base. */
async function startSpecial(session: Session, interaction: { channelId: string; guildId: string | null }, respond: Respond): Promise<string | undefined> {
  const { container, userId, state } = session;
  const visitor = visitingTrainerOf(state);
  const common = { userId, playerName: session.playerName, guildId: interaction.guildId ?? "", channelId: interaction.channelId, battleStyle: state.options?.battleStyle ?? "shift", ...seedOf(session) };
  const pause = state.script?.pause;
  const owner = pause?.kind === "battle" && pause.secretBase ? secretBaseOwner(session.host) : undefined;
  const started = owner
    ? await startSecretBaseBattle(container, { ...common, ...owner, field: battleField(session.host.world, state), location: currentMapsec(session.host.world, state.map) })
    : visitor
      ? await startEReaderBattle(container, { ...common, visitor, partyIds: halfPartyOf(state) })
      : { error: "O treinador visitante já foi embora." };
  if ("error" in started) {
    // sem batalha: conta como empate e o script segue (a velha comenta e o jogador sobe)
    state.vars.SLIDEDEX_BATTLE_OUTCOME = 3;
    await kept(session, () => resumeScript(session.host));
    return started.error;
  }
  state.battle = { kind: "trainer", early: false };
  state.battleResult = undefined;
  await saveSession(session);
  const { view, npc } = currentBattleView(container, started.row);
  const payload = await battleCard(container, userId, view, started.row.log, await cardOptions(container, userId, started.row.state, view, npc));
  const sent = (await respond(payload)) as { id?: string } | undefined;
  await container.battles.setMessage(userId, { messageId: sent?.id ?? null });
  scheduleStillSwap(userId, payload, (still) => respond(still));
  return undefined;
}

/** ttower_dobattle: a equipe do andar no nível mais alto da equipe (GetPartyMaxLevel, sem contar ovos). */
async function startTower(session: Session, interaction: { channelId: string; guildId: string | null }, respond: Respond): Promise<string | undefined> {
  const { container, userId, state } = session;
  const pause = state.script?.pause;
  const frontier = pause?.kind === "battle" ? pause.frontier : undefined;
  const hill = pause?.kind === "battle" ? pause.hill : undefined;
  const levels = (await container.game.party(userId)).filter((member) => !member.data.isEgg).map((member) => member.data.level);
  const battle = frontier || hill ? undefined : towerBattle(state, Math.max(0, ...levels));
  if (!battle && !frontier && !hill) {
    container.logger?.warn("Trainer Tower: andar sem treinadores em " + state.map);
    await kept(session, () => resumeScript(session.host));
    return undefined;
  }
  const place = { userId, playerName: session.playerName, guildId: interaction.guildId ?? "", channelId: interaction.channelId, ...seedOf(session) };
  const started = frontier
    ? await startFrontierBattle(container, { ...place, battle: frontier, team: state.frontier?.team ?? [], ...(frontier.facility === "pyramid" ? pyramidBattle(state) : {}) })
    : hill
      ? await startHillBattle(container, { ...place, battle: hill, battleStyle: state.options?.battleStyle ?? "shift", field: fieldOf(session), location: currentMapsec(session.host.world, state.map) })
      : await startTowerBattle(container, { ...place, battle: battle!, battleStyle: state.options?.battleStyle ?? "shift" });
  if ("error" in started) return started.error;
  state.battle = { kind: "trainer", early: false };
  if (hill) countBattle(session.host, "TRAINER");
  state.battleResult = undefined;
  await saveSession(session);
  const { view, npc } = currentBattleView(container, started.row);
  const payload = await battleCard(container, userId, view, started.row.log, await cardOptions(container, userId, started.row.state, view, npc));
  const sent = (await respond(payload)) as { id?: string } | undefined;
  await container.battles.setMessage(userId, { messageId: sent?.id ?? null });
  scheduleStillSwap(userId, payload, (still) => respond(still));
  return undefined;
}

function nicknameModal(userId: string): ModalBuilder {
  const input = new TextInputBuilder().setCustomId("name").setLabel("Apelido (até 10 letras)").setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(10).setRequired(true);
  return new ModalBuilder().setCustomId(customId(PREFIX, userId, "nickset")).setTitle("Apelido").addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

/** ShowEasyChatScreen: as 4 palavras do perfil, cada uma num campo (até 12 letras, como as do Easy Chat). */
function easyChatModal(userId: string, words: string[]): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(customId(PREFIX, userId, "ecset")).setTitle("Perfil");
  ["1ª palavra", "2ª palavra", "3ª palavra", "4ª palavra"].forEach((label, index) => {
    const input = new TextInputBuilder().setCustomId("w" + index).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(12).setRequired(index === 0).setValue(words[index] ?? "");
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  });
  return modal;
}

/**
 * Depois do script andar: se não há mais texto e ele espera uma batalha, ela começa;
 * se espera um apelido, abre a janela. Senão mostra a tela do jogo.
 */
async function present(session: Session, interaction: ComponentInteraction | ModalSubmitInteraction, options: ScreenOptions = {}): Promise<void> {
  const pause = session.state.script?.pause;
  const idle = !session.state.frames.length;
  if (idle && pause?.kind === "nickname" && !pause.ask && !interaction.isModalSubmit() && !interaction.deferred && !interaction.replied) {
    await saveSession(session);
    await interaction.showModal(nicknameModal(session.userId));
    return;
  }
  if (!interaction.deferred && !interaction.replied) {
    // o que a ação já mudou na mochila, no dinheiro e na equipe está no banco: o save vai antes de falar com o Discord,
    // que pode recusar o clique (vencido) ou demorar
    await saveSession(session);
    await interaction.deferUpdate();
  }
  const respond: Respond = (payload) => interaction.editReply({ ...payload, attachments: [] });
  if (idle && pause?.kind === "battle") {
    const error = await startTrainer(session, { channelId: interaction.channelId!, guildId: interaction.guildId }, respond);
    if (!error && session.state.battle) return;
    if (error) options = { ...options, notice: "⚠️ " + error };
  }
  // dowildbattle (Snorlax, pedra quebrada com Rock Smash): a batalha selvagem começa e o script espera o fim
  if (idle && pause?.kind === "wild" && (await startWild(session, { channelId: interaction.channelId!, guildId: interaction.guildId }, pause, respond))) return;
  // o cabo do Cable Club: ligar quando todos escolheram o mesmo, começar quando todos sentaram, sair todos juntos
  const posts = await cableTick(session, interaction);
  await saveSession(session);
  await respond(await buildScreen(session, options));
  const still = session.still;
  if (still) scheduleSwap(() => respond(still.payload).catch(() => undefined), still.delayMs);
  for (const post of posts) await post(interaction).catch((error: unknown) => session.container.logger?.warn("Cable Club: aviso no canal falhou", error));
}

/** A tela do destino começa a ser montada antes da hora, para trocar bem quando o "chega em" zera. */
const ARRIVAL_LEAD_MS = 1500;
/** Tempo médio para o Discord mostrar a edição. */
const EDIT_LATENCY_MS = 250;

function scheduleArrival(session: Session, interaction: ComponentInteraction, until: number): void {
  const { container, userId, playerName } = session;
  setTimeout(() => {
    void withCampaignLock(userId, async () => {
      const fresh = await openSession(container, userId, playerName, interaction.guildId, interaction.guild);
      if ("error" in fresh || !fresh.state.travel || fresh.state.travel.until !== until) return;
      // a tela da caminhada já tem a ampulheta: a chegada só troca pela tela do destino, na hora marcada
      const arrived = await kept(fresh, () => finishTravel(fresh));
      const respond: Respond = async (payload) => {
        const wait = until - EDIT_LATENCY_MS - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        return interaction.editReply({ ...payload, attachments: [] });
      };
      if (arrived.encounter && (await startWild(fresh, { channelId: interaction.channelId, guildId: interaction.guildId }, arrived.encounter, respond))) return;
      const pause = fresh.state.script?.pause;
      if (!fresh.state.frames.length && pause?.kind === "battle") {
        const error = await startTrainer(fresh, { channelId: interaction.channelId, guildId: interaction.guildId }, respond);
        if (!error && fresh.state.battle) return;
      }
      const posts = await cableTick(fresh, interaction);
      await saveSession(fresh);
      for (const post of posts) await post(interaction).catch(() => undefined);
      await respond(await buildScreen(fresh, { ...(arrived.notice ? { notice: arrived.notice } : {}), ...(arrived.meet ? { meet: arrived.meet } : {}) }));
    }).catch((error: unknown) => container.logger?.warn("Falha ao terminar a caminhada", error));
  }, Math.max(0, until - ARRIVAL_LEAD_MS - Date.now()));
}

/** Menu de campo: VS Seeker, Itemfinder, Escape Rope e os golpes de campo da equipe (Flash, Dig, Fly...). */
async function handleField(session: Session, interaction: StringSelectMenuInteraction): Promise<void> {
  const key = interaction.values[0] ?? "";
  // Pokémon e Mochila abrem numa mensagem só sua, e a tela do jogo fica como está
  if (key === "f:party" || key === "f:bag") {
    const { container, userId } = session;
    const payload = key === "f:bag" ? await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", "items") : await partyCard(container, userId, interaction.user.username, interaction.guildId);
    await interaction.reply(ephemeral(payload));
    return;
  }
  if (key === "f:help") {
    // a AJUDA do contexto da tela (SetHelpContextForMap) numa mensagem só sua; a primeira vez abre com a saudação
    const { state } = session;
    const greeting = !hasFlag(state, "FLAG_SYS_SAW_HELP_SYSTEM_INTRO");
    if (greeting) {
      state.flags.push("FLAG_SYS_SAW_HELP_SYSTEM_INTRO");
      await saveSession(session);
    }
    await interaction.reply(ephemeral(await helpCard(session.container, session.userId, session.playerName, { context: screenHelpContext(state, session.host.world), greeting })));
    return;
  }
  void busyOf(interaction)?.now();
  session.host.abilities = await fieldAbilities(session);
  if (key === "f:travel") return present(session, interaction, { notice: SITE_TRAVEL });
  if (key === "f:options") return present(session, interaction, { settings: true });
  if (key === "f:mgift") return openMysteryGift(session, interaction);
  if (key === "f:" + VS_SEEKER_KEY) {
    if (!((await session.container.bag.get(session.userId))[VS_SEEKER_ITEM] ?? 0)) return present(session, interaction, { notice: "Você não tem o VS Seeker." });
    session.state.frames.push(snapshot(session.host, vsSeekerText(useVsSeeker(session.host, rngOf(session)))));
    await saveSession(session);
    return present(session, interaction);
  }
  // SetUsedFieldMoveQuestLogEvent: o golpe é gravado ao ser escolhido, antes do efeito (o Fly, ao escolher o destino)
  const move = key.slice(2) as FieldMove;
  if (QUEST_LOG_FIELD_MOVES.has(move)) await noteQuestLogFieldMove(session, move);
  const used = await kept(session, () => useFieldAction(session.host, key, rngOf(session)));
  if (used.fly) return present(session, interaction, { fly: {} });
  if (used.encounter) {
    await interaction.deferUpdate();
    if (await startWild(session, interaction, used.encounter, (payload) => interaction.editReply({ ...payload, attachments: [] }))) return;
  }
  return present(session, interaction, used.notice ? { notice: used.notice } : {});
}

async function handleGo(session: Session, interaction: ComponentInteraction, key: string | undefined): Promise<void> {
  // ir para outro lugar sempre troca a imagem: a ampulheta aparece na hora (a tela nova espera ela entrar)
  void busyOf(interaction)?.now();
  delete session.state.session.passage;
  const route = (await visibleRoutes(session)).find((entry) => entry.destination.key === key) ?? null;
  const destination = route?.destination;
  if (!destination || !route) {
    await present(session, interaction, { notice: "Esse destino não está mais no menu (a tela mudou). Escolha de novo em **Para onde ir? O que fazer?**." });
    return;
  }
  if (destination.soon && route.steps === 0) {
    await present(session, interaction, { notice: "🚧 Essa área chega em breve!" });
    return;
  }
  await walkRoute(session, interaction, stopAtLight(session.host, route));
}

/** A rodada no mato: vai e volta entre dois blocos com encontro por até 30 segundos de caminhada. */
async function handleGrass(session: Session, interaction: ComponentInteraction): Promise<void> {
  void busyOf(interaction)?.now();
  delete session.state.session.passage;
  session.host.abilities = await fieldAbilities(session);
  const map = session.host.world.maps[session.state.map]!;
  const route = grassRoute(session.host, Math.max(1, Math.floor(GRASS_SEARCH_MS / stepMs(map, session.state))));
  if (!route) return present(session, interaction, { notice: "Não tem mato (nem onde aparecer Pokémon) do seu lado." });
  await walkRoute(session, interaction, route, true);
}

/** O texto da viagem: "Indo até **Mamãe**", ou com o verbo do destino ("Indo **descer a escada**", "Indo **usar o PC**"). */
export function goingTo(label: string): string {
  const place = label.replace(/^(Falar com |Ver: |Entrar pelos fundos: |Entrar: |Sair pelos fundos para |Subir para |Descer para |Teleporte para |Ir para |Sair para )/, "");
  if (place === label && /^(Subir|Descer|Sair|Entrar|Pular|Empurrar|Voltar|Sentar|Pescar|Usar) /.test(label)) return "Indo **" + label[0]!.toLowerCase() + label.slice(1) + "**";
  return "Indo até **" + place + "**";
}

async function walkRoute(session: Session, interaction: ComponentInteraction, route: Route, search = false): Promise<void> {
  const destination = route.destination;
  const scene = snapshot(session.host, "");
  const field = await fieldParty(session);
  const walked = walk(session.host, route, rngOf(session), field);
  await saveFieldParty(session, field, rngOf(session));
  const map = session.host.world.maps[session.state.map]!;
  if (walked.steps === 0) {
    const result = await kept(session, () => arrive(session.host, walked.arrival));
    // pescando dali mesmo: o Pokémon fisgado vem na hora (depois da fala de que fisgou)
    if (result.encounter) {
      session.state.frames = [];
      await interaction.deferUpdate();
      if (await startWild(session, interaction, result.encounter, (payload) => interaction.editReply({ ...payload, attachments: [] }))) return;
    }
    const meet = meetTarget(walked.arrival);
    await present(session, interaction, result.closed ? { notice: result.closed } : result.soon ? { notice: "🚧 **" + result.soon + "** chega em breve!" } : meet ? { meet } : {});
    return;
  }
  const delay = search ? Math.min(walked.steps * stepMs(map, session.state), GRASS_SEARCH_MS) : travelMs(walked.steps, map, session.state);
  const { map: _map, text: _text, ...rest } = scene;
  // o "chega em" do Discord conta em segundos inteiros: a chegada cai num segundo cheio para bater com ele
  const until = Math.ceil((Date.now() + delay) / 1000) * 1000;
  session.state.travel = { until, ...(search ? { search: true, steps: walked.steps } : {}), label: search ? "Procurando Pokémon" : destination.key.startsWith("e:") ? walked.label.replace(/^Andar/, "Andando") : goingTo(walked.label), arrival: walked.arrival, scene: { map: scene.map, ...rest } };
  await saveSession(session);
  await interaction.update({ ...(await buildScreen(session)), attachments: [] });
  scheduleArrival(session, interaction, until);
}

/** As viagens começam só pelo site: o aviso para os botões e menus antigos de Viajar que ainda estejam em alguma tela. */
export const SITE_TRAVEL = "🧭 As viagens agora são só pelo site: no mapa, clique num lugar e escolha **Viajar até aqui** (o botão **Viajar pelo site** abre o mapa). Os avisos da viagem chegam aqui no seu tópico de jogo.";

/** Continuar a viagem parada (com ou sem Repel). Começar uma viagem nova é só pelo site. */
async function journeyStart(session: Session, interaction: ComponentInteraction, action: string, key: string | undefined): Promise<void> {
  if (action === "jgo" || key) return present(session, interaction, { notice: SITE_TRAVEL });
  void busyOf(interaction)?.now();
  const where = { channelId: interaction.channelId, guildId: interaction.guildId };
  const repel = action === "jrepel" && interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
  if (action === "jrepel" && !repel) return present(session, interaction);
  const error = await continueJourney(session, where, repel);
  if (error) return present(session, interaction, { notice: "⚠️ " + error });
  return present(session, interaction);
}

/** A fila de destinos da viagem: pôr uma cidade no fim (jnext) ou limpar (jqclear). */
function queueAction(session: Session, interaction: ComponentInteraction, action: string): Promise<void> {
  if (action === "jqclear") {
    clearJourneyQueue(session);
    return present(session, interaction, { notice: "🧹 Fila de destinos limpa: a viagem acaba em **" + (session.state.journey?.label ?? "") + "**." });
  }
  const key = interaction.isStringSelectMenu() ? (interaction.values[0] ?? "") : "";
  const error = queueJourney(session, key);
  const queue = session.state.journey?.next ?? [];
  return present(session, interaction, { notice: error ? "⚠️ " + error : "➡️ **" + (queue.at(-1)?.label ?? "") + "** entrou na fila: ao chegar, a viagem segue sozinha para lá." });
}

/** Viajando: só dá para usar Repel, mexer na fila, cancelar e atualizar a tela (andar e o resto ficam para quando ela parar). */
async function travelingAction(session: Session, interaction: ComponentInteraction, action: string | undefined): Promise<void> {
  const { state } = session;
  if (action === "jnext" || action === "jqclear") return queueAction(session, interaction, action);
  if (action === "jcancel") {
    const label = state.journey?.label;
    cancelJourney(session);
    return present(session, interaction, { notice: "🧭 Viagem até **" + label + "** cancelada. Você ficou em **" + mapLabel(state.map) + "**." });
  }
  if (action === "jrepel" && interaction.isStringSelectMenu()) {
    const item = interaction.values[0] ?? "";
    const error = await journeyRepel(session, item);
    const name = session.container.gameData.item(item)?.displayName ?? item;
    return present(session, interaction, { notice: error ? "⚠️ " + error : "🧴 **" + name + "** vale até o fim da viagem: quando o efeito acabar, outro é usado sozinho." });
  }
  const moving = ["go", "walk", "grass", "field", "fly", "flygo", "pass", "sight", "jgo", "jcont", "jmenu", "jpick", "jquick"].includes(action ?? "");
  return present(session, interaction, moving ? { notice: "🧭 Você está viajando. Para andar por conta própria, cancele a viagem." } : {});
}

async function handleAfterBattle(session: Session, interaction: ComponentInteraction, before?: string): Promise<void> {
  const { state, container, userId } = session;
  await expireIfIdle(container, userId);
  if (await container.battles.get(userId)) {
    await interaction.reply(ephemeral(errorNotice("A batalha ainda não acabou.")));
    return;
  }
  // TryEvolvePokemon: quem subiu de nível numa vitória evolui antes de voltar para o mapa
  const evolution = await nextBattleEvolution(container, userId, currentHour());
  if (evolution) {
    if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
    await interaction.editReply({ ...(await startBattleEvolution(container, userId, evolution.owned, evolution.evolution)), attachments: [] });
    return;
  }
  await kept(session, () => settleBattle(session));
  const resumed = await resumeJourney(session, interaction);
  const notice = [before, resumed].filter(Boolean).join("\n");
  await present(session, interaction, notice ? { notice } : {});
}

/**
 * Depois da batalha contra o selvagem da parada, a viagem continua sozinha (se nada mais estiver acontecendo: apelido,
 * cena, desmaio). Devolve o aviso.
 */
async function resumeJourney(session: Session, interaction: ComponentInteraction): Promise<string | undefined> {
  const { state } = session;
  const journey = state.journey;
  if (!journey?.resume) return undefined;
  delete journey.resume;
  if (journey.until !== undefined || state.script || state.frames.length || state.travel || state.battle) return undefined;
  const error = await continueJourney(session, { channelId: interaction.channelId, guildId: interaction.guildId });
  return error ? "⚠️ " + error : "🧭 A viagem até **" + journey.label + "** continuou sozinha. Para ficar aqui, é só cancelar.";
}

/**
 * Fugir direto da parada: a batalha começa e a fuga é tentada na hora, com a chance do jogo. Deu certo, a viagem segue
 * sem passar pela tela da batalha; não deu, a batalha aparece com o que o selvagem fez.
 */
async function quickFlee(session: Session, interaction: ComponentInteraction): Promise<void> {
  const { container, userId } = session;
  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
  void busyOf(interaction)?.now();
  const arrived = await kept(session, () => finishTravel(session));
  if (!arrived.encounter || !(await startWild(session, interaction, arrived.encounter, async () => undefined))) return present(session, interaction, arrived.notice ? { notice: arrived.notice } : {});
  const payload = await withBattleLock(userId, () => battleAction(container, userId, { kind: "run" }));
  const row = await container.battles.get(userId);
  if (row && payload) {
    const sent = await interaction.editReply({ ...payload, attachments: [] });
    await container.battles.setMessage(userId, { messageId: sent.id });
    scheduleStillSwap(userId, payload, (still) => interaction.editReply(still));
    return;
  }
  // a batalha acabou (fugiu, ou o selvagem derrubou a equipe): volta como no Continuar do fim da batalha
  const fresh = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
  if ("error" in fresh) return;
  const name = container.gameData.species(arrived.encounter.species)?.displayName ?? "Pokémon";
  const fled = fresh.state.battleResult?.outcome === 4;
  return handleAfterBattle(fresh, interaction, fled ? "🏃 Fugiu do " + monMention(container, arrived.encounter.species, name) + " selvagem sem problemas!" : undefined);
}

/** Fim da batalha: desmaio, o script do treinador continua e o Pokémon capturado pode ganhar apelido (como no jogo). */
async function settleBattle(session: Session): Promise<void> {
  const { state } = session;
  const result = state.battleResult;
  const battle = state.battle;
  state.battle = undefined;
  state.battleResult = undefined;
  if (result?.outcome !== undefined) state.vars.SLIDEDEX_BATTLE_OUTCOME = result.outcome;
  if (result) countBattleStats(state, result);
  if (state.region && result?.report) televiseBattle(session.host, result.report, result.outcome ?? 0, result.caught);
  if (result?.team && state.frontier) state.frontier.team = result.team;
  if (result?.lastSpecies && state.frontier) state.frontier.lastSpecies = result.lastSpecies;
  if (inBattlePyramid(state.map)) for (const [item, quantity] of Object.entries(result?.used ?? {})) removePyramidItem(state, item, quantity);
  if (result?.lastMoves && state.frontier?.dome) state.frontier.dome.lastMoves = result.lastMoves;
  await noteQuestLogBattle(session, battle, result);
  if (battle?.roamer && result?.outcome !== undefined) roamerAfterBattle(state, result.outcome, result.foe, rngOf(session));
  if (result?.safariBalls !== undefined) state.vars.SLIDEDEX_SAFARI_BALLS = result.safariBalls;
  if (result?.pokeblocks) state.pokeblocks = result.pokeblocks;
  // B_OUTCOME_NO_SAFARI_BALLS: a última Safari Ball errou e o jogo Safari acaba na hora
  if (result?.outcome === 8) await safariOutOfBallsMidBattle(session.host);
  else if (result?.blackout) {
    await whiteOut(session.host);
    // apagou no meio da viagem: ela acaba (o jogador acorda no Centro Pokémon)
    cancelJourney(session);
  }
  else if (battle?.kind === "trainer" && state.script?.pause?.kind === "battle") await resumeScript(session.host);
  else if (battle?.kind === "wild" && state.script?.pause?.kind === "wild") await resumeScript(session.host);
  else if (battle?.kind === "wild" && state.frontier?.team) await returnToField(session.host);
  if (result?.caught !== undefined && !state.script) state.script = { stack: [], pause: { kind: "nickname", pokemonId: result.caught, ask: true } };
}

async function handle(interaction: ComponentInteraction, args: string[], container: Container): Promise<void> {
  const [userId, action, ...rest] = args;
  if (!userId || interaction.user.id !== userId) {
    await interaction.reply(ephemeral(errorNotice("Esse jogo não é seu. Use `" + container.config.discord.prefix + "jogar` para abrir o seu.")));
    return;
  }
  if (action === "buyask" || action === "sellask") {
    // digitar a quantidade no Poké Mart (como a hora do relógio no cadastro): a janela abre na hora, o limite de
    // verdade é conferido quando ela volta
    const item = container.gameData.item(rest[0] ?? "");
    if (!item) return;
    await interaction.showModal(quantityModal(userId, action === "buyask" ? "buy" : "sell", item.name, Math.max(1, Math.trunc(Number(rest[1])) || MART_MAX), item.displayName));
    return;
  }
  await withCampaignLock(userId, async () => {
    const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
    if ("error" in opened) {
      await interaction.reply(ephemeral(errorNotice(opened.error)));
      return;
    }
    const session = opened;
    const { state } = session;
    noteQuestLogActivity(state);
    if (action === "after") return handleAfterBattle(session, interaction);
    if (state.battle) {
      if (await container.battles.get(userId)) {
        await interaction.reply(ephemeral(errorNotice("Você está numa batalha. Use `" + container.config.discord.prefix + "batalha` para voltar a ela.")));
        return;
      }
      return handleAfterBattle(session, interaction);
    }
    markJourneySeen(state);
    // o Atualizar do .viagem: a tela do trajeto de novo, com a viagem andada até agora
    if (action === "vstat") {
      await interaction.deferUpdate();
      const stopped = state.journey?.until !== undefined ? await catchUpJourney(session) : undefined;
      await saveSession(session);
      await interaction.editReply({ ...(await journeyStatus(session, stopped?.notice)), attachments: [] });
      return;
    }
    if (state.journey?.until !== undefined) {
      // a viagem anda até agora antes de qualquer coisa (a parada pode ter acabado de acontecer)
      const stopped = await catchUpJourney(session);
      if (stopped) return present(session, interaction, stopped.notice ? { notice: stopped.notice } : {});
      if (state.journey?.until !== undefined) return travelingAction(session, interaction, action);
    }
    if (state.travel) {
      if (Date.now() < state.travel.until) {
        await interaction.reply(ephemeral(errorNotice("Você ainda está andando. Espere chegar!")));
        return;
      }
      if (action === "hflee" && state.travel.hold && state.travel.arrival.kind === "encounter" && state.journey) return quickFlee(session, interaction);
      const arrived = await kept(session, () => finishTravel(session));
      if (arrived.encounter) {
        await interaction.deferUpdate();
        if (await startWild(session, interaction, arrived.encounter, (payload) => interaction.editReply({ ...payload, attachments: [] }))) return;
      }
      return present(session, interaction, arrived.notice ? { notice: arrived.notice } : {});
    }
    switch (action) {
      case "go":
        if (!interaction.isStringSelectMenu() || state.script || state.frames.length) return present(session, interaction);
        return handleGo(session, interaction, interaction.values[0]);
      case "grass":
        if (state.script || state.frames.length) return present(session, interaction);
        return handleGrass(session, interaction);
      case "sight": {
        // o Pokémon do servidor (aparição): uma batalha por vez, com o HP de como a última acabou
        if (state.script || state.frames.length) return present(session, interaction);
        const claimed = claimSighting(interaction.guildId, userId, state.map);
        if ("error" in claimed) return present(session, interaction, { notice: "🌟 " + claimed.error });
        const { sighting } = claimed;
        await interaction.deferUpdate();
        if (await startWild(session, interaction, { species: sighting.pokemon.species, level: sighting.pokemon.level, sighting }, (payload) => interaction.editReply({ ...payload, attachments: [] }))) return;
        releaseSighting(sighting.id, userId);
        return present(session, interaction, { notice: "🌟 Ninguém da sua equipe está em condição de lutar. Cure os Pokémon antes de enfrentar." });
      }
      case "raid": {
        // o chefe do servidor: todo mundo que está no lugar batalha ao mesmo tempo, cada um na sua batalha
        if (state.script || state.frames.length || state.journey) return present(session, interaction);
        await raidsReady(container);
        const entered = enterRaid(interaction.guildId, userId, state.map);
        if ("error" in entered) return present(session, interaction, { notice: "🔥 " + entered.error });
        const { raid } = entered;
        try {
          if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
          if (await startWild(session, interaction, { species: raid.pokemon.species, level: raid.pokemon.level, raid }, (payload) => interaction.editReply({ ...payload, attachments: [] }))) return raidChanged(raid);
        } catch (error) {
          if (!(await container.battles.get(userId))) entered.undo();
          throw error;
        }
        entered.undo();
        return present(session, interaction, { notice: "🔥 Ninguém da sua equipe está em condição de lutar. Cure os Pokémon antes de entrar." });
      }
      case "raidxp":
        return raidReward(session, interaction, rest[0]);
      case "walk":
        // as setas: andar meia tela para um lado (o mesmo destino "e:" do menu)
        if (state.script || state.frames.length) return present(session, interaction);
        return handleGo(session, interaction, "e:" + (rest[0] ?? ""));
      case "field":
        if (!interaction.isStringSelectMenu() || state.script || state.frames.length) return present(session, interaction);
        return handleField(session, interaction);
      // o select leva o cursor do mapa até a cidade; o botão voa
      case "fly":
        if (!interaction.isStringSelectMenu() || state.script || state.frames.length) return present(session, interaction);
        return present(session, interaction, { fly: { to: interaction.values[0] } });
      case "flygo": {
        if (state.script || state.frames.length) return present(session, interaction);
        void busyOf(interaction)?.now();
        const target = rest[0] ?? "";
        session.host.abilities = await fieldAbilities(session);
        const flight = session.host.world.healLocations.find((entry) => entry.id === target);
        if (flight && session.host.abilities.moves.fly) await noteQuestLogFieldMove(session, "fly", flight.map);
        const error = await flyTo(session.host, target);
        return present(session, interaction, error ? { notice: error } : {});
      }
      case "stay":
        return present(session, interaction);
      // o menu Viajar de antes (as viagens começam só pelo site agora)
      case "jmenu":
      case "jpick":
      case "jdodge":
      case "jquick":
      case "jfly":
        return present(session, interaction, { notice: SITE_TRAVEL });
      case "opt": {
        if (rest[0] === "notify") {
          // onde chegam os avisos do jogo (o select das Opções)
          const picked = interaction.isStringSelectMenu() ? interaction.values[0] : rest[1];
          const mode: NotifyMode = picked === "dm" || picked === "off" ? picked : "thread";
          state.options = { ...state.options, notify: mode };
          const notices: Record<NotifyMode, string> = {
            thread: "🧵 Avisos do jogo **no seu tópico**: as paradas da viagem, os lembretes e o cabo ligado chegam lá marcando você (enquanto você joga, a tela só se atualiza).",
            dm: "📩 Avisos do jogo **por mensagem direta**: a tela chega no tópico sem marcar e o aviso vai na sua DM (libere as mensagens diretas do servidor).",
            off: "🔕 Avisos do jogo **desligados**: a tela chega no tópico sem marcar ninguém.",
          };
          return present(session, interaction, { settings: true, notice: notices[mode] });
        }
        if (rest[0] === "repel") {
          const on = !state.options?.autoRepel;
          state.options = { ...state.options, autoRepel: on };
          return present(session, interaction, { settings: true, notice: on ? "🧴 Repel automático **ligado**: quando o efeito acabar, outro igual ao último é usado sozinho, enquanto tiver na mochila." : "🧴 Repel automático **desligado**." });
        }
        if (rest[0] === "scene") {
          // OPTION: BATTLE SCENE ON/OFF (vale a partir do próximo turno)
          const off = !state.options?.battleSceneOff;
          state.options = { ...state.options, battleSceneOff: off };
          return present(session, interaction, { settings: 0, notice: off ? "🎬 Cena de batalha **desligada**: os turnos vêm sem as animações dos golpes e dos status, como no jogo." : "🎬 Cena de batalha **ligada**: os golpes voltam a ser animados." });
        }
        if (rest[0] === "dodge") {
          const on = !state.options?.dodgeTrainers;
          state.options = { ...state.options, dodgeTrainers: on };
          if (state.journey) await refreshJourney(session);
          return present(session, interaction, { settings: true, notice: on ? "🙈 Evitar treinadores **ligado**: a viagem desvia da visão dos treinadores que você ainda não enfrentou e só passa na frente quando não há outro caminho." : "🙈 Evitar treinadores **desligado**: a viagem vai pelo caminho mais rápido." });
        }
        if (rest[0] === "frame") {
          // OPTION: FRAME, a moldura das janelas (só Hoenn tem o select)
          const picked = Number(interaction.isStringSelectMenu() ? interaction.values[0] : rest[1]);
          if (picked >= 1 && picked <= WINDOW_FRAMES) state.options = { ...state.options, windowFrame: picked };
          return present(session, interaction, { settings: 2 });
        }
        // OPTION: o estilo de batalha (vale nas próximas batalhas contra treinador)
        const style = rest[0] === "set" ? "set" : "shift";
        state.options = { ...state.options, battleStyle: style };
        return present(session, interaction, { settings: 1, notice: style === "set" ? "📌 Estilo de batalha: **FIXO (Set)**. O jogo não pergunta mais se você quer trocar quando o treinador manda o próximo Pokémon." : "🔄 Estilo de batalha: **TROCAR (Shift)**. O jogo pergunta se você quer trocar quando o treinador manda o próximo Pokémon." });
      }
      case "jgo":
      case "jrepel":
      case "jcont":
        if (state.script || state.frames.length) return present(session, interaction);
        // a chave do lugar tem ":" ("h:PALLET_TOWN") e o customId é separado por ":": junta de volta
        return journeyStart(session, interaction, action, rest.length ? rest.join(":") : undefined);
      case "jnext":
      case "jqclear":
        if (!state.journey) return present(session, interaction);
        return queueAction(session, interaction, action);
      case "jcancel": {
        const label = state.journey?.label;
        cancelJourney(session);
        return present(session, interaction, label ? { notice: "🧭 Viagem até **" + label + "** cancelada. Você ficou em **" + mapLabel(state.map) + "**." } : {});
      }
      case "pass": {
        // "Sim" na pergunta da passagem: atravessa pelo destino do menu (a porta, escada ou saída bem à frente)
        const passage = state.session.passage;
        if (!passage || passage.x !== state.player.x || passage.y !== state.player.y || state.script || state.frames.length) return present(session, interaction);
        return handleGo(session, interaction, passage.key);
      }
      case "nopass":
        delete state.session.passage;
        return present(session, interaction);
      case "next": {
        const [countText, totalText] = rest;
        if (Number(totalText) === state.frames.length) state.frames.splice(0, Math.min(Number(countText) || frameGroup(state.frames), state.frames.length));
        if (!state.frames.length && state.script && !state.script.pause) await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      }
      case "chc":
        if (state.script?.pause?.kind !== "choice") return present(session, interaction);
        return present(session, interaction, { choice: Number(rest[0]) || 0 });
      case "link": {
        // TryTradeLinkup / TryBattleLinkup: com quem ligar o cabo (cableClub.ts); quem foi chamado é avisado no canal
        const pause = state.script?.pause;
        if (pause?.kind !== "link" || !interaction.isUserSelectMenu()) return present(session, interaction);
        const chosen = await cableSelect(session, interaction, pause);
        await present(session, interaction, chosen.notice ? { notice: chosen.notice } : {});
        for (const post of chosen.posts) await post(interaction).catch((error: unknown) => container.logger?.warn("Aviso do Cable Club falhou", error));
        return;
      }
      case "mgsel": {
        // os minijogos sem fio: a sala com os treinadores escolhidos abre no canal e o script termina com a atendente
        const pause = state.script?.pause;
        if (pause?.kind !== "minigame" || !interaction.isUserSelectMenu()) return present(session, interaction);
        const picked = [...interaction.users.values()];
        if (picked.some((user) => user.bot || user.id === userId)) return present(session, interaction, { notice: "⚠️ Escolha outros treinadores (nem você, nem bots)." });
        const contest = pause.game === "contest" ? { category: pause.category, ...(pause.full ? { full: true as const } : {}) } : {};
        const players: RoomInput["players"] = [{ userId, name: session.playerName, ...(pause.game === "contest" && pause.pokemonId !== undefined ? { pokemonId: pause.pokemonId } : {}) }];
        for (const user of picked) {
          const member = interaction.guild?.members.cache.get(user.id) ?? (await interaction.guild?.members.fetch(user.id).catch(() => undefined));
          players.push({ userId: user.id, name: member?.displayName ?? user.displayName });
        }
        let sentId: string | undefined;
        await bringToThread(interaction.channel, picked.map((user) => user.id));
        const error = await openMinigameRoom(
          container,
          { kind: pause.game, guildId: interaction.guildId ?? "", channelId: interaction.channelId, players, ...contest },
          async (payload) => {
            await present(session, interaction);
            const sent = await interaction.followUp({ ...payload, allowedMentions: { users: picked.map((user) => user.id) } }).catch((failure: unknown) => {
              container.logger?.warn("Sala do minijogo falhou", failure);
              return undefined;
            });
            sentId = sent?.id;
            return sent ? { id: sent.id } : undefined;
          },
          interaction.client,
          () => {
            state.script = undefined;
            state.frames = [snapshot(session.host, "Pode ir.\nA sala do " + MINIGAME_TITLES[pause.game] + " está logo abaixo: quando todos entrarem, o jogo começa lá.")];
          },
        );
        if (error && !sentId) return present(session, interaction, { notice: "⚠️ " + error });
        return;
      }
      case "union":
        if (!interaction.isStringSelectMenu() || state.map !== UNION_ROOM) return present(session, interaction);
        return present(session, interaction, { union: interaction.values[0] });
      case "wclose":
        // a tela fecha e o script segue: msgbox CableClub_Text_ParticipantsStepUpToCounter
        if (state.script?.pause?.kind !== "wireless") return present(session, interaction);
        state.script = undefined;
        state.frames = [snapshot(session.host, "Os participantes devem se dirigir\nao balcão da recepção.")];
        return present(session, interaction);
      case "utrade":
      case "ubattle":
      case "uchat":
      case "ucard":
        return unionAction(session, interaction, action, rest);
      case "mbattle":
      case "mtrade":
      case "mcard":
        return meetAction(session, interaction, action, rest);
      case "seatleave":
        // B na cadeira da sala de link: levanta
        await seatLeave(session);
        return present(session, interaction);
      case "linkcancel": {
        // B: cancela a conexão (LINKUP_FAILED) e a atendente se despede
        if (state.script?.pause?.kind !== "link" && state.script?.pause?.kind !== "minigame") return present(session, interaction);
        state.frames = [];
        await kept(session, () => answerScript(session.host, 5, mapEntry));
        return present(session, interaction);
      }
      case "ans":
      case "choice": {
        const pause = state.script?.pause;
        if (!pause || (pause.kind !== "yesno" && pause.kind !== "choice")) return present(session, interaction);
        const picked = action === "choice" && interaction.isStringSelectMenu() ? Number(interaction.values[0]) : Number(rest[0]);
        // msgbox YESNO: YES = 1; multichoice: a primeira opção (Sim) é 0
        const answer = pause.kind === "yesno" && pause.multichoice ? (picked === 1 ? 0 : 1) : picked;
        state.frames = [];
        await kept(session, async () => {
          await answerScript(session.host, answer, mapEntry);
          await settle(session.host);
        });
        return present(session, interaction);
      }
      case "starter": {
        // starter_choose.c: escolher a Poké Ball, confirmar e já sair para a primeira batalha (CB2_GiveStarter)
        const pause = state.script?.pause;
        if (pause?.kind !== "starter") return present(session, interaction);
        if (rest[0] === "yes" && pause.pick !== undefined) await kept(session, () => answerScript(session.host, pause.pick!, mapEntry));
        else if (rest[0] === "no") delete pause.pick;
        else if (["0", "1", "2"].includes(rest[0] ?? "")) pause.pick = Number(rest[0]);
        return present(session, interaction);
      }
      case "em": {
        const answer = await kept(session, () => emeraldAct(session, rest, interaction.isStringSelectMenu() ? interaction.values : []));
        if (answer.blender) return blenderRoom(session, interaction, answer.blender);
        if (!answer.modal) return present(session, interaction, answer.notice ? { notice: answer.notice } : {});
        await interaction.showModal(answer.modal);
        return;
      }
      case "pcdecor":
        if (state.script?.pause?.kind === "pc" && state.script.pause.where === "bedroom" && state.region === "hoenn") {
          await kept(session, async () => void (state.script!.pause = { kind: "decor", room: true, at: "menu" }));
        }
        return present(session, interaction);
      case "decor": {
        const pause = state.script?.pause;
        if (pause?.kind !== "decor") return present(session, interaction);
        const arg = interaction.isStringSelectMenu() ? interaction.values[0] : rest[1];
        await kept(session, async () => {
          await decorInput(session.host, pause, rest[0] ?? "", arg, mapEntry);
          await settle(session.host);
        });
        return present(session, interaction);
      }
      case "decorbuy":
        return buyDecoration(session, interaction, rest[0]);
      case "wclk": {
        const pause = state.script?.pause;
        if (pause?.kind !== "clock") return present(session, interaction);
        const time = wallClockTime(session, pause.minutes);
        if (!pause.set || (rest[0] === "yes" && pause.confirm)) {
          await kept(session, async () => {
            // RtcInitLocalTimeOffset: a hora escolhida passa a ser a de agora
            if (pause.set) await container.trainers.setClock(userId, clockOffsetFor(time));
            await resumeScript(session.host);
            await settle(session.host);
          });
        } else if (rest[0] === "ok") pause.confirm = true;
        else if (rest[0] === "no") pause.confirm = false;
        else if (/^-?\d+$/.test(rest[0] ?? "") && !pause.confirm) {
          const next = advanceClock(time, Number(rest[0]));
          pause.minutes = next.hours * 60 + next.minutes;
        }
        return present(session, interaction);
      }
      case "fight":
        return present(session, interaction);
      case "nick":
        if (state.script?.pause?.kind !== "nickname") return present(session, interaction);
        await interaction.showModal(nicknameModal(userId));
        return;
      case "cut":
        if (state.frames.length) return present(session, interaction);
        if (state.script?.pause?.kind === "hall-of-fame") await kept(session, () => finishHallOfFame(session.host));
        else if (state.script?.pause?.kind === "credits") await kept(session, () => finishCredits(session.host));
        else if (state.script?.pause?.kind === "cutscene" || state.script?.pause?.kind === "diploma") await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      case "nickskip":
        if (state.script?.pause?.kind === "nickname") await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      case "ecwrite":
        if (state.script?.pause?.kind !== "easychat") return present(session, interaction);
        await interaction.showModal(easyChatModal(userId, profileOf(state)));
        return;
      case "eccancel":
        if (state.script?.pause?.kind === "easychat") {
          submitEasyChat(state, undefined);
          await kept(session, () => resumeScript(session.host));
        }
        return present(session, interaction);
      case "buysel":
        if (!interaction.isStringSelectMenu()) return;
        return present(session, interaction, { mart: { mode: "buy", item: interaction.values[0] } });
      case "buy":
        return present(session, interaction, { mart: { mode: "buy" } });
      case "buyq":
        return buy(session, interaction, rest[0]!, Number(rest[1]));
      case "sell":
        return present(session, interaction, { mart: { mode: "sell" } });
      case "sellsel":
        if (!interaction.isStringSelectMenu()) return;
        return present(session, interaction, { mart: { mode: "sell", item: interaction.values[0] } });
      case "sellq":
        return sell(session, interaction, rest[0]!, Number(rest[1]));
      case "mpage":
        return present(session, interaction, { mart: { mode: rest[0] === "sell" ? "sell" : "buy", page: Number(rest[1]) || 0, ...(rest[3] ? { pocket: rest[3] } : {}) } });
      // o bolso da mochila na venda
      case "sellpocket":
        if (!interaction.isStringSelectMenu()) return;
        return present(session, interaction, { mart: { mode: "sell", pocket: interaction.values[0]! } });
      case "leave":
      case "off":
        if (state.script?.pause?.kind === "mart") {
          questLogLeaveShop(state);
          if (state.region) televiseShopping(session.host);
        }
        if (state.script?.pause?.kind === "mart" || state.script?.pause?.kind === "pc") await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      case "dep":
      case "wd":
        return pc(session, interaction, action, Number(rest[0]));
      case "pcsel":
        if (state.script?.pause?.kind !== "pc" || !interaction.isStringSelectMenu()) return present(session, interaction);
        return present(session, interaction, { pc: { pick: Number(interaction.values[0]) } });
      case "pcbox":
        return present(session, interaction, { pc: { box: Number(rest[0]) || 0 } });
      // MOVE POKéMON: o botão Mover, a caixa (ou a equipe) de destino, a vaga, e o Cancelar
      case "pcpick":
        return present(session, interaction, { pc: { pick: Number(rest[0]) } });
      case "pcmv":
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        return present(session, interaction, { pc: { pick: Number(rest[0]), move: "auto" } });
      case "pcmvto":
        if (state.script?.pause?.kind !== "pc" || !interaction.isStringSelectMenu()) return present(session, interaction);
        return present(session, interaction, { pc: { pick: Number(rest[0]), move: interaction.values[0] ?? "auto" } });
      case "pcmvslot": {
        if (state.script?.pause?.kind !== "pc" || !interaction.isStringSelectMenu()) return present(session, interaction);
        const pokemonId = Number(rest[0]);
        const { party, layout } = await pcStorage(container, userId, state);
        const inParty = party.findIndex((owned) => owned.id === pokemonId);
        const inBox = layout.slots.findIndex((owned) => owned?.id === pokemonId);
        const from = inParty >= 0 ? { party: inParty } : inBox >= 0 ? { box: Math.floor(inBox / 30), slot: inBox % 30 } : undefined;
        const value = interaction.values[0] ?? "";
        const to = /^p\d$/.test(value) ? { party: Number(value.slice(1)) } : /^\d+:\d+$/.test(value) ? { box: Number(value.split(":")[0]), slot: Number(value.split(":")[1]) } : undefined;
        if (!from || !to || !parsePcSpot(to)) return present(session, interaction, { pc: {} });
        const result = await movePc(container, userId, state, from, to);
        return present(session, interaction, { notice: "ok" in result ? result.notice : result.error, pc: { pick: pokemonId } });
      }
      // SUMMARY: o resumo do jogo no lugar da tela, com o botão de volta ao PC
      case "pcsum": {
        const owned = await container.pokemon.findById(Number(rest[0]));
        if (state.script?.pause?.kind !== "pc" || !owned || owned.ownerId !== userId) return present(session, interaction, { pc: {} });
        const pc = await pcNeighbors(container, userId, state, owned.id);
        await interaction.deferUpdate();
        const payload = await pokemonSummaryCard(container, owned, { viewerId: userId, ownerName: interaction.user.username, ownerGender: session.host.female ? "female" : "male", guildId: interaction.guildId, pc });
        await interaction.editReply({ ...payload, attachments: [] });
        return;
      }
      // RELEASE: o que não pode ser solto nem abre a pergunta
      case "pcrel": {
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        const pick = Number(rest[0]);
        const party = await container.game.party(userId);
        const owned = await container.pokemon.findById(pick);
        const block = owned?.ownerId === userId ? releaseBlock(party, owned) : undefined;
        return present(session, interaction, block ? { notice: block, pc: { pick } } : { pc: { pick, release: true } });
      }
      case "pcrelyes": {
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        const pick = Number(rest[0]);
        const party = (await container.game.party(userId)).some((owned) => owned.id === pick);
        const result = await kept(session, () => releaseFromPc(container, userId, state, pick));
        if ("error" in result) return present(session, interaction, { notice: result.error, pc: { pick } });
        return present(session, interaction, { notice: result.notice, pc: result.released ? { party } : { pick } });
      }
      // o select da equipe ou da caixa, e as páginas da caixa (30 por caixa, 25 por select)
      case "pcwhere": {
        const value = interaction.isStringSelectMenu() ? interaction.values[0] : rest[0];
        return present(session, interaction, { pc: value === "p" ? { party: true } : { box: Number(value) || 0 } });
      }
      case "pcboxpg":
        return present(session, interaction, { pc: { box: Number(rest[0]) || 0, page: Number(rest[1]) || 0 } });
      case "pcparty":
        return present(session, interaction, { pc: { party: true } });
      // NAME e WALLPAPER do menu da caixa
      case "pcname":
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        await interaction.showModal(boxNameModal(userId, Number(rest[0]) || 0, pcBoxName(state, Number(rest[0]) || 0)));
        return;
      case "pcwp":
        return present(session, interaction, { pc: { box: Number(rest[0]) || 0, wallpaper: pcBoxWallpaper(state, Number(rest[0]) || 0) } });
      case "pcwpsel":
        if (!interaction.isStringSelectMenu()) return present(session, interaction);
        return present(session, interaction, { pc: { box: Number(rest[0]) || 0, wallpaper: Number(interaction.values[0]) || 0 } });
      case "pcwpset":
        if (state.script?.pause?.kind === "pc") setPcBox(state, Number(rest[0]) || 0, { wallpaper: Number(rest[1]) || 0 });
        return present(session, interaction, { pc: { box: Number(rest[0]) || 0 } });
      case "pcgo": {
        const screen = rest[0] as PcScreenName | undefined;
        if (state.script?.pause?.kind !== "pc" || !screen || !PC_SCREENS.includes(screen)) return present(session, interaction);
        return present(session, interaction, { pc: { screen } });
      }
      case "pcitem":
        if (state.script?.pause?.kind !== "pc" || !interaction.isStringSelectMenu()) return present(session, interaction);
        return present(session, interaction, { pc: { screen: rest[0] as PcScreenName, item: interaction.values[0] } });
      case "pcstep": {
        const step = rest[0] as "menu" | "amount" | "give" | "toss";
        if (state.script?.pause?.kind !== "pc" || !["menu", "amount", "give", ...(state.region ? ["toss"] : [])].includes(step) || !rest[1]) return present(session, interaction);
        return present(session, interaction, { pc: { screen: "withdraw", item: rest[1], step } });
      }
      case "pctoss":
        return pcToss(session, interaction, rest[0] ?? "", Number(rest[1]), rest[2] === "yes");
      case "pcgive":
        if (!interaction.isStringSelectMenu()) return present(session, interaction);
        // DAR uma carta: a janela do Easy Chat antes (a carta só sai do PC escrita)
        if (isMail(rest[0]) && state.script?.pause?.kind === "pc" && pcItems(state)[rest[0]!]) {
          await interaction.showModal(mailModal(customId(PREFIX, userId, "mailset", Number(interaction.values[0]), rest[0]!), container.gameData.item(rest[0]!)?.displayName ?? rest[0]!));
          return;
        }
        return pcGive(session, interaction, rest[0] ?? "", Number(interaction.values[0]));
      // caixa de correio: a carta escolhida (select ou botão) e o passo (LER, MANDAR P/ MOCHILA, DAR)
      case "pcmailsel":
        if (state.script?.pause?.kind !== "pc" || !interaction.isStringSelectMenu()) return present(session, interaction);
        return present(session, interaction, { pc: { screen: "mail", mail: Number(interaction.values[0]) || 0 } });
      case "pcmail": {
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        const step = rest[1] === "read" || rest[1] === "bag" || rest[1] === "give" ? rest[1] : undefined;
        return present(session, interaction, { pc: { screen: "mail", mail: Number(rest[0]) || 0, ...(step ? { mailStep: step } : {}) } });
      }
      case "pcmailbag":
      case "pcmailgive":
        return mailboxAction(session, interaction, action, Number(rest[0]) || 0);
      case "pcpocket": {
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        const pocket = interaction.isStringSelectMenu() ? interaction.values[0] : rest[0];
        return present(session, interaction, { pc: { screen: "deposit", ...(pocket ? { pocket } : {}) } });
      }
      case "pcpage":
        if (state.script?.pause?.kind !== "pc") return present(session, interaction);
        return present(session, interaction, { pc: { screen: rest[0] === "deposit" ? "deposit" : "withdraw", page: Number(rest[1]) || 0, ...(rest[3] ? { pocket: rest[3] } : {}) } });
      case "pcgift":
        return pcGift(session, interaction, Number(rest[0]));
      case "pcq":
        return pcItemAction(session, interaction, rest[0] as PcScreenName, rest[1] ?? "", Number(rest[2]));
      // o HALL OF FAME do PC (HallOfFamePCBeginFade): o time (0 = o mais novo) e o Pokémon escolhido no select
      case "pchof":
      case "pchofmon": {
        if (state.script?.pause?.kind !== "pc" || !state.flags.includes("FLAG_SYS_GAME_CLEAR")) return present(session, interaction);
        const back = Math.max(0, Number(rest[0]) || 0);
        const mon = action === "pchofmon" && interaction.isStringSelectMenu() ? Number(interaction.values[0]) || 0 : 0;
        return present(session, interaction, { pc: { hof: back, hofMon: mon } });
      }
      case "pcoak":
        if (state.script?.pause?.kind !== "pc" || !state.flags.includes("FLAG_SYS_POKEDEX_GET")) return present(session, interaction);
        state.frames = [];
        await kept(session, async () => {
          await startScript(session.host, "SlideDex_EventScript_OaksPC", mapEntry);
          await settle(session.host);
        });
        return present(session, interaction);
      // o select (o valor é a posição) ou os ▲▼ das mensagens antigas: só move o cursor
      case "pcur":
        if (state.script?.pause?.kind !== "party" && state.script?.pause?.kind !== "tutor") return present(session, interaction);
        return present(session, interaction, { party: Number(interaction.isStringSelectMenu() ? interaction.values[0] : rest[0]) || 0 });
      case "fmc":
        if (state.script?.pause?.kind !== "forget-move") return present(session, interaction);
        return present(session, interaction, { move: Number(interaction.isStringSelectMenu() ? interaction.values[0] : rest[0]) || 0 });
      case "fm": {
        const pause = state.script?.pause;
        if (pause?.kind !== "forget-move") return present(session, interaction);
        const picked = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : Number(rest[0]);
        const moves = (await container.pokemon.findById(pause.pokemonId))?.data.moves.length ?? 0;
        state.vars.VAR_0x8005 = Number.isInteger(picked) && picked >= 0 && picked < moves ? picked : 4;
        state.frames = [];
        await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      }
      case "half": {
        // ChooseHalfPartyForBattle: os 3 escolhidos (na ordem do menu) ou desistiu (VAR_RESULT = 0)
        const pause = state.script?.pause;
        if (pause?.kind !== "party" || pause.purpose !== "half") return present(session, interaction);
        const party = await container.game.party(session.userId);
        const ids = interaction.isStringSelectMenu() ? interaction.values.map(Number).filter((id) => party.some((owned) => owned.id === id && !owned.data.isEgg) && (pause.frontier?.only?.includes(id) ?? true)) : [];
        const { frontier } = pause;
        if (frontier && ids.length) {
          const chosen = ids.map((id) => party.find((owned) => owned.id === id)!.data).map((mon) => ({ species: mon.species, level: mon.level, heldItem: mon.heldItem }));
          const problem = chosen.every((mon) => canEnter(state, mon, frontier.lvl)) ? entryProblem(chosen, frontier.size) : "Esse Pokémon não pode participar.";
          if (problem) return present(session, interaction, { notice: "⚠️ " + problem });
        }
        if (ids.length) state.strVars.SLIDEDEX_HALF_PARTY = ids.join(",");
        state.vars.VAR_RESULT = ids.length ? 1 : 0;
        state.frames = [];
        await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      }
      case "pick": {
        if (state.script?.pause?.kind !== "party") return present(session, interaction);
        const picked = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : Number(rest[0]);
        if (state.script.pause.purpose === "daycare" && (await container.game.party(session.userId))[picked]?.data.isEgg) return present(session, interaction, { party: picked, notice: "🥚 Um Ovo não pode ficar na Day-Care." });
        // o outro Concurso tomaria o lugar deste no save
        if (state.script.pause.purpose === "contest" && activeRoomOf(userId)?.kind === "contest" && picked >= 0 && picked < PARTY_SIZE) return present(session, interaction, { party: picked, notice: "⚠️ Você já está num Concurso em grupo. Termine ou saia dele primeiro." });
        // PARTY_NOTHING_CHOSEN
        const none = state.script.pause.purpose === "contest" ? 0xff : PARTY_SIZE;
        state.vars.VAR_0x8004 = Number.isInteger(picked) && picked >= 0 && picked < PARTY_SIZE ? picked : none;
        state.frames = [];
        await kept(session, () => resumeScript(session.host));
        return present(session, interaction);
      }
      case "rlcur":
        if (state.script?.pause?.kind !== "relearn") return present(session, interaction);
        return present(session, interaction, { move: Number(interaction.isStringSelectMenu() ? interaction.values[0] : rest[0]) || 0 });
      case "rlsel":
      case "rlf":
      case "rlno":
        return relearn(session, interaction, action, interaction.isStringSelectMenu() ? interaction.values[0] : rest[0]);
      case "tutsel":
      case "tutf":
      case "tutno":
        return tutor(session, interaction, action, rest[0]);
      case "slot":
        return slot(session, interaction, rest[0] ?? "");
      default:
        return present(session, interaction);
    }
  });
}

/**
 * Slot machine (MainTask_SlotsGameLoop): apostar tira as fichas na hora, 3 fichas (ou a última) já giram, cada Parar
 * segura um rolo e o terceiro paga as linhas. Sair devolve a aposta que não chegou a girar (MainTask_ConfirmExitGame).
 */
async function slot(session: Session, interaction: ComponentInteraction, op: string): Promise<void> {
  const { state } = session;
  const pause = state.script?.pause;
  if (pause?.kind !== "slots" || state.frames.length) return present(session, interaction);
  const { machine } = pause;
  const coins = Number(state.vars.SLIDEDEX_COINS ?? 0);
  switch (op) {
    case "bet":
    case "max": {
      const { taken, spin } = placeBet(machine, coins, op === "bet" ? "one" : "max");
      // SetQLPlayedTheSlots: sair do Game Corner depois de jogar vira cena
      if (taken > 0) questLogOf(state).playedSlots = true;
      state.vars.SLIDEDEX_COINS = coins - taken;
      if (spin) {
        startSpin(machine, rngOf(session));
        countGamble(state, "slots");
      }
      break;
    }
    case "spin":
      startSpin(machine, rngOf(session));
      countGamble(state, "slots");
      break;
    case "stop": {
      const result = stopReel(machine, rngOf(session));
      if (result?.payout) state.vars.SLIDEDEX_COINS = addCoins(coins, result.payout);
      break;
    }
    case "help":
      if (machine.stopped === undefined) pause.help = !pause.help;
      break;
    case "quit":
      if (machine.stopped !== undefined) break;
      state.vars.SLIDEDEX_COINS = addCoins(coins, machine.bet);
      stopGambling(session.host, state.vars.SLIDEDEX_COINS);
      state.frames = [];
      await kept(session, () => resumeScript(session.host));
      break;
  }
  return present(session, interaction);
}

/** O máximo do Poké Mart do jogo numa compra ou venda: o x99 do BuyMenu (shop.c:925) e o da venda (item_menu.c:1815). */
const MART_MAX = 99;

/** Até quanto dá para comprar (pelo dinheiro, até 99) ou vender (o que tem na mochila) desse item. */
async function martLimit(session: Session, mode: "buy" | "sell", name: string): Promise<{ max: number; name: string } | undefined> {
  const { container, userId, state } = session;
  const item = container.gameData.item(name);
  const pause = state.script?.pause;
  if (!item || pause?.kind !== "mart") return undefined;
  if (mode === "buy") {
    const price = martPrice(session.host, item.price);
    if (!pause.items.some((constant) => itemNameOf(constant) === item.name) || price <= 0) return undefined;
    const wallet = (await container.trainers.find(userId))?.money ?? 0;
    const max = Math.min(MART_MAX, Math.floor(wallet / price));
    return max > 0 ? { max, name: item.displayName } : undefined;
  }
  const have = (await container.bag.get(userId))[item.name] ?? 0;
  return have > 0 && item.price > 0 && item.pocket !== "key-items" ? { max: Math.min(MART_MAX, have), name: item.displayName } : undefined;
}

function boxNameModal(userId: string, box: number, name: string): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId("name")
    .setLabel("Nome da caixa (até " + PC_BOX_NAME_LENGTH + " letras)")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(PC_BOX_NAME_LENGTH)
    .setRequired(false)
    .setPlaceholder("Vazio volta para " + PC_TEXT.box(box + 1))
    .setValue(name);
  return new ModalBuilder().setCustomId(customId(PREFIX, userId, "pcnameset", box)).setTitle(("Nomear a " + name).slice(0, 45)).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

function quantityModal(userId: string, mode: "buy" | "sell", item: string, max: number, name: string): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId("qty")
    .setLabel(("Quantidade (1 a " + max + ")").slice(0, 45))
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Ex.: " + Math.min(max, 20))
    .setMinLength(1)
    .setMaxLength(String(max).length)
    .setRequired(true);
  return new ModalBuilder()
    .setCustomId(customId(PREFIX, userId, mode === "buy" ? "buyset" : "sellset", item))
    .setTitle(((mode === "buy" ? "Comprar " : "Vender ") + name).slice(0, 45))
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

async function buy(session: Session, interaction: ComponentInteraction | ModalSubmitInteraction, name: string, quantity: number): Promise<void> {
  const { container, userId } = session;
  const item = container.gameData.item(name);
  const pause = session.state.script?.pause;
  if (!item || pause?.kind !== "mart" || !pause.items.some((constant) => itemNameOf(constant) === item.name) || !(quantity > 0)) return present(session, interaction);
  const total = martPrice(session.host, item.price) * quantity;
  if (!canAddBagItem(container.gameData, await container.bag.get(userId), item.name, quantity)) return present(session, interaction, { notice: "Você não tem mais espaço para este item.", mart: { mode: "buy", item: item.name } });
  const bonus = premierBallBonus(gameOf(userId), item.name, quantity);
  const paid = await kept(session, async () => {
    if (!(await container.trainers.spend(userId, total))) return false;
    await addBagItem(container, userId, item.name, quantity);
    if (bonus) await container.bag.add(userId, "premier-ball", bonus);
    questLogShop(session.host.world, session.state, "bought", item.name, quantity, total);
    if (session.state.region) recordPurchase(session.state, item.name, quantity, item.price);
    return true;
  });
  if (!paid) return present(session, interaction, { notice: "Você não tem dinheiro suficiente.", mart: { mode: "buy" } });
  const extra = bonus ? " De brinde: 1 Premier Ball!" : "";
  return present(session, interaction, { notice: "🛒 Você comprou " + quantity + "× **" + item.displayName + "** por " + money(total) + "." + extra, mart: { mode: "buy", item: item.name } });
}

/** BuyMenuTryMakePurchase com MART_TYPE_DECOR: a decoração vai para o PC de casa. */
async function buyDecoration(session: Session, interaction: ComponentInteraction, id: string | undefined): Promise<void> {
  const { container, userId, state } = session;
  const pause = state.script?.pause;
  const item = id && pause?.kind === "mart" && pause.decor && pause.items.includes(id) ? decorationOf(id) : undefined;
  if (!item || pause?.kind !== "mart") return present(session, interaction);
  const mart = { mode: "buy" as const, item: item.id };
  if (!hasDecorationSpace(state, item)) return present(session, interaction, { notice: "O espaço para **" + item.name + "** está cheio.", mart });
  let paid = false;
  await kept(session, async () => {
    paid = await container.trainers.spend(userId, item.price);
    if (!paid) return;
    addDecoration(state, item);
    countStat(state, "SHOPPED");
  });
  return present(session, interaction, { notice: paid ? "🛒 **" + item.name + "**: obrigado! Vou mandar para o PC da sua casa." : "Você não tem dinheiro suficiente.", mart });
}

async function sell(session: Session, interaction: ComponentInteraction | ModalSubmitInteraction, name: string, quantity: number): Promise<void> {
  const { container, userId } = session;
  const item = container.gameData.item(name);
  if (!item || session.state.script?.pause?.kind !== "mart" || item.price <= 0 || item.pocket === "key-items" || !(quantity > 0) || quantity > MART_MAX) return present(session, interaction);
  const total = Math.floor(item.price / 2) * quantity;
  const sold = await atomic(container, async () => {
    if (!(await container.bag.take(userId, item.name, quantity))) return false;
    await container.trainers.earn(userId, total);
    return true;
  });
  if (!sold) return present(session, interaction, { notice: "Você não tem tudo isso.", mart: { mode: "sell" } });
  questLogShop(session.host.world, session.state, "sold", item.name, quantity, total);
  return present(session, interaction, { notice: "💰 Você vendeu " + quantity + "× **" + item.displayName + "** por " + money(total) + ".", mart: { mode: "sell", item: item.name } });
}

/** Tutor de golpes: escolheu o Pokémon, o golpe a esquecer, ou desistiu (VAR_RESULT = FALSE). */
async function tutor(session: Session, interaction: ComponentInteraction, action: "tutsel" | "tutf" | "tutno", arg: string | undefined): Promise<void> {
  const { container, userId, state } = session;
  const pause = state.script?.pause;
  if (pause?.kind !== "tutor") return present(session, interaction);
  if (action === "tutno") {
    state.vars.VAR_RESULT = 0;
    await kept(session, () => resumeScript(session.host));
    return present(session, interaction);
  }
  const moveLabel = container.gameData.move(pause.move)?.displayName ?? pause.move;
  const pokemonId = action === "tutsel" ? Number(interaction.isStringSelectMenu() ? interaction.values[0] : arg) : pause.pokemonId;
  const owned = pokemonId === undefined || Number.isNaN(pokemonId) ? undefined : await container.pokemon.findById(pokemonId);
  if (!owned || owned.ownerId !== userId || owned.partySlot === null) {
    pause.pokemonId = undefined;
    return present(session, interaction, { notice: "Esse Pokémon não está mais na equipe." });
  }
  const name = owned.data.nickname ?? container.gameData.species(owned.data.species)?.displayName ?? "???";
  if (action === "tutsel") {
    const check = tutorCheck(container, owned, pause.move);
    if (check !== "ok") return present(session, interaction, { notice: check === "knows" ? name + " já conhece " + moveLabel + "." : name + " não é compatível com " + moveLabel + ". Não pode aprender esse golpe." });
    if (needsForget(owned)) {
      pause.pokemonId = owned.id;
      return present(session, interaction);
    }
    await teachTutorMove(container, owned, pause.move, null);
    state.frames.push(snapshot(session.host, name + " aprendeu " + moveLabel + "!"));
    pause.pokemonId = undefined;
    state.vars.VAR_RESULT = 1;
    await kept(session, () => resumeScript(session.host));
    return present(session, interaction);
  }
  // "Não esquecer nenhum" pergunta antes (StopLearningMovePrompt); o "Sim" acaba sem ensinar (gText_MoveNotLearned, VAR_RESULT = FALSE)
  if (arg === "no") {
    pause.stopping = undefined;
    return present(session, interaction);
  }
  if (arg === "yes") {
    pause.pokemonId = undefined;
    pause.stopping = undefined;
    state.frames.push(snapshot(session.host, name + " não aprendeu o golpe " + moveLabel + "."));
    state.vars.VAR_RESULT = 0;
    await kept(session, () => resumeScript(session.host));
    return present(session, interaction);
  }
  const slot = Number(arg);
  if (slot < 0) {
    pause.stopping = true;
    return present(session, interaction);
  }
  const taught = await teachTutorMove(container, owned, pause.move, slot);
  if (!taught.ok) return present(session, interaction, { notice: taught.reason === "hm-move" ? "Golpes de HM não podem ser esquecidos agora." : "Escolha inválida." });
  const forgotten = taught.forgotten ? container.gameData.move(taught.forgotten)?.displayName ?? taught.forgotten : "";
  state.frames.push(snapshot(session.host, "1, 2 e… Pronto! " + name + " esqueceu " + forgotten + " e aprendeu " + moveLabel + "!"));
  pause.pokemonId = undefined;
  state.vars.VAR_RESULT = 1;
  await kept(session, () => resumeScript(session.host));
  return present(session, interaction);
}

/** TeachMoveRelearnerMove: ensina o golpe escolhido (VAR_0x8004 = TRUE) ou volta para a escolha do Pokémon (FALSE). */
async function relearn(session: Session, interaction: ComponentInteraction, action: "rlsel" | "rlf" | "rlno", arg: string | undefined): Promise<void> {
  const { container, userId, state } = session;
  const pause = state.script?.pause;
  if (pause?.kind !== "relearn") return present(session, interaction);
  // "Não ensinar" pergunta antes (gText_GiveUpTryingToTeachNewMove); o "Não" volta para a lista de golpes
  if (action === "rlno" && arg !== "yes") {
    pause.givingUp = arg === "no" ? undefined : true;
    return present(session, interaction);
  }
  if (action === "rlno") {
    pause.givingUp = undefined;
    state.vars.VAR_0x8004 = 0;
    await kept(session, () => resumeScript(session.host));
    return present(session, interaction);
  }
  const owned = await container.pokemon.findById(pause.pokemonId);
  if (!owned || owned.ownerId !== userId || owned.partySlot === null) {
    state.vars.VAR_0x8004 = 0;
    await kept(session, () => resumeScript(session.host));
    return present(session, interaction, { notice: "Esse Pokémon não está mais na equipe." });
  }
  const name = pokemonName(container, owned.data);
  const label = (move: string) => container.gameData.move(move)?.displayName ?? move;
  const finish = async (line: string) => {
    state.frames.push(snapshot(session.host, line));
    state.vars.VAR_0x8004 = 1;
    await kept(session, () => resumeScript(session.host));
    return present(session, interaction);
  };
  if (action === "rlsel") {
    const move = relearnableMoves(container, owned)[Number(arg)];
    if (!move) return present(session, interaction);
    if (needsForget(owned)) {
      pause.move = move;
      return present(session, interaction);
    }
    await teachTutorMove(container, owned, move, null);
    return finish(name + " aprendeu " + label(move) + "!");
  }
  // "Não esquecer nenhum" pergunta antes (MENU_STATE_PRINT_STOP_TEACHING); o "Sim" volta para a lista de golpes
  if (arg === "no") {
    pause.stopping = undefined;
    return present(session, interaction);
  }
  const slot = Number(arg);
  if (pause.move && slot < 0) {
    pause.stopping = true;
    return present(session, interaction);
  }
  if (!pause.move || arg === "yes") {
    pause.move = undefined;
    pause.stopping = undefined;
    return present(session, interaction);
  }
  const taught = await teachTutorMove(container, owned, pause.move, slot);
  if (!taught.ok) return present(session, interaction, { notice: taught.reason === "hm-move" ? "Golpes de HM não podem ser esquecidos agora." : "Escolha inválida." });
  const move = pause.move;
  pause.move = undefined;
  return finish("1, 2 e… Pronto! " + name + " esqueceu " + label(taught.forgotten ?? "") + " e aprendeu " + label(move) + "!");
}

const PC_SCREENS: PcScreenName[] = ["main", "bill", "player", "mail", "items", "withdraw", "deposit"];

/** PC do jogador: retirar para a mochila ou guardar da mochila (30 espaços, até 999), como o PC de itens do FRLG. */
async function pcItemAction(session: Session, interaction: ComponentInteraction, screen: PcScreenName, name: string, quantity: number): Promise<void> {
  const { container, userId, state } = session;
  const item = container.gameData.item(name);
  if (state.script?.pause?.kind !== "pc" || !item || !(quantity > 0) || !["withdraw", "deposit"].includes(screen)) return present(session, interaction);
  const stored = pcItems(state);
  const label = (container.emojis.item(item.name, "") + " **" + item.displayName + "**").trim();
  const back = { pc: screen === "deposit" ? { screen, pocket: item.pocket } : { screen } };
  if (screen === "deposit") {
    const used = Object.values(stored).filter((count) => count > 0).length;
    const room = stored[item.name] ? PC_ITEM_MAX - stored[item.name]! : used >= PC_ITEM_SLOTS ? 0 : PC_ITEM_MAX;
    if (item.pocket !== "items") return present(session, interaction, { notice: "Só os itens do bolso de Itens podem ser guardados no PC.", ...back });
    // Task_TryDoItemDeposit (item_menu.c:2007): AddPCItem falhou, gText_NoRoomToStoreItems
    if (quantity > room) return present(session, interaction, { notice: "Não há espaço para guardar itens.", ...back });
    const taken = await kept(session, async () => {
      if (!(await container.bag.take(userId, item.name, quantity))) return false;
      stored[item.name] = (stored[item.name] ?? 0) + quantity;
      return true;
    });
    if (!taken) return present(session, interaction, { notice: "Você não tem tudo isso.", ...back });
    return present(session, interaction, { notice: "📥 Você guardou " + quantity + "× " + label + " no PC.", ...back });
  }
  if ((stored[item.name] ?? 0) < quantity) return present(session, interaction, { notice: "Não há tudo isso guardado no PC.", ...back });
  // Task_ItemPcWithdraw: AddBagItem falhou (item_pc.c:897, gText_NoMoreRoomInBag) e o item fica no PC
  if (!canAddBagItem(container.gameData, await container.bag.get(userId), item.name, quantity)) return present(session, interaction, { notice: "Não há mais espaço na mochila.", ...back });
  await kept(session, async () => {
    stored[item.name] = stored[item.name]! - quantity;
    if (!stored[item.name]) delete stored[item.name];
    await addBagItem(container, userId, item.name, quantity);
  });
  return present(session, interaction, { notice: "📤 Você retirou " + quantity + "× " + label + ".", ...back });
}

/** Um presente sai do PC de uma vez: o dinheiro para a carteira e os itens para a mochila. Sem espaço, ele continua lá. */
async function pcGift(session: Session, interaction: ComponentInteraction, giftId: number): Promise<void> {
  const { container, userId, state } = session;
  const { rooms } = container;
  if (state.script?.pause?.kind !== "pc" || !rooms) return present(session, interaction);
  const gift = (await giftsOf(rooms, userId)).find((entry) => entry.id === giftId);
  if (!gift) return present(session, interaction, { notice: "Este presente já foi retirado." });
  const full = Symbol("mochila cheia");
  const taken = await kept(session, async () => {
    if (!(await takeGift(rooms, userId, giftId))) return false;
    if (gift.money) await container.trainers.earn(userId, gift.money);
    // sem espaço para um dos itens, nada sai do PC: o erro desfaz a gravação inteira
    for (const { name, quantity } of gift.items) if (!(await addBagItem(container, userId, name, quantity))) throw full;
    return true;
  }).catch((error: unknown) => {
    if (error === full) return "full" as const;
    throw error;
  });
  if (taken === "full") return present(session, interaction, { notice: "Não há espaço na mochila para tudo. O presente continua no PC." });
  if (!taken) return present(session, interaction, { notice: "Este presente já foi retirado." });
  return present(session, interaction, { notice: "🎁 Você retirou o presente: " + giftLines(container, gift).join(", ") + "." });
}

/** ItemStorage_Toss (player_pc.c do Emerald): a pergunta e, com o SIM, o item some do PC. */
async function pcToss(session: Session, interaction: ComponentInteraction, name: string, quantity: number, sure: boolean): Promise<void> {
  const { container, state } = session;
  const stored = pcItems(state);
  const item = container.gameData.item(name);
  if (!state.region || state.script?.pause?.kind !== "pc" || !item || !Number.isInteger(quantity) || quantity < 1 || quantity > (stored[name] ?? 0)) return present(session, interaction, { pc: { screen: "withdraw" } });
  if (!sure) return present(session, interaction, { pc: { screen: "withdraw", item: name, step: "toss", toss: quantity } });
  await kept(session, async () => {
    stored[name] = stored[name]! - quantity;
    if (!stored[name]) delete stored[name];
  });
  return present(session, interaction, { notice: "🗑️ Você jogou fora " + quantity + "× " + (container.emojis.item(name, "") + " **" + item.displayName + "**").trim() + ".", pc: { screen: "withdraw" } });
}

/** DAR no PC de itens: o item sai do PC direto para o Pokémon; o que ele segurava vai para a mochila. */
async function pcGive(session: Session, interaction: ComponentInteraction, name: string, pokemonId: number): Promise<void> {
  const { container, userId, state } = session;
  const stored = pcItems(state);
  const owned = await container.pokemon.findById(pokemonId);
  if (state.script?.pause?.kind !== "pc" || !stored[name] || !owned || owned.ownerId !== userId || owned.partySlot === null) return present(session, interaction, { pc: { screen: "withdraw" } });
  const change = await kept(session, async () => {
    await container.bag.add(userId, name, 1);
    const given = await giveHeldItem(container, userId, owned, name);
    if (!given.ok) {
      await container.bag.take(userId, name, 1);
      return given;
    }
    stored[name] = stored[name]! - 1;
    if (!stored[name]) delete stored[name];
    return given;
  });
  if (!change.ok) return present(session, interaction, { notice: change.reason, pc: { screen: "withdraw", item: name, step: "menu" } });
  return present(session, interaction, { notice: heldChangeNotice(container, owned, change), pc: { screen: "withdraw" } });
}

/** MANDAR P/ MOCHILA (já confirmado) e DAR da caixa de correio. */
async function mailboxAction(session: Session, interaction: ComponentInteraction, action: "pcmailbag" | "pcmailgive", index: number): Promise<void> {
  const { container, userId, state } = session;
  if (state.script?.pause?.kind !== "pc") return present(session, interaction);
  if (action === "pcmailbag") {
    const result = await kept(session, () => mailboxToBag(container, state, userId, index));
    return present(session, interaction, { notice: (result.ok ? "🎒 " + result.message : "⚠️ " + result.reason), pc: { screen: "mail" } });
  }
  const owned = interaction.isStringSelectMenu() ? await container.pokemon.findById(Number(interaction.values[0])) : undefined;
  if (!owned || owned.ownerId !== userId || owned.partySlot === null) return present(session, interaction, { pc: { screen: "mail", mail: index } });
  const result = await kept(session, () => mailboxToPokemon(container, state, owned, index));
  if (!result.ok) return present(session, interaction, { notice: "⚠️ " + result.reason, pc: { screen: "mail", mail: index, mailStep: "give" } });
  return present(session, interaction, { notice: "✉️ " + result.message + " " + container.emojis.pokemon(owned.data.species) + " **" + pokemonName(container, owned.data) + "** está segurando a carta.", pc: { screen: "mail" } });
}

/** DAR uma carta guardada no PC de itens: confirmada a janela do Easy Chat, o papel sai do PC escrito. */
async function mailSubmit(interaction: ModalSubmitInteraction, userId: string, pokemonId: number, item: string, container: Container): Promise<void> {
  await withCampaignLock(userId, async () => {
    const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
    if ("error" in opened) return;
    const owned = await container.pokemon.findById(pokemonId);
    if (opened.state.script?.pause?.kind !== "pc" || !owned || owned.ownerId !== userId || owned.partySlot === null) return present(opened, interaction, { pc: { screen: "withdraw" } });
    const words = mailWordsFromLines(MAIL_LINE_WORDS.map((_, index) => interaction.fields.getTextInputValue("l" + index)));
    const change = await kept(opened, () => giveMail(container, opened.state, owned, item, words, opened.playerName, "pc"));
    if (!change.ok) return present(opened, interaction, { notice: "⚠️ " + change.reason, pc: { screen: "withdraw", item } });
    return present(opened, interaction, { notice: heldChangeNotice(container, owned, change), pc: { screen: "withdraw" } });
  });
}

async function pc(session: Session, interaction: ComponentInteraction, action: "dep" | "wd", pokemonId: number): Promise<void> {
  const { container, userId } = session;
  if (session.state.script?.pause?.kind !== "pc") return present(session, interaction);
  const owned = await container.pokemon.findById(pokemonId);
  if (!owned || owned.ownerId !== userId) return present(session, interaction);
  const name = (container.emojis.pokemon(owned.data.species) + " **" + pokemonName(container, owned.data) + "**").trim();
  if (action === "dep") {
    // gText_MailCantBeStored: quem segura uma carta não vai para a caixa
    if (isMail(owned.data.heldItem)) return present(session, interaction, { notice: "✉️ " + MAIL_TEXT.cantStore, pc: { party: true } });
    const result = await container.game.deposit(userId, owned);
    const notices = { deposited: "📥 " + name + " foi guardado no PC.", last: "Você não pode ficar sem nenhum Pokémon na equipe.", "not-in-party": name + " já está no PC.", "box-full": "A CAIXA está cheia." };
    return present(session, interaction, { notice: notices[result], pc: result === "deposited" ? { pick: owned.id } : { party: true } });
  }
  const result = await container.game.withdraw(userId, owned);
  const notices = { added: "📤 " + name + " entrou na equipe.", "party-full": "Sua equipe já tem 6 Pokémon.", already: name + " já está na equipe.", daycare: name + " está na Day-Care da Route 5." };
  return present(session, interaction, { notice: notices[result], pc: result === "added" ? { party: true, pick: owned.id } : {} });
}

/** Confirmou a janela do perfil: as palavras ficam salvas e o script da moça do Centro Pokémon continua. */
/** A quantidade digitada no Poké Mart: compra ou vende na hora (ou explica o limite). */
async function quantitySubmit(interaction: ModalSubmitInteraction, userId: string, mode: "buy" | "sell", item: string, container: Container): Promise<void> {
  await withCampaignLock(userId, async () => {
    const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
    if ("error" in opened) return;
    const limit = await martLimit(opened, mode, item);
    if (!limit) return present(opened, interaction, opened.state.script?.pause?.kind === "mart" ? { mart: { mode } } : {});
    const typed = interaction.fields.getTextInputValue("qty").trim();
    const quantity = /^\d+$/.test(typed) ? Number(typed) : NaN;
    if (!(quantity >= 1 && quantity <= limit.max)) {
      const why = mode === "buy" ? (limit.max < MART_MAX ? " (é o que o seu dinheiro paga)" : " (o máximo por compra, como no jogo)") : limit.max < MART_MAX ? " (é o que você tem)" : " (o máximo por venda, como no jogo)";
      return present(opened, interaction, { notice: "✏️ Digite um número de 1 a " + limit.max + why + ".", mart: { mode, item } });
    }
    return mode === "buy" ? buy(opened, interaction, item, quantity) : sell(opened, interaction, item, quantity);
  });
}

async function easyChatSubmit(interaction: ModalSubmitInteraction, userId: string, container: Container): Promise<void> {
  await withCampaignLock(userId, async () => {
    const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
    if ("error" in opened) return;
    if (opened.state.script?.pause?.kind !== "easychat") {
      await interaction.deferUpdate();
      return;
    }
    submitEasyChat(opened.state, [0, 1, 2, 3].map((index) => interaction.fields.getTextInputValue("w" + index)));
    await kept(opened, () => resumeScript(opened.host));
    await present(opened, interaction);
  });
}

/** As palavras escritas numa janela dos sistemas de Hoenn. */
async function emeraldWords(interaction: ModalSubmitInteraction, userId: string, count: number, container: Container): Promise<void> {
  await withCampaignLock(userId, async () => {
    const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
    if ("error" in opened) return;
    const words = Array.from({ length: count }, (_, index) => interaction.fields.getTextInputValue("w" + index));
    const answer = await kept(opened, () => emeraldAct(opened, ["words"], words));
    await present(opened, interaction, answer.notice ? { notice: answer.notice } : {});
  });
}

async function boxNameSubmit(interaction: ModalSubmitInteraction, userId: string, box: number, container: Container): Promise<void> {
  await withCampaignLock(userId, async () => {
    const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
    if ("error" in opened) return;
    if (opened.state.script?.pause?.kind !== "pc") {
      await interaction.deferUpdate();
      return;
    }
    const typed = interaction.fields.getTextInputValue("name");
    setPcBox(opened.state, box, { name: typed });
    const name = pcBoxName(opened.state, box);
    const dropped = cleanNickname(typed).slice(0, PC_BOX_NAME_LENGTH).trim() !== typed.trim().slice(0, PC_BOX_NAME_LENGTH).trim() ? " Os símbolos que o jogo não tem ficaram de fora." : "";
    await present(opened, interaction, { pc: { box }, notice: "✏️ A caixa agora se chama **" + name + "**." + dropped });
  });
}

export const playButton = defineButton({
  prefix: PREFIX,
  execute: (interaction, args, container) => handle(interaction, args, container),
  async modal(interaction, [userId, action, item, extra], container) {
    if (interaction.user.id !== userId || !userId || !["nickset", "ecset", "buyset", "sellset", "pcnameset", "mailset", "emw"].includes(action ?? "")) return;
    if (action === "emw") return emeraldWords(interaction, userId, Number(item) || 0, container);
    if (action === "mailset") return mailSubmit(interaction, userId, Number(item) || 0, extra ?? "", container);
    if (action === "ecset") return easyChatSubmit(interaction, userId, container);
    if (action === "pcnameset") return boxNameSubmit(interaction, userId, Number(item) || 0, container);
    if (action === "buyset" || action === "sellset") return quantitySubmit(interaction, userId, action === "buyset" ? "buy" : "sell", item ?? "", container);
    await withCampaignLock(userId, async () => {
      const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
      if ("error" in opened) return;
      const pause = opened.state.script?.pause;
      if (pause?.kind !== "nickname") {
        await interaction.deferUpdate();
        return;
      }
      // só o que o teclado de nomes do jogo tem (sem * _ ` ~ | #, que viram formatação no Discord)
      const typed = interaction.fields.getTextInputValue("name");
      const nickname = cleanNickname(typed);
      const found = await container.pokemon.findById(pause.pokemonId);
      // com a janela aberta ele pode ter ido numa troca: o nome só muda se ainda é do jogador
      const owned = found?.ownerId === userId ? found : undefined;
      if (nickname && owned) await container.pokemon.update(owned.id, { nickname });
      if (owned && opened.state.region) televiseNickname(opened.host, owned.id, nickname);
      await kept(opened, () => resumeScript(opened.host));
      if (!owned) return present(opened, interaction, { notice: "⚠️ Esse Pokémon não está mais com você." });
      const species = container.gameData.species(owned.data.species);
      const dropped = typed.trim() && nickname !== typed.trim().slice(0, 10) ? " Os símbolos que o jogo não tem (como * _ ` ~ | #) ficaram de fora." : "";
      const notice = nickname ? ("✏️ " + container.emojis.pokemon(owned.data.species) + " " + (species?.displayName ?? "Pokémon") + " agora se chama **" + nickname + "**." + dropped).replace("  ", " ") : typed.trim() ? "✏️ O apelido só tinha símbolos que o jogo não tem: o Pokémon ficou com o nome da espécie." : undefined;
      await present(opened, interaction, notice ? { notice } : {});
    });
  },
});

/** Quem pediu a tela do jogo (o .jogar com ponto, o /jogar): nada aqui depende da mensagem do comando. */
export interface PlayRequest {
  client: Client;
  userId: string;
  /** O username do Discord (o save e o nome do tópico usam). */
  username: string;
  guild: Guild | null;
  guildId: string | null;
  /** O canal onde o comando foi usado. */
  channel: (ChannelLike & { isSendable(): boolean; send?: (payload: V2Payload) => Promise<Message> }) | null;
  /** Responder no próprio canal do comando (o .jogar dentro do tópico responde à mensagem); sem isso, manda no canal. */
  replyHere?: (payload: V2Payload) => Promise<Message>;
  /** Dono do bot ou quem gerencia o servidor: recebe a dica de como escolher o canal de jogo. */
  admin?: boolean;
}

export type PlayResult = { error: string } | { message: Message; threadId?: string; moved: boolean; created: boolean; hint?: string };

/** A dica para a administração quando o servidor ainda não escolheu o canal de jogo. */
export function gameChannelHint(prefix: string): string {
  return "-# ⚙️ Dica para a administração: `" + prefix + "adm canais jogo #canal` escolhe o canal onde os tópicos de jogo nascem (cada jogador ganha o seu tópico lá).";
}

/**
 * Abre a tela do jogo no tópico do jogador ("Jogo de <username>", aberto ou reaproveitado; desarquiva se precisar) e apaga a
 * tela anterior: uma tela só por jogador. Sem tópico (sem servidor ou sem permissão), a tela vai no próprio canal.
 */
export async function openGame(container: Container, request: PlayRequest): Promise<PlayResult> {
  const { userId, client, guild, channel } = request;
  const prefix = container.config.discord.prefix;
  return withCampaignLock(userId, async (): Promise<PlayResult> => {
    const opened = await openSession(container, userId, request.username, request.guildId, guild);
    if ("error" in opened) return { error: opened.error };
    await expireIfIdle(container, userId);
    if (await container.battles.get(userId)) return { error: "Você está numa batalha. Use `" + prefix + "batalha` para voltar a ela." };
    if (opened.state.battle || opened.state.battleResult) await kept(opened, () => settleBattle(opened));
    if (opened.state.region) await televiseRival(opened.host);
    markJourneySeen(opened.state);
    let notice = (await catchUpJourney(opened))?.notice;
    if (opened.state.travel && !opened.state.travel.hold && Date.now() >= opened.state.travel.until) {
      const travel = opened.state.travel;
      opened.state.travel = undefined;
      // encontro que ficou para trás (o bot reiniciou no meio da caminhada) não volta
      const result = travel.arrival.kind === "encounter" ? {} : await kept(opened, () => arrive(opened.host, travel.arrival));
      if (result.closed) notice = result.closed;
      else if (result.soon) notice = "🚧 **" + result.soon + "** chega em breve!";
    }
    // o Continuar do jogo (TryStartQuestLogPlayback): voltando depois de um tempo, "Da última vez…" antes do mapa
    const recap = questLogDue(opened.state) ? await questLogScreen(opened, notice) : undefined;
    noteQuestLogActivity(opened.state);
    const payload = recap ?? (await buildScreen(opened, notice ? { notice } : {}));
    const previous = await container.campaigns.get(userId).catch(() => undefined);
    const place = guild ? await ensurePlayerThread(container, guild, { id: userId, username: request.username }, channel) : undefined;
    const moved = Boolean(place && place.thread.id !== channel?.id);
    // a tela foi para o tópico (novo ou de antes) longe de onde o jogador digitou: marca ele lá, para o Discord avisar
    const marked = moved && notifyMode(opened.state) !== "off" ? { ...payload, components: [new TextDisplayBuilder().setContent("<@" + userId + ">"), ...payload.components], allowedMentions: { users: [userId] } } : payload;
    const sent = place && (moved || !request.replyHere) ? await place.thread.send(marked) : request.replyHere ? await request.replyHere(payload) : channel?.isSendable() && channel.send ? await channel.send(payload) : undefined;
    if (!sent) return { error: "Não consegui abrir a tela do jogo aqui." };
    await saveSession(opened, { channelId: sent.channelId, messageId: sent.id });
    await retireScreen(client, previous, sent.id);
    // a administração fica sabendo como escolher o canal de jogo (no tópico novo) ou por que o tópico não abriu
    if (request.admin && place?.created && !place.configured) await place.thread.send({ content: gameChannelHint(prefix), allowedMentions: { parse: [] }, flags: MessageFlags.SuppressNotifications }).catch(() => undefined);
    const hint = request.admin && !place && guild && container.playerThreads ? "-# ⚙️ Dica para a administração: não consegui criar o tópico de jogo aqui. O bot precisa de **Criar tópicos públicos** e **Enviar mensagens em tópicos** neste canal (ou escolha outro com `" + prefix + "adm canais jogo #canal`)." : undefined;
    return { message: sent, ...(place ? { threadId: place.thread.id } : {}), moved, created: Boolean(place?.created), ...(hint ? { hint } : {}) };
  });
}

export default defineCommand({
  name: "jogar",
  description: "Abre o jogo no seu tópico de jogo: o mapa onde você está e tudo o que dá para fazer (andar, falar, entrar nos lugares).",
  aliases: ["play", "jogo", "mapa"],
  async execute({ message, container }) {
    const admin = container.permissions.isOwner(message.author.id) || Boolean(message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
    const result = await openGame(container, {
      client: message.client,
      userId: message.author.id,
      username: message.author.username,
      guild: message.guild,
      guildId: message.guildId,
      channel: message.channel,
      replyHere: (payload) => message.reply(payload),
      admin,
    });
    if ("error" in result) {
      await message.reply(errorNotice(result.error));
      return;
    }
    // chamou de outro canal: uma resposta discreta que some (com o comando), e o jogo segue no tópico
    if (result.moved && result.threadId) await pointTo(message, "🎮 Seu jogo está em <#" + result.threadId + ">." + (result.hint ? "\n" + result.hint : ""));
    else if (result.hint) await pointTo(message, result.hint, 30_000);
  },
});
