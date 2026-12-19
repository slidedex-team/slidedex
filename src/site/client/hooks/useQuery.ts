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
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

for (const [url, reply] of Object.entries(boot.dados ?? {})) cache.set(url, { ...reply, at: Date.now(), loading: false });

/** GET de JSON: { status, body } (status 0 quando a rede falhou). */
export async function fetchJson(url: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  try {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch {
    return { status: 0, body: { erro: "Não deu para falar com o site. Confira a conexão e tente de novo." } };
  }
}

/** Busca (ou confere de novo) um endereço e avisa quem está olhando. */
export function load(url: string, force = false): Promise<void> {
  const known = cache.get(url);
  if (known?.loading) return Promise.resolve();
  if (known && !force && Date.now() - known.at < STALE_MS) return Promise.resolve();
  cache.set(url, { status: known?.status ?? 0, body: known?.body, at: known?.at ?? 0, loading: true });
  notify();
  return fetchJson(url).then((reply) => {
    cache.set(url, { ...reply, at: Date.now(), loading: false });
    notify();
  });
}

/** Esquece um endereço (depois de salvar, a próxima leitura vem nova). */
export const forget = (url: string) => {
  cache.delete(url);
  notify();
};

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
  const entry = useSyncExternalStore(subscribe, () => (url ? cache.get(url) : undefined));
  useEffect(() => {
    if (url) void load(url);
  }, [url]);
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
