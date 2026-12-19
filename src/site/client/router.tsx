import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

/**
 * O roteador do site, em poucas linhas, com a History API: os links internos trocam a tela sem recarregar a página, o
 * voltar do navegador funciona e a rolagem volta para onde estava. O mapa também usa o histórico (os andares e os
 * prédios): as entradas dele ficam na mesma tela, sem trocar de rota.
 */
export interface Location {
  pathname: string;
  search: URLSearchParams;
  /** muda a cada navegação feita por link (a mesma tela com outro endereço, como /mapa?local=…, recomeça) */
  nav: number;
}

let nav = 0;
let location_ = read();
const watchers = new Set<() => void>();
const scrolls = new Map<string, number>();
let entry = 0;

function read(): Location {
  return { pathname: location.pathname, search: new URLSearchParams(location.search), nav };
}

function key(): string {
  return String((history.state as { k?: string } | null)?.k ?? "0");
}

function publish(): void {
  location_ = read();
  for (const watcher of watchers) watcher();
}

/** Endereços que não são telas do app (vão ao servidor de verdade). */
const SERVER_ONLY = /^\/(api|img|static|fonte|sair|entrar\/)/;

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  const url = new URL(to, location.href);
  if (url.origin !== location.origin || SERVER_ONLY.test(url.pathname)) {
    location.href = url.href;
    return;
  }
  scrolls.set(key(), window.scrollY);
  const state = { k: String(Date.now()) + "-" + ++entry };
  if (options.replace) history.replaceState(state, "", url.pathname + url.search + url.hash);
  else history.pushState(state, "", url.pathname + url.search + url.hash);
  nav++;
  publish();
  if (!url.hash) window.scrollTo(0, 0);
}

/** Troca só a busca do endereço (os filtros de uma lista), sem nova entrada no histórico nem rolagem. */
export function setSearch(params: URLSearchParams): void {
  const search = params.toString();
  history.replaceState(history.state, "", location.pathname + (search ? "?" + search : ""));
  publish();
}

function onPop(): void {
  const before = location_.pathname;
  publish();
  if (location.pathname !== before) requestAnimationFrame(() => window.scrollTo(0, scrolls.get(key()) ?? 0));
}

/** Liga o roteador: os cliques em links internos (também os do mapa e do texto do servidor) e o voltar do navegador. */
export function startRouter(): void {
  history.scrollRestoration = "manual";
  if (!(history.state as { k?: string } | null)?.k) history.replaceState({ ...(history.state ?? {}), k: "0" }, "");
  window.addEventListener("popstate", onPop);
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || link.target || link.hasAttribute("download") || link.dataset.reload !== undefined) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || SERVER_ONLY.test(url.pathname)) return;
    event.preventDefault();
    if (url.pathname === location.pathname && url.search === location.search && url.hash) {
      document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
      return;
    }
    navigate(url.pathname + url.search + url.hash);
  });
}

export function useLocation(): Location {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => location_,
  );
}

/** Um link interno (o clique é tratado pelo roteador, como qualquer <a> do site). */
export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return <a href={to} onClick={(event: MouseEvent<HTMLAnchorElement>) => onClick?.(event)} {...rest} />;
}

/** Confere o endereço com o modelo ("/pokedex/:slug") e devolve os parâmetros. */
export function match(pattern: string, pathname: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const have = pathname.split("/").filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < want.length; index++) {
    const part = want[index]!;
    if (part.startsWith(":")) {
      try {
        params[part.slice(1)] = decodeURIComponent(have[index]!);
      } catch {
        return null;
      }
    } else if (part !== have[index]) return null;
  }
  return params;
}
