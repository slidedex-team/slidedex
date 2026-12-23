import { pauseScript, type ScriptHost } from "../script.js";
import { itemConstant } from "../../mysteryGift/script.js";
import type { CampaignState } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";

/** lilycove_lady.c: a Quiz Lady e a Favor Lady do Centro Pokémon de Lilycove. A dos Contests é outro sistema. */

type LadyState = "ready" | "completed" | "prize";

export interface QuizLady {
  id: 0;
  state: LadyState;
  /** A posição em QUIZZES, ou a pergunta que um treinador escreveu. */
  question: number | string;
  answer: string;
  /** O que o jogador respondeu. */
  typed?: string;
  /** ITEM_* */
  prize: string;
  /** Quem fez o quiz; sem isto, foi a própria Quiz Lady. */
  author?: { name: string; trainerId: number };
  waiting?: true;
}

export interface FavorLady {
  id: 1;
  state: LadyState;
  /** sFavorLadyRequests: o que ela quer agora. */
  favor: number;
  /** O item que vale por todos os presentes. */
  best: string;
  /** Quem deu o último presente e o que era. */
  last?: { name: string; item: string; liked: boolean };
  given: number;
}

export type Lady = QuizLady | FavorLady | { id: 2 };

/** LILYCOVE_LADY_GIFT_THRESHOLD */
const ENOUGH = 5;
/** sLilycoveLadyGfxId */
const GFX = ["OBJ_EVENT_GFX_WOMAN_4", "OBJ_EVENT_GFX_WOMAN_2"] as const;

/** sQuizLadyQuizQuestions, sQuizLadyQuizAnswers e sQuizLadyPrizes: a resposta certa é a posição entre as três opções. */
export const QUIZZES: readonly { question: string; options: readonly string[]; answer: number; prize: string }[] = [
  { question: "Qual guarda informações sobre os Pokémon?", options: ["CÂMERA", "POKÉDEX", "POKÉNAV"], answer: 1, prize: "ITEM_GLITTER_MAIL" },
  { question: "Qual destas não é uma versão do jogo?", options: ["RUBY", "SAPPHIRE", "DARK"], answer: 2, prize: "ITEM_BEAD_MAIL" },
  { question: "Como os Pokémon evoluem?", options: ["NÍVEL", "INSOMNIA", "CUTE CHARM"], answer: 0, prize: "ITEM_TROPIC_MAIL" },
  { question: "Qual é a coisa bonita?", options: ["FRIO", "FLORES", "MÁQUINA"], answer: 1, prize: "ITEM_MAX_ETHER" },
  { question: "Qual destas coisas você quebra?", options: ["OVO", "CORREIO", "TELEFONE"], answer: 0, prize: "ITEM_MAX_ETHER" },
  { question: "Qual impede a confusão?", options: ["ILLUMINATE", "OWN TEMPO", "SWIFT SWIM"], answer: 1, prize: "ITEM_MAX_ETHER" },
  { question: "Qual destes tipos, em inglês, é música?", options: ["FLYING", "STEEL", "ROCK"], answer: 2, prize: "ITEM_WATMEL_BERRY" },
  { question: "Qual impede a fuga?", options: ["RUN AWAY", "SHADOW TAG", "WONDER GUARD"], answer: 1, prize: "ITEM_BELUE_BERRY" },
  { question: "Qual impede o veneno?", options: ["GUTS", "IMMUNITY", "SHED SKIN"], answer: 1, prize: "ITEM_DURIN_BERRY" },
  { question: "Qual combina com a palavra Centro?", options: ["POKÉDEX", "POKÉMON", "POKÉNAV"], answer: 1, prize: "ITEM_LUXURY_BALL" },
  { question: "Qual guarda os seus Pokémon?", options: ["PC", "SHOPPING", "TELEVISÃO"], answer: 0, prize: "ITEM_TM15" },
  { question: "Qual máquina dá informações a você?", options: ["BICICLETA", "LOCOMOTIVA", "TELEVISÃO"], answer: 2, prize: "ITEM_BIG_PEARL" },
  { question: "Um Pokémon já foi isto. O quê?", options: ["TELEFONE", "PELÚCIA", "CARTA"], answer: 1, prize: "ITEM_STAR_PIECE" },
  { question: "Aço é forte contra qual?", options: ["GELO", "TERRA"], answer: 0, prize: "ITEM_RARE_CANDY" },
  { question: "Sombrio é fraco contra qual?", options: ["PSÍQUICO", "LUTADOR"], answer: 1, prize: "ITEM_RARE_CANDY" },
  { question: "Fantasma é fraco contra qual?", options: ["NORMAL", "SOMBRIO"], answer: 1, prize: "ITEM_PREMIER_BALL" },
];

/** sFavorLadyRequests, sFavorLadyAcceptedItemLists e sFavorLadyPrizes */
export const FAVORS: readonly { request: string; items: readonly string[]; prize: string }[] = [
  { request: "escorregadio", items: ["repel", "super-repel", "max-repel", "antidote", "paralyze-heal", "burn-heal", "belue-berry", "awakening", "ice-heal", "revive", "max-revive", "energy-powder"], prize: "ITEM_LUXURY_BALL" },
  { request: "arredondado", items: ["fluffy-tail", "pearl", "big-pearl", "hard-stone", "smoke-ball", "shoal-shell", "tiny-mushroom", "big-mushroom", "pecha-berry", "aspear-berry", "oran-berry", "grepa-berry", "magost-berry", "watmel-berry", "poke-ball", "ultra-ball"], prize: "ITEM_NUGGET" },
  { request: "impactante", items: ["revival-herb", "potion", "fresh-water", "soda-pop", "lemonade", "hard-stone", "light-ball", "lava-cookie", "chesto-berry", "nanab-berry", "wepear-berry", "kelpsy-berry", "nomel-berry", "durin-berry"], prize: "ITEM_PROTEIN" },
  { request: "brilhante", items: ["heal-powder", "x-speed", "x-attack", "x-defense", "blue-flute", "yellow-flute", "red-flute", "black-flute", "white-flute", "nugget", "sun-stone", "stardust", "star-piece", "pearl", "big-pearl", "twisted-spoon", "silver-powder", "bright-powder", "luxury-ball", "premier-ball"], prize: "ITEM_HEART_SCALE" },
  { request: "grudento", items: ["energy-root", "full-restore", "max-potion", "dire-hit", "x-accuracy", "guard-spec", "watmel-berry", "leftovers", "tiny-mushroom", "heart-scale"], prize: "ITEM_RARE_CANDY" },
  { request: "pontudo", items: ["quick-claw", "poison-barb", "sharp-beak", "dragon-fang", "tamato-berry", "durin-berry", "petaya-berry", "salac-berry", "stardust", "star-piece"], prize: "ITEM_PP_MAX" },
];

type Host = Pick<ScriptHost, "state" | "rng" | "trainerId">;

/** QuizLadyPickQuestion */
function pickQuiz(host: Host): Pick<QuizLady, "question" | "answer" | "prize"> {
  const question = random16(host) % QUIZZES.length;
  const { options, answer, prize } = QUIZZES[question]!;
  return { question, answer: options[answer]!, prize };
}

const newQuizLady = (host: Host): QuizLady => ({ id: 0, state: "ready", ...pickQuiz(host) });

/** InitLilycoveFavorLady */
function newFavorLady(host: Host, state: LadyState): FavorLady {
  const favor = random16(host) % FAVORS.length;
  const { items } = FAVORS[favor]!;
  return { id: 1, state, favor, best: items[random16(host) % items.length]!, given: 0 };
}

/** InitLilycoveLady: qual das três aparece sai do ID do treinador. */
export function ladyOf(host: Host): Lady {
  const id = (((host.trainerId ?? 0) & 0xffff) % 6) >> 1;
  return (host.state.lady ??= id === 0 ? newQuizLady(host) : id === 1 ? newFavorLady(host, "ready") : { id: 2 });
}

/** ResetLilycoveLadyForRecordMix: a que chega de outro treinador atende de novo. */
export function resetLady(lady: Lady): Lady {
  if (lady.id === 2) return lady;
  if (lady.id === 1) return { ...lady, state: "ready" };
  const { typed, waiting, ...rest } = lady;
  return { ...rest, state: "ready" };
}

const quizOf = (host: Host): QuizLady => {
  const lady = ladyOf(host);
  return lady.id === 0 ? lady : (host.state.lady = newQuizLady(host));
};
const favorOf = (host: Host): FavorLady => {
  const lady = ladyOf(host);
  return lady.id === 1 ? lady : (host.state.lady = newFavorLady(host, "ready"));
};

/** A pergunta como a tela mostra, com as opções das que são dela. */
export function quizText({ lady }: CampaignState): string {
  if (lady?.id !== 0) return "";
  if (typeof lady.question === "string") return "**" + lady.question + "**";
  const { question, options } = QUIZZES[lady.question]!;
  return "**" + question + "**\n" + options.map((option) => "• " + option).join("\n");
}

/** StringCompare no jogo; escrevendo, os acentos, os espaços e as maiúsculas não contam. */
const plain = (word: string) => word.normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();

export function answerQuiz(host: Host, word: string): void {
  quizOf(host).typed = word;
}
export function writeQuiz(host: Host, question: string, answer: string): void {
  Object.assign(quizOf(host), { question, answer });
}

/** DoesFavorLadyLikeItem */
function likes(host: ScriptHost, lady: FavorLady, item: string): boolean {
  const liked = FAVORS[lady.favor]!.items.some((name) => itemConstant(name) === item);
  lady.state = "completed";
  lady.last = { name: host.playerName, item, liked };
  host.state.strVars.STR_VAR_2 = host.itemName(item);
  if (liked) lady.given = itemConstant(lady.best) === item ? ENOUGH : lady.given + 1;
  return liked;
}

const STATES: readonly LadyState[] = ["ready", "completed", "prize"];

export const LILYCOVE_LADY_PART: EmeraldPart = {
  async special({ host, state, run }, name, result) {
    const { strVars, vars } = state;
    const yes = (value: boolean) => {
      result(value ? 1 : 0);
      return "next" as const;
    };
    const author = () => {
      strVars.STR_VAR_1 = quizOf(host).author?.name ?? "a Quiz Lady";
    };
    switch (name) {
      case "SetLilycoveLadyGfx": {
        const { id } = ladyOf(host);
        if (id === 2) return undefined;
        vars.VAR_OBJ_GFX_ID_0 = GFX[id];
        vars.VAR_RESULT = 0;
        return "next";
      }
      case "Script_GetLilycoveLadyId":
        vars.VAR_RESULT = ladyOf(host).id;
        return "next";

      case "GetFavorLadyState":
        result(STATES.indexOf(favorOf(host).state));
        return "next";
      case "BufferFavorLadyRequest":
        strVars.STR_VAR_1 = FAVORS[favorOf(host).favor]!.request;
        return "next";
      case "HasAnotherPlayerGivenFavorLadyItem": {
        const { last } = favorOf(host);
        if (last) strVars.STR_VAR_3 = last.name;
        return yes(Boolean(last));
      }
      case "BufferFavorLadyItemName":
        strVars.STR_VAR_2 = host.itemName(favorOf(host).last?.item ?? "");
        return "next";
      case "BufferFavorLadyPlayerName":
        strVars.STR_VAR_3 = favorOf(host).last?.name ?? "";
        return "next";
      case "DidFavorLadyLikeItem":
        return yes(Boolean(favorOf(host).last?.liked));
      case "Script_FavorLadyOpenBagMenu":
        return pauseScript(host, run, { kind: "give-item", to: "favor" });
      case "Script_DoesFavorLadyLikeItem":
        return yes(likes(host, favorOf(host), String(vars.VAR_ITEM_ID)));
      case "IsFavorLadyThresholdMet":
        return yes(favorOf(host).given >= ENOUGH);
      case "FavorLadyGetPrize": {
        const lady = favorOf(host);
        const { prize } = FAVORS[lady.favor]!;
        lady.state = "prize";
        strVars.STR_VAR_2 = host.itemName(prize);
        vars.VAR_0x8004 = prize;
        return "next";
      }
      case "SetFavorLadyState_Complete":
        state.lady = newFavorLady(host, "completed");
        return "next";

      case "GetQuizLadyState":
        result(STATES.indexOf(quizOf(host).state));
        return "next";
      case "GetQuizAuthor": {
        const quiz = quizOf(host);
        author();
        result(!quiz.author ? 2 : quiz.author.name === host.playerName && quiz.author.trainerId === host.trainerId ? 0 : 1);
        return "next";
      }
      case "BufferQuizAuthorNameAndCheckIfLady":
        author();
        return yes(!quizOf(host).author);
      case "IsQuizLadyWaitingForChallenger":
        return yes(Boolean(quizOf(host).waiting));
      case "ClearQuizLadyPlayerAnswer":
        delete quizOf(host).typed;
        return "next";
      case "QuizLadyShowQuizQuestion":
      case "QuizLadyGetPlayerAnswer":
        quizOf(host);
        return pauseScript(host, run, { kind: "words", type: 15, at: 0 });
      case "IsQuizAnswerCorrect": {
        const { answer, typed = "" } = quizOf(host);
        return yes(plain(answer) === plain(typed));
      }
      case "BufferQuizCorrectAnswer":
        strVars.STR_VAR_3 = quizOf(host).answer;
        return "next";
      case "BufferQuizPrizeName":
        strVars.STR_VAR_1 = host.itemName(quizOf(host).prize);
        return "next";
      case "BufferQuizPrizeItem":
        vars.VAR_0x8005 = quizOf(host).prize;
        return "next";
      case "SetQuizLadyState_Complete":
        quizOf(host).state = "completed";
        return "next";
      case "SetQuizLadyState_GivePrize":
        quizOf(host).state = "prize";
        return "next";
      case "QuizLadyPickNewQuestion": {
        const quiz = quizOf(host);
        delete quiz.author;
        Object.assign(quiz, pickQuiz(host));
        return "next";
      }
      case "Script_QuizLadyOpenBagMenu":
        return pauseScript(host, run, { kind: "give-item", to: "quiz" });
      case "ClearQuizLadyQuestionAndAnswer":
        Object.assign(quizOf(host), { question: "", answer: "" });
        return "next";
      case "QuizLadySetCustomQuestion":
        return pauseScript(host, run, { kind: "words", type: 17, at: 0 });
      case "QuizLadyTakePrizeForCustomQuiz":
        await host.removeItem(String(vars.VAR_ITEM_ID), 1);
        return "next";
      case "QuizLadyRecordCustomQuizData":
        Object.assign(quizOf(host), { prize: String(vars.VAR_ITEM_ID), author: { name: host.playerName, trainerId: host.trainerId ?? 0 } });
        return "next";
      case "QuizLadySetWaitingForChallenger":
        quizOf(host).waiting = true;
        return "next";
      default:
        return undefined;
    }
  },
};
