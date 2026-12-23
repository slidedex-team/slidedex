import { pauseScript, pushScriptText, scriptText, scriptValue, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { frontierData, frontierSpeech } from "./frontierData.js";
import { FRONTIER_LVL } from "./frontierParty.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";

/**
 * apprentice.c: o aprendiz do saguão da Battle Tower. Uma pergunta por dia: o nível, os três Pokémon e até nove outras, na
 * ordem sorteada. A última é a frase de vitória; depois dela ele fica guardado e passa a aparecer nos desafios.
 */

/** APPRENTICE_COUNT: o último formado fica no primeiro lugar, e os outros três guardam os de antes e os recebidos. */
export const APPRENTICE_SLOTS = 4;
/** TRAINER_RECORD_MIXING_APPRENTICE */
export const APPRENTICE_TRAINER = 400;

const PARTY_SIZE = 3;
const MAX_QUESTIONS = 9;
const MOVE_QUESTIONS = 5;
const MAX_MOVES = 4;
const MAX_NUMBER = 255;
/** sInitialApprenticeIds */
const FIRST_IDS = [0, 1, 2, 3, 6, 7, 8, 9];
/** sQuestionPossibilities */
const QUESTIONS = ["item", "item", "item", "move", "move", "move", "move", "move", "first", "speech"] as const;
/** APPRENTICE_QUESTION_* */
const ASK = { first: 1, mon: 2, move: 3, item: 4, speech: 5 } as const;
/** sApprenticeChallengeThreshold: a sequência em que ele aparece, pelas perguntas respondidas. */
const THRESHOLDS = [1, 2, 3, 4, 5, 8, 9, 10, 11, 12];
/** Os textos de cada um, na ordem de APPRENTICE_MSG_*. */
const MESSAGES = ["PleaseTeach", "RejectTeaching", "WhichLevelMode", "LevelModeThanks", "WhichMonFirst", "MonFirstThanks", "WhichMon", "MonThanks", "WhichMove", "MoveThanks", "WhatHeldItem", "PickWinSpeech", "ThanksHeldItem", "HoldNothing", "ThanksNoHeldItem", "WinSpeechThanks", "ItemAlreadyRecommended"];
/** Nível livre: os golpes por nível só vão até o 60. */
const LEARNED_UNTIL = [50, 60];
/** CreateApprenticeMon: MAX_TOTAL_EVS / NUM_STATS */
const EVS = 85;

interface Question {
  kind: (typeof QUESTIONS)[number];
  /** O Pokémon da pergunta (monId) e, na de golpe, o lugar do golpe (moveSlot). */
  mon: number;
  slot?: number;
  /** O golpe alternativo ou o item recomendado (ITEM_*). */
  data?: string;
  /** suggestedChange */
  changed?: true;
}

/** gSaveBlock2Ptr->playerApprentice */
export interface PlayersApprentice {
  id: number;
  /** FRONTIER_LVL_*; sem ele, ainda não se conheceram. */
  lvl?: number;
  answered: number;
  lead: number;
  /** speciesIds: os três pares de espécies, [a primeira oferecida, a outra], e party: qual das duas ficou. */
  pairs: [number, number][];
  picks: number[];
  questions: Question[];
  /** gApprenticeQuestionData: a pergunta aberta. */
  asking?: { species?: number; other?: number; moves?: [string, string] };
  /** A frase de vitória, até ele ser guardado. */
  speech?: string[];
}

/** struct Apprentice */
export interface SavedApprentice {
  id: number;
  /** FRONTIER_LVL_* */
  lvl: number;
  /** O número dele entre os aprendizes do mestre. */
  number: number;
  /** numQuestions */
  questions: number;
  party: { species: number; item: string | null; moves: string[] }[];
  /** playerId e playerName: o mestre. */
  otId: number;
  master: string;
  /** speechWon */
  speech: string[];
}

type Host = Pick<ScriptHost, "state" | "rng" | "gameData">;

const roll = (host: Host, sides: number): number => random16(host) % sides;

function shuffled<T>(host: Host, list: readonly T[], swaps: number): T[] {
  const result = [...list];
  for (let swap = 0; swap < swaps; swap++) {
    const first = roll(host, result.length);
    const second = roll(host, result.length);
    [result[first], result[second]] = [result[second]!, result[first]!];
  }
  return result;
}

const savedOf = (state: CampaignState): (SavedApprentice | null)[] => (state.apprentices ??= Array<null>(APPRENTICE_SLOTS).fill(null));

/** Script_ResetPlayerApprentice e SetApprenticeId: o próximo nunca é o que acabou de sair. */
function newApprentice(host: Host): PlayersApprentice {
  const last = savedOf(host.state)[0];
  let id: number;
  do id = last ? roll(host, frontierData().apprentices.length) : FIRST_IDS[roll(host, FIRST_IDS.length)]!;
  while (id === last?.id);
  return { id, answered: 0, lead: 0, pairs: [], picks: [], questions: [] };
}

export const apprenticeOf = (host: Host): PlayersApprentice => (host.state.apprentice ??= newApprentice(host));

const speciesAt = ({ id, pairs, picks }: PlayersApprentice, mon: number): number => frontierData().apprentices[id]!.species[pairs[mon]![picks[mon] ?? 0]!]!;

/** gLevelUpLearnsets até o nível dele. */
function learnedMoves(host: Host, { lvl }: PlayersApprentice, species: number): string[] {
  const data = host.gameData!;
  const { levelUp } = data.learnset(data.species(species)!.name, "emerald")!;
  const end = levelUp.findIndex(({ level }) => level > LEARNED_UNTIL[lvl ?? 0]!);
  return (end < 0 ? levelUp : levelUp.slice(0, end)).map(({ move }) => move);
}

/** GetLatestLearnedMoves: os quatro últimos, do mais novo para o mais antigo. */
const latestMoves = (host: Host, apprentice: PlayersApprentice, species: number): string[] => learnedMoves(host, apprentice, species).slice(-MAX_MOVES).reverse();

/** GetRandomAlternateMove: um golpe de nível que ele já passou ou o de um TM ou HM; tried são os já oferecidos a este Pokémon. */
function alternateMove(host: Host, apprentice: PlayersApprentice, mon: number, tried: (string | undefined)[], turn: number): string {
  const data = host.gameData!;
  const species = speciesAt(apprentice, mon);
  const learned = learnedMoves(host, apprentice, species);
  const latest = learned.slice(-MAX_MOVES);
  const older = learned.length - MAX_MOVES;
  const valid = new Set(frontierData().apprenticeMoves);
  const machines = data.machines!("emerald");
  const compatible = new Set(data.learnset(data.species(species)!.name, "emerald")!.machine);
  let machineOnly = false;
  let move = "";
  for (let invalid = 0; invalid < 5; ) {
    if (random16(host) % 2 === 0 || machineOnly) {
      do move = machines[roll(host, machines.length)]!.move;
      while (!compatible.has(move) || latest.includes(move));
    } else if (older <= 0) {
      machineOnly = true;
      continue;
    } else {
      do move = learned[roll(host, older)]!;
      while (latest.includes(move));
    }
    if (tried.includes(move)) continue;
    tried[turn] = move;
    if (valid.has(move)) break;
    invalid++;
  }
  return move;
}

/** SetRandomQuestionData */
function drawQuestions(host: Host, apprentice: PlayersApprentice): Question[] {
  const order = shuffled(host, [0, 1, 2], 10);
  const kinds = shuffled(host, QUESTIONS, 50);
  const tried = order.map((): (string | undefined)[] => []);
  const slots = order.map((): number[] => []);
  let turn = 0;
  return kinds.slice(0, MAX_QUESTIONS).map((kind): Question => {
    if (kind === "item") return { kind, mon: order.shift()! };
    if (kind !== "move") return { kind, mon: 0 };
    let mon: number;
    do mon = roll(host, PARTY_SIZE);
    while (tried[mon]!.filter(Boolean).length > PARTY_SIZE);
    let slot: number;
    do slot = roll(host, MAX_MOVES);
    while (slots[mon]!.includes(slot));
    slots[mon]!.push(slot);
    return { kind, mon, slot, data: alternateMove(host, apprentice, mon, tried[mon]!, turn++) };
  });
}

/** CURRENT_QUESTION_NUM */
const current = (apprentice: PlayersApprentice): Question | undefined => apprentice.questions[apprentice.answered - PARTY_SIZE];

/** Os golpes que o Pokémon tem depois das trocas já aceitas. */
function movesOf(host: Host, apprentice: PlayersApprentice, mon: number, until: number): string[] {
  const moves = latestMoves(host, apprentice, speciesAt(apprentice, mon));
  for (const question of apprentice.questions.slice(0, until)) if (question.kind === "move" && question.mon === mon && question.changed) moves[question.slot!] = question.data!;
  return moves;
}

/** InitQuestionData */
function openQuestion(host: Host, apprentice: PlayersApprentice): void {
  const { answered, id, pairs } = apprentice;
  if (answered < PARTY_SIZE) {
    const [species, other] = pairs[answered]!.map((index) => frontierData().apprentices[id]!.species[index]!);
    apprentice.asking = { species: species!, other: other! };
    return;
  }
  const question = current(apprentice);
  if (!question) return;
  apprentice.asking = { species: speciesAt(apprentice, question.mon) };
  if (question.kind === "move") apprentice.asking.moves = [movesOf(host, apprentice, question.mon, answered - PARTY_SIZE)[question.slot!]!, question.data!];
}

/** ShiftSavedApprentices: o último formado vai para um lugar vazio ou para o do aprendiz mais antigo do jogador. */
function shiftSaved(host: ScriptHost): void {
  const saved = savedOf(host.state);
  const [last] = saved;
  if (!last) return;
  let slot = saved.indexOf(null);
  if (slot < 0) for (let index = 1; index < saved.length; index++) if (saved[index]!.otId === (host.otId ?? 0) && saved[index]!.number < (saved[slot]?.number ?? Infinity)) slot = index;
  if (slot > 0) saved[slot] = structuredClone(last);
}

const itemName = (constant: string): string => constant.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-");

/** SaveApprentice e SaveApprenticeParty: o primeiro da equipe é o escolhido, e os outros seguem na ordem. */
function saveApprentice(host: ScriptHost, apprentice: PlayersApprentice): void {
  const saved = savedOf(host.state);
  const speech = apprentice.questions.findIndex(({ kind }) => kind === "speech");
  const questions = speech < 0 ? MAX_QUESTIONS : speech;
  const party = [0, 1, 2].map((position) => {
    const mon = (apprentice.lead + position) % PARTY_SIZE;
    const item = apprentice.questions.slice(0, questions).find((question) => question.kind === "item" && question.mon === mon && question.changed)?.data;
    return { species: speciesAt(apprentice, mon), item: item ? itemName(item) : null, moves: movesOf(host, apprentice, mon, questions) };
  });
  saved[0] = { id: apprentice.id, lvl: apprentice.lvl ?? 0, number: Math.min(MAX_NUMBER, (saved[0]?.number ?? 0) + 1), questions, party, otId: host.otId ?? 0, master: host.playerName, speech: apprentice.speech ?? [] };
}

/** TrySetApprenticeHeldItem: um item não vai para dois Pokémon. */
function suggestItem(apprentice: PlayersApprentice, item: string): boolean {
  const question = current(apprentice)!;
  const before = apprentice.questions.slice(0, apprentice.answered - PARTY_SIZE);
  question.data = item;
  delete question.changed;
  if (before.some((other) => other.kind === "item" && other.changed && other.data === item)) return false;
  question.changed = true;
  return true;
}

/** Os guardados que lutam neste nível, com o número de treinador deles (TRAINER_RECORD_MIXING_APPRENTICE + lugar). */
export const savedApprentices = (state: CampaignState, lvl: number): { trainer: number; apprentice: SavedApprentice; threshold: number }[] =>
  (state.apprentices ?? []).flatMap((apprentice, slot) => (apprentice?.lvl === lvl ? [{ trainer: APPRENTICE_TRAINER + slot, apprentice, threshold: THRESHOLDS[apprentice.questions]! }] : []));

export const savedApprentice = (state: CampaignState, trainer: number): SavedApprentice | undefined => state.apprentices?.[trainer - APPRENTICE_TRAINER] ?? undefined;

/** CreateApprenticeMon: a personalidade sai do OT ID do aprendiz, da espécie e do número dele. */
export function apprenticeMons(host: Pick<ScriptHost, "gameData">, saved: SavedApprentice, members: readonly number[] = [0, 1, 2]): TowerMon[] {
  const { otId } = frontierData().apprentices[saved.id]!;
  return members.map((member) => {
    const { species, item, moves } = saved.party[member]!;
    const { gen3Index, baseFriendship } = host.gameData!.species(species)!;
    const personality = ((otId >> 8) | ((otId & 0xff) << 8)) + gen3Index + saved.number;
    return { species, heldItem: item, moves, evs: Array<number>(6).fill(EVS), ivs: Array<number>(6).fill(31), abilityNum: personality & 1, personality, otId, nickname: "", friendship: baseFriendship };
  });
}

/** BufferApprenticeChallengeText */
export const challengeText = (host: Pick<ScriptHost, "world">, { id, master, number }: SavedApprentice): string => (host.world.texts["gText_ApprenticeChallenge" + id] ?? "").replaceAll("{STR_VAR_1}", master).replaceAll("{STR_VAR_2}", String(number));

/** speechLost e speechWon: o que ele diz quando o jogador ganha e quando perde. */
export const apprenticeSpeeches = (saved: SavedApprentice): { playerWon: string; playerLost: string } => ({ playerWon: frontierSpeech(frontierData().apprentices[saved.id]!.speechLost), playerLost: saved.speech.filter(Boolean).join(" ") });

const levelName = (host: ScriptHost, lvl: number | undefined): string => scriptText(host, lvl === FRONTIER_LVL.OPEN ? "gText_OpenLevel" : "gText_Lv50");

export const apprenticePart: EmeraldPart = {
  async command({ host, state, run, collectText }, op, args) {
    if (!op.startsWith("apprentice_")) return undefined;
    const { vars } = state;
    const apprentice = apprenticeOf(host);
    const code = (index: number) => Number(scriptValue(host, args[index])) || 0;
    const moveName = (move: string | undefined) => (move && host.gameData?.move(move)?.displayName) ?? "";
    const speciesName = (species: number | undefined) => (species ? host.speciesName(species) : "");
    switch (op) {
      case "apprentice_gavelvlmode":
        vars.VAR_RESULT = apprentice.lvl === undefined ? 0 : 1;
        return "next";
      case "apprentice_setlvlmode":
        apprentice.lvl = code(0);
        return "next";
      case "apprentice_answeredquestion":
        apprentice.answered++;
        return "next";
      case "apprentice_shufflespecies": {
        const order = shuffled(host, Array.from({ length: frontierData().apprentices[apprentice.id]!.species.length }, (_, index) => index), 50);
        // InitQuestionData mostra primeiro a segunda do par
        apprentice.pairs = [0, 1, 2].map((mon) => [order[mon * 2 + 1]!, order[mon * 2]!]);
        return "next";
      }
      case "apprentice_randomizequestions":
        apprentice.questions = drawQuestions(host, apprentice);
        return "next";
      case "apprentice_menu": {
        const { asking } = apprentice;
        const menus = [
          [levelName(host, FRONTIER_LVL.LEVEL_50), levelName(host, FRONTIER_LVL.OPEN)],
          apprentice.pairs.map((_, mon) => speciesName(speciesAt(apprentice, mon))),
          [speciesName(asking?.species), speciesName(asking?.other)],
          asking?.moves?.map(moveName) ?? [],
          [scriptText(host, "gText_Give"), scriptText(host, "gText_NoNeed")],
          [],
          ["Sim", "Não"],
        ];
        return pauseScript(host, run, { kind: "choice", options: menus[code(0)]! });
      }
      case "apprentice_msg":
        if (collectText) pushScriptText(host, scriptText(host, "gText_Apprentice" + MESSAGES[code(1)] + apprentice.id));
        return "next";
      case "apprentice_reset":
        state.apprentice = newApprentice(host);
        return "next";
      // GetShouldCheckApprenticeGone e GetShouldApprenticeLeave: sempre TRUE
      case "apprentice_shouldcheckgone":
      case "apprentice_shouldleave":
        vars.VAR_0x8004 = 1;
        return "next";
      case "apprentice_getquestion":
        vars.VAR_RESULT = apprentice.answered < PARTY_SIZE ? ASK.mon : ASK[current(apprentice)?.kind ?? "speech"];
        return "next";
      case "apprentice_getnumpartymons":
        vars.VAR_RESULT = apprentice.answered;
        return "next";
      case "apprentice_setpartymon":
        apprentice.picks[code(0)] = Number(vars.VAR_0x8005) ? 1 : 0;
        return "next";
      case "apprentice_initquestion":
        openQuestion(host, apprentice);
        return "next";
      case "apprentice_freequestion":
        delete apprentice.asking;
        return "next";
      case "apprentice_buff": {
        const { asking } = apprentice;
        const texts: (() => string)[] = [
          () => speciesName(asking?.species),
          () => speciesName(asking?.other),
          () => speciesName(asking?.species),
          () => moveName(asking?.moves?.[0]),
          () => moveName(asking?.moves?.[1]),
          () => host.itemName(current(apprentice)?.data ?? ""),
          () => apprenticeName(apprentice.id),
          () => savedOf(state)[0]?.speech.filter(Boolean).join(" ") ?? "",
          () => levelName(host, apprentice.lvl),
          () => speciesName(speciesAt(apprentice, apprentice.lead)),
        ];
        state.strVars[args[0]!] = texts[code(1)]!();
        return "next";
      }
      case "apprentice_setmove":
        if (Number(vars.VAR_0x8005)) current(apprentice)!.changed = true;
        return "next";
      case "apprentice_setleadmon":
        apprentice.lead = code(0);
        return "next";
      case "apprentice_openbag":
        return pauseScript(host, run, { kind: "give-item", to: "apprentice" });
      case "apprentice_trysetitem":
        vars.VAR_RESULT = suggestItem(apprentice, String(vars.VAR_ITEM_ID)) ? 1 : 0;
        return "next";
      case "apprentice_save":
        saveApprentice(host, apprentice);
        return "next";
      case "apprentice_shiftsaved":
        shiftSaved(host);
        return "next";
      case "apprentice_setgfx":
        vars.VAR_OBJ_GFX_ID_0 = frontierData().classes[frontierData().apprentices[apprentice.id]!.facilityClass]!.gfx ?? "";
        return "next";
      default:
        return undefined;
    }
  },
};

/** "ALANN" -> "Alann" */
export const apprenticeName = (id: number): string => frontierData().apprentices[id]!.name.toLowerCase().replace(/^./, (letter) => letter.toUpperCase());

/** EASY_CHAT_TYPE_APPRENTICE: a frase guardada do anterior é a que aparece na tela. */
export const winSpeechOf = (state: CampaignState): readonly string[] => state.apprentice?.speech ?? state.apprentices?.[0]?.speech ?? [];
