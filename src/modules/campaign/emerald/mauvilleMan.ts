import { MOVE_NAMES_BY_ID } from "../../../domain/battle/ai/scripts.generated.js";
import { getVar, hasFlag, pauseScript, pushScriptText, scriptText, scriptValue, type ScriptHost } from "../script.js";
import type { CampaignState, ScriptPause } from "../state.js";
import { DECOR_CATEGORIES, addDecoration, decorationArg, decorationsIn, decorationsInUse, removeDecoration } from "./decorations.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { DECORATIONS } from "./secretBaseData.js";
import { gameStat } from "./tv.js";
import { randomWord, wordsIn, wordText } from "./vocabulary.js";

/** mauville_old_man.c e trader.c: o velhinho do Centro Pokémon de Mauville, que é um de cinco. */

export interface Tale {
  /** GAME_STAT_* que virou lenda. */
  stat: string;
  name: string;
  value: number;
}

export type OldMan =
  | { kind: "bard"; /** As quatro linhas da música. */ song?: string[]; /** newSongLyrics: a letra que o jogador acabou de escrever. */ draft?: string[]; changed?: true }
  | { kind: "hipster"; taught?: true }
  | { kind: "trader"; traded?: true; offers: { name: string; decoration: string }[] }
  | { kind: "storyteller"; recorded?: true; tales: Tale[] }
  | { kind: "giddy"; told: number; /** As palavras sorteadas; sem uma, ele faz uma das perguntas dele. */ words: (string | null)[]; questions: number[]; asked: number };

type ManOf<Kind extends OldMan["kind"]> = Extract<OldMan, { kind: Kind }>;

/** MAUVILLE_MAN_* */
const MEN = ["bard", "hipster", "trader", "storyteller", "giddy"] as const;

/** sDefaultBardSongLyrics, em duas estrofes de duas linhas. */
const DEFAULT_SONG = ["SACODE ISSO", "E FAZ", "A DANÇA", "DA DIETA"];

/** sDefaultTraderNames e sDefaultTraderDecorations */
const DEFAULT_OFFERS = [["Tristan", "DECOR_DUSKULL_DOLL"], ["Philip", "DECOR_BALL_CUSHION"], ["Dennis", "DECOR_TIRE"], ["Roberto", "DECOR_PRETTY_FLOWERS"]] as const;

const TALES_MAX = 4;
/** sStorytellerStories: o número do jogador, o rótulo dos textos e o mínimo para virar lenda. */
const STORIES: readonly (readonly [stat: string, text: string, least?: number])[] = [
  ["SAVED_GAME", "SavedGame"], ["STARTED_TRENDS", "TrendsStarted"], ["PLANTED_BERRIES", "BerriesPlanted"], ["TRADED_BIKES", "BikeTrades"],
  ["GOT_INTERVIEWED", "Interviews"], ["TRAINER_BATTLES", "TrainerBattles"], ["POKEMON_CAPTURES", "PokemonCaught"], ["FISHING_ENCOUNTERS", "FishingPokemonCaught"],
  ["HATCHED_EGGS", "EggsHatched"], ["EVOLVED_POKEMON", "PokemonEvolved"], ["USED_POKECENTER", "UsedPokemonCenter"], ["RESTED_AT_HOME", "RestedAtHome"],
  ["ENTERED_SAFARI_ZONE", "SafariGames"], ["USED_CUT", "UsedCut"], ["USED_ROCK_SMASH", "UsedRockSmash"], ["MOVED_SECRET_BASE", "MovedBases"],
  ["USED_SPLASH", "UsedSplash"], ["USED_STRUGGLE", "UsedStruggle"], ["SLOT_JACKPOTS", "SlotJackpots"], ["CONSECUTIVE_ROULETTE_WINS", "RouletteWins", 2],
  ["ENTERED_BATTLE_TOWER", "BattleTowerChallenges"], ["POKEBLOCKS", "MadePokeblocks"], ["ENTERED_CONTEST", "EnteredContests"], ["WON_CONTEST", "WonContests"],
  ["SHOPPED", "TimesShopped"], ["USED_ITEMFINDER", "UsedItemFinder"], ["GOT_RAINED_ON", "TimesRained"], ["CHECKED_POKEDEX", "CheckedPokedex"],
  ["RECEIVED_RIBBONS", "ReceivedRibbons"], ["JUMPED_DOWN_LEDGES", "LedgesJumped"], ["WATCHED_TV", "TVWatched"], ["CHECKED_CLOCK", "CheckedClock"],
  ["WON_POKEMON_LOTTERY", "WonLottery"], ["USED_DAYCARE", "UsedDaycare"], ["RODE_CABLE_CAR", "RodeCableCar"], ["ENTERED_HOT_SPRINGS", "HotSprings"],
];
/** O rótulo do título, da ação ou da história de um número (GetStoryByStat: sem ele, a última da tabela). */
export const storyLabel = (stat: string, part: "Title" | "Action" | "Story"): string => "MauvilleCity_PokemonCenter_1F_Text_" + (STORIES.find(([name]) => name === stat) ?? STORIES.at(-1)!)[1] + part;

const GIDDY_TALES = 10;
const ADJECTIVES = ["SoPretty", "SoDarling", "SoRelaxed", "SoSunny", "SoDesirable", "SoExciting", "SoAmusing", "SoMagical"];
const QUESTIONS = ["ISoWantToGoOnAVacation", "IBoughtCrayonsWith120Colors", "WouldntItBeNiceIfWeCouldFloat", "WhenYouWriteOnASandyBeach", "WhatsTheBottomOfTheSeaLike", "WhenYouSeeTheSettingSunDoesIt", "LyingBackInTheGreenGrass", "SecretBasesAreSoWonderful"];
const MOVES = MOVE_NAMES_BY_ID.slice(1);
/** EC_GROUP_POKEMON_NATIONAL: os de Kanto e de Johto. */
const NATIONAL_WORDS = 251;

function newOldMan(kind: OldMan["kind"]): OldMan {
  switch (kind) {
    case "trader":
      return { kind, offers: DEFAULT_OFFERS.map(([name, decoration]) => ({ name, decoration })) };
    case "storyteller":
      return { kind, tales: [] };
    case "giddy":
      return { kind, told: 0, words: [], questions: [], asked: 0 };
    default:
      return { kind };
  }
}

/** SetMauvilleOldMan: o último algarismo do ID do treinador diz qual dos cinco aparece. */
export const oldManOf = (host: Pick<ScriptHost, "state" | "trainerId">): OldMan => (host.state.oldMan ??= newOldMan(MEN[(((host.trainerId ?? 0) & 0xffff) % 10) >> 1]!));

function man<Kind extends OldMan["kind"]>(host: Pick<ScriptHost, "state" | "trainerId">, kind: Kind): ManOf<Kind> {
  const now = oldManOf(host);
  return (now.kind === kind ? now : (host.state.oldMan = newOldMan(kind))) as ManOf<Kind>;
}

/** ResetMauvilleOldManFlag: depois da mistura de registros ele atende de novo. */
export function resetOldMan(now: OldMan): OldMan {
  switch (now.kind) {
    case "bard": {
      const { changed, draft, ...rest } = now;
      return rest;
    }
    case "hipster":
      return { kind: "hipster" };
    case "trader": {
      const { traded, ...rest } = now;
      return rest;
    }
    case "storyteller": {
      const { recorded, ...rest } = now;
      return rest;
    }
    case "giddy":
      return now;
  }
}

/** EASY_CHAT_TYPE_BARD_SONG: a janela começa com a letra de agora. */
export const bardSong = (state: CampaignState): readonly string[] => (state.oldMan?.kind === "bard" && state.oldMan.song) || DEFAULT_SONG;
export function draftSong(host: Pick<ScriptHost, "state" | "trainerId">, lines: string[]): void {
  man(host, "bard").draft = lines;
}

function sing(host: ScriptHost, lines: readonly string[]): void {
  const verses = [lines.slice(0, 2), lines.slice(2, 4)].map((verse) => verse.filter(Boolean).join("\\n")).filter(Boolean);
  pushScriptText(host, verses.map((verse) => "♪ " + verse + " ♪").join("\\p"));
}

/** UnlockRandomTrendySaying */
function teachSaying(host: ScriptHost): string | undefined {
  const known = (host.state.sayings ??= []);
  const unknown = wordsIn("TRENDY_SAYING").filter((label) => !known.includes(label));
  const label = unknown[random16(host) % Math.max(1, unknown.length)];
  if (label) known.push(label);
  return label && wordText(host, label);
}

const decorationNumber = (id: string): number => DECORATIONS.findIndex((decoration) => decoration.id === id) + 1;

/** Todas as decorações do jogador, por categoria, com onde cada uma está em uso. */
export const ownDecorations = (state: CampaignState): { id: string; name: string; category: string; used?: "base" | "room" }[] =>
  DECOR_CATEGORIES.flatMap(({ id: category, name }) => {
    const used = decorationsInUse(state, category);
    return decorationsIn(state, category).map((id, index) => ({ id, name: DECORATIONS[decorationNumber(id) - 1]!.name, category: name, ...(used[index] ? { used: used[index] } : {}) }));
  });

/** DecorationItemsMenuAction_Trade e ExitTraderMenu: a decoração que o jogador dá; sem ela, desistiu. */
export function offerDecoration(host: ScriptHost, index: number | undefined): void {
  const { state } = host;
  const chosen = index === undefined ? undefined : ownDecorations(state)[index];
  state.vars.VAR_0x8006 = !chosen ? 0 : chosen.used ? 0xffff : decorationNumber(chosen.id);
  if (!chosen || chosen.used) return;
  state.strVars.STR_VAR_3 = decorationArg(host, String(getVar(state, "VAR_0x8004")))?.name ?? "";
  state.strVars.STR_VAR_2 = chosen.name;
}

/** StorytellerRecordNewStat */
function recordTale(host: ScriptHost, teller: ManOf<"storyteller">, slot: number, stat: string): void {
  const value = gameStat(host.state, stat);
  teller.tales[slot] = { stat, name: host.playerName, value };
  host.state.strVars.STR_VAR_1 = String(value);
  host.state.strVars.STR_VAR_2 = scriptText(host, storyLabel(stat, "Action"));
}

/** StorytellerInitializeRandomStat: um número do jogador, sorteado, que ainda não é uma das lendas. */
function newTale(host: ScriptHost, teller: ManOf<"storyteller">): boolean {
  const order = [...STORIES];
  for (let index = 0; index < order.length; index++) {
    const a = random16(host) % order.length;
    const b = random16(host) % order.length;
    [order[a], order[b]] = [order[b]!, order[a]!];
  }
  const found = order.find(([stat, , least = 1]) => !teller.tales.some((tale) => tale.stat === stat) && gameStat(host.state, stat) >= least);
  if (!found) return false;
  teller.recorded = true;
  recordTale(host, teller, teller.tales.length < TALES_MAX ? teller.tales.length : Number(host.state.vars.SLIDEDEX_STORY) || 0, found[0]);
  return true;
}

/** InitGiddyTaleList */
async function newGiddyTales(host: ScriptHost, giddy: ManOf<"giddy">): Promise<void> {
  giddy.questions = QUESTIONS.map((_, index) => index);
  for (let index = 0; index < QUESTIONS.length; index++) {
    const other = random16(host) % (index + 1);
    [giddy.questions[index], giddy.questions[other]] = [giddy.questions[other]!, giddy.questions[index]!];
  }
  giddy.asked = 0;
  const seen = [...((await host.seenSpecies?.()) ?? [])];
  const pick = <T>(list: readonly T[]) => list[random16(host) % Math.max(1, list.length)];
  const pokemon = () => {
    const dex = pick(seen);
    return dex === undefined ? null : host.speciesName(dex);
  };
  const groups: { size: number; word: () => string | null }[] = [
    { size: seen.length, word: pokemon },
    { size: wordsIn("LIFESTYLE").length, word: () => randomWord(host, "LIFESTYLE") },
    { size: wordsIn("HOBBIES").length, word: () => randomWord(host, "HOBBIES") },
    { size: MOVES.length, word: () => host.moveName?.("MOVE_" + pick(MOVES)!.toUpperCase().replace(/-/g, "_")) ?? null },
    { size: hasFlag(host.state, "FLAG_SYS_NATIONAL_DEX") ? NATIONAL_WORDS : 0, word: () => host.speciesName((random16(host) % NATIONAL_WORDS) + 1) },
  ];
  const total = groups.reduce((sum, group) => sum + group.size, 0);
  let questions = 0;
  giddy.words = Array.from({ length: GIDDY_TALES }, (_, index) => {
    if (random16(host) % 10 < 3 && questions < QUESTIONS.length) {
      questions++;
      return null;
    }
    let left = random16(host) % total;
    // o laço do jogo compara a fala, e não o grupo: da sétima fala em diante a palavra é sempre um Pokémon
    const group = index < 6 ? groups.find(({ size }) => (left -= size) <= 0) : groups[0];
    return (group ?? groups[0]!).word();
  });
}

/** GenerateGiddyLine */
async function giddyLine(host: ScriptHost, giddy: ManOf<"giddy">): Promise<string> {
  if (giddy.told === 0) await newGiddyTales(host, giddy);
  const say = (label: string) => scriptText(host, "GiddyText_" + label);
  const word = giddy.words[giddy.told];
  const line = word ? word + say("Is") + say(ADJECTIVES[random16(host) % ADJECTIVES.length]!) + "\\n" + say("DontYouAgree").replace(/^\\n/, "") : say(QUESTIONS[giddy.questions[giddy.asked++ % QUESTIONS.length]!]!);
  giddy.told = random16(host) % 10 === 0 ? GIDDY_TALES : giddy.told + 1;
  return line;
}

export type ListPick = NonNullable<Extract<ScriptPause, { kind: "choice" }>["pick"]>;

/** Task_StoryListMenu e Task_HandleGetDecorationMenuInput: o que a escolha da lista grava. */
export function pickFromOldMan(host: ScriptHost, list: ListPick, answer: number): void {
  const { state } = host;
  if (list === "tale") {
    const chosen = answer < man(host, "storyteller").tales.length;
    state.vars.VAR_RESULT = chosen ? 1 : 0;
    if (chosen) state.vars.SLIDEDEX_STORY = answer;
    return;
  }
  const offer = man(host, "trader").offers[answer];
  state.vars.VAR_0x8004 = offer ? decorationNumber(offer.decoration) : 0;
  if (!offer) return;
  state.vars.VAR_0x8005 = answer;
  state.strVars.STR_VAR_1 = offer.name;
}

export const MAUVILLE_MAN_PART: EmeraldPart = {
  async special({ host, state, run }, name, result) {
    const answer = (value: boolean | number) => {
      state.vars.VAR_RESULT = Number(value);
      return "next" as const;
    };
    switch (name) {
      case "SetMauvilleOldManObjEventGfx":
        state.vars.VAR_OBJ_GFX_ID_0 = "OBJ_EVENT_GFX_BARD";
        return "next";
      case "Script_GetCurrentMauvilleMan":
        return answer(MEN.indexOf(oldManOf(host).kind));
      case "PlayBardSong":
        sing(host, Number(scriptValue(host, "VAR_0x8004")) ? (man(host, "bard").draft ?? bardSong(state)) : bardSong(state));
        return "next";
      case "HasBardSongBeenChanged":
        return answer(Boolean(man(host, "bard").changed));
      case "SaveBardSongLyrics": {
        const bard = man(host, "bard");
        if (bard.draft) bard.song = bard.draft;
        delete bard.draft;
        bard.changed = true;
        return "next";
      }
      case "HasHipsterTaughtWord":
        return answer(Boolean(man(host, "hipster").taught));
      case "SetHipsterTaughtWord":
        man(host, "hipster").taught = true;
        return "next";
      case "HipsterTryTeachWord": {
        const word = teachSaying(host);
        if (word) state.strVars.STR_VAR_1 = word;
        return answer(Boolean(word));
      }
      case "GetTraderTradedFlag":
        return answer(Boolean(man(host, "trader").traded));
      case "TraderMenuGetDecoration":
        return pauseScript(host, run, { kind: "choice", pick: "offer", options: [...man(host, "trader").offers.map(({ decoration }) => DECORATIONS[decorationNumber(decoration) - 1]?.name ?? "?????"), "Sair"] });
      case "DoesPlayerHaveNoDecorations":
        return answer(!state.decorations?.length);
      case "TraderShowDecorationMenu":
        return pauseScript(host, run, { kind: "offer-decor", index: 0 });
      case "TraderDoDecorationTrade": {
        const trader = man(host, "trader");
        const given = decorationArg(host, String(getVar(state, "VAR_0x8006")));
        const received = decorationArg(host, String(getVar(state, "VAR_0x8004")));
        if (!given || !removeDecoration(state, given.id)) return "next";
        addDecoration(state, received);
        trader.offers[Number(getVar(state, "VAR_0x8005"))] = { name: host.playerName, decoration: given.id };
        trader.traded = true;
        return "next";
      }
      case "StorytellerGetFreeStorySlot":
        result(man(host, "storyteller").tales.length);
        return "next";
      case "StorytellerStoryListMenu":
        return pauseScript(host, run, { kind: "choice", pick: "tale", options: [...man(host, "storyteller").tales.map(({ stat }) => scriptText(host, storyLabel(stat, "Title"))), "Sair"] });
      case "Script_StorytellerDisplayStory": {
        const tale = man(host, "storyteller").tales[Number(getVar(state, "SLIDEDEX_STORY"))];
        if (!tale) return "next";
        Object.assign(state.strVars, { STR_VAR_1: String(tale.value), STR_VAR_2: scriptText(host, storyLabel(tale.stat, "Action")), STR_VAR_3: tale.name });
        pushScriptText(host, scriptText(host, storyLabel(tale.stat, "Story")));
        return "next";
      }
      case "StorytellerUpdateStat": {
        const teller = man(host, "storyteller");
        const slot = Number(getVar(state, "SLIDEDEX_STORY"));
        const tale = teller.tales[slot];
        const better = Boolean(tale && gameStat(state, tale.stat) > tale.value);
        if (better) recordTale(host, teller, slot, tale!.stat);
        result(better ? 1 : 0);
        return "next";
      }
      case "HasStorytellerAlreadyRecorded":
        result(man(host, "storyteller").recorded ? 1 : 0);
        return "next";
      case "Script_StorytellerInitializeRandomStat":
        result(newTale(host, man(host, "storyteller")) ? 1 : 0);
        return "next";
      case "GiddyShouldTellAnotherTale": {
        const giddy = man(host, "giddy");
        const more = giddy.told < GIDDY_TALES;
        if (!more) giddy.told = 0;
        return answer(more);
      }
      case "GenerateGiddyLine":
        state.strVars.gStringVar4 = await giddyLine(host, man(host, "giddy"));
        return answer(true);
      default:
        return undefined;
    }
  },
};
