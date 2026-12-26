import { BELIAL_WAKE, belialFought, belialPassage, belialReturns } from "./belial.js";
import type { TrainerRecords } from "./emerald/tvMix.js";
import type { CampaignState, HallOfFameTeam, Facing, FieldAbilities, Position, ScriptPause, ScriptRun, SceneFrame, SecretBase, Speaker } from "./state.js";
import { battleStartCounters, DIR_VALUES } from "./state.js";
import type { Outbreak } from "../events/rules.js";
import type { EditionId } from "../../domain/games.js";
import type { PokemonInstance, Rng } from "../../domain/pokemon/types.js";
import { cryptoRng, randomCall } from "../../domain/pokemon/rng.js";
import type { BattleDataSource } from "../../domain/battle/data.js";
import type { GameData } from "../gamedata/GameData.js";
import { initRoamer, ROAMER_LEVEL, roamerSpeciesName } from "./roamer.js";
import { savedWeather } from "./weather.js";
import { BERRY_TREE_GFX, berryTreeGfx } from "./emerald/berryTrees.js";
import { bikeOf } from "./emerald/walk.js";
import { pickFromOldMan } from "./emerald/mauvilleMan.js";
import { countStat } from "./emerald/tv.js";
import { frontierBattleEnd } from "./emerald/frontier.js";
import { inBattlePyramid, PYRAMID_FLOOR, pyramidLight } from "./emerald/pyramid.js";
import { cellElevation, isOutdoors, liveCell, type TileOverrides, type World, type WorldMap, type WorldObject } from "./world.js";
import { hasRematches, rematchTrainer, wantsRematch } from "./vsSeeker.js";
import { afterTrainerWin, readyForRematch, rematchTeam } from "./emerald/rematches.js";
import { addCoins, MAX_COINS, newSlotMachine, randomMachineId } from "./slots.js";
import { BAG_ITEM_LIMIT } from "../shop/catalog.js";
import { formatInches, monSize } from "./sizeRecord.js";
import * as tower from "./trainerTower.js";
import { fameCheckerPersonIndex, setFameCheckerPick, unlockFameCheckerFact } from "./fameChecker.js";
import { questLogStoryItem, questLogWorldMapFlag, recordQuestLog } from "./questLog.js";
import { POKEMON_JUMP_SPECIES } from "../minigames/pokemonJump.js";
import { pressingSpeedText } from "../minigames/berryCrush.js";
import { runWonderCardScript, validateSavedWonderCard, wonderNewsRewardInfo, type MysteryGiftHost } from "../mysteryGift/script.js";
import { isLinkRoom, linkRoom, seatFacing, USING } from "./cableClub.js";
import { tradeNamed, type InGameTrade } from "./ingameTrades.js";
import { emeraldCommand, emeraldCommandName, emeraldSpecial, emeraldSpecialName, giveStarter } from "./emerald.js";
import { championRibbons } from "./emerald/champion.js";
import { UNOWN_FORMS, unownFormFromPersonality } from "../../domain/personality.js";

/** O que o interpretador precisa do resto do bot (mochila, equipe, nomes). */
/**
 * O cartão do e-Reader (BattleTowerEReaderTrainer): nome, sexo, a fala de abertura e as de despedida.
 * Os 3 Pokémon vêm da equipe do jogador na hora da batalha.
 */
export interface VisitingTrainer {
  userId: string;
  name: string;
  female: boolean;
  /** Em Hoenn, a classe do cartão (FillEReaderTrainerWithPlayerData), que dá o desenho e o título dele. */
  facilityClass?: string;
  greeting: string;
  /** farewellPlayerWon: o que ele diz quando o jogador vence. */
  won: string;
  /** farewellPlayerLost: o que ele diz quando o jogador perde. */
  lost: string;
}

/** O treinador do e-Reader guardado pelo ValidateEReaderTrainer. */
export function visitingTrainerOf(state: CampaignState): VisitingTrainer | undefined {
  const raw = state.strVars.SLIDEDEX_EREADER;
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as VisitingTrainer;
  } catch {
    return undefined;
  }
}

/** ChooseHalfPartyForBattle: os ids dos 3 Pokémon escolhidos. */
export function halfPartyOf(state: CampaignState): number[] {
  return (state.strVars.SLIDEDEX_HALF_PARTY ?? "").split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0);
}

export interface ScriptHost {
  world: World;
  state: CampaignState;
  playerName: string;
  rivalName: string;
  /** Quem fala pelo desenho da pessoa (engine.ts speakerOf): a cena sem ninguém clicado usa quem andou nela. */
  speakerOf?(gfx: string): Speaker | undefined;
  female: boolean;
  itemName(constant: string): string;
  speciesDex(constant: string): number | undefined;
  speciesName(dex: number): string;
  /** Altura da espécie na Pokédex, em decímetros. */
  speciesHeight?(dex: number): number | undefined;
  addItem(constant: string, quantity: number): Promise<boolean>;
  removeItem(constant: string, quantity: number): Promise<boolean>;
  hasItem(constant: string, quantity: number): Promise<boolean>;
  /** IsPokemonStorageFull: as 14 caixas de 30 do PC estão ocupadas. */
  storageFull?(): Promise<boolean>;
  /** CheckBagHasSpace: a pilha não passa de 999 e há espaço no bolso para um tipo novo. */
  itemSpace?(constant: string, quantity: number): Promise<boolean>;
  /** A mochila inteira (nome do item -> quantidade), para perguntas como "tem alguma Berry?". */
  bagItems?(): Promise<Record<string, number>>;
  giveMon(dex: number, level: number): Promise<number | undefined>;
  /** CreateMon com o ID do jogador, sem ir para a equipe (o cão lendário do InitRoamer). */
  createMon?(dex: number, level: number): PokemonInstance | undefined;
  heal(): Promise<void>;
  /** Kanto vistos e capturados; mew: o Mew capturado; kanto: HasAllKantoMons; all: HasAllMons. */
  /** Contagem de Kanto (seen, caught) e nacional (nationalSeen, nationalCaught), Mew, HasAllKantoMons e HasAllMons. */
  pokedex(): Promise<{ seen: number; caught: number; nationalSeen?: number; nationalCaught?: number; mew?: boolean; kanto?: boolean; all?: boolean; /** HasAllHoennMons: os 200 de Hoenn, sem Jirachi e Deoxys. */ hoenn?: boolean }>;
  /** Números nacionais já vistos (GetSetPokedexFlag FLAG_GET_SEEN). */
  seenSpecies?(): Promise<Set<number>>;
  /** Número nacional do índice interno da Gen 3 (SPECIES_*); os 25 "?" depois do Celebi não têm. */
  speciesByGen3Index?(index: number): number | undefined;
  money(): Promise<number>;
  spendMoney(amount: number): Promise<boolean>;
  /** Equipe na ordem (trocas com NPCs, Day-Care, golpes de campo como o Cut). */
  party(): Promise<PartyMember[]>;
  /** Softboiled e Milk Drink: quem dá perde 1/5 do próprio HP máximo e quem recebe ganha até isso; devolve quem recebeu e quanto. */
  shareHp?(userId: number, targetId: number): Promise<{ name: string; amount: number } | undefined>;
  /** Classe e nome do treinador (buffertrainername, o registro do Match Call). */
  trainerName?(constant: string): Promise<{ className: string; name: string } | undefined>;
  /** As espécies da equipe de um treinador (o que ele conta no Match Call). */
  trainerSpecies?(constant: string): Promise<number[]>;
  /** Os tipos da espécie (IsGrassTypeInParty). */
  speciesTypes?(dex: number): readonly string[];
  /** gLocalTime: os dias desde que o jogo começou e a hora do relógio do quarto. */
  localTime?(): { days: number; hours: number; minutes: number };
  /** Os 16 bits de baixo do OT ID (o número do cartão). */
  trainerId?: number;
  /** Números nacionais já capturados (FLAG_GET_CAUGHT). */
  caughtSpecies?(): Promise<Set<number>>;
  /** A equipe inteira, com tudo de cada Pokémon (a cópia que luta no Battle Frontier). */
  partyPokemon?(): Promise<{ id: number; data: PokemonInstance }[]>;
  /** gSaveBlock2Ptr->playerTrainerId inteiro (o OT ID dos Pokémon alugados na Battle Factory). */
  otId?: number;
  /** CreateBattleTowerMon: o Pokémon inteiro a partir do que o prédio sorteou. */
  towerPokemon?(mon: tower.TowerMon, level: number): PokemonInstance;
  /** HealPlayerParty num Pokémon que não está guardado (o da cópia). */
  healedPokemon?(pokemon: PokemonInstance): PokemonInstance;
  /** gSpeciesInfo, gBattleMoves e gTypeEffectiveness (as contas do Battle Dome). */
  gameData?: BattleDataSource & Partial<Pick<GameData, "machines">>;
  /** O HP, o HP máximo e a habilidade de um Pokémon da cópia (CalculateMonStats e GetMonAbility). */
  fieldMon?(pokemon: PokemonInstance): { hp: number; maxHp: number; ability?: string };
  /** SetSeenMon: marca a espécie como vista na Pokédex. */
  markSeen?(dex: number): Promise<void>;
  /** MoveDeleterForgetMove: o Pokémon esquece o golpe dessa posição. */
  forgetMove?(pokemonId: number, index: number): Promise<void>;
  /** Em que caixa do PC (0 = a primeira) o Pokémon ficou. */
  pcBoxOf?(pokemonId: number): Promise<number | undefined>;
  /** Task_Hof_InitMonData: o time de agora como fica guardado no Hall da Fama. */
  hallOfFameTeam?(): Promise<Omit<HallOfFameTeam, "at">>;
  /** O treinador do e-Reader de Seven Island: outro jogador do SlideDex deste servidor (um por dia). */
  visitingTrainer?(): Promise<VisitingTrainer | undefined>;
  /** As Secret Bases dos outros treinadores deste servidor; undefined fora de um servidor. */
  serverBases?(): Promise<SecretBase[] | undefined>;
  /** Loteria de Lilycove: a equipe e depois o PC, na ordem, sem os ovos. */
  lotteryEntries?(): Promise<{ name: string; otId: number; boxed: boolean }[]>;
  /** Os programas de TV, as notícias e as frases da moda dos outros treinadores deste servidor; undefined fora de um servidor. */
  serverRecords?(): Promise<TrainerRecords[] | undefined>;
  /** Conta no canal de atividade: insígnia nova e entrada no Hall da Fama. */
  activity?(event: { kind: "badge"; badge: number } | { kind: "hall-of-fame"; species: number[]; count: number }): void;
  /** gSaveBlock2Ptr->playTimeHours: horas de jogo (o Trainer Fan Club perde fãs com o tempo). */
  playHours?(): Promise<number>;
  /** GAME_STAT_LINK_BATTLE_WINS: vitórias em batalhas link contra outros jogadores (o placar do treinador). */
  linkBattleWins?(): Promise<number>;
  /** DaisyMassageServices: AdjustFriendship(FRIENDSHIP_EVENT_MASSAGE). */
  massage?(pokemonId: number): Promise<void>;
  /** SetMonData(MON_DATA_*_RIBBON): a fita que ele ganhou. */
  giveRibbon?(pokemonId: number, ribbon: string): Promise<void>;
  /** AnyStorageMonWithMove: algum Pokémon do PC sabe este golpe. */
  storageKnows?(move: string): Promise<boolean>;
  /** O nome do golpe que esta TM ou HM ensina (ItemIdToBattleMoveId). */
  machineMove?(constant: string): string | undefined;
  /** O que a tela do tutor escreve sobre o golpe (gMoveDescriptionPointers). */
  moveText?(constant: string): string | undefined;
  /** Nome do golpe (MOVE_CUT -> "Cut"). */
  moveName?(constant: string): string;
  /** Troca com NPC: o Pokémon da equipe vira o que o NPC dá (mesmo nível, apelido e treinador original dele). */
  /** CreateInGameTradePokemon: o Pokémon da equipe vira o do NPC (mesmo nível, IVs, personalidade e item fixos). */
  tradeMon(pokemonId: number, dex: number, trade: InGameTrade): Promise<void>;
  /** Day-Care da Route 5: o Pokémon sai da equipe, ganha 1 de experiência por passo e volta. */
  daycare?: DaycareHost;
  /** Ovos: a Day-Care de Four Island, o ovo do Togepi e chocar. */
  eggs?: EggHost;
  /** GetMoveRelearnerMoves: os golpes que o Move Maniac de Two Island pode relembrar. */
  relearnableMoves?(pokemonId: number): Promise<string[]>;
  /** Apagou fora de batalha (veneno): perde o dinheiro do FRLG e a equipe é curada. Devolve quanto perdeu. */
  fieldWhiteOut?(): Promise<number>;
  /** Golpes de campo, varas e Itemfinder que o jogador pode usar agora (o menu e o caminho dependem disso). */
  abilities?: FieldAbilities;
  /** Os mapas fechados pela moderação para este jogador (mapa -> o aviso): não entra andando, viajando nem de Fly. */
  closed?: ReadonlyMap<string, string>;
  /** O LCG do jogador (gameRng.ts); sem ele vale o aleatório do sistema. */
  rng?: Rng;
  /** O Surto valendo agora (evento): metade dos encontros do mato desse mapa vira a espécie dele. */
  outbreak?: Outbreak;
  /** Relógio (ms) do tempo da Trainer Tower; sem ele, Date.now. */
  clock?: () => number;
  /** Mystery Gift: o WONDER CARD guardado e o prêmio que o entregador do Centro Pokémon dá. */
  mysteryGift?: MysteryGiftHost;
  log?(message: string): void;
}

/** Pokémon da equipe enquanto o jogador anda (o veneno tira 1 de HP a cada 5 passos). */
export interface FieldMon {
  id: number;
  name: string;
  level: number;
  hp: number;
  poisoned: boolean;
  /** Desmaiou com o veneno nesta caminhada. */
  fainted?: boolean;
}

/** O que a caminhada mudou na equipe: HP pelo veneno e quantas vezes os 128 passos da amizade fecharam. */
export interface FieldParty {
  mons: FieldMon[];
  friendshipTicks: number;
  /** VS Seeker na mochila: a bateria carrega andando. */
  hasVsSeeker?: boolean;
  /** Primeiro da equipe: a habilidade (Stench/Illuminate) e o item (Cleanse Tag) mudam os encontros. */
  lead?: { ability?: string; heldItem?: string | null };
  /** Ovos da equipe (posição e ciclos que faltam): o passo da Day-Care tira um ciclo a cada 256 passos. */
  eggs?: { id: number; index: number; cycles: number }[];
}

export interface PartyMember {
  id: number;
  dex: number;
  level: number;
  /** Apelido ou nome da espécie. */
  name?: string;
  /** Golpes no formato dos dados ("cut", "fly"). */
  moves?: string[];
  fainted?: boolean;
  friendship?: number;
  egg?: boolean;
  /** Veio de troca (o treinador original não é o jogador). */
  traded?: boolean;
  /** GetMonSizeHash (recorde do Magikarp). */
  sizeHash?: number;
  /** O item que ele segura ("enigma-berry"). */
  heldItem?: string | null;
  /** MON_DATA_PERSONALITY (a letra do Unown). */
  personality?: number;
  shiny?: boolean;
  form?: string;
  /** MON_DATA_COOL a MON_DATA_SHEEN e as fitas (RIBBONS do PokéNav), dos Contests de Hoenn. */
  condition?: PokemonInstance["condition"];
  ribbons?: string[];
  /** GetMonEVCount */
  evTotal?: number;
}

export interface DaycareHost {
  deposit(pokemonId: number): Promise<void>;
  /** Como ele ficaria com essa experiência a mais (sem gravar nada): nível novo, níveis ganhos e o gênero. */
  /** otName: MON_DATA_OT_NAME (o GetDaycareMonNicknames põe o do primeiro em gStringVar3). */
  growth(pokemonId: number, experience: number): Promise<{ dex: number; name: string; levels: number; level?: number; gender?: "male" | "female" | "genderless"; otName?: string } | undefined>;
  /** Aplica a experiência (e os golpes aprendidos) e devolve o Pokémon para a equipe; responde a espécie. */
  withdraw(pokemonId: number, experience: number): Promise<number | undefined>;
}

export interface EggHost {
  /** GetDaycareCompatibilityScore dos dois Pokémon (0, 20, 50 ou 70). */
  compatibility(pokemonIds: [number, number]): Promise<number>;
  /** _GiveEggFromDaycare: o ovo dos dois (com os 16 bits da personalidade pendente) entra na equipe. */
  giveDaycareEgg(pokemonIds: [number, number], offspring: number): Promise<void>;
  /** ScriptGiveEgg: um ovo dessa espécie (o Togepi do Water Labyrinth). Devolve se coube. */
  giveEgg(dex: number): Promise<boolean>;
  /** AddHatchedMonToParty: o ovo dessa posição choca aqui. */
  hatch(index: number): Promise<{ id: number; dex: number; name: string } | undefined>;
}

/** MOVE_CUT -> "cut" (nome nos dados de golpes). */
export function moveId(constant: string): string {
  return constant.replace(/^MOVE_/, "").toLowerCase().replace(/_/g, "-");
}

/** Treinador derrotado (o jogo usa uma flag por treinador; aqui o nome vem do id). */
export function trainerFlag(trainer: string): string {
  return "FLAG_" + trainer;
}

export type { InGameTrade } from "./ingameTrades.js";

/** Treinadores do ginásio que contam como derrotados depois do líder (set_gym_trainers). */
const GYM_TRAINERS: Record<string, string[]> = {
  "1": ["TRAINER_CAMPER_LIAM"],
  "2": ["TRAINER_PICNICKER_DIANA", "TRAINER_SWIMMER_MALE_LUIS"],
};


/** Treinador do script do personagem (trainerbattle_*), para a visão e o painel. */
export function scriptTrainer(world: World, label: string): string | undefined {
  return world.scripts.scripts[label]?.find(([op]) => op === "trainerbattle_single" || op === "trainerbattle_double" || op === "trainerbattle_no_intro")?.[1];
}

/** trainerbattle_double: o treinador do script pede dois Pokémon em condição de lutar (GetMonsStateToDoubles). */
export function isDoubleTrainerScript(world: World, label: string): boolean {
  return Boolean(world.scripts.scripts[label]?.some(([op]) => op === "trainerbattle_double"));
}

/** GetMonsStateToDoubles: pelo menos dois Pokémon da equipe em condição de lutar. */
async function canBattleDouble(host: ScriptHost): Promise<boolean> {
  return (await host.party()).filter((member) => !member.fainted).length >= 2;
}

const DIRS: Record<Facing, [number, number]> = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };
const OPPOSITE: Record<Facing, Facing> = { down: "up", up: "down", left: "right", right: "left" };
const DIR_NAMES: Record<string, Facing> = { DIR_SOUTH: "down", DIR_NORTH: "up", DIR_WEST: "left", DIR_EAST: "right" };

const CONSTANTS: Record<string, number> = {
  TRUE: 1,
  FALSE: 0,
  YES: 1,
  NO: 0,
  MALE: 0,
  FEMALE: 1,
  DIR_NONE: 0,
  DIR_SOUTH: 1,
  DIR_NORTH: 2,
  DIR_WEST: 3,
  DIR_EAST: 4,
  SCR_MENU_CANCEL: 127,
  PARTY_SIZE: 6,
  // include/constants/trainer_tower.h
  CHALLENGE_TYPE_SINGLE: tower.CHALLENGE_TYPE_SINGLE,
  CHALLENGE_TYPE_DOUBLE: tower.CHALLENGE_TYPE_DOUBLE,
  CHALLENGE_TYPE_KNOCKOUT: tower.CHALLENGE_TYPE_KNOCKOUT,
  ...Object.fromEntries(Object.entries(tower.TRAINER_TOWER_TEXT).map(([name, id]) => ["TRAINER_TOWER_TEXT_" + name, id])),
  ...Object.fromEntries(Object.entries(tower.TRAINER_TOWER_FUNCS).map(([name, id]) => ["TRAINER_TOWER_FUNC_" + name, id])),
  // Wonder News (Mystery Gift) não existe aqui: o homem da casa de Cerulean sempre "não tem novidades"
  NEWS_REWARD_NONE: 0,
  MAX_COINS: 9999,
  NUM_TRAINER_FAN_CLUB_MEMBERS: 8,
  FANCLUB_MEMBER1: 0,
  // include/constants/species.h: SPECIES_NONE (o pedido da Selphy no Resort Gorgeous volta a ele)
  SPECIES_NONE: 0,
  ITEM_NONE: 0,
  SPECIES_EGG: 412,
  SEAGALLOP_VERMILION_CITY: 0,
};

/** sCapeBrinkCompatibleSpecies: Venusaur, Charizard e Blastoise e o golpe definitivo de cada um. */
const CAPE_BRINK_MOVES: Record<number, string> = { 3: "FRENZY_PLANT", 6: "BLAST_BURN", 9: "HYDRO_CANNON" };

/** MON_DATA_SPECIES_OR_EGG de um ovo (include/constants/species.h). */
const SPECIES_EGG = 412;
const SPECIES_UNOWN = 201;
/** mail_data.c:8: a espécie das cartas e da foto do Game Corner guarda a letra do Unown a partir daqui. */
export const UNOWN_OFFSET = 30000;

/** sCompatibilityMessages (SetDaycareCompatibilityString) pela compatibilidade. */
const DAYCARE_COMPATIBILITY_TEXT: Record<number, string> = {
  70: "Os dois parecem se dar\nmuito bem.",
  50: "Os dois parecem se dar bem.",
  20: "Os dois não parecem gostar\nmuito um do outro.",
  0: "Os dois preferem brincar com outros\nPokémon do que um com o outro.",
};

/** Os multichoice que mudam com a versão (o #if do list_menu dos prêmios). */
const EDITION_CHOICES: Partial<Record<EditionId, Record<string, string[]>>> = {
  leafgreen: { MULTICHOICE_GAME_CORNER_POKEMON_PRIZES: ["Abra (120 fichas)", "Clefairy (750 fichas)", "Pinsir (2.500 fichas)", "Dratini (4.600 fichas)", "Porygon (6.500 fichas)", "Não, obrigado"] },
};
export const editionChoices = (id: string, edition?: EditionId): string[] => (edition && EDITION_CHOICES[edition]?.[id]) ?? MULTICHOICES[id] ?? ["Sim", "Não"];

/** Opções dos multichoice usados até Viridian (data/text/multichoice). */
export const MULTICHOICES: Record<string, string[]> = {
  MULTICHOICE_TRAINER_SCHOOL_WHITEBOARD: ["Sono", "Veneno", "Paralisia", "Queimadura", "Congelado", "Sair"],
  MULTICHOICE_EEVEELUTIONS: ["Eevee", "Flareon", "Jolteon", "Vaporeon", "Sair"],
  MULTICHOICE_BIKE_SHOP: ["Bicycle (₽1.000.000)", "Sair"],
  MULTICHOICE_YES_NO_INFO: ["Sim", "Não", "Informações"],
  MULTICHOICE_YES_NO_INFO_2: ["Sim", "Não", "Informações"],
  MULTICHOICE_DEPT_STORE_ELEVATOR: ["5º andar", "4º andar", "3º andar", "2º andar", "1º andar", "Sair"],
  MULTICHOICE_ROCKET_HIDEOUT_ELEVATOR: ["B1F", "B2F", "B4F", "Sair"],
  MULTICHOICE_CELADON_VENDING_MACHINE: ["Fresh Water (₽200)", "Soda Pop (₽300)", "Lemonade (₽350)", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_FRESH_WATER: ["Fresh Water", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_SODA_POP: ["Soda Pop", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_FRESH_WATER_SODA_POP: ["Fresh Water", "Soda Pop", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_LEMONADE: ["Lemonade", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_FRESH_WATER_LEMONADE: ["Fresh Water", "Lemonade", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_SODA_POP_LEMONADE: ["Soda Pop", "Lemonade", "Sair"],
  MULTICHOICE_THIRSTY_GIRL_FRESH_WATER_SODA_POP_LEMONADE: ["Fresh Water", "Soda Pop", "Lemonade", "Sair"],
  MULTICHOICE_GAME_CORNER_COIN_PURCHASE_COUNTER: ["50 fichas (₽1.000)", "500 fichas (₽10.000)", "Sair"],
  MULTICHOICE_GAME_CORNER_TMPRIZES: ["TM13 (4.000 fichas)", "TM23 (3.500 fichas)", "TM24 (4.000 fichas)", "TM30 (4.500 fichas)", "TM35 (4.000 fichas)", "Não, obrigado"],
  MULTICHOICE_GAME_CORNER_BATTLE_ITEM_PRIZES: ["Smoke Ball (800 fichas)", "Miracle Seed (1.000 fichas)", "Charcoal (1.000 fichas)", "Mystic Water (1.000 fichas)", "Yellow Flute (1.600 fichas)", "Não, obrigado"],
  MULTICHOICE_GAME_CORNER_POKEMON_PRIZES: ["Abra (180 fichas)", "Clefairy (500 fichas)", "Dratini (2.800 fichas)", "Scyther (5.500 fichas)", "Porygon (9.999 fichas)", "Não, obrigado"],
  MULTICHOICE_TRAINER_CARD_ICON_TINT: ["Normal", "Preto", "Rosa", "Sépia"],
  MULTICHOICE_HELIX: ["Helix Fossil", "Sair"],
  MULTICHOICE_DOME: ["Dome Fossil", "Sair"],
  MULTICHOICE_AMBER: ["Old Amber", "Sair"],
  MULTICHOICE_HELIX_AMBER: ["Helix Fossil", "Old Amber", "Sair"],
  MULTICHOICE_DOME_AMBER: ["Dome Fossil", "Old Amber", "Sair"],
  MULTICHOICE_YES_NO: ["Sim", "Não"],
  MULTICHOICE_SEAGALLOP_123: ["One Island", "Two Island", "Three Island", "Sair"],
  MULTICHOICE_SEAGALLOP_V23: ["Vermilion", "Two Island", "Three Island", "Sair"],
  MULTICHOICE_SEAGALLOP_V13: ["Vermilion", "One Island", "Three Island", "Sair"],
  MULTICHOICE_SEAGALLOP_V12: ["Vermilion", "One Island", "Two Island", "Sair"],
  // o porto de Vermilion com os bilhetes (MysticTicket e AuroraTicket) e a volta de Navel Rock e da Birth Island
  MULTICHOICE_SEVII_NAVEL: ["Sevii Islands", "Navel Rock", "Sair"],
  MULTICHOICE_SEVII_BIRTH: ["Sevii Islands", "Birth Island", "Sair"],
  MULTICHOICE_SEVII_NAVEL_BIRTH: ["Sevii Islands", "Navel Rock", "Birth Island", "Sair"],
  MULTICHOICE_SEAGALLOP_VERMILION: ["Vermilion", "Sair"],
  MULTICHOICE_ISLAND_23: ["Two Island", "Three Island", "Sair"],
  MULTICHOICE_ISLAND_13: ["One Island", "Three Island", "Sair"],
  MULTICHOICE_ISLAND_12: ["One Island", "Two Island", "Sair"],
  MULTICHOICE_MUSHROOMS: ["2 TinyMushrooms", "1 Big Mushroom"],
  MULTICHOICE_HOF_EGGS_VICTORIES_QUIT: ["Hall da Fama", "Ovos", "Vitórias", "Sair"],
  MULTICHOICE_EGGS_VICTORIES_QUIT: ["Ovos", "Vitórias", "Sair"],
  MULTICHOICE_HOF_VICTORIES_QUIT: ["Hall da Fama", "Vitórias", "Sair"],
  MULTICHOICE_HOF_EGGS_QUIT: ["Hall da Fama", "Ovos", "Sair"],
  MULTICHOICE_VICTORIES_QUIT: ["Vitórias", "Sair"],
  MULTICHOICE_EGGS_QUIT: ["Ovos", "Sair"],
  MULTICHOICE_HOF_QUIT: ["Hall da Fama", "Sair"],
  MULTICHOICE_LINKED_DIRECT_UNION: ["Jogo em link", "Direct Corner", "Union Room", "Sair"],
  MULTICHOICE_ROOFTOP_B1F: ["Terraço", "B1F", "Sair"],
  MULTICHOICE_TRAINER_TOWER_MODE: ["Simples", "Dupla", "Eliminatória", "Mista", "Sair"],
  MULTICHOICE_TRADE_CENTER_COLOSSEUM: ["Trade Center", "Colosseum", "Sair"],
  MULTICHOICE_TRADE_COLOSSEUM_2: ["Trade Center", "Colosseum", "Sair"],
  MULTICHOICE_TRADE_COLOSSEUM_CRUSH: ["Trade Center", "Colosseum", "Berry Crush", "Sair"],
  MULTICHOICE_SINGLE_DOUBLE_MULTI_INFO_EXIT: ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Informações", "Sair"],
  MULTICHOICE_JOIN_OR_LEAD: ["Entrar no grupo", "Ser o líder", "Sair"],
  MULTICHOICE_POKEJUMP_DODRIO: ["Pokémon Jump", "Dodrio Berry Picking", "Sair"],
};

/** script_menu.c sSeagallopDestStrings e seagallop.c sSeag: nome e chegada de cada porto (mapa, x, y). */
const SEAGALLOP_PORTS: { label: string; map: string; x: number; y: number }[] = [
  { label: "Vermilion City", map: "MAP_VERMILION_CITY", x: 0x17, y: 0x20 },
  { label: "One Island", map: "MAP_ONE_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Two Island", map: "MAP_TWO_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Three Island", map: "MAP_THREE_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Four Island", map: "MAP_FOUR_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Five Island", map: "MAP_FIVE_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Six Island", map: "MAP_SIX_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Seven Island", map: "MAP_SEVEN_ISLAND_HARBOR", x: 8, y: 5 },
  { label: "Cinnabar Island", map: "MAP_CINNABAR_ISLAND", x: 0x15, y: 7 },
  { label: "Navel Rock", map: "MAP_NAVEL_ROCK_HARBOR", x: 8, y: 5 },
  { label: "Birth Island", map: "MAP_BIRTH_ISLAND_HARBOR", x: 8, y: 5 },
];

/** GetSeagallopNumber: o número do barco pela rota. */
function seagallopNumber(origin: number, dest: number): number {
  const either = (...ids: number[]) => ids.includes(origin) || ids.includes(dest);
  const both = (...ids: number[]) => ids.includes(origin) && ids.includes(dest);
  if (either(8)) return 1;
  if (either(0)) return 7;
  if (either(9)) return 10;
  if (either(10)) return 12;
  if (both(1, 2, 3)) return 2;
  if (both(4, 5)) return 3;
  if (both(6, 7)) return 5;
  return 6;
}

/** DrawSeagallopDestinationMenu: página 0 (Vermilion a Four Island, sem o porto de saída) ou 1 (Four/Five a Seven), mais "Mais" e "Sair". */
function seagallopMenu(origin: number, page: number): string[] {
  const options: string[] = [];
  let id = page === 1 ? (origin < 5 ? 5 : 4) : 0;
  const count = page === 1 ? 3 : 4;
  while (options.length < count) {
    if (id !== origin) options.push(SEAGALLOP_PORTS[id]!.label);
    id = id === 7 ? 0 : id + 1;
  }
  return [...options, "Mais", "Sair"];
}

/** GetSelectedSeagallopDestination: a opção escolhida vira o porto (ou SEAGALLOP_MORE / cancelar). */
function seagallopChoice(origin: number, page: number, result: number): number {
  if (result === 127) return 127;
  if (page === 1) {
    if (result === 3) return 254;
    if (result === 4) return 127;
    if (result === 0) return origin > 4 ? 4 : 5;
    if (result === 1) return origin > 5 ? 5 : 6;
    if (result === 2) return origin > 6 ? 6 : 7;
    return 0;
  }
  if (result === 4) return 254;
  if (result === 5) return 127;
  return result >= origin ? result + 1 : result;
}

/** bufferstdstring: gStdStrings (script_menu.c:590), as insígnias e os bolsos da mochila. */
export const STD_STRINGS: Record<string, string> = {
  STDSTRING_BOULDER_BADGE: "Boulder Badge",
  STDSTRING_CASCADE_BADGE: "Cascade Badge",
  STDSTRING_THUNDER_BADGE: "Thunder Badge",
  STDSTRING_RAINBOW_BADGE: "Rainbow Badge",
  STDSTRING_SOUL_BADGE: "Soul Badge",
  STDSTRING_MARSH_BADGE: "Marsh Badge",
  STDSTRING_VOLCANO_BADGE: "Volcano Badge",
  STDSTRING_EARTH_BADGE: "Earth Badge",
  STDSTRING_COINS: "fichas",
  STDSTRING_ITEMS_POCKET: "bolso de Itens",
  STDSTRING_KEY_ITEMS_POCKET: "bolso de Itens-chave",
  STDSTRING_POKEBALLS_POCKET: "bolso de Poké Balls",
  STDSTRING_TM_CASE: "TM Case",
  STDSTRING_BERRY_POUCH: "Berry Pouch",
};

/** sDeoxysCoords (field_specials.c): onde o triângulo da Birth Island aparece a cada toque. */
const DEOXYS_COORDS: [number, number][] = [[15, 12], [11, 14], [15, 8], [19, 14], [12, 11], [18, 11], [15, 14], [11, 14], [19, 14], [15, 15], [15, 10]];
/** sDeoxysStepCaps: quantos passos o jogador pode dar até o próximo toque. */
export const DEOXYS_STEP_CAPS = [4, 8, 8, 8, 4, 4, 4, 6, 3, 3];

/** MoveDeoxysObject: o triângulo (LOCALID_BIRTH_ISLAND_EXTERIOR_ROCK) vai para a posição da vez (SetObjEventTemplateCoords). */
export function moveDeoxysTriangle(host: ScriptHost, num: number): void {
  const object = findObject(host, "LOCALID_BIRTH_ISLAND_EXTERIOR_ROCK");
  const [x, y] = DEOXYS_COORDS[num]!;
  if (!object) return;
  const position = { x, y, facing: templateFacing(object) };
  (host.state.objectPerm[host.state.map] ??= {})[object.id] = position;
  setObjectPosition(host, object, position);
}

/** GetElevatorFloor: o andar (VAR_ELEVATOR_FLOOR) do mapa de onde o jogador entrou no elevador. */
const ELEVATOR_FLOORS: Record<string, number> = {
  MAP_SILPH_CO_1F: 4, MAP_SILPH_CO_2F: 5, MAP_SILPH_CO_3F: 6, MAP_SILPH_CO_4F: 7, MAP_SILPH_CO_5F: 8, MAP_SILPH_CO_6F: 9,
  MAP_SILPH_CO_7F: 10, MAP_SILPH_CO_8F: 11, MAP_SILPH_CO_9F: 12, MAP_SILPH_CO_10F: 13, MAP_SILPH_CO_11F: 14,
  MAP_ROCKET_HIDEOUT_B1F: 3, MAP_ROCKET_HIDEOUT_B2F: 2, MAP_ROCKET_HIDEOUT_B4F: 0,
  MAP_CELADON_CITY_DEPARTMENT_STORE_1F: 4, MAP_CELADON_CITY_DEPARTMENT_STORE_2F: 5, MAP_CELADON_CITY_DEPARTMENT_STORE_3F: 6, MAP_CELADON_CITY_DEPARTMENT_STORE_4F: 7, MAP_CELADON_CITY_DEPARTMENT_STORE_5F: 8,
};

/** InitElevatorFloorSelectMenuPos: a opção do menu em que o cursor começa (o andar atual), de cima para baixo. */
const ELEVATOR_MENU_POS: Record<string, number> = {
  MAP_SILPH_CO_11F: 0, MAP_SILPH_CO_10F: 1, MAP_SILPH_CO_9F: 2, MAP_SILPH_CO_8F: 3, MAP_SILPH_CO_7F: 4, MAP_SILPH_CO_6F: 5,
  MAP_SILPH_CO_5F: 6, MAP_SILPH_CO_4F: 7, MAP_SILPH_CO_3F: 8, MAP_SILPH_CO_2F: 9, MAP_SILPH_CO_1F: 10,
  MAP_ROCKET_HIDEOUT_B1F: 0, MAP_ROCKET_HIDEOUT_B2F: 1, MAP_ROCKET_HIDEOUT_B4F: 2,
  MAP_CELADON_CITY_DEPARTMENT_STORE_5F: 0, MAP_CELADON_CITY_DEPARTMENT_STORE_4F: 1, MAP_CELADON_CITY_DEPARTMENT_STORE_3F: 2, MAP_CELADON_CITY_DEPARTMENT_STORE_2F: 3, MAP_CELADON_CITY_DEPARTMENT_STORE_1F: 4,
};

/** GetSafariZoneFlag: o jogo Safari está rolando (Safari Balls e passos contando). */
export const SAFARI_FLAG = "FLAG_SYS_SAFARI_MODE";

/** GetStarterSpeciesById: VAR_STARTER_MON 0, 1, 2. */
const STARTERS = ["SPECIES_BULBASAUR", "SPECIES_SQUIRTLE", "SPECIES_CHARMANDER"];

/** ListMenu (list_menu.c / script_menu.c): as listas que aparecem até Cerulean. */
const LIST_MENUS: Record<string, string[]> = {
  LISTMENU_BADGES: ["Boulder Badge", "Cascade Badge", "Thunder Badge", "Rainbow Badge", "Soul Badge", "Marsh Badge", "Volcano Badge", "Earth Badge", "Sair"],
  // sListMenuItems[LISTMENU_BERRY_POWDER]: o item e quanto pó ele custa
  LISTMENU_BERRY_POWDER: ["Energy Powder 50", "Energy Root 80", "Heal Powder 50", "Revival Herb 300", "Protein 1000", "Iron 1000", "Carbos 1000", "Calcium 1000", "Zinc 1000", "HP Up 1000", "PP Up 3000", "Sair"],
  LISTMENU_SILPHCO_FLOORS: ["11º andar", "10º andar", "9º andar", "8º andar", "7º andar", "6º andar", "5º andar", "4º andar", "3º andar", "2º andar", "1º andar", "Sair"],
};

export function opposite(facing: Facing): Facing {
  return OPPOSITE[facing];
}

export function step(position: { x: number; y: number }, facing: Facing, distance = 1): { x: number; y: number } {
  const [dx, dy] = DIRS[facing];
  return { x: position.x + dx * distance, y: position.y + dy * distance };
}

export function facingBetween(from: { x: number; y: number }, to: { x: number; y: number }): Facing {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

function templateFacing(object: WorldObject): Facing {
  if (/FACE_UP|_UP$/.test(object.movement)) return "up";
  if (/FACE_LEFT|_LEFT$/.test(object.movement)) return "left";
  if (/FACE_RIGHT|_RIGHT$/.test(object.movement)) return "right";
  return "down";
}

/** Random() % n com o LCG do jogador. */
function random(host: Pick<ScriptHost, "rng">, n: number): number {
  return host.rng ? randomCall(host.rng) % n : Math.floor(Math.random() * n);
}

export function currentMap(host: { world: World; state: CampaignState }): WorldMap {
  const map = host.world.maps[host.state.map];
  if (!map) throw new Error("Mapa desconhecido: " + host.state.map);
  return map;
}

export function hasFlag(state: CampaignState, flag: string): boolean {
  return state.flags.includes(flag);
}

export function setFlag(state: CampaignState, flag: string, on = true): void {
  const has = state.flags.includes(flag);
  if (on && !has) state.flags.push(flag);
  if (!on && has) state.flags = state.flags.filter((entry) => entry !== flag);
}

export function getVar(state: CampaignState, name: string): number | string {
  return state.vars[name] ?? 0;
}

export function objectVisible(state: CampaignState, object: WorldObject): boolean {
  if (state.session.hidden.includes(object.id)) return false;
  if (state.session.shown.includes(object.id)) return true;
  return !(object.flag && hasFlag(state, object.flag));
}

export function objectPosition(state: CampaignState, object: WorldObject): Position {
  return state.session.objects[object.id] ?? state.objectPerm[state.map]?.[object.id] ?? { x: object.x, y: object.y, facing: templateFacing(object) };
}

export function objectGfx(state: CampaignState, object: WorldObject): string {
  if (object.gfx === BERRY_TREE_GFX) return berryTreeGfx(state, object);
  const dynamic = /^OBJ_EVENT_GFX_VAR_(\w+)$/.exec(object.gfx) ?? /^VAR_(\w+)$/.exec(object.gfx);
  if (dynamic) return String(state.vars["VAR_OBJ_GFX_ID_" + dynamic[1]] || "OBJ_EVENT_GFX_OLD_MAN_1");
  return object.gfx;
}

export interface SceneObject extends Position {
  id: string;
  gfx: string;
}

export function sceneObjects(world: World, state: CampaignState): SceneObject[] {
  const map = world.maps[state.map];
  if (!map) return [];
  return [
    ...map.objects.filter((object) => objectVisible(state, object)).map((object) => ({ id: object.id, gfx: objectGfx(state, object), ...objectPosition(state, object) })),
    ...Object.entries(state.session.audience ?? {}).map(([id, person]) => ({ id: "audience-" + id, ...person })),
  ];
}

/** SetDeoxysRockPalette (Emerald): a pedra da Birth Island muda de cor a cada toque certo. */
function deoxysRock(state: CampaignState, objects: SceneObject[]): SceneObject[] {
  if (!state.region || state.map !== "MAP_BIRTH_ISLAND_EXTERIOR") return objects;
  return objects.map((object) => (object.gfx === "OBJ_EVENT_GFX_DEOXYS_TRIANGLE" ? { ...object, gfx: object.gfx + "@" + (Number(getVar(state, "VAR_DEOXYS_ROCK_LEVEL")) || 0) } : object));
}

/** \n e \l quebram linha na caixa do jogo, \p troca de caixa. */
export function formatText(host: Pick<ScriptHost, "playerName" | "rivalName" | "state">, raw: string): string {
  return raw
    .replace(/\{PLAYER\}/g, host.playerName)
    .replace(/\{RIVAL\}/g, host.rivalName)
    .replace(/\{(STR_VAR_\d)\}/g, (_, name: string) => host.state.strVars[name] ?? "")
    .replace(/\{PKMN\}/g, "Pokémon")
    .replace(/\{POKEBLOCK\}/g, "Pokéblock")
    .replace(/\{(LEFT|UP|RIGHT|DOWN)_ARROW\}/g, (_, side: "LEFT" | "UP" | "RIGHT" | "DOWN") => ({ LEFT: "←", UP: "↑", RIGHT: "→", DOWN: "↓" })[side])
    // os códigos de controle do charmap, também os com argumento em hexadecimal ({PAUSE 0x60} da Route 23)
    .replace(/\{[A-Z_][A-Z_0-9]*(?: [A-Za-z0-9_ ]*)?\}/g, "")
    .replace(/\\p/g, "\n")
    .replace(/\\[nl]/g, " ")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

/** sDefaultProfileWords: I AM / A / POKéMON / FRIEND. */
export const DEFAULT_PROFILE: [string, string, string, string] = ["EU SOU", "UM", "AMIGO", "POKéMON"];
/** sECPhrase_MysteryEventIsExciting: o perfil que a moça do Centro Pokémon "já ouviu antes". */
const MYSTERY_EVENT_PHRASES = [["MYSTERY", "EVENT", "IS", "EXCITING"], ["EVENTO", "MISTERIOSO", "É", "EMOCIONANTE"]];

export function profileOf(state: CampaignState): [string, string, string, string] {
  return state.profile ?? DEFAULT_PROFILE;
}

/** Uma palavra do perfil: sem espaços sobrando e no máximo 12 letras, como as do Easy Chat. */
export function profileWord(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 12);
}

/**
 * Saída da tela do Easy Chat (Task_EasyChatScreen, estado 3): FLAG_SYS_SET_TRAINER_CARD_PROFILE sempre; confirmando,
 * VAR_RESULT diz se o perfil mudou (HasECMessageChanged) e as palavras ficam salvas; desistindo, VAR_RESULT = 0.
 * CompareProfileResponseWithPassphrase: VAR_0x8004 = 0 só se o perfil for a frase do Mystery Event.
 */
export function submitEasyChat(state: CampaignState, words: string[] | undefined): void {
  if (!state.flags.includes("FLAG_SYS_SET_TRAINER_CARD_PROFILE")) state.flags.push("FLAG_SYS_SET_TRAINER_CARD_PROFILE");
  const before = profileOf(state);
  const next = words?.map(profileWord);
  if (next && next.length === 4 && next.some(Boolean)) {
    state.vars.VAR_RESULT = next.some((word, index) => word !== before[index]) ? 1 : 0;
    state.profile = next as [string, string, string, string];
  } else state.vars.VAR_RESULT = 0;
  const current = profileOf(state).map((word) => word.toUpperCase());
  state.vars.VAR_0x8004 = MYSTERY_EVENT_PHRASES.some((phrase) => phrase.every((word, index) => current[index] === word)) ? 0 : 1;
}

/** gSaveBlock1Ptr->berryPowder (MAX_BERRY_POWDER 99999). */
export const BERRY_POWDER_VAR = "SLIDEDEX_BERRY_POWDER";
export const MAX_BERRY_POWDER = 99999;

export function berryPowderOf(state: CampaignState): number {
  return Number(state.vars[BERRY_POWDER_VAR] ?? 0);
}

/** GiveBerryPowder: soma até MAX_BERRY_POWDER. */
export function giveBerryPowder(state: CampaignState, amount: number): void {
  state.vars[BERRY_POWDER_VAR] = Math.min(MAX_BERRY_POWDER, berryPowderOf(state) + Math.max(0, Math.trunc(amount)));
}

/** IsSpeciesAllowedInPokemonJump (sPokeJumpMons). */
function isPokemonJumpSpecies(host: ScriptHost, dex: number): boolean {
  return Object.keys(POKEMON_JUMP_SPECIES).some((name) => host.speciesDex("SPECIES_" + name.toUpperCase().replace(/-/g, "_")) === dex);
}

const CYCLING_ROAD = new Set(["MAP_ROUTE16", "MAP_ROUTE17", "MAP_ROUTE18"]);

/** De Bicycle: fora de casa e de cavernas, num mapa que deixa pedalar, sem estar surfando. Na Cycling Road (FLAG_SYS_ON_CYCLING_ROAD, ForcePlayerOntoBike) é sempre de bicicleta. */
export function biking(map: WorldMap, state: CampaignState): boolean {
  if (state.region) return Boolean(bikeOf(map, state));
  if (hasFlag(state, "FLAG_SYS_ON_CYCLING_ROAD") && !state.surfing && CYCLING_ROAD.has(map.id)) return true;
  return hasFlag(state, "FLAG_GOT_BICYCLE") && !state.surfing && map.allowCycling !== false && map.type !== "MAP_TYPE_INDOOR" && map.type !== "MAP_TYPE_UNDERGROUND" && (isOutdoors(map) || map.type === "MAP_TYPE_NONE");
}

/** FLAG_SYS_WHITE_FLUTE_ACTIVE e FLAG_SYS_BLACK_FLUTE_ACTIVE (FieldUseFunc_BlackWhiteFlute): valem até trocar de mapa. */
export const WHITE_FLUTE_FLAG = "FLAG_SYS_WHITE_FLUTE_ACTIVE";
export const BLACK_FLUTE_FLAG = "FLAG_SYS_BLACK_FLUTE_ACTIVE";

/** GetFluteEncounterRateModType: 1 com a White Flute, 2 com a Black Flute. */
export function fluteMod(state: Pick<CampaignState, "flags">): 0 | 1 | 2 {
  if (state.flags.includes(WHITE_FLUTE_FLAG)) return 1;
  if (state.flags.includes(BLACK_FLUTE_FLAG)) return 2;
  return 0;
}

/**
 * DoWildEncounterRateTest sem o dado: taxa × 16, Bicycle 80%, o acúmulo (encounterRateBuff × 16 / 200), as flautas
 * (+50% ou metade), a Cleanse Tag (2/3) e, sem ignoreAbility, Stench (metade) e Illuminate (dobro); no máximo 1600.
 */
export function wildEncounterRate(baseRate: number, state: Pick<CampaignState, "flags">, mods: { buff: number; biking?: boolean; cleanseTag?: boolean; ability?: 0 | 1 | 2 }): number {
  let rate = baseRate * 16;
  if (mods.biking) rate = Math.floor((rate * 80) / 100);
  rate += Math.floor((mods.buff * 16) / 200);
  const flute = fluteMod(state);
  if (flute === 1) rate += Math.floor(rate / 2);
  else if (flute === 2) rate = Math.floor(rate / 2);
  if (mods.cleanseTag) rate = Math.floor((rate * 2) / 3);
  if (mods.ability === 1) rate = Math.floor(rate / 2);
  else if (mods.ability === 2) rate *= 2;
  return Math.min(1600, rate);
}

/**
 * RockSmashWildEncounter: DoWildEncounterRateTest(taxa, ignoreAbility TRUE), sem Stench nem Illuminate mas com o resto
 * (Bicycle, acúmulo, flautas, Cleanse Tag do primeiro da equipe), e TryGenerateWildMon com os espaços 60/30/5/4/1 e
 * WILD_CHECK_REPEL: com Repel, o mais fraco que o primeiro da equipe com HP (e que não é ovo) não aparece.
 */
export function rockSmashRoll(map: WorldMap, state: CampaignState, party: readonly Pick<PartyMember, "level" | "egg" | "fainted" | "heldItem">[], random: (n: number) => number): { species: string; level: number } | null {
  const table = map.encounters?.rockSmash;
  if (!table) return null;
  const rate = wildEncounterRate(table.rate, state, { buff: state.encounter?.buff ?? 0, biking: biking(map, state), cleanseTag: party[0]?.heldItem === "cleanse-tag" });
  if (random(1600) >= rate) return null;
  const roll = random(100);
  const slot = table.mons[[60, 90, 95, 99, 100].findIndex((limit) => roll < limit)] ?? table.mons[0]!;
  const level = slot.min + random(slot.max - slot.min + 1);
  const lead = party.find((member) => !member.egg && !member.fainted);
  if (Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0) > 0 && lead && level < lead.level) return null;
  return { species: slot.species, level };
}

/** Na caverna escura, só dá para ver (e escolher) o que está até essa distância do jogador, em blocos (andando, sem diagonal). */
export const DARK_SIGHT = 2;

/** A arvorezinha do Cut e a pedra do Rock Smash têm um nome no FireRed e outro no Emerald. */
export const isCutTree = (gfx: string) => gfx === "OBJ_EVENT_GFX_CUT_TREE" || gfx === "OBJ_EVENT_GFX_CUTTABLE_TREE";
export const isSmashRock = (gfx: string) => gfx === "OBJ_EVENT_GFX_ROCK_SMASH_ROCK" || gfx === "OBJ_EVENT_GFX_BREAKABLE_ROCK";

/** A flag da caverna iluminada em cada jogo. */
export const flashFlag = (state: Pick<CampaignState, "region">) => (state.region ? "FLAG_SYS_USE_FLASH" : "FLAG_SYS_FLASH_ACTIVE");

/** Caverna que precisa de Flash e o Flash ainda não foi usado. */
export function isDark(map: WorldMap, state: CampaignState): boolean {
  return Boolean(map.requiresFlash) && !hasFlag(state, flashFlag(state));
}

/** Até onde se enxerga no escuro, em pixels a partir do meio do bloco do jogador; undefined onde não é escuro. */
export function lightReach(map: WorldMap, state: CampaignState): number | undefined {
  const light = pyramidLight(state);
  if (light !== undefined) return light + 4;
  return isDark(map, state) ? DARK_SIGHT * 16 : undefined;
}

export const inLight = (reach: number, a: { x: number; y: number }, b: { x: number; y: number }): boolean => Math.hypot(a.x - b.x, a.y - b.y) * 16 <= reach;

/** Como o jogador aparece: debaixo d'água (PLAYER_AVATAR_FLAG_UNDERWATER), surfando, de Bicycle ou a pé. */
export function avatarAt(map: WorldMap | undefined, state: CampaignState): SceneFrame["avatar"] {
  if (map?.type === "MAP_TYPE_UNDERWATER") return "dive";
  return state.surfing ? "surf" : map && biking(map, state) ? (state.region && state.bike === "acro" ? "acro-bike" : "bike") : undefined;
}

export function snapshot(host: { world: World; state: CampaignState; localTime?: ScriptHost["localTime"] }, textValue: string): SceneFrame {
  const { state } = host;
  const { monPic, tiles, boxes, playerHidden } = state.session;
  const map = host.world.maps[state.map];
  const avatar = avatarAt(map, state);
  const weather = savedWeather(host.world, state, host.localTime?.().days ?? 0);
  const light = pyramidLight(state);
  return {
    text: textValue,
    map: state.map,
    player: { x: state.player.x, y: state.player.y, facing: state.player.facing, ...(host.world.region === "hoenn" ? { elevation: state.player.elevation } : {}) },
    objects: deoxysRock(state, sceneObjects(host.world, state)),
    ...(monPic ? { monPic } : {}),
    ...(playerHidden ? { playerHidden } : {}),
    ...(boxes && (boxes.money !== undefined || boxes.coins !== undefined || boxes.powder !== undefined || boxes.floor !== undefined || boxes.battlePoints !== undefined) ? { boxes: { ...boxes } } : {}),
    ...(tiles && Object.keys(tiles).length ? { tiles: { ...tiles } } : {}),
    ...(avatar ? { avatar } : {}),
    ...(weather ? { weather } : {}),
    ...(map && isDark(map, state) ? { dark: true } : {}),
    ...(light !== undefined ? { light } : {}),
  };
}

/**
 * Versão de Switch do FireRed: depois do Hall da Fama, a MysticTicket e a AuroraTicket aparecem sozinhas na mochila
 * (no GBA só vinham por Mystery Gift) e o Seagallop de Vermilion passa a ir a Navel Rock e à Birth Island.
 */
export async function giveEventTickets(host: ScriptHost): Promise<boolean> {
  const { state } = host;
  if (!state.flags.includes("FLAG_SYS_GAME_CLEAR") || state.flags.includes(EVENT_TICKETS_FLAG) || state.script) return false;
  await host.addItem("ITEM_MYSTIC_TICKET", 1);
  await host.addItem("ITEM_AURORA_TICKET", 1);
  for (const flag of ["FLAG_ENABLE_SHIP_NAVEL_ROCK", "FLAG_ENABLE_SHIP_BIRTH_ISLAND", EVENT_TICKETS_FLAG]) setFlag(state, flag);
  pushText(host, "A MysticTicket e a AuroraTicket foram guardadas no bolso de Itens-chave!");
  pushText(host, "Mostre os bilhetes ao marinheiro do Seagallop no porto de Vermilion City.");
  return true;
}

const EVENT_TICKETS_FLAG = "FLAG_SLIDEDEX_EVENT_TICKETS";

/**
 * Falas do rival sem "RIVAL:" no texto (ele vira para você no laboratório e fala do Town Map) e as do Oak nas Poké Balls
 * da mesa: o nome do texto no jogo diz quem fala, mesmo com outra pessoa clicada.
 */
/** Cenas com duas pessoas andando (ninguém é adivinhado): quem diz cada fala, pelo texto do jogo. */
const LABEL_SPEAKERS: Record<string, string> = {
  TwoIsland_JoyfulGameCorner_Text_IsThisOnlyThreeIsland: "OBJ_EVENT_GFX_BIKER",
  TwoIsland_JoyfulGameCorner_Text_ThisIsTwoIslandMoveIt: "OBJ_EVENT_GFX_BALDING_MAN",
  TwoIsland_JoyfulGameCorner_Text_TheseIslandsAreConfusing: "OBJ_EVENT_GFX_BIKER",
  TwoIsland_JoyfulGameCorner_Text_PunkScuffedUpMyFloor: "OBJ_EVENT_GFX_BALDING_MAN",
};

function labelSpeaker(host: ScriptHost, label: string): Speaker | undefined {
  if (LABEL_SPEAKERS[label]) return host.speakerOf?.(LABEL_SPEAKERS[label]);
  if (/_Text_Rival(?!Defeat|Victory)[A-Z]/.test(label) || label === "PokemonLeague_ChampionsRoom_Text_PostBattle") return host.speakerOf?.("OBJ_EVENT_GFX_BLUE");
  if (/^PalletTown_ProfessorOaksLab_Text_Oak(Choosing|ThisMonIsEnergetic)/.test(label)) return host.speakerOf?.("OBJ_EVENT_GFX_PROF_OAK");
  return undefined;
}

function pushText(host: ScriptHost, raw: string, override?: Speaker): void {
  const formatted = formatText(host, raw);
  const run = host.state.script;
  // cena com várias pessoas: quem se mexeu sozinho logo antes da fala é quem fala (o "virar para falar" do jogo)
  if (run?.moved?.length === 1 && (run.mover === null || run.mover === undefined)) {
    const guessed = host.speakerOf?.(run.moved[0]!.gfx);
    if (guessed) run.speaker = guessed;
  }
  if (run) delete run.moved;
  const speaker = override ?? run?.speaker;
  if (formatted) host.state.frames.push({ ...snapshot(host, formatted), ...(speaker ? { speaker } : {}) });
}

function textOf(host: ScriptHost, label: string): string {
  // a fala do treinador da Trainer Tower montada pelo ttower_getspeech
  if (label === "gStringVar4") return host.state.strVars.gStringVar4 ?? "";
  return host.world.texts[label] ?? "";
}

function value(host: ScriptHost, token: string | undefined): number | string {
  if (token === undefined) return 0;
  const trimmed = token.trim();
  if (/[-+*/()<>|&]/.test(trimmed) && !/^-?\d+$/.test(trimmed)) {
    const result = evaluate(trimmed, (name) => value(host, name));
    if (result !== undefined) return result;
  }
  if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
  if (/^0x[0-9a-f]+$/i.test(trimmed)) return parseInt(trimmed, 16);
  if (trimmed in CONSTANTS) return CONSTANTS[trimmed]!;
  const constant = host.world.scripts.constants?.[trimmed];
  if (constant !== undefined) return constant;
  if (trimmed.startsWith("VAR_") || trimmed in host.state.vars) return getVar(host.state, trimmed);
  if (trimmed.startsWith("SPECIES_")) return host.speciesDex(trimmed) ?? trimmed;
  return trimmed;
}

/** Expressões dos argumentos (`(MAX_COINS + 1) - 500`, `(TRUE << 1)`): + - * / << >> | & e parênteses. */
function evaluate(expression: string, resolve: (name: string) => number | string): number | undefined {
  const tokens = expression.match(/<<|>>|0x[0-9a-f]+|\d+|\w+|[-+*/()|&]/gi);
  if (!tokens || tokens.join("").length !== expression.replace(/\s+/g, "").length) return undefined;
  let index = 0;
  const atom = (): number | undefined => {
    const token = tokens[index++];
    if (token === undefined) return undefined;
    if (token === "(") {
      const inner = binary(0);
      return tokens[index++] === ")" ? inner : undefined;
    }
    if (token === "-") {
      const inner = atom();
      return inner === undefined ? undefined : -inner;
    }
    const resolved = /^(0x[0-9a-f]+|\d+)$/i.test(token) ? Number(token) : resolve(token);
    return typeof resolved === "number" ? resolved : undefined;
  };
  const PRECEDENCE: Record<string, number> = { "|": 1, "&": 2, "<<": 3, ">>": 3, "+": 4, "-": 4, "*": 5, "/": 5 };
  const binary = (min: number): number | undefined => {
    let left = atom();
    while (left !== undefined) {
      const op = tokens[index];
      const level = op === undefined ? undefined : PRECEDENCE[op];
      if (level === undefined || level < min) break;
      index++;
      const right = binary(level + 1);
      if (right === undefined) return undefined;
      left = op === "|" ? left | right : op === "&" ? left & right : op === "<<" ? left << right : op === ">>" ? left >> right : op === "+" ? left + right : op === "-" ? left - right : op === "*" ? left * right : Math.trunc(left / right);
    }
    return left;
  };
  const result = binary(0);
  return index === tokens.length ? result : undefined;
}

/** Item de um argumento: a constante ou a variável que guarda uma (setvar VAR_TEMP_1, ITEM_TM13 e depois giveitem VAR_TEMP_1). */
function itemArg(host: ScriptHost, token: string): string {
  // .set REWARD_ITEM, VAR_0x8008 (CeruleanCity_House4): o apelido da variável também guarda o item
  return token.startsWith("VAR_") || token in host.state.vars ? String(getVar(host.state, token)) : token;
}

function compare(op: string, left: number | string, right: number | string): boolean {
  if (typeof left === "string" || typeof right === "string") {
    if (op === "eq") return String(left) === String(right);
    if (op === "ne") return String(left) !== String(right);
    return false;
  }
  switch (op) {
    case "eq":
      return left === right;
    case "ne":
      return left !== right;
    case "lt":
      return left < right;
    case "le":
      return left <= right;
    case "gt":
      return left > right;
    case "ge":
      return left >= right;
  }
  return false;
}

function findObject(host: ScriptHost, token: string): WorldObject | undefined {
  const id = token.startsWith("VAR_") ? String(getVar(host.state, token)) : token;
  return currentMap(host).objects.find((object) => object.id === id);
}

function setObjectPosition(host: ScriptHost, object: WorldObject, position: Position): void {
  host.state.session.objects[object.id] = position;
}

/** SetUpTrainerMovement: o treinador fica parado olhando para o lado em que está (GetTrainerFacingDirectionMovementType) até sair do mapa. */
export function fixTrainerFacing(state: CampaignState, objectId: string): void {
  const fixed = (state.session.facing ??= []);
  if (!fixed.includes(objectId)) fixed.push(objectId);
}

/**
 * EventScript_TryDoNormalTrainerBattle: lock e faceplayer no treinador com quem falou; se a batalha vai começar,
 * SetUpTrainerMovement. Só quando quem falou é mesmo esse treinador (uma cena com trainerbattle não vira ninguém).
 */
function trainerFacesPlayer(host: ScriptHost, trainer: string, battle: boolean): void {
  const object = findObject(host, "VAR_LAST_TALKED");
  if (!object || scriptTrainer(host.world, object.script) !== trainer) return;
  const position = objectPosition(host.state, object);
  setObjectPosition(host, object, { ...position, facing: facingBetween(position, host.state.player) });
  if (battle) fixTrainerFacing(host.state, object.id);
}

/**
 * TrySpawnObjectEvents: quando a câmera anda, quem foi tirado com removeobject e teve a flag limpa depois volta para o
 * lugar dele (o do template, com setobjectxyperm), se estiver perto da tela. É assim que o Prof. Oak aparece atrás da
 * mesa do laboratório enquanto o jogador anda até ela.
 */
export function respawnInView(host: { world: World; state: CampaignState }): void {
  const { state } = host;
  const removed = state.session.removed;
  if (!removed?.length) return;
  const { x, y } = state.player;
  for (const object of currentMap(host).objects) {
    if (!removed.includes(object.id) || !object.flag || hasFlag(state, object.flag)) continue;
    const at = state.objectPerm[state.map]?.[object.id] ?? object;
    if (at.x < x - 9 || at.x > x + 10 || at.y < y - 7 || at.y > y + 9) continue;
    state.session.removed = state.session.removed!.filter((id) => id !== object.id);
    state.session.hidden = state.session.hidden.filter((id) => id !== object.id);
    delete state.session.objects[object.id];
  }
  if (!state.session.removed?.length) delete state.session.removed;
}

/** Guarda o caminho que a pessoa andou na cena (os 12 últimos), para o site mostrar ela andando por ele. */
export function recordMove(state: CampaignState, id: string, path: { x: number; y: number }[], facing: Facing): void {
  if (path.length < 2) return;
  const moves = state.session.moves ?? [];
  const n = (moves.at(-1)?.n ?? 0) + 1;
  state.session.moves = [...moves, { n, map: state.map, id, path: path.map((point) => [point.x, point.y] as [number, number]), facing }].slice(-12);
}

const MOVE_STEP = /^(?:walk|walk_slow|walk_fast|walk_faster|walk_fastest|run|slide|player_run|jump)_(up|down|left|right)$/;
const JUMP_2 = /^jump_2_(up|down|left|right)$/;
const FACE = /^(?:face|walk_in_place|walk_in_place_slow|walk_in_place_fast|walk_in_place_faster)_(up|down|left|right)$/;

/** A divisa que o jogador atravessa numa cena do Emerald (o barco do Sr. Briney): o mapa vizinho, onde chega nele e o próximo passo. */
interface Crossing {
  map: string;
  x: number;
  y: number;
  facing: Facing;
  next: number;
}

/** GetPostCameraMoveMapBorderId e SetPositionFromConnection: o passo que sai do mapa por uma conexão dele. */
function crossing(host: ScriptHost, map: WorldMap, x: number, y: number, facing: Facing): Omit<Crossing, "next"> | undefined {
  if (x >= 0 && y >= 0 && x < map.width && y < map.height) return undefined;
  for (const connection of map.connections) {
    const target = host.world.maps[connection.map];
    if (!target || connection.direction !== facing) continue;
    const vertical = facing === "up" || facing === "down";
    const nx = vertical ? x - connection.offset : facing === "left" ? target.width - 1 : 0;
    const ny = vertical ? (facing === "up" ? target.height - 1 : 0) : y - connection.offset;
    if (nx >= 0 && ny >= 0 && nx < target.width && ny < target.height) return { map: connection.map, x: nx, y: ny, facing };
  }
  return undefined;
}

function applyMovement(host: ScriptHost, who: string, label: string, start = 0): Crossing | undefined {
  const steps = host.world.scripts.scripts[label] ?? [];
  const player = who === "LOCALID_PLAYER" || who === "OBJ_EVENT_ID_PLAYER";
  const object = player ? undefined : findObject(host, who);
  if (!player && !object) return undefined;
  let position: Position = player ? { ...host.state.player } : objectPosition(host.state, object!);
  const path = [{ x: position.x, y: position.y }];
  const map = currentMap(host);
  const elevationAt = (x: number, y: number) => {
    const cell = liveCell(map, host.state.session.tiles, x, y);
    return cell === undefined ? undefined : cellElevation(cell);
  };
  let elevation = host.state.player.elevation;
  let left: Crossing | undefined;
  for (let index = start; index < steps.length; index++) {
    const command = steps[index]![0];
    if (!command || command === "step_end") break;
    const move = MOVE_STEP.exec(command);
    const jump = JUMP_2.exec(command);
    const face = FACE.exec(command);
    if (move || jump) {
      const facing = (move ?? jump)![1] as Facing;
      const from = position;
      position = { ...step(position, facing, jump ? 2 : 1), facing };
      const border = player && host.state.region ? crossing(host, map, position.x, position.y, facing) : undefined;
      if (border) {
        left = { ...border, next: index + 1 };
        position = from;
        break;
      }
      path.push({ x: position.x, y: position.y });
      // ObjectEventUpdateElevation: o jogador fica na altura do bloco onde chegou (o bloco 15, ponte, não muda nada)
      const before = elevationAt(from.x, from.y);
      const after = elevationAt(position.x, position.y);
      if (player && after !== undefined && after !== 15 && before !== 15) elevation = after;
    } else if (face) position = { ...position, facing: face[1] as Facing };
    else if (command === "face_player" && !player) position = { ...position, facing: facingBetween(position, host.state.player) };
    else if (command === "face_away_player" && !player) position = { ...position, facing: opposite(facingBetween(position, host.state.player)) };
    else if (command === "face_original_direction" && object) position = { ...position, facing: (host.state.objectPerm[host.state.map]?.[object.id] ?? { facing: templateFacing(object) }).facing };
  }
  if (player) {
    host.state.player = { ...host.state.player, ...position, elevation };
    if (path.length > 1) respawnInView(host);
  } else {
    setObjectPosition(host, object!, position);
    recordMove(host.state, object!.id, path, position.facing);
    guessSpeaker(host, object!);
  }
  return left;
}

/**
 * A cena que começa sozinha (ao entrar no mapa ou pisar num bloco) não tem quem foi clicado: as falas sem "Nome:" são
 * de quem andou ou virou na cena, se foi uma pessoa só (o atendente do Poké Mart de Viridian que chama você). Com duas
 * pessoas diferentes andando, ninguém é adivinhado.
 */
function guessSpeaker(host: ScriptHost, object: WorldObject): void {
  const run = host.state.script;
  if (!run) return;
  run.moved = [...(run.moved ?? []).filter((entry) => entry.id !== object.id), { id: object.id, gfx: objectGfx(host.state, object) }];
  if (run.mover === null || (run.speaker && run.mover === undefined)) return;
  if (run.mover !== undefined && run.mover !== object.id) {
    run.mover = null;
    delete run.speaker;
    return;
  }
  run.mover = object.id;
  const speaker = host.speakerOf?.(objectGfx(host.state, object));
  if (speaker) run.speaker = speaker;
  else delete run.speaker;
}

function pause(host: ScriptHost, run: ScriptRun, value: ScriptPause): "pause" {
  // CreateBattleStartTask (Task_BattleStart): as batalhas do campo zeram os contadores do encontro; a Trainer Tower e o
  // e-Reader vão direto para o CB2_InitBattle, e a do Steven também (DoSpecialTrainerBattle)
  if (value.kind === "wild" || (value.kind === "battle" && !value.tower && !value.ereader && !value.partner)) battleStartCounters(host.state);
  run.pause = value;
  return "pause";
}

/** Mapa trocado no meio do script (warp): os scripts de entrada do novo mapa rodam depois. */
export interface MapEntry {
  /** connection: entrou andando pela divisa (LoadMapFromCameraTransition); senão é warp. */
  enterMap(host: ScriptHost, map: string, x: number, y: number, facing: Facing, connection?: boolean): Promise<void>;
}

export type Outcome = "next" | "pause" | "end";

async function execute(host: ScriptHost, run: ScriptRun, entry: MapEntry, collectText: boolean): Promise<"done" | "paused"> {
  const { scripts, next } = host.world.scripts;
  for (let guard = 0; guard < 20_000; guard++) {
    const top = run.stack.at(-1);
    if (!top) return "done";
    const commands = scripts[top.label];
    if (!commands) {
      host.log?.("Script sem definição: " + top.label);
      run.stack.pop();
      continue;
    }
    if (top.pc >= commands.length) {
      const following = next[top.label];
      if (following) {
        top.label = following;
        top.pc = 0;
      } else run.stack.pop();
      continue;
    }
    const [op = "", ...args] = commands[top.pc]!;
    top.pc++;
    const outcome = await command(host, run, entry, op, args, collectText);
    if (outcome === "pause") return "paused";
    if (outcome === "end") {
      run.stack = [];
      return "done";
    }
  }
  host.log?.("Script parado por excesso de passos");
  return "done";
}

/** Saída MAP_DYNAMIC: vai para o gSaveBlock1Ptr->dynamicWarp (a porta do andar escolhido no elevador). */
export async function dynamicWarp(host: ScriptHost, entry: MapEntry): Promise<boolean> {
  const target = host.state.dynamicWarp;
  const map = target && host.world.maps[target.map];
  if (!target || !map) return false;
  const warp = target.warp !== undefined ? map.warps[target.warp] : undefined;
  const x = warp?.x ?? target.x ?? 0;
  const y = warp?.y ?? target.y ?? 0;
  await entry.enterMap(host, target.map, x, y, host.state.player.facing);
  return true;
}

const BIKES: Record<string, CampaignState["bike"]> = { ITEM_MACH_BIKE: "mach", ITEM_ACRO_BIKE: "acro" };

async function giveItem(host: ScriptHost, constant: string, quantity: number): Promise<boolean> {
  const ok = await host.addItem(constant, quantity);
  host.state.vars.VAR_RESULT = ok ? 1 : 0;
  // ScrCmd_additem: TrySetObtainedItemQuestLogEvent
  questLogStoryItem(host.world, host.state, constant);
  if (ok && BIKES[constant]) host.state.bike = BIKES[constant];
  return ok;
}

/** O que o emerald.ts usa do interpretador. */
export { pause as pauseScript, pushText as pushScriptText, textOf as scriptText, value as scriptValue };

/** ScrCmd_setobjectxy: muda o objeto (ou o jogador) de lugar sem virar. */
export function setObjectAt(host: ScriptHost, who: string, x: number, y: number): void {
  if (who === "LOCALID_PLAYER") {
    Object.assign(host.state.player, { x, y });
    return;
  }
  const object = findObject(host, who);
  if (object) setObjectPosition(host, object, { ...objectPosition(host.state, object), x, y });
}

async function command(host: ScriptHost, run: ScriptRun, entry: MapEntry, name: string, args: string[], collectText: boolean): Promise<Outcome> {
  const { state } = host;
  const op = state.region ? emeraldCommandName(name) : name;
  const top = run.stack.at(-1)!;
  const jump = (label: string | undefined) => {
    if (label) {
      top.label = label;
      top.pc = 0;
    }
  };
  const call = (label: string | undefined) => {
    if (label) run.stack.push({ label, pc: 0 });
  };
  const defeated = /^(goto|call)_if_(defeated|not_defeated)$/.exec(op);
  if (defeated) {
    if (hasFlag(state, trainerFlag(args[0]!)) === (defeated[2] === "defeated")) (defeated[1] === "goto" ? jump : call)(args[1]);
    return "next";
  }
  const branch = /^(goto|call)_if_(eq|ne|lt|le|gt|ge|set|unset)$/.exec(op);
  if (branch) {
    const [, kind, test] = branch;
    let ok: boolean;
    let target: string | undefined;
    if (test === "set" || test === "unset") {
      ok = hasFlag(state, args[0]!) === (test === "set");
      target = args[1];
    } else {
      ok = compare(test!, value(host, args[0]), value(host, args[1]));
      target = args[2];
    }
    if (ok) (kind === "goto" ? jump : call)(target);
    return "next";
  }
  const emerald = state.region && (await emeraldCommand(host, run, op, args, collectText, entry));
  if (emerald) return emerald;
  switch (op) {
    case "end":
      return "end";
    case "return":
      run.stack.pop();
      return "next";
    case "goto":
      jump(args[0]);
      return "next";
    // asm/macros/event.inc: special GetQuestLogState + goto_if_eq 2 (QL_STATE_PLAYBACK), que no bot nunca acontece
    case "goto_if_questlog":
      return "next";
    case "call":
      call(args[0]);
      return "next";
    case "switch":
      run.switchValue = value(host, args[0]);
      return "next";
    case "case":
      if (run.switchValue !== undefined && compare("eq", run.switchValue, value(host, args[0]))) jump(args[1]);
      return "next";
    case "setvar":
      state.vars[args[0]!] = value(host, args[1]);
      return "next";
    case "copyvar":
      state.vars[args[0]!] = getVar(state, args[1]!);
      return "next";
    case "addvar":
      state.vars[args[0]!] = Number(getVar(state, args[0]!)) + Number(value(host, args[1]));
      return "next";
    case "subvar":
      state.vars[args[0]!] = Number(getVar(state, args[0]!)) - Number(value(host, args[1]));
      return "next";
    case "setflag":
    case "setworldmapflag": {
      const badge = /^FLAG_BADGE0([1-8])_GET$/.exec(args[0]!);
      if (badge && !state.flags.includes(args[0]!)) host.activity?.({ kind: "badge", badge: Number(badge[1]) });
      if (op === "setworldmapflag") questLogWorldMapFlag(host.world, state, args[0]!);
      setFlag(state, args[0]!);
      return "next";
    }
    case "clearflag":
      setFlag(state, args[0]!, false);
      return "next";
    case "checkplayergender":
      state.vars.VAR_RESULT = host.female ? 1 : 0;
      return "next";
    case "msgbox": {
      if (collectText) pushText(host, textOf(host, args[0]!), labelSpeaker(host, args[0]!));
      if (args[1] === "MSGBOX_YESNO") return pause(host, run, { kind: "yesno", multichoice: false });
      return "next";
    }
    // messageautoscroll: a fala que passa sozinha ("Pode entrar.", "Encerrando a conexão…")
    case "messageautoscroll":
    case "message":
      if (collectText) pushText(host, textOf(host, args[0]!));
      return "next";
    case "braillemessage":
    case "braillemessage_wait": {
      // a janela em braille (Dotted Hole, Ruin Valley, câmaras de Tanoby): o que os pontinhos dizem; as linhas seguidas
      // (o poema da Sapphire Room) viram uma fala só
      const line = textOf(host, args[0]!);
      const buffer = state.strVars.SLIDEDEX_BRAILLE ? state.strVars.SLIDEDEX_BRAILLE + " " + line : line;
      const top = run.stack.at(-1);
      const following = top ? host.world.scripts.scripts[top.label]?.[top.pc]?.[0] : undefined;
      if (op === "braillemessage_wait" && following?.startsWith("braillemessage")) {
        state.strVars.SLIDEDEX_BRAILLE = buffer;
        return "next";
      }
      delete state.strVars.SLIDEDEX_BRAILLE;
      if (collectText) pushText(host, "Os pontinhos em braille dizem:\\p“" + buffer + "”");
      return "next";
    }
    case "multichoice":
    case "multichoicedefault":
    case "multichoicegrid": {
      const id = args.find((arg) => /^MULTI(CHOICE)?_/.test(arg)) ?? "";
      if (id === "MULTICHOICE_YES_NO" || id === "MULTI_YESNO") return pause(host, run, { kind: "yesno", multichoice: true });
      const number = (arg: string | undefined) => {
        const value = arg === undefined ? NaN : Number(arg.startsWith("VAR_") ? getVar(state, arg) : arg);
        return Number.isFinite(value) ? value : 0;
      };
      const extra = op === "multichoicedefault" ? { cursor: number(args[3]) } : op === "multichoicegrid" ? { columns: Math.max(1, number(args[3])) } : {};
      return pause(host, run, { kind: "choice", options: editionChoices(id, host.world.edition), x: number(args[0]), y: number(args[1]), ...extra });
    }
    case "applymovement":
      for (let left = applyMovement(host, args[0]!, args[1]!); left; left = applyMovement(host, args[0]!, args[1]!, left.next)) await entry.enterMap(host, left.map, left.x, left.y, left.facing, true);
      return "next";
    case "turnobject": {
      const facing = DIR_NAMES[args[1]!];
      if (!facing) return "next";
      if (args[0] === "LOCALID_PLAYER" || args[0] === "OBJ_EVENT_ID_PLAYER") state.player.facing = facing;
      else {
        const object = findObject(host, args[0]!);
        if (object) setObjectPosition(host, object, { ...objectPosition(state, object), facing });
      }
      return "next";
    }
    case "faceplayer": {
      const object = findObject(host, "VAR_LAST_TALKED");
      if (object) {
        const position = objectPosition(state, object);
        setObjectPosition(host, object, { ...position, facing: facingBetween(position, state.player) });
      }
      return "next";
    }
    case "addobject": {
      const object = findObject(host, args[0]!);
      if (object) {
        state.session.hidden = state.session.hidden.filter((id) => id !== object.id);
        if (state.session.removed) state.session.removed = state.session.removed.filter((id) => id !== object.id);
        if (!state.session.shown.includes(object.id)) state.session.shown.push(object.id);
        delete state.session.objects[object.id];
      }
      return "next";
    }
    case "removeobject": {
      const object = findObject(host, args[0]!);
      if (object) {
        state.session.shown = state.session.shown.filter((id) => id !== object.id);
        if (!state.session.hidden.includes(object.id)) state.session.hidden.push(object.id);
        if (object.flag) {
          setFlag(state, object.flag);
          if (!state.session.removed?.includes(object.id)) (state.session.removed ??= []).push(object.id);
        }
      }
      return "next";
    }
    case "setobjectxyperm": {
      const object = findObject(host, args[0]!);
      if (object) {
        const perm = (state.objectPerm[state.map] ??= {});
        perm[object.id] = { x: Number(args[1]), y: Number(args[2]), facing: perm[object.id]?.facing ?? templateFacing(object) };
      }
      return "next";
    }
    case "copyobjectxytoperm": {
      const object = findObject(host, args[0]!);
      if (object) (state.objectPerm[state.map] ??= {})[object.id] = objectPosition(state, object);
      return "next";
    }
    case "setobjectmovementtype": {
      const object = findObject(host, args[0]!);
      const facing = /FACE_(UP|DOWN|LEFT|RIGHT)$/.exec(args[1] ?? "")?.[1]?.toLowerCase() as Facing | undefined;
      if (object && facing) {
        const perm = (state.objectPerm[state.map] ??= {});
        const base = perm[object.id] ?? { x: object.x, y: object.y, facing };
        perm[object.id] = { ...base, facing };
      }
      return "next";
    }
    case "setdynamicwarp": {
      // setdynamicwarp MAP, saída (255 = usa x e y), x, y: para onde levam as saídas MAP_DYNAMIC (a porta do elevador)
      const warp = Number(value(host, args[1]));
      state.dynamicWarp = warp === 255 || Number.isNaN(warp) ? { map: args[0]!, x: Number(value(host, args[2])), y: Number(value(host, args[3])) } : { map: args[0]!, warp };
      return "next";
    }
    case "setwarp":
      // setwarp: para onde o WarpIntoMap do código C leva depois do script (a Safari Zone sem bolas no meio da batalha)
      state.setWarp = { map: args[0]!, x: Number(value(host, args[1])), y: Number(value(host, args[2])) };
      return "next";
    case "setescapewarp": {
      // setescapewarp MAP, saída (255 = usa x e y), x, y: onde o Escape Rope e o Dig deixam (o Pattern Bush, que é rota, escolhe a saída mais perto)
      const warp = Number(value(host, args[1]));
      const exit = warp === 255 || Number.isNaN(warp) ? undefined : host.world.maps[args[0]!]?.warps[warp];
      state.escapeWarp = { map: args[0]!, x: exit ? exit.x : Number(value(host, args[2])), y: exit ? exit.y : Number(value(host, args[3])) };
      return "next";
    }
    case "getplayerxy":
      state.vars[args[0]!] = state.player.x;
      state.vars[args[1]!] = state.player.y;
      return "next";
    case "cleartrainerflag":
      setFlag(state, trainerFlag(args[0]!), false);
      return "next";
    case "settrainerflag":
      setFlag(state, trainerFlag(args[0]!));
      return "next";
    case "hideobjectat": {
      const object = findObject(host, args[0]!);
      if (object && (args[1] === undefined || args[1] === state.map) && !state.session.hidden.includes(object.id)) state.session.hidden.push(object.id);
      return "next";
    }
    case "showobjectat": {
      const object = findObject(host, args[0]!);
      if (object && (args[1] === undefined || args[1] === state.map)) state.session.hidden = state.session.hidden.filter((id) => id !== object.id);
      return "next";
    }
    case "bufferstdstring":
      state.strVars[args[0]!] = STD_STRINGS[args[1]!] ?? "";
      return "next";
    case "checkcoins":
      state.vars[args[0]!] = Number(state.vars.SLIDEDEX_COINS ?? 0);
      return "next";
    case "addcoins": {
      // AddCoins: o Coin Case guarda até 9.999 fichas; cheio, nada entra e VAR_RESULT = TRUE (falhou)
      const have = Number(state.vars.SLIDEDEX_COINS ?? 0);
      state.vars.VAR_RESULT = have >= MAX_COINS ? 1 : 0;
      state.vars.SLIDEDEX_COINS = addCoins(have, Number(value(host, args[0])));
      if (state.session.boxes?.coins !== undefined) state.session.boxes.coins = Number(state.vars.SLIDEDEX_COINS);
      return "next";
    }
    case "showcoinsbox":
    case "updatecoinsbox":
      // ShowCoinsWindow / PrintCoinsString: a caixa de fichas no canto (x + 1, y + 1 em tiles)
      state.session.boxes = { ...state.session.boxes, coins: Number(state.vars.SLIDEDEX_COINS ?? 0), ...(op === "showcoinsbox" ? { coinsAt: { x: Number(args[0]) || 0, y: Number(args[1]) || 0 } } : {}) };
      return "next";
    case "hidecoinsbox":
      if (state.session.boxes) {
        delete state.session.boxes.coins;
        delete state.session.boxes.coinsAt;
      }
      return "next";
    case "showmoneybox":
    case "updatemoneybox":
      state.session.boxes = { ...state.session.boxes, money: await host.money(), ...(op === "showmoneybox" ? { moneyAt: { x: Number(args[0]) || 0, y: Number(args[1]) || 0 } } : {}) };
      return "next";
    case "hidemoneybox":
      if (state.session.boxes) {
        delete state.session.boxes.money;
        delete state.session.boxes.moneyAt;
      }
      return "next";
    case "playslotmachine":
      // PlaySlotMachine: a máquina (0 a 5) que GetRandomSlotMachineId sorteou; o script espera o jogador sair
      return pause(host, run, { kind: "slots", machine: newSlotMachine(Number(value(host, args[0])) || 0) });
    case "removecoins": {
      const have = Number(state.vars.SLIDEDEX_COINS ?? 0);
      const take = Number(value(host, args[0]));
      state.vars.VAR_RESULT = have < take ? 1 : 0;
      if (have >= take) state.vars.SLIDEDEX_COINS = have - take;
      if (state.session.boxes?.coins !== undefined) state.session.boxes.coins = Number(state.vars.SLIDEDEX_COINS);
      return "next";
    }
    // warpspinenter: a Union Room entra girando, mas é um warp igual
    case "warpspinenter":
    case "warp": {
      const map = args[0]!;
      if (map === "MAP_DYNAMIC") {
        await dynamicWarp(host, entry);
        return "next";
      }
      const target = host.world.maps[map];
      if (!target) return "end";
      // warp MAP, saída | warp MAP, x, y | warp MAP, saída (255 = usa x e y), x, y
      const full = args.length >= 4;
      let x = Number(value(host, full ? args[2] : args[1]));
      let y = Number(value(host, full ? args[3] : args[2]));
      const exit = full ? Number(value(host, args[1])) : args.length === 2 || Number.isNaN(y) ? Number(value(host, args[1])) : 255;
      if (exit !== 255) {
        const warp = target.warps[exit] ?? target.warps[0]!;
        x = warp.x;
        y = warp.y;
      }
      // SpawnLinkPlayers: na sala de link cada jogador aparece ao lado do anterior (x + gLocalLinkPlayerId)
      if (isLinkRoom(map) && state.link) x += state.link.id;
      await entry.enterMap(host, map, x, y, isLinkRoom(map) ? "up" : state.player.facing);
      // ScrCmd_warp devolve TRUE e o mapa novo recomeça os scripts: o que vem depois (waitstate) nunca roda
      return "end";
    }
    case "warphole": {
      // ScrCmd_warphole: cai no mapa de baixo no mesmo x e y
      if (!host.world.maps[args[0]!]) return "end";
      await entry.enterMap(host, args[0]!, state.player.x, state.player.y, state.player.facing);
      return "next";
    }
    case "setrespawn":
      state.respawn = args[0]!;
      return "next";
    case "bufferspeciesname": {
      const species = value(host, args[1]);
      state.strVars[args[0]!] = typeof species === "number" ? host.speciesName(species) : String(species);
      return "next";
    }
    case "bufferitemname":
      state.strVars[args[0]!] = host.itemName(itemArg(host, args[1]!));
      return "next";
    case "bufferleadmonspeciesname": {
      // GetLeadMonIndex: o primeiro que não é ovo
      const lead = (await host.party()).find((member) => !member.egg);
      state.strVars[args[0]!] = lead ? host.speciesName(lead.dex) : "";
      return "next";
    }
    case "buffernumberstring":
      state.strVars[args[0]!] = String(value(host, args[1]));
      return "next";
    case "giveegg": {
      // ScriptGiveEgg: VAR_RESULT = TRUE se coube na equipe ou no PC
      const species = value(host, args[0]);
      state.vars.VAR_RESULT = typeof species === "number" && host.eggs && (await host.eggs.giveEgg(species)) ? 1 : 0;
      return "next";
    }
    case "givemon": {
      const species = value(host, args[0]);
      const id = typeof species === "number" ? await host.giveMon(species, Number(value(host, args[1]))) : undefined;
      if (id !== undefined) state.lastGiven = id;
      // ScriptGiveMon: 0 na equipe, 1 mandado para o PC (GetPCBoxToSendMon diz qual caixa), 2 sem espaço
      const inParty = id !== undefined && (await host.party()).some((member) => member.id === id);
      state.vars.VAR_RESULT = id === undefined ? 2 : inParty ? 0 : 1;
      if (id !== undefined && !inParty) state.vars.VAR_PC_BOX_TO_SEND_MON = (await host.pcBoxOf?.(id)) ?? 0;
      return "next";
    }
    case "bufferboxname":
      // GetBoxNamePtr: as caixas do PC do SlideDex não têm nome próprio, então é "CAIXA n"
      state.strVars[args[0]!] = "CAIXA " + (Number(value(host, args[1])) + 1);
      return "next";
    case "giveitem": {
      const quantity = Number(value(host, args[1] ?? "1")) || 1;
      const item = itemArg(host, args[0]!);
      if (await giveItem(host, item, quantity)) {
        state.strVars.STR_VAR_2 = host.itemName(item);
        if (collectText) pushText(host, textOf(host, "Text_ObtainedTheX") || "Você recebeu {STR_VAR_2}!");
      }
      return "next";
    }
    case "random":
      state.vars.VAR_RESULT = random(host, Math.max(1, Number(value(host, args[0])) || 1));
      return "next";
    case "showmonpic": {
      const species = value(host, args[0]);
      if (typeof species === "number") state.session.monPic = { species, x: Number(args[1]) || 0, y: Number(args[2]) || 0 };
      return "next";
    }
    case "hidemonpic":
      delete state.session.monPic;
      return "next";
    case "msgreceiveditem":
      // o item é dado pelo additem que vem depois; aqui só a mensagem
      if (collectText) pushText(host, textOf(host, args[0]!));
      return "next";
    case "giveitem_msg": {
      const quantity = Number(value(host, args[2] ?? "1")) || 1;
      if (await giveItem(host, args[1]!, quantity) && collectText) pushText(host, textOf(host, args[0]!));
      return "next";
    }
    case "finditem": {
      const quantity = Number(value(host, args[1] ?? "1")) || 1;
      if (await giveItem(host, args[0]!, quantity)) {
        if (collectText) pushText(host, host.playerName + " encontrou " + (quantity > 1 ? quantity + "× " : "") + host.itemName(args[0]!) + "!");
        const object = findObject(host, "VAR_LAST_TALKED");
        if (object) {
          if (!state.session.hidden.includes(object.id)) state.session.hidden.push(object.id);
          if (object.flag) setFlag(state, object.flag);
        }
      }
      return "next";
    }
    case "additem":
      // additem VAR_TEMP_0 (a máquina de bebidas do terraço da Celadon Dept. Store) e additem VAR_0x8009 (a garotinha com sede)
      await giveItem(host, itemArg(host, args[0]!), Number(value(host, args[1] ?? "1")) || 1);
      return "next";
    case "removeitem":
      if (BIKES[args[0]!] && state.bike === BIKES[args[0]!]) delete state.bike;
      state.vars.VAR_RESULT = (await host.removeItem(itemArg(host, args[0]!), Number(value(host, args[1] ?? "1")) || 1)) ? 1 : 0;
      return "next";
    case "checkitem":
      state.vars.VAR_RESULT = (await host.hasItem(itemArg(host, args[0]!), Number(value(host, args[1] ?? "1")) || 1)) ? 1 : 0;
      return "next";
    case "checkitemspace": {
      // CheckBagHasSpace (pokefirered item.c:167): a pilha não passa de 999 e um tipo novo precisa de espaço no bolso
      const item = itemArg(host, args[0]!);
      const count = Number(value(host, args[1] ?? "1")) || 1;
      const space = host.itemSpace ? await host.itemSpace(item, count) : !(await host.hasItem(item, BAG_ITEM_LIMIT + 1 - count));
      state.vars.VAR_RESULT = space ? 1 : 0;
      return "next";
    }
    case "checkpartymove": {
      // ScrCmd_checkpartymove: o ovo não conta, mesmo que já venha com o golpe
      const move = moveId(args[0]!);
      const index = (await host.party()).findIndex((member) => !member.egg && member.moves?.includes(move));
      state.vars.VAR_RESULT = index >= 0 ? index : 6;
      return "next";
    }
    case "bufferpartymonnick": {
      const member = (await host.party())[Number(value(host, args[1]))];
      state.strVars[args[0]!] = member ? (member.name ?? host.speciesName(member.dex)) : "";
      return "next";
    }
    case "dofieldeffect":
      // FldEff_UseStrength: o nome de quem usou o Strength vai para o STR_VAR_1 da fala que vem depois
      if (args[0] === "FLDEFF_USE_STRENGTH") {
        const member = (await host.party()).find((mon) => !mon.egg && mon.moves?.includes("strength"));
        state.strVars.STR_VAR_1 = member ? (member.name ?? host.speciesName(member.dex)) : "";
      }
      return "next";
    case "buffermovename":
      state.strVars[args[0]!] = host.moveName?.(args[1]!) ?? moveId(args[1]!).replace(/(^|-)(\w)/g, (_, dash: string, letter: string) => (dash ? " " : "") + letter.toUpperCase());
      return "next";
    case "setmetatile": {
      const tiles = (state.session.tiles ??= {});
      tiles[Number(value(host, args[0])) + "," + Number(value(host, args[1]))] = { metatile: args[2]!, collision: Number(value(host, args[3] ?? "0")) || 0 };
      return "next";
    }
    case "setmaplayoutindex": {
      // as correntezas paradas das Seafoam Islands: os blocos do layout novo por cima do mapa
      const tiles = (state.session.tiles ??= {});
      for (const change of currentMap(host).layouts?.[args[0]!] ?? []) tiles[change.x + "," + change.y] = { metatile: change.metatile, collision: change.collision };
      return "next";
    }
    case "getpartysize":
      state.vars.VAR_RESULT = (await host.party()).length;
      return "next";
    case "trainerbattle_earlyrival":
    case "trainerbattle_no_intro":
      return pause(host, run, { kind: "battle", trainer: args[0]!, early: op === "trainerbattle_earlyrival" });
    case "trainerbattle_rematch":
    case "trainerbattle_rematch_double": {
      // EventScript_TryDoRematchBattle: sem o VS Seeker ter marcado este personagem, segue para a fala de depois
      const base = args[0]!;
      // no Emerald quem pede revanche é o Match Call
      const trainer = state.region ? (readyForRematch(state, base) ? rematchTeam(state, base) : undefined) : hasRematches(base) && wantsRematch(state, state.vars.VAR_LAST_TALKED) ? rematchTrainer(state, base) : undefined;
      if (!trainer) return "next";
      if (op === "trainerbattle_rematch_double" && !(await canBattleDouble(host))) {
        if (collectText && args[3]) pushText(host, textOf(host, args[3]));
        return "end";
      }
      trainerFacesPlayer(host, base, true);
      if (collectText && args[1]) pushText(host, textOf(host, args[1]));
      return pause(host, run, { kind: "battle", trainer, early: false, single: true });
    }
    case "trainerbattle_single": {
      state.vars.TRAINER_BATTLE_OPPONENT_A = args[0]!;
      trainerFacesPlayer(host, args[0]!, !hasFlag(state, trainerFlag(args[0]!)));
      // já derrotado: o script segue para a fala de depois da batalha
      if (hasFlag(state, trainerFlag(args[0]!))) return "next";
      if (collectText && args[1]) pushText(host, textOf(host, args[1]));
      const after = args[3] && args[3] !== "NO_MUSIC" ? args[3] : undefined;
      return pause(host, run, { kind: "battle", trainer: args[0]!, early: false, single: true, ...(after ? { after } : {}) });
    }
    case "trainerbattle_double": {
      // trainerbattle_double TRAINER, intro, derrota, sem Pokémon suficientes[, script de depois]
      state.vars.TRAINER_BATTLE_OPPONENT_A = args[0]!;
      trainerFacesPlayer(host, args[0]!, false);
      if (hasFlag(state, trainerFlag(args[0]!))) return "next";
      // EventScript_NotEnoughMonsForDoubleBattle: o treinador explica e o script termina
      if (!(await canBattleDouble(host))) {
        if (collectText && args[3]) pushText(host, textOf(host, args[3]));
        return "end";
      }
      trainerFacesPlayer(host, args[0]!, true);
      if (collectText && args[1]) pushText(host, textOf(host, args[1]));
      // o Belial: ganhando ou perdendo o script segue, sem perder dinheiro
      if (args[5] === "SLIDEDEX_KEEP_GOING") return pause(host, run, { kind: "battle", trainer: args[0]!, early: true });
      const after = args[4] && args[4] !== "FALSE" ? args[4] : undefined;
      return pause(host, run, { kind: "battle", trainer: args[0]!, early: false, single: true, ...(after ? { after } : {}) });
    }
    case "setwildbattle":
    // seteventmon (Deoxys, Lugia e Ho-Oh): o mesmo, com o Pokémon de evento que o StartLegendaryBattle usa
    case "seteventmon": {
      // setwildbattle SPECIES, nível, item: a batalha começa no dowildbattle
      const species = value(host, args[0]);
      state.vars.SLIDEDEX_WILD_SPECIES = typeof species === "number" ? species : 0;
      state.vars.SLIDEDEX_WILD_LEVEL = Number(value(host, args[1])) || 5;
      state.strVars.SLIDEDEX_WILD_ITEM = args[2] && args[2] !== "ITEM_NONE" ? args[2] : "";
      return "next";
    }
    case "dowildbattle": {
      const species = Number(getVar(state, "SLIDEDEX_WILD_SPECIES"));
      if (!species) return "next";
      const item = state.strVars.SLIDEDEX_WILD_ITEM;
      return pause(host, run, { kind: "wild", species, level: Number(getVar(state, "SLIDEDEX_WILD_LEVEL")) || 5, scripted: true, ...(item ? { item } : {}) });
    }
    case "set_gym_trainers":
      for (const trainer of GYM_TRAINERS[args[0]!] ?? []) setFlag(state, trainerFlag(trainer));
      return "next";
    case "checkmoney":
      state.vars.VAR_RESULT = (await host.money()) >= Number(value(host, args[0])) ? 1 : 0;
      return "next";
    case "removemoney":
      await host.spendMoney(Number(value(host, args[0])));
      return "next";
    case "pokemart": {
      const items = (host.world.scripts.scripts[args[0]!] ?? []).filter(([kind, item]) => kind === ".2byte" && item && item !== "ITEM_NONE").map(([, item]) => item!);
      return pause(host, run, { kind: "mart", items });
    }
    case "famechecker": {
      // asm/macros/event.inc: VAR_0x8004 = pessoa, VAR_0x8005 = fato (ou o pickState) e a função (SetFlavorTextFlagFromSpecialVars)
      const person = fameCheckerPersonIndex(args[0]!);
      if (person === undefined) return "next";
      if (args[2] === "UpdatePickStateFromSpecialVar8005") setFameCheckerPick(state, person, args[1]!);
      else unlockFameCheckerFact(state, person, Number(value(host, args[1])));
      return "next";
    }
    case "trywondercardscript":
      // ScrCmd_trywondercardscript: o script RAM do WONDER CARD guardado (o entregador dá o prêmio)
      await runWonderCardScript(host, collectText);
      return "end";
    case "special":
    case "specialvar":
      return special(host, run, op === "specialvar" ? args[1]! : args[0]!, op === "specialvar" ? args[0] : undefined, collectText, entry);
    default: {
      // asm/macros/trainer_tower.inc: cada ttower_* põe a função em VAR_0x8004 e chama CallTrainerTowerFunc
      const func = tower.TTOWER_OPS[op];
      if (func === undefined) return "next";
      state.vars.VAR_0x8004 = func;
      if (op === "ttower_getspeech") {
        state.vars.VAR_0x8005 = value(host, args[0]);
        if (args[1] !== undefined) state.vars.VAR_0x8006 = args[1].startsWith("VAR_") ? getVar(state, args[1]) : value(host, args[1]);
      } else if (op === "ttower_dobattle" || op === "ttower_getchallengetype") state.vars.VAR_0x8005 = 0;
      return trainerTowerFunc(host, run, collectText);
    }
  }
}

/** CallTrainerTowerFunc (src/trainer_tower.c): a função de VAR_0x8004. */
async function trainerTowerFunc(host: ScriptHost, run: ScriptRun, collectText: boolean): Promise<Outcome> {
  const { state } = host;
  const now = host.clock?.() ?? Date.now();
  const F = tower.TRAINER_TOWER_FUNCS;
  const arg = (name: string) => Number(getVar(state, name)) || 0;
  const setResult = (result: number) => {
    state.vars.VAR_RESULT = result;
  };
  switch (arg("VAR_0x8004")) {
    case F.INIT_FLOOR:
      setResult(tower.initTowerFloor(state, currentMap(host)));
      break;
    case F.GET_SPEECH:
      state.strVars.gStringVar4 = tower.towerSpeechOf(state, arg("VAR_0x8005"), arg("VAR_0x8006"));
      break;
    case F.DO_BATTLE:
      // DoTrainerTowerBattle: a batalha começa e o script espera o resultado (VAR_RESULT = B_OUTCOME_*)
      return pause(host, run, { kind: "battle", trainer: "TRAINER_TOWER", early: false, tower: true });
    case F.GET_CHALLENGE_TYPE:
      if (!arg("VAR_0x8005")) setResult(tower.currentFloor(state)?.challengeType ?? 0);
      break;
    case F.CLEARED_FLOOR:
      tower.currentRecord(state).floorsCleared++;
      break;
    case F.GET_FLOOR_CLEARED:
      setResult(tower.towerFloorCleared(state) ? 1 : 0);
      break;
    case F.START_CHALLENGE:
      tower.startTowerChallenge(state, arg("VAR_0x8005"), now);
      break;
    case F.GET_OWNER_STATE:
      setResult(tower.towerOwnerState(state, now));
      break;
    case F.GIVE_PRIZE: {
      const record = tower.currentRecord(state);
      if (record.receivedPrize) {
        setResult(2);
        break;
      }
      const item = "ITEM_" + tower.towerPrize(state).toUpperCase().replace(/-/g, "_");
      if (await host.addItem(item, 1)) {
        state.strVars.STR_VAR_2 = host.itemName(item);
        record.receivedPrize = true;
        setResult(0);
      } else setResult(1);
      break;
    }
    case F.CHECK_FINAL_TIME: {
      const record = tower.currentRecord(state);
      const checked = record.checkedFinalTime;
      setResult(tower.towerCheckFinalTime(state, now));
      // o tempo da subida, como fica no quadro da recepção
      if (!checked && collectText) pushText(host, "⏱️ Tempo da subida: " + tower.formatTowerTime(tower.towerTimer(record, now)) + ".");
      break;
    }
    case F.RESUME_TIMER:
      tower.towerResumeTimer(state, now);
      break;
    case F.SET_LOST:
      tower.currentRecord(state).hasLost = true;
      break;
    case F.GET_CHALLENGE_STATUS:
      setResult(tower.towerChallengeStatus(state));
      break;
    case F.GET_TIME: {
      const parts = tower.towerTimeParts(tower.towerTimer(tower.currentRecord(state), now));
      state.strVars.STR_VAR_1 = String(parts.minutes);
      state.strVars.STR_VAR_2 = String(parts.seconds).padStart(2, "0");
      state.strVars.STR_VAR_3 = String(parts.centiseconds).padStart(2, "0");
      break;
    }
    case F.SHOW_RESULTS:
      if (collectText) pushText(host, tower.towerRecordsText(state));
      break;
    case F.CHECK_DOUBLES:
      // GetMonsStateToDoubles: PLAYER_HAS_TWO_USABLE_MONS (0) ou PLAYER_HAS_ONE_USABLE_MON (2)
      setResult((await canBattleDouble(host)) ? 0 : 2);
      break;
    case F.GET_NUM_FLOORS:
      state.strVars.STR_VAR_1 = "8";
      setResult(tower.towerUsesFewerFloors(state) ? 1 : 0);
      break;
    case F.SHOULD_WARP_TO_COUNTER:
      setResult(0);
      break;
    case F.GET_BEAT_CHALLENGE:
      setResult(tower.currentRecord(state).spokeToOwner ? 1 : 0);
      break;
  }
  return "next";
}

/** GAME_STAT_ENTERED_HOF: o contador (ou, em saves antigos, quantos times o Hall da Fama guardou). */
export function enteredHallOfFame(state: CampaignState): number {
  return Math.max(Number(state.vars.SLIDEDEX_STAT_ENTERED_HOF ?? 0), state.hallOfFame?.length ?? 0);
}

/** sResortGorgeousDeluxeRewards */
const RESORT_GORGEOUS_DELUXE_REWARDS = ["ITEM_BIG_PEARL", "ITEM_PEARL", "ITEM_STARDUST", "ITEM_STAR_PIECE", "ITEM_NUGGET", "ITEM_RARE_CANDY"];
/** NUM_SPECIES: os índices internos vão de 1 a 411. */
const NUM_SPECIES = 412;

/** SampleResortGorgeousMon: até 100 sorteios de índice interno visto na Pokédex; senão desce a partir do último até achar um. */
async function sampleResortGorgeousMon(host: ScriptHost): Promise<number> {
  const seen = (await host.seenSpecies?.()) ?? new Set<number>();
  const dexOf = (index: number) => host.speciesByGen3Index?.(index);
  let index = 1;
  for (let i = 0; i < 100; i++) {
    index = random(host, NUM_SPECIES - 1) + 1;
    const dex = dexOf(index);
    if (dex !== undefined && seen.has(dex)) return dex;
  }
  if (!seen.size) return 1;
  for (;;) {
    const dex = dexOf(index);
    if (dex !== undefined && seen.has(dex)) return dex;
    index = index === 1 ? NUM_SPECIES - 1 : index - 1;
  }
}

/** field_tasks.c: sIcefallCaveIceCoords, o gelo fino da Icefall Cave (a flag i + 1 marca o que já rachou). */
export const ICEFALL_CAVE_ICE_MAP = "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F";
export const ICEFALL_CAVE_ICE_COORDS: readonly (readonly [number, number])[] = [[8, 3], [10, 5], [15, 5], [8, 9], [9, 9], [16, 9], [8, 10], [9, 10], [8, 14]];

const FAN_GAIN_ORDER = [1, 3, 5, 0, 7, 6, 4, 2];
const FAN_LOSE_ORDER = [5, 6, 3, 7, 4, 1, 0, 2];
const FAN_COUNTER_STEPS = [2, 1, 2, 1];

/**
 * trainer_fan_club.c: VAR_FANCLUB_FAN_COUNTER guarda o contador (7 bits), se já ganhou os primeiros fãs (bit 7)
 * e quais dos 8 membros são fãs (bits 8 a 15). Sem batalhas link, os nomes são do rival, Lt. Surge e Koga.
 */
async function trainerFanClub(host: ScriptHost, name: string): Promise<number> {
  const { state } = host;
  let counter = Number(state.vars.VAR_FANCLUB_FAN_COUNTER ?? 0) & 0xffff;
  const isFan = (member: number) => ((counter >> (8 + member)) & 1) === 1;
  const count = () => [0, 1, 2, 3, 4, 5, 6, 7].filter(isFan).length;
  const flip = (member: number) => (counter ^= 1 << (8 + member));
  const coin = () => random(host, 2) === 1;
  const hours = async () => Math.min(999, Math.floor((await host.playHours?.()) ?? 0));
  const save = () => (state.vars.VAR_FANCLUB_FAN_COUNTER = counter);
  const scene = Number(state.vars.VAR_MAP_SCENE_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB ?? 0);
  const member = Number(getVar(state, "VAR_0x8004")) & 7;
  switch (name) {
    case "Script_UpdateTrainerFanClubGameClear":
      if (counter & 0x80) return 0;
      counter |= 0x80 | (0b111 << 8);
      save();
      state.vars.VAR_FANCLUB_LOSE_FAN_TIMER = await hours();
      state.flags = state.flags.filter((flag) => !["FLAG_HIDE_SAFFRON_FAN_CLUB_BLACK_BELT", "FLAG_HIDE_SAFFRON_FAN_CLUB_ROCKER", "FLAG_HIDE_SAFFRON_FAN_CLUB_WOMAN", "FLAG_HIDE_SAFFRON_FAN_CLUB_BEAUTY"].includes(flag));
      state.vars.VAR_MAP_SCENE_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB = 1;
      return 0;
    case "Script_TryGainNewFanFromCounter": {
      let timer = counter & 0x7f;
      if (scene === 2) {
        const stepUp = FAN_COUNTER_STEPS[Number(getVar(state, "VAR_0x8004")) & 3]!;
        if (timer + stepUp >= 20) {
          if (count() < 3) {
            // PlayerGainRandomTrainerFan: cada um que ainda não é fã tem 50% na ordem; senão fica o último
            let last = FAN_GAIN_ORDER[0]!;
            let gained = false;
            for (const id of FAN_GAIN_ORDER) {
              if (isFan(id)) continue;
              last = id;
              if (coin()) {
                flip(id);
                gained = true;
                break;
              }
            }
            if (!gained && !isFan(last)) flip(last);
            timer = 0;
          } else timer = 20;
        } else timer += stepUp;
        counter = (counter & ~0x7f) | timer;
        save();
      }
      return timer;
    }
    case "Script_GetNumFansOfPlayerInTrainerFanClub":
      return count();
    case "Script_IsFanClubMemberFanOfPlayer":
      return isFan(member) ? 1 : 0;
    case "Script_TryLoseFansFromPlayTime": {
      const now = await hours();
      if (now >= 999) return 0;
      for (let lost = 0; ; lost++) {
        if (count() < 5) {
          state.vars.VAR_FANCLUB_LOSE_FAN_TIMER = now;
          break;
        }
        const timer = Number(state.vars.VAR_FANCLUB_LOSE_FAN_TIMER ?? 0);
        if (lost === 8 || now - timer < 12) break;
        // PlayerLoseRandomTrainerFan (com 5 ou mais fãs nunca fica com só um)
        let last = FAN_LOSE_ORDER[0]!;
        let dropped = false;
        for (const id of FAN_LOSE_ORDER) {
          if (!isFan(id)) continue;
          last = id;
          if (coin()) {
            flip(id);
            dropped = true;
            break;
          }
        }
        if (!dropped && isFan(last)) flip(last);
        save();
        state.vars.VAR_FANCLUB_LOSE_FAN_TIMER = timer + 12;
      }
      return 0;
    }
    case "Script_BufferFanClubTrainerName":
      state.strVars.STR_VAR_1 = member === 4 ? "Lt. Surge" : member === 6 ? "Koga" : host.rivalName;
      return 0;
  }
  return 0;
}

async function special(host: ScriptHost, run: ScriptRun, called: string, resultVar: string | undefined, collectText: boolean, entry: MapEntry): Promise<Outcome> {
  const { state } = host;
  const result = (value: number) => {
    if (resultVar) state.vars[resultVar] = value;
  };
  const name = state.region ? emeraldSpecialName(called) : called;
  const emerald = state.region && (await emeraldSpecial(host, run, name, result, collectText, entry));
  if (emerald) return emerald;
  switch (name) {
    case "ShouldTryRematchBattle": {
      // vs_seeker.c: o VS Seeker marcou este personagem ou o treinador da tabela já foi enfrentado
      const base = String(state.vars.TRAINER_BATTLE_OPPONENT_A ?? "");
      result(hasRematches(base) && (wantsRematch(state, state.vars.VAR_LAST_TALKED) || hasFlag(state, trainerFlag(base))) ? 1 : 0);
      return "next";
    }
    case "HealPlayerParty":
      await host.heal();
      return "next";
    case "SetUsedPkmnCenterQuestLogEvent":
      recordQuestLog(state, { id: "center" });
      return "next";
    // gQuestLogState: os scripts nunca rodam durante o Quest Log do bot (as cenas só são lembradas), então nunca é
    // QL_STATE_PLAYBACK e o goto_if_questlog do começo dos scripts não pula
    case "GetQuestLogState":
      result(0);
      return "next";
    case "GetBattleOutcome":
      result(Number(getVar(state, "SLIDEDEX_BATTLE_OUTCOME")) || 0);
      return "next";
    case "DoDeoxysTriangleInteraction": {
      // field_specials.c (gSpecialVar_Result): o triângulo anda pela ilha; tocar nele em até sDeoxysStepCaps passos 10 vezes acorda o Deoxys
      if (state.flags.includes("FLAG_SYS_DEOXYS_AWAKENED")) {
        state.vars.VAR_RESULT = 3;
        return "next";
      }
      const step = Number(getVar(state, "VAR_DEOXYS_INTERACTION_NUM"));
      const walked = Number(getVar(state, "VAR_DEOXYS_INTERACTION_STEP_COUNTER"));
      state.vars.VAR_DEOXYS_INTERACTION_STEP_COUNTER = 0;
      if (step !== 0 && DEOXYS_STEP_CAPS[step - 1]! < walked) {
        moveDeoxysTriangle(host, 0);
        state.vars.VAR_DEOXYS_INTERACTION_NUM = 0;
        state.vars.VAR_RESULT = 0;
      } else if (step === 10) {
        setFlag(state, "FLAG_SYS_DEOXYS_AWAKENED");
        state.vars.VAR_RESULT = 2;
      } else {
        moveDeoxysTriangle(host, step + 1);
        state.vars.VAR_DEOXYS_INTERACTION_NUM = step + 1;
        state.vars.VAR_RESULT = 1;
      }
      return "next";
    }
    case "SetDeoxysTrianglePalette":
      return "next";
    case "StartLegendaryBattle":
    case "StartMarowakBattle": {
      // setwildbattle já guardou quem é; a batalha começa aqui e o script espera o fim (waitstate)
      const species = Number(getVar(state, "SLIDEDEX_WILD_SPECIES"));
      if (!species) return "next";
      const level = Number(getVar(state, "SLIDEDEX_WILD_LEVEL")) || 5;
      return pause(host, run, { kind: "wild", species, level, ...(name === "StartMarowakBattle" ? { marowak: true } : { legendary: true }) });
    }
    case "GetRandomSlotMachineId":
      result(randomMachineId(host.rng ?? { next32: () => Math.floor(Math.random() * 0x100000000) }));
      return "next";
    case "SetHiddenItemFlag":
      // as portas da Card Key: VAR_0x8004 tem a flag da porta aberta
      setFlag(state, String(getVar(state, "VAR_0x8004")));
      return "next";
    case "EnterSafariMode":
      // safari_zone.c: 30 Safari Balls e 600 passos
      setFlag(state, SAFARI_FLAG);
      state.vars.SLIDEDEX_SAFARI_BALLS = 30;
      state.vars.SLIDEDEX_SAFARI_STEPS = 600;
      return "next";
    case "ExitSafariMode":
      setFlag(state, SAFARI_FLAG, false);
      delete state.vars.SLIDEDEX_SAFARI_BALLS;
      delete state.vars.SLIDEDEX_SAFARI_STEPS;
      return "next";
    case "GetElevatorFloor":
      state.vars.VAR_ELEVATOR_FLOOR = ELEVATOR_FLOORS[state.dynamicWarp?.map ?? ""] ?? 4;
      return "next";
    case "InitElevatorFloorSelectMenuPos":
      result(ELEVATOR_MENU_POS[state.dynamicWarp?.map ?? ""] ?? 0);
      return "next";
    case "GetPlayerFacingDirection":
      result({ down: 1, up: 2, left: 3, right: 4 }[state.player.facing]);
      return "next";
    case "GetLeadMonFriendship": {
      const lead = (await host.party()).find((member) => !member.egg);
      const friendship = lead?.friendship ?? 0;
      result(friendship === 255 ? 6 : friendship >= 200 ? 5 : friendship >= 150 ? 4 : friendship >= 100 ? 3 : friendship >= 50 ? 2 : friendship > 0 ? 1 : 0);
      return "next";
    }
    case "GetStarterSpecies":
      result(host.speciesDex(STARTERS[Number(getVar(state, "VAR_STARTER_MON"))] ?? "") ?? 0);
      return "next";
    case "GetPartyMonSpecies": {
      // MON_DATA_SPECIES_OR_EGG: o ovo responde SPECIES_EGG
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      result(member?.egg ? SPECIES_EGG : (member?.dex ?? 0));
      return "next";
    }
    case "DoesPlayerPartyContainSpecies": {
      const wanted = Number(getVar(state, "VAR_0x8004"));
      result((await host.party()).some((member) => !member.egg && member.dex === wanted) ? 1 : 0);
      return "next";
    }
    case "PlayerPartyContainsSpeciesWithPlayerID": {
      // espécie (não ovo) com o OT do jogador
      const wanted = Number(getVar(state, "VAR_0x8004"));
      result((await host.party()).some((member) => !member.egg && !member.traded && member.dex === wanted) ? 1 : 0);
      return "next";
    }
    case "BufferMonNickname": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      state.strVars.STR_VAR_1 = member ? (member.name ?? host.speciesName(member.dex)) : "";
      return "next";
    }
    case "SetSeenMon": {
      const species = Number(getVar(state, "VAR_0x8004"));
      if (species) await host.markSeen?.(species);
      return "next";
    }
    case "IsNationalPokedexEnabled":
      result(hasFlag(state, "FLAG_SYS_NATIONAL_DEX") ? 1 : 0);
      return "next";
    case "EnableNationalPokedex":
      setFlag(state, "FLAG_SYS_NATIONAL_DEX");
      return "next";
    case "HasEnoughMonsForDoubleBattle":
      // PLAYER_HAS_TWO_USABLE_MONS = 0, em gSpecialVar_Result (o script chama com special, sem specialvar)
      state.vars[resultVar ?? "VAR_RESULT"] = (await canBattleDouble(host)) ? 0 : 1;
      return "next";
    case "OpenMuseumFossilPic": {
      // a janela do fóssil em (VAR_0x8005, VAR_0x8006), como o showmonpic
      const species = Number(getVar(state, "VAR_0x8004"));
      const fossil = species === host.speciesDex("SPECIES_KABUTOPS") ? "kabutops" : species === host.speciesDex("SPECIES_AERODACTYL") ? "aerodactyl" : undefined;
      if (fossil) state.session.monPic = { species, x: Number(getVar(state, "VAR_0x8005")), y: Number(getVar(state, "VAR_0x8006")), fossil };
      return "next";
    }
    case "CloseMuseumFossilPic":
      delete state.session.monPic;
      return "next";
    case "ValidateSavedWonderCard":
      // CableClub_EventScript_HideOrShowMysteryGiftMan: com um WONDER CARD guardado o entregador aparece
      result((await validateSavedWonderCard(host)) ? 1 : 0);
      return "next";
    case "WonderNews_GetRewardInfo":
      result(wonderNewsRewardInfo(host));
      return "next";
    case "IsWirelessAdapterConnected": {
      // o "adaptador" é o próprio Discord: Union Room, os minijogos do Joyful Game Corner e, com o Powder Jar, o Direct
      // Corner (o Berry Crush é só sem fio). Sem o Powder Jar o Direct Corner continua sendo o cabo (Trade Center e Colosseum).
      const label = state.script?.stack[0]?.label ?? "";
      result(/UnionRoom|JoyfulGameCorner/.test(label) || (/DirectCorner/.test(label) && hasFlag(state, "FLAG_GOT_POWDER_JAR")) ? 1 : 0);
      return "next";
    }
    case "TryBecomeLinkLeader":
    case "TryJoinLinkGroup": {
      // VAR_0x8004 = LINK_GROUP_*: em vez de procurar o grupo pelo adaptador, o jogador escolhe os treinadores no Discord
      const group = Number(getVar(state, "VAR_0x8004"));
      const join = name === "TryJoinLinkGroup" ? { join: true as const } : {};
      if (group === 3) return pause(host, run, { kind: "link", mode: "trade", ...join });
      if (group <= 2) return pause(host, run, { kind: "link", mode: "battle", format: group === 2 ? "multi" : group === 1 ? "double" : "single", ...join });
      const game = ({ 4: "pokemon-jump", 5: "berry-crush", 6: "dodrio" } as const)[group as 4 | 5 | 6];
      if (!game) {
        state.vars.VAR_RESULT = 5;
        return "next";
      }
      return pause(host, run, { kind: "minigame", game });
    }
    case "IsPokemonJumpSpeciesInParty":
      // special (sem variável) que escreve em gSpecialVar_Result
      state.vars.VAR_RESULT = (await host.party()).some((member) => !member.egg && isPokemonJumpSpecies(host, member.dex)) ? 1 : 0;
      return "next";
    case "IsDodrioInParty":
      state.vars.VAR_RESULT = (await host.party()).some((member) => !member.egg && member.dex === host.speciesDex("SPECIES_DODRIO")) ? 1 : 0;
      return "next";
    case "ChooseMonForWirelessMinigame": {
      // VAR_0x8005: 0 = Pokémon Jump, 1 = Dodrio Berry Picking. Quem entra se escolhe na sala do minijogo, no canal;
      // aqui o script só precisa saber que há alguém que pode (senão VAR_0x8004 = PARTY_SIZE, "desistiu")
      const party = await host.party();
      const dodrio = Number(getVar(state, "VAR_0x8005")) === 1;
      const index = party.findIndex((member) => !member.egg && (dodrio ? member.dex === host.speciesDex("SPECIES_DODRIO") : isPokemonJumpSpecies(host, member.dex)));
      state.vars.VAR_0x8004 = index < 0 ? 6 : index;
      return "next";
    }
    case "ShowPokemonJumpRecords": {
      const records = state.minigames?.pokemonJump;
      if (collectText) pushText(host, "RECORDES DO POKéMON JUMP\\nPulos seguidos: " + (records?.jumpsInRow ?? 0) + "\\pMelhor pontuação: " + (records?.bestScore ?? 0) + "\\nExcelentes seguidos: " + (records?.excellentsInRow ?? 0));
      return "next";
    }
    case "ShowDodrioBerryPickingRecords": {
      const records = state.minigames?.dodrio;
      if (collectText) pushText(host, "RECORDES DO DODRIO BERRY PICKING\\nBerries pegas: " + (records?.berriesPicked ?? 0) + "\\pMelhor pontuação: " + (records?.bestScore ?? 0) + "\\nBerries seguidas: " + (records?.berriesPickedInRow ?? 0));
      return "next";
    }
    case "DisplayBerryPowderVendorMenu":
    case "PrintPlayerBerryPowderAmount":
      state.session.boxes = { ...state.session.boxes, powder: berryPowderOf(state) };
      return "next";
    case "RemoveBerryPowderVendorMenu":
      if (state.session.boxes) delete state.session.boxes.powder;
      return "next";
    case "Script_HasEnoughBerryPowder":
      // VAR_0x8004 = o preço em pó
      result(berryPowderOf(state) >= Number(getVar(state, "VAR_0x8004")) ? 1 : 0);
      return "next";
    case "Script_TakeBerryPowder": {
      const cost = Number(getVar(state, "VAR_0x8004"));
      if (berryPowderOf(state) >= cost) state.vars[BERRY_POWDER_VAR] = berryPowderOf(state) - cost;
      return "next";
    }
    case "SetCableClubWarp":
      // SetCableClubWarp: a volta da sala de link é onde o jogador está agora (a porta atrás da atendente)
      state.dynamicWarp = { map: state.map, x: state.player.x, y: state.player.y };
      return "next";
    case "DoCableClubWarp": {
      // setwarp MAP_TRADE_CENTER, 5, 8 + DoCableClubWarp: a sala, com cada jogador ao lado do anterior (SpawnLinkPlayers)
      const target = state.setWarp;
      state.setWarp = undefined;
      if (!target || !host.world.maps[target.map]) return "next";
      await entry.enterMap(host, target.map, target.x + (isLinkRoom(target.map) ? (state.link?.id ?? 0) : 0), target.y, "up");
      return "end";
    }
    case "EnterTradeSeat":
    case "EnterColosseumPlayerSpot": {
      // Task_EnterCableClubSeat: VAR_0x8005 é a cadeira; o jogador vira para a mesa (GetDirectionForEventScript) e
      // espera "Aguarde, por favor" até todos sentarem (o Discord começa a troca ou a batalha) ou apertar B
      const seat = Number(getVar(state, "VAR_0x8005"));
      state.player.facing = seatFacing(seat);
      if (state.link) state.link.seat = seat;
      if (collectText) pushText(host, textOf(host, "CableClub_Text_PleaseWaitBCancel"));
      return pause(host, run, { kind: "seat" });
    }
    case "Script_ShowLinkTrainerCard":
      // ShowTrainerCardInLink: o cartão do outro jogador abre só para quem olhou (cableClub.ts) e o script segue
      return pause(host, run, { kind: "linkcard" });
    case "CleanupLinkRoomState":
      // LoadPlayerParty / SavePlayerBag: a batalha do Colosseum não mexe na equipe nem na mochila de verdade
      return "next";
    case "ExitLinkRoom":
    case "ReturnFromLinkRoom": {
      // QueueExitLinkRoomKey: quem sai leva todos da sala junto (os outros saem pelo Discord, SLIDEDEX_CABLE_LEFT);
      // ReturnFromLinkRoom volta para o dynamicWarp do SetCableClubWarp, onde o ON_FRAME da atendente se despede
      const link = state.link;
      if (name === "ExitLinkRoom" && link) state.strVars.SLIDEDEX_CABLE_LEFT = link.members.filter((_, index) => index !== link.id).join(",");
      delete state.link;
      if (!(await dynamicWarp(host, entry))) return "next";
      return "end";
    }
    case "RunUnionRoom":
      // a Union Room do bot é o próprio mapa: os outros jogadores dela aparecem na tela e no menu
      return "next";
    case "ShowEasyChatScreen":
      // a tela do Easy Chat vira a janela do Discord com as 4 palavras (submitEasyChat devolve VAR_RESULT e VAR_0x8004)
      return pause(host, run, { kind: "easychat" });
    case "ShowEasyChatMessage":
      // ShowEasyChatMessage com VAR_0x8004 = 0: o perfil em 2 colunas e 2 linhas
      if (collectText && Number(getVar(state, "VAR_0x8004")) === 0) {
        const [a, b, c, d] = profileOf(state);
        pushText(host, a + " " + b + "\\n" + c + " " + d);
      }
      return "next";
    case "ForcePlayerOntoBike":
      // Route16/18_OnWarpCyclingRoad: na Cycling Road o jogador já chega montado (biking olha FLAG_SYS_ON_CYCLING_ROAD)
      return "next";
    case "IsBadEggInParty":
      // o bot não tem Bad Egg (ovo corrompido)
      result(0);
      return "next";
    case "DoesPartyHaveEnigmaBerry": {
      // DoesPartyHaveEnigmaBerry: a Enigma Berry do e-Reader não pode ir para outro jogo (o nome vai em gStringVar1)
      const enigma = (await host.party()).some((member) => member.heldItem === "enigma-berry");
      if (enigma) state.strVars.STR_VAR_1 = "Enigma";
      result(enigma ? 1 : 0);
      return "next";
    }
    case "HasAtLeastOneBerry": {
      // HasAtLeastOneBerry: alguma Berry no Berry Pouch (o Berry Crush precisa de uma)
      const bag = (await host.bagItems?.()) ?? {};
      state.vars.VAR_RESULT = Object.entries(bag).some(([item, quantity]) => item.endsWith("-berry") && quantity > 0) ? 1 : 0;
      return "next";
    }
    case "IsPlayerLeftOfVermilionSailor":
      result(state.map === "MAP_VERMILION_CITY" && state.player.x < 24 ? 1 : 0);
      return "next";
    case "IsMonOTIDNotPlayers":
    case "IsMonOTNameNotPlayers": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      state.vars[resultVar ?? "VAR_RESULT"] = member?.traded ? 1 : 0;
      return "next";
    }
    case "RockSmashWildEncounter": {
      // RockSmashWildEncounter: DoWildEncounterRateTest(taxa, ignoreAbility TRUE) e os espaços da pedra (60/30/5/4/1);
      // TryGenerateWildMon com WILD_CHECK_REPEL: com Repel, o mais fraco que o primeiro da equipe não aparece
      state.vars.VAR_RESULT = 0;
      const roll = rockSmashRoll(currentMap(host), state, await host.party(), (n) => random(host, n));
      const species = roll && host.speciesDex(roll.species);
      if (!roll || !species) return "next";
      state.vars.VAR_RESULT = 1;
      return pause(host, run, { kind: "wild", species, level: roll.level });
    }
    case "ChangePokemonNickname": {
      // o Pokémon que acabou de chegar ou o escolhido na equipe (gSpecialVar_0x8004, o Name Rater)
      if (state.lastGiven !== undefined) return pause(host, run, { kind: "nickname", pokemonId: state.lastGiven });
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      if (!member) return "next";
      // NameRaterWasNicknameChanged compara com o nome de antes (gStringVar3)
      state.strVars.STR_VAR_3 = member.name ?? host.speciesName(member.dex);
      return pause(host, run, { kind: "nickname", pokemonId: member.id, rename: true });
    }
    case "ChangeBoxPokemonNickname":
      // o Pokémon que acabou de ir para o PC (givemon com a equipe cheia)
      return state.lastGiven !== undefined ? pause(host, run, { kind: "nickname", pokemonId: state.lastGiven }) : "next";
    case "IsThereRoomInAnyBoxForMorePokemon":
      // IsPokemonStorageFull (pokemon.c:3867): as 14 caixas de 30
      result((await host.storageFull?.()) ? 0 : 1);
      return "next";
    case "ShouldShowBoxWasFullMessage":
      result(0);
      return "next";
    case "Script_UpdateTrainerFanClubGameClear":
    case "Script_TryGainNewFanFromCounter":
    case "Script_GetNumFansOfPlayerInTrainerFanClub":
    case "Script_IsFanClubMemberFanOfPlayer":
    case "Script_TryLoseFansFromPlayTime":
    case "Script_BufferFanClubTrainerName":
      result(await trainerFanClub(host, name));
      return "next";
    case "DrawSeagallopDestinationMenu":
      return pause(host, run, { kind: "choice", options: seagallopMenu(Number(getVar(state, "VAR_0x8004")), Number(getVar(state, "VAR_0x8005"))) });
    case "GetSelectedSeagallopDestination":
      result(seagallopChoice(Number(getVar(state, "VAR_0x8004")), Number(getVar(state, "VAR_0x8005")), Number(state.vars.VAR_RESULT ?? 127)));
      return "next";
    case "GetSeagallopNumber":
      result(seagallopNumber(Number(getVar(state, "VAR_0x8004")), Number(getVar(state, "VAR_0x8006"))));
      return "next";
    case "DoSeagallopFerryScene": {
      // seagallop.c: o barco cruza o mar e o jogador desembarca no porto de destino (VAR_0x8006)
      const port = SEAGALLOP_PORTS[Number(getVar(state, "VAR_0x8006"))] ?? SEAGALLOP_PORTS[0]!;
      if (!host.world.maps[port.map]) return "end";
      if (collectText) pushText(host, "🚢 A Seagallop navega rumo a " + port.label + "…");
      run.stack = [];
      await entry.enterMap(host, port.map, port.x, port.y, "down");
      return "end";
    }
    case "ForcePlayerToStartSurfing":
      state.surfing = true;
      return "next";
    case "SeafoamIslandsB4F_CurrentDumpsPlayerOnLand": {
      // CreateStopSurfingTask(DIR_NORTH): a correnteza joga o jogador na margem de cima
      const y = state.player.y - 1;
      const cell = liveCell(currentMap(host), state.session.tiles, state.player.x, y);
      const z = cell === undefined ? 3 : cellElevation(cell);
      state.player = { ...state.player, y, facing: "up", elevation: z === 0 || z === 15 ? 3 : z };
      delete state.surfing;
      return "next";
    }
    case "GetPCBoxToSendMon":
      result(Number(state.vars.VAR_PC_BOX_TO_SEND_MON ?? 0));
      return "next";
    case "NameRaterWasNicknameChanged": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      result(member && (member.name ?? host.speciesName(member.dex)) !== state.strVars.STR_VAR_3 ? 1 : 0);
      return "next";
    }
    // estes escrevem gSpecialVar_Result direto (o script chama com special, não specialvar)
    case "IsSelectedMonEgg":
      state.vars[resultVar ?? "VAR_RESULT"] = (await host.party())[Number(getVar(state, "VAR_0x8004"))]?.egg ? 1 : 0;
      return "next";
    case "GetNumMovesSelectedMonHas":
      state.vars[resultVar ?? "VAR_RESULT"] = (await host.party())[Number(getVar(state, "VAR_0x8004"))]?.moves?.length ?? 0;
      return "next";
    case "SelectMoveDeleterMove": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      state.vars.VAR_0x8005 = 4;
      return member ? pause(host, run, { kind: "forget-move", pokemonId: member.id }) : "next";
    }
    case "BufferMoveDeleterNicknameAndMove": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      const move = member?.moves?.[Number(getVar(state, "VAR_0x8005"))];
      if (member) state.strVars.STR_VAR_1 = member.name ?? host.speciesName(member.dex);
      if (move) state.strVars.STR_VAR_2 = host.moveName?.(move) ?? move;
      return "next";
    }
    case "GetMagikarpSizeRecordInfo":
    case "GetHeracrossSizeRecordInfo": {
      const dex = name === "GetMagikarpSizeRecordInfo" ? 129 : 214;
      const record = Number(state.vars[dex === 129 ? "VAR_MAGIKARP_SIZE_RECORD" : "VAR_HERACROSS_SIZE_RECORD"] ?? 0);
      state.strVars.STR_VAR_3 = formatInches(monSize(host.speciesHeight?.(dex) ?? 0, record));
      state.strVars.STR_VAR_1 = host.speciesName(dex);
      return "next";
    }
    case "CompareMagikarpSize":
    case "CompareHeracrossSize": {
      // CompareMonSize: 0 desistiu, 1 não é a espécie, 2 menor, 3 recorde novo, 4 empate
      const dex = name === "CompareMagikarpSize" ? 129 : 214;
      const recordVar = dex === 129 ? "VAR_MAGIKARP_SIZE_RECORD" : "VAR_HERACROSS_SIZE_RECORD";
      const index = Number(getVar(state, "VAR_RESULT"));
      const member = index < 6 ? (await host.party())[index] : undefined;
      if (index >= 6) state.vars.VAR_RESULT = 0;
      else if (!member || member.egg || member.dex !== dex) state.vars.VAR_RESULT = 1;
      else {
        const height = host.speciesHeight?.(dex) ?? 0;
        const hash = member.sizeHash ?? 0;
        const record = Number(state.vars[recordVar] ?? 0);
        const size = monSize(height, hash);
        const old = monSize(height, record);
        state.strVars.STR_VAR_3 = formatInches(old);
        state.strVars.STR_VAR_2 = formatInches(size);
        if (size === old) state.vars.VAR_RESULT = 4;
        else if (size < old) state.vars.VAR_RESULT = 2;
        else {
          state.vars[recordVar] = hash;
          state.vars.VAR_RESULT = 3;
        }
      }
      return "next";
    }
    case "DaisyMassageServices": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      if (member) await host.massage?.(member.id);
      state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER = 0;
      return "next";
    }
    case "MoveDeleterForgetMove": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      const index = Number(getVar(state, "VAR_0x8005"));
      if (member && index >= 0 && index < (member.moves?.length ?? 0) && (member.moves?.length ?? 0) > 1) await host.forgetMove?.(member.id, index);
      return "next";
    }
    case "BedroomPC":
      return pause(host, run, { kind: "pc", where: "bedroom" });
    case "SlideDexBelialPassage":
      result(belialPassage(state, host.clock?.()));
      return "next";
    case "SlideDexBelialReturns":
      belialReturns(state);
      return "next";
    case "SlideDexBelialFought":
      belialFought(state, host.clock?.());
      return "next";
    case "SlideDexBelialScene":
      return pause(host, run, { kind: "cutscene", scene: "belial" });
    case "SlideDexBelialWakeUp":
      await entry.enterMap(host, BELIAL_WAKE.map, BELIAL_WAKE.x, BELIAL_WAKE.y, "up");
      delete run.speaker;
      pushText(host, "… … … {PLAYER} acordou no Centro Pokémon de Lavender. Os seus Pokémon estão curados e o seu dinheiro continua com você.");
      pushText(host, "Lá fora, uma pedra fechou o caminho ao lado do Poké Mart. Amanhã ele se abre de novo.");
      return "end";
    case "SlideDexPCMenu":
      return pause(host, run, { kind: "pc" });
    case "StartOldManTutorialBattle":
      // a demonstração de captura do velhinho: a cena da batalha aparece antes de ele dar a Teachy TV
      return collectText ? pause(host, run, { kind: "cutscene", scene: "old-man-catch" }) : "next";
    case "GetPokedexCount": {
      // prof_pc.c: VAR_0x8004 = 0 conta Kanto, senão a nacional; o resultado diz se a National Dex está ligada
      const dex = await host.pokedex();
      const kanto = Number(getVar(state, "VAR_0x8004")) === 0;
      state.vars.VAR_0x8005 = kanto ? dex.seen : (dex.nationalSeen ?? dex.seen);
      state.vars.VAR_0x8006 = kanto ? dex.caught : (dex.nationalCaught ?? dex.caught);
      result(hasFlag(state, "FLAG_SYS_NATIONAL_DEX") ? 1 : 0);
      return "next";
    }
    case "GetProfOaksRatingMessage": {
      // prof_pc.c GetProfOaksRatingMessageByCount: uma frase a cada 10 capturados; 150 sem o Mew (ou os 151) completa
      const count = Number(getVar(state, "VAR_0x8004"));
      const complete = count === 151 || (count === 150 && !(await host.pokedex()).mew);
      const label = complete ? "Complete" : count >= 150 ? (count === 150 ? "LessThan150" : "LessThan10") : "LessThan" + (Math.floor(count / 10) + 1) * 10;
      state.vars.VAR_RESULT = complete ? 1 : 0;
      if (collectText) pushText(host, textOf(host, "PokedexRating_Text_" + label));
      return "next";
    }
    case "HasAllKantoMons":
      result((await host.pokedex()).kanto ? 1 : 0);
      return "next";
    case "HasAllMons":
      result((await host.pokedex()).all ? 1 : 0);
      return "next";
    case "EnterHallOfFame": {
      // post_battle_event_funcs.c: cura a equipe, FLAG_SYS_GAME_CLEAR e o time guardado (no máximo 50)
      await host.heal();
      if (!state.flags.includes("FLAG_SYS_GAME_CLEAR")) state.flags.push("FLAG_SYS_GAME_CLEAR");
      if (state.region) await championRibbons(host);
      const team = await host.hallOfFameTeam?.();
      // GAME_STAT_ENTERED_HOF conta antes de guardar o time (o Hall da Fama guarda só os últimos 50, HALL_OF_FAME_MAX_TEAMS)
      const entered = enteredHallOfFame(state) + 1;
      // GAME_STAT_FIRST_HOF_PLAY_TIME (post_battle_event_funcs.c:28): só a primeira vez, e não sai com os times velhos
      if (state.vars.SLIDEDEX_STAT_FIRST_HOF_PLAY_MS === undefined && team?.playMs !== undefined) state.vars.SLIDEDEX_STAT_FIRST_HOF_PLAY_MS = state.hallOfFame?.[0]?.playMs ?? team.playMs;
      if (team?.mons.length) state.hallOfFame = [...(state.hallOfFame ?? []), { at: new Date().toISOString(), ...team }].slice(-50);
      state.vars.SLIDEDEX_STAT_ENTERED_HOF = entered;
      if (team?.mons.length) host.activity?.({ kind: "hall-of-fame", species: team.mons.map((mon) => mon.species), count: entered });
      return collectText ? pause(host, run, { kind: "hall-of-fame" }) : "next";
    }
    case "DoCredits":
      return collectText ? pause(host, run, { kind: "credits" }) : "next";
    case "ShowDiploma":
      return collectText ? pause(host, run, { kind: "diploma", national: Boolean((await host.pokedex()).all) }) : "next";
    case "GetInGameTradeSpeciesInfo": {
      const trade = tradeNamed(String(getVar(state, "VAR_0x8004")), host.world.edition);
      const wanted = trade ? host.speciesDex(trade.wanted) : undefined;
      const given = trade ? host.speciesDex(trade.given) : undefined;
      if (wanted) state.strVars.STR_VAR_1 = host.speciesName(wanted);
      if (given) state.strVars.STR_VAR_2 = host.speciesName(given);
      result(wanted ?? 0);
      return "next";
    }
    case "ChoosePartyMon": {
      // a tela de equipe do jogo: o jogador escolhe (VAR_0x8004) ou desiste (PARTY_SIZE)
      const party = await host.party();
      state.lastGiven = undefined;
      state.vars.VAR_0x8004 = 6;
      if (!party.length) return "next";
      return pause(host, run, { kind: "party", purpose: "choose" });
    }
    case "GetTradeSpecies": {
      // GetTradeSpecies: um ovo responde SPECIES_NONE
      const member = (await host.party())[Number(getVar(state, "VAR_0x8005"))];
      if (member && !member.egg) state.strVars.STR_VAR_1 = host.speciesName(member.dex);
      result(member && !member.egg ? member.dex : 0);
      return "next";
    }
    case "DoInGameTradeScene": {
      const trade = tradeNamed(String(getVar(state, "VAR_0x8008")), host.world.edition);
      const member = (await host.party())[Number(getVar(state, "VAR_0x800A"))];
      const given = trade ? host.speciesDex(trade.given) : undefined;
      if (!trade || !member || !given) return "next";
      await host.tradeMon(member.id, given, trade);
      if (collectText) pushText(host, host.speciesName(member.dex) + " foi trocado por " + host.speciesName(given) + " (" + trade.nickname + ").");
      return "next";
    }
    case "ListMenu":
    case "ReturnToListMenu": {
      const options = LIST_MENUS[String(getVar(state, "VAR_0x8004"))];
      if (!options) {
        state.vars.VAR_RESULT = 127;
        return "next";
      }
      return pause(host, run, { kind: "choice", options });
    }
    case "ChooseMonForMoveTutor": {
      // move_tutors.inc: VAR_0x8005 = MOVETUTOR_MEGA_PUNCH; o jogador escolhe quem aprende (VAR_RESULT = TRUE) ou desiste
      const move = /^MOVETUTOR_(\w+)$/.exec(String(getVar(state, "VAR_0x8005")))?.[1]?.toLowerCase().replace(/_/g, "-");
      state.vars.VAR_RESULT = 0;
      if (!move) return "next";
      return pause(host, run, { kind: "tutor", move });
    }
    case "SetVermilionTrashCans": {
      // field_specials.c: a primeira chave numa das 15 lixeiras (5 x 3) e a segunda numa vizinha
      const first = 1 + random(host, 15);
      const column = (first - 1) % 5;
      const row = Math.floor((first - 1) / 5);
      // os casos do switch seguem sempre a ordem cima, direita, baixo, esquerda
      const around = [row > 0 ? first - 5 : 0, column < 4 ? first + 1 : 0, row < 2 ? first + 5 : 0, column > 0 ? first - 1 : 0].filter(Boolean);
      state.vars.VAR_0x8004 = first;
      state.vars.VAR_0x8005 = around[random(host, around.length)]!;
      return "next";
    }
    case "IsThereMonInRoute5Daycare":
      result(state.daycare ? 1 : 0);
      return "next";
    case "CalculatePlayerPartyCount":
      result((await host.party()).length);
      return "next";
    case "CountPartyNonEggMons":
      result((await host.party()).filter((member) => !member.egg).length);
      return "next";
    case "ChooseSendDaycareMon":
      return pause(host, run, { kind: "party", purpose: "daycare" });
    case "ChooseMonForMoveRelearner":
      // party_menu.c: VAR_0x8004 = quem, VAR_0x8005 = GetNumberOfRelearnableMoves (na volta do menu)
      return pause(host, run, { kind: "party", purpose: "relearn" });
    case "TeachMoveRelearnerMove": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      state.vars.VAR_0x8004 = 0;
      if (!member) return "next";
      return pause(host, run, { kind: "relearn", pokemonId: member.id });
    }
    case "CapeBrinkGetMoveToTeachLeadPokemon": {
      // o inicial final na frente (GetLeadMonIndex) com amizade 255 e o golpe dele ainda não ensinado
      const party = await host.party();
      const lead = Math.max(0, party.findIndex((member) => !member.egg));
      const member = party[lead];
      state.vars.VAR_0x8007 = lead;
      const tutor = member && !member.egg ? CAPE_BRINK_MOVES[member.dex] : undefined;
      if (!tutor || member!.friendship !== 255) {
        result(0);
        return "next";
      }
      state.strVars.STR_VAR_2 = host.moveName?.("MOVE_" + tutor) ?? tutor;
      state.vars.VAR_0x8005 = "MOVETUTOR_" + tutor;
      state.vars.VAR_0x8006 = member!.moves?.length ?? 0;
      result(hasFlag(state, "FLAG_TUTOR_" + tutor) ? 0 : 1);
      return "next";
    }
    case "HasLearnedAllMovesFromCapeBrinkTutor": {
      const tutor = /^MOVETUTOR_(\w+)$/.exec(String(getVar(state, "VAR_0x8005")))?.[1] ?? "HYDRO_CANNON";
      setFlag(state, "FLAG_TUTOR_" + tutor);
      result(Object.values(CAPE_BRINK_MOVES).every((move) => hasFlag(state, "FLAG_TUTOR_" + move)) ? 1 : 0);
      return "next";
    }
    case "CountPartyAliveNonEggMons_IgnoreVar0x8004Slot": {
      const skip = Number(getVar(state, "VAR_0x8004"));
      result((await host.party()).filter((member, index) => index !== skip && !member.fainted && !member.egg).length);
      return "next";
    }
    case "UpdateTrainerCardPhotoIcons": {
      // field_specials.c:1710: a foto do Game Corner guarda a espécie (ou o ovo) de cada lugar da equipe e o tom escolhido;
      // SpeciesToMailSpecies (mail_data.c:75) põe o Unown como UNOWN_OFFSET + a letra da personalidade
      const party = await host.party();
      for (let i = 0; i < 6; i++) {
        const member = party[i];
        const unown = member && !member.egg && member.dex === SPECIES_UNOWN && member.personality !== undefined;
        state.vars["VAR_TRAINER_CARD_MON_ICON_" + (i + 1)] = !member ? 0 : member.egg ? SPECIES_EGG : unown ? UNOWN_OFFSET + UNOWN_FORMS.indexOf(unownFormFromPersonality(member.personality!)) : member.dex;
      }
      state.vars.VAR_TRAINER_CARD_MON_ICON_TINT_IDX = Number(getVar(state, "VAR_0x8004")) || 0;
      return "next";
    }
    case "StickerManGetBragFlags": {
      // GAME_STAT_ENTERED_HOF, GAME_STAT_HATCHED_EGGS e GAME_STAT_LINK_BATTLE_WINS (o placar do Colosseum)
      const hof = enteredHallOfFame(state);
      const eggs = Math.min(0xffff, Number(state.vars.SLIDEDEX_STAT_HATCHED_EGGS ?? 0));
      const linkWins = Math.min(0xffff, Math.max(0, Math.floor((await host.linkBattleWins?.()) ?? 0)));
      state.vars.VAR_0x8004 = hof;
      state.vars.VAR_0x8005 = eggs;
      state.vars.VAR_0x8006 = linkWins;
      result((hof ? 1 : 0) | (eggs ? 2 : 0) | (linkWins ? 4 : 0));
      return "next";
    }
    case "UpdateLoreleiDollCollection": {
      // a cada 25 entradas no Hall da Fama aparece mais um boneco na casa da Lorelei
      const hof = enteredHallOfFame(state);
      const dolls = ["FLAG_HIDE_LORELEI_HOUSE_MEOWTH_DOLL", "FLAG_HIDE_LORELEI_HOUSE_CHANSEY_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_NIDORAN_F_DOLL", "FLAG_HIDE_LORELEI_HOUSE_JIGGLYPUFF_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_NIDORAN_M_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_FEAROW_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_PIDGEOT_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_LAPRAS_DOLL"];
      if (hof >= 25) dolls.forEach((flag, index) => {
        if (hof >= (index + 1) * 25) setFlag(state, flag, false);
      });
      return "next";
    }
    case "BufferBigGuyOrBigGirlString":
      state.strVars.STR_VAR_1 = host.female ? "mocinha" : "rapazinho";
      return "next";
    case "SampleResortGorgeousMonAndReward": {
      // a Selphy pede um Pokémon já visto e escolhe a recompensa (Luxury Ball ou, 30%, um dos itens de luxo)
      const requested = Number(getVar(state, "VAR_RESORT_GORGEOUS_REQUESTED_MON"));
      if (requested === 0 || requested === 0xffff) {
        state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON = await sampleResortGorgeousMon(host);
        state.vars.VAR_RESORT_GORGEOUS_REWARD = random(host, 100) >= 30 ? "ITEM_LUXURY_BALL" : RESORT_GORGEOUS_DELUXE_REWARDS[random(host, RESORT_GORGEOUS_DELUXE_REWARDS.length)]!;
        state.vars.VAR_RESORT_GOREGEOUS_STEP_COUNTER = 0;
      }
      state.strVars.STR_VAR_1 = host.speciesName(Number(getVar(state, "VAR_RESORT_GORGEOUS_REQUESTED_MON")));
      return "next";
    }
    case "SetPostgameFlags":
      // CHAMPION_SAVEWARP e as flags de link com o GameCube: nada que mude o jogo aqui
      return "next";
    case "ValidateEReaderTrainer": {
      // battle_tower.c: sem cartão o treinador é inválido (gSpecialVar_Result = 1). No SlideDex o "cartão" é outro
      // jogador do servidor, como o Debug_FillEReaderTrainerWithPlayerData: nome, a fala do Easy Chat e os 3 primeiros da equipe
      const visitor = await host.visitingTrainer?.();
      if (visitor) state.strVars.SLIDEDEX_EREADER = JSON.stringify(visitor);
      else delete state.strVars.SLIDEDEX_EREADER;
      state.vars.VAR_RESULT = visitor ? 0 : 1;
      return "next";
    }
    case "BufferEReaderTrainerName":
      state.strVars.STR_VAR_1 = visitingTrainerOf(state)?.name ?? "";
      return "next";
    case "BufferEReaderTrainerGreeting":
      state.strVars.gStringVar4 = visitingTrainerOf(state)?.greeting ?? "";
      return "next";
    case "SetEReaderTrainerGfxId":
      // SetBattleTowerTrainerGfxId: o personagem do treinador na sala de baixo (aqui, o do jogador visitante)
      state.vars.VAR_OBJ_GFX_ID_0 = visitingTrainerOf(state)?.female ? "OBJ_EVENT_GFX_GREEN_NORMAL" : "OBJ_EVENT_GFX_RED_NORMAL";
      return "next";
    case "SetFlavorTextFlagFromSpecialVars":
      unlockFameCheckerFact(state, Number(getVar(state, "VAR_0x8004")), Number(getVar(state, "VAR_0x8005")));
      return "next";
    case "UpdatePickStateFromSpecialVar8005":
      setFameCheckerPick(state, Number(getVar(state, "VAR_0x8004")), Number(getVar(state, "VAR_0x8005")));
      return "next";
    case "ChooseHalfPartyForBattle":
      delete state.strVars.SLIDEDEX_HALF_PARTY;
      return pause(host, run, { kind: "party", purpose: "half" });
    case "SavePlayerParty":
    case "LoadPlayerParty":
    case "ReducePlayerPartyToThree":
      // a equipe guardada e reduzida a 3: a batalha do bot já usa só os escolhidos e não mexe na equipe
      return "next";
    case "StartSpecialBattle":
      if (Number(getVar(state, "VAR_0x8004")) === 2 && visitingTrainerOf(state)) return pause(host, run, { kind: "battle", trainer: "EREADER", early: false, tower: true, ereader: true });
      state.vars.VAR_RESULT = 3;
      return "next";
    case "InitRoamer": {
      // GetRoamerSpecies pelo inicial (VAR_STARTER_MON) e CreateInitialRoamerMon no nível 50
      const dex = host.speciesDex(roamerSpeciesName(Number(getVar(state, "VAR_STARTER_MON"))));
      const pokemon = dex ? host.createMon?.(dex, ROAMER_LEVEL) : undefined;
      if (pokemon) initRoamer(state, pokemon, host.rng ?? cryptoRng);
      return "next";
    }
    case "SetIcefallCaveCrackedIceMetatiles": {
      // o gelo que já rachou (FLAG_TEMP_1 a 9) continua rachado quando o mapa recarrega
      ICEFALL_CAVE_ICE_COORDS.forEach(([x, y], index) => {
        if (hasFlag(state, "FLAG_TEMP_" + (index + 1).toString(16).toUpperCase())) (state.session.tiles ??= {})[x + "," + y] = { metatile: "METATILE_SeafoamIslands_CrackedIce", collision: 0 };
      });
      return "next";
    }
    case "GetDaycareState": {
      // DAYCARE_EGG_WAITING (1), DAYCARE_ONE_MON (2), DAYCARE_TWO_MONS (3) ou DAYCARE_NO_MONS (0)
      const daycare = state.eggDaycare;
      result(daycare?.offspring ? 1 : daycare?.mons.length ? daycare.mons.length + 1 : 0);
      return "next";
    }
    case "StoreSelectedPokemonInDaycare": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      if (!member || !host.daycare) return "next";
      await host.daycare.deposit(member.id);
      const daycare = (state.eggDaycare ??= { mons: [], compatibility: 0, offspring: 0, counter: 0 });
      daycare.mons.push({ pokemonId: member.id, steps: 0 });
      if (daycare.mons.length === 2 && host.eggs) daycare.compatibility = await host.eggs.compatibility([daycare.mons[0]!.pokemonId, member.id]);
      return "next";
    }
    case "GetDaycareMonNicknames": {
      // gStringVar1/2: os apelidos; gStringVar3: o treinador original do primeiro
      const [first, second] = state.eggDaycare?.mons ?? [];
      const firstGrowth = first ? await host.daycare?.growth(first.pokemonId, 0) : undefined;
      if (first) state.strVars.STR_VAR_1 = firstGrowth?.name ?? "";
      if (first) state.strVars.STR_VAR_3 = firstGrowth?.otName ?? host.playerName;
      if (second) state.strVars.STR_VAR_2 = (await host.daycare?.growth(second.pokemonId, 0))?.name ?? "";
      return "next";
    }
    case "GetNumLevelsGainedFromDaycare":
    case "GetDaycareCost": {
      const mon = state.eggDaycare?.mons[Number(getVar(state, "VAR_0x8004"))];
      const growth = mon ? await host.daycare?.growth(mon.pokemonId, mon.steps) : undefined;
      const levels = growth?.levels ?? 0;
      if (growth) state.strVars.STR_VAR_1 = growth.name;
      if (name === "GetNumLevelsGainedFromDaycare") {
        state.strVars.STR_VAR_2 = String(levels);
        result(levels);
        return "next";
      }
      const cost = 100 + 100 * levels;
      state.vars.VAR_0x8005 = cost;
      state.strVars.STR_VAR_2 = String(cost);
      return "next";
    }
    case "ShowDaycareLevelMenu": {
      // GetDaycareLevelMenuText: apelido com o símbolo do gênero e o nível depois dos passos; a 3ª opção sai (DAYCARE_EXITED_LEVEL_MENU)
      const options: string[] = [];
      for (const mon of state.eggDaycare?.mons ?? []) {
        const growth = await host.daycare?.growth(mon.pokemonId, mon.steps);
        const symbol = growth?.gender === "male" ? "♂" : growth?.gender === "female" ? "♀" : "";
        options.push((growth?.name ?? "?") + (symbol && growth?.name.endsWith(symbol) ? "" : symbol) + "  Nv. " + (growth?.level ?? "?"));
      }
      return pause(host, run, { kind: "choice", options: [...options, "Sair"] });
    }
    case "TakePokemonFromDaycare": {
      // TakeSelectedPokemonMonFromDaycareShiftSlots: o segundo passa para a primeira vaga
      const daycare = state.eggDaycare;
      const slot = Number(getVar(state, "VAR_0x8004"));
      const mon = daycare?.mons[slot];
      const dex = mon && host.daycare ? await host.daycare.withdraw(mon.pokemonId, mon.steps) : undefined;
      if (daycare && mon) {
        daycare.mons.splice(slot, 1);
        daycare.compatibility = 0;
      }
      result(dex ?? 0);
      return "next";
    }
    case "SetDaycareCompatibilityString": {
      const score = state.eggDaycare?.compatibility ?? 0;
      state.strVars.gStringVar4 = DAYCARE_COMPATIBILITY_TEXT[score] ?? DAYCARE_COMPATIBILITY_TEXT[0]!;
      return "next";
    }
    case "GiveEggFromDaycare": {
      const daycare = state.eggDaycare;
      if (daycare?.mons.length === 2 && daycare.offspring && host.eggs) await host.eggs.giveDaycareEgg([daycare.mons[0]!.pokemonId, daycare.mons[1]!.pokemonId], daycare.offspring);
      if (daycare) {
        daycare.offspring = 0;
        daycare.counter = 0;
      }
      return "next";
    }
    case "ShowFieldMessageStringVar4":
      if (collectText) pushText(host, state.strVars.gStringVar4 ?? "");
      return "next";
    case "RejectEggFromDayCare":
      if (state.eggDaycare) {
        state.eggDaycare.offspring = 0;
        state.eggDaycare.counter = 0;
      }
      return "next";
    case "EggHatch": {
      // CB2_EggHatch: o ovo da posição VAR_0x8004 choca e a cena pergunta o apelido
      const hatched = await host.eggs?.hatch(Number(getVar(state, "VAR_0x8004")));
      if (!hatched) return "next";
      // GAME_STAT_HATCHED_EGGS
      state.vars.SLIDEDEX_STAT_HATCHED_EGGS = Number(state.vars.SLIDEDEX_STAT_HATCHED_EGGS ?? 0) + 1;
      state.strVars.STR_VAR_1 = hatched.name;
      return pause(host, run, { kind: "nickname", pokemonId: hatched.id, ask: true, hatched: true });
    }
    case "GetSelectedMonNicknameAndSpecies": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      if (member) state.strVars.STR_VAR_1 = member.name ?? host.speciesName(member.dex);
      result(member?.dex ?? 0);
      return "next";
    }
    case "PutMonInRoute5Daycare": {
      const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
      if (!member || !host.daycare) return "next";
      await host.daycare.deposit(member.id);
      state.daycare = { pokemonId: member.id, steps: 0 };
      return "next";
    }
    case "GetNumLevelsGainedForRoute5DaycareMon":
    case "GetCostToWithdrawRoute5DaycareMon": {
      const growth = state.daycare ? await host.daycare?.growth(state.daycare.pokemonId, state.daycare.steps) : undefined;
      const levels = growth?.levels ?? 0;
      if (growth) state.strVars.STR_VAR_1 = growth.name;
      if (name === "GetNumLevelsGainedForRoute5DaycareMon") {
        state.strVars.STR_VAR_2 = String(levels);
        result(levels);
        return "next";
      }
      // daycare.c: 100 + 100 por nível ganho
      const cost = 100 + 100 * levels;
      state.vars.VAR_0x8005 = cost;
      state.strVars.STR_VAR_2 = String(cost);
      return "next";
    }
    case "IsEnoughForCostInVar0x8005":
      result((await host.money()) >= Number(getVar(state, "VAR_0x8005")) ? 1 : 0);
      return "next";
    case "SubtractMoneyFromVar0x8005":
      await host.spendMoney(Number(getVar(state, "VAR_0x8005")));
      return "next";
    case "TakePokemonFromRoute5Daycare": {
      const stored = state.daycare;
      const dex = stored && host.daycare ? await host.daycare.withdraw(stored.pokemonId, stored.steps) : undefined;
      state.daycare = undefined;
      result(dex ?? 0);
      return "next";
    }
    case "DoSSAnneDepartureCutscene":
      if (collectText) pushText(host, "🚢 O S.S. Anne apitou e zarpou do porto de Vermilion!");
      return "next";
    case "ShowBerryCrushRankings": {
      // Task_ShowBerryCrushRankings: o recorde de apertos por segundo com 2, 3, 4 e 5 jogadores
      const speeds = state.minigames?.berryCrush ?? [0, 0, 0, 0];
      if (collectText) pushText(host, "BERRY CRUSH\\nRecordes de velocidade\\p" + speeds.map((speed, index) => index + 2 + " jogadores: " + pressingSpeedText(speed) + " vezes/s").join("\\n").replace(/^(.*\\n.*)\\n/, "$1\\p"));
      return "next";
    }
    case "Field_AskSaveTheGame":
    case "SaveGame":
      // Field_AskSaveTheGame (o SAVE do menu antes de ligar o cabo): Sim = 1 e "{PLAYER} salvou o jogo."; Não = 0 e a
      // atendente desiste (o bot já guarda o jogo a cada passo, então salvar é só confirmar)
      if (collectText) pushText(host, "Quer salvar o jogo?");
      return pause(host, run, { kind: "yesno", multichoice: false, save: true });
    case "TryTradeLinkup":
      // o cabo do Cable Club: o jogador escolhe no Discord com quem trocar
      return pause(host, run, { kind: "link", mode: "trade" });
    case "TryBattleLinkup": {
      // VAR_0x8004: USING_SINGLE_BATTLE (1), USING_DOUBLE_BATTLE (2), USING_MULTI_BATTLE (5)
      const mode = state.vars.VAR_0x8004 ?? 1;
      return pause(host, run, { kind: "link", mode: "battle", format: mode === 5 ? "multi" : mode === 2 ? "double" : "single" });
    }
    case "CallTrainerTowerFunc":
      return trainerTowerFunc(host, run, collectText);
    case "IsPlayerNotInTrainerTowerLobby":
      result(state.map === "MAP_TRAINER_TOWER_LOBBY" ? 0 : 1);
      return "next";
    case "ShowBattleRecords":
      // VAR_0x8004 = 1: o quadro de tempos da Trainer Tower (PrintTrainerTowerRecords); 0: as batalhas por cabo
      if (collectText) pushText(host, Number(getVar(state, "VAR_0x8004")) ? tower.towerRecordsText(state) : "Registro de batalhas: nenhuma batalha por cabo ainda.");
      return "next";
    case "ShowPokemonStorageSystemPC":
    case "ShowPokemonStorageSystem":
      return pause(host, run, { kind: "pc" });
    default:
      result(0);
      return "next";
  }
}

/** Roda um script até o fim ou até precisar do jogador (Sim/Não, batalha, loja...). */
export async function startScript(host: ScriptHost, label: string, entry: MapEntry, speaker?: Speaker): Promise<void> {
  host.state.script = { stack: [{ label, pc: 0 }], ...(speaker ? { speaker } : {}) };
  await continueScript(host, entry);
}

export async function continueScript(host: ScriptHost, entry: MapEntry): Promise<void> {
  const run = host.state.script;
  if (!run) return;
  const paused = run.pause;
  run.pause = undefined;
  // CB2_GiveStarter: da mala do Birch a primeira batalha começa direto, sem voltar ao mapa
  if (paused?.kind === "starter") {
    pause(host, run, { kind: "wild", ...(await giveStarter(host, Number(host.state.vars.VAR_RESULT) || 0)), first: true });
    return;
  }
  // CB2_EndMarowakBattle: VAR_RESULT = FALSE só se venceu o Marowak (senão o jogador é empurrado de volta da escada)
  // ChooseMonForMoveRelearner: na volta do menu, quantos golpes ele pode relembrar
  if (paused?.kind === "party" && paused.purpose === "relearn") {
    const member = (await host.party())[Number(getVar(host.state, "VAR_0x8004"))];
    host.state.vars.VAR_0x8005 = member && !member.egg ? ((await host.relearnableMoves?.(member.id))?.length ?? 0) : 0;
  }
  if (paused?.kind === "wild" && paused.marowak) host.state.vars.VAR_RESULT = Number(getVar(host.state, "SLIDEDEX_BATTLE_OUTCOME")) === 1 ? 0 : 1;
  // CB2_ReturnToFieldContinueScriptPlayMapMusic: a volta ao campo roda o ON_RESUME do mapa (RunOnResumeMapScript) antes
  // do script seguir; o MtEmber_Summit_OnResume e os outros tiram o lendário capturado com removeobject VAR_LAST_TALKED
  if (paused?.kind === "wild") {
    const resume = mapScript(host.world, currentMap(host), "MAP_SCRIPT_ON_RESUME");
    if (resume) await runSilently(host, resume, entry);
  }
  // trainerbattle_no_intro (Miguel no Mt. Moon): venceu, o treinador fica derrotado e o script segue
  // CB2_EndTrainerTowerBattle: o script segue com o resultado (vitória, derrota ou empate) em VAR_RESULT
  const outcome = Number(getVar(host.state, "SLIDEDEX_BATTLE_OUTCOME")) || 0;
  if (paused?.kind === "battle" && paused.frontier) {
    const { map } = host.state;
    if (map !== PYRAMID_FLOOR) frontierBattleEnd(host.state);
    if (inBattlePyramid(map)) {
      // o ON_RESUME da Pyramid leva quem perdeu ao saguão; vencendo no andar, a luz cresce e a batalha acaba ali
      const resume = mapScript(host.world, currentMap(host), "MAP_SCRIPT_ON_RESUME");
      if (resume) await runSilently(host, resume, entry);
      if (map === PYRAMID_FLOOR || host.state.map !== map) {
        host.state.script = undefined;
        return;
      }
    }
  }
  if (paused?.kind === "battle" && paused.hill) {
    // EventScript_EndTrainerBattle: o ON_RESUME do andar vê o resultado, e o script do treinador acaba ali
    const resume = mapScript(host.world, currentMap(host), "MAP_SCRIPT_ON_RESUME");
    if (resume) await runSilently(host, resume, entry);
    host.state.script = undefined;
    return;
  }
  if (paused?.kind === "battle" && (paused.tower || paused.partner)) host.state.vars.VAR_RESULT = outcome;
  // PrintEReaderTrainerFarewellMessage: a despedida do visitante (nada no empate) para o ShowFieldMessageStringVar4
  if (paused?.kind === "battle" && paused.ereader) {
    const visitor = visitingTrainerOf(host.state);
    const outcome = Number(host.state.vars.VAR_RESULT);
    host.state.strVars.gStringVar4 = outcome === 1 ? (visitor?.won ?? "") : outcome === 2 ? (visitor?.lost ?? "") : "";
  }
  else if (paused?.kind === "battle" && !paused.single && !paused.early && !paused.partner && !paused.secretBase && !paused.frontier) {
    setFlag(host.state, trainerFlag(paused.trainer));
    if (host.state.region) afterTrainerWin(host.state, paused.trainer);
  }
  if (paused?.kind === "battle" && paused.single) {
    // trainerbattle_single: venceu; segue no script de depois da batalha ou volta para o mapa
    setFlag(host.state, trainerFlag(paused.trainer));
    if (host.state.region) afterTrainerWin(host.state, paused.trainer);
    // SetBattledTrainersFlags: os dois ficam derrotados
    if (paused.trainer2) setFlag(host.state, trainerFlag(paused.trainer2));
    if (paused.faces) host.state.vars.SLIDEDEX_FACE_TRAINER = paused.faces;
    else delete host.state.vars.SLIDEDEX_FACE_TRAINER;
    // ClearRematchStateOfLastTalked: a revanche foi feita, ele abaixa a mão
    if (host.state.session.rematches) delete host.state.session.rematches[String(host.state.vars.VAR_LAST_TALKED)];
    if (!paused.after) {
      host.state.script = undefined;
      return;
    }
    run.stack = [{ label: paused.after, pc: 0 }];
  }
  const status = await execute(host, run, entry, true);
  if (status === "done") host.state.script = undefined;
}

/** Responde a pausa atual (Sim/Não, opção escolhida) e segue o script. */
export async function answerScript(host: ScriptHost, answer: number, entry: MapEntry): Promise<void> {
  const run = host.state.script;
  if (!run?.pause) return;
  host.state.vars.VAR_RESULT = answer;
  if (run.pause.kind === "yesno" && run.pause.save && answer === 1) {
    countStat(host.state, "SAVED_GAME");
    pushText(host, host.playerName + " salvou o jogo.");
  }
  if (run.pause.kind === "choice" && run.pause.pick) pickFromOldMan(host, run.pause.pick, answer);
  await continueScript(host, entry);
}

/**
 * TryPrepareSecondApproachingTrainer: o segundo treinador que viu o jogador diz a fala dele e entra na batalha do
 * primeiro. Depois dela roda o script do primeiro e, só se ele não tiver um, o do segundo (EventScript_TryGetTrainerScript).
 */
export function joinTrainerBattle(host: ScriptHost, label: string, facesFirst: Facing, speaker?: Speaker): void {
  const run = host.state.script;
  const paused = run?.pause;
  const battle = host.world.scripts.scripts[label]?.find(([op]) => op === "trainerbattle_single");
  if (!run || paused?.kind !== "battle" || !paused.single || !battle) return;
  const [, trainer, intro, , after] = battle;
  if (intro) pushText(host, textOf(host, intro), speaker);
  run.pause = { ...paused, trainer2: trainer!, ...(paused.after ? { faces: facesFirst } : after && after !== "NO_MUSIC" ? { after } : {}) };
}

/**
 * WarpForCableClubActivity: pelo Direct Corner sem fio o script termina na porta e o código C leva todos para a sala
 * (VAR_CABLE_CLUB_STATE, a volta no SetCableClubWarp e a equipe curada antes das batalhas).
 */
export async function warpForCableClubActivity(host: ScriptHost, entry: MapEntry): Promise<void> {
  const { state } = host;
  const link = state.link;
  if (!link || isLinkRoom(state.map)) return;
  if (link.mode !== "trade") await host.heal();
  state.vars.VAR_CABLE_CLUB_STATE = USING[link.mode];
  state.vars.VAR_0x8004 = USING[link.mode];
  state.dynamicWarp = { map: state.map, x: state.player.x, y: state.player.y };
  const room = linkRoom(link.mode);
  await entry.enterMap(host, room.map, room.x + link.id, room.y, "up");
}

/** Scripts de entrada de mapa (ON_TRANSITION, ON_WARP_INTO_MAP): sem textos nem pausas. */
export async function runSilently(host: ScriptHost, label: string, entry: MapEntry): Promise<void> {
  const run: ScriptRun = { stack: [{ label, pc: 0 }] };
  await execute(host, run, entry, false);
}

const tileScripts = new WeakMap<WorldMap, boolean>();

/** Os scripts de entrada do mapa chegam a algum setmetatile ou setmaplayoutindex (guardado por mapa: a viagem pergunta muito). */
function changesTiles(world: World, map: WorldMap, labels: string[]): boolean {
  const known = tileScripts.get(map);
  if (known !== undefined) return known;
  const seen = new Set<string>();
  const visit = (name: string): boolean => {
    if (seen.has(name)) return false;
    seen.add(name);
    return (world.scripts.scripts[name] ?? []).some(([op, ...args]) => op === "setmetatile" || op === "setmaplayoutindex" || args.some((arg) => typeof arg === "string" && arg in world.scripts.scripts && visit(arg)));
  };
  const result = labels.some(visit);
  tileScripts.set(map, result);
  return result;
}

/** Os special que os scripts de entrada usam para decidir o layout e que dá para responder sem o jogo rodando. */
const LOAD_SPECIALS: Record<string, (state: CampaignState) => number> = {
  IsNationalPokedexEnabled: (state) => (hasFlag(state, "FLAG_SYS_NATIONAL_DEX") ? 1 : 0),
  SlideDexBelialPassage: (state) => belialPassage(state),
};

/**
 * Os blocos de um mapa em que o jogador não está, como ele vai estar ao chegar: o ON_TRANSITION (setmaplayoutindex: o
 * Dunsparce Tunnel cavado depois da National Dex, as correntezas paradas das Seafoam Islands) e depois o ON_LOAD
 * (setmetatile: a porta do Dotted Hole aberta, o depósito da Rocket destrancado), com os flags e vars do jogador, numa
 * cópia: nada volta para o save. Um special que só o jogo responde (ValidateEReaderTrainer) não bate com nenhum valor.
 */
export function loadTiles(world: World, state: CampaignState, map: WorldMap): TileOverrides | undefined {
  const labels = [mapScript(world, map, "MAP_SCRIPT_ON_TRANSITION"), mapScript(world, map, "MAP_SCRIPT_ON_LOAD")].filter((label): label is string => Boolean(label));
  if (!labels.length || !changesTiles(world, map, labels)) return undefined;
  // ao entrar no mapa os FLAG_TEMP_* e VAR_TEMP_* zeram (resetMapData)
  const flags = state.flags.filter((flag) => !/^FLAG_TEMP_/.test(flag));
  const vars = Object.fromEntries(Object.entries(state.vars).filter(([name]) => !/^VAR_TEMP_/.test(name)));
  const host = { world, state: { ...state, map: map.id, flags, vars }, speciesDex: () => undefined } as unknown as ScriptHost;
  const tiles: TileOverrides = {};
  const compare = (op: string, a: number | string, b: number | string) =>
    op === "eq" ? a === b : op === "ne" ? a !== b : typeof a === "number" && typeof b === "number" && (op === "lt" ? a < b : op === "le" ? a <= b : op === "gt" ? a > b : a >= b);
  const run = (name: string, depth: number): boolean => {
    if (depth > 8) return true;
    for (const [op, ...args] of world.scripts.scripts[name] ?? []) {
      if (op === "end") return true;
      if (op === "return") return false;
      if (op === "setmetatile") tiles[Number(value(host, args[0])) + "," + Number(value(host, args[1]))] = { metatile: args[2]!, collision: Number(value(host, args[3] ?? "0")) || 0 };
      else if (op === "setmaplayoutindex") for (const change of map.layouts?.[args[0]!] ?? []) tiles[change.x + "," + change.y] = { metatile: change.metatile, collision: change.collision };
      else if (op === "setvar") host.state.vars[args[0]!] = value(host, args[1]);
      else if (op === "addvar") host.state.vars[args[0]!] = Number(getVar(host.state, args[0]!)) + Number(value(host, args[1]));
      else if (op === "copyvar") host.state.vars[args[0]!] = getVar(host.state, args[1]!);
      else if (op === "setflag" || op === "clearflag") setFlag(host.state, args[0]!, op === "setflag");
      else if (op === "specialvar") host.state.vars[args[0]!] = LOAD_SPECIALS[args[1]!]?.(host.state) ?? "?";
      else if (op === "special") host.state.vars.VAR_RESULT = LOAD_SPECIALS[args[0]!]?.(host.state) ?? "?";
      else if (op === "call" || op === "goto") {
        if (run(args[0]!, depth + 1) || op === "goto") return true;
      } else {
        const branch = /^(goto|call)_if_(set|unset|defeated|not_defeated|eq|ne|lt|le|gt|ge)$/.exec(op ?? "");
        if (!branch) continue;
        const kind = branch[2]!;
        const taken = kind === "set" || kind === "unset" ? hasFlag(host.state, args[0]!) === (kind === "set")
          : kind === "defeated" || kind === "not_defeated" ? hasFlag(host.state, trainerFlag(args[0]!)) === (kind === "defeated")
          : compare(kind, value(host, args[0]), value(host, args[1]));
        if (!taken) continue;
        const target = kind === "set" || kind === "unset" || kind === "defeated" || kind === "not_defeated" ? args[1]! : args[2]!;
        if (run(target, depth + 1) || branch[1] === "goto") return true;
      }
    }
    return false;
  };
  for (const label of labels) run(label, 0);
  return Object.keys(tiles).length ? tiles : undefined;
}

export function mapScript(world: World, map: WorldMap, type: string): string | undefined {
  return (world.scripts.scripts[map.name + "_MapScripts"] ?? []).find(([kind, which]) => kind === "map_script" && which === type)?.[2];
}

/** Tabelas map_script_2 (VAR, valor, script): o primeiro que bate. */
export function tableScript(host: { world: World; state: CampaignState }, label: string | undefined): string | undefined {
  if (!label) return undefined;
  for (const [kind, variable, expected, script] of host.world.scripts.scripts[label] ?? []) {
    if (kind !== "map_script_2" || !variable || !script) continue;
    const current = getVar(host.state, variable);
    // o valor pode ser uma constante (map_script_2 VAR_CABLE_CLUB_STATE, USING_UNION_ROOM, ...)
    const wanted = /^\d+$/.test(expected ?? "") ? Number(expected) : (CONSTANTS[expected ?? ""] ?? host.world.scripts.constants?.[expected ?? ""] ?? expected);
    if (String(current) === String(wanted)) return script;
  }
  return undefined;
}

export { DIR_VALUES };
