import { getVar, pauseScript, pushScriptText, type ScriptHost } from "../script.js";
import type { CampaignState, ScriptPause } from "../state.js";
import { apprenticeOf, winSpeechOf } from "./apprentice.js";
import { battleWords, type BattleWords } from "./towerFriends.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { setTrendyPhrase, trendIsBoring, trendsOf } from "./trend.js";
import { gabbyOf, tvOf } from "./tv.js";
import { randomWord, wordIndex } from "./vocabulary.js";
import { answerQuiz, quizText, writeQuiz } from "./lilycoveLady.js";
import { bardSong, draftSong } from "./mauvilleMan.js";

/** easy_chat.c: as telas em que o jogador combina palavras. No bot ele escreve as palavras numa janela. */

export type WordsPause = Extract<ScriptPause, { kind: "words" }>;

/** O tamanho de uma palavra, o mesmo do perfil. */
export const WORD_LENGTH = 12;

export interface WordField {
  label: string;
  length: number;
}

interface EasyChatType {
  title: string;
  prompt: string | ((state: CampaignState) => string);
  count: number;
  /** As frases que não são de palavras soltas: cada linha com o nome e o tamanho dela. */
  fields?: readonly WordField[];
  /** TryConfirmWords: a frase só vale completa; o texto é o aviso de quando falta alguma. */
  full?: string;
  /** ECFUNC_MSG_CANT_EXIT: não dá para desistir. */
  required?: true;
  read(state: CampaignState, at: number): readonly string[];
  /** Só chega aqui a frase confirmada. */
  write(host: ScriptHost, words: string[], at: number): void;
}

const interview = (count: number, prompt: string, extra: Pick<EasyChatType, "required"> & { title?: string } = {}): EasyChatType => ({
  title: "Entrevista",
  prompt,
  count,
  ...extra,
  read: (state, at) => (tvOf(state).words ?? []).slice(at, at + count),
  write: ({ state }, words, at) => {
    const saved = (tvOf(state).words ??= []);
    for (const [index, word] of words.entries()) saved[at + index] = word;
  },
});

const FEELINGS = "Encontre palavras que descrevam o que você sente agora.";

const bardLines = (state: CampaignState): readonly string[] => bardSong(state);

/** Seis palavras em três linhas de duas. */
const THREE_LINES: readonly WordField[] = [
  { label: "1ª linha", length: 25 },
  { label: "2ª linha", length: 25 },
  { label: "3ª linha", length: 25 },
];

const battleFeeling = (title: string, moment: keyof BattleWords): EasyChatType => ({
  title,
  prompt: "Combine seis palavras ou frases e crie uma mensagem.",
  count: 3,
  fields: THREE_LINES,
  read: (state) => battleWords(state)[moment],
  write: ({ state }, lines) => {
    state.battleWords = { ...state.battleWords, [moment]: lines };
  },
});

/** sEasyChatScreenTemplates, pelo EASY_CHAT_TYPE_* */
const TYPES: Record<number, EasyChatType> = {
  1: battleFeeling("No começo da batalha", "start"),
  2: battleFeeling("Ao vencer uma batalha", "won"),
  3: battleFeeling("Ao perder uma batalha", "lost"),
  6: {
    title: "A música do Bardo",
    prompt: "Escreva a letra: duas estrofes de duas linhas.",
    count: 4,
    fields: [
      { label: "1ª estrofe, 1ª linha", length: 25 },
      { label: "1ª estrofe, 2ª linha", length: 12 },
      { label: "2ª estrofe, 1ª linha", length: 25 },
      { label: "2ª estrofe, 2ª linha", length: 12 },
    ],
    read: bardLines,
    write: (host, lines) => draftSong(host, lines),
  },
  15: {
    title: "O quiz",
    prompt: (state) => quizText(state),
    count: 1,
    fields: [{ label: "A sua resposta", length: WORD_LENGTH }],
    read: () => [],
    write: (host, [word]) => answerQuiz(host, word!),
  },
  17: {
    title: "O seu quiz",
    prompt: "Escreva uma pergunta e a resposta certa.",
    count: 2,
    fields: [
      { label: "A pergunta", length: 100 },
      { label: "A resposta certa", length: WORD_LENGTH },
    ],
    full: "O quiz precisa da pergunta e da resposta.",
    read: () => [],
    write: (host, [question, answer]) => writeQuiz(host, question!, answer!),
  },
  5: interview(4, "Combine quatro palavras ou frases. Vamos responder à entrevista!"),
  7: interview(1, FEELINGS),
  9: {
    title: "O que está bombando?",
    prompt: "Combine duas palavras ou frases e crie uma expressão da moda.",
    count: 2,
    full: "Combine duas palavras ou frases.",
    read: (state) => state.trends?.[0]?.words ?? [],
    write: (host, words) => {
      host.state.strVars.STR_VAR_2 = words.join(" ");
      host.state.vars.VAR_0x8004 = setTrendyPhrase(host, words as [string, string]) ? 1 : 0;
    },
  },
  10: {
    title: "Entrevista",
    prompt: FEELINGS,
    count: 1,
    read: () => [],
    write: ({ state }, [word]) => {
      gabbyOf(state).quote = word!;
    },
  },
  11: interview(1, FEELINGS, { required: true }),
  12: interview(1, FEELINGS),
  19: {
    title: "A frase do aprendiz",
    prompt: "Encontre palavras que combinem com a imagem do treinador.",
    count: 3,
    fields: THREE_LINES,
    required: true,
    read: winSpeechOf,
    write: (host, lines) => {
      apprenticeOf(host).speech = lines;
    },
  },
  14: interview(1, "Encontre palavras que combinem com a imagem do treinador.", { title: "Pergunta do fã" }),
};

export const easyChatType = (type: number): EasyChatType | undefined => TYPES[type];

/** SetSpecialEasyChatResult, GetEasyChatCompleted e SaveCurrentPhrase; sem palavras, o jogador desistiu. Devolve por que a frase não serve. */
export function finishWords(host: ScriptHost, pause: WordsPause, typed: readonly string[] | undefined): string | undefined {
  const type = TYPES[pause.type]!;
  const { state } = host;
  if (!typed) {
    if (type.required) return "Não dá para desistir aqui: esta parte precisa ser preenchida.";
    state.vars.VAR_RESULT = 0;
    return undefined;
  }
  const words = Array.from({ length: type.count }, (_, index) => (typed[index] ?? "").replace(/\s+/g, " ").trim().slice(0, type.fields?.[index]?.length ?? WORD_LENGTH).trim());
  if (type.full && words.some((word) => !word)) return type.full;
  if (words.every((word) => !word)) return "Escreva pelo menos uma palavra.";
  const before = type.read(state, pause.at);
  type.write(host, words, pause.at);
  state.vars.VAR_RESULT = words.some((word, index) => word !== (before[index] ?? "")) ? 1 : 0;
  return undefined;
}

export const EASY_CHAT_PART: EmeraldPart = {
  async special({ host, state, run, collectText }, name, result) {
    switch (name) {
      case "ShowEasyChatScreen": {
        const type = Number(getVar(state, "VAR_0x8004"));
        if (!TYPES[type]) return undefined;
        if (type === 9) trendsOf(host);
        if (type === 10) delete gabbyOf(state).quote;
        // só a entrevista de uma palavra por vez diz em qual delas está (VAR_0x8006)
        return pauseScript(host, run, { kind: "words", type, at: type === 7 || type === 11 ? Number(getVar(state, "VAR_0x8006")) : 0 });
      }
      case "BufferTrendyPhraseString":
        state.strVars.STR_VAR_1 = trendsOf(host)[Number(getVar(state, "VAR_0x8004"))]?.words.join(" ") ?? "";
        return "next";
      case "BufferDeepLinkPhrase":
        state.strVars.STR_VAR_2 = randomWord(host, random16(host) & 1 ? "HOBBIES" : "LIFESTYLE");
        return "next";
      case "IsTrendyPhraseBoring":
        result(trendIsBoring(host) ? 1 : 0);
        return "next";
      case "GetDewfordHallPaintingNameIndex": {
        const [first, second] = trendsOf(host)[0]!.words;
        result((wordIndex(host, first) + wordIndex(host, second)) & 7);
        return "next";
      }
      default:
        return undefined;
    }
  },
};
