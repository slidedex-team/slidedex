import type { ScriptHost } from "../script.js";
import { decorationOf } from "./secretBaseData.js";
import { placeName } from "./tvData.js";

/** Os programas de TV (tv.c, DoTVShow*): cada um é uma sequência de falas, e o que elas contam veio do que o treinador fez. */

export type ContestCategory = 0 | 1 | 2 | 3 | 4;

interface ShowData {
  FAN_CLUB_LETTER: { species: number; words: string[] };
  RECENT_HAPPENINGS: { words: string[] };
  PKMN_FAN_CLUB_OPINIONS: { species: number; nickname: string; question: number; friendship: number; words: string[] };
  NAME_RATER_SHOW: { species: number; nickname: string; random: number; randomSpecies: number };
  BRAVO_TRAINER_POKEMON_PROFILE: { species: number; nickname: string; category: ContestCategory; rank: number; move?: string; result: number; words: string[] };
  BRAVO_TRAINER_BATTLE_TOWER_PROFILE: { species: number; opponent: string; defeatedSpecies: number; fights: number; won: boolean; openLevel: boolean; response: number; words: string[] };
  CONTEST_LIVE_UPDATES: { category: ContestCategory; winningSpecies: number; losingSpecies: number; loser: string; round1: number; round2: number; winnerFlag: number; loserFlag: number; move: string };
  "3_CHEERS_FOR_POKEBLOCKS": { worst: string; flavor: number; sheen: number };
  BATTLE_UPDATE: { opponent: string; battleType: 0 | 1 | 2; move: string; species: number; foeSpecies: number };
  FAN_CLUB_SPECIAL: { idol: string; score: number; words: string[] };
  LILYCOVE_CONTEST_LADY: { nickname: string; category: ContestCategory; state: number };
  POKEMON_TODAY_CAUGHT: { species: number; nickname: string; balls: number; ball: string };
  SMART_SHOPPER: { map: string; items: { item: string; quantity: number; price: number }[]; sale: boolean };
  POKEMON_TODAY_FAILED: { species: number; foeSpecies: number; balls: number; outcome: number; map: string };
  FISHING_ADVICE: { bites: number; fails: number; species: number };
  WORLD_OF_MASTERS: { steps: number; caught: number; caughtSpecies: number; species: number; map: string };
  TODAYS_RIVAL_TRAINER: { map: string; dex: number; badges: number; silver: number; gold: number; battlePoints: number };
  TREND_WATCHER: { female: boolean; words: string[] };
  TREASURE_INVESTIGATORS: { item: string; map: string };
  FIND_THAT_GAMER: { game: "slots" | "roulette"; won: boolean; coins: number };
  BREAKING_NEWS: { map: string; species: number; foeSpecies: number; outcome: 0 | 1 | 2 | 3; ball?: string; balls?: number; move?: string };
  SECRET_BASE_VISIT: { decorations: string[]; level: number; species: number; move: string };
  LOTTO_WINNER: { prize: number; item: string };
  BATTLE_SEMINAR: { species: number; foeSpecies: number; move: string; others: string[]; better: string };
  TRAINER_FAN_CLUB: { words: string[] };
  CUTIES: { nickname: string; ribbons: number; ribbon: string };
  FRONTIER: { streak: number; facility: number; species: number[] };
  NUMBER_ONE: { action: number; count: number };
  SECRET_BASE_SECRETS: { owner: string; steps: number; item?: string; flags: number; saved?: number; picks?: number[] };
  SAFARI_FAN_CLUB: { caught: number; pokeblocks: number };
  MASS_OUTBREAK: { species: string; map: string; level: number; moves: string[]; days: number };
}

export type ShowKind = keyof ShowData;
export type ShowOf<K extends ShowKind> = { [P in K]: ShowData[P] & ShowCommon & { kind: P } }[K];
export type TvShow = ShowOf<ShowKind>;

interface ShowCommon {
  /** No ar: depois de assistido, só volta a passar na TV de outro treinador. */
  active: boolean;
  /** O treinador do programa: o nome e os 16 bits de baixo do OT ID. */
  name: string;
  trainerId: number;
  /** O número do programa no save de quem fez; vindo de outro treinador, "<jogador>:<número>". */
  id: string;
  /** Há quantos dias ele está desligado no save. */
  age?: number;
}

/** O que um passo mostra: as três variáveis de texto (undefined deixa a de antes), a fala e o passo seguinte ("done" acaba). */
interface Step {
  vars?: (string | number | undefined)[];
  /** O passo cuja fala aparece, quando não é o de agora; ou as palavras do Easy Chat no lugar da fala. */
  say?: string;
  next: number | "done";
}

interface Tools {
  host: ScriptHost;
  species(dex: number): string;
  move(id: string): string;
  item(id: string): string;
  random(n: number): number;
  /** GetRandomDifferentSpeciesSeenByPlayer */
  otherSeen(excluded: number): number;
}

interface Program<K extends ShowKind> {
  texts: string[];
  step(show: ShowOf<K>, state: number, tools: Tools): Step;
}

const numbered = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => prefix + String(index).padStart(2, "0"));
const labels = (prefix: string, names: string) => names.split(" ").map((name) => prefix + name);

const CATEGORY = ["Cool", "Beauty", "Cute", "Smart", "Tough"];
const RANK = ["Normal", "Super", "Hyper", "Master"];
const CONTEST = ["Coolness", "Beauty", "Cuteness", "Smartness", "Toughness"];
const FLAVOR = ["Spicy2", "Dry2", "Sweet2", "Bitter2", "Sour2"];
const contestName = (tools: Tools, category: ContestCategory) => word(tools, CONTEST[category] + "Contest");
const word = (tools: Tools, name: string) => tools.host.world.texts["gText_" + name] ?? "";
/** ConvertEasyChatWordsToString com 2 colunas e 2 linhas. */
const letter = (words: string[]) => words.slice(0, 2).join(" ") + "\\n" + words.slice(2, 4).join(" ");

/** GetRandomWordFromShow: a partir de um ponto sorteado, a primeira palavra que não está vazia. */
function someWord(words: string[], tools: Tools): string {
  const start = tools.random(words.length);
  return [...words.slice(start), ...words.slice(0, start)].find(Boolean) ?? "";
}

const accents: Record<string, number> = { " ": 0, é: 0x1b, "!": 0xab, "?": 0xac, ".": 0xad, "-": 0xae, "…": 0xb0, "“": 0xb1, "”": 0xb2, "‘": 0xb3, "'": 0xb4, "’": 0xb4, "♂": 0xb5, "♀": 0xb6, ",": 0xb8, "/": 0xba };
/** GetRandomNameRaterStateFromName: a soma das letras do apelido (charmap.txt) escolhe a leitura do nome. */
export function nameSum(name: string): number {
  let sum = 0;
  for (const char of name) {
    const code = char.charCodeAt(0);
    sum += /[A-Z]/.test(char) ? 0xbb + code - 65 : /[a-z]/.test(char) ? 0xd5 + code - 97 : /\d/.test(char) ? 0xa1 + code - 48 : (accents[char] ?? 0);
  }
  return sum & 7;
}

/** SecretBaseSecrets_GetStateByFlagNumber: o que o visitante fez, na ordem dos bits de SECRET_BASE_USED_*. */
const SECRET_ACTIONS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42];
const secretActions = (flags: number) => SECRET_ACTIONS.filter((_, bit) => (flags >>> bit) & 1);

/** Um sorteio diferente dos que já saíram (o jogo sorteia até sair outro). */
function freshPick(count: number, taken: number[], tools: Tools): number {
  let pick = tools.random(count);
  for (let guard = 0; taken.includes(pick) && guard < 0xffff; guard++) pick = tools.random(count);
  return pick;
}

const RIBBON_STATES = ["CHAMPION", "COOL", "BEAUTY", "CUTE", "SMART", "TOUGH", "WINNING", "VICTORY", "ARTIST", "EFFORT"];
const isFerry = (map: string) => /^MAP_SS_TIDAL_/.test(map);
const bit = (flag: number) => Math.log2(flag);

const PROGRAMS: { [K in ShowKind]: Program<K> } = {
  FAN_CLUB_LETTER: {
    texts: numbered("gTVFanClubText", 8),
    step(show, state, tools) {
      switch (state) {
        case 0:
          return { vars: [show.name, tools.species(show.species)], next: 50 };
        case 1: {
          const pick = tools.random(4) + 1;
          return { next: pick === 1 ? 2 : pick + 2 };
        }
        case 2:
          return { next: 51 };
        case 3:
          return { next: 4 + tools.random(3) };
        case 7:
          return { vars: [undefined, undefined, tools.random(31) + 70], next: "done" };
        case 50:
        case 51:
          return { say: letter(show.words), next: state === 50 ? 1 : 3 };
        default:
          return { vars: [undefined, undefined, someWord(show.words, tools)], next: 7 };
      }
    },
  },
  RECENT_HAPPENINGS: {
    texts: numbered("gTVRecentHappeningsText", 6),
    step(show, state, tools) {
      if (state === 0) return { vars: [show.name, undefined, someWord(show.words, tools)], next: 50 };
      if (state === 50) return { say: letter(show.words), next: 1 };
      if (state === 1) return { next: 2 + tools.random(3) };
      return { next: state === 5 ? "done" : 5 };
    },
  },
  PKMN_FAN_CLUB_OPINIONS: {
    texts: numbered("gTVFanClubOpinionsText", 5),
    step(show, state, tools) {
      const species = tools.species(show.species);
      if (state === 0) return { vars: [show.name, species, show.nickname], next: show.question + 1 };
      if (state === 4) return { vars: [show.name, undefined, show.words[1] ?? ""], next: "done" };
      return { vars: [show.name, species, show.words[0] ?? ""], next: 4 };
    },
  },
  NAME_RATER_SHOW: {
    texts: numbered("gTVNameRaterText", 19),
    step(show, state, tools) {
      const letters = [...show.nickname];
      if (state === 0) return { vars: [show.name, tools.species(show.species), show.nickname], next: nameSum(show.nickname) + 1 };
      if (state <= 8) return { ...(state === 2 ? { vars: [show.name] } : {}), next: 9 + show.random };
      // o passo 12 cai direto no 18: os exemplos de apelido (13 a 17) ficaram fora do jogo em inglês
      if (state <= 11) return { vars: [show.nickname, letters[0], letters[1]], next: 18 };
      return { vars: [show.nickname], next: "done" };
    },
  },
  BRAVO_TRAINER_POKEMON_PROFILE: {
    texts: numbered("gTVBravoTrainerText", 9),
    step(show, state, tools) {
      const species = tools.species(show.species);
      const category = word(tools, CATEGORY[show.category]!);
      switch (state) {
        case 0:
          return { vars: [show.name, category, word(tools, RANK[show.rank]!)], next: show.nickname === species ? 8 : 1 };
        case 1:
          return { vars: [species, show.nickname, category], next: 2 };
        case 2:
          return { vars: [show.name], next: show.result === 0 ? 3 : 4 };
        case 3:
        case 4:
          return { vars: [show.name, show.words[0] ?? "", show.result + 1], next: 5 };
        case 5:
          return { vars: [show.name, category, show.words[1] ?? ""], next: show.move ? 6 : 7 };
        case 6:
          return { vars: [species, tools.move(show.move!), show.words[1] ?? ""], next: 7 };
        case 7:
          return { vars: [show.name, species], next: "done" };
        default:
          return { vars: [species], next: 2 };
      }
    },
  },
  BRAVO_TRAINER_BATTLE_TOWER_PROFILE: {
    texts: labels("BravoTrainerBattleTower_Text_", "Intro NewRecord Lost Won LostFinal Satisfied Unsatisfied None1 None2 None3 None4 Response ResponseSatisfied ResponseUnsatisfied Outro"),
    step(show, state, tools) {
      const opinion = show.response === 0 ? 5 : 6;
      const quote = show.words[0] ?? "";
      switch (state) {
        case 0:
          return { vars: [show.name, tools.species(show.species)], next: show.fights >= 7 ? 1 : 2 };
        case 1:
          return { vars: [word(tools, show.openLevel ? "OpenLevel" : "Lv50"), show.fights], next: show.won ? 3 : 4 };
        case 2:
          return { vars: [show.opponent, show.fights + 1], next: opinion };
        case 3:
        case 4:
          return { vars: [show.opponent, tools.species(show.defeatedSpecies)], next: opinion };
        case 5:
        case 6:
          return { vars: [show.opponent], next: 11 };
        case 11:
          return { vars: [quote], next: show.response === 0 ? 12 : 13 };
        case 12:
        case 13:
          return { vars: [quote, show.name, show.opponent], next: 14 };
        default:
          return { vars: [show.name, tools.species(show.species)], next: "done" };
      }
    },
  },
  CONTEST_LIVE_UPDATES: {
    texts: labels("ContestLiveUpdates_Text_", "Intro WonBothRounds BetterRound2 EqualRounds BetterRound1 GotNervous StartledFoes UsedCombo ExcitingAppeal WasCool WasBeautiful WasCute WasSmart WasTough VeryExcitingAppeal VeryCool VeryBeautiful VeryCute VerySmart VeryTough TookBreak GotStartled MoveWonderful TalkAboutAnotherMon FailedToAppeal LastInBothRounds NotExcitingEnough LostAfterWinningRound1 NeverExciting LostBySmallMargin RepeatedAppeals ValiantEffortButLost Outro"),
    step(show, state, tools) {
      const winner = tools.species(show.winningSpecies);
      const loser = tools.species(show.losingSpecies);
      // CONTESTLIVE_FLAG_*: o que o vencedor e o perdedor fizeram de mais marcante
      const appeal = [8, 5, 14, 7, 6, 20, 21, 22][bit(show.winnerFlag)]!;
      if (state === 0) return { vars: [contestName(tools, show.category), winner, show.name], next: show.round1 === show.round2 ? (show.round1 === 0 ? 1 : 3) : show.round1 > show.round2 ? 2 : 4 };
      if (state === 3) return { vars: [undefined, winner, show.name], next: appeal };
      if (state === 4) return { vars: [word(tools, CATEGORY[show.category]!), winner], next: appeal };
      if (state <= 2) return { vars: [undefined, winner], next: appeal };
      if (state === 8 || state === 14) return { vars: [undefined, winner], next: state + 1 + show.category };
      if (state === 22) return { vars: [undefined, winner, tools.move(show.move)], next: 23 };
      if (state < 23) return { vars: [undefined, winner], next: 23 };
      if (state === 23) return { vars: [winner, show.loser, loser], next: [31, 30, 29, 28, 27, 26, 25, 24][bit(show.loserFlag)]! };
      if (state === 24) return { vars: [loser], next: 32 };
      if (state === 25) return { vars: [show.loser, loser], next: 32 };
      if (state === 28) return { next: 32 };
      if (state === 29) return { vars: [show.name, winner, show.loser], next: 32 };
      if (state === 32) return { vars: [show.name, winner], next: "done" };
      return { vars: [show.loser], next: 32 };
    },
  },
  "3_CHEERS_FOR_POKEBLOCKS": {
    texts: numbered("gTV3CheersForPokeblocksText", 6),
    step(show, state, tools) {
      const flavor = word(tools, FLAVOR[show.flavor]!);
      switch (state) {
        case 0:
          return { vars: [show.name], next: show.sheen > 20 ? 1 : 3 };
        case 1:
          return { vars: [flavor, word(tools, show.sheen > 24 ? "Excellent" : show.sheen > 22 ? "VeryGood" : "Good"), show.name], next: 2 };
        case 2:
          return { vars: [show.worst], next: 5 };
        case 3:
          return { vars: [flavor, word(tools, show.sheen > 16 ? "SoSo" : show.sheen > 13 ? "Bad" : "TheWorst"), show.name], next: 4 };
        case 4:
          return { vars: [show.worst, show.name], next: 5 };
        default:
          return { next: "done" };
      }
    },
  },
  BATTLE_UPDATE: {
    texts: numbered("gTVPokemonBattleUpdateText", 8),
    step(show, state, tools) {
      switch (state) {
        case 0:
          return { next: show.battleType === 2 ? 5 : 1 };
        case 1:
          return { vars: [show.name, show.opponent, word(tools, show.battleType === 0 ? "Single" : "Double")], next: 2 };
        case 2:
        case 6:
          return { vars: [show.name, tools.species(show.species), tools.move(show.move)], next: state + 1 };
        case 3:
          return { vars: [show.opponent, tools.species(show.foeSpecies)], next: 4 };
        case 4:
          return { vars: [show.name, show.opponent], next: "done" };
        case 5:
          return { vars: [show.name, show.opponent], next: 6 };
        default:
          return { vars: [show.name, show.opponent, tools.species(show.foeSpecies)], next: "done" };
      }
    },
  },
  FAN_CLUB_SPECIAL: {
    texts: numbered("gTVTrainerFanClubSpecialText", 6),
    step(show, state) {
      if (state === 0) return { vars: [show.idol, show.name, show.words[0] ?? ""], next: show.score >= 90 ? 1 : show.score >= 70 ? 2 : show.score >= 30 ? 3 : 4 };
      if (state === 5) return { vars: [show.idol, show.name, show.words[0] ?? ""], next: "done" };
      return { vars: [show.idol, show.name, show.score], next: 5 };
    },
  },
  LILYCOVE_CONTEST_LADY: {
    texts: labels("ContestLadyShow_Text_", "Intro Won Lost LostBadly"),
    step(show, state, tools) {
      // CONTEST_LADY_NORMAL 0, GOOD 1, BAD 2
      if (state === 0) return { vars: [contestName(tools, show.category)], next: show.state === 1 ? 1 : show.state === 0 ? 2 : 3 };
      return { vars: [undefined, show.nickname, state === 3 ? undefined : show.name], next: "done" };
    },
  },
  POKEMON_TODAY_CAUGHT: {
    texts: numbered("gTVPokemonTodaySuccessfulText", 12),
    step(show, state, tools) {
      const species = tools.species(show.species);
      const all = [show.name, species, show.nickname];
      switch (state) {
        case 0:
          return { vars: all, next: show.ball === "ITEM_MASTER_BALL" ? 5 : 1 };
        case 1:
          return { next: 2 };
        case 2:
          return { vars: [undefined, tools.item(show.ball), show.balls], next: show.balls < 4 ? 3 : 4 };
        case 3:
          return { vars: all, next: 6 };
        case 4:
          return { next: 6 };
        case 5:
          return { vars: [show.name, species], next: 6 };
        case 6:
          return { vars: all, next: 7 + tools.random(4) };
        case 7:
        case 8:
          return { vars: [species, show.nickname, tools.species(tools.otherSeen(show.species))], next: 11 };
        case 9:
        case 10:
          return { vars: [species, show.nickname], next: 11 };
        default:
          return { next: "done" };
      }
    },
  },
  SMART_SHOPPER: {
    texts: labels("SmartShopper_Text_", "Intro ClerkNormal RandomComment1 RandomComment2 RandomComment3 RandomComment4 SecondItem ThirdItem DuringSale OutroNormal IsVIP ClerkMax OutroMax"),
    step(show, state, tools) {
      const [first, second, third] = show.items;
      const next = show.sale ? 8 : 9;
      switch (state) {
        case 0:
          return { vars: [show.name, placeName(tools.host.world, show.map)], next: first!.quantity >= 255 ? 11 : 1 };
        case 1:
          return { vars: [show.name, tools.item(first!.item), first!.quantity], next: 2 + tools.random(4) };
        case 2:
        case 3:
        case 4:
        case 5:
          return { ...(state === 3 ? { vars: [undefined, undefined, first!.quantity + 1] } : {}), next: second ? 6 : 10 };
        case 6:
          return { vars: [undefined, tools.item(second!.item), second!.quantity], next: third ? 7 : next };
        case 7:
          return { vars: [undefined, tools.item(third!.item), third!.quantity], next };
        case 8:
          return { next: first!.quantity >= 255 ? 12 : 9 };
        case 9: {
          const total = show.items.reduce((sum, entry) => sum + entry.price * entry.quantity, 0);
          return { vars: [undefined, show.sale ? total >> 1 : total], next: "done" };
        }
        case 10:
          return { next };
        case 11:
          return { vars: [show.name, tools.item(first!.item)], next: show.sale ? 8 : 12 };
        default:
          return { vars: [show.name], next: "done" };
      }
    },
  },
  POKEMON_TODAY_FAILED: {
    texts: numbered("gTVPokemonTodayFailedText", 7),
    step(show, state, tools) {
      switch (state) {
        case 0:
          return { vars: [show.name, tools.species(show.species)], next: 1 };
        case 1:
          return { vars: [show.name, placeName(tools.host.world, show.map), tools.species(show.foeSpecies)], next: show.outcome === 1 ? 3 : 2 };
        case 2:
        case 3:
          return { vars: [show.name, show.balls], next: tools.random(3) === 0 ? 5 : 4 };
        case 6:
          return { next: "done" };
        default:
          return { vars: [show.name], next: 6 };
      }
    },
  },
  FISHING_ADVICE: {
    texts: numbered("gTVPokemonAnglerText", 2),
    step(show, state, tools) {
      const failed = show.bites < show.fails;
      return { vars: [show.name, tools.species(show.species), failed ? show.fails : show.bites], say: "gTVPokemonAnglerText0" + (failed ? 0 : 1), next: "done" };
    },
  },
  WORLD_OF_MASTERS: {
    texts: numbered("gTVWorldOfMastersText", 3),
    step(show, state, tools) {
      if (state === 0) return { vars: [show.name, show.steps, show.caught], next: 1 };
      if (state === 1) return { vars: [tools.species(show.species)], next: 2 };
      return { vars: [show.name, placeName(tools.host.world, show.map), tools.species(show.caughtSpecies)], next: "done" };
    },
  },
  TODAYS_RIVAL_TRAINER: {
    texts: numbered("gTVTodaysRivalTrainerText", 11),
    step(show, state, tools) {
      const { world, state: save } = tools.host;
      const mapsec = (world.maps[show.map] as { mapsec?: string } | undefined)?.mapsec;
      const frontier = save.flags.includes("FLAG_LANDMARK_BATTLE_FRONTIER");
      const symbols = frontier ? (show.silver || show.gold ? 4 : 3) : 6;
      switch (state) {
        case 0:
          return { next: mapsec === "MAPSEC_SECRET_BASE" ? 8 : mapsec === "MAPSEC_DYNAMIC" ? (isFerry(show.map) ? 10 : 9) : 7 };
        case 7:
          return { vars: [show.name, show.dex, placeName(world, show.map)], next: show.badges ? 1 : 2 };
        case 8:
        case 9:
        case 10:
          return { vars: [show.name, show.dex], next: show.badges ? 1 : 2 };
        case 1:
          return { vars: [show.badges], next: symbols };
        case 2:
          return { next: symbols };
        case 3:
          return { next: show.battlePoints ? 5 : 6 };
        case 4:
          return { vars: [show.gold, show.silver], next: show.battlePoints ? 5 : 6 };
        case 5:
          return { vars: [show.battlePoints], next: 6 };
        default:
          return { vars: [show.name], next: "done" };
      }
    },
  },
  TREND_WATCHER: {
    texts: labels("TrendWatcher_Text_", "Intro MaleTaughtMePhrase FemaleTaughtMePhrase PhraseWasHopeless MaleTellMeBigger FemaleTellMeBigger Outro"),
    step(show, state) {
      const [first = "", second = ""] = show.words;
      if (state === 0) return { vars: [first, second], next: show.female ? 2 : 1 };
      if (state === 3) return { vars: [first, second], next: show.female ? 5 : 4 };
      if (state === 6) return { vars: [first, second], next: "done" };
      return { vars: [first, second, show.name], next: state < 3 ? 3 : 6 };
    },
  },
  TREASURE_INVESTIGATORS: {
    texts: numbered("gTVHoennTreasureInvestigatorsText", 3),
    step(show, state, tools) {
      const item = tools.item(show.item);
      if (state === 0) return { vars: [item], next: isFerry(show.map) ? 2 : 1 };
      return { vars: [item, show.name, state === 1 ? placeName(tools.host.world, show.map) : undefined], next: "done" };
    },
  },
  FIND_THAT_GAMER: {
    texts: numbered("gTVFindThatGamerText", 4),
    step(show, state, tools) {
      const game = word(tools, (show.game === "slots") === (state !== 3) ? "Slots" : "Roulette");
      if (state === 0) return { vars: [show.name, game], next: show.won ? 1 : 2 };
      if (state === 3) return { vars: [show.name, game], next: "done" };
      return { vars: [show.name, game, show.coins], next: state === 1 ? "done" : 3 };
    },
  },
  BREAKING_NEWS: {
    texts: numbered("gTVBreakingNewsText", 13),
    step(show, state, tools) {
      const foe = tools.species(show.foeSpecies);
      const mon = tools.species(show.species);
      const place = placeName(tools.host.world, show.map);
      switch (state) {
        case 0:
          return { next: show.outcome === 0 ? 1 : 5 };
        case 1:
        case 5:
          return { vars: [show.name, foe, place], next: state + 1 };
        case 2:
          return { vars: [show.name, foe, mon], next: 3 };
        case 3:
          return { vars: [show.balls ?? 0, tools.item(show.ball ?? "ITEM_POKE_BALL")], next: 4 };
        case 4:
          return { vars: [show.name, place], next: "done" };
        case 6:
          return { vars: [show.name, foe, mon], next: show.outcome === 1 ? (show.move ? 7 : 12) : show.outcome === 2 ? 9 : 10 };
        case 7:
          return { vars: [tools.move(show.move!), mon], next: 8 };
        case 12:
          return { vars: [show.name, foe, mon], next: 8 };
        case 8:
          return { vars: [show.name, place], next: 11 };
        case 9:
        case 10:
          return { vars: [show.name, foe, place], next: 11 };
        default:
          return { vars: [show.name], next: "done" };
      }
    },
  },
  SECRET_BASE_VISIT: {
    texts: numbered("gTVSecretBaseVisitText", 14),
    step(show, state, tools) {
      const decoration = (index: number) => decorationOf(show.decorations[index] ?? "")?.name ?? "";
      const count = show.decorations.length;
      switch (state) {
        case 0:
          return { vars: [show.name], next: count ? 1 : 2 };
        case 1:
          return { vars: [undefined, decoration(0)], next: count === 1 ? 4 : 3 };
        case 3:
          return { vars: [undefined, decoration(1)], next: 9 - count };
        case 5:
          return { vars: [undefined, decoration(2), decoration(3)], next: 8 };
        case 6:
          return { vars: [undefined, decoration(2)], next: 8 };
        case 2:
        case 4:
        case 7:
          return { next: 8 };
        case 8:
          return { vars: [show.name], next: show.level < 25 ? 12 : show.level < 50 ? 11 : show.level < 70 ? 10 : 9 };
        case 13:
          return { next: "done" };
        default:
          return { vars: [show.name, tools.species(show.species), tools.move(show.move)], next: 13 };
      }
    },
  },
  LOTTO_WINNER: {
    texts: ["gTVPokemonLotteryWinnerFlashReportText00"],
    step: (show, _, tools) => ({ vars: [show.name, word(tools, ["Jackpot", "First", "Second"][show.prize] ?? "Third"), tools.item(show.item)], next: "done" }),
  },
  BATTLE_SEMINAR: {
    texts: numbered("gTVThePokemonBattleSeminarText", 7),
    step(show, state, tools) {
      const others = show.others.map(tools.move);
      switch (state) {
        case 0:
          return { vars: [show.name, tools.species(show.species), tools.species(show.foeSpecies)], next: 1 };
        case 1:
          return { vars: [show.name, tools.species(show.foeSpecies), tools.move(show.move)], next: 2 };
        case 2:
          return { vars: [tools.species(show.species)], next: others.length ? 6 - others.length : 6 };
        case 3:
        case 4:
          return { vars: others, next: 6 };
        case 5:
          return { vars: [undefined, others[0]], next: 6 };
        default:
          return { vars: [tools.move(show.better), tools.move(show.move)], next: "done" };
      }
    },
  },
  TRAINER_FAN_CLUB: {
    texts: numbered("gTVTrainerFanClubText", 12),
    step(show, state) {
      if (state === 0) return { vars: [show.name], next: (show.trainerId % 10) + 1 };
      if (state === 11) return { vars: [show.name, show.words[0] ?? "", show.words[1] ?? ""], next: "done" };
      return { next: 11 };
    },
  },
  CUTIES: {
    texts: labels("TVSpotTheCuties_Text_", "Intro RibbonsLow RibbonsMid RibbonsHigh RibbonIntro RibbonChampion RibbonCool RibbonBeauty RibbonCute RibbonSmart RibbonTough RibbonWinning RibbonVictory RibbonArtist RibbonEffort Outro"),
    step(show, state) {
      if (state === 0) return { vars: [show.name, show.nickname], next: show.ribbons < 10 ? 1 : show.ribbons < 20 ? 2 : 3 };
      if (state < 4) return { vars: [show.name, show.nickname, show.ribbons], next: 4 };
      if (state === 4) return { vars: [undefined, show.nickname], next: 5 + Math.max(0, RIBBON_STATES.indexOf(show.ribbon)) };
      if (state === 15) return { next: "done" };
      return { vars: [undefined, show.nickname], next: 15 };
    },
  },
  FRONTIER: {
    texts: numbered("gTVPokemonNewsBattleFrontierText", 19),
    step(show, state, tools) {
      const mons = show.species.map(tools.species);
      if (state === 0) return { next: show.facility };
      if (state <= 13) return { vars: [show.name, show.streak], next: state === 2 ? 16 : state === 3 || state === 4 ? 15 : 14 };
      if (state === 14 || state === 16) return { vars: mons.slice(0, 3), next: state === 14 ? 18 : 17 };
      if (state === 15) return { vars: mons.slice(0, 2), next: 18 };
      if (state === 17) return { vars: [mons[3]], next: 18 };
      return { vars: [show.name], next: "done" };
    },
  },
  NUMBER_ONE: {
    texts: numbered("gTVWhatsNo1InHoennTodayText", 9),
    step(show, state) {
      if (state === 0) return { vars: [show.name], next: show.action + 1 };
      if (state === 8) return { vars: [show.name], next: "done" };
      return { vars: [show.name, show.count], next: 8 };
    },
  },
  SECRET_BASE_SECRETS: {
    texts: labels("TVSecretBaseSecrets_Text_", "Intro WhatWillPlayerDoNext1 WhatWillPlayerDoNext2 TookXStepsBeforeLeaving BaseFailedToInterestPlayer PlayerEnjoyedBase PlayerHugeFanOfBase Outro StoppedMoving1 StoppedMoving2 UsedChair UsedBalloon UsedTent UsedPlant UsedGoldShield UsedSilverShield UsedGlassOrnament UsedTV UsedMudBall UsedBag UsedCushion HitCushion HuggedCushion BattledWon BattledLost DeclinedBattle UsedPoster UsedNoteMat BattledDraw UsedSpinMat UsedSandOrnament UsedDesk UsedBrick UsedSolidBoard UsedFence UsedGlitterMat UsedTire UsedStand BrokeDoor UsedDoll UsedSlide UsedSlideButDidntGoDown UsedJumpMat"),
    step(show, state, tools) {
      const actions = secretActions(show.flags);
      const both = [show.owner, show.name];
      const pick = (saved: number) => {
        const index = freshPick(actions.length, show.picks ?? [], tools);
        show.picks = [...(show.picks ?? []), index];
        show.saved = saved;
        return actions[index]!;
      };
      switch (state) {
        case 0:
          show.picks = [];
          return { vars: both, next: actions.length ? pick(1) : 8 };
        case 1:
          return { vars: [undefined, show.name], next: actions.length === 1 ? 9 : pick(2) };
        case 2:
          return { vars: [undefined, show.name], next: actions.length === 2 ? 9 : pick(3) };
        case 3:
          return { vars: [...both, show.steps], next: show.steps <= 30 ? 4 : show.steps <= 100 ? 5 : 6 };
        case 4:
        case 5:
        case 6:
          return { vars: both, next: 7 };
        case 7:
          return { vars: both, next: "done" };
        case 8:
        case 9:
          return { next: 3 };
        case 19:
          return { vars: [undefined, tools.item(show.item ?? "")], next: show.saved! };
        case 20:
          return { next: show.trainerId & 1 ? 22 : 21 };
        default:
          return { next: show.saved! };
      }
    },
  },
  SAFARI_FAN_CLUB: {
    texts: numbered("gTVSafariFanClubText", 11),
    step(show, state) {
      switch (state) {
        case 0:
          return { next: show.caught === 0 ? 6 : show.caught < 4 ? 5 : 1 };
        case 1:
          return { vars: [show.name, show.caught], next: show.pokeblocks ? 2 : 3 };
        case 2:
          return { vars: [undefined, show.pokeblocks], next: 4 };
        case 3:
          return { next: 4 };
        case 5:
          return { vars: [show.name, show.caught], next: show.pokeblocks ? 7 : 8 };
        case 6:
          return { vars: [show.name], next: show.pokeblocks ? 7 : 8 };
        case 7:
          return { vars: [undefined, show.pokeblocks], next: 9 };
        case 8:
          return { next: 9 };
        case 10:
          return { next: "done" };
        default:
          return { vars: [show.name], next: 10 };
      }
    },
  },
  MASS_OUTBREAK: {
    texts: ["gTVMassOutbreakText00"],
    step: (show, _, tools) => ({ vars: [placeName(tools.host.world, show.map), tools.species(tools.host.speciesDex(show.species) ?? 0)], next: "done" }),
  },
};

/** Um passo do programa: a fala e o passo seguinte. As variáveis de texto ficam em state.strVars, como no jogo. */
export function showStep(show: TvShow, state: number, tools: Tools): { text: string; next: number | "done" } {
  const program = PROGRAMS[show.kind] as unknown as Program<ShowKind>;
  const { vars = [], say, next } = program.step(show, state, tools);
  vars.forEach((value, index) => {
    if (value !== undefined) tools.host.state.strVars["STR_VAR_" + (index + 1)] = String(value);
  });
  const { texts } = tools.host.world;
  return { text: say === undefined ? (texts[program.texts[state]!] ?? "") : (texts[say] ?? say), next };
}

/** As espécies que o programa mostra: quem ainda não viu alguma delas não assiste (DeactivateShowsWithUnseenSpecies). */
export function showSpecies(show: TvShow): number[] {
  switch (show.kind) {
    case "CONTEST_LIVE_UPDATES":
      return [show.winningSpecies, show.losingSpecies];
    case "BATTLE_UPDATE":
    case "POKEMON_TODAY_FAILED":
    case "BREAKING_NEWS":
    case "BATTLE_SEMINAR":
      return [show.species, show.foeSpecies];
    case "NAME_RATER_SHOW":
      return [show.species, show.randomSpecies];
    case "BRAVO_TRAINER_BATTLE_TOWER_PROFILE":
      return [show.species, show.defeatedSpecies];
    case "WORLD_OF_MASTERS":
      return [show.species, show.caughtSpecies];
    case "FAN_CLUB_LETTER":
    case "PKMN_FAN_CLUB_OPINIONS":
    case "BRAVO_TRAINER_POKEMON_PROFILE":
    case "POKEMON_TODAY_CAUGHT":
    case "FISHING_ADVICE":
    case "SECRET_BASE_VISIT":
      return [show.species];
    case "FRONTIER":
      return show.species;
    default:
      return [];
  }
}
