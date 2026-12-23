import { getVar, pauseScript, pushScriptText, type ScriptHost } from "../script.js";
import type { CampaignState, ScriptPause } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { setTrendyPhrase, trendIsBoring, trendsOf } from "./trend.js";
import { gabbyOf, tvOf } from "./tv.js";
import { randomWord, wordIndex } from "./vocabulary.js";

/** easy_chat.c: as telas em que o jogador combina palavras. No bot ele escreve as palavras numa janela. */

export type WordsPause = Extract<ScriptPause, { kind: "words" }>;

/** O tamanho de uma palavra, o mesmo do perfil. */
export const WORD_LENGTH = 12;

interface EasyChatType {
  title: string;
  prompt: string;
  count: number;
  /** TryConfirmWords: a frase só vale completa. */
  full?: true;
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

/** sEasyChatScreenTemplates, pelo EASY_CHAT_TYPE_* */
const TYPES: Record<number, EasyChatType> = {
  5: interview(4, "Combine quatro palavras ou frases. Vamos responder à entrevista!"),
  7: interview(1, FEELINGS),
  9: {
    title: "O que está bombando?",
    prompt: "Combine duas palavras ou frases e crie uma expressão da moda.",
    count: 2,
    full: true,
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
  const words = Array.from({ length: type.count }, (_, index) => (typed[index] ?? "").replace(/\s+/g, " ").trim().slice(0, WORD_LENGTH).trim());
  if (type.full && words.some((word) => !word)) return "Combine duas palavras ou frases.";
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
