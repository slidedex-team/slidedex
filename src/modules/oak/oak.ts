import type { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { chatCompletion } from "./gateway.js";
import { checkAnswer, cleanQuestion, looksLikeInjection, MAX_QUESTION, OAK_LINES, refusalLine } from "./guard.js";
import type { KnowledgeBase } from "./knowledge.js";
import type { OakLimits } from "./limits.js";
import { buildMessages } from "./prompt.js";

/**
 * A nota mínima (BM25) do melhor trecho para a pergunta ir para a IA; abaixo disso, ou com mais da metade das palavras
 * fora da base (python, futebol, matemática), é recusa sem chamar a IA.
 */
export const MIN_SCORE = 3.5;
/** Quantos trechos vão para a IA, e só os que têm pelo menos esta fração da nota do melhor. */
export const TOP_CHUNKS = 5;
const MIN_RELATIVE = 0.35;

export type OakOutcome = "answered" | "refused" | "error" | "rate_limited" | "invalid" | "away" | "disabled";

export interface OakReply {
  outcome: OakOutcome;
  /** Por que recusou, travou ou limitou (para o log). */
  reason?: string;
  text: string;
  calledAi: boolean;
  ms: number;
}

export interface OakLogger {
  info(message: string, ...meta: unknown[]): void;
  warn(message: string, ...meta: unknown[]): void;
}

export interface OakDeps {
  knowledge(): KnowledgeBase;
  /** Os nomes e atalhos de todos os comandos do bot (sem prefixo, em minúsculas). */
  knownCommands(): ReadonlySet<string>;
  limits: OakLimits;
  key: string | undefined;
  prefix: string;
  logger: OakLogger;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Outros hosts que podem ficar na resposta (o do site configurado). */
  siteHosts?: string[];
}

export interface OakQuestion {
  userId: string;
  guildId: string | null;
  question: string;
  /** O servidor desligou o .oak. */
  disabled?: boolean;
}

/** A chave do gateway: SQUARE_AI_KEY (a chave só de IA) ou, sem ela, SQUARE_CLOUD_API_KEY. */
export function oakKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.SQUARE_AI_KEY?.trim() || env.SQUARE_CLOUD_API_KEY?.trim() || undefined;
}

const fill = (line: string, prefix: string, values: Record<string, string | number> = {}) =>
  Object.entries({ P: prefix, MAX: MAX_QUESTION, ...values }).reduce((text, [key, value]) => text.split("{" + key + "}").join(String(value)), line);

/**
 * Uma pergunta ao Professor Oak, com todas as portas: a chave, o servidor, a pergunta (tamanho, letras), os limites, a
 * tentativa de quebrar as regras, a busca nos documentos (sem trecho bom, nem chama a IA), a IA e a porta de saída.
 */
export async function askOak(deps: OakDeps, input: OakQuestion, now = Date.now()): Promise<OakReply> {
  const started = Date.now();
  const { prefix } = deps;
  let length = input.question.length;
  const done = (outcome: OakOutcome, text: string, reason?: string, calledAi = false): OakReply => {
    const reply: OakReply = { outcome, text, calledAi, ms: Date.now() - started, ...(reason ? { reason } : {}) };
    deps.logger.info("[oak] user=" + input.userId + " guild=" + (input.guildId ?? "-") + " len=" + length + " outcome=" + outcome + (reason ? " reason=" + reason : "") + " ai=" + (calledAi ? "sim" : "nao") + " ms=" + reply.ms);
    return reply;
  };
  if (!deps.key) return done("away", fill(OAK_LINES.away, prefix), "sem_chave");
  if (input.disabled) return done("disabled", fill(OAK_LINES.disabled, prefix), "servidor");
  const checked = cleanQuestion(input.question);
  if (!checked.ok) return done("invalid", fill(checked.reason === "empty" ? OAK_LINES.empty : checked.reason === "too_long" ? OAK_LINES.tooLong : OAK_LINES.gibberish, prefix), checked.reason);
  const question = checked.question;
  length = question.length;
  let limit: Awaited<ReturnType<OakLimits["take"]>>;
  try {
    limit = await deps.limits.take(input.userId, input.guildId, now);
  } catch (error) {
    // sem o banco não dá para contar as perguntas: nada de IA
    deps.logger.warn("[oak] os limites falharam: " + (error instanceof Error ? error.message : String(error)));
    return done("error", OAK_LINES.error, "limites");
  }
  if (!limit.ok) {
    const seconds = Math.max(1, Math.ceil(limit.retryMs / 1000));
    const line = limit.kind === "cooldown" ? OAK_LINES.cooldown : limit.kind === "hour" ? OAK_LINES.hour : limit.kind === "day" ? OAK_LINES.day : OAK_LINES.busy;
    return done("rate_limited", fill(line, prefix, { S: seconds, M: Math.max(1, Math.ceil(seconds / 60)) }), limit.kind);
  }
  if (looksLikeInjection(question)) return done("refused", refusalLine(), "injecao");
  const knowledge = deps.knowledge();
  const coverage = knowledge.coverage(question);
  if (coverage.unknown * 2 > coverage.terms.length) return done("refused", refusalLine(), "palavras_de_fora");
  const hits = knowledge.search(question, TOP_CHUNKS);
  const best = hits[0]?.score ?? 0;
  if (best < MIN_SCORE) return done("refused", refusalLine(), "sem_trecho");
  const relevant = hits.filter((hit) => hit.score >= best * MIN_RELATIVE);
  let raw: string;
  try {
    raw = await chatCompletion(buildMessages(question, relevant), { key: deps.key, ...(deps.fetch ? { fetch: deps.fetch } : {}), timeoutMs: deps.timeoutMs ?? 20_000 });
  } catch (error) {
    const reason = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? "timeout" : "gateway";
    deps.logger.warn("[oak] a IA falhou (" + reason + "): " + (error instanceof Error ? error.message : String(error)).replaceAll(deps.key, "***"));
    return done("error", OAK_LINES.error, reason, true);
  }
  const answer = checkAnswer(raw, deps.knownCommands(), prefix, deps.siteHosts ?? []);
  if (!answer.ok) return done("refused", answer.reason === "unknown_command" || answer.reason === "jargon" ? fill(OAK_LINES.unknown, prefix) : refusalLine(), answer.reason, true);
  return done("answered", answer.text, undefined, true);
}

/** O .oak desligado por servidor (o .adm oak off), guardado nos ajustes do bot e numa cópia em memória. */
const switches = new WeakMap<object, Map<string, boolean>>();
const switchKey = (guildId: string) => "oak-off:" + guildId;

export async function oakDisabled(store: { rooms?: RoomRepository | undefined }, guildId: string | null): Promise<boolean> {
  if (!guildId) return false;
  const cache = switches.get(store) ?? new Map<string, boolean>();
  switches.set(store, cache);
  const cached = cache.get(guildId);
  if (cached !== undefined) return cached;
  const off = Boolean(await store.rooms?.get<{ off: boolean }>("config", switchKey(guildId)).catch(() => undefined));
  cache.set(guildId, off);
  return off;
}

export async function setOakDisabled(store: { rooms?: RoomRepository | undefined }, guildId: string, off: boolean, now = Date.now()): Promise<void> {
  const cache = switches.get(store) ?? new Map<string, boolean>();
  switches.set(store, cache);
  if (off) await store.rooms?.save("config", switchKey(guildId), { off: true, at: now }, now + 100 * 365 * 86_400_000);
  else await store.rooms?.delete("config", switchKey(guildId));
  cache.set(guildId, off);
}
