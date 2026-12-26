import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { boot } from "../boot.js";
import { fetchJson } from "../hooks/useQuery.js";
import { useMe } from "../hooks/useMe.js";
import { navigate, useLocation } from "../router.js";
import { Icon } from "./Icon.js";

/**
 * A busca do site: abre pelo cabeçalho, pela tecla / ou por Ctrl+K (Cmd+K no Mac). Acha jogadores (só para quem entrou),
 * Pokémon, golpes, itens, NPCs e lugares do mapa; as setas escolhem, Enter abre e Esc fecha. No celular ocupa a tela.
 */
interface Hit {
  titulo: string;
  sub?: string;
  href: string;
  imagem?: string;
}
interface Group {
  id: string;
  nome: string;
  itens: Hit[];
}

let isOpen = false;
const watchers = new Set<() => void>();
const set = (value: boolean) => {
  isOpen = value;
  for (const watcher of watchers) watcher();
};
export const openSearch = () => set(true);

const GROUP_ICONS: Record<string, string> = { jogadores: "users", pokemon: "book-open", golpes: "zap", itens: "package", npcs: "message-square-quote", lugares: "map-pin" };
const SHORTCUTS: Hit[] = [
  { titulo: "Jogadores do servidor", sub: "Todos os treinadores, com insígnias e Pokédex", href: "/jogadores" },
  { titulo: "Pokédex", sub: "Os 386 Pokémon da Gen 3", href: "/pokedex" },
  { titulo: "Mapa ao vivo", sub: boot.config.regiao ? "Hoenn" : "Kanto e as Sevii Islands", href: "/mapa" },
  { titulo: "NPCs", sub: "Treinadores, líderes e lojas", href: "/npcs" },
  { titulo: "Ranking", sub: "O pódio do servidor", href: "/ranking" },
  { titulo: "Como jogar", sub: "Aulas para digitar e clicar", href: "/tutorial" },
  { titulo: "Comandos", sub: "A lista de comandos e mais dicas", href: "/comandos" },
];

function typing(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null;
  return Boolean(node && (node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)));
}

export function SearchDialog() {
  const open = useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => isOpen,
  );
  const me = useMe();
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  useEffect(() => set(false), [pathname]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.key === "k" || event.key === "K") && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        set(!isOpen);
      } else if (event.key === "/" && !typing(event.target) && !isOpen) {
        event.preventDefault();
        set(true);
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  useEffect(() => {
    if (!open) return;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const before = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => input.current?.select());
    return () => {
      document.documentElement.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    const text = query.trim();
    setActive(0);
    if (!text) {
      setGroups(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    let current = true;
    const timer = window.setTimeout(() => {
      void fetchJson("/api/busca?q=" + encodeURIComponent(text)).then((reply) => {
        if (!current) return;
        setGroups(reply.status === 200 ? (reply.body.grupos as Group[]) : []);
        setBusy(false);
      });
    }, 140);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  const hits = useMemo(() => (groups ? groups.flatMap((group) => group.itens) : SHORTCUTS), [groups]);
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;
  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    set(false);
    setQuery("");
    navigate(hit.href);
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (hits.length ? (index + 1) % hits.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (hits.length ? (index - 1 + hits.length) % hits.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(hits[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      set(false);
    }
  };
  let index = -1;
  const row = (hit: Hit) => {
    index++;
    const mine = index;
    return (
      <li key={hit.href + mine}>
        <a
          href={hit.href}
          data-active={mine === active}
          onMouseMove={() => setActive(mine)}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            go(hit);
          }}
          className="flex min-h-12 items-center gap-3 rounded-md px-2.5 py-1.5 data-[active=true]:bg-bg-2 data-[active=true]:shadow-[inset_3px_0_0_var(--red)]"
        >
          <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-bg-2">{hit.imagem ? <img src={hit.imagem} alt="" className="max-h-10 max-w-10 object-contain" loading="lazy" /> : <Icon name="arrow-right" className="text-ink-3" />}</span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-read">{hit.titulo}</b>
            {hit.sub ? <span className="block truncate text-label text-ink-2">{hit.sub}</span> : null}
          </span>
        </a>
      </li>
    );
  };
  return (
    <div className="fixed inset-0 z-80" role="dialog" aria-modal="true" aria-label="Buscar no SlideDex">
      <div className="absolute inset-0 animate-fade bg-black/40" onClick={() => set(false)} aria-hidden="true" />
      <div className="win-pop absolute inset-0 flex animate-pop flex-col overflow-hidden rounded-none md:inset-x-auto md:top-[10vh] md:left-1/2 md:max-h-[76vh] md:w-[min(640px,calc(100vw-48px))] md:-translate-x-1/2 md:rounded-win md:bottom-auto">
        <div className="flex items-center gap-2 border-b-2 border-line p-2.5">
          <label className="input flex-1">
            <Icon name="search" />
            <input
              ref={input}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKey}
              placeholder={me?.logado ? "Jogador, Pokémon, golpe, item, NPC ou lugar" : "Pokémon, golpe, item, NPC ou lugar"}
              aria-label="Buscar"
              aria-controls="search-results"
              aria-activedescendant={undefined}
              autoComplete="off"
              enterKeyHint="go"
            />
          </label>
          <button type="button" className="icon-btn" aria-label="Fechar a busca" onClick={() => set(false)}>
            <Icon name="x" />
          </button>
        </div>
        <div ref={list} id="search-results" className="flex-1 overflow-y-auto overscroll-contain p-2.5" aria-live="polite">
          {!groups ? (
            <>
              <p className="px-2.5 pt-1 pb-2 pixel-1 text-ink-2">Atalhos</p>
              <ul>{SHORTCUTS.map(row)}</ul>
              {!me?.logado ? <p className="mt-3 rounded-md bg-bg-2 px-3 py-2.5 text-read text-ink-2">Entre com o Discord para achar também os jogadores do servidor.</p> : null}
            </>
          ) : groups.length ? (
            groups.map((group) => (
              <section key={group.id} className="mb-2">
                <h2 className="flex items-center gap-2 px-2.5 pt-2 pb-1 pixel-1 text-ink-2">
                  <Icon name={GROUP_ICONS[group.id] ?? "search"} className="size-4!" />
                  {group.nome}
                </h2>
                <ul>{group.itens.map(row)}</ul>
              </section>
            ))
          ) : busy ? (
            <p className="px-3 py-6 text-center text-ink-2">Buscando…</p>
          ) : (
            <p className="px-3 py-6 text-center text-ink-2">Nada com "{query.trim()}". Tente outro nome.</p>
          )}
        </div>
        <p className="hidden border-t-2 border-line px-4 py-2 text-label text-ink-3 md:block">
          <kbd className="">↑</kbd> <kbd className="">↓</kbd> escolhem · <kbd className="">Enter</kbd> abre · <kbd className="">Esc</kbd> fecha
        </p>
      </div>
    </div>
  );
}
