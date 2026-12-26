import { useEffect, useRef, useState } from "react";
import { EDITIONS } from "../../../domain/games.js";
import { useMe } from "../hooks/useMe.js";
import { useOnline } from "../hooks/useLive.js";
import { useTheme } from "../hooks/useTheme.js";
import { Link, useLocation } from "../router.js";
import type { Me } from "../types.js";
import { Icon } from "./Icon.js";
import { Skeleton } from "./Skeleton.js";
import { openSearch } from "./Search.js";

/** As telas do menu: a aba ativa no cabeçalho e na barra de baixo do celular. */
export type Section = "inicio" | "mapa" | "jogadores" | "pokedex" | "ajuda" | "voce";

/** O perfil de outra pessoa é de Jogadores; o de quem entrou (mine), de Você. */
export function sectionOf(pathname: string, mine?: string | null): Section | null {
  const [, first = "", name] = pathname.split("/");
  if (!first) return "inicio";
  if (first === "mapa") return "mapa";
  if (["jogadores", "ranking", "torneio"].includes(first) || (first === "perfil" && name && name !== encodeURIComponent(mine ?? ""))) return "jogadores";
  if (["pokedex", "golpes", "itens", "npcs", "versoes"].includes(first)) return "pokedex";
  if (first === "comandos" || first === "tutorial") return "ajuda";
  if (first === "perfil" || first === "personagem" || first === "pokemon-box") return "voce";
  return null;
}

const NAV: [Section, string, string][] = [
  ["inicio", "/", "Início"],
  ["mapa", "/mapa", "Mapa"],
  ["jogadores", "/jogadores", "Jogadores"],
  ["pokedex", "/pokedex", "Pokédex"],
  ["ajuda", "/tutorial", "Ajuda"],
];

/** A marca: a Poké Ball desenhada no CSS e o nome na fonte do jogo. */
export function Mark({ light = true, link = true }: { light?: boolean; link?: boolean }) {
  const className = "inline-flex shrink-0 items-center gap-2 pixel-2 " + (link ? "hover:brightness-110 " : "") + (light ? "text-white shade-top" : "text-red shade-red");
  const content = (
    <>
      <span aria-hidden="true" className="ball max-md:[--s:20px]" />
      <span>SlideDex</span>
    </>
  );
  // na tela de entrar o logo não leva a lugar nenhum: sem login, o início não abre
  return link ? (
    <Link to="/" aria-label="SlideDex, início" className={className}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

/** Quantos estão jogando agora (leva a quem são). */
function OnlineChip() {
  const { count, ready } = useOnline();
  if (!ready) return <Skeleton variant="rect" className="h-11 w-12 opacity-40 lg:w-24" />;
  return (
    <Link to="/jogadores?online=1" data-tip={count === 1 ? "1 pessoa jogando agora" : count + " pessoas jogando agora"} className="inline-flex h-11 items-center gap-2 rounded-md bg-black/20 px-3 text-read font-bold text-white no-shade hover:bg-black/30 max-md:px-2.5">
      <span className="pulse shadow-[0_0_0_2px_rgba(255,255,255,.5)]" />
      <span className="tnum">{count}</span>
      <span className="max-lg:sr-only">online</span>
    </Link>
  );
}

const headerButton = "grid size-11 place-items-center rounded-md text-white hover:bg-black/20";

function ThemeButton() {
  const { theme, toggle } = useTheme();
  return (
    <button type="button" className={headerButton} aria-label={theme === "dark" ? "Usar o modo claro" : "Usar o modo escuro"} aria-pressed={theme === "dark"} onClick={toggle}>
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}

/** O botão da busca: no computador parece um campo (com o atalho), no celular é a lupa. */
function SearchButton() {
  return (
    <>
      <button type="button" className={headerButton + " 2xl:hidden"} aria-label="Buscar jogadores, Pokémon, golpes, itens, NPCs e lugares" onClick={openSearch}>
        <Icon name="search" />
      </button>
      <button
        type="button"
        onClick={openSearch}
        className="hidden h-10 w-48 items-center gap-2 rounded-md border-2 border-frame bg-raised px-3 text-left text-read text-ink-3 shadow-[inset_0_3px_0_var(--bg-2)] hover:text-ink-2 2xl:inline-flex"
        aria-label="Buscar jogadores, Pokémon, golpes, itens, NPCs e lugares"
      >
        <Icon name="search" />
        <span className="flex-1 truncate">Buscar…</span>
        <kbd className="rounded border border-line-2 bg-bg-2 px-1.5 text-label text-ink-2">/</kbd>
      </button>
    </>
  );
}

/** O que é só de quem joga: no menu da foto e no próprio perfil. */
export const yours = (jogo: NonNullable<Me["jogo"]>): { to: string; icon: string; title: string; about: string }[] => [
  { to: "/pokemon-box", icon: "monitor", title: "Pokémon Box", about: "Arrume as caixas" },
  { to: "/personagem", icon: "shirt", title: "Personagem", about: "Mude o visual" },
  { to: "/versoes", icon: "gamepad-2", title: "Versão", about: jogo.edicao ? "Pokémon " + EDITIONS[jogo.edicao].label : "Escolha a sua" },
];

export function AccountMenu() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (!me) return <Skeleton variant="circle" className="size-11 opacity-40" />;
  if (!me.logado) {
    if (!me.configurado) return null;
    return (
      <Link to="/entrar" className="btn btn-s btn-float pixel-1 no-shade max-md:px-3">
        Entrar
      </Link>
    );
  }
  const item = "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-read font-bold leading-tight hover:bg-bg-2 [&_.i]:text-ink-2";
  const sub = "block text-label font-medium text-ink-3";
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-current={sectionOf(pathname, me.perfil) === "voce" ? "page" : undefined}
        onClick={() => setOpen(!open)}
        className="md:aria-[current=page]:bg-white md:aria-[current=page]:text-[#383840] inline-flex h-11 items-center gap-2 rounded-lg border-2 border-black/25 bg-black/15 py-0 pr-2.5 pl-1 text-read font-bold text-white no-shade hover:bg-black/25 max-md:border-0 max-md:bg-transparent max-md:px-0.5"
      >
        {me.avatar ? <img src={me.avatar} alt="" width={32} height={32} className="smooth size-8 rounded-full bg-bg-2" /> : <span className="av" style={{ ["--s" as string]: "32px" }} />}
        <span className="max-w-32 truncate max-lg:hidden">{me.nome ?? "Você"}</span>
        <Icon name="chevron-down" className="size-4! max-md:hidden" />
      </button>
      {open ? (
        <div role="menu" className="win-pop absolute top-[calc(100%+8px)] right-0 z-60 w-64 animate-pop p-2.5 text-ink">
          <p className="mb-1 border-b-2 border-line px-3 pt-2 pb-2">
            <b className="block text-read">{me.nome}</b>
            <span className="text-label text-ink-3">Entrou com o Discord</span>
          </p>
          {me.perfil ? (
            <Link role="menuitem" to={"/perfil/" + encodeURIComponent(me.perfil)} className={item}>
              <Icon name="user-round" />
              Meu perfil
            </Link>
          ) : null}
          {me.jogo ? (
            yours(me.jogo).map(({ to, icon, title, about }) => (
              <Link key={to} role="menuitem" to={to} className={item}>
                <Icon name={icon} />
                <span>
                  {title}
                  <small className={sub}>{about}</small>
                </span>
              </Link>
            ))
          ) : (
            <Link role="menuitem" to="/perfil" className={item}>
              <Icon name="sparkles" />
              <span>
                Começar a jogar<small className={sub}>Use .cadastro no Discord</small>
              </span>
            </Link>
          )}
          {me.dono ? (
            <Link role="menuitem" to="/admin" className={item}>
              <Icon name="crown" />
              <span>
                Painel<small className={sub}>Só para os donos do bot</small>
              </span>
            </Link>
          ) : null}
          <Link role="menuitem" to="/tutorial" className={item + " md:hidden"}>
            <Icon name="circle-help" />
            <span>
              Ajuda<small className={sub}>Como jogar e os comandos</small>
            </span>
          </Link>
          <a role="menuitem" href="/sair" className={item}>
            <Icon name="log-out" />
            Sair
          </a>
        </div>
      ) : null}
    </div>
  );
}

/** O topo: a faixa vermelha do jogo (borda escura e o fio claro), o menu, a busca, quem está online, o tema e a conta. */
export function Header() {
  const { pathname } = useLocation();
  const active = sectionOf(pathname, useMe()?.perfil);
  return (
    <header className="site-head sticky top-0 z-40 h-(--head) border-b-4 border-top-dark bg-top shadow-[inset_0_-3px_0_var(--top-hi)]">
      <div className="mx-auto flex h-full max-w-[1240px] items-center gap-1.5 px-3 sm:px-4 md:gap-3 md:px-6 lg:px-7">
        <Mark />
        <nav aria-label="Principal" className="ml-2 hidden items-center gap-0.5 md:flex lg:ml-4">
          {NAV.map(([section, href, label]) => (
            <Link
              key={section}
              to={href}
              aria-current={section === active ? "page" : undefined}
              className="nav-link inline-flex h-10 items-center rounded px-2.5 pixel-1 xl:pixel-2 whitespace-nowrap text-white shade-top hover:bg-black/15 aria-[current=page]:bg-white aria-[current=page]:text-[#383840] aria-[current=page]:shadow-[inset_0_-3px_0_#d8d0c0] aria-[current=page]:[--shc:#d5d5cd]"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 md:gap-2">
          <SearchButton />
          <OnlineChip />
          <ThemeButton />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

/** As abas do celular: as do menu, com Você no lugar da Ajuda (que fica dentro dele). */
export function BottomTabs() {
  const { pathname } = useLocation();
  const me = useMe();
  const active = sectionOf(pathname, me?.perfil);
  const you = me?.logado ? (me.perfil ? "/perfil/" + encodeURIComponent(me.perfil) : "/perfil") : "/entrar";
  const tabs: [Section, string, string, string][] = [
    ["inicio", "/", "Início", "house"],
    ["mapa", "/mapa", "Mapa", "map"],
    ["jogadores", "/jogadores", "Jogadores", "users"],
    ["pokedex", "/pokedex", "Pokédex", "book-open"],
    ["voce", you, "Você", "user-round"],
  ];
  return (
    <nav aria-label="Principal" className="site-tabs safe-bottom fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t-4 border-top-dark bg-raised shadow-[inset_0_3px_0_var(--line)] md:hidden">
      {tabs.map(([section, href, label, icon]) => (
        <Link
          key={section}
          to={href}
          aria-current={section === active || (section === "voce" && active === "ajuda") ? "page" : undefined}
          className="flex h-16 flex-col items-center justify-center gap-1 text-label font-bold text-ink-3 aria-[current=page]:text-red [&_.i]:size-[22px]"
        >
          <Icon name={icon} />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="border-t-4 border-top-dark bg-raised pt-6 pb-[calc(var(--tab)+28px)] text-read text-ink-2 md:pb-9">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 md:px-7">
        <p className="max-w-3xl">SlideDex é um bot de Discord feito por fãs. Pokémon e os nomes relacionados são marcas da Nintendo, Game Freak e Creatures. Gráficos e dados dos projetos pokefirered, pokeemerald e pokeruby.</p>
      </div>
    </footer>
  );
}
