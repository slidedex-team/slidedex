import { advanceClock, formatClock, gameTime, type ClockTime } from "../../domain/clock.js";
import { renderWallClock } from "../clock-render/index.js";
import { HOENN_STARTERS } from "./emerald.js";
import { plantFromBag, updateTrees } from "./emerald/berries.js";
import { berryOf } from "./emerald/berryData.js";
import { canEnter } from "./emerald/frontier.js";
import { inBattlePike } from "./emerald/pike.js";
import { CONTEST_NAMES, contestEligibility } from "./emerald/contest.js";
import { safariSteps } from "./emerald/safari.js";
import { emeraldScreen } from "./emerald/screens.js";
import { visitorClass } from "./emerald/visitingHouse.js";
import { discordId, gameOf, inRegion, regionOf } from "../../db/saves.js";
import type { RegionId } from "../../domain/games.js";
import { notTheTimeText } from "./itemAdvice.js";
import { withCampaignLock } from "./lock.js";
import { remember } from "../../core/boundedMap.js";
import { currentEvent, currentOutbreak, describeEvent, eventTitle } from "../events/service.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  type Guild,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { atomic } from "../../db/atomic.js";
import { customId } from "../../core/interactions/types.js";
import type { CampaignRow, TrainerRow } from "../../db/schema.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createDaycareEgg, createGiftEgg, daycareCompatibility, hatchEgg } from "../../domain/pokemon/egg.js";
import { randomCall, cryptoRng } from "../../domain/pokemon/rng.js";
import { syncGameRng } from "./gameRng.js";
import { renderHatchClip } from "../egg/hatchScene.js";
import { genderFromPersonality, isShiny } from "../../domain/personality.js";
import { natureFromPersonality } from "../../domain/stats.js";
import { busyImage } from "../../core/interactions/busy.js";
import { gainExperience } from "../../domain/pokemon/experience.js";
import { boxMonToMon, healed, maxPp, PARTY_SIZE } from "../trainers/TrainerService.js";
import { RIVAL_NAME, towerPokemon, trainerCatalog, whiteOutLoss } from "../battle/npcBattle.js";
import { adjustFriendship } from "../../domain/battle/friendship.js";
import { monSizeHash } from "./sizeRecord.js";
import { currentHpOf } from "../../domain/evolution/stats.js";
import { abilityOf } from "../../domain/pokemon/stats.js";
import type { PokemonInstance, Rng } from "../../domain/pokemon/types.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { pageButtons, pagedSelect, selectMenu, type PickOption } from "../ui/picker.js";
import { BLACK_FLUTE_FLAG, grassRoute, mapEntry, menuRoutes, reachable, RIVAL_EMOJI, routeTo, search, settle, speakerOf, travelMs, WHITE_FLUTE_FLAG, wildEncounters, type Route } from "./engine.js";
import { hoennTag } from "./hoennPeople.js";
import { npcEmoji, placeEmoji, placeOf } from "./overworldEmojis.js";
import { numbered, unnumbered } from "./labels.js";
import { NOTIFY_MODES, notifyMode, type NotifyMode } from "../playerThreads/modes.js";
import { updatePerDay } from "./emerald/daily.js";
import { martPrice } from "./emerald/tvEvents.js";
import { noteBagItem } from "./emerald/decorEffects.js";
import type { TrainerRecords } from "./emerald/tvMix.js";
import { televisedOutbreak } from "./emerald/tv.js";
import { friendsOf, isWaldaUnlocked } from "./emerald/walda.js";
import { chosenDecoration, decorText, type DecorPause } from "./emerald/decorating.js";
import { DECOR_ACTIONS, decorCategories, decorDescription, decorItems, renderDecorating, renderDecorShop } from "./emerald/decorScreen.js";
import { decorationOf } from "./emerald/secretBaseData.js";
import { cameraFor, composeOverworld, onScreen, playerGraphics, renderOverworld, shortLabel, type MapLabel, sprite } from "./render.js";
import { isHmMove } from "../../domain/evolution/index.js";
import { inLight, lightReach, enteredHallOfFame, formatText, giveEventTickets, hasFlag, type VisitingTrainer, moveId, profileOf, runSilently, SAFARI_FLAG, sceneObjects, setFlag, snapshot, type FieldParty, type ScriptHost } from "./script.js";
import { closedText } from "../moderation/moderation.js";
import { originalTrainer } from "../pokemon/originalTrainer.js";
import { daycareIds, newGame, newHoennGame, upgradeState, type CampaignState, type HallOfFameTeam, type Facing, type Position, type FieldAbilities, type FieldMove, type HpShare, type Journey, type SceneFrame, type ScriptPause, type SecretBase } from "./state.js";
import { cleanNickname } from "../../domain/pokemon/nickname.js";
import { pyramidPlace, withPyramid } from "./emerald/pyramid.js";
import { withTrainerHill } from "./emerald/trainerHill.js";
import { fieldActions, fieldMoveBadges, flyMapDestinations, useFieldAction } from "./field.js";
import { needsForget, relearnableMoves, tutorCheck } from "./tutor.js";
import { lookCode, lookSuffix, playerArt } from "../look/catalog.js";
import { LIMITS as MINIGAME_LIMITS, TITLES as MINIGAME_TITLES } from "../minigames/info.js";
import { TYPE_LABELS } from "../presentation/labels.js";
import { isOutdoors, loadWorld, mapLabel, type WorldMap } from "./world.js";
import { spindaPic } from "../sprites/spinda.js";
import { currentMapsec, IN_GAME_TRADE } from "../pokemon/metLocation.js";
import { canJourney, JOURNEY_QUEUE, JOURNEY_VIA_NAMES, journeyOptions, journeyPlaces, journeyPreview, placeByKey, planJourney, reachedJourney, routeNames, seedVisited } from "./journey.js";
import { renderShopScreen } from "../shop-render/index.js";
import { addBagItem, canAddBagItem, grantPocketCases } from "../items/bagSpace.js";
import { renderSlotScreen, type SlotPhase } from "../slots-render/index.js";
import { cutsceneFrame, type CutsceneId } from "./cutscenes.js";
import { renderDiplomaScreen } from "../diploma-render/index.js";
import { renderHofAnimation, renderHofPcScreen, type HofMon } from "../hall-of-fame-render/index.js";
import { renderCredits, renderEmeraldCredits } from "../credits-render/index.js";
import { renderEmeraldStarterClip, renderEmeraldStarterScreen } from "../hoenn-render/starter.js";
import { renderOptionScreen } from "../hoenn-render/field.js";
import { WINDOW_FRAMES, type GameArt } from "../hoenn-render/kit.js";
import { gifEnding } from "../battle/turnAnimation.js";
import { Icon, ICON_NAMES, LINES, MAX_BET, Payout, PAYOUTS, visibleIcons, type SlotMachine } from "./slots.js";
import { layoutPc } from "../trainers/pcSlots.js";
import { pcDefaultWallpaper, PC_BOX_COUNT, PC_BOX_NAME_LENGTH, PC_BOX_SIZE, PC_TEXT, PC_WALLPAPERS, renderPcScreen, type PcCursor, type PcMon } from "../pc-render/index.js";
import { EGG_FRONT, EGG_ICON, hpOf, partyScreenMon, STATUS_LABELS } from "../trainers/presentParty.js";
import { PARTY_DESCRIPTIONS, renderPartyScreen } from "../party-render/index.js";
import { renderSummaryScreen } from "../summary-render/index.js";
import { summaryMon } from "../pokemon/summary.js";
import { renderItemPcScreen, renderPcFieldScreen, type MultichoiceWindow } from "../pc-render/menus.js";
import { renderBagScreen } from "../bag-render/index.js";
import { canHold } from "../items/heldItems.js";
import { attachMail, IN_GAME_TRADE_MAIL, isMail, MAIL_TEXT, mailbox, newMail, PC_MAIL_SLOTS, whatToDoWith } from "../mail/mail.js";
import { mailScreen } from "../mail/present.js";
import { renderMailboxScreen, renderMailScreen } from "../mail-render/index.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { monMention } from "../pokemon/monEmoji.js";
import { hoennCount, HOENN_DEX_COMPLETE, KANTO_DEX_COUNT, kantoCount, nationalCount, pokedexFlags } from "../pokedex/dex.js";
import { helpOpenButton, mapHelpContext, screenHelpContext } from "../help/index.js";
import { highlightNames } from "../presentation/highlightNames.js";
import { guildChats } from "../unionRoomChat/service.js";
import { wirelessCard } from "../unionRoomChat/wireless.js";
import { mysteryGiftHost } from "../mysteryGift/host.js";
import { mysteryGiftEnabled } from "../mysteryGift/script.js";
import { giftLines, giftsOf } from "../gifts/gifts.js";
import { flyMapImage } from "../region-map-render/campaignMap.js";
import { isLinkRoom, linkedWith, linkModeOf, MODE_LABELS } from "./cableClub.js";
import { avatarOf, faceToward, freeSpot, isPresent, MEET_KEY, MEET_NEED_TWO_MONS, meetDestination, meetGreeting, meetProblem, meetWindow, NO_MEET_MAPS, PLAYER_OBJECT, playerSpot, travelerSpot, type PlayerSpot } from "./meet.js";
import { sightingIn, sightingLine, sightingName } from "../sighting/service.js";
import { hpPercent, sightingBusy, type Sighting } from "../sighting/rules.js";
import { raidClaims, raidIn, raidLine, raidName } from "../raid/service.js";
import { hpBar } from "../emojis/hpBarEmojis.js";
import { RAID_ROOM, raidCrowd, raidPercent, raidPool, type Raid, type RaidClaim } from "../raid/rules.js";
import { clip } from "../../shared/text.js";

export { highlightNames };

export const PREFIX = "jg";

export { withCampaignLock };

export interface Session {
  container: Container;
  userId: string;
  playerName: string;
  trainer: TrainerRow;
  state: CampaignState;
  host: ScriptHost;
  /** Servidor onde o jogo foi aberto: os outros jogadores que são dele aparecem com o nome no mapa. */
  guild?: Guild | null;
  /** A tela mostrada tem um GIF que toca uma vez: a mesma tela com a imagem parada, para trocar quando ele acabar. */
  still?: { payload: V2Payload; delayMs: number };
}

/**
 * gPlayerParty: durante um desafio do Battle Frontier é a cópia dos escolhidos, com ids negativos; fora dele, a equipe.
 */
async function activeParty(container: Container, userId: string, state: CampaignState): Promise<{ id: number; data: PokemonInstance }[]> {
  const team = state.frontier?.team;
  return team ? team.map((data, index) => ({ id: -1 - index, data })) : container.pokemon.party(userId);
}

async function updateActive(container: Container, state: CampaignState, id: number, patch: Partial<PokemonInstance>): Promise<void> {
  if (id < 0) Object.assign(state.frontier!.team![-1 - id]!, patch);
  else await container.pokemon.update(id, patch);
}

/** A equipe como o campo vê enquanto o jogador anda (HP atual e quem está envenenado). */
export async function fieldParty(session: Session): Promise<FieldParty> {
  const { container, userId, state } = session;
  // ovos não andam envenenados nem contam para desmaiar (e a amizade deles é o contador de chocar)
  const [all, bag] = await Promise.all([activeParty(container, userId, state), container.bag.get(userId)]);
  const party = all.filter((owned) => !owned.data.isEgg);
  const eggs = all.flatMap((owned, index) => (owned.data.isEgg ? [{ id: owned.id, index, cycles: owned.data.friendship }] : []));
  // o primeiro da equipe ser um ovo desliga a habilidade dele nos encontros
  const first = all[0]?.data.isEgg ? undefined : all[0]?.data;
  const species = first ? container.gameData.species(first.species) : undefined;
  return {
    mons: party.map((owned) => ({ id: owned.id, name: pokemonName(container, owned.data), level: owned.data.level, hp: currentHpOf(container.gameData, owned.data), poisoned: owned.data.status === "poison" || owned.data.status === "toxic" })),
    friendshipTicks: 0,
    hasVsSeeker: (bag[VS_SEEKER_ITEM] ?? 0) > 0,
    ...(first ? { lead: { ...(species ? { ability: abilityOf(first, species) } : {}), heldItem: first.heldItem } } : {}),
    ...(eggs.length ? { eggs } : {}),
  };
}

/**
 * Grava o que a caminhada fez com a equipe: o HP tirado pelo veneno, quem desmaiou com ele
 * (FaintFromFieldPoison: perde o status e a amizade cai) e a amizade de andar (AdjustFriendship
 * FRIENDSHIP_EVENT_WALKING: +1 com 50% de chance para cada Pokémon a cada 128 passos).
 */
export async function saveFieldParty(session: Session, field: FieldParty, rng: Rng): Promise<void> {
  const { container, userId } = session;
  const data = container.gameData;
  const party = await activeParty(container, userId, session.state);
  // ShouldSkipFriendshipChange: no Battle Frontier a amizade não muda
  const friendly = !session.state.frontier?.team;
  const here = currentMapsec(session.host.world, session.state.map);
  const poisonLog: { id: number; lost: number }[] = [];
  for (const owned of party) {
    if (owned.data.isEgg) {
      const egg = field.eggs?.find((entry) => entry.id === owned.id);
      if (egg && egg.cycles !== owned.data.friendship) await container.pokemon.update(owned.id, { friendship: egg.cycles });
      continue;
    }
    const mon = field.mons.find((entry) => entry.id === owned.id);
    const before = { hp: currentHpOf(data, owned.data), status: owned.data.status, friendship: owned.data.friendship };
    const instance = { ...owned.data };
    if (mon && mon.hp !== before.hp) instance.hp = mon.hp;
    if (mon?.poisoned && mon.hp < before.hp) poisonLog.push({ id: owned.id, lost: before.hp - mon.hp });
    if (mon?.fainted) {
      instance.status = null;
      if (friendly) adjustFriendship(data, instance, "faint-large");
    }
    for (let tick = 0; friendly && tick < field.friendshipTicks; tick++) {
      if (randomCall(rng) & 1) continue;
      adjustFriendship(data, instance, "walking", here);
    }
    if (instance.hp !== owned.data.hp || instance.status !== before.status || instance.friendship !== before.friendship) {
      await updateActive(container, session.state, owned.id, { hp: instance.hp, status: instance.status, friendship: instance.friendship });
    }
  }
  if (poisonLog.length) session.state.poisonLog = poisonLog;
  else delete session.state.poisonLog;
}

/** PSN_STEP_FREQUENCY (stepCounters.poison % 5): a cada 5 passos quem está envenenado perde 1 HP. */
const POISON_STEPS = 5;

/**
 * O rodapé do mapa: o que está acontecendo com o jogador, como no jogo (o Pokémon envenenado perdendo HP a cada 5
 * passos, o Surf e o placar da Safari Zone).
 */
async function fieldNotes(session: Session): Promise<string[]> {
  const { container, userId, state } = session;
  const notes: string[] = [];
  const party = await activeParty(container, userId, state);
  // o menu POKéMON é o único jeito de ver a equipe dentro da Battle Pike
  if (inBattlePike(state.map)) notes.push(...party.map((owned) => challengeNote(container, owned.data)));
  const next = POISON_STEPS - (state.stepCounters?.poison ?? 0);
  for (const owned of party) {
    if (owned.data.isEgg || (owned.data.status !== "poison" && owned.data.status !== "toxic")) continue;
    const { hp, maxHp } = hpOf(container, owned.data);
    if (hp <= 0) continue;
    const lost = state.poisonLog?.find((entry) => entry.id === owned.id)?.lost;
    notes.push(
      "☠️ " + monMention(container, owned.data.species, pokemonName(container, owned.data)) + " está envenenado · " + hp + "/" + maxHp + " HP" +
        (lost ? " · perdeu " + lost + " HP no caminho" : "") +
        " · perde 1 HP a cada " + POISON_STEPS + " passos (o próximo em " + next + (next === 1 ? " passo)" : " passos)"),
    );
  }
  const surfer = state.surfing ? session.host.abilities?.moves.surf : undefined;
  if (surfer) notes.push("🌊 Surfando com **" + surfer + "**");
  // DrawSafariZoneStatsWindow: Safari Balls e os passos que faltam
  if (hasFlag(state, SAFARI_FLAG)) notes.push("🎯 Safari Balls: " + Number(state.vars.SLIDEDEX_SAFARI_BALLS ?? 0) + " · 👣 " + Number(state.vars.SLIDEDEX_SAFARI_STEPS ?? 0) + "/" + safariSteps(state) + " passos");
  return notes;
}

function challengeNote(container: Container, pokemon: PokemonInstance): string {
  const { hp, maxHp } = hpOf(container, pokemon);
  const status = hp <= 0 ? "desmaiado" : pokemon.status ? STATUS_LABELS[pokemon.status] : undefined;
  return "⚔️ " + monMention(container, pokemon.species, pokemonName(container, pokemon)) + " · " + hp + "/" + maxHp + " HP" + (status ? " · " + status : "");
}

/** Golpes de campo que a equipe sabe (com a insígnia que libera), as varas e os itens de campo da mochila. */
export async function fieldAbilities(session: Session): Promise<FieldAbilities> {
  return abilitiesOf(session.container, session.userId, session.state);
}

/** O mesmo, sem a sessão aberta (o site recebe isso para montar a viagem). */
export async function abilitiesOf(container: Container, userId: string, state: CampaignState): Promise<FieldAbilities> {
  const [party, bag] = await Promise.all([activeParty(container, userId, state), container.bag.get(userId)]);
  const moves: FieldAbilities["moves"] = {};
  for (const [move, badge] of Object.entries(fieldMoveBadges(state)) as [FieldMove, string | null][]) {
    if (badge && !state.flags.includes(badge)) continue;
    const mon = party.find((owned) => !owned.data.isEgg && owned.data.moves.some((slot) => slot.move === move));
    if (mon) moves[move] = pokemonName(container, mon.data);
  }
  const has = (item: string) => (bag[item] ?? 0) > 0;
  // o ITEM_ITEMFINDER fica na mochila como dowsing-machine (o nome do PokéAPI)
  const hasItem = (key: string) => has(container.gameData.item(key)?.name ?? key);
  const shareHp = hpSharesOf(container, party);
  return { moves, rods: (["old-rod", "good-rod", "super-rod"] as const).filter(has), items: ["vs-seeker", "itemfinder", "escape-rope", "wailmer-pail", "pokeblock-case"].filter(hasItem), ...(shareHp.length ? { shareHp } : {}) };
}

const SHARE_HP_MOVES = ["soft-boiled", "milk-drink"] as const;

/**
 * Softboiled e Milk Drink (fldeff_softboiled.c): quem dá sabe o golpe e tem mais de 1/5 do HP máximo
 * (SetUpFieldMove_SoftBoiled); quem recebe é outro, está de pé e não tem o HP cheio (Task_TryUseSoftboiledOnPartyMon).
 */
function hpSharesOf(container: Container, party: readonly { id: number; data: PokemonInstance }[]): HpShare[] {
  const mons = party.filter((owned) => !owned.data.isEgg);
  return mons.flatMap((owned) => {
    const move = SHARE_HP_MOVES.find((name) => owned.data.moves.some((slot) => slot.move === name));
    const { hp, maxHp } = hpOf(container, owned.data);
    if (!move || hp <= Math.floor(maxHp / 5)) return [];
    const targets = mons
      .filter((other) => {
        const { hp: otherHp, maxHp: otherMax } = hpOf(container, other.data);
        return other.id !== owned.id && otherHp > 0 && otherHp < otherMax;
      })
      .map((other) => ({ id: other.id, name: pokemonName(container, other.data) }));
    return targets.length ? [{ move, user: { id: owned.id, name: pokemonName(container, owned.data) }, targets }] : [];
  });
}

export const REPELS = new Set(["repel", "super-repel", "max-repel"]);
export const VS_SEEKER_ITEM = "vs-seeker";
/** Valor da opção do menu que liga o VS Seeker. */
export const VS_SEEKER_KEY = "vs-seeker";

/** FieldUseFunc_Repel: só funciona se o anterior já acabou; os passos vêm do holdEffectParam (100, 200, 250). */
export async function useRepel(container: Container, userId: string, item: string): Promise<string> {
  return withCampaignLock(userId, async () => {
    const data = container.gameData.item(item);
    const row = await container.campaigns.get(userId);
    if (!data || !row) return notTheTimeText(userId);
    const state = row.state;
    if (Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0) > 0) return "Mas o efeito de um Repel usado antes ainda continua.";
    const used = await atomic(container, async () => {
      if (!(await container.bag.take(userId, item, 1))) return false;
      noteBagItem(state, item);
      state.vars.VAR_REPEL_STEP_COUNT = data.holdEffectParam;
      state.lastRepel = { item, steps: data.holdEffectParam };
      await container.campaigns.save(userId, state);
      return true;
    });
    if (!used) return "Você não tem **" + data.displayName + "**.";
    return "Você usou **" + data.displayName + "**. Pokémon selvagens mais fracos que o primeiro da sua equipe vão fugir por " + data.holdEffectParam + " passos." + (state.options?.autoRepel ? " Quando acabar, outro é usado sozinho (Repel automático)." : "");
  });
}

export const GLASS_FLUTES = new Set(["white-flute", "black-flute"]);

/**
 * FieldUseFunc_BlackWhiteFlute (item_use.c): a White Flute liga FLAG_SYS_WHITE_FLUTE_ACTIVE e desliga a da Black (e o
 * contrário); a flauta não sai da mochila e o efeito acaba ao trocar de mapa (ClearTempFieldEventData).
 */
export async function useGlassFlute(container: Container, userId: string, item: string): Promise<string> {
  return withCampaignLock(userId, async () => {
    const data = container.gameData.item(item);
    const row = await container.campaigns.get(userId);
    if (!data || !row || !GLASS_FLUTES.has(data.name)) return notTheTimeText(userId);
    const state = row.state;
    const white = data.name === "white-flute";
    state.flags = state.flags.filter((flag) => flag !== WHITE_FLUTE_FLAG && flag !== BLACK_FLUTE_FLAG);
    state.flags.push(white ? WHITE_FLUTE_FLAG : BLACK_FLUTE_FLAG);
    await container.campaigns.save(userId, state);
    return "Você usou a **" + data.displayName + "**. " + (white ? "Os Pokémon selvagens vão ser atraídos." : "Os Pokémon selvagens vão ser afastados.");
  });
}

/** Itens que a mochila usa direto no mapa (o item e a opção do menu de campo): ItemUseOutOfBattle_EscapeRope e ItemUseOutOfBattle_Itemfinder (item_use.c). */
export const FIELD_BAG_ITEMS = new Map([
  ["escape-rope", "escape-rope"],
  ["dowsing-machine", "itemfinder"],
  ["wailmer-pail", "wailmer-pail"],
  ["pokeblock-case", "pokeblock-case"],
]);

/** A tela do jogo que o uso pela mochila redesenha (a mensagem guardada no save). */
export interface FieldItemScreen {
  channelId: string;
  messageId: string;
  payload: V2Payload;
  still?: { payload: V2Payload; delayMs: number };
}

/**
 * Escape Rope e Itemfinder escolhidos na mochila: o jogo fecha a mochila e faz o mesmo que o menu de campo (a corda só
 * onde o mapa deixa, CanUseEscapeRopeOnCurrMap; fora disso PrintNotTheTimeToUseThat). Devolve o aviso da mochila e a
 * tela do jogo nova, para quem chamou editar a mensagem do jogo.
 */
export async function useFieldItemFromBag(container: Container, userId: string, playerName: string, guildId: string | null, guild: Guild | null, item: string): Promise<{ notice: string; screen?: FieldItemScreen; refused?: true }> {
  const notTheTime = { notice: notTheTimeText(userId), refused: true as const };
  return withCampaignLock(userId, async () => {
    const row = await container.campaigns.get(userId);
    if (!row || (await container.battles.get(userId))) return notTheTime;
    const session = await openSession(container, userId, playerName, guildId, guild);
    if ("error" in session) return { notice: session.error };
    const { state } = session;
    if (state.script || state.battle || state.battleResult || state.travel) return notTheTime;
    if (berryOf(item)) {
      if (!(await plantFromBag(session.host, item))) return notTheTime;
    } else {
      session.host.abilities = await fieldAbilities(session);
      const key = "f:" + (FIELD_BAG_ITEMS.get(item) ?? item);
      if (!fieldActions(session.host).some((action) => action.key === key)) return notTheTime;
      const used = await useFieldAction(session.host, key, session.host.rng ?? cryptoRng);
      if (used.notice) return { notice: used.notice };
    }
    await saveSession(session);
    const label = container.gameData.item(item)?.displayName ?? item;
    const notice = "Você usou o **" + label + "**. Veja na tela do jogo.";
    if (!row.channelId || !row.messageId) return { notice };
    const payload = await buildScreen(session);
    return { notice, screen: { channelId: row.channelId, messageId: row.messageId, payload, ...(session.still ? { still: session.still } : {}) } };
  });
}

export function itemNameOf(constant: string): string {
  return constant.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-");
}

function makeHost(container: Container, trainer: TrainerRow, playerName: string, state: CampaignState, guildId: string | null): ScriptHost {
  const data = container.gameData;
  const userId = trainer.userId;
  const rng = syncGameRng(state);
  const playerOt = { name: playerName, gender: trainer.gender === "female" ? ("female" as const) : ("male" as const) };
  const world = withTrainerHill(withPyramid(loadWorld(state.region), state), state);
  const versionGroup = gameOf(userId);
  const female = trainer.gender === "female";
  // BufferRivalName do Emerald: o rival é a outra criança (May para o Brendan, Brendan para a May)
  const rivalName = state.region ? (female ? "Brendan" : "May") : RIVAL_NAME;
  return {
    world,
    state,
    rng,
    playerName,
    rivalName,
    speakerOf: (gfx) => speakerOf(gfx, rivalName, state.region),
    female,
    gameData: data,
    itemName: (constant) => data.item(itemNameOf(constant))?.displayName ?? itemNameOf(constant),
    speciesDex: (constant) => data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex,
    speciesName: (dex) => data.species(dex)?.displayName ?? "???",
    speciesHeight: (dex) => data.species(dex)?.heightDm,
    async addItem(constant, quantity) {
      const item = data.item(itemNameOf(constant));
      if (!item) return false;
      const bag = await container.bag.get(userId);
      const first = (item.pocket === "key-items" || /^hm\d/.test(item.name)) && !bag[item.name];
      // AddBagItem (pokefirered item.c:201): pilha até 999, espaço no bolso para um tipo novo e a TM Case / Berry Pouch
      if (!(await addBagItem(container, userId, item.name, quantity))) return false;
      // AddBagItem: a Berry Pouch liga FLAG_SYS_GOT_BERRY_POUCH (item.c:249)
      if (!state.region && (item.pocket === "berries" || item.name === "berry-pouch")) setFlag(state, "FLAG_SYS_GOT_BERRY_POUCH");
      if (first) container.activity?.({ kind: "key-item", userId, item: item.name });
      return true;
    },
    async removeItem(constant, quantity) {
      const item = data.item(itemNameOf(constant));
      return item ? container.bag.take(userId, item.name, quantity) : false;
    },
    async hasItem(constant, quantity) {
      const item = data.item(itemNameOf(constant));
      return item ? ((await container.bag.get(userId))[item.name] ?? 0) >= quantity : false;
    },
    async itemSpace(constant, quantity) {
      return canAddBagItem(data, await container.bag.get(userId), itemNameOf(constant), quantity);
    },
    bagItems: () => container.bag.get(userId),
    createMon(dex, level) {
      // CreateMon(mon, species, level, USE_RANDOM_IVS, FALSE, 0, OT_ID_PLAYER_ID, 0): Random32 para o PID e os IVs
      return createPokemon(data, { species: dex, level, versionGroup, otId: container.game.otId(trainer), shiny: "personality", heldItem: null }, rng);
    },
    async giveMon(dex, level) {
      // ScriptGiveMon -> GiveMonToPlayer: com a equipe e as 14 caixas cheias é MON_CANT_GIVE (VAR_RESULT = 2)
      if (!(await container.game.roomFor(userId))) return undefined;
      const pokemon = createPokemon(data, {
        species: dex,
        level,
        versionGroup,
        otId: container.game.otId(trainer),
        shiny: "personality",
        ball: "poke-ball",
        metLocation: currentMapsec(world, state.map),
        heldItem: null,
      }, rng);
      const { owned } = await container.game.addPokemon(userId, pokemon, guildId);
      container.activity?.({ kind: "received", userId, pokemon });
      if (!trainer.selectedPokemonId) await container.trainers.select(userId, owned.id);
      return owned.id;
    },
    async heal() {
      await container.game.healParty(userId);
    },
    async shareHp(userMon, targetMon) {
      // PartyMenuModifyHP: quem dá perde maxHP/5 e quem recebe ganha o mesmo, até o HP máximo
      const party = await activeParty(container, userId, state);
      if (!hpSharesOf(container, party).some((share) => share.user.id === userMon && share.targets.some((target) => target.id === targetMon))) return undefined;
      const user = party.find((owned) => owned.id === userMon)!;
      const target = party.find((owned) => owned.id === targetMon)!;
      const from = hpOf(container, user.data);
      const to = hpOf(container, target.data);
      const amount = Math.floor(from.maxHp / 5);
      const healed = Math.min(to.maxHp, to.hp + amount);
      await updateActive(container, state, user.id, { hp: from.hp - amount });
      await updateActive(container, state, target.id, { hp: healed });
      return { name: pokemonName(container, target.data), amount: healed - to.hp };
    },
    async fieldWhiteOut() {
      const money = (await container.trainers.find(userId))?.money ?? 0;
      const badges = ((await container.campaigns?.badges(userId)) ?? []).filter(Boolean).length;
      const party = (await container.pokemon.party(userId)).map((owned) => owned.data).filter((mon) => !mon.isEgg);
      const loss = whiteOutLoss(versionGroup, money, party, badges);
      if (loss > 0) await container.trainers.spend(userId, loss);
      await container.game.healParty(userId);
      return loss;
    },
    async trainerName(constant) {
      const cat = await trainerCatalog();
      const found = cat.trainer(versionGroup, constant);
      return found && { className: cat.className(versionGroup, found), name: found.displayName };
    },
    async trainerSpecies(constant) {
      return (await trainerCatalog()).trainer(versionGroup, constant)?.party.map((mon) => mon.species) ?? [];
    },
    speciesTypes: (dex) => data.species(dex)?.types ?? [],
    localTime() {
      const offset = (trainer.clockOffset ?? 0) * 60_000;
      const day = (at: number) => Math.floor((at + offset) / 86_400_000);
      return { days: Math.max(0, day(Date.now()) - day(trainer.createdAt.getTime())), ...gameTime(trainer.clockOffset ?? 0) };
    },
    trainerId: trainer.trainerId,
    async storageKnows(move) {
      return (await container.pokemon.boxed(userId)).some((owned) => !owned.data.isEgg && owned.data.moves.some((slot) => slot.move === move));
    },
    machineMove(constant) {
      const move = data.machines(versionGroup).find((machine) => machine.item === itemNameOf(constant))?.move;
      return move && (data.move(move)?.displayName ?? move);
    },
    moveText(constant) {
      const move = data.move(moveId(constant));
      return move && (container.text.moveDescription(move) ?? move.shortEffect);
    },
    async lotteryEntries() {
      const entry = (owned: OwnedPokemon, boxed: boolean) => (owned.data.isEgg ? [] : [{ name: pokemonName(container, owned.data), otId: owned.data.otId, boxed }]);
      return [...(await container.pokemon.party(userId)).flatMap((owned) => entry(owned, false)), ...(await container.pokemon.boxed(userId)).flatMap((owned) => entry(owned, true))];
    },
    async caughtSpecies() {
      return (await pokedexFlags(container, userId)).caught;
    },
    async partyPokemon() {
      return (await container.pokemon.party(userId)).map(({ id, data: pokemon }) => ({ id, data: pokemon }));
    },
    otId: container.game.otId(trainer),
    towerPokemon: (mon, level) => towerPokemon(container, mon, level, versionGroup),
    healedPokemon: (pokemon) => healed(data, pokemon),
    fieldMon(pokemon) {
      const species = data.species(pokemon.species);
      return { ...hpOf(container, pokemon), ...(species ? { ability: abilityOf(pokemon, species) } : {}) };
    },
    async seenSpecies() {
      return (await pokedexFlags(container, userId)).seen;
    },
    speciesByGen3Index(index) {
      return gen3IndexToDex(data).get(index);
    },
    async pokedex() {
      // GetPokedexCount: GetKantoPokedexCount e GetNationalPokedexCount (FLAG_GET_SEEN e FLAG_GET_CAUGHT)
      const flags = await pokedexFlags(container, userId);
      // HasAllKantoMons: os 150 sem o Mew; HasAllMons: e Johto sem Lugia, Ho-Oh e Celebi e Hoenn sem Jirachi e Deoxys
      const has = (from: number, to: number) => {
        for (let dex = from; dex <= to; dex++) if (!flags.caught.has(dex)) return false;
        return true;
      };
      const kanto = has(1, 150);
      return {
        seen: state.region ? hoennCount(data, flags.seen) : kantoCount(flags.seen),
        caught: state.region ? hoennCount(data, flags.caught) : kantoCount(flags.caught),
        nationalSeen: nationalCount(flags.seen),
        nationalCaught: nationalCount(flags.caught),
        mew: flags.caught.has(151),
        kanto,
        ...(state.region ? { hoenn: data.allSpecies.every((species) => !species.pokedex.hoenn || species.pokedex.hoenn > HOENN_DEX_COMPLETE || flags.caught.has(species.dex)) } : {}),
        all: kanto && has(152, 248) && has(252, 384),
      };
    },
    async money() {
      return (await container.trainers.find(userId))?.money ?? 0;
    },
    spendMoney: (amount) => container.trainers.spend(userId, amount),
    async party() {
      const trainer = await container.trainers.find(userId);
      const otId = trainer ? container.game.otId(trainer) : undefined;
      return (await container.pokemon.party(userId)).map((owned) => ({
        id: owned.id,
        dex: owned.data.species,
        level: owned.data.level,
        name: pokemonName(container, owned.data),
        moves: owned.data.moves.map((slot) => slot.move),
        fainted: !owned.data.isEgg && owned.data.hp === 0,
        friendship: owned.data.friendship,
        ...(owned.data.isEgg ? { egg: true } : {}),
        sizeHash: monSizeHash(owned.data.personality, owned.data.ivs),
        heldItem: owned.data.heldItem ?? null,
        personality: owned.data.personality,
        shiny: owned.data.shiny,
        ...(owned.data.form ? { form: owned.data.form } : {}),
        ...(owned.data.condition ? { condition: owned.data.condition } : {}),
        ...(owned.data.ribbons ? { ribbons: owned.data.ribbons } : {}),
        evTotal: Object.values(owned.data.evs).reduce((sum, value) => sum + value, 0),
        ...(otId !== undefined && owned.data.otId !== otId ? { traded: true } : {}),
      }));
    },
    async giveRibbon(pokemonId, ribbon) {
      const owned = await container.pokemon.findById(pokemonId);
      if (owned && owned.ownerId === userId) await container.pokemon.update(pokemonId, { ribbons: [...new Set([...(owned.data.ribbons ?? []), ribbon])] });
    },
    moveName: (constant) => data.move(moveId(constant))?.displayName ?? moveId(constant),
    async markSeen(dex) {
      await container.pokedex?.markSeen(userId, [dex]);
    },
    async pcBoxOf(pokemonId) {
      const owned = await container.pokemon.findById(pokemonId);
      if (!owned || owned.ownerId !== userId || owned.partySlot !== null) return undefined;
      return Math.min(PC_BOX_COUNT - 1, Math.floor(Math.max(0, (await container.game.boxedCount(userId)) - 1) / PC_BOX_SIZE));
    },
    async storageFull() {
      return container.game.storageFull(userId);
    },
    async playHours() {
      return Math.floor(((await container.trainers.find(userId))?.playMs ?? 0) / 3_600_000);
    },
    async linkBattleWins() {
      return (await container.trainers.find(userId))?.linkWins ?? 0;
    },
    async hallOfFameTeam() {
      const playMs = (await container.trainers.find(userId))?.playMs ?? 0;
      // Task_Hof_InitMonData: os ovos não entram
      const mons = (await container.pokemon.party(userId)).filter((owned) => !owned.data.isEgg).map((owned) => ({
        species: owned.data.species,
        nickname: pokemonName(container, owned.data),
        level: owned.data.level,
        personality: owned.data.personality,
        otId: owned.data.otId,
        gender: owned.data.gender,
        ...(owned.data.shiny ? { shiny: true } : {}),
      }));
      return { mons, playMs };
    },
    async massage(pokemonId) {
      const owned = await container.pokemon.findById(pokemonId);
      if (!owned || owned.ownerId !== userId) return;
      const instance = { ...owned.data };
      adjustFriendship(data, instance, "massage", currentMapsec(world, state.map));
      await container.pokemon.update(pokemonId, { friendship: instance.friendship });
    },
    async forgetMove(pokemonId, index) {
      const owned = await container.pokemon.findById(pokemonId);
      if (!owned || owned.ownerId !== userId || owned.data.moves.length <= 1) return;
      await container.pokemon.update(pokemonId, { ...owned.data, moves: owned.data.moves.filter((_, i) => i !== index) });
    },
    async tradeMon(pokemonId, dex, trade) {
      const owned = await container.pokemon.findById(pokemonId);
      const species = data.species(dex);
      if (!owned || owned.ownerId !== userId || !species) return;
      // CreateInGameTradePokemonInternal: CreateMon com a personalidade e o OT ID do NPC, IVs, habilidade e item fixos; o
      // nome e o gênero do OT também são os do NPC
      const base = createPokemon(data, { species: dex, level: owned.data.level, versionGroup, otId: trade.otId, shiny: false, ball: "poke-ball", metLocation: IN_GAME_TRADE, heldItem: trade.heldItem });
      const [hp, attack, defense, speed, spAttack, spDefense] = trade.ivs;
      const { personality } = trade;
      await container.pokemon.update(pokemonId, {
        ...base,
        personality,
        nature: natureFromPersonality(personality),
        gender: genderFromPersonality(species.genderRate, personality),
        abilitySlot: species.abilities.length > 1 ? trade.abilityNum : 0,
        shiny: isShiny(trade.otId, personality),
        ivs: { hp, attack, defense, speed, spAttack, spDefense },
        nickname: trade.nickname,
        otName: trade.ot,
        otGender: trade.otGender,
        ...(trade.condition ? { condition: { ...trade.condition } } : {}),
      });
      // GetInGameTradeMail: a carta do NPC vem escrita, com o nome dele
      if (isMail(trade.heldItem)) attachMail(state, pokemonId, newMail(trade.heldItem!, IN_GAME_TRADE_MAIL[trade.given] ?? Array(9).fill(""), trade.ot, { species: dex }));
    },
    daycare: {
      async deposit(pokemonId) {
        const party = await container.pokemon.party(userId);
        const owned = party.find((member) => member.id === pokemonId);
        if (party.length <= 1 || !owned) return;
        await container.pokemon.setPartyOrder(userId, party.map((member) => member.id).filter((id) => id !== pokemonId));
        // StorePokemonInDaycare (daycare.c:442): BoxMonRestorePP, os PP voltam cheios ao deixar o Pokémon
        await container.pokemon.update(pokemonId, { statEvs: null, moves: owned.data.moves.map((slot) => ({ ...slot, pp: maxPp(data, slot.move, slot.ppUps) })) });
      },
      async growth(pokemonId, experience) {
        const owned = await container.pokemon.findById(pokemonId);
        if (!owned || owned.ownerId !== userId) return undefined;
        const gain = gainExperience(data, owned.data, experience);
        return { dex: owned.data.species, name: pokemonName(container, owned.data), levels: gain.levelsGained, level: gain.pokemon.level, gender: owned.data.gender, otName: originalTrainer(owned.data, { ...playerOt, otId: container.game.otId(trainer) }).name };
      },
      async withdraw(pokemonId, experience) {
        const owned = await container.pokemon.findById(pokemonId);
        if (!owned || owned.ownerId !== userId) return undefined;
        const gain = gainExperience(data, owned.data, experience);
        // daycare.c: cada golpe novo entra no lugar do mais antigo quando já tem quatro
        const moves = [...gain.pokemon.moves];
        for (const move of gain.newMoves) {
          if (moves.length >= 4) moves.shift();
          moves.push({ move, pp: maxPp(data, move, 0), ppUps: 0 });
        }
        // TakeSelectedPokemonFromDaycare (daycare.c:516): BoxMonToMon volta com HP cheio e sem status (os PP já voltaram ao deixar)
        await container.pokemon.update(pokemonId, boxMonToMon({ ...gain.pokemon, moves }));
        const party = await container.pokemon.party(userId);
        if (party.length < PARTY_SIZE) await container.pokemon.setPartyOrder(userId, [...party.map((member) => member.id), pokemonId]);
        return owned.data.species;
      },
    },
    async relearnableMoves(pokemonId) {
      const owned = await container.pokemon.findById(pokemonId);
      return owned && owned.ownerId === userId ? relearnableMoves(container, owned) : [];
    },
    eggs: {
      async compatibility([first, second]) {
        const [a, b] = await Promise.all([container.pokemon.findById(first), container.pokemon.findById(second)]);
        return a && b ? daycareCompatibility(data, a.data, b.data) : 0;
      },
      async giveDaycareEgg([first, second], offspring) {
        const [a, b] = await Promise.all([container.pokemon.findById(first), container.pokemon.findById(second)]);
        if (!a || !b || !(await container.game.roomFor(userId))) return;
        const egg = createDaycareEgg(data, [a.data, b.data], offspring, container.game.otId(trainer), rng, versionGroup);
        await container.game.addPokemon(userId, egg, guildId);
        container.activity?.({ kind: "received", userId, pokemon: egg });
      },
      async giveEgg(dex) {
        // ScriptGiveEgg -> GiveMonToPlayer: sem lugar na equipe nem no PC o ovo não vem
        if (!(await container.game.roomFor(userId))) return false;
        const egg = createGiftEgg(data, dex, container.game.otId(trainer), rng, versionGroup);
        await container.game.addPokemon(userId, egg, guildId);
        container.activity?.({ kind: "received", userId, pokemon: egg });
        return true;
      },
      async hatch(index) {
        const owned = (await container.pokemon.party(userId))[index];
        if (!owned?.data.isEgg) return undefined;
        const hatched = hatchEgg(data, owned.data, container.game.otId(trainer), currentMapsec(world, state.map), playerOt);
        await container.pokemon.update(owned.id, { ...hatched, isEgg: false });
        container.activity?.({ kind: "hatched", userId, pokemon: { ...hatched, isEgg: false } });
        // AddHatchedMonToParty: vista e capturada na Pokédex
        await container.pokedex?.markSeen(userId, [hatched.species]);
        await container.pokedex?.markCaught(userId, [hatched.species]);
        return { id: owned.id, dex: hatched.species, name: pokemonName(container, hatched) };
      },
    },
    log: (message) => container.logger?.warn(message),
    activity: (event) => container.activity?.({ ...event, userId }),
  };
}

let gen3Indexes: Map<number, number> | undefined;

/** gen3Index (SPECIES_* interno) para o número nacional, montado uma vez. */
function gen3IndexToDex(data: Container["gameData"]): Map<number, number> {
  if (gen3Indexes) return gen3Indexes;
  gen3Indexes = new Map();
  for (let dex = 1; dex <= 386; dex++) {
    const species = data.species(dex);
    if (species) gen3Indexes.set(species.gen3Index, dex);
  }
  return gen3Indexes;
}

/** Carrega o save (ou começa o jogo: acordando no quarto). */
export async function openSession(container: Container, userId: string, playerName: string, guildId: string | null, guild: Guild | null = null): Promise<Session | { error: string }> {
  const trainer = await container.trainers.find(userId);
  const prefix = container.config.discord.prefix;
  if (!trainer || trainer.clockOffset == null) return { error: "Você ainda não começou! Use `" + prefix + "cadastro`." };
  const row = await container.campaigns.get(userId);
  const state = row?.state ?? (regionOf(userId) === "hoenn" ? newHoennGame() : newGame());
  // o personagem de Hoenn é o de Kanto, com o visual que a pessoa escolheu (siteLook muda os dois saves juntos)
  if (!row && state.region) {
    const look = (await inRegion("kanto", () => container.campaigns.get(userId)))?.state.look;
    if (look) state.look = look;
  }
  state.strVars ??= {};
  state.frames ??= [];
  upgradeState(state);
  const host = makeHost(container, trainer, playerName, state, guildId);
  seedVisited(host.world, state);
  if (!state.region) await giveEventTickets(host);
  // TM Case e Berry Pouch de quem já tinha TM ou Berry antes da regra do AddBagItem
  if (!state.region) await grantPocketCases(container, userId);
  if (!state.region && (await container.bag.get(userId))["berry-pouch"]) setFlag(state, "FLAG_SYS_GOT_BERRY_POUCH");
  host.visitingTrainer = () => visitingTrainer(container, userId, guild);
  host.serverBases = () => serverBases(container, userId, guild);
  host.serverRecords = () => serverRecords(container, userId, guild);
  if (state.region === "hoenn") updatePerDay(host);
  host.mysteryGift = mysteryGiftHost(container, userId, guildId, host.rng);
  const outbreak = televisedOutbreak(state) ?? currentOutbreak();
  if (outbreak) host.outbreak = outbreak;
  const closed = await container.moderation?.closedMaps(userId, guildId).catch(() => undefined);
  if (closed?.size) host.closed = new Map([...closed].map(([map, lock]) => [map, closedText(lock)]));
  if (!row) {
    // NewGameInitData do Emerald: as flags do começo antes do WarpToTruck
    if (state.region) await runSilently(host, "EventScript_ResetAllMapFlags", mapEntry);
    await mapEntry.enterMap(host, state.map, state.player.x, state.player.y, "up");
    await settle(host);
  }
  if (state.region) await updateTrees(host);
  return { container, userId, playerName, trainer, state, host, guild };
}

export async function saveSession(session: Session, message?: { channelId: string; messageId: string }): Promise<void> {
  const { container, userId, state } = session;
  const before = { ...pcItems(state) };
  try {
    await atomic(container, async () => {
      const moved = await collectPcInbox(session);
      await container.campaigns.save(userId, state, message);
      for (const [item, quantity] of moved) await container.bag.takePcInbox(userId, item, quantity);
    });
  } catch (error) {
    // não gravou: o prêmio continua esperando no banco, e esta sessão não pode entrar com ele de novo
    state.pcItems = before;
    throw error;
  }
}

/** Os prêmios do bot que não couberam na mochila entram no PC de itens (30 espaços, até 999); o que não couber espera. */
async function collectPcInbox(session: Session): Promise<[string, number][]> {
  const inbox = (await session.container.bag.pcInbox?.(session.userId)) ?? {};
  const stored = pcItems(session.state);
  const moved: [string, number][] = [];
  for (const [item, quantity] of Object.entries(inbox)) {
    const used = Object.values(stored).filter((count) => count > 0).length;
    const room = stored[item] ? PC_ITEM_MAX - stored[item]! : used >= PC_ITEM_SLOTS ? 0 : PC_ITEM_MAX;
    const take = Math.min(quantity, room);
    if (take <= 0) continue;
    stored[item] = (stored[item] ?? 0) + take;
    moved.push([item, take]);
  }
  return moved;
}

const money = (value: number) => "₽" + value.toLocaleString("pt-BR");

/** As opções do menu: o que aparece na tela agora e andar para ver o resto. */
export async function visibleRoutes(session: Session): Promise<Route[]> {
  session.host.abilities = await fieldAbilities(session);
  const camera = await cameraFor(session.host.world, { map: session.state.map, player: session.state.player });
  // caverna escura: só dá para ver (e escolher) o que está a dois blocos do jogador
  const reach = lightReach(session.host.world.maps[session.state.map]!, session.state);
  const visible = (x: number, y: number) => onScreen(camera, x, y) && (reach === undefined || inLight(reach, { x, y }, session.state.player));
  const routes = menuRoutes(session.host, visible);
  const meet = await meetRoutes(session, visible).catch(() => []);
  return meet.length ? [...meet, ...routes] : routes;
}

/**
 * Caverna escura: andando, o jogador para no primeiro passo em que algo novo entra na luz (item, escada, pessoa, placa),
 * para a coisa aparecer no menu em vez de ficar para trás no escuro. O que já estava na luz na saída não para ninguém.
 */
export function stopAtLight(host: Session["host"], route: Route): Route {
  const { world, state } = host;
  const map = world.maps[state.map];
  const reach = map && lightReach(map, state);
  if (reach === undefined || route.path.length < 3) return route;
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => inLight(reach, a, b);
  const start = route.path[0]!;
  const targets = reachable(host)
    .filter((entry) => entry.destination.key !== route.destination.key && !entry.destination.key.startsWith("e:"))
    .flatMap((entry) => entry.destination.targets)
    .filter((target) => !near(start, target));
  // o último passo já é a chegada: parar nele não muda nada
  for (let index = 1; index < route.path.length - 1; index++) {
    const node = route.path[index]!;
    if (!targets.some((target) => near(node, target))) continue;
    const before = route.path[index - 1]!;
    const facing = node.x > before.x ? "right" : node.x < before.x ? "left" : node.y > before.y ? "down" : "up";
    const path = route.path.slice(0, index + 1);
    const steps = path.slice(1).reduce((sum, step, at) => sum + Math.abs(step.x - path[at]!.x) + Math.abs(step.y - path[at]!.y), 0);
    return { destination: route.destination, goal: { x: node.x, y: node.y, facing, arrival: { kind: "none" } }, path, steps };
  }
  return route;
}

/** "Falar com <nome>" para cada outro jogador na tela (meet.ts): o caminho até o lado dele, dando a volta nos outros. */
async function meetRoutes(session: Session, visible: (x: number, y: number) => boolean): Promise<Route[]> {
  const players = (await meetPlayers(session)).filter((player) => visible(player.x, player.y));
  if (!players.length) return [];
  const { world, state, abilities } = session.host;
  const objects = [...sceneObjects(world, state), ...players.map((player) => ({ id: PLAYER_OBJECT + player.userId, gfx: "", x: player.x, y: player.y, facing: "down" as Facing }))];
  const host = { world, state, objects, ...(abilities ? { abilities } : {}) };
  const found = search(host);
  return players.flatMap((player) => routeTo(host, meetDestination(player), found) ?? []);
}

function sameScene(a: SceneFrame, b: SceneFrame): boolean {
  return a.map === b.map && !a.call === !b.call && JSON.stringify([a.player, a.objects]) === JSON.stringify([b.player, b.objects]);
}

/** Quantos quadros cabem juntos numa tela (mesma cena, texto curto). */
export function frameGroup(frames: SceneFrame[]): number {
  let count = 0;
  let length = 0;
  while (count < frames.length && count < 6) {
    const frame = frames[count]!;
    if (count > 0 && (!sameScene(frames[0]!, frame) || length + frame.text.length > 1400)) break;
    length += frame.text.length;
    count++;
  }
  return Math.max(1, count);
}

/**
 * "item:poke-ball" e "pokemon:21" viram o emoji do servidor; "npc:prof_oak:👴" e "place:pokecenter:🏥" viram o app emoji
 * do sprite (ou o emoji depois do segundo ":" se o app ainda não tiver); o resto já é emoji.
 */
export function resolveEmoji(container: Container, spec: string, fallback = "▫️"): string {
  const [kind, value, alt] = spec.split(":");
  if (kind === "item" && value) return container.emojis.item(value, fallback);
  if (kind === "pokemon" && value) return container.emojis.pokemon(Number(value), fallback);
  if ((kind === "npc" || kind === "place") && value) return container.emojis?.ui?.(kind + "_" + value, alt || fallback) ?? (alt || fallback);
  return spec;
}

/**
 * O que o cabo do Cable Club mostra: com quem ligar (o adversário ou, na multi, o parceiro e os 2 adversários) ou, já
 * esperando, quem falta chegar na atendente (count 0 = sem o menu de treinadores).
 */
export function linkStep(pause: Extract<ScriptPause, { kind: "link" }>, names: Record<string, string> = {}): { prompt: string; placeholder: string; count: number } {
  const name = (id: string) => "**" + (names[id] ?? "Treinador") + "**";
  const service = MODE_LABELS[linkModeOf(pause)];
  if (pause.waiting?.length) {
    const who = pause.waiting.map(name).join(", ").replace(/, ([^,]*)$/, " e $1");
    return { prompt: "⏳ Esperando " + who + " no cabo (" + service + "). Quem foi chamado vai ao 2º andar de um Centro Pokémon, fala com a atendente da direita e escolhe o mesmo.", placeholder: "", count: 0 };
  }
  if (pause.joined) return { prompt: "🔌 Você entrou na conexão de " + name(pause.joined) + " (" + service + "). Esperando os outros chegarem…", placeholder: "", count: 0 };
  if (pause.join) return { prompt: "📡 Esperando o líder do grupo chamar você (" + service + "). Quando ele escolher você, a conexão liga sozinha.", placeholder: "", count: 0 };
  if (pause.mode === "trade") return { prompt: "🔌 Com quem você quer trocar? Escolha o outro treinador: ele é avisado no canal e liga o cabo escolhendo Trade Center na atendente.", placeholder: "Escolha o treinador…", count: 1 };
  if (pause.format !== "multi") {
    const label = pause.format === "double" ? "Batalha Dupla" : "Batalha Simples";
    return { prompt: "⚔️ " + label + " no Colosseum: escolha o adversário. O convite aparece no canal para ele aceitar.", placeholder: "Escolha o adversário…", count: 1 };
  }
  if (!pause.partner) return { prompt: "⚔️ Batalha Multi no Colosseum (2 contra 2): primeiro escolha o seu parceiro.", placeholder: "Escolha o parceiro…", count: 1 };
  return { prompt: "⚔️ Batalha Multi com <@" + pause.partner + ">: agora escolha os 2 adversários.", placeholder: "Escolha os 2 adversários…", count: 2 };
}

/** Nomes que aparecem como "Nome: fala" nos textos do jogo. */
const TAGGED: Record<string, { name: string; emoji: string }> = {
  Oak: { name: "Prof. Oak", emoji: npcEmoji("OBJ_EVENT_GFX_PROF_OAK", "👴") },
  "Prof. Oak": { name: "Prof. Oak", emoji: npcEmoji("OBJ_EVENT_GFX_PROF_OAK", "👴") },
  Mãe: { name: "Mamãe", emoji: npcEmoji("OBJ_EVENT_GFX_MOM", "👩") },
  Mamãe: { name: "Mamãe", emoji: npcEmoji("OBJ_EVENT_GFX_MOM", "👩") },
  Daisy: { name: "Daisy", emoji: npcEmoji("OBJ_EVENT_GFX_DAISY", "👩") },
  Garota: { name: "Garota", emoji: npcEmoji("OBJ_EVENT_GFX_LASS", "👧") },
};

/** Avisos do jogo (item recebido, PC ligado) em vez de fala de alguém. */
const INFO = /\b(recebeu|obteve|encontrou|guardou|retirou|entregou|ligou o PC|Acessou o PC|Obtained|foi curado|foram curados)\b/i;
/** gText_ObtainedTheItem ("Conseguiu Teachy TV!"): o aviso do item, sem quem recebeu no texto. */
const OBTAINED = /^Conseguiu .+!$/;

/**
 * Os quadros viram blocos por quem fala: nome com emoji e a fala citada embaixo;
 * placas aparecem como placa e avisos de item em itálico.
 */

export function renderDialogue(container: Container, frames: SceneFrame[], names: { player: string; rival: string; region?: string | undefined }): string {
  const blocks: { key: string; header: string | null; lines: string[]; style: "speech" | "sign" | "info" | "plain" | "narration" }[] = [];
  const self = names.player.toLowerCase();
  for (const frame of frames) {
    // quem está falando: começa com a pessoa/placa do quadro e muda quando o texto diz "Nome:"
    let current = frame.speaker ? { header: resolveEmoji(container, frame.speaker.emoji) + " **" + frame.speaker.name + "**", style: frame.speaker.sign ? ("sign" as const) : ("speech" as const) } : null;
    for (const raw of frame.text.split("\n")) {
      let line = raw;
      let header: string | null = null;
      let style: (typeof blocks)[number]["style"] = "plain";
      const tag = /^([^:]{1,20}):\s*(.*)$/.exec(raw);
      const tagged = tag ? names.region ? hoennTag(tag[1]!) : (tag[1] === names.rival ? { name: names.rival, emoji: RIVAL_EMOJI } : TAGGED[tag[1]!]) : undefined;
      // "Capitão: Uuurgh…" com o Capitão já falando: o nome no começo da fala sai (ele já está no topo do bloco)
      const same = Boolean(tag && !tagged && frame.speaker && !frame.speaker.sign && tag[1]!.toLowerCase() === frame.speaker.name.toLowerCase());
      if (tag && tagged) {
        current = { header: resolveEmoji(container, tagged.emoji) + " **" + tagged.name + "**", style: "speech" };
        line = tag[2]!;
      } else if (same) line = tag![2]!;
      // "ueslei esfregou as costas do Capitão!": o que o jogador fez (o verbo no passado logo depois do nome) é narração,
      // não fala de quem está no topo; "ueslei e Blue, levem isto" continua sendo fala
      const narration = !tag && current?.style === "speech" && raw.toLowerCase().startsWith(self + " ") && /^[a-zà-ú]+(ou|eu|iu)\b/.test(raw.slice(self.length + 1));
      if (!(tag && tagged) && (INFO.test(raw) || OBTAINED.test(raw)) && current?.style !== "sign") {
        style = "info";
      } else if (narration) {
        style = "narration";
      } else if (current) {
        header = current.header;
        style = current.style;
      }
      if (!line.trim()) continue;
      const key = style + "|" + (header ?? "");
      const last = blocks.at(-1);
      if (last && last.key === key && style !== "info") last.lines.push(line);
      else blocks.push({ key, header, lines: [line], style });
    }
  }
  return blocks
    .map((block) => {
      const lines = block.lines.map((line) => highlightNames(container, line));
      if (block.style === "info") return lines.map((line) => "✨ *" + line + "*").join("\n");
      if (block.style === "narration") return lines.map((line) => "*" + line + "*").join("\n");
      const body = lines.map((line) => (block.style === "sign" ? "> *" + line + "*" : "> " + line)).join("\n");
      return (block.header ? block.header + "\n" : "") + body;
    })
    .join("\n\n");
}

function withEmoji(builder: ButtonBuilder, emoji: string): ButtonBuilder {
  const parsed = componentEmoji(emoji);
  return parsed ? builder.setEmoji(parsed) : builder;
}

function row(...components: (ButtonBuilder | StringSelectMenuBuilder | UserSelectMenuBuilder)[]) {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

/** As setas do mapa (andar meia tela para cada lado, como o exploreDestinations). */
const WALK_BUTTONS: { facing: Facing; label: string; emoji: string }[] = [
  { facing: "left", label: "Oeste", emoji: "⬅️" },
  { facing: "up", label: "Norte", emoji: "⬆️" },
  { facing: "down", label: "Sul", emoji: "⬇️" },
  { facing: "right", label: "Leste", emoji: "➡️" },
];

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string) {
  const built = new ButtonBuilder().setCustomId(customId(PREFIX, userId, ...args)).setLabel(label).setStyle(style);
  return emoji ? built.setEmoji(emoji) : built;
}

/** Etiquetas do mapa: cada coisa do menu de destinos no bloco onde ela está. */
export function routeLabels(routes: Route[]): MapLabel[] {
  return routes.flatMap(({ destination }) => {
    // pescar e o Dive valem para a água toda: sem etiqueta em cada bloco; os outros jogadores já têm o nome em cima
    if (!destination.targets.length || destination.key.startsWith("fish:") || destination.key === "dive" || destination.key.startsWith(MEET_KEY)) return [];
    const text = shortLabel(destination.label, destination.index);
    const base = shortLabel(destination.index ? unnumbered(destination.label, destination.index) : destination.label);
    const tall = destination.key.startsWith("o:") && !destination.label.startsWith("Ver: ");
    const targets = destination.key.startsWith("c:") || destination.key.startsWith("w:") ? [destination.targets[Math.floor(destination.targets.length / 2)]!] : destination.targets;
    return targets.map(({ x, y }) => ({ text, base, numbers: destination.index ? [destination.index] : [], x, y, ...(tall ? { tall } : {}) }));
  }).reduce<(MapLabel & { base: string; numbers: number[]; from: number; to: number })[]>((merged, label) => {
    // coisas iguais lado a lado (as 3 Poké Balls da mesa) ganham uma etiqueta só, no meio, com os números juntos ("1 a 3")
    const twin = merged.find((other) => other.base === label.base && other.y === label.y && !other.tall && !label.tall && label.x >= other.from - 2 && label.x <= other.to + 2);
    if (twin) {
      twin.from = Math.min(twin.from, label.x);
      twin.to = Math.max(twin.to, label.x);
      twin.x = (twin.from + twin.to) / 2;
      twin.numbers = [...twin.numbers, ...label.numbers].sort((a, b) => a - b);
      const [first, last] = [twin.numbers[0], twin.numbers[twin.numbers.length - 1]];
      twin.text = first === undefined || last === undefined ? twin.base : first === last ? numbered(twin.base, first) : twin.base + " " + first + " a " + last;
    } else merged.push({ ...label, from: label.x, to: label.x });
    return merged;
  }, []).map(({ from: _from, to: _to, base: _base, numbers: _numbers, ...label }) => label);
}

/** Dia (UTC) para o visitante de Seven Island trocar uma vez por dia. */
const dayNumber = (now = Date.now()) => Math.floor(now / 86_400_000);

/**
 * O treinador do e-Reader de Seven Island: outro jogador deste servidor com pelo menos 3 Pokémon na equipe,
 * um por dia (como um cartão novo). O nome é o do Discord e a fala é o perfil do Easy Chat dele.
 */
export function visitingTrainer(container: Container, userId: string, guild: Guild | null | undefined, now = Date.now()): Promise<VisitingTrainer | undefined> {
  const region = regionOf(userId);
  // o visitante traz a equipe do save desta região, esteja ele jogando qual for
  return inRegion(region, () => visitorOf(container, userId, guild, now, region));
}

async function visitorOf(container: Container, userId: string, guild: Guild | null | undefined, now: number, region: RegionId): Promise<VisitingTrainer | undefined> {
  if (!guild) return undefined;
  const ids = (await container.campaigns.userIds().catch(() => [])).filter((id) => id !== userId).sort((a, b) => (a < b ? -1 : 1));
  if (!ids.length) return undefined;
  const seed = [...userId].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, dayNumber(now));
  const start = seed % ids.length;
  for (let step = 0; step < ids.length; step++) {
    const id = ids[(start + step) % ids.length]!;
    const party = (await container.pokemon.party(id)).filter((owned) => !owned.data.isEgg);
    if (party.length < HALF_PARTY_SIZE) continue;
    const name = await memberName(guild, id);
    if (!name) continue;
    const row = await container.campaigns.get(id);
    if (!row) continue;
    const trainer = await container.trainers.find(id);
    const female = trainer?.gender === "female";
    const words = profileOf(row.state).filter(Boolean);
    return {
      userId: id,
      name,
      female,
      ...(region === "hoenn" && trainer ? { facilityClass: visitorClass(female, trainer.trainerId, trainer.secretId) } : {}),
      greeting: words.length ? words.join(" ") : "Vamos batalhar! Não vou pegar leve!",
      won: "Você é forte mesmo!\\nVou treinar mais e voltar.",
      lost: "Que batalha boa!\\nVolte quando quiser uma revanche.",
    };
  }
  return undefined;
}

/**
 * As Secret Bases dos outros treinadores de Hoenn deste servidor, no lugar da mistura de registros: o nome é o do Discord.
 * Com mais bases do que cabem no save, cada dia começa de um treinador diferente.
 */
export async function serverBases(container: Container, userId: string, guild: Guild | null | undefined, now = Date.now()): Promise<SecretBase[] | undefined> {
  if (!guild) return undefined;
  const rows = (await container.campaigns.secretBases()).filter((row) => row.userId !== userId).sort((a, b) => (a.userId < b.userId ? -1 : 1));
  const start = rows.length ? dayNumber(now) % rows.length : 0;
  const bases: SecretBase[] = [];
  for (const { userId: owner, base } of [...rows.slice(start), ...rows.slice(0, start)]) {
    const name = await memberName(guild, owner);
    if (name) bases.push({ id: base.id, userId: owner, trainerId: base.trainerId, name, female: base.female, entered: base.entered, decorations: base.decorations });
  }
  return bases;
}

/** O save de quem parou de jogar não conta mais os dias: as notícias e as frases da moda dele ficam de fora. */
const FRESH_SAVE_MS = 2 * 86_400_000;

/** O que os outros treinadores de Hoenn deste servidor têm para misturar (emerald/tvMix.ts), cada vez a partir de um treinador diferente. */
export async function serverRecords(container: Container, userId: string, guild: Guild | null | undefined, now = Date.now()): Promise<TrainerRecords[] | undefined> {
  if (!guild) return undefined;
  const rows = (await container.campaigns.records()).filter((row) => row.userId !== userId).sort((a, b) => (a.userId < b.userId ? -1 : 1));
  const start = rows.length ? Math.floor(now / 3_600_000) % rows.length : 0;
  const records: TrainerRecords[] = [];
  for (const row of [...rows.slice(start), ...rows.slice(0, start)]) {
    const name = await memberName(guild, row.userId);
    const fresh = now - row.updatedAt.getTime() < FRESH_SAVE_MS;
    if (name) records.push({ userId: row.userId, name, shows: row.shows, news: fresh ? row.news : [], trends: fresh ? row.trends : [], frontier: row.frontier, ...(row.lady ? { lady: row.lady } : {}), ...(row.oldMan ? { oldMan: row.oldMan } : {}), ...(row.tower ? { tower: row.tower } : {}), ...(row.apprentices ? { apprentices: row.apprentices } : {}) });
  }
  return records;
}

/** O quarto e a sala do jogador são de cada um: lá não aparece mais ninguém. */
const OWN_MAPS = new Set(["MAP_PALLET_TOWN_PLAYERS_HOUSE_1F", "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F"]);
const memberNames = new Map<string, { at: number; name: string | undefined }>();
export const MEMBER_NAMES_MAX = 5_000;

/** Para os testes: quantos nomes estão guardados. */
export function memberNamesSize(): number {
  return memberNames.size;
}

/** Nome de usuário do Discord de quem é deste servidor (quem não é aparece sem nome, como no site). */
export async function memberName(guild: Guild | null | undefined, userId: string): Promise<string | undefined> {
  if (!guild) return undefined;
  const key = guild.id + ":" + userId;
  const cached = memberNames.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.name;
  const member = guild.members.cache.get(userId) ?? (await guild.members.fetch({ user: userId }).catch(() => undefined));
  const name = member?.user.username;
  remember(memberNames, key, { at: Date.now(), name }, MEMBER_NAMES_MAX);
  return name;
}

/**
 * Quem mais está neste mapa agora: só quem jogou há pouco (meet.ts isPresent) ou está no meio de uma viagem, com o
 * personagem onde ele está na tela (andando, ainda no ponto de onde saiu; viajando, no ponto do caminho em que está),
 * de Bicycle, surfando ou a pé como na tela dele, e no bloco livre mais perto se o dele já tem alguém (freeSpot).
 */
const nearbyRows = new WeakMap<Session, { key: string; at: number; rows: Promise<CampaignRow[]> }>();

/**
 * Os saves de quem pode estar no mapa (nele, saindo dele ou viajando): o menu e a imagem da mesma tela usam a mesma
 * busca, que só é refeita se algum save foi gravado depois (ou passou um instante).
 */
function rowsAround(session: Session, map: string): Promise<CampaignRow[]> {
  const campaigns = session.container.campaigns;
  const key = map + ":" + campaigns.versionExcept(session.userId);
  const cached = nearbyRows.get(session);
  if (cached && cached.key === key && Date.now() - cached.at < 2_000) return cached.rows;
  const rows = campaigns.around(map).catch(() => []);
  nearbyRows.set(session, { key, at: Date.now(), rows });
  return rows;
}

async function playersHere(session: Session, map: string): Promise<{ row: CampaignRow; player: Position; avatar?: PlayerSpot["avatar"]; female: boolean }[]> {
  const { container } = session;
  const world = session.host.world;
  const rows = new Map<string, CampaignRow>();
  for (const row of await rowsAround(session, map)) rows.set(row.userId, row);
  const now = Date.now();
  const viewer = playerSpot(session.state, now);
  const taken: { x: number; y: number }[] = viewer.map === map ? [viewer.player, ...sceneObjects(world, session.state)] : [];
  const found: { row: CampaignRow; player: Position; avatar?: PlayerSpot["avatar"]; female: boolean }[] = [];
  for (const row of [...rows.values()].sort((a, b) => (a.userId < b.userId ? -1 : 1))) {
    if (row.userId === session.userId) continue;
    // os dois mundos têm mapas com o mesmo nome (Victory Road, Birth Island): só as salas de link juntam as regiões
    if (row.state.region !== session.state.region && ((map !== UNION_ROOM && !isLinkRoom(map)) || row.state.journey?.until !== undefined)) continue;
    const moving = row.state.journey?.until !== undefined;
    if (!moving && playerSpot(row.state, now).map !== map) continue;
    const trainer = await container.trainers.find(row.userId);
    if (!trainer || (!isPresent(trainer.lastActiveAt, now) && !moving)) continue;
    const avatar = avatarOf(world, row.state, now);
    const spot: PlayerSpot = moving ? travelerSpot(world, row.userId, row.state, await abilitiesOf(container, row.userId, row.state).catch(() => undefined), now) : { ...playerSpot(row.state, now), ...(avatar ? { avatar } : {}) };
    if (spot.map !== map) continue;
    const free = freeSpot(world, map, spot.player, taken, spot.avatar === "surf", viewer.map === map ? session.state.session.tiles : undefined);
    if (!free) continue;
    taken.push(free);
    found.push({ row, player: { ...spot.player, x: free.x, y: free.y }, ...(spot.avatar ? { avatar: spot.avatar } : {}), female: trainer.gender === "female" });
  }
  return found;
}

/**
 * Os outros jogadores do servidor com quem dá para falar aqui (meet.ts): fora de casa e das salas do cabo, sem estar
 * viajando e, como para entrar na Union Room, com a Pokédex e pelo menos 2 Pokémon (os dois lados).
 */
export async function meetPlayers(session: Session): Promise<{ userId: string; name: string; female: boolean; x: number; y: number }[]> {
  const { container, state } = session;
  if (NO_MEET_MAPS.has(state.map) || !hasFlag(state, "FLAG_SYS_POKEDEX_GET")) return [];
  const found: { userId: string; name: string; female: boolean; x: number; y: number }[] = [];
  for (const { row, player, female } of await playersHere(session, state.map)) {
    if (row.state.journey?.until !== undefined) continue;
    const name = await memberName(session.guild, row.userId);
    if (!name) continue;
    const mons = (await container.pokemon.party(row.userId)).filter((owned) => !owned.data.isEgg).length;
    if (meetProblem(row.state, mons)) continue;
    found.push({ userId: row.userId, name, female, x: player.x, y: player.y });
  }
  return found;
}

/** Os outros jogadores neste mapa: o personagem de cada um onde ele parou e o nome em cima (quem foi chamado se vira). */
export async function otherPlayers(session: Session, scene: Omit<SceneFrame, "text">, facing?: string): Promise<{ objects: SceneFrame["objects"]; labels: MapLabel[] }> {
  const found: { objects: SceneFrame["objects"]; labels: MapLabel[] } = { objects: [], labels: [] };
  if (OWN_MAPS.has(scene.map)) return found;
  for (const { row, player, avatar, female } of await playersHere(session, scene.map)) {
    // a sala de link é só de quem está na conexão (SpawnLinkPlayers)
    if (isLinkRoom(scene.map) && !linkedWith(session.state, row.userId)) continue;
    const { x, y } = player;
    const taken = [scene.player, ...scene.objects, ...found.objects].some((other) => other.x === x && other.y === y);
    if (taken) continue;
    const turned = row.userId === facing ? faceToward(player, scene.player) : player.facing;
    // o mesmo boneco que a tela dele mostra: OBJ_EVENT_GFX_RED/GREEN_NORMAL, _BIKE ou _SURF (com a prancha embaixo)
    const gfx = playerGraphics(female, avatar) + lookSuffix(female, row.state.look);
    found.objects.push({ id: PLAYER_OBJECT + row.userId, gfx, x, y, facing: turned });
    const name = await memberName(session.guild, row.userId);
    if (name) found.labels.push({ text: name, x, y, tall: true });
  }
  return found;
}

async function sceneImage(session: Session, base: Omit<SceneFrame, "text">, routeTags?: MapLabel[], busy = false, menu?: MultichoiceWindow, facing?: string) {
  const others = await otherPlayers(session, base, facing);
  const scene = others.objects.length ? { ...base, objects: [...base.objects, ...others.objects] } : base;
  const labels = [...(routeTags ?? []), ...others.labels];
  const look = lookCode(session.host.female, session.state.look);
  const png = await renderOverworld(session.host.world, scene, { female: session.host.female, ...gameArt(session), ...(look ? { look } : {}), ...(labels.length ? { labels } : {}), ...(menu ? { menu } : {}) }).catch((error: unknown) => {
    session.container.logger?.warn("Falha ao desenhar o mapa", error);
    return undefined;
  });
  if (!png) return undefined;
  // andando: a tela vai mudar quando o jogador chegar, então já mostra a ampulheta por cima
  return attachment(busy ? await busyImage(png).catch(() => png) : png, "mapa.png");
}

/**
 * ChoosePartyMon / ChooseSendDaycareMon: a tela de equipe do jogo com o cursor no Pokémon escolhido. Na escolha dos 3
 * para a batalha (DisplayPartyPokemonDataForChooseMultiple), APTO ou NÃO APTO no lugar do HP.
 */
async function partyPickImage(session: Session, cursor: number, pause: Extract<ScriptPause, { kind: "party" }>) {
  const { container, userId } = session;
  const party = entered(await container.game.party(userId), pause.frontier?.only);
  const at = party.length ? ((cursor % party.length) + party.length) % party.length : 0;
  const mons = party.map((owned) => {
    const mon = partyScreenMon(container, owned.data);
    if (pause.purpose === "half") return { ...mon, description: canFight(session, owned.data, pause.frontier) ? PARTY_DESCRIPTIONS.ableToBattle : PARTY_DESCRIPTIONS.notAbleToBattle };
    // DisplayPartyPokemonDataForContest
    if (pause.purpose === "contest") return { ...mon, description: canEnterContest(session.state, owned) ? PARTY_DESCRIPTIONS.able : PARTY_DESCRIPTIONS.notAble };
    return mon;
  });
  const png = await renderPartyScreen({ versionGroup: gameOf(userId), party: mons, cursor: at, message: "Escolha um POKéMON." }, { scale: 3 }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a equipe", error);
    return undefined;
  });
  return png ? attachment(png, "equipe.png") : undefined;
}

/** Pode entrar no Contest escolhido no balcão (a fita do rank anterior, e nem ovo nem desmaiado). */
const canEnterContest = (state: CampaignState, owned: OwnedPokemon): boolean => [1, 2].includes(contestEligibility(state, { egg: owned.data.isEgg, fainted: owned.data.hp === 0, ribbons: owned.data.ribbons ?? undefined }));

/**
 * ChooseMonForMoveTutor: a tela de equipe do jogo com "Ensinar a qual POKéMON?" e, no lugar do HP de cada um,
 * APTO!, NÃO APTO! ou APRENDIDO (DisplayPartyPokemonDataToTeachMove).
 */
async function tutorPartyImage(session: Session, move: string, cursor: number) {
  const { container, userId } = session;
  const party = await container.game.party(userId);
  const at = party.length ? ((cursor % party.length) + party.length) % party.length : 0;
  const descriptions = { ok: PARTY_DESCRIPTIONS.able, cannot: PARTY_DESCRIPTIONS.notAble, knows: PARTY_DESCRIPTIONS.learned } as const;
  const mons = party.map((owned) => ({ ...partyScreenMon(container, owned.data), description: descriptions[tutorCheck(container, owned, move)] }));
  const png = await renderPartyScreen({ versionGroup: gameOf(userId), party: mons, cursor: at, message: PARTY_DESCRIPTIONS.teachWhich }, { scale: 3 }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a equipe", error);
    return undefined;
  });
  return png ? attachment(png, "equipe.png") : undefined;
}

/** SelectMoveDeleterMove: o resumo na página de golpes (PSS_MODE_SELECT_MOVE) com o cursor no golpe. */
async function forgetMoveImage(session: Session, pokemonId: number, cursor: number) {
  const { container } = session;
  const owned = await container.pokemon.findById(pokemonId);
  if (!owned) return undefined;
  const mon = summaryMon(container, owned, gameOf(session.userId), { name: session.playerName, gender: session.trainer.gender === "female" ? "female" : "male", otId: container.game.otId(session.trainer) });
  const moveCursor = Math.max(0, Math.min(owned.data.moves.length - 1, cursor));
  const png = await renderSummaryScreen({ versionGroup: gameOf(session.userId), page: "move-detail", moveCursor, mon }, { scale: 3, sprites: container.sprites }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o resumo", error);
    return undefined;
  });
  return png ? attachment(png, "golpes.png") : undefined;
}

/** A arte das telas do jogo do save. */
const gameArt = (session: Session): GameArt => ({ versionGroup: gameOf(session.userId), ...(session.state.options?.windowFrame ? { frame: session.state.options.windowFrame } : {}) });

/** A janela OPTION do Emerald, com o cursor na linha que o jogador acabou de mudar. Em Kanto as Opções continuam por cima do mapa. */
async function optionImage(session: Session, cursor: number) {
  if (gameOf(session.userId) !== "emerald") return undefined;
  const { battleStyle = "shift", battleSceneOff, windowFrame = 1 } = session.state.options ?? {};
  const png = await renderOptionScreen({ battleScene: battleSceneOff ? "off" : "on", battleStyle, frame: windowFrame, cursor }).catch((error: unknown) => {
    session.container.logger?.warn("Falha ao desenhar as Opções", error);
    return undefined;
  });
  return png ? attachment(png, "opcoes.png") : undefined;
}

/** A tela de compra do Poké Mart (shop.c): o balcão, a caixa de dinheiro, a lista com preços e a descrição. */
async function shopImage(session: Session, items: string[], wallet: number, selected: string | undefined) {
  const { container } = session;
  const look = lookCode(session.host.female, session.state.look);
  const goods = items.map((constant) => container.gameData.item(itemNameOf(constant))).filter((item) => item !== undefined);
  const cursor = selected ? Math.max(0, goods.findIndex((item) => item.name === selected)) : 0;
  const png = await renderShopScreen({
    world: session.host.world,
    scene: snapshot(session.host, ""),
    female: session.host.female,
    ...(look ? { look } : {}),
    money: wallet,
    items: goods.map((item) => ({ name: item.name, displayName: item.displayName, price: martPrice(session.host, item.price), description: container.text.itemDescription(item) ?? item.shortEffect ?? "" })),
    cursor,
    ...gameArt(session),
  }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a loja", error);
    return undefined;
  });
  return png ? attachment(png, "loja.png") : undefined;
}

/** O que se vende, como no jogo: os bolsos da mochila (sem os Itens-chave) e, no bolso, o que tem preço. */
async function sellView(session: Session, mart: ScreenOptions["mart"]) {
  const { container, userId } = session;
  const bag = await container.bag.get(userId);
  const sellable = (pocket: string) => depositItems(container, bag, pocket).filter((entry) => entry.item.price > 0);
  const pockets = DEPOSIT_POCKETS.filter((pocket) => sellable(pocket).length);
  const wanted = (mart?.item ? container.gameData.item(mart.item)?.pocket : undefined) ?? mart?.pocket;
  const pocket = wanted && (pockets as string[]).includes(wanted) ? wanted : (pockets[0] ?? "items");
  const entries = sellable(pocket);
  // sem nada escolhido, o primeiro da página já vem escolhido (com os botões), como na mochila
  const chosen = entries.find((entry) => entry.name === mart?.item) ?? entries[mart?.page ?? 0] ?? entries[0];
  return { bag, pockets, pocket, entries, chosen };
}

/** SELL do Poké Mart (Task_HandleShopMenuSell): a mochila do jogo com a caixa de dinheiro e a descrição do item. */
async function sellImage(session: Session, wallet: number, mart: ScreenOptions["mart"]) {
  const { container } = session;
  const { pocket, entries, chosen } = await sellView(session, mart);
  const row = Math.max(0, entries.findIndex((entry) => entry === chosen));
  const png = await renderBagScreen({
    versionGroup: gameOf(session.userId),
    gender: session.host.female ? "female" : "male",
    pocket: pocket as "items" | "poke-balls" | "tm-hm" | "berries",
    items: entries.map((entry) => ({ name: entry.name, displayName: entry.item.displayName, quantity: entry.quantity })),
    cursor: row,
    scroll: Math.max(0, row - 3),
    money: wallet,
    selected: false,
    ...(chosen ? { description: container.text.itemDescription(chosen.item) ?? chosen.item.shortEffect ?? "" } : {}),
  }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a mochila da venda", error);
    return undefined;
  });
  return png ? attachment(png, "vender.png") : undefined;
}

export interface ScreenOptions {
  notice?: string;
  /** Tela da loja: item escolhido para comprar/vender. */
  mart?: { mode: "buy" | "sell"; item?: string; /** Primeiro item da página do select (vender, quando passa de 25). */ page?: number; /** Bolso da mochila na venda. */ pocket?: string };
  /** Tela do PC: caixa à mostra, painel da equipe aberto e o Pokémon escolhido. */
  pc?: PcView;
  /** Fly escolhido: o mapa da região, com o cursor na cidade escolhida no select. */
  fly?: { to?: string | undefined };
  /** Multichoice: a opção em que o cursor está (▲ ▼). */
  choice?: number;
  /** Escolha na tela de equipe: o Pokémon em que o cursor está. */
  party?: number;
  /** Move Deleter: o golpe em que o cursor está no resumo. */
  move?: number;
  /** Union Room: o outro jogador escolhido (o menu de trocar e batalhar com ele). */
  union?: string;
  /** Outro jogador do mapa com quem o jogador foi falar (meet.ts): a lista de batalhar, trocar e ver o cartão. */
  meet?: string;
  /** A janela OPTION do jogo; o número é a linha dela em que o cursor fica. */
  settings?: true | number;
}

/** Onde os ponteiros do quarto estão: onde o jogador deixou, ou na hora do save. */
export function wallClockTime(session: Session, minutes?: number): ClockTime {
  return minutes == null ? gameTime(session.trainer.clockOffset ?? 0) : advanceClock({ hours: 0, minutes: 0 }, minutes);
}

type ChoicePause = Extract<ScriptPause, { kind: "choice" }>;

/** A janela do multichoice na tela, com o cursor onde o jogador deixou (ou no multichoicedefault). */
function choiceWindow(pause: ChoicePause, cursor: number | undefined): MultichoiceWindow {
  const count = pause.options.length;
  const at = (((Math.trunc(cursor ?? pause.cursor ?? 0) || 0) % count) + count) % count;
  return { x: pause.x ?? 0, y: pause.y ?? 0, options: pause.options, cursor: at, ...(pause.columns ? { columns: pause.columns } : {}), ...(pause.rows ? { rows: pause.rows } : {}) };
}

/** As respostas do multichoice: até 5 viram um botão cada (responde num clique); mais que isso, um select que responde direto. */
function choiceRows(userId: string, menu: MultichoiceWindow, about: readonly string[] = []) {
  if (menu.options.length <= 5) return [row(...menu.options.map((label, index) => button(userId, label.slice(0, 80), ["ans", index], index === menu.cursor ? ButtonStyle.Primary : ButtonStyle.Secondary)))];
  return [row(selectMenu(customId(PREFIX, userId, "choice"), "Escolha…", menu.options.map((label, index) => ({ label, value: String(index), ...(about[index] ? { description: about[index] } : {}) }))))];
}

export interface PcView {
  screen?: PcScreenName;
  /** HALL OF FAME do PC: quantos times para trás do mais novo (0 = o último que entrou). */
  hof?: number;
  /** HALL OF FAME do PC: o Pokémon escolhido no time. */
  hofMon?: number;
  /** Item escolhido na lista (retirar ou guardar). */
  item?: string;
  /** Retirar: a janela RETIRAR/DAR/CANCELAR, a quantidade ou a escolha de quem vai segurar. */
  step?: "menu" | "amount" | "give" | "toss";
  /** TOSS ITEM do Emerald: a quantidade que falta confirmar. */
  toss?: number;
  /** Guardar: o bolso da mochila aberto. */
  pocket?: string;
  /** Primeiro item da página do select (quando passa de 25). */
  page?: number;
  box?: number;
  party?: boolean;
  pick?: number;
  /** O papel de parede escolhido no select (só aparece na caixa; o botão Usar é que troca). */
  wallpaper?: number;
  /** MOVE POKéMON: para onde levar o escolhido ("p" = a equipe, "0" a "13" = a caixa; "auto" = onde ele está). */
  move?: string;
  /** RELEASE: a pergunta antes de soltar o escolhido. */
  release?: boolean;
  /** Caixa de correio: a carta escolhida na lista e o que fazer com ela (LER, MANDAR P/ MOCHILA, DAR). */
  mail?: number;
  mailStep?: "read" | "bag" | "give";
}

/** A tela do jogo: o mapa como no GBA e o que dá para fazer agora. */
export async function buildScreen(session: Session, options: ScreenOptions = {}): Promise<V2Payload> {
  const { state, userId, container } = session;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files = [];
  const shownMap = state.frames[0]?.map ?? state.map;
  const place = placeOf(shownMap, session.host.world.maps[shownMap]?.type);
  const header = "### " + (place ? resolveEmoji(container, placeEmoji(place)) : "📍") + " " + (pyramidPlace(state, shownMap) ?? mapLabel(shownMap, session.host.female));
  if (state.journey?.until !== undefined && !state.frames.length && !state.script) return journeyScreen(session, header, options.notice);
  if (state.travel?.hold && !state.frames.length) return holdScreen(session, header);
  if (state.travel && Date.now() < state.travel.until) {
    const image = await sceneImage(session, state.travel.scene, undefined, true);
    card.addTextDisplayComponents(text(header));
    if (image) {
      card.addMediaGalleryComponents(gallery({ url: image.url, description: mapLabel(state.map) }));
      files.push(image.file);
    }
    // o tempo fixo vale mesmo com o relógio do aparelho atrasado; o <t:R> do Discord conta sozinho
    const seconds = Math.max(1, Math.round((state.travel.until - Date.now()) / 1000));
    const until = "<t:" + Math.round(state.travel.until / 1000) + ":R>";
    const spot = searchSpot(state, session.host.world.maps[state.map]);
    card.addTextDisplayComponents(text(state.travel.search ? spot.emoji + " Procurando Pokémon " + spot.where + "… até ~" + seconds + " s (" + until + ")." : "🚶 " + state.travel.label + "… chega em ~" + seconds + " s (" + until + ")."));
    // os controles de onde ele saiu continuam na tela, desativados, até chegar
    const saved = state.player;
    const origin = state.travel.scene.player;
    state.player = { ...saved, x: origin.x, y: origin.y, facing: origin.facing };
    let routes: Route[] = [];
    try {
      routes = await visibleRoutes(session);
    } finally {
      state.player = saved;
    }
    mapControls(session, card, routes, true);
    return v2(card, files);
  }
  const frames = state.frames;
  if (frames.length) {
    const count = frameGroup(frames);
    const group = frames.slice(0, count);
    const pause = state.script?.pause;
    const last = count === frames.length;
    const menu = last && pause?.kind === "choice" ? choiceWindow(pause, options.choice) : undefined;
    const image = await sceneImage(session, group[0]!, undefined, false, menu);
    card.addTextDisplayComponents(text(header));
    if (image) {
      card.addMediaGalleryComponents(gallery({ url: image.url, description: mapLabel(group[0]!.map) }));
      files.push(image.file);
    }
    card.addTextDisplayComponents(text(renderDialogue(container, group, { player: session.playerName, rival: session.host.rivalName, region: session.state.region })));
    if (last && pause?.kind === "yesno") {
      card.addActionRowComponents(row(button(userId, "Sim", ["ans", 1], ButtonStyle.Success), button(userId, "Não", ["ans", 0], ButtonStyle.Danger)));
    } else if (menu) {
      card.addActionRowComponents(...choiceRows(userId, menu));
    } else {
      card.addActionRowComponents(row(button(userId, "Continuar", ["next", count, frames.length], ButtonStyle.Primary, "▶️")));
    }
    // as setas e os menus do mapa continuam embaixo da fala, desativados (a tela não pula quando o diálogo acaba)
    if (!menu) mapControls(session, card, await visibleRoutes(session).catch(() => []), true);
    return v2(card, files);
  }
  const pause = state.script?.pause;
  if (pause?.kind === "starter") return starterScreen(session, header, pause.pick);
  if (pause?.kind === "clock") return clockScreen(session, header, pause);
  const own = await emeraldScreen(session, header, options.notice);
  if (own) return own;
  if (pause?.kind === "decor") return decorScreen(session, header, pause);
  if (pause?.kind === "mart" && pause.decor) return decorShopScreen(session, header, pause.items, options.mart?.item, options.notice);
  if (pause?.kind === "cutscene") return cutsceneScreen(session, header, pause.scene);
  if (pause?.kind === "diploma") return diplomaScreen(session, header, Boolean(pause.national));
  if (pause?.kind === "hall-of-fame") return hallOfFameScreen(session, header);
  if (pause?.kind === "credits") return creditsScreen(session, header);
  if (pause?.kind === "wireless") return wirelessCard(container, session.guild, header, button(userId, "Fechar", ["wclose"], ButtonStyle.Secondary, "✖️"));
  if (pause?.kind === "nickname" && pause.hatched) return hatchScreen(session, header, pause.pokemonId);
  if (!pause && options.meet) {
    const meeting = await meetScreen(session, header, options.meet, options.notice);
    if (meeting) return meeting;
    options = { notice: "👥 Esse treinador não está mais por aqui." };
  }
  const trainer = (await container.trainers.find(userId)) ?? session.trainer;
  const buying = pause?.kind === "mart" && options.mart?.mode !== "sell";
  const selling = pause?.kind === "mart" && options.mart?.mode === "sell";
  const idleRoutes = pause ? undefined : await visibleRoutes(session);
  const optionScreen = !pause && options.settings !== undefined ? await optionImage(session, Number(options.settings === true ? 0 : options.settings)) : undefined;
  const flight = pause ? undefined : options.fly;
  const image = flight ? undefined : optionScreen ?? (buying ? await shopImage(session, pause.items, trainer.money, options.mart?.item) : selling ? await sellImage(session, trainer.money, options.mart) : pause?.kind === "party" ? await partyPickImage(session, options.party ?? 0, pause) : pause?.kind === "tutor" ? (pause.pokemonId === undefined ? await tutorPartyImage(session, pause.move, options.party ?? 0) : await forgetMoveImage(session, pause.pokemonId, options.move ?? 0)) : pause?.kind === "forget-move" ? await forgetMoveImage(session, pause.pokemonId, options.move ?? 0) : pause?.kind === "pc" ? await pcScreenImage(session, options.pc ?? {}) : pause?.kind === "slots" ? await slotImage(session, pause) : await sceneImage(session, snapshot(session.host, ""), idleRoutes && routeLabels(idleRoutes), false, pause?.kind === "choice" ? choiceWindow(pause, options.choice) : undefined));
  const event = currentEvent();
  const sighting = state.region ? undefined : sightingIn(session.guild?.id);
  const raid = state.region ? undefined : raidIn(session.guild?.id);
  card.addTextDisplayComponents(text(header, event ? "-# " + eventTitle(container, event) + " até <t:" + Math.floor(event.end / 1000) + ":t>: " + describeEvent(container, event) : null, sighting && sighting.map !== state.map ? "-# " + sightingLine(container, sighting) + "." : null, raid && raid.map !== state.map ? "-# " + raidLine(container, raid) + "." : null));
  if (image) {
    card.addMediaGalleryComponents(gallery({ url: image.url, description: optionScreen ? "Opções" : buying ? "Poké Mart" : pause?.kind === "party" || (pause?.kind === "tutor" && pause.pokemonId === undefined) ? "Equipe" : pause?.kind === "tutor" ? "Golpes" : pause?.kind === "forget-move" ? "Golpes" : pause?.kind === "pc" ? "PC" : pause?.kind === "slots" ? "Slot machine" : mapLabel(state.map) }));
    files.push(image.file);
  }
  if (options.notice) card.addTextDisplayComponents(text(options.notice));
  if (pause) {
    switch (pause.kind) {
      case "yesno":
        card.addActionRowComponents(row(button(userId, "Sim", ["ans", 1], ButtonStyle.Success), button(userId, "Não", ["ans", 0], ButtonStyle.Danger)));
        break;
      case "choice":
        card.addActionRowComponents(...choiceRows(userId, choiceWindow(pause, options.choice), pause.about));
        break;
      case "battle":
      case "wild":
        card.addActionRowComponents(row(button(userId, "Batalhar", ["fight"], ButtonStyle.Danger, "⚔️")));
        break;
      case "nickname": {
        const owned = await container.pokemon.findById(pause.pokemonId);
        const name = owned ? (container.emojis.pokemon(owned.data.species) + " **" + pokemonName(container, owned.data) + "**").trim() : "seu Pokémon";
        card.addTextDisplayComponents(text(pause.rename ? "Qual vai ser o novo apelido de " + name + "?" : pause.ask ? "Quer dar um apelido ao " + name + " capturado?" : "Quer dar um apelido ao " + name + "?"));
        card.addActionRowComponents(row(button(userId, pause.ask ? "Sim" : pause.rename ? "Escolher o novo apelido" : "Escolher apelido", ["nick"], ButtonStyle.Primary, "✏️"), button(userId, pause.ask ? "Não" : pause.rename ? "Manter o nome" : "Não precisa", ["nickskip"])));
        break;
      }
      case "mart":
        await martControls(session, card, pause.items, trainer.money, options.mart);
        break;
      case "minigame": {
        // TryBecomeLinkLeader: em vez de procurar o grupo pelo adaptador sem fio, os outros treinadores do servidor
        const { min, max } = MINIGAME_LIMITS[pause.game];
        // o Modo G dos Concursos é só para quatro
        const limits = { min: pause.game === "contest" && pause.full ? max : min, max };
        card.addTextDisplayComponents(text("📡 **" + MINIGAME_TITLES[pause.game] + "** é " + (limits.min === max ? "para " + max : "de " + min + " a " + max) + " treinadores. Escolha quem você vai chamar: a sala abre no canal e cada um entra por lá."));
        card.addActionRowComponents(row(new UserSelectMenuBuilder().setCustomId(customId(PREFIX, userId, "mgsel")).setPlaceholder("Chamar treinadores…").setMinValues(limits.min - 1).setMaxValues(limits.max - 1)));
        card.addActionRowComponents(row(button(userId, "Não chamar ninguém", ["linkcancel"], ButtonStyle.Danger)));
        break;
      }
      case "easychat": {
        // a tela do Easy Chat: as 4 palavras do perfil numa janela (2 linhas de 2, como no Cartão de Treinador)
        const [a, b, c, d] = profileOf(state);
        card.addTextDisplayComponents(text("💬 **Perfil (Easy Chat):** escreva 4 palavras curtas que digam quem você é. Ele aparece na Union Room para os outros treinadores.\n> " + a + " " + b + "\n> " + c + " " + d));
        card.addActionRowComponents(row(button(userId, "Escrever o perfil", ["ecwrite"], ButtonStyle.Primary, "✏️"), button(userId, "Desistir", ["eccancel"])));
        break;
      }
      case "link": {
        // o cabo do Game Link: em vez do outro Game Boy, os outros treinadores do servidor
        const names: Record<string, string> = {};
        for (const id of [...(pause.waiting ?? []), ...(pause.joined ? [pause.joined] : [])]) names[id] = (await memberName(session.guild, id)) ?? "Treinador";
        const step = linkStep(pause, names);
        card.addTextDisplayComponents(text(step.prompt));
        if (step.count) card.addActionRowComponents(row(new UserSelectMenuBuilder().setCustomId(customId(PREFIX, userId, "link")).setPlaceholder(step.placeholder).setMinValues(step.count).setMaxValues(step.count)));
        card.addActionRowComponents(row(button(userId, step.count ? "Não conectar" : "Desconectar", ["linkcancel"], ButtonStyle.Danger)));
        break;
      }
      case "seat":
        // Task_EnterCableClubSeat: sentado esperando os outros; B levanta (CABLE_SEAT_FAILED)
        card.addTextDisplayComponents(text("🪑 Esperando " + (state.link && state.link.members.length > 2 ? "os outros sentarem" : "o outro treinador sentar") + ". Quando todos estiverem no lugar, " + (state.link?.mode === "trade" ? "a troca" : "a batalha") + " começa no canal."));
        card.addActionRowComponents(row(button(userId, "Levantar", ["seatleave"])));
        break;
      case "pc":
        await pcControls(session, card, options.pc);
        // a AJUDA do PC (HELPCONTEXT_PC / HELPCONTEXT_BEDROOM_PC) nos menus do PC; a caixa já usa todas as linhas
        if (pcScreen(session, options.pc) !== "storage") card.addActionRowComponents(row(helpOpenButton(userId, screenHelpContext(state, session.host.world))));
        break;
      case "tutor":
        await tutorControls(session, card, pause.move, pause.pokemonId, options.party ?? 0, pause.stopping);
        break;
      case "party":
        if (pause.purpose === "half") await halfPartyControls(session, card, pause.frontier);
        else await partyPickControls(session, card, pause.purpose, options.party ?? 0);
        break;
      case "forget-move":
        await forgetMoveControls(session, card, pause.pokemonId, options.move ?? 0);
        break;
      case "relearn":
        await relearnControls(session, card, pause, options.move ?? 0);
        break;
      case "slots":
        slotControls(session, card, pause);
        break;
    }
    return v2(card, files);
  }
  const routes = idleRoutes ?? (await visibleRoutes(session));
  if (options.settings !== undefined) {
    optionControls(session, card);
    return v2(card, files);
  }
  if (flight) {
    // CB2_OpenFlyMap: o mapa toma a tela; escolher no select leva o cursor até a cidade (o nome aparece na janela) e o botão voa (o A do jogo)
    const places = flyMapDestinations(session.host);
    const target = places.find((place) => place.id === flight.to);
    const flyMap = await flyMapImage(state, session.host.female, target?.id).catch(() => undefined);
    if (flyMap) {
      card.addMediaGalleryComponents(gallery({ url: flyMap.url, description: "Mapa do Fly" + (target ? ": " + target.label : "") }));
      files.push(flyMap.file);
    }
    card.addTextDisplayComponents(text(target ? "🕊️ Voar para **" + target.label + "**?" : "🕊️ Voar para onde?"));
    card.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(customId(PREFIX, userId, "fly")).setPlaceholder("Escolha a cidade").addOptions(places.slice(0, 25).map((place) => ({ label: place.label, value: place.id, default: place.id === target?.id })))));
    card.addActionRowComponents(row(...(target ? [button(userId, "Voar", ["flygo", target.id], ButtonStyle.Success, "🕊️")] : []), button(userId, "Não voar", ["stay"])));
    return v2(card, files);
  }
  // a seta parou na frente da passagem: entrar ou ficar (as setas e o menu continuam valendo embaixo)
  const passage = state.session.passage;
  if (passage && passage.x === state.player.x && passage.y === state.player.y) {
    const through = routes.find((route) => route.destination.key === passage.key);
    const door = /^Entrar( pelos fundos)?: (.+)$/.exec(passage.label);
    card.addTextDisplayComponents(text(door ? "**" + door[2] + "**: entrar" + (door[1] ?? "") + "?" : "**" + passage.label + "?**"));
    card.addActionRowComponents(row(button(userId, "Sim", ["pass"], ButtonStyle.Primary, resolveEmoji(container, through?.destination.emoji ?? "🚪", "🚪")), button(userId, "Não", ["nopass"])));
  }
  if (sighting && sighting.map === state.map && !state.journey) sightingControls(session, card, sighting);
  if (raid && raid.map === state.map && !state.journey) raidControls(session, card, raid);
  const [claim] = state.journey ? [] : raidClaims(userId);
  if (claim) raidClaimControls(session, card, claim);
  if (state.journey && state.journey.until === undefined) await journeyPanel(session, card);
  mapControls(session, card, routes);
  // as viagens começam só pelo site: o botão abre o mapa (Viajar até aqui)
  if (!state.journey && canJourney(session.host)) card.addActionRowComponents(row(siteTravelButton(container)));
  if (state.map === UNION_ROOM) await unionControls(session, card, options.union);
  const notes = await fieldNotes(session);
  if (notes.length) card.addSeparatorComponents(separator()).addTextDisplayComponents(text(...notes.map((note) => "-# " + note)));
  return v2(card, files);
}

/** O chefe da raid está neste lugar: o HP de todas as barras, quem está batalhando e o botão de entrar. */
function raidControls(session: Session, card: ContainerBuilder, raid: Raid): void {
  const { container, userId, state } = session;
  const now = Date.now();
  const waiting = now < raid.start;
  const crowd = raidCrowd(raid, now, userId);
  const start = Math.floor(raid.start / 1000);
  card.addTextDisplayComponents(
    text(
      "🔥 **Raid de " + raidName(container, raid) + " Nv. " + raid.pokemon.level + "** " + (waiting ? "começa aqui <t:" + start + ":R>." : "aqui, até <t:" + Math.floor(raid.end / 1000) + ":t>."),
      waiting ? null : hpBar(container.emojis, raidPool(raid), raid.maxBars * raid.maxHp) + " " + raidPercent(raid) + "%" + (crowd ? " · " + crowd + (crowd === 1 ? " treinador" : " treinadores") + " na batalha" : ""),
      "-# Todo mundo batalha ao mesmo tempo contra ele (até " + RAID_ROOM + "). Só dá EXP, e não dá para capturar.",
    ),
  );
  // o botão fica ligado antes da hora: quem clica vê quanto falta, sem ter que abrir a tela de novo quando ela começa
  card.addActionRowComponents(row(button(userId, "Entrar na raid", ["raid"], ButtonStyle.Danger, "🔥").setDisabled(crowd >= RAID_ROOM || Boolean(state.script))));
}

/** A EXP de uma raid em que o jogador ajudou e já tinha saído quando o chefe caiu. */
function raidClaimControls(session: Session, card: ContainerBuilder, claim: RaidClaim): void {
  const { container, userId } = session;
  const name = monMention(container, claim.pokemon.species, container.gameData.species(claim.pokemon.species)?.displayName ?? "Pokémon");
  card.addTextDisplayComponents(text("🎁 O " + name + " da raid foi derrotado depois que você saiu! A EXP de quem lutou espera por você até <t:" + Math.floor(claim.until / 1000) + ":d>."));
  card.addActionRowComponents(row(button(userId, "Receber a EXP da raid", ["raidxp", claim.raidId], ButtonStyle.Success, "🎁")));
}

/** O Pokémon do servidor está neste lugar: o HP de agora e o botão de enfrentar (uma batalha por vez). */
function sightingControls(session: Session, card: ContainerBuilder, sighting: Sighting): void {
  const { container, userId, state } = session;
  const busy = sightingBusy(sighting, userId, Date.now());
  const name = container.gameData.species(sighting.pokemon.species)?.displayName ?? "Pokémon";
  card.addTextDisplayComponents(
    text(
      "🌟 **" + (sighting.pokemon.shiny ? "✨ " : "") + sightingName(container, sighting) + " Nv. " + sighting.pokemon.level + " do servidor está aqui!** HP " + hpPercent(sighting) + "%" + (sighting.pokemon.status ? ", com status" : "") + ", até <t:" + Math.floor(sighting.end / 1000) + ":t>.",
      busy ? "-# ⚔️ Outro treinador está batalhando com ele agora." : "-# Uma batalha por vez. Se você fugir ou perder, ele fica com o HP que sobrar para o próximo.",
    ),
  );
  card.addActionRowComponents(row(button(userId, ("Enfrentar " + name).slice(0, 80), ["sight"], ButtonStyle.Danger, "🌟").setDisabled(Boolean(busy) || Boolean(state.script))));
}

/**
 * Os controles do mapa: as setas fixas, o menu de destinos e o de itens e golpes de campo. Andando (disabled),
 * ficam os mesmos de antes, todos desativados, até a tela da chegada trazer só os que dá para usar.
 */
/** Onde a rodada procura Pokémon: na água (surfando), na caverna, pelo chão de um prédio (Pokémon Tower, Mansion, Power Plant) ou no mato. */
function searchSpot(state: CampaignState, map: WorldMap | undefined): { where: string; emoji: string } {
  if (state.surfing) return { where: "na água", emoji: "🌊" };
  if (map?.type === "MAP_TYPE_UNDERGROUND") return { where: "na caverna", emoji: "🕳️" };
  if (map?.type === "MAP_TYPE_INDOOR") return { where: "por aqui", emoji: "👣" };
  return { where: "no mato", emoji: "🌿" };
}

function mapControls(session: Session, card: ContainerBuilder, routes: Route[], disabled = false): void {
  const { state, userId, container } = session;
  const here = session.host.world.maps[state.map]!;
  const walks = routes.filter((route) => route.destination.key.startsWith("e:"));
  const places = routes.filter((route) => !route.destination.key.startsWith("e:"));
  // as setas ficam sempre no mesmo lugar: sem caminho para aquele lado, o botão fica desativado
  const arrows = WALK_BUTTONS.map(({ facing, label, emoji }) => {
    const walk = walks.find((route) => route.destination.key === "e:" + facing);
    return button(userId, label, ["walk", facing], ButtonStyle.Secondary, emoji).setDisabled(disabled || !walk);
  });
  // a rodada no mato: só nos mapas com encontro, ativa quando há mato (ou água, surfando) do lado
  const tables = wildEncounters(here, state);
  const wild = state.surfing ? tables?.water : tables?.land;
  if (wild) arrows.push(button(userId, "Procurar", ["grass"], ButtonStyle.Success, searchSpot(state, here).emoji).setDisabled(disabled || Boolean(state.script) || !grassRoute(session.host, 1)));
  card.addActionRowComponents(row(...arrows));
  if (places.length) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(PREFIX, userId, "go"))
          .setPlaceholder("Para onde ir? O que fazer?")
          .setDisabled(disabled)
          .addOptions(
            ...places.slice(0, 25).map((route) => ({
              label: route.destination.label.slice(0, 100),
              value: route.destination.key.slice(0, 100),
              description: route.destination.soon ? "Em breve" : route.steps === 0 ? "Aqui do lado" : route.steps + (route.steps === 1 ? " passo" : " passos") + " · ~" + Math.max(1, Math.round(travelMs(route.steps, here, state) / 1000)) + " s",
              ...(componentEmoji(resolveEmoji(container, route.destination.emoji, "🔴")) ? { emoji: componentEmoji(resolveEmoji(container, route.destination.emoji, "🔴"))! } : {}),
            })),
          ),
      ),
    );
  }
  // o menu do jogo: os golpes de campo e itens registrados que a equipe tem e as Opções (equipe e mochila ficam no
  // .equipe e no .mochila; viajar é pelo site, no botão Viajar pelo site)
  const actions = fieldActions(session.host);
  if (!state.script && mysteryGiftEnabled(state)) actions.push({ key: "f:mgift", label: "Mystery Gift", description: "Wonder Cards e Wonder News", emoji: "🎁" });
  if (!state.script) actions.push({ key: "f:options", label: "Opções", description: "Estilo de batalha: " + (state.options?.battleStyle === "set" ? "FIXO (Set)" : "TROCAR (Shift)") + " · Cena de batalha: " + (state.options?.battleSceneOff ? "DESLIGADA" : "LIGADA") + " · Repel · Evitar treinadores", emoji: "⚙️" });
  if (!state.script) actions.push({ key: "f:help", label: "Ajuda", description: "O que fazer agora, como fazer, termos, tipos e como o bot funciona", emoji: "❓" });
  if (actions.length) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(PREFIX, userId, "field"))
          .setPlaceholder("📋 Menu: Opções, Ajuda…")
          .setDisabled(disabled)
          .addOptions(
            actions.slice(0, 25).map((action) => {
              const emoji = componentEmoji(resolveEmoji(container, action.emoji, "💿"));
              return { label: action.label.slice(0, 100), value: action.key, description: clip(action.description), ...(emoji ? { emoji } : {}) };
            }),
          ),
      ),
    );
  }
}

/** Duração da viagem em texto: "40 s", "12 min", "2 h 05 min". */
export function durationLabel(ms: number): string {
  if (ms < 59_500) return Math.max(1, Math.round(ms / 1000)) + " s";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return minutes + " min";
  return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") + " min" : "");
}

/** Os Repels da mochila (do mais fraco ao mais forte), para usar na viagem. */
async function repelOptions(session: Session): Promise<{ item: string; count: number; steps: number }[]> {
  const bag = await session.container.bag.get(session.userId);
  return [...REPELS].flatMap((item) => ((bag[item] ?? 0) > 0 ? [{ item, count: bag[item]!, steps: Number(session.container.gameData.item(item)?.holdEffectParam ?? 0) }] : []));
}

function repelSelect(session: Session, repels: { item: string; count: number; steps: number }[], args: (string | number)[], placeholder: string): StringSelectMenuBuilder {
  const { container, userId } = session;
  return new StringSelectMenuBuilder()
    .setCustomId(customId(PREFIX, userId, ...args))
    .setPlaceholder(placeholder)
    .addOptions(
      repels.map((repel) => {
        const emoji = componentEmoji(container.emojis.item(repel.item, ""));
        return { label: (container.gameData.item(repel.item)?.displayName ?? repel.item) + " (" + repel.count + "×)", value: repel.item, description: "Pokémon mais fracos que o primeiro da equipe fogem por " + repel.steps + " passos", ...(emoji ? { emoji } : {}) };
      }),
    );
}

/** A linha do Repel na viagem: quantos passos faltam e se outro vai ser usado quando acabar. */
function repelStatus(session: Session): string {
  const { state, container } = session;
  const left = Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0);
  const reuse = state.journey?.repel ?? (state.options?.autoRepel ? state.lastRepel?.item : undefined);
  const again = reuse ? " · quando acabar, usa outro " + itemMention(container, reuse) : "";
  if (left > 0) return "🧴 Repel ativo: mais " + left + (left === 1 ? " passo" : " passos") + again;
  return again ? "🧴 Sem Repel agora" + again : "🌿 Sem Repel: os Pokémon selvagens podem parar a viagem no mato.";
}

const JOURNEY_RULES =
  "-# Durante a viagem dá para ver a equipe, a mochila, a Pokédex e o ranking e usar itens como Potion. Andar, batalhar com outros jogadores e trocar ficam para quando ela acabar. Quando algo acontecer no caminho, o aviso chega no seu tópico de jogo (ou na DM, como você escolheu nas Opções).";

/** O botão que leva ao mapa do site, onde as viagens começam (Viajar até aqui). */
export function siteTravelButton(container: Container, label = "Viajar pelo site"): ButtonBuilder {
  return new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setEmoji("🧭").setURL((container.config.site?.url ?? "https://slidedex.site").replace(/\/$/, "") + "/mapa?eu=1");
}

/** A dica de que conversar adianta a viagem (e quanto já adiantou). */
function chatLine(journey: { chat?: number }): string {
  const done = journey.chat ? "💬 A conversa já adiantou **" + durationLabel(journey.chat) + "** desta viagem. " : "💬 ";
  return "-# " + done + "Cada mensagem sua no chat adianta a viagem em 15 s, e responder ou mencionar alguém vale 30 s (no máximo uma mensagem a cada 30 s).";
}

const counted = (value: number, one: string, many: string) => value + " " + (value === 1 ? one : many);

/** O diário da viagem: o que parou no caminho e quanto a conversa adiantou (vazio se nada aconteceu). */
export function journeyDiary(journey: { log?: { wild: number; trainers: number; scenes: number }; chat?: number }): string {
  const parts = [
    journey.log?.wild ? "🌿 " + counted(journey.log.wild, "selvagem", "selvagens") : "",
    journey.log?.trainers ? "❗ " + counted(journey.log.trainers, "treinador", "treinadores") : "",
    journey.log?.scenes ? "📜 " + counted(journey.log.scenes, "cena", "cenas") : "",
    journey.chat ? "💬 a conversa adiantou " + durationLabel(journey.chat) : "",
  ].filter(Boolean);
  return parts.length ? "-# No caminho: " + parts.join(" · ") : "";
}

/** A barra de progresso da viagem (passos andados de todos os passos do caminho). */
export function journeyProgress(journey: { steps: number; total?: number }): string | undefined {
  if (!journey.total) return undefined;
  const share = Math.min(1, journey.steps / journey.total);
  const filled = Math.round(share * 12);
  return "▰".repeat(filled) + "▱".repeat(12 - filled) + " **" + Math.floor(share * 100) + "%** do caminho";
}

/** Quantos da equipe estão de pé e quanto do HP somado sobrou (sem os ovos); weak: alguém desmaiado ou menos de 35% do HP. */
export async function teamHealth(container: Container, userId: string): Promise<{ standing: number; total: number; share: number; weak: boolean }> {
  const party = (await container.pokemon.party(userId)).filter((owned) => !owned.data.isEgg);
  let hp = 0;
  let max = 0;
  let standing = 0;
  for (const owned of party) {
    const status = hpOf(container, owned.data);
    hp += Math.max(0, status.hp);
    max += status.maxHp;
    if (status.hp > 0) standing++;
  }
  const share = max ? hp / max : 0;
  return { standing, total: party.length, share, weak: party.length > 0 && (share < 0.35 || standing < party.length) };
}

/** Uma linha sobre a equipe para a viagem (quantos de pé e o HP somado), com aviso se ela estiver fraca. */
async function partyHealth(session: Session): Promise<string | undefined> {
  const { standing, total, share, weak } = await teamHealth(session.container, session.userId);
  if (!total) return undefined;
  const line = "❤️ Equipe: " + standing + "/" + total + " de pé · " + Math.round(share * 100) + "% do HP";
  if (!standing) return line + ". ⚠️ **Todos desmaiados:** o primeiro selvagem do caminho leva você de volta ao Centro Pokémon.";
  return weak ? line + ". ⚠️ Equipe fraca: se houver um Centro Pokémon no caminho, a viagem para nele antes e cura a equipe." : line + ".";
}

/** O desvio até o Centro Pokémon e a fila de destinos, numa linha cada (null se não houver). */
function journeyPlanLines(journey: Journey): (string | null)[] {
  return [
    journey.via ? "🛣️ Trajeto: **" + JOURNEY_VIA_NAMES[journey.via] + "**" + (journey.via === "desafiar" ? ". Passa na frente de cada treinador ainda não enfrentado, e depois de cada vitória a viagem segue sozinha." : "") : null,
    journey.healing ? "🏥 Equipe fraca: antes, uma parada em **" + journey.healing.label + "** para curar todo mundo." : null,
    journey.next?.length ? "➡️ Depois: " + journey.next.map((entry) => "**" + entry.label + "**").join(" → ") : null,
  ];
}

/** O select para pôr uma cidade na fila (e o Limpar fila), junto dos outros botões da viagem. */
function queueRow(session: Session, card: ContainerBuilder): ButtonBuilder[] {
  const { container, userId, state, host } = session;
  const journey = state.journey!;
  const queue = journey.next ?? [];
  const last = queue.at(-1)?.key ?? journey.key;
  const towns = journeyPlaces(host).filter((place) => place.key.startsWith("h:") && place.key !== last).slice(0, 25);
  if (queue.length < JOURNEY_QUEUE && towns.length) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(PREFIX, userId, "jnext"))
          .setPlaceholder(queue.length ? "Depois, seguir ainda para… (" + queue.length + "/" + JOURNEY_QUEUE + " na fila)" : "Ao chegar, seguir para… (fila de até " + JOURNEY_QUEUE + ")")
          .addOptions(
            towns.map((place) => {
              const emoji = componentEmoji(resolveEmoji(container, place.emoji, "🧭"));
              return { label: place.label.slice(0, 100), value: place.key, ...(emoji ? { emoji } : {}) };
            }),
          ),
      ),
    );
  }
  return queue.length ? [button(userId, "Limpar fila", ["jqclear"], ButtonStyle.Secondary, "🧹")] : [];
}

/** A tela da viagem em andamento: onde o jogador está agora, a chegada prevista, o Repel e o Cancelar. */
async function journeyScreen(session: Session, header: string, notice?: string): Promise<V2Payload> {
  const { state, userId } = session;
  const journey = state.journey!;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files = [];
  card.addTextDisplayComponents(text(header));
  const image = await sceneImage(session, snapshot(session.host, ""));
  if (image) {
    card.addMediaGalleryComponents(gallery({ url: image.url, description: mapLabel(state.map) }));
    files.push(image.file);
  }
  if (notice) card.addTextDisplayComponents(text(notice));
  const eta = journey.eta && journey.eta > Date.now() ? "<t:" + Math.round(journey.eta / 1000) + ":R>" : "em instantes";
  card.addTextDisplayComponents(
    text(
      "🧭 **Viajando até " + journey.label + "** · agora em **" + mapLabel(state.map) + "**",
      "⏱️ Chegada " + eta + ", se nada aparecer no caminho · 👣 " + journey.steps.toLocaleString("pt-BR") + (journey.steps === 1 ? " passo andado" : " passos andados"),
      journeyProgress(journey),
      ...journeyPlanLines(journey),
      repelStatus(session),
      journeyDiary(journey),
      chatLine(journey),
      JOURNEY_RULES,
    ),
  );
  const repels = await repelOptions(session);
  if (repels.length) card.addActionRowComponents(row(repelSelect(session, repels, ["jrepel"], "Usar um Repel (e outro quando acabar)…")));
  const clear = queueRow(session, card);
  card.addActionRowComponents(row(button(userId, "Atualizar", ["stay"], ButtonStyle.Secondary, "🔄"), ...clear, button(userId, "Cancelar viagem", ["jcancel"], ButtonStyle.Danger, "✖️")));
  return v2(card, files);
}

let routeSource: ((userId: string) => Promise<Buffer | undefined>) | undefined;

/** De onde vem o mapa do trajeto do .viagem (o site desenha a partir dos blocos de Kanto). */
export function setJourneyRouteSource(source: ((userId: string) => Promise<Buffer | undefined>) | undefined): void {
  routeSource = source;
}

/**
 * O .viagem, como um trajeto no Google Maps: o mapa com o caminho que falta, onde o jogador está, os passos dados e os
 * que faltam, a chegada, o que tem no caminho e a fila. Sem viagem, leva ao mapa do site (as viagens começam só por lá).
 */
export async function journeyStatus(session: Session, notice?: string): Promise<V2Payload> {
  const { state, userId, container, host } = session;
  const journey = state.journey;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files: ReturnType<typeof attachment>["file"][] = [];
  const siteLink = siteTravelButton(container, "Abrir no mapa do site");
  if (!journey) {
    card.addTextDisplayComponents(
      text(
        "### 🧭 Viagem",
        notice ?? null,
        "Você não está viajando agora. As viagens começam pelo **mapa do site**: clique em qualquer ponto e escolha **Viajar até aqui**. Vale até para lugares que você ainda não visitou, se o caminho já estiver aberto no seu jogo, e o site mostra antes o traçado e o que tem no caminho.",
        "-# A viagem anda sozinha e os avisos (as paradas e a chegada) chegam no seu tópico de jogo aqui no Discord.",
      ),
    );
    card.addActionRowComponents(row(siteTravelButton(container)));
    return v2(card, files);
  }
  const moving = journey.until !== undefined;
  const plan = canJourney(host) ? planJourney(host, journey) : null;
  const png = plan && routeSource ? await routeSource(userId).catch(() => undefined) : undefined;
  card.addTextDisplayComponents(text("### 🧭 Viagem até " + journey.label, notice ?? null));
  if (png) {
    const image = attachment(png, "viagem.png");
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Trajeto até " + journey.label }));
    files.push(image.file);
  }
  const left = plan ? plan.steps + (journey.healing?.steps ?? 0) : 0;
  const total = journey.steps + left;
  const eta = journey.eta && journey.eta > Date.now() ? "<t:" + Math.round(journey.eta / 1000) + ":R> (às <t:" + Math.round(journey.eta / 1000) + ":t>)" : "em instantes";
  const preview = plan ? journeyPreview(host, plan) : undefined;
  const ahead: string[] = [];
  if (preview) {
    if (preview.trainers.length) ahead.push("⚔️ " + preview.trainers.length + (preview.trainers.length === 1 ? " treinador vê" : " treinadores veem") + " o caminho (" + [...new Set(preview.trainers.map((trainer) => mapLabel(trainer.map)))].join(", ") + ")");
    if (preview.scenes.length) ahead.push("🎬 " + (preview.scenes.length === 1 ? "uma cena" : preview.scenes.length + " cenas") + " da história (" + [...new Set(preview.scenes.map((scene) => mapLabel(scene.map)))].join(", ") + ")");
    if (preview.wildSteps) ahead.push("🌿 " + preview.wildSteps.toLocaleString("pt-BR") + " passos com Pokémon selvagem (" + preview.wildMaps.map((id) => mapLabel(id)).join(", ") + ")");
    if (preview.caves.length) ahead.push("⛰️ " + preview.caves.join(", "));
    if (preview.centers.length) ahead.push("🏥 " + preview.centers.join(", "));
  }
  card.addTextDisplayComponents(
    text(
      (moving ? "🚶 **Andando** · agora em **" : "⏸️ **Parada** em **") + mapLabel(state.map) + "**" + (moving ? "" : ": resolva o que aconteceu no \u0060" + container.config.discord.prefix + "jogar\u0060 e continue."),
      plan ? "👣 " + journey.steps.toLocaleString("pt-BR") + " passos andados · faltam **" + left.toLocaleString("pt-BR") + "** (~" + durationLabel(plan.ms + (journey.healing?.ms ?? 0)) + " andando)" : "🚧 Daqui não há caminho até lá agora.",
      plan ? journeyProgress({ steps: journey.steps, total }) ?? null : null,
      moving ? "⏱️ Chegada " + eta + ", se nada aparecer no caminho." : null,
      plan ? "🗺️ " + routeNames(plan.maps, host.world).join(" → ") : null,
      ahead.length ? "**No caminho**\n" + ahead.map((line) => "- " + line).join("\n") : plan ? "-# Nada no caminho deve parar a viagem." : null,
      ...journeyPlanLines(journey),
      repelStatus(session),
      journeyDiary(journey),
      moving ? chatLine(journey) : null,
    ),
  );
  const buttons = [button(userId, "Atualizar", ["vstat"], ButtonStyle.Secondary, "🔄")];
  if (!moving && plan) buttons.push(button(userId, "Continuar viagem", ["jcont"], ButtonStyle.Success, "🧭"));
  buttons.push(button(userId, "Cancelar viagem", ["jcancel"], ButtonStyle.Danger, "✖️"));
  card.addActionRowComponents(row(...buttons, siteLink));
  return v2(card, files);
}

/** A parada da viagem: o encontro, o treinador ou a cena esperando o jogador. */
async function holdScreen(session: Session, header: string): Promise<V2Payload> {
  const { state, userId } = session;
  const travel = state.travel!;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files = [];
  card.addTextDisplayComponents(text(header));
  const image = await sceneImage(session, travel.scene);
  if (image) {
    card.addMediaGalleryComponents(gallery({ url: image.url, description: mapLabel(state.map) }));
    files.push(image.file);
  }
  card.addTextDisplayComponents(text(travel.label, state.journey ? "-# A viagem até **" + state.journey.label + "** espera aqui. Depois disso, é só continuar." : null));
  const fight = travel.arrival.kind === "encounter" || travel.arrival.kind === "trainer";
  const wild = travel.arrival.kind === "encounter";
  if (wild && state.journey) card.addTextDisplayComponents(text("-# **Fugir** tenta escapar com a chance do jogo (pela velocidade): dando certo, a viagem segue na hora. Se a batalha acontecer, a viagem continua sozinha quando ela acabar."));
  card.addActionRowComponents(
    row(
      button(userId, fight ? "Batalhar" : "Continuar", ["hold"], fight ? ButtonStyle.Danger : ButtonStyle.Primary, fight ? "⚔️" : "▶️"),
      ...(wild && state.journey ? [button(userId, "Fugir", ["hflee"], ButtonStyle.Secondary, "🏃")] : []),
    ),
  );
  return v2(card, files);
}

/** A viagem parada (depois do encontro, da cena, do Repel): quanto falta, Continuar e Cancelar. */
async function journeyPanel(session: Session, card: ContainerBuilder): Promise<void> {
  const { state } = session;
  const journey = state.journey!;
  const plan = canJourney(session.host) ? planJourney(session.host, journey) : null;
  card.addSeparatorComponents(separator());
  card.addTextDisplayComponents(
    text(
      "🧭 **Viagem até " + journey.label + "** parada aqui" + (plan ? " · faltam " + (plan.steps + (journey.healing?.steps ?? 0)).toLocaleString("pt-BR") + " passos (~" + durationLabel(plan.ms + (journey.healing?.ms ?? 0)) + ")" : " · daqui não há caminho até lá agora"),
      plan ? journeyProgress({ steps: journey.steps, total: journey.steps + plan.steps + (journey.healing?.steps ?? 0) }) : null,
      ...journeyPlanLines(journey),
      repelStatus(session),
      await partyHealth(session),
      journeyDiary(journey),
    ),
  );
  const repels = Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0) > 0 ? [] : await repelOptions(session);
  if (plan && repels.length) card.addActionRowComponents(row(repelSelect(session, repels, ["jrepel"], "Usar um Repel e continuar…")));
  const clear = queueRow(session, card);
  card.addActionRowComponents(row(button(session.userId, "Continuar viagem", ["jcont"], ButtonStyle.Success, "🧭").setDisabled(!plan), ...clear, button(session.userId, "Cancelar viagem", ["jcancel"], ButtonStyle.Danger, "✖️")));
}

/** A janela OPTION do jogo (o estilo de batalha) e as opções do bot: Repel automático e evitar treinadores na viagem. */
function optionControls(session: Session, card: ContainerBuilder): void {
  const { userId, state, container } = session;
  const set = state.options?.battleStyle === "set";
  const sceneOff = Boolean(state.options?.battleSceneOff);
  const auto = Boolean(state.options?.autoRepel);
  const dodge = Boolean(state.options?.dodgeTrainers);
  const notify = notifyMode(state);
  card.addTextDisplayComponents(
    text(
      "⚙️ **OPÇÕES**",
      "**Cena de batalha:** " + (sceneOff ? "DESLIGADA" : "LIGADA"),
      "-# Desligada, as batalhas da campanha pulam as animações dos golpes e dos status, como no jogo. As barras de PS, as mudanças de atributo, a Poké Ball, o Substitute e o Transform continuam.",
      "**Estilo de batalha:** " + (set ? "FIXO (Set)" : "TROCAR (Shift)"),
      "-# **TROCAR (Shift):** quando o Pokémon do treinador desmaia, o jogo pergunta se você quer trocar o seu antes de ele mandar o próximo.",
      "-# **FIXO (Set):** não pergunta; o seu continua na batalha. Como no jogo, nas batalhas duplas nunca há essa pergunta.",
      "**🧴 Repel automático:** " + (auto ? "LIGADO" : "DESLIGADO"),
      "-# Quando o efeito do Repel acaba, andando ou viajando, usa outro igual ao último" + (state.lastRepel ? " (" + itemMention(container, state.lastRepel.item) + ")" : "") + " sozinho, enquanto tiver na mochila.",
      "**🙈 Evitar treinadores na viagem:** " + (dodge ? "LIGADO" : "DESLIGADO"),
      "-# O caminho das viagens (que começam pelo site) desvia da visão dos treinadores que você ainda não enfrentou, mesmo ficando mais longo. Só passa na frente de um quando não há outro jeito de chegar.",
      "**🔔 Avisos do jogo:** " + NOTIFY_MODES[notify].label,
      "-# Onde chegam as paradas e a chegada da viagem, o lembrete da viagem parada e o cabo do Cable Club ligado: no seu tópico de jogo, por mensagem direta ou em lugar nenhum (a tela nova chega no tópico de qualquer jeito).",
    ),
  );
  card.addActionRowComponents(
    row(
      button(userId, "TROCAR (Shift)", ["opt", "shift"], set ? ButtonStyle.Secondary : ButtonStyle.Primary, "🔄").setDisabled(!set),
      button(userId, "FIXO (Set)", ["opt", "set"], set ? ButtonStyle.Primary : ButtonStyle.Secondary, "📌").setDisabled(set),
      button(userId, "Cena de batalha: " + (sceneOff ? "desligada" : "ligada"), ["opt", "scene"], sceneOff ? ButtonStyle.Secondary : ButtonStyle.Success, "🎬"),
    ),
    row(
      button(userId, "Repel automático: " + (auto ? "ligado" : "desligado"), ["opt", "repel"], auto ? ButtonStyle.Success : ButtonStyle.Secondary, "🧴"),
      button(userId, "Evitar treinadores: " + (dodge ? "ligado" : "desligado"), ["opt", "dodge"], dodge ? ButtonStyle.Success : ButtonStyle.Secondary, "🙈"),
      button(userId, "Voltar", ["stay"]),
    ),
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId(PREFIX, userId, "opt", "notify"))
        .setPlaceholder("🔔 Avisos do jogo: " + NOTIFY_MODES[notify].label)
        .addOptions((Object.keys(NOTIFY_MODES) as NotifyMode[]).map((mode) => ({ label: NOTIFY_MODES[mode].label, value: mode, description: NOTIFY_MODES[mode].description, emoji: NOTIFY_MODES[mode].emoji, default: mode === notify }))),
    ),
  );
  if (gameOf(userId) !== "emerald") return;
  const frame = state.options?.windowFrame ?? 1;
  card.addActionRowComponents(
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId(PREFIX, userId, "opt", "frame"))
        .setPlaceholder("Moldura das janelas: tipo " + frame)
        .addOptions(Array.from({ length: WINDOW_FRAMES }, (_, index) => ({ label: "Moldura: tipo " + (index + 1), value: String(index + 1), default: index + 1 === frame }))),
    ),
  );
}

export const UNION_ROOM = "MAP_UNION_ROOM";

/**
 * Falar com outro jogador no mapa (meet.ts): ele se vira para quem chamou e diz oi (gTexts_UR_HiDoSomething), e a
 * lista do que fazer juntos abre na tela. Batalhar abre a sala do Colosseum e Trocar, o convite do Trade Center.
 */
async function meetScreen(session: Session, header: string, otherId: string, notice?: string): Promise<V2Payload | undefined> {
  const { container, state, userId } = session;
  const other = (await meetPlayers(session)).find((player) => player.userId === otherId);
  if (!other) return undefined;
  const mons = (await container.pokemon.party(userId)).filter((owned) => !owned.data.isEgg).length;
  const ready = !meetProblem(state, mons);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header));
  const files = [];
  const image = await sceneImage(session, snapshot(session.host, ""), undefined, false, meetWindow(), other.userId);
  if (image) {
    card.addMediaGalleryComponents(gallery({ url: image.url, description: mapLabel(state.map) + ": " + other.name }));
    files.push(image.file);
  }
  card.addTextDisplayComponents(
    text(
      "👥 **" + other.name + ":** " + meetGreeting(other.female).replace("\n", " "),
      ready ? "-# O convite aparece aqui no canal marcando **" + other.name + "**, que aceita por lá. A batalha é a sala do Colosseum (formato e nível escolhidos nela), sem perder nada." : "-# ⚠️ " + MEET_NEED_TWO_MONS,
    ),
  );
  if (notice) card.addTextDisplayComponents(text(notice));
  card.addActionRowComponents(
    row(
      button(userId, "Batalha Simples", ["mbattle", other.userId, "single"], ButtonStyle.Danger, "⚔️").setDisabled(!ready),
      button(userId, "Batalha Dupla", ["mbattle", other.userId, "double"], ButtonStyle.Danger, "⚔️").setDisabled(!ready),
      button(userId, "Trocar", ["mtrade", other.userId], ButtonStyle.Primary, "🔁").setDisabled(!ready),
    ),
    row(button(userId, "Ver cartão", ["mcard", other.userId], ButtonStyle.Secondary, "🪪"), button(userId, "Voltar", ["stay"])),
  );
  return v2(card, files);
}

/** Os outros jogadores na Union Room que são deste servidor (os de fora não aparecem no menu, como no mapa). */
export async function unionRoomPlayers(session: Session): Promise<{ userId: string; name: string; profile: string }[]> {
  const rows = await session.container.campaigns.onMap(UNION_ROOM).catch(() => []);
  const found: { userId: string; name: string; profile: string }[] = [];
  for (const row of rows) {
    if (row.userId === session.userId || row.state.map !== UNION_ROOM) continue;
    if (!isPresent((await session.container.trainers.find(row.userId))?.lastActiveAt)) continue;
    const name = await memberName(session.guild, row.userId);
    if (name) found.push({ userId: row.userId, name, profile: profileOf(row.state).filter(Boolean).join(" ") });
  }
  return found;
}

/** Union Room: falar com outro jogador da sala abre o que dá para fazer com ele (no GBA: Trocar, Batalhar, Cartão). */
async function unionControls(session: Session, card: ContainerBuilder, chosen: string | undefined): Promise<void> {
  const { userId } = session;
  const players = await unionRoomPlayers(session);
  const other = chosen ? players.find((player) => player.userId === chosen) : undefined;
  card.addSeparatorComponents(separator());
  if (other) {
    card.addTextDisplayComponents(text("💬 O que você quer fazer com **" + other.name + "**? O convite aparece no canal para ele aceitar." + (other.profile ? "\n-# Perfil: " + other.profile : "")));
    // sListMenuItems_InviteToActivity: GREETINGS (o cartão), BATTLE e CHAT; a troca vem do TRADE
    card.addActionRowComponents(
      row(
        button(userId, "Trocar", ["utrade", other.userId], ButtonStyle.Primary, "🔁"),
        button(userId, "Batalha Simples", ["ubattle", other.userId, "single"], ButtonStyle.Danger, "⚔️"),
        button(userId, "Batalha Dupla", ["ubattle", other.userId, "double"], ButtonStyle.Danger, "⚔️"),
      ),
      row(
        button(userId, "Bate-papo", ["uchat", other.userId], ButtonStyle.Success, "💬"),
        button(userId, "Ver cartão", ["ucard", other.userId], ButtonStyle.Secondary, "🪪"),
        button(userId, "Voltar", ["stay"]),
      ),
    );
    return;
  }
  // o bate-papo da sala (union_room_chat.c): entra no que está aberto com vaga ou abre um
  const chats = session.guild ? await guildChats(session.container, session.guild.id).catch(() => []) : [];
  const chatRow = row(button(userId, chats.length ? "Bate-papo (" + chats.reduce((sum, chat) => sum + chat.members.length, 0) + " conversando)" : "Abrir bate-papo", ["uchat"], ButtonStyle.Success, "💬"));
  if (!players.length) {
    card.addTextDisplayComponents(text("-# 📡 Ninguém mais do servidor está na Union Room agora. Quem entrar pelo 2º andar de um Centro Pokémon aparece aqui."));
    card.addActionRowComponents(chatRow);
    return;
  }
  card.addTextDisplayComponents(text("📡 **Union Room:** " + players.length + (players.length === 1 ? " treinador na sala." : " treinadores na sala.")));
  card.addActionRowComponents(
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId(PREFIX, userId, "union"))
        .setPlaceholder("Falar com um treinador da sala…")
        .addOptions(players.slice(0, 25).map((player) => ({ label: player.name.slice(0, 100), value: player.userId, emoji: { name: "🧑" }, ...(player.profile ? { description: clip("💬 " + player.profile) } : {}) }))),
    ),
    chatRow,
  );
}

/** Fichas no Coin Case (SLIDEDEX_COINS). */
export function coinsOf(state: CampaignState): number {
  return Number(state.vars.SLIDEDEX_COINS ?? 0);
}

/** O que a tela da slot machine mostra agora: rolos girando, o prêmio ou a derrota da última rodada, ou apostando. */
export function slotPhase(machine: SlotMachine): SlotPhase {
  if (machine.stopped !== undefined) return "spin";
  if (machine.last && machine.bet === 0) return machine.last.payout > 0 ? "win" : "lose";
  return "bet";
}

/** A cena de batalha do script (o velhinho capturando o Weedle): o GIF toca uma vez e "Continuar" segue o script. */
/** starter_choose.c: as três Poké Balls da mala do Birch e, com uma escolhida, o Pokémon e "Você escolhe este POKéMON?". */
async function starterScreen(session: Session, header: string, pick: number | undefined): Promise<V2Payload> {
  const { container, userId, host } = session;
  const species = HOENN_STARTERS.map((constant) => container.gameData.species(host.speciesDex(constant)!)!);
  const chosen = pick === undefined ? undefined : species[pick];
  const label = (index: number) => container.emojis.pokemon(species[index]!.dex) + " **" + species[index]!.displayName + "**";
  const [grass, fire, water] = species.map((entry) => ({ species: entry.dex, name: entry.displayName.toUpperCase(), category: container.text.genus(entry) }));
  const starters = [grass!, fire!, water!] as const;
  const failed = (error: unknown) => {
    container.logger?.warn("Falha ao desenhar a mala dos iniciais", error);
    return undefined;
  };
  const clip = chosen ? await renderEmeraldStarterClip({ starters, cursor: pick as 0 | 1 | 2, chosen: true }, { sprites: container.sprites }).catch(failed) : undefined;
  const still = clip?.png ?? (await renderEmeraldStarterScreen({ starters }, { sprites: container.sprites }).catch(failed));
  const build = (data: Buffer | undefined, file: string) => {
    const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header, "O PROF. BIRCH está em apuros! Escolha um POKéMON e salve ele!"));
    const picture = data ? attachment(data, file) : undefined;
    if (picture) card.addMediaGalleryComponents(gallery({ url: picture.url, description: chosen ? chosen.displayName : "A mala do Prof. Birch" }));
    if (chosen) {
      card.addTextDisplayComponents(text(label(pick!) + "\n" + container.text.genus(chosen) + "\nVocê escolhe este POKéMON?"));
      card.addActionRowComponents(row(button(userId, "Sim", ["starter", "yes"], ButtonStyle.Success), button(userId, "Não", ["starter", "no"], ButtonStyle.Danger)));
    } else card.addActionRowComponents(row(...species.map((entry, index) => button(userId, entry.displayName, ["starter", index], ButtonStyle.Primary))));
    return v2(card, picture ? [picture.file] : []);
  };
  if (!clip) return build(still, "iniciais.png");
  session.still = { payload: build(clip.png, "iniciais.png"), delayMs: ((await gifEnding(clip.gif).catch(() => undefined))?.durationMs ?? 1500) + 500 };
  return build(clip.gif, "iniciais.gif");
}

/** decoration.c: o menu DECORAÇÃO do PC da Secret Base e do quarto. */
async function decorScreen(session: Session, header: string, pause: DecorPause): Promise<V2Payload> {
  const { container, userId, host } = session;
  const press = (label: string, op: string, style = ButtonStyle.Secondary, emoji?: string, arg?: string) => button(userId, label, ["decor", op, ...(arg === undefined ? [] : [arg])], style, emoji);
  const png = await renderDecorating(host, pause).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o menu de decorar", error);
    return undefined;
  });
  const picture = png ? attachment(png, "decoracao.png") : undefined;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header));
  if (picture) card.addMediaGalleryComponents(gallery({ url: picture.url, description: "Decoração" }));
  const files = picture ? [picture.file] : [];
  const line = decorText(host, pause);
  if (line) card.addTextDisplayComponents(text("💬 " + line));
  const chosen = chosenDecoration(host.state, pause);
  if (pause.ask) card.addActionRowComponents(row(press("Sim", "yes", ButtonStyle.Success), press("Não", "no", ButtonStyle.Danger)));
  else if (pause.at === "menu") {
    if (!line) card.addTextDisplayComponents(text(...DECOR_ACTIONS.slice(0, 3).map((action) => "**" + action.label + "**: " + formatText(host, host.world.texts[action.text] ?? ""))));
    card.addActionRowComponents(row(...DECOR_ACTIONS.map((action) => press(action.label, action.op, action.op === "back" ? ButtonStyle.Secondary : ButtonStyle.Primary))));
  } else if (pause.at === "categories") {
    card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "decor", "category"), "Escolha a categoria…", decorCategories(host, pause).map((entry, index) => ({ label: entry.name, value: String(index), description: entry.count + " de " + entry.size + (entry.off ? " · não dá para pôr no quarto" : "") })))));
    card.addActionRowComponents(row(press("Cancelar", "back")));
  } else if (pause.at === "items") {
    const items = decorItems(host, pause);
    if (items.length) {
      const paged = pagedSelect(customId(PREFIX, userId, "decor", "item"), "Escolha a decoração…", items.map((item, index) => ({ label: item.name, value: String(index), ...(item.used ? { description: item.used === "base" ? "Em uso na Secret Base" : "Em uso no quarto" } : {}) })), pause.index ?? 0);
      card.addActionRowComponents(row(paged.menu));
      const pages = pageButtons(paged, (start) => customId(PREFIX, userId, "decor", "item", start));
      if (pages.length) card.addActionRowComponents(row(...pages));
    }
    card.addActionRowComponents(row(...(chosen ? [press(pause.toss ? "Jogar fora" : "Colocar", "ok", pause.toss ? ButtonStyle.Danger : ButtonStyle.Success)] : []), press("Cancelar", "back")));
  } else {
    if (chosen && pause.at === "place" && !line) card.addTextDisplayComponents(text("Onde colocar: **" + chosen.name + "**"));
    card.addActionRowComponents(row(press("Esquerda", "move", ButtonStyle.Secondary, "⬅️", "left"), press("Cima", "move", ButtonStyle.Secondary, "⬆️", "up"), press("Baixo", "move", ButtonStyle.Secondary, "⬇️", "down"), press("Direita", "move", ButtonStyle.Secondary, "➡️", "right")));
    card.addActionRowComponents(row(press(pause.at === "place" ? "Colocar aqui" : "Guardar esta", "ok", ButtonStyle.Success), press("Cancelar", "back")));
  }
  return v2(card, files);
}

/** shop.c com MART_TYPE_DECOR: uma decoração de cada vez, mandada para o PC de casa; nessas lojas não dá para vender. */
async function decorShopScreen(session: Session, header: string, items: string[], selected: string | undefined, notice: string | undefined): Promise<V2Payload> {
  const { container, userId, host } = session;
  const { money: wallet } = (await container.trainers.find(userId)) ?? session.trainer;
  const goods = items.flatMap((id) => decorationOf(id) ?? []);
  const at = Math.max(0, goods.findIndex((item) => item.id === selected));
  const item = goods[at];
  const png = await renderDecorShop(host, goods, at, wallet).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a loja de decorações", error);
    return undefined;
  });
  const picture = png ? attachment(png, "loja.png") : undefined;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header));
  if (picture) card.addMediaGalleryComponents(gallery({ url: picture.url, description: "Loja de decorações" }));
  if (notice) card.addTextDisplayComponents(text(notice));
  if (item) {
    card.addTextDisplayComponents(text("**" + item.name + "** · " + money(item.price) + ". Você tem " + money(wallet) + ".", "-# " + decorDescription(host, item)));
    card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "buysel"), "O que comprar?", goods.map((entry) => ({ label: entry.name, value: entry.id, description: money(entry.price) + " · " + decorDescription(host, entry) })), item.id)));
  }
  card.addActionRowComponents(row(...(item ? [button(userId, "Comprar (" + money(item.price) + ")", ["decorbuy", item.id], ButtonStyle.Success).setDisabled(item.price > wallet)] : []), button(userId, "Sair da loja", ["leave"])));
  return v2(card, picture ? [picture.file] : []);
}

/** wallclock.c: acertar os ponteiros (StartWallClock) ou só ver a hora (ViewWallClock). */
async function clockScreen(session: Session, header: string, pause: Extract<ScriptPause, { kind: "clock" }>): Promise<V2Payload> {
  const { container, userId, host } = session;
  const time = wallClockTime(session, pause.set ? pause.minutes : undefined);
  const png = await renderWallClock({ ...time, gender: host.female ? "female" : "male", mode: pause.set ? "start" : "view" }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o relógio", error);
    return undefined;
  });
  const image = png ? attachment(png, "relogio.png") : undefined;
  const question = !pause.set ? "Agora são **" + formatClock(time) + "**." : pause.confirm ? "**" + formatClock(time) + "**: a hora está certa?" : "Acerte o relógio para a hora de agora: **" + formatClock(time) + "**";
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header, question));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: formatClock(time) }));
  const turn = (label: string, delta: number) => button(userId, label, ["wclk", delta]);
  if (!pause.set) card.addActionRowComponents(row(button(userId, "Fechar", ["wclk", "close"], ButtonStyle.Primary)));
  else if (pause.confirm) card.addActionRowComponents(row(button(userId, "Sim", ["wclk", "yes"], ButtonStyle.Success), button(userId, "Não", ["wclk", "no"], ButtonStyle.Danger)));
  else card.addActionRowComponents(row(turn("−1 h", -60), turn("−10 min", -10), turn("−1 min", -1)), row(turn("+1 h", 60), turn("+10 min", 10), turn("+1 min", 1)), row(button(userId, "Confirmar", ["wclk", "ok"], ButtonStyle.Success)));
  return v2(card, image ? [image.file] : []);
}

const CUTSCENE_TEXT: Record<CutsceneId, { title: string; fallback: string }> = {
  "old-man-catch": { title: "O velhinho mostra como capturar Pokémon", fallback: "O velhinho jogou uma Poké Ball no Weedle selvagem e o capturou." },
  belial: { title: "O Belial, no escuro", fallback: "Tudo fica escuro. Só dá para ver os olhos dele." },
  "wally-catch": { title: "O Wally captura o primeiro Pokémon dele", fallback: "O Wally jogou uma Poké Ball no Ralts selvagem e o capturou." },
};

async function cutsceneScreen(session: Session, header: string, scene: CutsceneId): Promise<V2Payload> {
  const { container, userId } = session;
  const frame = await cutsceneFrame(container, scene).catch((error: unknown) => {
    container.logger?.warn("Falha ao animar a cena", error);
    return undefined;
  });
  const build = (data: Buffer | undefined, name: string) => {
    const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header));
    const files = [];
    if (data) {
      const image = attachment(data, name);
      card.addMediaGalleryComponents(gallery({ url: image.url, description: CUTSCENE_TEXT[scene].title }));
      files.push(image.file);
    } else card.addTextDisplayComponents(text(CUTSCENE_TEXT[scene].fallback));
    if (scene === "belial") card.addTextDisplayComponents(text("*“" + formatText(session.host, session.host.world.texts.SlideDex_Text_BelialPostBattle ?? "") + "”*"));
    card.addActionRowComponents(row(button(userId, "Continuar", ["cut"], ButtonStyle.Primary, "▶️")));
    return v2(card, files);
  };
  if (!frame) return build(undefined, "");
  session.still = { payload: build(frame.png, "cena.png"), delayMs: frame.swapAfterMs };
  return build(frame.gif, "cena.gif");
}

/** Uma tela com um GIF que toca uma vez e depois fica parada no último quadro, com "Continuar". */
function animatedScreen(session: Session, header: string, rendered: { gif: Buffer; png: Buffer } | undefined, name: string, description: string, fallback: string, durationMs: number): V2Payload {
  const { userId } = session;
  const build = (data: Buffer | undefined, file: string) => {
    const card = new ContainerBuilder().setAccentColor(COLORS.shiny).addTextDisplayComponents(text(header));
    const files = [];
    if (data) {
      const image = attachment(data, file);
      card.addMediaGalleryComponents(gallery({ url: image.url, description }));
      files.push(image.file);
    } else card.addTextDisplayComponents(text(fallback));
    card.addActionRowComponents(row(button(userId, "Continuar", ["cut"], ButtonStyle.Primary, "▶️")));
    return v2(card, files);
  };
  if (!rendered) return build(undefined, "");
  session.still = { payload: build(rendered.png, name + ".png"), delayMs: durationMs };
  return build(rendered.gif, name + ".gif");
}

/** EggHatch (CB2_EggHatch_1): a cena do ovo chocando e a pergunta do apelido (Sim abre a janela do nome). */
async function hatchScreen(session: Session, header: string, pokemonId: number): Promise<V2Payload> {
  const { container, userId } = session;
  const owned = await container.pokemon.findById(pokemonId);
  const name = owned ? pokemonName(container, owned.data) : "Pokémon";
  const rendered = owned
    ? await renderHatchClip(
        { species: owned.data.species, form: owned.data.form, shiny: owned.data.shiny, gender: owned.data.gender, personality: owned.data.personality },
        { hatched: name.toUpperCase() + " saiu do Ovo!", prompt: "Quer dar um apelido ao " + name.toUpperCase() + "\nque acabou de chocar?" },
        { sprites: container.sprites, seed: owned.data.personality, versionGroup: gameOf(userId) },
      ).catch((error: unknown) => {
        container.logger?.warn("Falha ao desenhar o ovo chocando", error);
        return undefined;
      })
    : undefined;
  const build = (data: Buffer | undefined, file: string) => {
    const card = new ContainerBuilder().setAccentColor(COLORS.shiny).addTextDisplayComponents(text(header));
    const files = [];
    if (data) {
      const image = attachment(data, file);
      card.addMediaGalleryComponents(gallery({ url: image.url, description: "Ovo chocando" }));
      files.push(image.file);
    }
    const emoji = owned ? container.emojis.pokemon(owned.data.species) : "";
    card.addTextDisplayComponents(text(("🥚 " + emoji + " **" + name + "** saiu do Ovo! Quer dar um apelido a ele?").replace("  ", " ")));
    card.addActionRowComponents(row(button(userId, "Sim", ["nick"], ButtonStyle.Primary, "✏️"), button(userId, "Não", ["nickskip"])));
    return v2(card, files);
  };
  if (!rendered) return build(undefined, "");
  session.still = { payload: build(rendered.png, "chocou.png"), delayMs: rendered.durationMs + 1500 };
  return build(rendered.gif, "chocando.gif");
}

/**
 * HallofFameMon para a tela (SpeciesToPokedexNum): sem a National Dex, quem é de fora da Pokédex da região fica com o
 * número "???"; no Emerald, os outros aparecem com o número de Hoenn.
 */
function hofMons(session: Session, team: HallOfFameTeam["mons"]): HofMon[] {
  const { container, state } = session;
  const national = state.flags.includes("FLAG_SYS_NATIONAL_DEX");
  const shown = (species: number): Pick<HofMon, "dexUnknown" | "dexNumber"> => {
    if (national) return {};
    if (!state.region) return species > KANTO_DEX_COUNT ? { dexUnknown: true } : {};
    const number = container.gameData.species(species)?.pokedex.hoenn;
    return number ? { dexNumber: number } : { dexUnknown: true };
  };
  return team.map((mon) => ({ species: mon.species, ...shown(mon.species), nickname: mon.nickname, speciesName: (container.gameData.species(mon.species)?.displayName ?? "???").toUpperCase(), gender: mon.gender, level: mon.level, otId: mon.otId, personality: mon.personality, ...(mon.shiny ? { shiny: true } : {}) }));
}

/**
 * HALL OF FAME do PC (Task_HofPC_CopySaveData, hall_of_fame.c:758): começa no time mais novo com o número de
 * GAME_STAT_ENTERED_HOF, e cada time mais velho tem o número 1 a menos.
 */
export function hofPcEntry(state: CampaignState, back: number): { team: HallOfFameTeam; number: number; back: number; older: boolean } | undefined {
  const teams = state.hallOfFame ?? [];
  if (!teams.length) return undefined;
  const at = Math.max(0, Math.min(teams.length - 1, Math.floor(back) || 0));
  return { team: teams[teams.length - 1 - at]!, number: Math.max(0, enteredHallOfFame(state) - at), back: at, older: at < teams.length - 1 };
}

/** EnterHallOfFame: o time que acabou de entrar no Hall da Fama, um por um, e o jogador campeão. */
async function hallOfFameScreen(session: Session, header: string): Promise<V2Payload> {
  const { container, state } = session;
  const team = state.hallOfFame?.at(-1)?.mons ?? [];
  const trainer = (await container.trainers.find(session.userId)) ?? session.trainer;
  const look = lookCode(session.host.female, state.look);
  const rendered = await renderHofAnimation(
    {
      ...gameArt(session),
      team: hofMons(session, team),
      player: { name: session.playerName, female: session.host.female, trainerId: trainer.trainerId, playMinutes: Math.floor(trainer.playMs / 60_000), ...(look ? { look } : {}) },
    },
    { sprites: container.sprites },
  ).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o Hall da Fama", error);
    return undefined;
  });
  const timing = rendered ? await gifEnding(rendered.gif).catch(() => undefined) : undefined;
  return animatedScreen(session, header, rendered, "hall-da-fama", "Hall da Fama", "🏆 Bem-vindo ao Hall da Fama! Campeão da Liga, parabéns!", (timing?.durationMs ?? 15_000) + 1500);
}

/** DoCredits: os créditos passando pelos mapas de Kanto (no Emerald, a viagem de bicicleta com os Pokémon capturados) e o "THE END". */
async function creditsScreen(session: Session, header: string): Promise<V2Payload> {
  const { container, state, host } = session;
  const hoenn = async () => {
    const { caught } = await pokedexFlags(container, session.userId);
    const bike = playerGraphics(host.female, "bike") + lookSuffix(host.female, state.look);
    const rider = (await Promise.all(([1, 0, 2, 0] as const).map((step) => sprite(host.world, bike, "left", step)))).filter((picture) => picture !== undefined);
    return renderEmeraldCredits({ female: host.female, rider, caught: [...caught].sort((a, b) => a - b), starter: host.speciesDex(HOENN_STARTERS[Number(state.vars.VAR_STARTER_MON ?? 0)] ?? HOENN_STARTERS[0])! });
  };
  const rendered = await (state.region ? hoenn() : renderCredits(host.world, host.female)).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar os créditos", error);
    return undefined;
  });
  const timing = rendered ? await gifEnding(rendered.gif).catch(() => undefined) : undefined;
  return animatedScreen(session, header, rendered, "creditos", "Créditos", "🎬 Créditos: Pokémon " + (state.region ? "Emerald" : "FireRed") + ", Game Freak. THE END", (timing?.durationMs ?? 170_000) + 1500);
}

/** ShowDiploma: o diploma com o nome do jogador; "Continuar" (o A) volta ao script. */
async function diplomaScreen(session: Session, header: string, national: boolean): Promise<V2Payload> {
  const { container, userId } = session;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header));
  const files = [];
  const png = await renderDiplomaScreen({ ...gameArt(session), playerName: session.playerName, national }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o diploma", error);
    return undefined;
  });
  if (png) {
    const image = attachment(png, "diploma.png");
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Diploma da Pokédex" }));
    files.push(image.file);
  } else card.addTextDisplayComponents(text("🎓 Diploma: você completou a Pokédex " + (national ? "Nacional" : session.state.region ? "de Hoenn" : "de Kanto") + "!"));
  card.addActionRowComponents(row(button(userId, "Continuar", ["cut"], ButtonStyle.Primary, "▶️")));
  return v2(card, files);
}

async function slotImage(session: Session, pause: Extract<NonNullable<CampaignState["script"]>["pause"], { kind: "slots" }>) {
  const { machine } = pause;
  const phase = slotPhase(machine);
  const last = phase === "win" || phase === "lose" ? machine.last : undefined;
  const rendered = await renderSlotScreen({
    phase,
    reels: machine.reels,
    stopped: machine.stopped ?? 0,
    // a rodada que acabou: as linhas que estavam apostadas continuam acesas até a próxima aposta
    bet: last ? (last.bet ?? 0) : machine.bet,
    coins: coinsOf(session.state),
    payout: last?.payout ?? 0,
    ...(last ? { wins: last.wins } : {}),
    ...(pause.help ? { help: true } : {}),
  }).catch((error: unknown) => {
    session.container.logger?.warn("Falha ao desenhar a slot machine", error);
    return undefined;
  });
  return rendered ? attachment(rendered.data, rendered.animated ? "slots.gif" : "slots.png") : undefined;
}

const LINE_NAMES = ["Diagonal ↘", "Linha de cima", "Linha do meio", "Linha de baixo", "Diagonal ↗"];

/** Controles da slot machine: apostar (▼ uma ficha, R até 3), girar (A), parar cada rolo (A), combinações e sair (B). */
function slotControls(session: Session, card: ContainerBuilder, pause: Extract<NonNullable<CampaignState["script"]>["pause"], { kind: "slots" }>): void {
  const { userId, state } = session;
  const { machine } = pause;
  const coins = coinsOf(state);
  const phase = slotPhase(machine);
  const lines: string[] = [];
  if (phase === "win" || phase === "lose") {
    const last = machine.last!;
    if (last.payout > 0) {
      const icons = visibleIcons(machine.reels);
      const won = LINES.map(([a, b, c], line) => {
        if (!last.wins[line]) return undefined;
        const cherries = icons[a] === Icon.Cherries ? (icons[b] === Icon.Cherries ? 2 : 1) : 0;
        const what = cherries ? cherries + "× " + ICON_NAMES[Icon.Cherries] : "3× " + ICON_NAMES[icons[c]!];
        return LINE_NAMES[line] + ": " + what;
      }).filter(Boolean);
      lines.push((last.reward === Payout.Seven || last.reward === Payout.Rocket ? "🎰 **JACKPOT!** " : "🎉 ") + won.join(" · ") + " → **+" + last.payout + " fichas**");
    } else lines.push("Que pena! Nenhuma linha premiada.");
  }
  if (phase === "spin") lines.push("Os rolos estão girando! Aperte **Parar** para o " + ["1º", "2º", "3º"][machine.stopped ?? 0] + " rolo.");
  else if (coins === 0 && machine.bet === 0) lines.push("Suas fichas acabaram. Fim de jogo!");
  else lines.push("🪙 **" + coins + "** fichas · Aposta: **" + machine.bet + "**/" + MAX_BET + (machine.bet ? " · Linhas: " + (machine.bet === 1 ? "1" : machine.bet === 2 ? "3" : "5") : "") + ". Aposte de 1 a 3 fichas e gire.");
  if (pause.help) lines.push("-# Combinações: 7 7 7 = " + PAYOUTS[Payout.Seven] + " · R R R = " + PAYOUTS[Payout.Rocket] + " · Pikachu ou Psyduck ×3 = " + PAYOUTS[Payout.PikaPsy] + " · Magnemite ou Shellder ×3 = " + PAYOUTS[Payout.MagShell] + " · Cereja Cereja = " + PAYOUTS[Payout.Cherries3] + " · Cereja = " + PAYOUTS[Payout.Cherries2] + ". 1 ficha joga a linha do meio, 2 fichas as 3 linhas, 3 fichas as diagonais também.");
  card.addTextDisplayComponents(text(lines.join("\n")));
  if (phase === "spin") {
    card.addActionRowComponents(row(button(userId, "Parar", ["slot", "stop"], ButtonStyle.Primary, "🛑")));
    return;
  }
  const canBet = coins > 0 && machine.bet < MAX_BET;
  card.addActionRowComponents(
    row(
      button(userId, "Apostar 1", ["slot", "bet"], ButtonStyle.Secondary, "🪙").setDisabled(!canBet),
      button(userId, "Apostar " + Math.min(MAX_BET - machine.bet, Math.max(1, coins)) + " (máx.)", ["slot", "max"], ButtonStyle.Success, "💰").setDisabled(!canBet),
      button(userId, "Girar", ["slot", "spin"], ButtonStyle.Primary, "🎰").setDisabled(machine.bet === 0),
    ),
  );
  card.addActionRowComponents(row(button(userId, pause.help ? "Fechar combinações" : "Combinações", ["slot", "help"], ButtonStyle.Secondary, "📋"), button(userId, "Sair", ["slot", "quit"], ButtonStyle.Danger)));
}

async function martControls(session: Session, card: ContainerBuilder, items: string[], wallet: number, mart: ScreenOptions["mart"]): Promise<void> {
  const { container, userId } = session;
  const data = container.gameData;
  const emoji = (name: string) => componentEmoji(container.emojis.item(name, ""));
  const describe = (item: NonNullable<ReturnType<typeof data.item>>) => (container.text.itemDescription(item) ?? item.shortEffect ?? "").replace(/\s+/g, " ");
  // o item no select (escolher só mostra o preço e a descrição), a quantidade nos botões, e Comprar/Vender e Sair embaixo
  const footer = (mode: "buy" | "sell") => [mode === "buy" ? button(userId, "Vender", ["sell"], ButtonStyle.Secondary, "💰") : button(userId, "Comprar", ["buy"], ButtonStyle.Secondary, "🛒"), button(userId, "Sair da loja", ["leave"]), helpOpenButton(userId, mapHelpContext(session.state, session.host.world))];
  if (mart?.mode === "sell") {
    // como no jogo: a mochila abre no bolso, o item no select mostra a descrição, e a quantidade nos botões
    const { bag, pockets, pocket, entries, chosen } = await sellView(session, mart);
    const item = chosen?.item;
    const have = chosen ? (bag[chosen.name] ?? 0) : 0;
    card.addTextDisplayComponents(
      text(item && have ? "Vender **" + item.displayName + "** (você tem " + have + ")? Posso pagar " + money(Math.floor(item.price / 2)) + " cada. Você tem " + money(wallet) + "." : "**Vender** · você tem " + money(wallet) + ". O Mart paga metade do preço."),
    );
    if (!entries.length) {
      card.addTextDisplayComponents(text("-# Você não tem nada para vender."));
      card.addActionRowComponents(row(...footer("sell")));
      return;
    }
    if (pockets.length > 1) card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "sellpocket"), "Bolso", pockets.map((name) => ({ label: DEPOSIT_POCKET_LABELS[name] ?? name, value: name })), pocket)));
    const options: PickOption[] = entries.map(({ item: entry, quantity }) => ({ label: entry.displayName + " ×" + quantity, value: entry.name, description: money(Math.floor(entry.price / 2)) + " cada · " + describe(entry), emoji: emoji(entry.name) }));
    const at = Math.max(0, entries.findIndex((entry) => entry === chosen));
    const picked = pagedSelect(customId(PREFIX, userId, "sellsel"), "O que vender?", options, at);
    card.addActionRowComponents(row(picked.menu));
    const pages = pageButtons(picked, (start, label) => customId(PREFIX, userId, "mpage", "sell", start, label, pocket));
    if (item && have) {
      // Task_ItemContext_Sell (item_menu.c:1815): no máximo 99 por venda
      const most = Math.min(MART_SELL_MAX, have);
      const amounts = [1, 5, 10].filter((amount) => amount < most);
      card.addActionRowComponents(
        row(
          ...amounts.map((amount) => button(userId, "×" + amount, ["sellq", item.name, amount])),
          button(userId, most < have ? "×" + most + " (máximo)" : "Todos (" + have + ")", ["sellq", item.name, most], ButtonStyle.Primary),
          ...(most > 1 ? [button(userId, "Outra quantidade…", ["sellask", item.name, most], ButtonStyle.Secondary, "✏️")] : []),
        ),
      );
    }
    card.addActionRowComponents(row(...pages, ...footer("sell")));
    return;
  }
  const goods = items.map((constant) => data.item(itemNameOf(constant))).filter((item) => item !== undefined);
  const item = (mart?.item ? data.item(mart.item) : undefined) ?? goods[mart?.page ?? 0] ?? goods[0];
  const priceOf = (entry: { price: number }) => martPrice(session.host, entry.price);
  if (item) card.addTextDisplayComponents(text("**" + item.displayName + "** · " + money(priceOf(item)) + " cada. Você tem " + money(wallet) + ".", "-# " + describe(item)));
  const options: PickOption[] = goods.map((entry) => ({ label: entry.displayName, value: entry.name, description: money(priceOf(entry)) + " · " + describe(entry), emoji: emoji(entry.name) }));
  const at = Math.max(0, goods.findIndex((entry) => entry.name === item?.name));
  card.addActionRowComponents(row(pagedSelect(customId(PREFIX, session.userId, "buysel"), "O que comprar?", options, at).menu));
  if (item) {
    const amounts = [1, 5, 10].filter((amount) => amount * priceOf(item) <= wallet);
    if (amounts.length) card.addActionRowComponents(row(...amounts.map((amount) => button(userId, "×" + amount + " (" + money(amount * priceOf(item)) + ")", ["buyq", item.name, amount], ButtonStyle.Success)), button(userId, "Outra quantidade…", ["buyask", item.name, Math.min(99, Math.floor(wallet / priceOf(item)))], ButtonStyle.Secondary, "✏️")));
    else card.addTextDisplayComponents(text("-# Você não tem dinheiro suficiente."));
  }
  card.addActionRowComponents(row(...footer("buy")));
}


type OwnedMon = Awaited<ReturnType<Container["game"]["party"]>>[number];

/**
 * O PC com as vagas de verdade (trainers/pcSlots.ts): a equipe, as 420 vagas conferidas com o banco e a versão. A lista do
 * estado é consertada aqui (migração do save de antes, quem chegou, saiu ou foi para a equipe ou a Day-Care) e fica no
 * state para o próximo save; quem chama já está na vez do jogador (withCampaignLock).
 */
export async function pcStorage(container: Container, userId: string, state: CampaignState) {
  const [party, all] = await Promise.all([container.game.party(userId), container.pokemon.page(userId, 0, 5000)]);
  const away = daycareIds(state);
  const boxed = all.items.filter((owned) => owned.partySlot === null && !away.includes(owned.id));
  const layout = layoutPc(state.pcSlots, boxed, state.pcBox ?? 0);
  if (layout.changed) state.pcSlots = layout.ids;
  return { party, layout };
}

/** O PC como no jogo: as 14 caixas de 30 com as vagas (e os buracos) de cada Pokémon, e a equipe. */
async function pcState(session: Session, view: PcView = {}) {
  const { container, userId, state } = session;
  const { party, layout } = await pcStorage(container, userId, state);
  // as 14 caixas do jogo (TOTAL_BOXES_COUNT), mesmo vazias
  const boxes = PC_BOX_COUNT;
  const inParty = view.pick === undefined ? -1 : party.findIndex((owned) => owned.id === view.pick);
  const inBox = view.pick === undefined ? -1 : layout.slots.findIndex((owned) => owned?.id === view.pick);
  const box = inBox >= 0 ? Math.floor(inBox / PC_BOX_SIZE) : Math.max(0, Math.min(boxes - 1, view.box ?? state.pcBox ?? 0));
  const showParty = inParty >= 0 || (inBox < 0 && !!view.party);
  // a caixa que ficou aberta é a atual (StorageGetCurrentBox): quem chega sem vaga entra a partir dela
  if (!showParty) state.pcBox = box;
  const picked = inParty >= 0 ? party[inParty] : inBox >= 0 ? layout.slots[inBox]! : undefined;
  const cursor: PcCursor = showParty ? { area: "party", index: Math.max(0, inParty) } : { area: "box", index: inBox >= 0 ? inBox % PC_BOX_SIZE : 0 };
  const slots = layout.slots.slice(box * PC_BOX_SIZE, (box + 1) * PC_BOX_SIZE);
  const boxed = [...layout.slots.filter((owned): owned is OwnedMon => owned !== null), ...layout.overflow];
  const counts = Array.from({ length: boxes }, (_, index) => layout.slots.slice(index * PC_BOX_SIZE, (index + 1) * PC_BOX_SIZE).filter(Boolean).length);
  return { party, boxed, boxes, box, showParty, picked, cursor, slots, all: layout.slots, counts, overflow: layout.overflow, inBox: slots.filter((owned): owned is OwnedMon => owned !== null) };
}

export function pcMon(container: Container, owned: OwnedMon): PcMon {
  const { name, level, gender, icon } = partyScreenMon(container, owned.data);
  if (owned.data.isEgg) return { name, speciesName: name, level, gender, egg: true, icon: EGG_ICON, pic: EGG_FRONT };
  const { sprites } = container;
  const ref = sprites.find(String(owned.data.species), owned.data.form === "default" ? undefined : owned.data.form) ?? sprites.find(String(owned.data.species));
  const resolved = ref ? sprites.resolve(ref, { facing: "front", shiny: owned.data.shiny, gender, animated: false, versionGroup: gameOf(discordId(owned.ownerId)) })?.path : undefined;
  const pic = resolved && spindaPic(resolved, owned.data, "front");
  const item = owned.data.heldItem ? container.gameData.item(owned.data.heldItem)?.displayName ?? owned.data.heldItem : null;
  return { name, speciesName: container.gameData.species(owned.data.species)?.displayName ?? name, level, gender, heldItem: item, ...(icon ? { icon } : {}), ...(pic ? { pic } : {}) };
}

async function pcImage(session: Session, view: PcView) {
  const { container } = session;
  const pc = await pcState(session, view);
  const mons = pc.slots.map((owned) => (owned ? pcMon(container, owned) : null));
  const png = await renderPcScreen({
    box: { name: pcBoxName(session.state, pc.box), wallpaper: view.wallpaper ?? pcBoxWallpaper(session.state, pc.box), friends: friendsOf(session.state), mons },
    party: pc.party.map((owned) => pcMon(container, owned)),
    showParty: pc.showParty,
    cursor: pc.cursor,
    ...gameArt(session),
  }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o PC", error);
    return undefined;
  });
  return png ? attachment(png, "pc.png") : undefined;
}

/** Telas do PC: o menu do Centro, o PC do Bill (caixas) e o PC do jogador (itens guardados). */
export type PcScreenName = "main" | "bill" | "storage" | "player" | "mail" | "items" | "withdraw" | "deposit" | "hof";
/** PC_ITEMS_COUNT do FRLG: 30 espaços, até 999 de cada item. */
export const PC_ITEM_SLOTS = 30;
/** Task_ItemContext_Sell (item_menu.c:1815): a venda vai até 99 de uma vez. */
export const MART_SELL_MAX = 99;
export const PC_ITEM_MAX = 999;

/** O nome da caixa: o que o jogador deu (NAME no menu da caixa) ou CAIXA n. */
export function pcBoxName(state: CampaignState, box: number): string {
  return state.pcBoxes?.[box]?.name || PC_TEXT.box(box + 1);
}

/** A caixa no meio de uma frase: "na CAIXA 2" ou, com nome dado, "na caixa FOGO". */
function pcBoxPhrase(state: CampaignState, box: number): string {
  return state.pcBoxes?.[box]?.name ? "caixa **" + state.pcBoxes[box]!.name + "**" : PC_TEXT.box(box + 1);
}

export function pcBoxWallpaper(state: CampaignState, box: number): number {
  return state.pcBoxes?.[box]?.wallpaper ?? pcDefaultWallpaper(box);
}

/** AddWallpaperSetsMenu: "Amigos" (WALLPAPER_FRIENDS) só aparece enquanto a Walda ri da frase. */
const pcWallpapers = (state: CampaignState): readonly string[] => (isWaldaUnlocked(state) ? [...PC_WALLPAPERS, "Amigos"] : PC_WALLPAPERS);

/** Troca o nome (vazio volta para CAIXA n) ou o papel de parede de uma caixa. */
export function setPcBox(state: CampaignState, box: number, change: { name?: string; wallpaper?: number }): void {
  if (!Number.isInteger(box) || box < 0 || box > 999) return;
  const boxes = (state.pcBoxes ??= {});
  const next = { ...boxes[box] };
  if (change.name !== undefined) {
    const name = cleanNickname(change.name).slice(0, PC_BOX_NAME_LENGTH).trim();
    if (name && name.toUpperCase() !== PC_TEXT.box(box + 1)) next.name = name;
    else delete next.name;
  }
  if (change.wallpaper !== undefined && Number.isInteger(change.wallpaper) && change.wallpaper >= 0 && change.wallpaper < pcWallpapers(state).length) {
    if (change.wallpaper === pcDefaultWallpaper(box)) delete next.wallpaper;
    else next.wallpaper = change.wallpaper;
  }
  if (next.name === undefined && next.wallpaper === undefined) delete boxes[box];
  else boxes[box] = next;
  if (!Object.keys(boxes).length) delete state.pcBoxes;
}

export function pcScreen(session: Session, view: PcView = {}): PcScreenName {
  if (view.pick !== undefined || view.box !== undefined || view.party) return "storage";
  if (view.hof !== undefined) return "hof";
  const pause = session.state.script?.pause;
  return view.screen ?? (pause?.kind === "pc" && pause.where === "bedroom" ? "player" : "main");
}

/** De quem é o sistema das caixas: o Bill em Kanto, a Lanette em Hoenn. */
const storageOwner = (state: CampaignState): string => (state.region ? "da Lanette" : "do Bill");

/** Itens guardados no PC do jogador (o save do FRLG começa com uma Potion lá). */
export function pcItems(state: CampaignState): Record<string, number> {
  return (state.pcItems ??= {});
}

function itemMention(container: Container, name: string): string {
  const item = container.gameData.item(name);
  return (container.emojis.item(name, "") + " **" + (item?.displayName ?? name) + "**").trim();
}

/** Os presentes que esperam no PC (da waitlist, de um sorteio): o mais antigo primeiro, um de cada vez. */
async function giftControls(session: Session, card: ContainerBuilder): Promise<void> {
  const [gift, ...others] = await giftsOf(session.container.rooms, session.userId);
  if (!gift) return;
  card.addTextDisplayComponents(text("🎁 **" + gift.title + "**", ...giftLines(session.container, gift), others.length > 0 && "-# Mais " + others.length + (others.length === 1 ? " presente espera" : " presentes esperam") + " no PC."));
  card.addActionRowComponents(row(button(session.userId, "Retirar presente", ["pcgift", gift.id], ButtonStyle.Success, "🎁")));
}

async function pcControls(session: Session, card: ContainerBuilder, view: PcView = {}): Promise<void> {
  const { container, userId, state } = session;
  const screen = pcScreen(session, view);
  const bedroom = state.script?.pause?.kind === "pc" && state.script.pause.where === "bedroom";
  const playerPc = "PC de " + session.host.playerName;
  if (screen === "storage") return storageControls(session, card, view);
  if (screen === "main") {
    const bill = state.flags.includes(state.region ? "FLAG_SYS_PC_LANETTE" : "FLAG_SYS_NOT_SOMEONES_PC");
    card.addTextDisplayComponents(text("💻 Acessar qual PC?"));
    card.addActionRowComponents(
      row(
        button(userId, bill ? "PC " + storageOwner(state) : "PC de alguém", ["pcgo", "bill"], ButtonStyle.Primary, "🗃️"),
        button(userId, playerPc.slice(0, 80), ["pcgo", "player"], ButtonStyle.Primary, "🎒"),
        ...(!state.region && state.flags.includes("FLAG_SYS_POKEDEX_GET") ? [button(userId, "PC do Prof. Oak", ["pcoak"], ButtonStyle.Secondary, "📕")] : []),
        // CreatePCMenuWindow (script_menu.c:1004): o HALL OF FAME só aparece depois de FLAG_SYS_GAME_CLEAR
        ...(state.flags.includes("FLAG_SYS_GAME_CLEAR") ? [button(userId, "Hall da Fama", ["pchof", 0], ButtonStyle.Secondary, "🏆")] : []),
        button(userId, "Desligar", ["off"]),
      ),
    );
    await giftControls(session, card);
    return;
  }
  if (screen === "hof") {
    const entry = hofPcEntry(state, view.hof ?? 0);
    if (!entry) {
      card.addTextDisplayComponents(text("🏆 O Hall da Fama ainda não tem nenhum time guardado."));
      card.addActionRowComponents(row(button(userId, "Sair", ["pcgo", "main"])));
      return;
    }
    const mons = entry.team.mons;
    const at = Math.max(0, Math.min(mons.length - 1, view.hofMon ?? 0));
    const total = state.hallOfFame?.length ?? 0;
    card.addTextDisplayComponents(text("🏆 **Hall da Fama Nº " + entry.number + "** · time " + (total - entry.back) + " de " + total + " guardados"));
    if (mons.length) card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "pchofmon", entry.back), "Escolha o Pokémon", mons.map((mon, index) => ({ label: (mon.nickname + " Nv. " + mon.level).slice(0, 100), value: String(index), emoji: componentEmoji(container.emojis.pokemon(mon.species)) })), String(at))));
    // Task_HofPC_HandleInput: o A vai para o time mais velho e, no último, sai; o B sai
    card.addActionRowComponents(row(...(entry.older ? [button(userId, "Time anterior", ["pchof", entry.back + 1], ButtonStyle.Primary, "⬅️")] : []), button(userId, "Sair", ["pcgo", "main"])));
    return;
  }
  if (screen === "bill") {
    const bill = state.flags.includes(state.region ? "FLAG_SYS_PC_LANETTE" : "FLAG_SYS_NOT_SOMEONES_PC");
    card.addTextDisplayComponents(text((bill ? "Acessou o PC " + storageOwner(state) + "." : "Acessou o PC de alguém.") + " Sistema de armazenamento de Pokémon aberto."));
    card.addActionRowComponents(
      row(
        // o PC abre na caixa atual (StorageGetCurrentBox), como no jogo
        button(userId, "Retirar Pokémon", ["pcbox", state.pcBox ?? 0, "w"], ButtonStyle.Primary, "📤"),
        button(userId, "Guardar Pokémon", ["pcparty"], ButtonStyle.Primary, "📥"),
        button(userId, "Mover Pokémon", ["pcbox", state.pcBox ?? 0, "m"], ButtonStyle.Primary, "🔀"),
        button(userId, "Até mais!", ["pcgo", "main"]),
      ),
    );
    return;
  }
  const stored = Object.entries(pcItems(state)).filter(([, quantity]) => quantity > 0);
  if (screen === "mail" && mailbox(state).length) return mailboxControls(session, card, view);
  if (screen === "player" || screen === "mail") {
    card.addTextDisplayComponents(text(screen === "mail" ? "✉️ Não há cartas aqui." : "Acessou o " + playerPc + ". O que você gostaria de fazer?"));
    card.addActionRowComponents(
      row(
        button(userId, "Itens guardados", ["pcgo", "items"], ButtonStyle.Primary, "📦"),
        button(userId, "Caixa de correio", ["pcgo", "mail"], ButtonStyle.Secondary, "✉️"),
        // sPlayerPCMenuActions do Emerald: DECORATION só no PC do quarto
        ...(bedroom && state.region === "hoenn" ? [button(userId, "Decoração", ["pcdecor"], ButtonStyle.Secondary, "🧸")] : []),
        button(userId, "Desligar", bedroom ? ["off"] : ["pcgo", "main"]),
      ),
    );
    if (screen === "player") await giftControls(session, card);
    return;
  }
  const data = container.gameData;
  const describe = (name: string) => {
    const item = data.item(name);
    return item ? (container.text.itemDescription(item) ?? item.shortEffect ?? "").replace(/\s+/g, " ") : "";
  };
  const option = (name: string, quantity: number): PickOption => ({ label: (data.item(name)?.displayName ?? name) + " ×" + quantity, value: name, description: describe(name), emoji: componentEmoji(container.emojis.item(name, "")) });
  // retirar e guardar na mesma tela: o item no select (só mostra), a quantidade nos botões, e o outro lado e o menu embaixo
  const other = (to: "withdraw" | "deposit") => [
    to === "deposit" ? button(userId, "Guardar item", ["pcgo", "deposit"], ButtonStyle.Secondary, "📥") : button(userId, "Retirar item", ["pcgo", "withdraw"], ButtonStyle.Secondary, "📤"),
    button(userId, "Menu do PC", ["pcgo", "player"], ButtonStyle.Secondary, "💻"),
  ];
  const amounts = (have: number, room: number) => {
    const limit = Math.min(have, room);
    return [
      ...[1, 5, 10].filter((amount) => amount < limit).map((amount) => button(userId, "×" + amount, ["pcq", screen === "items" ? "withdraw" : screen, view.item!, amount], ButtonStyle.Success)),
      ...(limit > 0 ? [button(userId, (limit === have ? "Todos" : "Máximo") + " (" + limit + ")", ["pcq", screen === "items" ? "withdraw" : screen, view.item!, limit], ButtonStyle.Primary)] : []),
    ];
  };
  if (screen === "items" || screen === "withdraw") {
    // sem item escolhido, o primeiro da página já vem escolhido, com Retirar e Dar
    if (!view.item || !pcItems(state)[view.item]) view = { ...view, item: (stored[view.page ?? 0] ?? stored[0])?.[0] };
    if (!stored.length) {
      card.addTextDisplayComponents(text("Não há nenhum item guardado no PC."));
      card.addActionRowComponents(row(...other("deposit")));
      return;
    }
    const have = view.item ? (pcItems(state)[view.item] ?? 0) : 0;
    const at = stored.findIndex(([name]) => name === view.item);
    card.addTextDisplayComponents(
      text(have > 0 ? itemMention(container, view.item!) + " ×" + have + " no PC." : "Retirar qual item?", "-# Itens guardados: " + stored.length + "/" + PC_ITEM_SLOTS + " espaços."),
    );
    const picked = pagedSelect(customId(PREFIX, userId, "pcitem", "withdraw"), "Retirar qual item?", stored.map(([name, quantity]) => option(name, quantity)), at >= 0 ? at : (view.page ?? 0));
    card.addActionRowComponents(row(picked.menu));
    if (have > 0 && view.step === "give") {
      const party = await container.game.party(userId);
      card.addTextDisplayComponents(text("Dar " + itemMention(container, view.item!) + " a qual Pokémon?"));
      card.addActionRowComponents(
        row(
          selectMenu(
            customId(PREFIX, userId, "pcgive", view.item!),
            "Dar a qual Pokémon?",
            party.map((owned) => {
              const held = owned.data.heldItem ? (data.item(owned.data.heldItem)?.displayName ?? owned.data.heldItem) : null;
              return { label: pokemonName(container, owned.data) + " Nv. " + owned.data.level, value: String(owned.id), description: held ? "Segurando " + held : undefined, emoji: componentEmoji(container.emojis.pokemon(owned.data.species)) };
            }),
          ),
        ),
      );
    } else if (have > 0 && view.step === "toss") {
      // ItemStorage_Toss (player_pc.c): só o PC do Emerald joga itens fora
      const item = view.item!;
      if (view.toss) {
        card.addTextDisplayComponents(text("Tudo bem jogar fora " + view.toss + "× " + itemMention(container, item) + "?"));
        card.addActionRowComponents(row(button(userId, "Sim", ["pctoss", item, view.toss, "yes"], ButtonStyle.Danger), button(userId, "Não", ["pcstep", "menu", item])));
      } else {
        card.addTextDisplayComponents(text("Jogar fora quantos " + itemMention(container, item) + "?"));
        const some = [...new Set([1, 5, 10, have].filter((amount) => amount <= have))];
        card.addActionRowComponents(row(...some.map((amount) => button(userId, "×" + amount, ["pctoss", item, amount], ButtonStyle.Danger)), button(userId, "Cancelar", ["pcstep", "menu", item])));
      }
    } else if (have > 0) {
      card.addActionRowComponents(row(...amounts(have, have), ...(canHold(data.item(view.item!)) ? [button(userId, "Dar a um Pokémon", ["pcstep", "give", view.item!], ButtonStyle.Secondary, "🤲")] : [])));
    }
    const tossable = state.region && have > 0 && view.step !== "toss" ? [button(userId, "Jogar fora", ["pcstep", "toss", view.item!], ButtonStyle.Secondary, "🗑️")] : [];
    card.addActionRowComponents(row(...pageButtons(picked, (start, label) => customId(PREFIX, userId, "pcpage", "withdraw", start, label)), ...other("deposit"), ...tossable));
    return;
  }
  const bag = await container.bag.get(userId);
  const pocket = depositPocket(container, bag, view);
  const pockets = depositPockets(container, bag);
  const source = depositItems(container, bag, pocket).map((entry) => [entry.name, entry.quantity] as [string, number]);
  if (!view.item || !source.some(([name]) => name === view.item)) view = { ...view, item: (source[view.page ?? 0] ?? source[0])?.[0] };
  const have = view.item ? (bag[view.item] ?? 0) : 0;
  const chosen = Boolean(view.item && have > 0 && data.item(view.item)?.pocket !== "key-items");
  const room = chosen ? (pcItems(state)[view.item!] ? PC_ITEM_MAX - pcItems(state)[view.item!]! : stored.length >= PC_ITEM_SLOTS ? 0 : PC_ITEM_MAX) : 0;
  card.addTextDisplayComponents(
    text(
      chosen ? (room > 0 ? "Guardar quantos " + itemMention(container, view.item!) + "? Você tem ×" + have + "." : "Não há espaço para guardar itens.") : source.length ? "Guardar qual item?" : "Não há nada neste bolso para guardar.",
      "-# No PC: " + stored.length + "/" + PC_ITEM_SLOTS + " espaços usados.",
    ),
  );
  if (pockets.length > 1) card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "pcpocket"), "Bolso", pockets.map((name) => ({ label: DEPOSIT_POCKET_LABELS[name] ?? name, value: name })), pocket)));
  let pages: ButtonBuilder[] = [];
  if (source.length) {
    const at = source.findIndex(([name]) => name === view.item);
    const picked = pagedSelect(customId(PREFIX, userId, "pcitem", "deposit"), "Guardar qual item?", source.map(([name, quantity]) => option(name, quantity)), at >= 0 ? at : (view.page ?? 0));
    card.addActionRowComponents(row(picked.menu));
    pages = pageButtons(picked, (start, label) => customId(PREFIX, userId, "pcpage", "deposit", start, label, pocket));
  }
  if (chosen && room > 0) card.addActionRowComponents(row(...amounts(have, room)));
  card.addActionRowComponents(row(...pages, ...other("withdraw")));
}


/** A carta escolhida na caixa de correio (o cursor fica na lista). */
function mailboxCursor(state: CampaignState, view: PcView): number {
  return Math.min(Math.max(0, Math.trunc(view.mail ?? 0)), Math.max(0, mailbox(state).length - 1));
}

/**
 * Caixa de correio do PC (Task_PlayerPcMailbox): a lista de quem escreveu no select e, para a carta escolhida, LER,
 * MANDAR P/ MOCHILA (pergunta antes: a mensagem se perde) e DAR (só a quem não segura nada); sem o SAIR do jogo.
 */
async function mailboxControls(session: Session, card: ContainerBuilder, view: PcView): Promise<void> {
  const { container, userId, state } = session;
  const box = mailbox(state);
  const at = mailboxCursor(state, view);
  const mail = box[at]!;
  const author = mail.author || "alguém";
  const back = button(userId, "Voltar para a caixa", ["pcmail", at], ButtonStyle.Secondary, "✉️");
  if (view.mailStep === "bag") {
    card.addTextDisplayComponents(text("✉️ " + MAIL_TEXT.messageWillBeLost));
    card.addActionRowComponents(row(button(userId, "Sim", ["pcmailbag", at], ButtonStyle.Danger), button(userId, "Não", ["pcmail", at])));
    return;
  }
  if (view.mailStep === "give") {
    const party = await container.game.party(userId);
    card.addTextDisplayComponents(text("Dar a carta de **" + author + "** a qual Pokémon?", "-# Só quem não está segurando nada pode receber a carta."));
    card.addActionRowComponents(
      row(
        selectMenu(
          customId(PREFIX, userId, "pcmailgive", at),
          "Dar a qual Pokémon?",
          party.map((owned) => {
            const held = owned.data.heldItem ? (container.gameData.item(owned.data.heldItem)?.displayName ?? owned.data.heldItem) : null;
            return { label: pokemonName(container, owned.data) + " Nv. " + owned.data.level, value: String(owned.id), description: held ? "Segurando " + held : "Sem item", emoji: componentEmoji(container.emojis.pokemon(owned.data.species)) };
          }),
        ),
      ),
    );
    card.addActionRowComponents(row(back));
    return;
  }
  if (view.mailStep === "read") {
    card.addTextDisplayComponents(text(itemMention(container, mail.item) + " escrita por **" + author + "**."));
    card.addActionRowComponents(row(back, button(userId, "Menu do PC", ["pcgo", "player"], ButtonStyle.Secondary, "💻")));
    return;
  }
  card.addTextDisplayComponents(text("✉️ " + whatToDoWith("**" + author + "**"), "-# Caixa de correio: " + box.length + "/" + PC_MAIL_SLOTS + " cartas."));
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(PREFIX, userId, "pcmailsel"),
        "Escolha uma carta",
        box.map((entry, index) => ({ label: ("Carta de " + (entry.author || "alguém")).slice(0, 100), value: String(index), description: clip((container.gameData.item(entry.item)?.displayName ?? entry.item) + (entry.words.some(Boolean) ? " · " + entry.words.filter(Boolean).join(" ") : "")), emoji: componentEmoji(container.emojis.item(entry.item)) })),
        String(at),
      ),
    ),
  );
  card.addActionRowComponents(
    row(
      button(userId, "Ler", ["pcmail", at, "read"], ButtonStyle.Primary, "👀"),
      button(userId, "Mandar para a mochila", ["pcmail", at, "bag"], ButtonStyle.Secondary, "🎒"),
      button(userId, "Dar a um Pokémon", ["pcmail", at, "give"], ButtonStyle.Secondary, "🤲"),
      button(userId, "Menu do PC", ["pcgo", "player"], ButtonStyle.Secondary, "💻"),
    ),
  );
}

/** Retirar no PC de itens: escolhido o item, a janela RETIRAR/DAR (sem o CANCELAR do jogo); depois a quantidade ou o Pokémon. */
function pcItemStep(view: PcView): NonNullable<PcView["step"]> {
  return view.step ?? "menu";
}

const DEPOSIT_POCKET_LABELS: Record<string, string> = { items: "Itens", "poke-balls": "Poké Balls", "tm-hm": "TMs e HMs", berries: "Berries" };
const DEPOSIT_POCKETS = ["items", "poke-balls", "tm-hm", "berries"] as const;
/** PlayerPC_ItemStorage -> GoToBagMenu(ITEMMENULOCATION_ITEMPC, OPEN_BAG_ITEMS) com pocketSwitchMode 1 (item_menu.c:327): só o bolso de Itens vai para o PC. */
const PC_DEPOSIT_POCKETS = ["items"] as const;

function depositItems(container: Container, bag: Record<string, number>, pocket: string) {
  return Object.entries(bag)
    .filter(([name, quantity]) => quantity > 0 && container.gameData.item(name)?.pocket === pocket)
    .map(([name, quantity]) => ({ name, quantity, item: container.gameData.item(name)! }))
    .sort((a, b) => (a.item.id ?? 0) - (b.item.id ?? 0));
}

function depositPockets(container: Container, bag: Record<string, number>): string[] {
  const used = PC_DEPOSIT_POCKETS.filter((pocket) => depositItems(container, bag, pocket).length);
  return used.length ? used : ["items"];
}

function depositPocket(container: Container, bag: Record<string, number>, view: PcView): string {
  const chosen = view.item ? container.gameData.item(view.item)?.pocket : view.pocket;
  return chosen && (PC_DEPOSIT_POCKETS as readonly string[]).includes(chosen) ? chosen : depositPockets(container, bag)[0]!;
}

const PC_FIELD_MENUS = {
  bill: [
    ["RETIRAR POKéMON", "Você pode retirar um Pokémon se tiver algum numa CAIXA."],
    ["GUARDAR POKéMON", "Você pode guardar os Pokémon da equipe em qualquer CAIXA."],
    ["MOVER POKéMON", "Você pode mover os Pokémon guardados em qualquer CAIXA."],
    ["ATÉ MAIS!", "Até mais!"],
  ],
  player: ["ITENS GUARDADOS", "CAIXA DE CORREIO", "DESLIGAR"],
  // sBedroomPC_OptionOrder (player_pc.c do Emerald)
  hoennBedroom: ["ITENS GUARDADOS", "CAIXA DE CORREIO", "DECORAÇÃO", "DESLIGAR"],
  // sem o CANCELAR do jogo: volta-se no botão Menu do PC
  items: [
    ["RETIRAR ITEM", "Retirar itens do PC."],
    ["GUARDAR ITEM", "Guardar itens no PC."],
  ],
  // MENU_TOSS (player_pc.c do Emerald)
  hoennItems: [
    ["RETIRAR ITEM", "Retirar itens do PC."],
    ["GUARDAR ITEM", "Guardar itens no PC."],
    ["JOGAR ITEM FORA", "Jogar fora itens guardados no PC."],
  ],
} as const;

/** O campo atrás das janelas do PC. */
async function pcField(session: Session) {
  const scene = snapshot(session.host, "");
  const look = lookCode(session.host.female, session.state.look);
  return composeOverworld(session.host.world, scene, { originX: scene.player.x * 16 + 8 - 120, originY: scene.player.y * 16 + 16 - 80, viewW: 240, viewH: 160 }, { female: session.host.female, ...gameArt(session), ...(look ? { look } : {}) }).catch(() => undefined);
}

/** A imagem de cada tela do PC: o campo com as janelas, o PC de itens, a mochila de guardar ou a caixa de Pokémon. */
async function pcScreenImage(session: Session, view: PcView) {
  const { container, state } = session;
  const screen = pcScreen(session, view);
  if (screen === "storage") return pcImage(session, view);
  const draw = async (render: () => Promise<Buffer>) => {
    const png = await render().catch((error: unknown) => {
      container.logger?.warn("Falha ao desenhar o PC", error);
      return undefined;
    });
    return png ? attachment(png, "pc.png") : undefined;
  };
  if (screen === "hof") {
    const entry = hofPcEntry(state, view.hof ?? 0);
    if (entry) return draw(() => renderHofPcScreen({ ...gameArt(session), team: hofMons(session, entry.team.mons), number: entry.number, selected: view.hofMon ?? 0 }, { sprites: container.sprites }));
  }
  const data = container.gameData;
  const name = (item: string) => (data.item(item)?.displayName ?? item).toUpperCase();
  const stored = Object.entries(pcItems(state)).filter(([, quantity]) => quantity > 0);
  if (screen === "withdraw" && stored.length) {
    const items = stored.map(([item, quantity]) => ({ name: item, displayName: data.item(item)?.displayName ?? item, quantity, description: (data.item(item) && container.text.itemDescription(data.item(item)!)) ?? data.item(item)?.shortEffect ?? "" }));
    const cursor = Math.max(0, items.findIndex((entry) => entry.name === view.item));
    const picked = view.item && pcItems(state)[view.item] ? view.item : undefined;
    const step = pcItemStep(view);
    const base = state.region ? await pcField(session) : undefined;
    return draw(() =>
      renderItemPcScreen({
        ...gameArt(session),
        ...(base ? { base } : {}),
        items,
        cursor,
        ...(picked && step === "menu" ? { submenu: { options: ["RETIRAR", "DAR"], cursor: 0 }, message: name(picked) + "\nselecionado." } : {}),
        ...(picked && step === "toss" ? { toss: true, message: view.toss ? "Tudo bem jogar fora\n" + view.toss + "× " + name(picked) + "?" : "Jogar fora quantos\n" + name(picked) + "?" } : {}),
        ...(picked && step === "amount" ? { message: "Retirar quantos " + name(picked) + "?" } : {}),
        ...(picked && step === "give" ? { message: "Dar a qual Pokémon?" } : {}),
      }),
    );
  }
  if (screen === "deposit") {
    const bag = await container.bag.get(session.userId);
    const pocket = depositPocket(container, bag, view) as "items" | "poke-balls" | "tm-hm" | "berries";
    const entries = depositItems(container, bag, pocket);
    const row = Math.max(0, entries.findIndex((entry) => entry.name === view.item));
    const picked = view.item ? entries.find((entry) => entry.name === view.item) : undefined;
    const description = picked ? "Guardar quantos " + name(picked.name) + "?" : entries[row] ? (container.text.itemDescription(entries[row]!.item) ?? entries[row]!.item.shortEffect) : undefined;
    return draw(() =>
      renderBagScreen({
        versionGroup: gameOf(session.userId),
        gender: session.host.female ? "female" : "male",
        pocket,
        items: entries.map((entry) => ({ name: entry.name, displayName: entry.item.displayName, quantity: entry.quantity })),
        cursor: row,
        scroll: Math.max(0, row - 3),
        ...(description ? { description } : {}),
        selected: Boolean(picked),
        deposit: { label: "GUARDAR ITEM", background: { male: "assets/pc/deposit-male.png", female: "assets/pc/deposit-female.png" } },
      }),
    );
  }
  const box = mailbox(state);
  const mailAt = mailboxCursor(state, view);
  const gender = session.host.female ? "female" : "male";
  // LER: a carta (ReadMail); DAR: a tela de equipe perguntando a quem (ChooseMonToGiveMailFromMailbox)
  if (screen === "mail" && box[mailAt] && view.mailStep === "read") return draw(() => renderMailScreen({ ...gameArt(session), ...mailScreen(container, box[mailAt]!.item, gender, box[mailAt]) }));
  if (screen === "mail" && box.length && view.mailStep === "give") {
    const party = await container.game.party(session.userId);
    return draw(() => renderPartyScreen({ versionGroup: gameOf(session.userId), party: party.map((owned) => partyScreenMon(container, owned.data)), cursor: 0, message: "Dar a qual POKéMON?" }, { scale: 3 }));
  }
  const base = await pcField(session);
  if (!base) return undefined;
  const field = (options: readonly string[], message: string, cursor = 0, width?: number) => draw(() => renderPcFieldScreen({ ...gameArt(session), base, message, menu: { left: 1, top: 1, minWidth: 13, ...(width ? { width } : {}), options: [...options], cursor } }));
  if (screen === "main" || screen === "hof") {
    const options = [state.flags.includes(state.region ? "FLAG_SYS_PC_LANETTE" : "FLAG_SYS_NOT_SOMEONES_PC") ? ("PC " + storageOwner(state)).toUpperCase() : "PC DE ALGUÉM", ("PC DE " + session.host.playerName).toUpperCase(), ...(!state.region && state.flags.includes("FLAG_SYS_POKEDEX_GET") ? ["PC DO PROF. OAK"] : []), ...(state.flags.includes("FLAG_SYS_GAME_CLEAR") ? ["HALL DA FAMA"] : []), "DESLIGAR"];
    return field(options, "Acessar qual PC?");
  }
  if (screen === "bill") return field(PC_FIELD_MENUS.bill.map(([label]) => label), PC_FIELD_MENUS.bill[0][1], 0, 17);
  const playerMenu = PC_FIELD_MENUS[state.region && state.script?.pause?.kind === "pc" && state.script.pause.where === "bedroom" ? "hoennBedroom" : "player"];
  if (screen === "player") return field(playerMenu, "O que você gostaria de fazer?");
  // a lista de quem escreveu (Task_DrawMailboxPcMenu) ou o SIM/NÃO do MANDAR P/ MOCHILA (gText_MessageWillBeLost)
  if (screen === "mail" && box.length && view.mailStep === "bag") return draw(() => renderPcFieldScreen({ ...gameArt(session), base, message: MAIL_TEXT.messageWillBeLost, menu: { left: 21, top: 9, width: 6, options: ["SIM", "NÃO"], cursor: 0 } }));
  if (screen === "mail" && box.length) return draw(() => renderMailboxScreen({ ...gameArt(session), base, authors: box.map((mail) => mail.author), cursor: mailAt }));
  if (screen === "mail") return field(playerMenu, MAIL_TEXT.noMailHere, 1);
  const withdrawEmpty = screen === "withdraw";
  return field(PC_FIELD_MENUS[state.region ? "hoennItems" : "items"].map(([label]) => label), withdrawEmpty ? "Não há nenhum item." : PC_FIELD_MENUS.items[0][1], 0, 14);
}

async function storageControls(session: Session, card: ContainerBuilder, view: PcView = {}): Promise<void> {
  const { container, userId } = session;
  const pc = await pcState(session, view);
  const mention = (owned: OwnedMon) => (container.emojis.pokemon(owned.data.species) + " **" + pokemonName(container, owned.data) + "**").trim();
  const option = (owned: OwnedMon): PickOption => ({ label: pokemonName(container, owned.data) + " Nv. " + owned.data.level, value: String(owned.id), emoji: componentEmoji(container.emojis.pokemon(owned.data.species)) });
  card.addTextDisplayComponents(text("**Sistema de armazenamento de Pokémon** · equipe " + pc.party.length + "/6, " + pc.boxed.length + " no PC."));
  // um PC com mais de 420 (de antes do limite): quem não tem vaga aparece aqui, nunca some
  if (pc.overflow.length) card.addTextDisplayComponents(text("-# Sem vaga no PC (as 14 caixas estão cheias): " + pc.overflow.map((owned) => pokemonName(container, owned.data) + " Nv. " + owned.data.level).join(", ") + "."));
  // WALLPAPER do menu da caixa: escolher no select mostra na caixa, o botão Usar troca
  if (!pc.showParty && view.wallpaper !== undefined) {
    const current = pcBoxWallpaper(session.state, pc.box);
    card.addTextDisplayComponents(text("🖼️ Papel de parede da " + pcBoxPhrase(session.state, pc.box) + ": escolha um para ver na caixa e aperte **Usar este**."));
    card.addActionRowComponents(
      row(selectMenu(customId(PREFIX, userId, "pcwpsel", pc.box), "Papel de parede", pcWallpapers(session.state).map((name, index) => ({ label: name + (index === current ? " (atual)" : ""), value: String(index) })), String(view.wallpaper))),
    );
    card.addActionRowComponents(row(button(userId, "Usar este", ["pcwpset", pc.box, view.wallpaper], ButtonStyle.Primary, "🖼️").setDisabled(view.wallpaper === current), button(userId, "Voltar para a caixa", ["pcbox", pc.box], ButtonStyle.Secondary, "🗃️")));
    return;
  }
  // MOVE POKéMON: para qual caixa (ou a equipe) e qual vaga; a vaga com alguém troca os dois de lugar (o SHIFT do jogo)
  if (pc.picked && view.move !== undefined) {
    const moving = pc.picked;
    const area = view.move === "p" || /^\d+$/.test(view.move) ? view.move : pc.showParty ? "p" : String(pc.box);
    const label = (owned: OwnedMon) => pokemonName(container, owned.data) + " Nv. " + owned.data.level;
    card.addTextDisplayComponents(text("🔀 Mover " + mention(moving) + ": escolha a caixa (ou a equipe) e a vaga. Se a vaga tiver outro Pokémon, os dois trocam de lugar."));
    card.addActionRowComponents(
      row(
        selectMenu(
          customId(PREFIX, userId, "pcmvto", moving.id),
          "Para onde?",
          [{ label: "Equipe (" + pc.party.length + "/6)", value: "p", emoji: componentEmoji("👥") }, ...Array.from({ length: pc.boxes }, (_, box) => ({ label: pcBoxName(session.state, box) + " (" + pc.counts[box] + "/30)", value: String(box), emoji: componentEmoji("🗃️") }))],
          area,
        ),
      ),
    );
    if (area === "p") {
      const options = pc.party.flatMap((owned, index): PickOption[] => (owned.id === moving.id ? [] : [{ label: (index + 1) + "º · " + label(owned) + " (trocar)", value: "p" + index, emoji: componentEmoji(container.emojis.pokemon(owned.data.species)) }]));
      if (pc.party.length < 6 && !pc.party.some((owned) => owned.id === moving.id)) options.push({ label: pc.party.length + 1 + "º · vaga livre", value: "p" + pc.party.length });
      if (options.length) card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "pcmvslot", moving.id), "Qual lugar da equipe?", options)));
    } else {
      const box = Number(area);
      const slotOptions = (first: number) =>
        pc.all.slice(box * PC_BOX_SIZE + first, box * PC_BOX_SIZE + first + 15).flatMap((owned, index): PickOption[] =>
          owned?.id === moving.id ? [] : [{ label: "Vaga " + (first + index + 1) + " · " + (owned ? label(owned) + " (trocar)" : "vazia"), value: box + ":" + (first + index), ...(owned ? { emoji: componentEmoji(container.emojis.pokemon(owned.data.species)) } : {}) }],
        );
      card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "pcmvslot", moving.id, "a"), "Vagas 1 a 15", slotOptions(0))));
      card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "pcmvslot", moving.id, "b"), "Vagas 16 a 30", slotOptions(15))));
    }
    card.addActionRowComponents(row(button(userId, "Cancelar", ["pcpick", moving.id], ButtonStyle.Secondary, "↩️")));
    return;
  }
  // RELEASE: a pergunta do jogo (gText_ReleaseThisPokemon) antes de o Pokémon ir embora de vez
  if (pc.picked && view.release) {
    const held = pc.picked.data.heldItem ? itemMention(container, pc.picked.data.heldItem) : undefined;
    card.addTextDisplayComponents(text("Soltar " + mention(pc.picked) + " Nv. " + pc.picked.data.level + "?", "-# Ele vai embora para sempre" + (held ? ", com " + held : "") + "."));
    card.addActionRowComponents(row(button(userId, "Sim", ["pcrelyes", pc.picked.id], ButtonStyle.Danger), button(userId, "Não", ["pcpick", pc.picked.id])));
    return;
  }
  // onde olhar (a equipe ou uma caixa) e o Pokémon nos selects; escolher só mostra, e o botão leva ou guarda
  const where = pc.showParty ? "p" : String(pc.box);
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(PREFIX, userId, "pcwhere"),
        "Equipe ou caixa",
        [
          { label: "Equipe (" + pc.party.length + "/6)", value: "p", emoji: componentEmoji("👥") },
          ...Array.from({ length: pc.boxes }, (_, box) => ({ label: pcBoxName(session.state, box) + " (" + pc.counts[box] + ")", value: String(box), emoji: componentEmoji("🗃️") })),
        ],
        where,
      ),
    ),
  );
  const list = pc.showParty ? pc.party : pc.inBox;
  // sem Pokémon escolhido, o primeiro da página já vem escolhido (com Guardar ou Levar)
  const chosen = pc.picked ?? list[view.page ?? 0] ?? list[0];
  const at = chosen ? list.findIndex((owned) => owned.id === chosen.id) : -1;
  let pages: ButtonBuilder[] = [];
  if (list.length) {
    const picked = pagedSelect(customId(PREFIX, userId, "pcsel", pc.showParty ? "p" : pc.box), pc.showParty ? "Escolher um Pokémon da equipe" : "Escolher um Pokémon da " + pcBoxPhrase(session.state, pc.box).replace(/\*/g, ""), list.map(option), at >= 0 ? at : (view.page ?? 0));
    card.addActionRowComponents(row(picked.menu));
    if (!pc.showParty) pages = pageButtons(picked, (start, label) => customId(PREFIX, userId, "pcboxpg", pc.box, start, label));
  } else card.addTextDisplayComponents(text("-# A " + pcBoxPhrase(session.state, pc.box) + " está vazia."));
  const actions: ButtonBuilder[] = [];
  if (chosen) {
    const inParty = pc.party.some((owned) => owned.id === chosen.id);
    if (inParty) {
      card.addTextDisplayComponents(text(mention(chosen) + " está na equipe." + (pc.party.length <= 1 ? " Você não pode ficar sem nenhum Pokémon na equipe." : "")));
      actions.push(button(userId, "Guardar no PC", ["dep", chosen.id], ButtonStyle.Primary, "📥").setDisabled(pc.party.length <= 1));
    } else {
      card.addTextDisplayComponents(text(mention(chosen) + " está na " + pcBoxPhrase(session.state, pc.box) + "." + (pc.party.length >= 6 ? " Sua equipe já tem 6 Pokémon." : "")));
      actions.push(button(userId, "Levar para a equipe", ["wd", chosen.id], ButtonStyle.Primary, "📤").setDisabled(pc.party.length >= 6));
    }
  }
  if (chosen) actions.push(button(userId, "Mover", ["pcmv", chosen.id], ButtonStyle.Secondary, "🔀"));
  // o FECHAR (CLOSE BOX) volta para o menu do PC do Bill
  card.addActionRowComponents(row(...actions, ...pages, button(userId, "Menu do PC", ["pcgo", "bill"], ButtonStyle.Secondary, "💻")));
  // SUMMARY e RELEASE do Pokémon, NAME e WALLPAPER do menu da caixa
  const more = [
    ...(chosen ? [button(userId, "Resumo", ["pcsum", chosen.id], ButtonStyle.Secondary, "📋"), button(userId, "Soltar", ["pcrel", chosen.id], ButtonStyle.Secondary, "👋")] : []),
    ...(pc.showParty ? [] : [button(userId, "Nomear caixa", ["pcname", pc.box], ButtonStyle.Secondary, "✏️"), button(userId, "Papel de parede", ["pcwp", pc.box], ButtonStyle.Secondary, "🖼️")]),
  ];
  if (more.length) card.addActionRowComponents(row(...more));
}


/** Tutor de golpes: quem aprende e, com 4 golpes, qual esquecer (como no menu de equipe do jogo). */
async function tutorControls(session: Session, card: ContainerBuilder, move: string, pokemonId: number | undefined, cursor: number, stopping = false): Promise<void> {
  const { container, userId } = session;
  const moveLabel = container.gameData.move(move)?.displayName ?? move;
  const party = await container.game.party(userId);
  const name = (owned: (typeof party)[number]) => owned.data.nickname ?? container.gameData.species(owned.data.species)?.displayName ?? "???";
  const chosen = pokemonId === undefined ? undefined : party.find((owned) => owned.id === pokemonId);
  if (chosen && stopping) {
    // StopLearningMovePrompt (party_menu.c:4960): "Sim" não ensina (VAR_RESULT = FALSE), "Não" volta para a escolha do golpe
    card.addTextDisplayComponents(text("Parar de tentar ensinar **" + moveLabel + "**?"));
    card.addActionRowComponents(row(button(userId, "Sim", ["tutf", "yes"], ButtonStyle.Danger), button(userId, "Não", ["tutf", "no"])));
    return;
  }
  if (chosen) {
    card.addTextDisplayComponents(text(monMention(container, chosen.data.species, name(chosen)) + " quer aprender **" + moveLabel + "**, mas já conhece quatro golpes. Esquecer qual?"));
    card.addActionRowComponents(
      row(...chosen.data.moves.map((slot, index) => button(userId, (container.gameData.move(slot.move)?.displayName ?? slot.move).slice(0, 80), ["tutf", index]).setDisabled(isHmMove(slot.move)))),
    );
    card.addActionRowComponents(row(button(userId, "Não esquecer nenhum", ["tutf", -1])));
    return;
  }
  const labels = { ok: "Pode aprender", cannot: "Não pode aprender", knows: "Já conhece" } as const;
  const at = party.length ? ((cursor % party.length) + party.length) % party.length : 0;
  const selected = party[at];
  card.addTextDisplayComponents(text("Ensinar **" + moveLabel + "** a qual Pokémon?"));
  // o Pokémon no select (só marca, com APTO/NÃO APTO na descrição) e o Ensinar no botão
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(PREFIX, userId, "pcur"),
        "Escolha quem vai aprender",
        party.map((owned, index) => {
          const check = tutorCheck(container, owned, move);
          return { label: name(owned) + " Nv. " + owned.data.level, value: String(index), description: labels[check] + (check === "ok" && needsForget(owned) ? " (vai esquecer um golpe)" : ""), emoji: componentEmoji(container.emojis.pokemon(owned.data.species)) };
        }),
        String(at),
      ),
    ),
  );
  card.addActionRowComponents(
    row(
      withEmoji(button(userId, ("Ensinar a " + (selected ? name(selected) : "")).slice(0, 80), ["tutsel", selected?.id ?? -1], ButtonStyle.Primary), selected ? container.emojis.pokemon(selected.data.species) : "").setDisabled(!selected || tutorCheck(container, selected, move) !== "ok"),
      button(userId, "Não ensinar", ["tutno"]),
    ),
  );
}

/** Na sala do Battle Dome a equipe são só os três inscritos, na ordem da inscrição. */
const entered = <T extends { id: number }>(party: T[], only?: readonly number[]): T[] => (only ? only.flatMap((id) => party.find((owned) => owned.id === id) ?? []) : party);

/** Quantos Pokémon lutam com o treinador do e-Reader ("batalhas de três Pokémon de cada lado"). */
export const HALF_PARTY_SIZE = 3;

/** GetBattleEntryEligibility: ovos e desmaiados não lutam; no Battle Frontier valem o nível e as espécies proibidas. */
function canFight(session: Session, pokemon: PokemonInstance, frontier?: { lvl: number }): boolean {
  if (frontier) return canEnter(session.state, { species: pokemon.species, level: pokemon.level, egg: pokemon.isEgg ?? false, heldItem: pokemon.heldItem }, frontier.lvl);
  return !pokemon.isEgg && pokemon.hp !== 0;
}

/** ChooseHalfPartyForBattle: os 3 da equipe que descem para a sala escondida. */
async function halfPartyControls(session: Session, card: ContainerBuilder, frontier?: { size: number; lvl: number; only?: number[] }): Promise<void> {
  const { container, userId } = session;
  const party = entered(await container.game.party(userId), frontier?.only);
  const able = party.filter((owned) => canFight(session, owned.data, frontier));
  const count = Math.min(frontier?.size ?? HALF_PARTY_SIZE, able.length);
  // GetMinBattleEntries (Emerald): com o Steven dá para levar menos de três; no Battle Frontier o número é certo
  const least = session.state.region && !frontier ? Math.min(1, count) : count;
  const amount = least < count ? "até " + count : String(count);
  card.addTextDisplayComponents(text("Escolha **" + amount + "** Pokémon para a batalha (na ordem em que vão entrar)."));
  if (count) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(PREFIX, userId, "half"))
          .setPlaceholder("Escolha " + amount + " Pokémon da equipe")
          .setMinValues(least)
          .setMaxValues(count)
          .addOptions(
            able.map((owned) => {
              const emoji = componentEmoji(container.emojis.pokemon(owned.data.species));
              return { label: (pokemonName(container, owned.data) + " Nv. " + owned.data.level).slice(0, 100), value: String(owned.id), ...(emoji ? { emoji } : {}) };
            }),
          ),
      ),
    );
  }
  card.addActionRowComponents(row(button(userId, "Desistir", ["half", "no"])));
}

/** ChooseSendDaycareMon: a tela da equipe para escolher quem fica na Day-Care. */
async function partyPickControls(session: Session, card: ContainerBuilder, purpose: "daycare" | "choose" | "relearn" | "contest", cursor: number): Promise<void> {
  const { container, userId } = session;
  const party = await container.game.party(userId);
  const at = party.length ? ((cursor % party.length) + party.length) % party.length : 0;
  card.addTextDisplayComponents(text(purpose === "daycare" ? "Qual Pokémon vai ficar na **Day-Care**?" : purpose === "relearn" ? "Qual Pokémon vai relembrar um golpe?" : purpose === "contest" ? "Qual Pokémon vai participar do **" + CONTEST_NAMES[Number(session.state.vars.VAR_CONTEST_CATEGORY) || 0] + "**?" : "Escolha um Pokémon da equipe."));
  // o Pokémon no select (só marca na tela do jogo) e a resposta nos botões: escolher este ou nenhum
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(PREFIX, userId, "pcur"),
        "Escolha um Pokémon da equipe",
        party.map((owned, index) => ({
          label: pokemonName(container, owned.data) + " Nv. " + owned.data.level,
          value: String(index),
          description: owned.data.isEgg ? (purpose === "daycare" ? "Ovo: não pode ficar na Day-Care" : "Ovo") : owned.data.hp === 0 ? "Desmaiado" : purpose === "contest" && !canEnterContest(session.state, owned) ? "Ainda não venceu o rank anterior" : undefined,
          emoji: owned.data.isEgg ? undefined : componentEmoji(container.emojis.pokemon(owned.data.species)),
        })),
        String(at),
      ),
    ),
  );
  const chosen = party[at];
  const name = chosen ? pokemonName(container, chosen.data) : "";
  const verb = purpose === "daycare" ? "Deixar " + name + " na Day-Care" : "Escolher " + name;
  card.addActionRowComponents(
    row(
      // ACTIONS_SUMMARY_ONLY: na Day-Care o ovo só abre o resumo
      withEmoji(button(userId, verb.slice(0, 80), ["pick", at], ButtonStyle.Primary), chosen && !chosen.data.isEgg ? container.emojis.pokemon(chosen.data.species) : "").setDisabled(!chosen || (purpose === "daycare" && Boolean(chosen.data.isEgg))),
      button(userId, purpose === "daycare" ? "Não deixar nenhum" : "Nenhum", ["pick", PARTY_SIZE]),
    ),
  );
}

/** TeachMoveRelearnerMove: a lista dos golpes para relembrar (▲ ▼, select e OK) ou, com 4 golpes, qual esquecer. */
async function relearnControls(session: Session, card: ContainerBuilder, pause: Extract<ScriptPause, { kind: "relearn" }>, cursor: number): Promise<void> {
  const { container, userId } = session;
  const owned = await container.pokemon.findById(pause.pokemonId);
  if (!owned) return;
  const name = pokemonName(container, owned.data);
  const label = (move: string) => container.gameData.move(move)?.displayName ?? move;
  if (pause.givingUp) {
    // MENU_STATE_PRINT_GIVE_UP_PROMPT (learn_move.c:789): "Sim" sai sem ensinar (VAR_0x8004 = FALSE), "Não" volta para a lista
    card.addTextDisplayComponents(text("Desistir de ensinar um golpe novo a **" + name + "**?"));
    card.addActionRowComponents(row(button(userId, "Sim", ["rlno", "yes"], ButtonStyle.Danger), button(userId, "Não", ["rlno", "no"])));
    return;
  }
  if (pause.move && pause.stopping) {
    // MENU_STATE_PRINT_STOP_TEACHING (learn_move.c:570): "Sim" volta para a lista de golpes, "Não" para a escolha do golpe a esquecer
    card.addTextDisplayComponents(text("Parar de aprender **" + label(pause.move) + "**?"));
    card.addActionRowComponents(row(button(userId, "Sim", ["rlf", "yes"], ButtonStyle.Danger), button(userId, "Não", ["rlf", "no"])));
    return;
  }
  if (pause.move) {
    card.addTextDisplayComponents(text(monMention(container, owned.data.species, name) + " quer aprender **" + label(pause.move) + "**, mas já conhece quatro golpes. Esquecer qual?"));
    card.addActionRowComponents(row(...owned.data.moves.map((slot, index) => button(userId, label(slot.move).slice(0, 80), ["rlf", index]).setDisabled(isHmMove(slot.move)))));
    card.addActionRowComponents(row(button(userId, "Não esquecer nenhum", ["rlf", -1])));
    return;
  }
  const moves = relearnableMoves(container, owned);
  const at = moves.length ? Math.max(0, Math.min(moves.length - 1, cursor)) : 0;
  card.addTextDisplayComponents(text("Ensinar qual golpe a **" + name + "**?"));
  if (moves.length) {
    const info = (move: string) => {
      const data = container.gameData.move(move);
      if (!data) return "";
      return (TYPE_LABELS[data.type] ?? data.type) + " · Poder " + (data.power > 1 ? data.power : "---") + " · Precisão " + (data.accuracy || "---") + " · PP " + data.pp;
    };
    const current = container.gameData.move(moves[at]!);
    const flavor = current && container.text.moveDescription(current);
    if (current) card.addTextDisplayComponents(text("-# " + (container.emojis.type(current.type, "") + " ").trimStart() + info(moves[at]!) + (flavor ? "\n-# " + flavor.replace(/\s+/g, " ") : "")));
    // o golpe no select (só mostra o tipo, o poder e o texto) e o Ensinar no botão
    const picked = pagedSelect(customId(PREFIX, userId, "rlcur"), "Escolha o golpe", moves.map((move, index) => ({ label: label(move), value: String(index), description: info(move) })), at);
    card.addActionRowComponents(row(picked.menu));
    card.addActionRowComponents(row(...pageButtons(picked, (start, text) => customId(PREFIX, userId, "rlcur", start, text)), button(userId, ("Ensinar " + label(moves[at]!)).slice(0, 80), ["rlsel", at], ButtonStyle.Primary), button(userId, "Não ensinar", ["rlno"])));
    return;
  }
  card.addActionRowComponents(row(button(userId, "Não ensinar", ["rlno"])));
}

/** Move Deleter: qual golpe esquecer (▲ ▼ e select), ou desistir (VAR_0x8005 = MAX_MON_MOVES). */
async function forgetMoveControls(session: Session, card: ContainerBuilder, pokemonId: number, cursor: number): Promise<void> {
  const { container, userId } = session;
  const owned = await container.pokemon.findById(pokemonId);
  const moves = owned?.data.moves ?? [];
  const at = Math.max(0, Math.min(moves.length - 1, cursor));
  card.addTextDisplayComponents(text("Qual golpe deve ser esquecido?"));
  const name = (move: string) => container.gameData.move(move)?.displayName ?? move;
  // o golpe no select (só marca) e o Esquecer no botão
  if (moves.length) card.addActionRowComponents(row(selectMenu(customId(PREFIX, userId, "fmc"), "Escolha o golpe", moves.map((slot, index) => ({ label: name(slot.move), value: String(index), description: "PP " + slot.pp })), String(at))));
  card.addActionRowComponents(row(...(moves[at] ? [button(userId, ("Esquecer " + name(moves[at]!.move)).slice(0, 80), ["fm", at], ButtonStyle.Danger, "🗑️")] : []), button(userId, "Não esquecer", ["fm", 4])));
}

export { formatText, shortLabel };
