import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { CampaignState, Facing, FieldMove } from "./state.js";
import { mapLabel, type World } from "./world.js";

/**
 * Quest Log do FireRed (quest_log.c, quest_log_events.c, quest_log_battle.c): o jogo grava as últimas cenas
 * (QUEST_LOG_SCENE_COUNT = 4, a mais antiga sai) e, no Continuar, repassa cada uma com "Previously on your quest…" em
 * cima e o texto do evento embaixo, e termina com "And {PLAYER} saved the game at this location". Cada cena começa
 * num evento (QL_StartRecordingAction) e continua gravando até um evento que encerra a cena (as batalhas contra
 * treinadores, os golpes de campo), a gravação ser cortada (QuestLog_CutRecording) ou faltar espaço. No bot a cena
 * também acaba ao trocar de mapa (não há passos gravados) e guarda até QUEST_LOG_SCENE_EVENTS eventos.
 */

export const QUEST_LOG_SCENE_COUNT = 4;
/** O buffer de cada cena (questLog[i].script) cabe poucos eventos junto com os passos; aqui só os eventos contam. */
export const QUEST_LOG_SCENE_EVENTS = 4;
/**
 * O jogo repassa as cenas a cada Continuar (TryStartQuestLogPlayback em CB2_ContinueSavedGame), ou seja, sempre que o
 * jogador volta depois de desligar. O bot não desliga: voltar depois de 6 horas sem mexer no jogo conta como outra
 * sessão (mais que uma pausa no meio da tarde, menos que uma noite).
 */
export const QUEST_LOG_AWAY_MS = 6 * 60 * 60 * 1000;

/** sDefeatedOpponentFlavorTexts / sDefeatedChampionFlavorTexts: o hpFractionId (0 = sobrou mais de 2/3 do HP). */
export type HpFraction = 0 | 1 | 2;

interface ShopHistory {
  item: string;
  quantity: number;
  money: number;
  multiple: boolean;
}

export type QuestLogEvent =
  /** QL_EVENT_DEFEATED_TRAINER / _GYM_LEADER / _E4_MEMBER / _CHAMPION, pela classe (TrySetQuestLogBattleEvent). */
  | { id: "trainer"; trainer: string; cls: string; name: string; opponent: number; player: number; mapsec: string; hp: HpFraction }
  /** QL_EVENT_DEFEATED_WILD_MON: os selvagens derrotados e capturados se somam no mesmo registro até trocar de mapa. */
  | { id: "wild"; defeated?: number; defeatedCount: number; caught?: number; caughtCount: number; mapsec: string }
  | { id: "center" }
  | { id: "departed"; mapsec: string; location: number }
  | { id: "arrived"; mapsec: string }
  | { id: "story-item"; item: string; mapsec: string }
  | { id: "field-move"; species: number; move: FieldMove; mapsec?: string }
  | ({ id: "bought" | "sold"; mapsec: string } & ShopHistory);

export interface QuestLogScene {
  /** SetPlayerInitialCoordsAtScene: onde o jogador estava quando a cena começou. */
  map: string;
  x: number;
  y: number;
  facing: Facing;
  surf?: true;
  at: number;
  events: QuestLogEvent[];
  /** gQuestLogState == QL_STATE_RECORDING: os próximos eventos entram nesta cena. */
  recording?: true;
}

export interface QuestLogState {
  scenes: QuestLogScene[];
  /** Última vez que o jogador mexeu no jogo (o Continuar do bot vem depois de QUEST_LOG_AWAY_MS). */
  active?: number;
  /** VAR_QL_ENTRANCE com FLAG_SYS_QL_DEPARTED ligada: o prédio de onde a saída vai ser gravada. */
  entrance?: number;
  /** sLastDepartedLocation (locationId + 1): a mesma saída duas vezes seguidas não vira outra cena. */
  lastDeparted?: number;
  /** sPlayedTheSlots: sair do Game Corner só conta se jogou nas máquinas. */
  playedSlots?: true;
  /** sHistory (shop.c): as compras e vendas desta visita ao Poké Mart, gravadas ao sair. */
  shop?: { mapsec: string; bought?: ShopHistory; sold?: ShopHistory };
}

// --- QL_LOCATION_* e sInsideOutsidePairs (field_specials.c) ---

const QL = {
  LEAGUE_GATE_1: 3,
  VIRIDIAN_FOREST_1: 5,
  ROCK_TUNNEL_1: 22,
  GAME_CORNER: 32,
  ROCKET_HIDEOUT: 35,
  SAFARI_ZONE: 36,
  SEAFOAM_ISLANDS_1: 42,
} as const;

/** [dentro, fora] por QL_LOCATION_* (0 = HOME ... 50 = CERULEAN_CAVE). */
const INSIDE_OUTSIDE: [string, string][] = [
  ["MAP_PALLET_TOWN_PLAYERS_HOUSE_1F", "MAP_PALLET_TOWN"],
  ["MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB", "MAP_PALLET_TOWN"],
  ["MAP_VIRIDIAN_CITY_GYM", "MAP_VIRIDIAN_CITY"],
  ["MAP_ROUTE22_NORTH_ENTRANCE", "MAP_ROUTE22"],
  ["MAP_ROUTE22_NORTH_ENTRANCE", "MAP_ROUTE23"],
  ["MAP_VIRIDIAN_FOREST", "MAP_ROUTE2_VIRIDIAN_FOREST_SOUTH_ENTRANCE"],
  ["MAP_VIRIDIAN_FOREST", "MAP_ROUTE2_VIRIDIAN_FOREST_NORTH_ENTRANCE"],
  ["MAP_PEWTER_CITY_MUSEUM_1F", "MAP_PEWTER_CITY"],
  ["MAP_PEWTER_CITY_GYM", "MAP_PEWTER_CITY"],
  ["MAP_MT_MOON_1F", "MAP_ROUTE4"],
  ["MAP_MT_MOON_B1F", "MAP_ROUTE4"],
  ["MAP_CERULEAN_CITY_GYM", "MAP_CERULEAN_CITY"],
  ["MAP_CERULEAN_CITY_BIKE_SHOP", "MAP_CERULEAN_CITY"],
  ["MAP_ROUTE25_SEA_COTTAGE", "MAP_ROUTE25"],
  ["MAP_ROUTE5_POKEMON_DAY_CARE", "MAP_ROUTE5"],
  ["MAP_UNDERGROUND_PATH_NORTH_ENTRANCE", "MAP_ROUTE5"],
  ["MAP_UNDERGROUND_PATH_SOUTH_ENTRANCE", "MAP_ROUTE6"],
  ["MAP_VERMILION_CITY_POKEMON_FAN_CLUB", "MAP_VERMILION_CITY"],
  ["MAP_VERMILION_CITY_GYM", "MAP_VERMILION_CITY"],
  ["MAP_SSANNE_1F_CORRIDOR", "MAP_VERMILION_CITY"],
  ["MAP_DIGLETTS_CAVE_NORTH_ENTRANCE", "MAP_ROUTE2"],
  ["MAP_DIGLETTS_CAVE_SOUTH_ENTRANCE", "MAP_ROUTE11"],
  ["MAP_ROCK_TUNNEL_1F", "MAP_ROUTE10"],
  ["MAP_ROCK_TUNNEL_1F", "MAP_ROUTE10"],
  ["MAP_POWER_PLANT", "MAP_ROUTE10"],
  ["MAP_POKEMON_TOWER_1F", "MAP_LAVENDER_TOWN"],
  ["MAP_LAVENDER_TOWN_VOLUNTEER_POKEMON_HOUSE", "MAP_LAVENDER_TOWN"],
  ["MAP_LAVENDER_TOWN_HOUSE2", "MAP_LAVENDER_TOWN"],
  ["MAP_UNDERGROUND_PATH_EAST_ENTRANCE", "MAP_ROUTE8"],
  ["MAP_UNDERGROUND_PATH_WEST_ENTRANCE", "MAP_ROUTE7"],
  ["MAP_CELADON_CITY_DEPARTMENT_STORE_1F", "MAP_CELADON_CITY"],
  ["MAP_CELADON_CITY_CONDOMINIUMS_1F", "MAP_CELADON_CITY"],
  ["MAP_CELADON_CITY_GAME_CORNER", "MAP_CELADON_CITY"],
  ["MAP_CELADON_CITY_GYM", "MAP_CELADON_CITY"],
  ["MAP_CELADON_CITY_RESTAURANT", "MAP_CELADON_CITY"],
  ["MAP_ROCKET_HIDEOUT_B1F", "MAP_CELADON_CITY_GAME_CORNER"],
  ["MAP_SAFARI_ZONE_CENTER", "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE"],
  ["MAP_FUCHSIA_CITY_GYM", "MAP_FUCHSIA_CITY"],
  ["MAP_FUCHSIA_CITY_WARDENS_HOUSE", "MAP_FUCHSIA_CITY"],
  ["MAP_SAFFRON_CITY_DOJO", "MAP_SAFFRON_CITY"],
  ["MAP_SAFFRON_CITY_GYM", "MAP_SAFFRON_CITY"],
  ["MAP_SILPH_CO_1F", "MAP_SAFFRON_CITY"],
  ["MAP_SEAFOAM_ISLANDS_1F", "MAP_ROUTE20"],
  ["MAP_SEAFOAM_ISLANDS_1F", "MAP_ROUTE20"],
  ["MAP_POKEMON_MANSION_1F", "MAP_CINNABAR_ISLAND"],
  ["MAP_CINNABAR_ISLAND_GYM", "MAP_CINNABAR_ISLAND"],
  ["MAP_CINNABAR_ISLAND_POKEMON_LAB_ENTRANCE", "MAP_CINNABAR_ISLAND"],
  ["MAP_VICTORY_ROAD_1F", "MAP_ROUTE23"],
  ["MAP_VICTORY_ROAD_2F", "MAP_ROUTE23"],
  ["MAP_INDIGO_PLATEAU_POKEMON_CENTER_1F", "MAP_INDIGO_PLATEAU_EXTERIOR"],
  ["MAP_CERULEAN_CAVE_1F", "MAP_CERULEAN_CITY"],
];

/** sLocationNameTexts: o nome de cada QL_LOCATION_*. */
const LOCATION_TEXTS = [
  "Home", "OakResearchLab", "Gym", "PokemonLeagueGate", "PokemonLeagueGate", "ViridianForest", "ViridianForest", "PewterMuseumOfScience", "Gym", "MtMoon", "MtMoon",
  "Gym", "BikeShop", "BillsHouse", "DayCare", "UndergroundPath", "UndergroundPath", "PokemonFanClub", "Gym", "SSAnne", "DiglettsCave", "DiglettsCave", "RockTunnel",
  "RockTunnel", "PowerPlant", "PokemonTower", "VolunteerHouse", "NameRatersHouse", "UndergroundPath", "UndergroundPath", "CeladonDeptStore", "CeladonMansion",
  "RocketGameCorner", "Gym", "Restaurant", "RocketHideout", "SafariZone", "Gym", "WardensHome", "FightingDojo", "Gym", "SilphCo", "SeafoamIslands", "SeafoamIslands",
  "PokemonMansion", "Gym", "PokemonResearchLab", "VictoryRoad", "VictoryRoad", "PokemonLeague", "CeruleanCave",
] as const;

/** sDepartedLocationTexts por QL_DEPARTED_*. */
const DEPARTED_TEXTS = [
  "DepartedPlaceInTownForNextDestination", "LeftTownsLocationForNextDestination", "PlayedGamesAtGameCorner", "RestedAtHome", "LeftOaksLab",
  "GymWasFullOfToughTrainers", "HadGreatTimeInSafariZone", "ManagedToGetOutOfLocation", "DepartedTheLocationForNextDestination", "DepartedFromLocationToNextDestination",
] as const;

/** sLocationToDepartedTextId: o tipo de saída (QL_DEPARTED_*) de cada QL_LOCATION_*. */
const LOCATION_DEPARTED = [3, 4, 5, 8, 8, 7, 7, 1, 5, 7, 7, 5, 0, 0, 0, 8, 8, 0, 5, 8, 7, 7, 7, 7, 8, 8, 0, 0, 8, 8, 0, 0, 2, 5, 0, 8, 6, 5, 0, 0, 5, 9, 7, 7, 9, 5, 0, 7, 7, 8, 7];
const DEPARTED_GYM = 5;

/** sGymCityMapSecs: a cidade de cada insígnia (FLAG_BADGE01_GET ... FLAG_BADGE08_GET). */
const GYM_CITIES = ["MAPSEC_PEWTER_CITY", "MAPSEC_CERULEAN_CITY", "MAPSEC_VERMILION_CITY", "MAPSEC_CELADON_CITY", "MAPSEC_FUCHSIA_CITY", "MAPSEC_SAFFRON_CITY", "MAPSEC_CINNABAR_ISLAND", "MAPSEC_VIRIDIAN_CITY"];

/** sWorldMapFlags: chegar pela primeira vez a uma destas cidades vira QL_EVENT_ARRIVED. */
const WORLD_MAP_FLAGS = new Set([
  "FLAG_WORLD_MAP_VIRIDIAN_CITY", "FLAG_WORLD_MAP_PEWTER_CITY", "FLAG_WORLD_MAP_CERULEAN_CITY", "FLAG_WORLD_MAP_LAVENDER_TOWN", "FLAG_WORLD_MAP_VERMILION_CITY",
  "FLAG_WORLD_MAP_CELADON_CITY", "FLAG_WORLD_MAP_FUCHSIA_CITY", "FLAG_WORLD_MAP_CINNABAR_ISLAND", "FLAG_WORLD_MAP_INDIGO_PLATEAU_EXTERIOR", "FLAG_WORLD_MAP_SAFFRON_CITY",
  "FLAG_WORLD_MAP_ONE_ISLAND", "FLAG_WORLD_MAP_TWO_ISLAND", "FLAG_WORLD_MAP_THREE_ISLAND", "FLAG_WORLD_MAP_FOUR_ISLAND", "FLAG_WORLD_MAP_FIVE_ISLAND",
  "FLAG_WORLD_MAP_SEVEN_ISLAND", "FLAG_WORLD_MAP_SIX_ISLAND",
]);

/** TrySetObtainedItemQuestLogEvent (item.c): só estes itens-chave (o Town Map só na casa do rival). */
const STORY_ITEMS = new Set([
  "ITEM_OAKS_PARCEL", "ITEM_POKE_FLUTE", "ITEM_SECRET_KEY", "ITEM_BIKE_VOUCHER", "ITEM_GOLD_TEETH", "ITEM_OLD_AMBER", "ITEM_CARD_KEY", "ITEM_LIFT_KEY", "ITEM_HELIX_FOSSIL",
  "ITEM_DOME_FOSSIL", "ITEM_SILPH_SCOPE", "ITEM_BICYCLE", "ITEM_TOWN_MAP", "ITEM_VS_SEEKER", "ITEM_TEACHY_TV", "ITEM_RAINBOW_PASS", "ITEM_TEA", "ITEM_POWDER_JAR", "ITEM_RUBY", "ITEM_SAPPHIRE",
]);

/** IsSpeciesFromSpecialEncounter: Snorlax, as aves, Mewtwo, Lugia, Ho-Oh e Deoxys não entram. */
const SPECIAL_ENCOUNTERS = new Set([143, 144, 145, 146, 150, 249, 250, 386]);

/**
 * InQuestLogDisabledLocation (Trainer Tower, Fã-Clube de Treinadores, a casa do e-Reader e os elevadores), InUnionRoom e
 * as salas de link (a atendente chama QuestLog_CutRecording antes do cabo).
 */
const DISABLED_MAPS = new Set([
  ...["1F", "2F", "3F", "4F", "5F", "6F", "7F", "8F", "ROOF", "LOBBY", "ELEVATOR"].map((floor) => "MAP_TRAINER_TOWER_" + floor),
  "MAP_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB", "MAP_SEVEN_ISLAND_HOUSE_ROOM1", "MAP_SEVEN_ISLAND_HOUSE_ROOM2",
  "MAP_ROCKET_HIDEOUT_ELEVATOR", "MAP_SILPH_CO_ELEVATOR", "MAP_CELADON_CITY_DEPARTMENT_STORE_ELEVATOR", "MAP_UNION_ROOM",
  "MAP_TRADE_CENTER", "MAP_BATTLE_COLOSSEUM_2P", "MAP_BATTLE_COLOSSEUM_4P",
]);

/** ShouldRegisterEvent_HandleBeatStoryTrainer: o rival, o Campeão e o Giovanni contam mesmo antes do fim do jogo. */
const STORY_CLASSES = new Set(["TRAINER_CLASS_RIVAL_EARLY", "TRAINER_CLASS_RIVAL_LATE", "TRAINER_CLASS_CHAMPION", "TRAINER_CLASS_BOSS"]);
/** LoadEvent_DefeatedTrainer: nestes o nome é o do rival ({RIVAL}). */
const RIVAL_CLASSES = new Set(["TRAINER_CLASS_RIVAL_EARLY", "TRAINER_CLASS_RIVAL_LATE", "TRAINER_CLASS_CHAMPION"]);

export function questLogOf(state: CampaignState): QuestLogState {
  return (state.questLog ??= { scenes: [] });
}

export function mapsecOf(world: World, map: string): string {
  return (world.maps[map] as { mapsec?: string } | undefined)?.mapsec ?? "MAPSEC_NONE";
}

const MAPSEC_NAMES: Record<string, string> = {
  MAPSEC_MT_MOON: "Mt. Moon",
  MAPSEC_MT_EMBER: "Mt. Ember",
  MAPSEC_S_S_ANNE: "S.S. Anne",
  MAPSEC_DIGLETTS_CAVE: "Diglett's Cave",
  MAPSEC_SILPH_CO: "Silph Co.",
  MAPSEC_KANTO_VICTORY_ROAD: "Victory Road",
  MAPSEC_KANTO_SAFARI_ZONE: "Safari Zone",
  MAPSEC_POKEMON_LEAGUE: "Liga Pokémon",
  MAPSEC_UNDERGROUND_PATH_2: "Underground Path",
  MAPSEC_TRAINER_TOWER_2: "Trainer Tower",
  MAPSEC_SPECIAL_AREA: "Celadon Dept.",
};

/** GetMapNameGeneric: o nome da região do mapa (region_map_sections.json), com a capitalização normal. */
export function mapsecName(mapsec: string): string {
  const known = MAPSEC_NAMES[mapsec];
  if (known) return known;
  const words = mapsec.replace(/^MAPSEC_/, "").replace(/_POKECENTER$/, "").split("_");
  return words.map((word) => (word === "POKEMON" ? "Pokémon" : word.charAt(0) + word.slice(1).toLowerCase())).join(" ");
}

/** ShouldRegisterEvent_HandlePartyActions: eventos que só entram numa cena que já está gravando. */
function joinsOnly(event: QuestLogEvent, state: CampaignState): boolean {
  if (event.id === "field-move" || event.id === "center") return true;
  if (state.flags.includes("FLAG_SYS_GAME_CLEAR")) return false;
  // antes do fim do jogo, só os treinadores da história (e os Líderes e a Elite, que não passam por esse filtro) começam cena
  return event.id === "wild" || (event.id === "trainer" && !STORY_CLASSES.has(event.cls) && event.cls !== "TRAINER_CLASS_LEADER" && event.cls !== "TRAINER_CLASS_ELITE_FOUR");
}

/** Eventos que deixam sStepRecordingMode desligado: a cena acaba logo depois (QL_FinishRecordingScene). */
function endsScene(event: QuestLogEvent): boolean {
  return event.id === "trainer" || event.id === "field-move" || (event.id === "departed" && event.location === QL.SAFARI_ZONE);
}

/** SetQuestLogEvent: grava o evento na cena aberta ou começa outra (as 4 últimas ficam). */
export function recordQuestLog(state: CampaignState, event: QuestLogEvent, now = Date.now()): void {
  // o Emerald não tem Quest Log
  if (state.region || DISABLED_MAPS.has(state.map)) return;
  if (event.id === "wild" && (SPECIAL_ENCOUNTERS.has(event.defeated ?? 0) || SPECIAL_ENCOUNTERS.has(event.caught ?? 0))) return;
  const log = questLogOf(state);
  // ShouldRegisterEvent_DepartedGameCorner
  if (event.id === "departed") {
    if (event.location === QL.GAME_CORNER && !log.playedSlots) return;
    delete log.playedSlots;
  }
  const last = log.scenes.at(-1);
  const open = last?.recording ? last : undefined;
  if (open) {
    const previous = open.events.at(-1);
    // gQuestLogDefeatedWildMonRecord: o mesmo registro conta mais derrotados e capturados
    if (event.id === "wild" && previous?.id === "wild") {
      mergeWild(previous, event);
      return;
    }
    open.events.push(event);
  } else {
    if (joinsOnly(event, state)) return;
    // ShouldRegisterEvent_HandleDeparted: a mesma saída duas vezes seguidas não começa outra cena
    if (event.id === "departed" && log.lastDeparted === event.location + 1) return;
    const { x, y, facing } = state.player;
    log.scenes.push({ map: state.map, x, y, facing, ...(state.surfing ? { surf: true as const } : {}), at: now, events: [event], recording: true });
    if (log.scenes.length > QUEST_LOG_SCENE_COUNT) log.scenes.splice(0, log.scenes.length - QUEST_LOG_SCENE_COUNT);
  }
  if (event.id === "departed") log.lastDeparted = event.location + 1;
  else delete log.lastDeparted;
  const scene = log.scenes.at(-1)!;
  if (endsScene(event) || scene.events.length >= QUEST_LOG_SCENE_EVENTS) delete scene.recording;
}

function mergeWild(into: Extract<QuestLogEvent, { id: "wild" }>, event: Extract<QuestLogEvent, { id: "wild" }>): void {
  // RecordEvent_DefeatedWildMon: guarda a última espécie e soma até 255
  if (event.defeated) {
    into.defeated = event.defeated;
    into.defeatedCount = Math.min(255, into.defeatedCount + 1);
  }
  if (event.caught) {
    into.caught = event.caught;
    into.caughtCount = Math.min(255, into.caughtCount + 1);
  }
  into.mapsec = event.mapsec;
}

/** QuestLog_CutRecording: a cena aberta termina (trocar de mapa, apagar, abrir uma loja). */
export function cutQuestLog(state: CampaignState): void {
  const last = state.questLog?.scenes.at(-1);
  if (last) delete last.recording;
}

/**
 * Entrou num mapa (DoMapLoadLoop): a cena aberta termina e rodam QuestLog_CheckDepartingIndoorsMap e
 * QuestLog_TryRecordDepartedLocation. x e y são o bloco de chegada (PlayerGetDestCoords, sem o MAP_OFFSET).
 */
export function questLogEnterMap(world: World, state: CampaignState, x: number, y: number, now = Date.now()): void {
  cutQuestLog(state);
  const log = questLogOf(state);
  const inside = INSIDE_OUTSIDE.findIndex(([map]) => map === state.map);
  if (inside >= 0 && (log.entrance !== QL.ROCKET_HIDEOUT || inside !== QL.GAME_CORNER)) log.entrance = inside;
  const id = log.entrance;
  if (id === undefined) return;
  const record = (mapsec: string, location: number) => {
    delete log.entrance;
    recordQuestLog(state, { id: "departed", mapsec, location }, now);
  };
  if (id === QL.VIRIDIAN_FOREST_1 && (state.map === "MAP_ROUTE2_VIRIDIAN_FOREST_SOUTH_ENTRANCE" || state.map === "MAP_ROUTE2_VIRIDIAN_FOREST_NORTH_ENTRANCE")) {
    return record("MAPSEC_ROUTE_2", state.map === "MAP_ROUTE2_VIRIDIAN_FOREST_SOUTH_ENTRANCE" ? id : id + 1);
  }
  if (id === QL.LEAGUE_GATE_1 && (state.map === "MAP_ROUTE22" || state.map === "MAP_ROUTE23")) {
    return record(mapsecOf(world, INSIDE_OUTSIDE[id]![0]), state.map === "MAP_ROUTE22" ? id : id + 1);
  }
  const [insideMap, outsideMap] = INSIDE_OUTSIDE[id]!;
  if (state.map !== outsideMap) return;
  let location: number = id;
  // a entrada norte do Rock Tunnel (15, 26) e a de Seafoam (67, 15) no jogo, que conta o MAP_OFFSET de 7
  if (id === QL.ROCK_TUNNEL_1 && !(x === 8 && y === 19)) location++;
  else if (id === QL.SEAFOAM_ISLANDS_1 && !(x === 60 && y === 8)) location++;
  record(mapsecOf(world, insideMap), location);
  if (id === QL.ROCKET_HIDEOUT) log.entrance = QL.GAME_CORNER;
}

/** QuestLog_RecordEnteredMap + SetQuestLogEvent_Arrived: a primeira chegada a uma cidade do mapa-múndi. */
export function questLogWorldMapFlag(world: World, state: CampaignState, flag: string, now = Date.now()): void {
  if (!WORLD_MAP_FLAGS.has(flag) || state.flags.includes(flag)) return;
  recordQuestLog(state, { id: "arrived", mapsec: mapsecOf(world, state.map) }, now);
}

/** TrySetObtainedItemQuestLogEvent (o giveitem dos scripts). */
export function questLogStoryItem(world: World, state: CampaignState, item: string, now = Date.now()): void {
  if (!STORY_ITEMS.has(item)) return;
  if (item === "ITEM_TOWN_MAP" && state.map !== "MAP_PALLET_TOWN_RIVALS_HOUSE") return;
  recordQuestLog(state, { id: "story-item", item, mapsec: mapsecOf(world, state.map) }, now);
}

/** RecordTransactionForQuestLog (shop.c): soma a compra ou a venda desta visita ao Poké Mart. */
export function questLogShop(world: World, state: CampaignState, mode: "bought" | "sold", item: string, quantity: number, money: number): void {
  const log = questLogOf(state);
  const shop = (log.shop ??= { mapsec: mapsecOf(world, state.map) });
  const history = (shop[mode] ??= { item, quantity: 0, money: 0, multiple: false });
  if (history.quantity > 0) history.multiple = true;
  history.item = item;
  history.quantity = Math.min(999, history.quantity + quantity);
  history.money = Math.min(999999, history.money + money);
}

/** Saiu do Poké Mart: grava a compra e depois a venda (QL_EVENT_BOUGHT_ITEM e QL_EVENT_SOLD_ITEM). */
export function questLogLeaveShop(state: CampaignState, now = Date.now()): void {
  const log = questLogOf(state);
  const shop = log.shop;
  delete log.shop;
  if (!shop) return;
  // QL_AvoidDisplay: abrir a loja já cortou a gravação
  cutQuestLog(state);
  // RecordEvent_BoughtItem grava hasMultipleTransactions sempre ligado: o texto decide só pela quantidade
  if (shop.bought) recordQuestLog(state, { id: "bought", mapsec: shop.mapsec, ...shop.bought, multiple: true }, now);
  if (shop.sold) recordQuestLog(state, { id: "sold", mapsec: shop.mapsec, ...shop.sold }, now);
}

/** O jogador mexeu no jogo agora. */
export function noteQuestLogActivity(state: CampaignState, now = Date.now()): void {
  questLogOf(state).active = now;
}

/** O Continuar do bot: tem cena gravada e o jogador ficou fora por QUEST_LOG_AWAY_MS. */
export function questLogDue(state: CampaignState, now = Date.now()): boolean {
  const log = state.questLog;
  return Boolean(log?.scenes.length && log.active !== undefined && now - log.active >= QUEST_LOG_AWAY_MS);
}

// --- Textos (LoadEvent_*) ---

type Translations = Record<string, { en: string; pt: string }>;
let texts: Translations | undefined;

/** data/translations/pt-BR/quest-log.json: gText_QuestLog_* (sem o prefixo) com o inglês do jogo e o português. */
export function questLogText(key: string): string {
  texts ??= JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "quest-log.json"), "utf8")) as Translations;
  return texts[key]?.pt ?? key;
}

/** Os nomes que os textos precisam: Pokémon, itens, o jogador, o rival e as insígnias. */
export interface QuestLogNames {
  player: string;
  rival: string;
  species(dex: number): string;
  item(constant: string): string;
  /** FlagGet(FLAG_BADGE0X_GET): LoadEvent_DepartedLocation troca o texto do Ginásio depois da insígnia. */
  badges: boolean[];
}

/** {DE X}: "a casa" vira "da casa", "o Ginásio" vira "do Ginásio", um nome próprio ganha "de". */
function de(value: string): string {
  const match = /^(as|os|a|o) (.+)$/.exec(value);
  if (!match) return "de " + value;
  const contracted = { a: "da", o: "do", as: "das", os: "dos" }[match[1] as "a" | "o" | "as" | "os"];
  return contracted + " " + match[2];
}

/** DynamicPlaceholderTextUtil_ExpandPlaceholders e StringExpandPlaceholders: {PLAYER}, {STR_VAR_n} e {DYNAMIC 0x0n}. */
export function fillQuestLogText(template: string, vars: Record<string, string>, player: string): string {
  return template
    .replace(/\{PLAYER\}/g, player)
    .replace(/\{DE (STR_VAR_\d)\}/g, (_, name: string) => de(vars[name] ?? ""))
    .replace(/\{(STR_VAR_\d)\}/g, (_, name: string) => vars[name] ?? "")
    .replace(/\{DYNAMIC 0x0(\d)\}/g, (_, index: string) => vars[index] ?? "");
}

/** sUsedFieldMoveTexts. */
const FIELD_MOVE_TEXTS: Partial<Record<FieldMove, string>> = {
  flash: "UsedFlash",
  cut: "UsedCut",
  fly: "UsedFly",
  strength: "UsedStrength",
  surf: "UsedSurf",
  "rock-smash": "UsedRockSmash",
  waterfall: "UsedWaterfall",
  teleport: "UsedTeleportToLocation",
  dig: "UsedDigInLocation",
  "sweet-scent": "UsedSweetScent",
};

/** O texto de cada evento (LoadEvent_*): o do Campeão são três (QL_EVENT_DEFEATED_CHAMPION se repete duas vezes). */
export function questLogEventTexts(event: QuestLogEvent, names: QuestLogNames): string[] {
  const t = questLogText;
  const fill = (key: string, vars: Record<string, string> = {}) => fillQuestLogText(t(key), vars, names.player);
  switch (event.id) {
    case "trainer": {
      const flavor = t(["Handily", "Tenaciously", "Somehow"][event.hp]!);
      const opponent = names.species(event.opponent);
      const player = names.species(event.player);
      const place = mapsecName(event.mapsec);
      if (event.cls === "TRAINER_CLASS_CHAMPION") {
        return [
          fill("PlayerBattledChampionRival", { "0": names.player, "1": names.rival }),
          fill("PlayerSentOutMon1RivalSentOutMon2", { "0": names.rival, "1": opponent, "2": names.player, "3": player }),
          fill("WonTheMatchAsAResult", { "0": t(["Coolly", "Somehow", "Barely"][event.hp]!) }),
        ];
      }
      if (event.cls === "TRAINER_CLASS_LEADER") return [fill("TookOnGymLeadersMonWithMonAndWon", { "0": place, "1": event.name, "2": opponent, "3": player, "4": flavor })];
      if (event.cls === "TRAINER_CLASS_ELITE_FOUR") return [fill("TookOnEliteFoursMonWithMonAndWon", { "0": event.name, "1": opponent, "2": player, "3": flavor })];
      const name = RIVAL_CLASSES.has(event.cls) ? names.rival : event.name;
      return [fill("TookOnTrainersMonWithMonAndWon", { "0": place, "1": name, "2": opponent, "3": player, "4": flavor })];
    }
    case "wild": {
      const vars = { "0": mapsecName(event.mapsec), "1": event.defeated ? names.species(event.defeated) : "", "2": String(event.defeatedCount), "3": event.caught ? names.species(event.caught) : "", "4": String(event.caughtCount), "5": names.player };
      const key = event.defeatedCount === 0
        ? event.caughtCount === 1 ? "CaughtWildMon" : "CaughtWildMons"
        : event.caughtCount === 0
          ? event.defeatedCount === 1 ? "DefeatedWildMon" : "DefeatedWildMons"
          : event.defeatedCount === 1
            ? event.caughtCount === 1 ? "DefeatedWildMonAndCaughtWildMon" : "DefeatedWildMonAndCaughtWildMons"
            : event.caughtCount === 1 ? "DefeatedWildMonsAndCaughtWildMon" : "DefeatedWildMonsAndCaughtWildMons";
      return [fill(key, vars)];
    }
    case "center":
      return [fill("MonsWereFullyRestoredAtCenter")];
    case "departed": {
      const kind = LOCATION_DEPARTED[event.location] ?? 0;
      const vars = { STR_VAR_1: mapsecName(event.mapsec), STR_VAR_2: t(LOCATION_TEXTS[event.location] ?? "Gym") };
      const gym = kind === DEPARTED_GYM ? GYM_CITIES.indexOf(event.mapsec) : -1;
      if (gym >= 0) return [fill(names.badges[gym] ? "DepartedGym" : "GymWasFullOfToughTrainers", vars)];
      return [fill(DEPARTED_TEXTS[kind]!, vars)];
    }
    case "arrived":
      return [fill("ArrivedInLocation", { STR_VAR_1: mapsecName(event.mapsec) })];
    case "story-item":
      return [fill("ObtainedItemInLocation", { STR_VAR_1: mapsecName(event.mapsec), STR_VAR_2: names.item(event.item) })];
    case "field-move": {
      const key = FIELD_MOVE_TEXTS[event.move];
      if (!key) return [];
      const place = event.mapsec ? mapsecName(event.mapsec) : "";
      // LoadEvent_UsedFieldMove: o Teleport leva para casa (Pallet Town) ou para o Centro Pokémon
      const where = event.move === "teleport" ? t(event.mapsec === "MAPSEC_PALLET_TOWN" ? "Home" : "PokemonCenter") : "";
      return [fill(key, { STR_VAR_1: names.species(event.species), STR_VAR_2: place, STR_VAR_3: where })];
    }
    case "bought": {
      const vars = { "0": mapsecName(event.mapsec), "1": names.item(event.item), "2": event.money.toLocaleString("pt-BR") };
      return [fill(event.quantity < 2 ? "BoughtItem" : "BoughtItemsIncludingItem", vars)];
    }
    case "sold": {
      const vars = { "0": mapsecName(event.mapsec), "1": names.item(event.item), "2": event.money.toLocaleString("pt-BR") };
      if (event.multiple) return [fill("SoldItemsIncludingItem", vars)];
      const count = event.quantity === 1 ? t("JustOne") : fillQuestLogText(t("Num"), { "4": String(event.quantity) }, names.player);
      return [fill("SoldNumOfItem", { "0": names.player, "1": mapsecName(event.mapsec), "2": names.item(event.item), "3": count })];
    }
  }
}

/** As cenas do Continuar, da mais antiga para a mais recente, com o lugar e os textos. */
export function questLogScenes(state: CampaignState, names: QuestLogNames): { scene: QuestLogScene; place: string; texts: string[] }[] {
  return (state.questLog?.scenes ?? []).map((scene) => ({ scene, place: mapLabel(scene.map), texts: scene.events.flatMap((event) => questLogEventTexts(event, names)) })).filter((entry) => entry.texts.length);
}

/** Task_QuestLogScene_SavedGame: a última tela, onde o jogo foi salvo. */
export function savedGameText(world: World, state: CampaignState, player: string): string {
  return fillQuestLogText(questLogText("SavedGameAtLocation"), { STR_VAR_1: mapsecName(mapsecOf(world, state.map)) }, player);
}
