import type { TileOverrides } from './world.js';
import type { TrainerTowerState } from './trainerTower.js';
import type { PlayersApprentice, SavedApprentice } from "./emerald/apprentice.js";
import type { BattleWords } from "./emerald/towerFriends.js";
import type { FrontierBattle, FrontierState } from './emerald/frontier.js';
import type { HillBattle, TrainerHillState } from './emerald/trainerHill.js';
import type { SlotMachine } from './slots.js';
import type { RouletteBoard, RouletteResult } from "../hoenn-scenes/roulette.js";
import type { SlotsMoment, SlotsResult, SlotsRound, SlotsState } from "../hoenn-scenes/slots.js";
import type { RoamerState } from './roamer.js';
import type { MailState } from '../mail/mail.js';
import type { Pokeblock, PokeblockColor } from '../../domain/battle/types.js';
import type { BattleReport } from '../../domain/battle/results.js';
import type { PokemonCondition } from '../../domain/pokemon/condition.js';
import type { PokemonInstance } from '../../domain/pokemon/types.js';
import type { SummaryPage } from '../summary-render/index.js';
import type { BlenderNpc } from '../minigames/berryBlender.js';
import type { Contest, ContestLook, ContestStep } from './emerald/contestRules.js';
import type { QuestLogState } from './questLog.js';
import type { CableLink } from './cableClub.js';
import type { EditionId } from '../../domain/games.js';
import type { LinkRecord } from './emerald/fanClub.js';
import type { Trend } from './emerald/trend.js';
import type { TvState } from './emerald/tv.js';
import type { Lady } from './emerald/lilycoveLady.js';
import type { OldMan } from './emerald/mauvilleMan.js';
import type { Walda } from "./emerald/walda.js";
import type { MatchCallState } from "./emerald/rematches.js";
import type { PokenavView } from "./emerald/pokenav.js";
import type { LeafLook, RedLook } from '../look/catalog.js';
import { renewableItemFlags } from './renewableItems.js';

/** Direções como no jogo (DIR_SOUTH = 1, DIR_NORTH = 2, DIR_WEST = 3, DIR_EAST = 4). */
export type Facing = "down" | "up" | "left" | "right";

export const DIR_VALUES: Record<Facing, number> = { down: 1, up: 2, left: 3, right: 4 };

export interface Position {
  x: number;
  y: number;
  facing: Facing;
}

/** showmonpic (e ShowContestEntryMonPic, com o look do Pokémon do jogador): a foto numa janela na tela. */
export interface MonPic {
  species: number;
  x: number;
  y: number;
  fossil?: "kabutops" | "aerodactyl";
  look?: ContestLook;
}

/** struct ContestWinner: o quadro de quem venceu um Contest. */
export interface ContestWinner {
  species: number;
  name: string;
  trainer: string;
  category: number;
  rank: number;
  /** Só os do museu (e o que o artista mostra): qual das 15 legendas. */
  caption?: number;
  look?: ContestLook;
}

/** Um quadro da cena: o texto e como estava o mapa quando ele apareceu. */
/** Quem fala no quadro (a pessoa com quem o jogador falou, ou a placa que ele leu). */
export interface Speaker {
  name: string;
  emoji: string;
  sign?: boolean;
}

export interface SceneFrame {
  text: string;
  speaker?: Speaker;
  map: string;
  /** elevation: a altura (state.player.elevation); ela decide se a pessoa fica por cima ou por baixo da camada de cima (as pontes, o alto da Safari Zone). */
  player: Position & { elevation?: number };
  objects: (Position & { id: string; gfx: string; elevation?: number })[];
  /** showmonpic: foto do Pokémon numa janela na tela (posição em tiles da tela do GBA). */
  monPic?: MonPic;
  /** Na sala do Contest: quem da plateia mostra um coração enquanto esta fala está na tela (emote_heart). */
  hearts?: string[];
  /** SetObjectInvisibility no jogador. */
  playerHidden?: true;
  /** Blocos trocados por setmetatile no mapa atual. */
  tiles?: TileOverrides;
  /** Como o jogador aparece: surfando na prancha ou de Bicycle ("bike" é a Mach Bike em Hoenn); os outros são só de Hoenn. */
  avatar?: "surf" | "bike" | "acro-bike" | "dive" | "fishing" | "field-move" | "watering";
  /** O clima de agora (setweather, coord de clima); sem ele, o do mapa. */
  weather?: string;
  /** Caverna escura sem Flash: só o pedacinho em volta do jogador aparece. */
  dark?: boolean;
  /** pyramidLightRadius: o raio, em pixels, do que aparece num andar da Battle Pyramid. */
  light?: number;
  /** showmoneybox / showcoinsbox: as caixas de dinheiro e de fichas na tela. */
  boxes?: Boxes;
  /** Hoenn: a primeira página da ligação, na janela do PokéNav por cima do mapa. */
  call?: string;
}

/** DrawMoneyBox / ShowCoinsWindow: o valor mostrado e onde a caixa fica (x e y em tiles, a janela começa em x + 1, y + 1). */
export interface Boxes {
  money?: number;
  moneyAt?: { x: number; y: number };
  coins?: number;
  coinsAt?: { x: number; y: number };
  /** DisplayBerryPowderVendorMenu: a janela do Berry Powder do homem de Cerulean. */
  powder?: number;
  /** ShowDeptStoreElevatorFloorSelect: em que andar o elevador está. */
  floor?: string;
  /** ShowBattlePointsWindow */
  battlePoints?: number;
}

/** Os minijogos sem fio: Berry Crush (Direct Corner), Pokémon Jump e Dodrio Berry Picking (Joyful Game Corner). */
export type MinigameKind = "berry-crush" | "pokemon-jump" | "dodrio" | "berry-blender" | "contest";

/** gSaveBlock2Ptr->berryCrush, pokeJump e berryPick: os recordes de cada minijogo. */
export interface MinigameRecords {
  /** pressingSpeeds: o melhor aperto por segundo (Q24.8) com 2, 3, 4 e 5 jogadores. */
  berryCrush?: [number, number, number, number];
  pokemonJump?: { jumpsInRow: number; bestScore: number; excellentsInRow: number };
  dodrio?: { berriesPicked: number; bestScore: number; berriesPickedInRow: number };
  /** gSaveBlock1Ptr->berryBlenderRecords: a maior velocidade (centésimos de RPM) com 2, 3 e 4 jogadores. */
  berryBlender?: [number, number, number];
  /** gSaveBlock2Ptr->contestLinkResults: por categoria, quantas vezes ficou em cada lugar nos Concursos em grupo. */
  linkContests?: number[][];
}

export type ScriptPause =
  | { kind: "yesno"; /** msgbox: YES = 1 / NO = 0; multichoice: 0 = sim, 1 = não */ multichoice: boolean; /** Field_AskSaveTheGame: "Sim" mostra que o jogo foi salvo. */ save?: true }
  | {
      kind: "choice";
      options: string[];
      /** multichoice X Y: onde a janela fica (em tiles; o miolo começa em x + 1, y + 1). */
      x?: number;
      y?: number;
      /** multichoicedefault: a opção em que o cursor começa. */
      cursor?: number;
      /** multichoicegrid: as opções em colunas. */
      columns?: number;
      /** ShowScrollableMultichoice do Emerald: quantas opções aparecem por vez. */
      rows?: number;
      /** O que o jogo escreve sobre a opção em que o cursor está. */
      about?: string[];
      /** As listas dos velhinhos de Mauville: a história do Storyteller e a decoração do Trader. */
      pick?: "tale" | "offer";
    }
  | {
      kind: "battle";
      trainer: string;
      early: boolean;
      /** trainerbattle_single: ao vencer marca o treinador como derrotado e segue em `after` (ou termina). */
      single?: boolean;
      after?: string;
      /** ttower_dobattle: a equipe vem do andar da Trainer Tower e o script recebe o resultado em VAR_RESULT. */
      tower?: boolean;
      /** StartSpecialBattle (VAR_0x8004 = 2): o treinador do e-Reader de Seven Island, 3 contra 3. */
      ereader?: boolean;
      /** SPECIAL_BATTLE_SECRET_BASE: o dono da Secret Base em que o jogador está. */
      secretBase?: true;
      /** DoSpecialTrainerBattle nos prédios do Battle Frontier: a batalha já montada. */
      frontier?: FrontierBattle;
      /** BATTLE_TYPE_TRAINER_HILL: a batalha do andar, com um treinador ou os dois. */
      hill?: HillBattle;
      /** gTrainerBattleOpponent_B (Emerald): o segundo treinador que viu o jogador, ou a Tabitha no Centro Espacial. */
      trainer2?: string;
      /** SPECIAL_BATTLE_STEVEN: o Steven luta ao lado do jogador, que leva os Pokémon escolhidos; o script recebe o resultado em VAR_RESULT. */
      partner?: "steven";
      /** Para onde o jogador olha no PlayerFaceTrainerAfterBattle, quando os dois vieram e quem fala depois é o primeiro. */
      faces?: Facing;
    }
  | { kind: "mart"; items: string[]; /** pokemartdecoration e pokemartdecoration2: vende decorações (DECOR_*), uma de cada vez. */ decor?: 1 | 2 }
  /** O menu DECORAÇÃO do PC (decoration.c): o da Secret Base ou, com room, o do quarto do jogador. */
  | {
      kind: "decor";
      room?: true;
      at: "menu" | "categories" | "items" | "place" | "putaway";
      /** Na lista: colocar ou jogar fora. */
      toss?: true;
      category?: number;
      /** A decoração escolhida na lista da categoria. */
      index?: number;
      /** O cursor no mapa (o canto de baixo à esquerda da decoração). */
      x?: number;
      y?: number;
      /** Rótulo da fala, e a pergunta Sim/Não que ela faz. */
      text?: string;
      ask?: "place" | "cancel" | "return" | "stop" | "toss";
    }
  /** ShowSecretBaseRegistryMenu: as Secret Bases registradas. base é a escolhida (Apagar / Cancelar) e ask, a pergunta Sim/Não. */
  | { kind: "registry"; base?: number; ask?: true; text?: string }
  /** O PokéNav aberto (pokenav.c): a tela em que ele está e, no tutorial de Rustboro, se já dá para desligar. */
  | { kind: "pokenav"; view: PokenavView; tutorial?: "call" | "exit" }
  /** ChooseStarter: a mala do Prof. Birch com as três Poké Balls (VAR_RESULT = 0 Treecko, 1 Torchic, 2 Mudkip). */
  | { kind: "starter"; /** A Poké Ball escolhida, esperando o "Você escolhe este POKéMON?". */ pick?: number }
  /** O relógio de parede do quarto: StartWallClock (set) acerta a hora; Special_ViewWallClock só mostra. */
  | { kind: "clock"; set: boolean; /** Os ponteiros (minutos do dia; começam na hora do save) e a pergunta "A hora está certa?". */ minutes?: number; confirm?: boolean }
  /** Bag_ChooseBerry: o bolso de Berries aberto para plantar uma (VAR_ITEM_ID = 0 se desistiu). */
  | { kind: "berry"; purpose: "plant"; item?: string }
  /** DoBerryBlending com os NPCs do saguão: o bolso de Berries aberto para escolher a que vai no Berry Blender. */
  | { kind: "blender"; npcs: BlenderNpc[]; item?: string }
  /**
   * OpenPokeblockCase: o POKéBLOCK CASE aberto pela mochila (field), num comedouro da Safari Zone (feeder) ou para a
   * Contest Lady (lady). give: a tela de dar o Pokéblock a um Pokémon (use_pokeblock.c), com o que mudou depois que ele comeu.
   */
  | {
      kind: "pokeblocks";
      where: "field" | "feeder" | "lady";
      cursor?: number;
      /** SELECT: o Pokéblock que está mudando de lugar. */
      swap?: number;
      /** "Jogar fora este Pokéblock?" */
      toss?: true;
      give?: { pokemonId?: number; /** "X recebe um POKéBLOCK?" */ ask?: true; /** O SHEEN dele está cheio. */ full?: true; /** O que ele comeu e as condições de antes. */ ate?: { color: PokeblockColor; gain: number; before: PokemonCondition } };
    }
  /** EASY_CHAT_TYPE_GOOD_SAYING: as duas palavras que a mulher do Berry Master pede. */
  | { kind: "saying" }
  /** TryBecomeLinkLeader / TryJoinLinkGroup nos minijogos sem fio: o jogador chama os outros treinadores do servidor. */
  | { kind: "minigame"; game: Exclude<MinigameKind, "contest"> }
  /** TryContestEModeLinkup e TryContestGModeLinkup (full: só com os quatro), com o Pokémon já inscrito no balcão. */
  | { kind: "minigame"; game: "contest"; category: number; pokemonId?: number; full?: true }
  /** ShowEasyChatScreen (EASY_CHAT_TYPE_PROFILE): o jogador escreve as 4 palavras do perfil ou desiste. */
  | { kind: "easychat" }
  /** Hoenn: as outras telas do Easy Chat (EASY_CHAT_TYPE_*); at é a primeira palavra da frase guardada que esta tela escreve. */
  | { kind: "words"; type: number; at: number }
  /** A frase para a Walda (NAMING_SCREEN_WALDA). */
  | { kind: "walda" }
  /** ShowTrainerHillRecords */
  | { kind: "hill-records" }
  /** FavorLadyOpenBagMenu, QuizLadyOpenBagMenu e ApprenticeOpenBagMenu: a mochila aberta para dar um item, escolher o prêmio do quiz ou mostrar um ao aprendiz (VAR_ITEM_ID). */
  | { kind: "give-item"; to: "favor" | "quiz" | "apprentice"; item?: string; pocket?: string }
  /** TraderShowDecorationMenu: a decoração que o jogador dá para o Trader (a posição entre todas as dele). */
  | { kind: "offer-decor"; index: number }
  /**
   * TryTradeLinkup / TryBattleLinkup: o cabo do Cable Club. O jogador escolhe com quem ligar (no Colosseum, o adversário;
   * na multi, o parceiro e os 2 adversários) e espera (waiting) que eles falem com a atendente e escolham o mesmo; quem
   * chega entra no grupo de quem chamou (joined) até todos estarem lá (cableClub.ts matchLink).
   */
  | ({ kind: "link"; waiting?: string[]; joined?: string; /** TryJoinLinkGroup: espera o líder chamar, sem escolher ninguém. */ join?: true } & ({ mode: "trade" } | { mode: "battle"; format: "single" | "double" | "multi"; partner?: string }))
  /** EnterTradeSeat / EnterColosseumPlayerSpot: sentado na sala de link esperando os outros sentarem (B levanta). */
  | { kind: "seat" }
  /** Script_ShowLinkTrainerCard: o cartão do outro jogador da sala (SLIDEDEX_LINK_CARD), só para quem olhou. */
  | { kind: "linkcard" }
  | {
      kind: "nickname";
      pokemonId: number;
      /** Pokémon capturado: pergunta antes de abrir a janela do apelido. */
      ask?: boolean;
      /** Name Rater: o Pokémon já tem nome e o jogador escolhe o novo (ou mantém). */
      rename?: boolean;
      /** Acabou de sair do ovo (EggHatch): a tela é a cena de chocar. */
      hatched?: boolean;
    }
  | { kind: "pc"; /** PC do quarto: abre direto o PC do jogador. */ where?: "center" | "bedroom" }
  /** ShowWirelessCommunicationScreen: a tela de comunicação sem fio do monitor do Cable Club, até fechar. */
  | { kind: "wireless" }
  /** Tutor de golpes (ChooseMonForMoveTutor): escolhe o Pokémon e, se ele já sabe 4 golpes, qual esquecer. */
  | { kind: "tutor"; move: string; pokemonId?: number; /** StopLearningMovePrompt: "Parar de tentar ensinar X?" */ stopping?: boolean }
  /**
   * Escolher um Pokémon da equipe (VAR_0x8004 = posição, PARTY_SIZE = desistiu).
   * half: ChooseHalfPartyForBattle, os 3 que lutam com o treinador do e-Reader (VAR_RESULT = 0 se desistiu).
   * frontier: ChoosePartyForBattleFrontier, quantos e em que nível (FRONTIER_LVL_*); only, os três já inscritos no Battle Dome.
   */
  | { kind: "party"; purpose: "daycare" | "choose" | "relearn" | "half" | "contest"; frontier?: { size: number; lvl: number; only?: number[] } }
  /** Battle Frontier: rest, o desafio salvo depois do Descansar; results, o quadro das sequências (ShowFacilityResultsWindow). */
  | { kind: "frontier"; screen: "rest" }
  | { kind: "frontier"; screen: "results"; facility: number; mode: number }
  /** DoBattleFactorySelectScreen: open, o Pokémon do cursor fora da Poké Ball; summary, a página do resumo dele. */
  | { kind: "frontier"; screen: "rent"; cursor: number; chosen: number[]; open?: boolean; same?: boolean; summary?: { page: SummaryPage; move?: number } }
  /** DoBattleFactorySwapScreen: give, o que sai (e aí a tela mostra os do último adversário). */
  | { kind: "frontier"; screen: "swap"; cursor: number; open?: boolean; give?: number; same?: boolean; quit?: boolean; summary?: { page: SummaryPage; move?: number } }
  /**
   * A chave do Battle Dome e as fichas dela. cursor: a posição na chave (0 a 15 os treinadores, 16 a 30 as partidas); card, a
   * ficha aberta e em que lado dela (sInfoCard->pos); still, a chave que só mostra a rodada; previous, a do computador do saguão.
   */
  | { kind: "frontier"; screen: "dome"; cursor: number; card?: "opponent" | "trainer" | "match"; pos?: number; still?: boolean; previous?: boolean }
  /**
   * A Battle Bag da Battle Pyramid. choose: o saguão cheio, em que só dá para jogar fora (ChooseItemsToTossFromPyramidBag);
   * step, o que se faz com o item do cursor, ou a tela da equipe (mon, o Pokémon dela);
   * held, a equipe que ainda segura itens no saguão (BattlePyramidChooseMonHeldItems).
   */
  | { kind: "frontier"; screen: "bag"; cursor: number; choose?: true; held?: true; step?: "use" | "give" | "toss" | "toss-held" | "move" | "slot" | "team"; mon?: number; amount?: number }
  /** StartContest: as cinco rodadas de apresentações. played: a rodada que acabou de passar na tela. */
  | { kind: "contest"; /** O golpe marcado. */ move?: number; played?: ContestStep[]; /** Como estava antes dela. */ before?: Contest }
  /** ShowContestResults: a tela com as duas avaliações e quem venceu. */
  | { kind: "contest-results" }
  /** showcontestpainting: o quadro de um vencedor, até fechar. */
  | { kind: "painting"; winner: ContestWinner; place: "hall" | "museum" | "artist" }
  /** FieldShowRegionMap: o mapa da parede dos Centros Pokémon de Hoenn; at, o lugar apontado. */
  | { kind: "wall-map"; at?: { x: number; y: number } }
  /** TeachMoveRelearnerMove: a lista dos golpes de nível que ele já passou; com 4 golpes, qual esquecer (move escolhido). */
  | {
      kind: "relearn";
      pokemonId: number;
      move?: string;
      /** MENU_STATE_PRINT_STOP_TEACHING: "Parar de aprender X?" */
      stopping?: boolean;
      /** MENU_STATE_PRINT_GIVE_UP_PROMPT: "Desistir de ensinar um golpe novo a X?" */
      givingUp?: boolean;
    }
  /** SelectMoveDeleterMove: o resumo na página de golpes para escolher qual esquecer (VAR_0x8005, MAX_MON_MOVES = desistiu). */
  | { kind: "forget-move"; pokemonId: number }
  /**
   * dowildbattle / RockSmashWildEncounter: batalha selvagem no meio do script (o Snorlax, a pedra quebrada).
   * StartLegendaryBattle: os pássaros e o Mewtwo. StartMarowakBattle: o Fantasma da Pokémon Tower (sem a Silph Scope
   * ninguém consegue lutar; com ela é o Marowak).
   */
  | { kind: "wild"; species: number; level: number; item?: string; legendary?: boolean; marowak?: boolean; /** setwildbattle: CreateMon sem o sorteio de natureza do encontro aleatório */ scripted?: boolean; /** BATTLE_TYPE_FIRST_BATTLE: o Zigzagoon da Route 101 (não dá para fugir, e perder não faz desmaiar). */ first?: true }
  /** playslotmachine: a slot machine do Game Corner aberta até o jogador sair. */
  | { kind: "slots"; machine: SlotMachine; /** A tabela de combinações (◀▶ COMBOS) aberta. */ help?: boolean }
  /**
   * playslotmachine em Mauville. bet: as fichas já postas; round e moment: a rodada com os rolos girando; last: a que
   * acabou (ou deu Replay, com os rolos girando de novo); help: a tela do SELECT.
   */
  | { kind: "mauville-slots"; slots: SlotsState; bet: number; round?: SlotsRound; moment?: SlotsMoment; last?: { round: SlotsRound; result: SlotsResult }; help?: boolean }
  /** Uma cena do Emerald que só passa (emerald/films.ts), e "Continuar" segue o script. orb: o gSpecialVar_Result do DoOrbEffect; steps: os passos do navio enquanto se olha pela escotilha. */
  | { kind: "film"; film: "groudon-kyogre" | "rayquaza" | "ceiling" | "tower" }
  | { kind: "film"; film: "orb"; orb: number }
  | { kind: "film"; film: "porthole"; steps: number }
  /** PlayRoulette: a mesa de Mauville aberta. hits: as casas que já saíram; last: a bola que acabou de rolar. */
  | { kind: "roulette"; board: RouletteBoard; hits: number[]; last?: { board: RouletteBoard; result: RouletteResult } }
  /** Batalha que o jogador só assiste (StartOldManTutorialBattle e StartWallyTutorialBattle): o GIF e "Continuar" segue o script. */
  | { kind: "cutscene"; scene: "old-man-catch" | "wally-catch" | "belial" }
  /** ShowDiploma: o diploma da Pokédex (o da Nacional com HasAllMons) até o jogador apertar A. */
  | { kind: "diploma"; national?: boolean }
  /** EnterHallOfFame: a tela do Hall of Fame com o time que acabou de entrar. */
  | { kind: "hall-of-fame" }
  /** DoCredits: os créditos e o "THE END". */
  | { kind: "credits" };

/** Um time do Hall of Fame (HallofFameMon: espécie, OT ID, personalidade, nível e apelido). */
export interface HallOfFameTeam {
  /** Quando entrou (ISO). */
  at: string;
  /** Tempo de jogo na hora (GAME_STAT_FIRST_HOF_PLAY_TIME vem do primeiro). */
  playMs?: number;
  mons: { species: number; nickname: string; level: number; personality: number; otId: number; gender: "male" | "female" | "genderless"; shiny?: boolean }[];
}

/** struct BerryTree: o que está plantado num pé de Berry de Hoenn e em que fase está. */
export interface BerryTree {
  berry: string;
  /** BERRY_STAGE_*: 1 plantada, 2 broto, 3 crescendo, 4 em flor, 5 com as Berries. */
  stage: number;
  /** minutesUntilNextStage */
  minutes: number;
  /** watered1 a watered4, um bit por fase regada. */
  water?: number;
  yield?: number;
  /** regrowthCount: quantas vezes já brotou de novo sozinha. */
  regrown?: number;
  /** stopGrowth: a do começo do jogo só cresce depois que o jogador a vê. */
  unseen?: true;
}

export interface ScriptRun {
  stack: { label: string; pc: number }[];
  speaker?: Speaker;
  /** Cena sem ninguém clicado (o atendente que chama você no balcão): quem andou na cena fala, se foi só uma pessoa (null: mais de uma). */
  mover?: string | null;
  /** Com mais de uma pessoa na cena: quem andou ou virou desde a última fala (o desenho de cada um). */
  moved?: { id: string; gfx: string }[];
  pause?: ScriptPause;
  /** Valor do último switch (os case seguintes comparam com ele). */
  switchValue?: number | string;
  /** EnterSecretBase: o warp para a base fica para o waitstate. */
  secretBase?: true;
}

/** struct SecretBase: a do jogador (a primeira) e as dos outros treinadores que ele conhece. */
export interface SecretBase {
  /** SECRET_BASE_<mapa>_<n>, ou vazio. */
  id: string;
  /** Os 16 bits de baixo do OT ID do dono. */
  trainerId: number;
  name: string;
  female: boolean;
  /** numTimesEntered e numSecretBasesReceived. */
  entered: number;
  received?: number;
  /** Quem é o dono, nas dos outros treinadores do servidor (a do jogador não tem). */
  userId?: string;
  /** registryStatus == REGISTERED: não some quando chegam bases novas. */
  registered?: true;
  /** battledOwnerToday */
  battled?: true;
  /** decorations e decorationPositions: até 16 lugares, na ordem em que entraram; x, y é o canto de baixo à esquerda. */
  decorations: (PlacedDecoration | null)[];
}

export interface PlacedDecoration {
  /** DECOR_* */
  id: string;
  x: number;
  y: number;
}

export interface Travel {
  /** Quando o jogador chega (ms). */
  until: number;
  /** Para onde ele estava indo (só para mostrar). */
  label: string;
  /** O que acontece ao chegar. */
  arrival: Arrival;
  /** Onde o jogador estava ao sair (a tela mostra isso enquanto ele anda). */
  scene: Omit<SceneFrame, "text">;
  /** A rodada no mato (procurar Pokémon): os passos andados, para dizer quantos foram se nada aparecer. */
  search?: true;
  steps?: number;
  /** Parada da viagem: o encontro (ou o treinador, a cena) espera o jogador voltar, sem prazo. */
  hold?: true;
}

/**
 * Viagem a pé até um lugar já visitado: anda sozinha em segundo plano, passo a passo como no jogo, e para no que
 * pararia o jogador (encontro, treinador, cena, Repel acabando, veneno) até ele voltar.
 */
export interface Journey {
  /** Para onde (o valor do menu Viajar) e o nome. */
  key: string;
  label: string;
  map: string;
  /** O bloco de chegada (na frente do Centro Pokémon); sem ele, basta entrar no mapa. */
  x?: number;
  y?: number;
  /** O canal onde a viagem começou: as paradas avisam lá, marcando o jogador. */
  channelId: string;
  guildId: string | null;
  /** Quando o último passo terminou (ms): o próximo conta dali. */
  clock: number;
  /** Quando acontece a próxima parada (ou a chegada). Sem ela, a viagem está parada esperando o jogador. */
  until?: number;
  /** Chegada prevista se nada aparecer no caminho (o que a tela mostra). */
  eta?: number;
  /** O gatilho do mapa que parou a viagem: se ele empurrou o jogador de volta, o caminho passa a evitá-lo. */
  trigger?: { map: string; x: number; y: number };
  /** Blocos ("MAP:x,y") que o caminho evita (gatilhos que não deixam passar). */
  blocked?: string[];
  /** Passos andados desde a saída. */
  steps: number;
  startedAt: number;
  /** O trajeto escolhido no site (menos mato, sem treinadores ou enfrentando todos); sem ele, o mais rápido. */
  via?: "mato" | "treinadores" | "desafiar";
  /** Repel que o jogador mandou usar: quando o efeito acaba, outro igual é usado sozinho (se tiver). */
  repel?: string;
  /** Quando a viagem parou e avisou (o lembrete sai uma vez, horas depois, se ninguém apareceu). */
  stoppedAt?: number;
  /** Quanto a conversa no chat já adiantou esta viagem (ms). */
  chat?: number;
  /** Passos da viagem inteira (os andados e os que faltavam na última previsão), para a barra de progresso. */
  total?: number;
  /** O diário: quantos selvagens, treinadores e cenas pararam a viagem. */
  log?: { wild: number; trainers: number; scenes: number };
  /** A batalha contra o selvagem da parada: quando ela acaba, a viagem continua sozinha. */
  resume?: true;
  /** Os próximos destinos: ao chegar, a viagem segue sozinha para o primeiro. */
  next?: { key: string; label: string }[];
  /**
   * Desvio para curar a equipe fraca: map/x/y apontam para o Centro Pokémon (id, label) e aqui fica o destino de verdade,
   * com os passos e o tempo do Centro até ele (para a chegada prevista e a barra de progresso).
   */
  healing?: { id: string; label: string; map: string; x?: number; y?: number; steps: number; ms: number };
  /** De onde a viagem saiu (o bloco exato), para o "Voltar para…" depois da chegada. */
  from?: { key: string; label: string };
  reminded?: true;
  /** O jogador já viu a parada (não precisa de lembrete). */
  seen?: true;
}

export type Arrival =
  | { kind: "none" }
  | { kind: "encounter"; species: number; level: number; /** o cão lendário (TryStartRoamerEncounter) */ roamer?: boolean; /** a letra do Unown nas câmaras de Tanoby (sUnownLetterSlots) */ letter?: number; /** os golpes do surto da TV */ moves?: readonly string[] }
  | { kind: "script"; label: string; /** Dá um passo à frente antes (volta para o interruptor em que já estava). */ onto?: true }
  | { kind: "talk"; object: string }
  /** Um treinador viu o jogador: ele vem até o jogador e a batalha começa. */
  | { kind: "trainer"; object: string }
  | { kind: "bg"; index: number }
  | { kind: "pc" }
  /** O monitor do Cable Club (MB_CABLE_CLUB_WIRELESS_MONITOR, olhando para cima). */
  | { kind: "wireless" }
  /** field_poison.c: alguém desmaiou com o veneno no meio do caminho (e, se foi a equipe toda, o jogador apaga). */
  | { kind: "poison"; fainted: string[]; blackout: boolean }
  /** UpdateRepelCounter: o Repel acabou no meio do caminho. */
  | { kind: "repel" }
  /** TryStartMatchCall: um treinador registrado (REMATCH_*) liga no meio do caminho. */
  | { kind: "call"; trainer: string }
  /** Item escondido no chão (bg hidden_item) que o Itemfinder mostrou. */
  | { kind: "hidden"; index: number }
  /** Pescar na água à frente com a vara. */
  | { kind: "fish"; rod: Rod }
  /** Empurrar a pedra com Strength na direção em que o jogador está virado. */
  | { kind: "push"; object: string }
  /** Empurrar o braço do portão giratório (Ginásio de Fortree e Trick House). */
  | { kind: "gate" }
  /** Dive: descer para o fundo do mar ou voltar à superfície. */
  | { kind: "dive" }
  | { kind: "warp"; map: string; warp: number }
  /** TryInteractWithPlayer: falar com outro jogador na sala de link (o cartão dele, ou "ocupado demais" se está sentado). */
  | { kind: "linkcard"; userId: string }
  /** A seta parou na frente de uma porta, escada ou saída: pergunta antes de passar (key é o destino do menu). */
  | { kind: "ask"; key: string; label: string }
  | { kind: "connection"; map: string; x: number; y: number; facing: Facing };

export type Rod = "old-rod" | "good-rod" | "super-rod";

/** O que a equipe e a mochila deixam fazer no campo (golpes de campo, varas, Itemfinder). */
export interface FieldAbilities {
  /** Quem da equipe sabe cada golpe de campo (nome do Pokémon), já com a insígnia que libera o uso. */
  moves: Partial<Record<FieldMove, string>>;
  rods: Rod[];
  items: string[];
  /** Softboiled e Milk Drink: quem pode dar HP e para quem (SetUpFieldMove_SoftBoiled e Task_TryUseSoftboiledOnPartyMon). */
  shareHp?: HpShare[];
}

export interface HpShare {
  move: "soft-boiled" | "milk-drink";
  user: { id: number; name: string };
  targets: { id: number; name: string }[];
}

export type FieldMove = "cut" | "flash" | "surf" | "strength" | "rock-smash" | "waterfall" | "dive" | "secret-power" | "fly" | "dig" | "teleport" | "sweet-scent";

/** Um caminho que uma pessoa do mapa andou numa cena: os blocos, um por passo, do lugar de antes até o de agora. */
export interface SceneMove {
  n: number;
  map: string;
  id: string;
  path: [number, number][];
  facing: Facing;
}

export interface CampaignState {
  version: 1;
  /** A região do save; sem ela, Kanto. */
  region?: "hoenn";
  /** A versão que a pessoa escolheu nesta região (domain/games.ts, EDITIONS); sem ela, a de base (FireRed, Emerald). */
  edition?: EditionId;
  map: string;
  player: Position & { elevation: number };
  flags: string[];
  vars: Record<string, number | string>;
  /** setobjectxyperm / setobjectmovementtype: posições guardadas por mapa. */
  objectPerm: Record<string, Record<string, Position>>;
  /** Estado só do mapa atual (some ao trocar de mapa). */
  session: { /** Quantos quartos de volta cada portão giratório já deu (GATE_PUZZLES). */ gates?: number[]; /** STEP_CB_CRACKED_FLOOR: os blocos rachados pela Mach Bike e quantos passos faltam para virarem buraco. */ cracks?: { x: number; y: number; left: number }[]; /** setweather: o clima que o script pôs no mapa (WEATHER_*), até sair dele. */ weather?: string; objects: Record<string, Position>; hidden: string[]; shown: string[]; monPic?: MonPic; /** createvobject: a plateia dos Contests, que só aparece. */ audience?: Record<string, Position & { gfx: string }>; /** hideobjectat LOCALID_PLAYER */ playerHidden?: true; /** setmetatile: só até sair do mapa, como no jogo. */ tiles?: TileOverrides; /** gSaveBlock1Ptr->trainerRematches: quem levantou a mão para o VS Seeker (fase da revanche). */ rematches?: Record<string, number>; /** Caixas de dinheiro e fichas abertas pelo script. */ boxes?: Boxes; /** FLAG_SYS_VS_SEEKER_CHARGING: passos desde que o VS Seeker achou revanches. */ vsCharge?: number; /** Itens escondidos (índice do bg) que o Itemfinder já mostrou neste mapa. */ revealed?: number[]; /** Quem saiu com removeobject (e tinha flag): volta quando a flag é limpa e a câmera anda perto dele (TrySpawnObjectEvents). */ removed?: string[]; /** A passagem à frente que a seta perguntou se é para atravessar. */ passage?: { key: string; label: string; x: number; y: number }; /** SetUpTrainerMovement (e o trainer_see.c): os treinadores que viraram para o jogador ao começar a batalha ficam olhando para lá (MOVEMENT_TYPE_FACE_<lado>) até sair do mapa. */ facing?: string[]; /** Os últimos caminhos que as pessoas do mapa andaram nas cenas (applymovement, o treinador que vem até você, a pedra empurrada): o site mostra a pessoa andando por eles. n cresce a cada um. Ficam ao trocar de mapa (a cena que termina numa porta). */ moves?: SceneMove[] };
  respawn: string;
  /** gSaveBlock1Ptr->pokeblocks: a Caixa de Pokéblocks de Hoenn (até 40), usada também na Safari Zone. */
  pokeblocks?: Pokeblock[];
  /** OPTION do menu do jogo (gSaveBlock2Ptr->optionsBattleStyle): "set" não pergunta se quer trocar quando o treinador manda o próximo. */
  options?: {
    battleStyle?: "shift" | "set";
    /** gSaveBlock2Ptr->optionsBattleSceneOff (OPTIONS_BATTLE_SCENE_OFF): as batalhas da campanha sem as animações dos golpes. */
    battleSceneOff?: boolean;
    /** Quando o Repel acaba, usa outro igual ao último sozinho (andando e viajando), se tiver na mochila. */
    autoRepel?: boolean;
    /** O caminho da viagem desvia da visão dos treinadores ainda não enfrentados (só passa na frente quando não há outro jeito). */
    dodgeTrainers?: boolean;
    /** Onde chegam os avisos do jogo (paradas da viagem, lembretes, o cabo ligado): no tópico (padrão), por DM ou nenhum. */
    notify?: "thread" | "dm" | "off";
    /** gSaveBlock2Ptr->optionsWindowFrameType, de 1 a 20: a moldura das janelas em Hoenn. */
    windowFrame?: number;
  };
  /**
   * O visual escolhido no site (look/catalog.ts): o da Leaf (peças e cores) ou o do Red (só as cores). Saves antigos
   * podem ter o código do visual de antes (texto), que não vale mais: quem lê passa por parseLook/parseRedLook.
   */
  look?: LeafLook | RedLook | string;
  /** As caixas do PC do Bill que o jogador mudou (NAME e WALLPAPER do jogo): o nome e o papel de parede de cada uma. */
  pcBoxes?: Record<number, { name?: string; wallpaper?: number }>;
  /**
   * As vagas do PC (trainers/pcSlots.ts): o id do Pokémon em cada uma das 420 vagas (caixa * 30 + vaga), 0 = vazia. Sem
   * ela (save de antes), o PC monta na ordem em que chegaram e grava a lista na primeira vez que abre.
   */
  pcSlots?: number[];
  /** A caixa atual do PC (VAR_PC_BOX_TO_SEND_MON / StorageGetCurrentBox): quem chega sem vaga entra a partir dela. */
  pcBox?: number;
  /** O último Repel usado (e os passos dele): o que o Repel automático usa de novo. */
  lastRepel?: { item: string; steps: number };
  /** De onde saiu a última viagem que chegou: o atalho "Voltar para…" do menu Viajar. */
  lastTrip?: { key: string; label: string };
  /** Contadores do wild_encounter.c */
  encounter: { steps: number; buff: number; prevBehavior: number };
  /** VAR_POISON_STEP_COUNTER e VAR_HAPPINESS_STEP_COUNTER do field_control_avatar.c. */
  stepCounters?: { poison: number; happiness: number };
  /** O tempo de jogo já é o do relógio novo (quem jogou antes dele ganhou a estimativa pelo progresso uma vez). */
  playClock?: boolean;
  /** O HP que o veneno tirou de cada um na última caminhada (o rodapé do mapa mostra). */
  poisonLog?: { id: number; lost: number }[];
  /** Passos com o VS Seeker na mochila (a bateria carrega com 100). */
  vsSeekerSteps?: number;
  script?: ScriptRun;
  frames: SceneFrame[];
  travel?: Travel;
  journey?: Journey;
  /** Rotas, cidades e cavernas onde o jogador já pisou (o menu Viajar só leva para elas). */
  visited?: string[];
  /** Batalha em andamento iniciada pela campanha (para continuar o script ao terminar). */
  battle?: { kind: "wild" | "trainer"; early: boolean; /** BATTLE_TYPE_ROAMER */ roamer?: boolean; /** O selvagem (gEnemyParty), para o Quest Log. */ species?: number };
  /** O cão lendário que anda por Kanto (roamer.c). */
  roamer?: RoamerState;
  /** gSaveBlock1Ptr->trainerTower e towerChallengeId (trainerTower.ts). */
  trainerTower?: TrainerTowerState;
  /** gSaveBlock2Ptr->frontier: o Battle Frontier de Hoenn (emerald/frontier.ts). */
  frontier?: FrontierState;
  /** gSaveBlock1Ptr->trainerHill e trainerHillTimes (emerald/trainerHill.ts). */
  trainerHill?: TrainerHillState;
  /** playerApprentice e apprentices: o aprendiz de agora e os já formados (emerald/apprentice.ts). */
  apprentice?: PlayersApprentice;
  apprentices?: (SavedApprentice | null)[];
  /** Hoenn: playerApprentice.saveId, onde entra o próximo aprendiz recebido. */
  apprenticeSlot?: number;
  /** Hoenn: easyChatBattleStart, easyChatBattleWon e easyChatBattleLost, em três linhas. */
  battleWords?: Partial<BattleWords>;
  /** Resultado da última batalha, gravado pelo fim da batalha. */
  /** gRngValue: o LCG do jogador e o último quadro em que ele foi sincronizado (gameRng.ts). */
  rng?: { value: number; frame: number };
  battleResult?: { victory: boolean; blackout: boolean; /** Pokémon capturado na batalha (para o apelido). */ caught?: number; /** B_OUTCOME_*: 1 venceu, 2 perdeu, 4 fugiu, 5 o jogador acabou com Teleport ou Roar, 6 o selvagem fugiu, 7 capturou, 8 acabaram as Safari Balls, 10 o selvagem acabou com Teleport ou Roar. */ outcome?: number; /** Safari Balls que sobraram */ safariBalls?: number; /** Safari de Hoenn: os Pokéblocks que sobraram no estojo */ pokeblocks?: Pokeblock[]; /** HP e status do cão lendário no fim */ foe?: { hp: number; status: PokemonInstance["status"]; sleepTurns?: number | null }; /** Hoenn: gBattleResults, para a TV. */ report?: BattleReport; /** Battle Frontier: como a equipe do desafio ficou. */ team?: PokemonInstance[]; /** O que saiu da Battle Bag da Battle Pyramid. */ used?: Record<string, number>; /** gBattleResults.lastUsedMovePlayer e lastUsedMoveOpponent, para o Battle Dome */ lastMoves?: { player?: string; foe?: string }; /** Os últimos Pokémon em campo, para o repórter da Battle Tower */ lastSpecies?: { player?: number; foe?: number } };
  /** Último Pokémon recebido por givemon (para o apelido). */
  lastGiven?: number;
  /** Os recordes do Berry Crush, do Pokémon Jump e do Dodrio Berry Picking. */
  minigames?: MinigameRecords;
  /** gSaveBlock1Ptr->easyChatProfile: as 4 palavras do perfil (Easy Chat), sem nada é o padrão do jogo. */
  profile?: [string, string, string, string];
  /** Itens guardados no PC do jogador (gSaveBlock1Ptr->pcItems). */
  pcItems?: Record<string, number>;
  /** gSaveBlock1Ptr->mail: as cartas presas nos Pokémon da equipe (pelo id) e as da caixa de correio do PC. */
  mail?: MailState;
  strVars: Record<string, string>;
  /** Pokémon na Day-Care da Route 5 e os passos dados desde que ficou lá (1 de experiência por passo). */
  daycare?: { pokemonId: number; steps: number };
  /**
   * Day-Care de Four Island (gSaveBlock1Ptr->daycare): até dois Pokémon com os passos de cada um, a compatibilidade
   * deles (GetDaycareCompatibilityScore, fixa enquanto estão lá), os 16 bits do ovo pendente (offspringPersonality,
   * 0 = nenhum) e o stepCounter de 8 bits que a cada 256 passos tira um ciclo dos ovos da equipe.
   */
  eggDaycare?: { mons: { pokemonId: number; steps: number }[]; compatibility: number; offspring: number; counter: number };
  /** Entrou num mapa: os scripts ON_FRAME dele ainda precisam rodar. */
  pendingFrameScript?: boolean;
  /** PLAYER_AVATAR_FLAG_SURFING: em cima da água, com o Pokémon do Surf. */
  surfing?: boolean;
  /** gSaveBlock1Ptr->escapeWarp: onde o Escape Rope e o Dig deixam (a porta da caverna por onde entrou). */
  escapeWarp?: { map: string; x: number; y: number };
  /** gSaveBlock1Ptr->dynamicWarp: para onde levam as saídas MAP_DYNAMIC (a porta dos elevadores). */
  /** setwarp: destino do próximo WarpIntoMap. */
  setWarp?: { map: string; x: number; y: number };
  /** setdivewarp e setholewarp: para onde o Dive e o buraco do chão levam neste mapa. */
  diveWarp?: { map: string; x: number; y: number };
  holeWarp?: { map: string; x: number; y: number };
  /** gSaveBlock1Ptr->berryTrees (BERRY_TREE_*) e gSaveBlock2Ptr->lastBerryTreeUpdate, em minutos do relógio do jogador. */
  berryTrees?: Record<string, BerryTree>;
  berryClock?: number;
  /** gSaveBlock1Ptr->lilycoveLady.contest: a categoria do Pokémon da Contest Lady e os Pokéblocks que ela recebeu. */
  contestLady?: { category: number; good: number; other: number; given?: true };
  /** gContestMons e gContestResources: o Contest em que o jogador se inscreveu, até ele voltar ao balcão. */
  contest?: Contest;
  /** gSaveBlock1Ptr->contestWinners: os do salão de Lilycove (o mais novo primeiro), os do museu por categoria e o último, do artista. */
  contestWinners?: { hall?: ContestWinner[]; museum?: Record<number, ContestWinner>; artist?: ContestWinner };
  /** sPokeblockFeeders: os comedouros da Safari Zone com Pokéblock e os passos que ele ainda dura. */
  feeders?: ({ map: string; x: number; y: number; steps: number; block: Pokeblock } | null)[];
  /** Hoenn: gSaveBlock1Ptr->secretBases (a primeira é a do jogador) e os bonecos do quarto (playerRoomDecorations). */
  secretBases?: SecretBase[];
  roomDecorations?: (PlacedDecoration | null)[];
  /** Hoenn: os programas da TV, as notícias e os surtos (emerald/tv.ts). */
  tv?: TvState;
  /** Hoenn: dewfordTrends, da frase mais na moda para a menos. */
  trends?: Trend[];
  /** Hoenn: gSaveBlock1Ptr->lilycoveLady e oldMan, quem está nos Centros Pokémon de Lilycove e de Mauville. */
  lady?: Lady;
  oldMan?: OldMan;
  /** Hoenn: unlockedTrendySayings, o que o Hipster já ensinou (gEasyChatWord_*). */
  sayings?: string[];
  /** Hoenn: gSaveBlock1Ptr->waldaPhrase, a frase da Walda e o papel de parede que ela liberou. */
  walda?: Walda;
  /** Hoenn: trainerRematches e os contadores do Match Call (emerald/rematches.ts). */
  matchCall?: MatchCallState;
  /** regionMapZoom: o mapa do PokéNav abre com zoom. */
  pokenavZoom?: true;
  /** Hoenn: linkBattleRecords, os adversários com mais batalhas contra este jogador. */
  linkRecords?: LinkRecord[];
  /** gDecorationInventories: as decorações guardadas no PC, inclusive as que estão em uso (DECOR_*). */
  decorations?: string[];
  /** Hoenn: a bicicleta do Rydel que está na mochila, e se o jogador desceu dela. */
  bike?: "mach" | "acro";
  bikeOff?: true;
  /** gLastUsedWarp: o mapa de onde saiu no último warp. */
  lastWarpMap?: string;
  dynamicWarp?: { map: string; warp?: number; x?: number; y?: number };
  /** Os times do Hall of Fame (HALL_OF_FAME_MAX_TEAMS = 50, o mais antigo sai). */
  hallOfFame?: HallOfFameTeam[];
  /** gSaveBlock1Ptr->fameChecker: por pessoa (FAMECHECKER_*), o pickState e os bits dos 6 fatos. Vazio = ResetFameChecker. */
  fameChecker?: FameCheckerEntry[];
  /** gSaveBlock1Ptr->questLog: as últimas cenas que o Continuar repassa (questLog.ts). */
  questLog?: QuestLogState;
  /** gLinkPlayers: a conexão do Cable Club em que o jogador entrou (a sala de troca ou o Colosseum). */
  link?: CableLink;
}

/** FCPICKSTATE_NO_DRAW (0, fora da lista), SILHOUETTE (1, só a sombra) e COLORED (2, conhecido). */
export interface FameCheckerEntry {
  pick: 0 | 1 | 2;
  facts: number;
}

/** Escondidos desde o começo do jogo em Cerulean: o Bill humano (até ajudar o Clefairy), o rival e os fofoqueiros do pós-jogo. */
const CERULEAN_HIDDEN = ["FLAG_HIDE_BILL_HUMAN_SEA_COTTAGE", "FLAG_HIDE_CERULEAN_RIVAL", "FLAG_HIDE_POSTGAME_GOSSIPERS"];

/** EventScript_ResetAllMapFlags: o resto de Kanto (Mr. Fuji, Lift Key, Silph Scope, a Saffron dos Rockets, Cinnabar, Liga) e as Sevii. */
const KANTO_HIDDEN = [
  "FLAG_HIDE_POKEHOUSE_FUJI", "FLAG_HIDE_LIFT_KEY", "FLAG_HIDE_SILPH_SCOPE", "FLAG_HIDE_SS_ANNE_RIVAL", "FLAG_HIDE_VERMILION_CITY_OAKS_AIDE",
  "FLAG_HIDE_SAFFRON_CIVILIANS", "FLAG_HIDE_OAK_IN_CHAMP_ROOM", "FLAG_HIDE_CREDITS_RIVAL", "FLAG_HIDE_CREDITS_OAK", "FLAG_HIDE_CINNABAR_BILL",
  "FLAG_HIDE_CINNABAR_SEAGALLOP", "FLAG_HIDE_CINNABAR_POKECENTER_BILL", "FLAG_HIDE_LORELEI_IN_HER_HOUSE", "FLAG_HIDE_SAFFRON_FAN_CLUB_BLACK_BELT",
  "FLAG_HIDE_SAFFRON_FAN_CLUB_ROCKER", "FLAG_HIDE_SAFFRON_FAN_CLUB_WOMAN", "FLAG_HIDE_SAFFRON_FAN_CLUB_BEAUTY", "FLAG_HIDE_TWO_ISLAND_GAME_CORNER_LOSTELLE",
  "FLAG_HIDE_TWO_ISLAND_GAME_CORNER_BIKER", "FLAG_HIDE_TWO_ISLAND_WOMAN", "FLAG_HIDE_TWO_ISLAND_BEAUTY", "FLAG_HIDE_TWO_ISLAND_POKE_MANIAC",
  "FLAG_HIDE_LOSTELLE_IN_HER_HOME", "FLAG_HIDE_THREE_ISLAND_LONE_BIKER", "FLAG_HIDE_FOUR_ISLAND_RIVAL", "FLAG_HIDE_DOTTED_HOLE_SCIENTIST",
  "FLAG_HIDE_RESORT_GORGEOUS_SELPHY", "FLAG_HIDE_RESORT_GORGEOUS_INSIDE_SELPHY", "FLAG_HIDE_SELPHYS_BUTLER", "FLAG_HIDE_DEOXYS",
  "FLAG_HIDE_LORELEI_HOUSE_MEOWTH_DOLL", "FLAG_HIDE_LORELEI_HOUSE_CHANSEY_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_NIDORAN_F_DOLL", "FLAG_HIDE_LORELEI_HOUSE_JIGGLYPUFF_DOLL",
  "FLAG_HIDE_LORELEIS_HOUSE_NIDORAN_M_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_FEAROW_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_PIDGEOT_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_LAPRAS_DOLL",
  "FLAG_HIDE_FAME_CHECKER_ERIKA_JOURNALS", "FLAG_HIDE_FAME_CHECKER_KOGA_JOURNAL", "FLAG_HIDE_FAME_CHECKER_LT_SURGE_JOURNAL", "FLAG_HIDE_SAFFRON_CITY_POKECENTER_SABRINA_JOURNALS",
];
/** Save que já recebeu as flags de KANTO_HIDDEN (os scripts limpam algumas depois, e elas não podem voltar). */
const KANTO_FLAGS_DONE = "FLAG_SLIDEDEX_KANTO_FLAGS";

/**
 * WarpToTruck (new_game.c do Emerald): o caminhão da mudança. As flags do começo (EventScript_ResetAllMapFlags) são postas
 * pelo próprio script, quando o save nasce (openSession).
 */
export function newHoennGame(): CampaignState {
  return {
    version: 1,
    region: "hoenn",
    map: "MAP_INSIDE_OF_TRUCK",
    player: { x: 2, y: 2, facing: "down", elevation: 3 },
    flags: [],
    vars: {},
    objectPerm: {},
    session: { objects: {}, hidden: [], shown: [] },
    respawn: "HEAL_LOCATION_LITTLEROOT_TOWN_BRENDANS_HOUSE_2F",
    encounter: { steps: 0, buff: 0, prevBehavior: 0 },
    frames: [],
    strVars: {},
    pcItems: { potion: 1 },
    playClock: true,
  };
}

/** EventScript_ResetAllMapFlags e a cama do quarto. */
export function newGame(): CampaignState {
  return {
    version: 1,
    map: "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F",
    player: { x: 6, y: 6, facing: "up", elevation: 3 },
    // NewGameInitData: SetAllRenewableItemFlags, os itens escondidos que voltam começam sumidos
    flags: ["FLAG_HIDE_OAK_IN_HIS_LAB", "FLAG_HIDE_OAK_IN_PALLET_TOWN", "FLAG_HIDE_ROUTE_22_RIVAL", "FLAG_HIDE_PEWTER_CITY_RUNNING_SHOES_GUY", ...CERULEAN_HIDDEN, ...KANTO_HIDDEN, KANTO_FLAGS_DONE, ...renewableItemFlags()],
    vars: { VAR_MASSAGE_COOLDOWN_STEP_COUNTER: 500 },
    objectPerm: {},
    session: { objects: {}, hidden: [], shown: [] },
    respawn: "HEAL_LOCATION_PALLET_TOWN",
    encounter: { steps: 0, buff: 0, prevBehavior: 0 },
    frames: [],
    strVars: {},
    // NewGameInitData: o PC começa com uma Potion
    pcItems: { potion: 1 },
    playClock: true,
  };
}

/** Saves de antes de um trecho novo da campanha: as flags que o começo do jogo liga e que o save ainda não tem. */
export function upgradeState(state: CampaignState): void {
  if (state.region) return;
  // saves de antes do PC de itens: a Potion do quarto continua lá se ainda não foi retirada
  state.pcItems ??= state.flags.includes("FLAG_SLIDEDEX_BEDROOM_PC_POTION") ? {} : { potion: 1 };
  // o ajudante do Oak em Pewter só aparece depois do Brock
  if (!state.flags.includes("FLAG_DEFEATED_BROCK") && !state.flags.includes("FLAG_HIDE_PEWTER_CITY_RUNNING_SHOES_GUY")) state.flags.push("FLAG_HIDE_PEWTER_CITY_RUNNING_SHOES_GUY");
  for (const flag of CERULEAN_HIDDEN) {
    if (flag === "FLAG_HIDE_BILL_HUMAN_SEA_COTTAGE" && state.flags.includes("FLAG_HELPED_BILL_IN_SEA_COTTAGE")) continue;
    if (!state.flags.includes(flag)) state.flags.push(flag);
  }
  // saves de quando a campanha ia só até Vermilion: o resto de Kanto começa como num jogo novo
  if (!state.flags.includes(KANTO_FLAGS_DONE)) {
    const surge = state.flags.includes("FLAG_DEFEATED_LT_SURGE");
    for (const flag of KANTO_HIDDEN) {
      // o ajudante do Oak e o diário do Lt. Surge aparecem depois do Ginásio de Vermilion
      if (surge && (flag === "FLAG_HIDE_VERMILION_CITY_OAKS_AIDE" || flag === "FLAG_HIDE_FAME_CHECKER_LT_SURGE_JOURNAL")) continue;
      if (!state.flags.includes(flag)) state.flags.push(flag);
    }
    state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER ??= 500;
    state.flags.push(KANTO_FLAGS_DONE);
  }
}

/**
 * RestartWildEncounterImmunitySteps (ResetEncounterRateModifiers, wild_encounter.c:701): o acúmulo da taxa e os passos
 * de carência zeram ao carregar um mapa (LoadMapFromCameraTransition e LoadMapFromWarp, overworld.c:764 e :799) e ao
 * começar uma batalha (Task_BattleStart, battle_setup.c:205). O comportamento do bloco anterior continua.
 */
export function restartWildEncounterImmunitySteps(state: Pick<CampaignState, "encounter">): void {
  if (!state.encounter) return;
  state.encounter.buff = 0;
  state.encounter.steps = 0;
}

/**
 * Task_BattleStart (battle_setup.c:205-206): começar uma batalha do campo chama o RestartWildEncounterImmunitySteps e o
 * ClearPoisonStepCounter (VAR_POISON_STEP_COUNTER volta a 0; a contagem da amizade continua).
 */
export function battleStartCounters(state: Pick<CampaignState, "encounter" | "stepCounters">): void {
  restartWildEncounterImmunitySteps(state);
  if (state.stepCounters) state.stepCounters.poison = 0;
}

/** Quem está nas Day-Cares (Route 5 e Four Island): fora da equipe e do PC. */
export function daycareIds(state: CampaignState | undefined): number[] {
  if (!state) return [];
  return [...(state.daycare ? [state.daycare.pokemonId] : []), ...(state.eggDaycare?.mons.map((mon) => mon.pokemonId) ?? [])];
}
