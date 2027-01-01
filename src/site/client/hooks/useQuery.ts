import { useCallback, useEffect, useSyncExternalStore } from "react";
import { boot } from "../boot.js";

/**
 * As leituras da API com cache: cada endereço guarda a última resposta (a casca da página já traz as da primeira tela,
 * então ela abre sem piscar). Voltar a uma tela mostra o que já veio e confere de novo por trás quando ficou velho.
 */
interface Entry {
  status: number;
  body: unknown;
  at: number;
  loading: boolean;
}

const STALE_MS = 30_000;
/** Com a versão no endereço (?v=), a resposta não muda: vem do cache do navegador e não é conferida de novo. */
const fixed = (url: string) => /[?&]v=/.test(url);
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

for (const [url, reply] of Object.entries(boot.dados ?? {})) cache.set(url, { ...reply, at: Date.now(), loading: false });

/**
 * A sessão acabou (ou a pessoa não está mais no servidor): a API responde 401 com o endereço da tela de entrar, e o
 * site vai para lá voltando depois para a página atual (sem isso a tela ficaria no esqueleto para sempre).
 */
function toLogin(body: unknown): void {
  const entrar = (body as { entrar?: unknown } | null)?.entrar;
  if (typeof entrar !== "string" || !entrar.startsWith("/entrar") || /^\/entrar(\/|$|\?)/.test(window.location.pathname)) return;
  const target = new URL(entrar, window.location.origin);
  if (!target.searchParams.has("volta")) target.searchParams.set("volta", window.location.pathname + window.location.search);
  window.location.assign(target.pathname + target.search);
}

/** A conta não está (ou não está mais) liberada no teste fechado: a API responde 403 com a tela dela. */
function toClosed(body: unknown): void {
  const tela = (body as { tela?: unknown } | null)?.tela;
  if ((tela === "/waitlist" || tela === "/banido") && window.location.pathname !== tela) window.location.assign(tela);
}

/** GET de JSON: { status, body } (status 0 quando a rede falhou). */
export async function fetchJson(url: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  try {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
    const body = await response.json().catch(() => null);
    if (response.status === 401) toLogin(body);
    if (response.status === 403) toClosed(body);
    return { status: response.status, body };
  } catch {
    return { status: 0, body: { erro: "Não deu para falar com o site. Confira a conexão e tente de novo." } };
  }
}

/** Busca (ou confere de novo) um endereço e avisa quem está olhando. */
export function load(url: string, force = false): Promise<void> {
  const known = cache.get(url);
  if (known?.loading) return Promise.resolve();
  if (known && !force && (Date.now() - known.at < STALE_MS || (fixed(url) && known.status === 200))) return Promise.resolve();
  cache.set(url, { status: known?.status ?? 0, body: known?.body, at: known?.at ?? 0, loading: true });
  notify();
  return fetchJson(url, fixed(url) ? { cache: "default" } : undefined).then((reply) => {
    // sem rede ou com o site reiniciando, a tela continua com o que já tinha (velho: a próxima leitura confere)
    const kept = known?.status === 200 && (!reply.status || (reply.status >= 500 && !reply.body));
    cache.set(url, kept ? { ...known, at: 0, loading: false } : { ...reply, at: Date.now(), loading: false });
    notify();
  });
}

// a rede voltou: o que não carregou por falta dela carrega sozinho
if (typeof window !== "undefined")
  window.addEventListener("online", () => {
    for (const [url, entry] of cache) if ((!entry.status || !entry.at) && !entry.loading) void load(url, true);
  });

/** Esquece um endereço (depois de salvar): quem está olhando continua com o que tinha e recebe a leitura nova. */
export const forget = (url: string) => {
  const known = cache.get(url);
  if (known) cache.set(url, { ...known, at: 0, loading: false });
  void load(url, true);
};

/** O que já veio de um endereço. */
export const peek = (url: string) => cache.get(url);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export interface Query<T> {
  data: T | undefined;
  /** a mensagem de erro do site (ou da rede) */
  error: string | undefined;
  /** o código HTTP da última resposta (0 sem resposta) */
  status: number;
  loading: boolean;
  reload: () => Promise<void>;
}

export function useQuery<T>(url: string | null): Query<T> {
  const entry = useSyncExternalStore(subscribe, () => (url ? peek(url) : undefined));
  // também quando o endereço sai do cache com a tela aberta: senão ela fica no esqueleto esperando uma leitura que não vem
  const missing = !entry;
  useEffect(() => {
    if (url) void load(url);
  }, [url, missing]);
  const reload = useCallback(() => (url ? load(url, true) : Promise.resolve()), [url]);
  const ok = entry && entry.status >= 200 && entry.status < 300;
  const failed = entry && !entry.loading && !ok && entry.at > 0;
  return {
    data: ok ? (entry.body as T) : undefined,
    error: failed ? ((entry.body as { erro?: string } | null)?.erro ?? "Não deu para carregar agora. Tente de novo em instantes.") : undefined,
    status: entry?.status ?? 0,
    loading: !entry || (entry.loading && !ok),
    reload,
  };
}
