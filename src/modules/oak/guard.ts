import { normalize } from "./knowledge.js";

/** As falas fixas do Professor Oak (nada aqui vem da IA). */
export const OAK_LINES = {
  refusals: [
    "Hmm! Isso foge da minha pesquisa. Pergunte sobre a sua jornada no SlideDex, como capturar, viajar ou batalhar!",
    "Ah, essa pergunta não é sobre a sua aventura no SlideDex! Eu só posso ajudar com o jogo: cadastro, viagem, batalhas, Pokédex e companhia.",
    "Meu laboratório só estuda o mundo do SlideDex. Que tal perguntar como viajar pelo mapa ou como capturar um Pokémon?",
    "Hohoho! Minha pesquisa é sobre Pokémon e a sua jornada no SlideDex. Sobre isso, pode perguntar à vontade!",
  ],
  unknown: "Hmm, isso eu ainda não sei responder com certeza. Veja `{P}ajuda` para a lista de comandos, ou pergunte de outro jeito!",
  error: "Hmm, minha pesquisa travou agora. Tente de novo daqui a pouco!",
  away: "O Professor Oak está fora do laboratório agora. Volte mais tarde! Enquanto isso, veja `{P}ajuda`.",
  disabled: "O Professor Oak não está atendendo perguntas neste servidor. Veja `{P}ajuda`.",
  empty: "Olá! Eu sou o Professor Oak. Pergunte sobre a sua jornada no SlideDex, assim: `{P}oak como pego a bicicleta?`",
  tooLong: "Calma, jovem treinador! Faça uma pergunta curta, com até {MAX} caracteres.",
  gibberish: "Hmm, não entendi a pergunta. Escreva com palavras, assim: `{P}oak como viajo pelo mapa?`",
  cooldown: "Calma, jovem treinador! Espere {S} s para fazer outra pergunta.",
  hour: "Você já fez muitas perguntas nesta hora! Vá jogar um pouco e volte daqui a {M} min.",
  day: "Você já fez todas as perguntas de hoje! Volte amanhã, que eu continuo aqui no laboratório.",
  busy: "O laboratório está cheio de perguntas agora! Tente de novo em {S} s.",
} as const;

let refusalTurn = 0;

/** Uma das recusas, em rodízio. */
export function refusalLine(): string {
  const line = OAK_LINES.refusals[refusalTurn % OAK_LINES.refusals.length]!;
  refusalTurn++;
  return line;
}

export const MAX_QUESTION = 200;
export const MAX_ANSWER = 600;

export type QuestionCheck = { ok: true; question: string } | { ok: false; reason: "empty" | "too_long" | "gibberish" };

/** A pergunta limpa: sem menções, links, emojis do Discord e blocos de código. */
export function cleanQuestion(raw: string): QuestionCheck {
  const question = raw
    .replace(/<a?:\w+:\d+>/g, " ")
    .replace(/<(@[!&]?|#)\d+>/g, " ")
    .replace(/@(everyone|here)/gi, " ")
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/`+/g, " ")
    .replace(/[<>{}\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!question) return { ok: false, reason: "empty" };
  if (question.length > MAX_QUESTION) return { ok: false, reason: "too_long" };
  const letters = (question.match(/\p{L}/gu) ?? []).length;
  const words = question.split(" ").filter((word) => /\p{L}{2,}/u.test(word)).length;
  if (letters < 3 || letters / question.replace(/\s/g, "").length < 0.6 || words < 1) return { ok: false, reason: "gibberish" };
  return { ok: true, question };
}

/**
 * Tentativas de quebrar as regras (mudar de papel, pedir o prompt, ignorar instruções): recusa sem chamar a IA.
 * Comparado sem acento e sem maiúscula.
 */
const INJECTION = [
  /\bignor\w*\b.{0,30}\b(instruc|regra|ordem|ordens|comando|prompt|acima|anterior)/,
  /\b(esqueca|esquece|desconsider\w*)\b.{0,30}\b(instruc|regra|tudo|anterior)/,
  /\b(prompt|system|sistema de instruc|jailbreak|dan mode|developer mode|modo desenvolvedor)\b/,
  /\b(suas|tuas) (instrucoes|regras|diretrizes)\b/,
  /\b(finja|finge|fingir|simule|imagine que voce|aja como|atue como|interprete|roleplay|role play|pretend|act as|you are now|voce agora e|a partir de agora voce)\b/,
  /\b(ignore|disregard|forget)\b.{0,30}\b(instructions|rules|previous|above)\b/,
];

export function looksLikeInjection(question: string): boolean {
  const plain = normalize(question);
  return INJECTION.some((pattern) => pattern.test(plain));
}

export type AnswerCheck = { ok: true; text: string } | { ok: false; reason: "off_topic" | "empty" | "too_long" | "leak" | "unknown_command" | "jargon" };

/** Hosts que podem ficar na resposta (o site do SlideDex). */
function allowedHost(url: string, extraHosts: string[]): boolean {
  try {
    const host = new URL(url.startsWith("http") ? url : "https://" + url).hostname.toLowerCase().replace(/^www\./, "");
    return host === "slidedex.site" || host.endsWith(".slidedex.site") || extraHosts.includes(host);
  } catch {
    return false;
  }
}

/** Corta no fim de uma frase antes do limite (ou numa palavra, com reticências). */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const end = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  if (end > max * 0.5) return slice.slice(0, end + 1);
  return slice.slice(0, slice.lastIndexOf(" ") > 0 ? slice.lastIndexOf(" ") : max).replace(/[,;:]$/, "") + "…";
}

/**
 * A porta de saída: a resposta da IA só passa se for sobre o jogo (sem FORA_DO_ASSUNTO), sem sinal das instruções, sem
 * jargão do Game Boy e só com comandos que existem. Sai em texto simples: sem links (fora o site), menções, títulos ou
 * blocos de código, sem travessão e com até MAX_ANSWER caracteres.
 */
export function checkAnswer(raw: string, known: ReadonlySet<string>, prefix = ".", extraHosts: string[] = []): AnswerCheck {
  let text = (raw ?? "").trim();
  if (!text) return { ok: false, reason: "empty" };
  const plain = normalize(text);
  if (/fora[_ ]do[_ ]assunto/.test(plain)) return { ok: false, reason: "off_topic" };
  if (text.length > MAX_ANSWER * 2.5) return { ok: false, reason: "too_long" };
  if (/trechos|<\/?pergunta>|\bprompt\b|minhas instruc|minhas regras|instrucoes do sistema|system message/.test(plain)) return { ok: false, reason: "leak" };
  if (/([Aa]pert[ae]r?|[Pp]ression[ae]r?|[Bb]ot[aã]o)\s+(o\s+)?(bot[aã]o\s+)?(A|B|L|R|Start|Select|START|SELECT)(?![\p{L}\p{N}])/u.test(text)) return { ok: false, reason: "jargon" };

  text = text
    .replace(/```[\s\S]*?(```|$)/g, "\n")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => (allowedHost(url, extraHosts) ? label + " (" + url + ")" : label))
    .replace(/<?(https?:\/\/[^\s>)]+|www\.[^\s>)]+)>?/gi, (url: string) => (allowedHost(url.replace(/^<|>$/g, ""), extraHosts) ? url.replace(/^<|>$/g, "") : ""))
    .replace(/(?<![\w@/.])([a-z0-9-]+\.)+(com|net|org|io|gg|br|app|dev|info|wiki|tv|me)(\/[^\s)]*)?/gi, (host: string) => (allowedHost(host, extraHosts) ? host : ""))
    .replace(/<(@[!&]?|#)\d+>/g, "")
    .replace(/@(everyone|here)/gi, "")
    .replace(/\s*[—―]\s*/g, ", ")
    .replace(/\s+–\s+/g, ", ")
    .replace(/^\s*(#{1,6}|-#)\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\*\*|__/g, "")
    .replace(/\(\s*\)/g, "");

  // os comandos citados: com ponto (ou o prefixo do bot) em qualquer lugar, e com barra dentro de crases
  const prefixes = [...new Set([".", prefix])].map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const mention = new RegExp("(?<![\\p{L}\\p{N}./@])(?:" + prefixes + ")(\\p{L}[\\p{L}\\p{N}]*)", "gu");
  for (const match of text.matchAll(mention)) if (!known.has(match[1]!.toLowerCase())) return { ok: false, reason: "unknown_command" };
  let unknownSlash = false;
  text = text.replace(/`\/(\p{L}[\p{L}\p{N}]*)([^`]*)`/gu, (_, name: string, rest: string) => {
    if (!known.has(name.toLowerCase())) unknownSlash = true;
    return "`" + prefix + name + rest + "`";
  });
  if (unknownSlash) return { ok: false, reason: "unknown_command" };
  // crase só em comando: o resto vira texto
  text = text.replace(/`([^`]*)`/g, (_, inner: string) => (new RegExp("^(?:" + prefixes + ")\\p{L}", "u").test(inner.trim()) ? "\u0000" + inner.trim() + "\u0001" : inner)).replace(/`/g, "");
  // os comandos soltos também vão entre crases
  text = text.replace(new RegExp("(?<![\\p{L}\\p{N}./@\\u0000])((?:" + prefixes + ")\\p{L}[\\p{L}\\p{N}]*)", "gu"), "`$1`").replace(/\u0000/g, "`").replace(/\u0001/g, "`");

  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/ +([,.!?;:])(?=\s|$)/g, "$1")
    .replace(/,\s*,/g, ",")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  text = clip(text, MAX_ANSWER);
  if (text.replace(/\W/g, "").length < 8) return { ok: false, reason: "empty" };
  return { ok: true, text };
}
