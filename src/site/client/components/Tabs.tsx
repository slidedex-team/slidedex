import { useEffect, useRef } from "react";
import { Link } from "../router.js";

/** As abas do jogo (seg): a escolhida em tinta com a seta do menu. Com href, cada aba é um link. */
export function Tabs<T extends string>({ items, value, onChange, label, className = "" }: { items: { id: T; label: string; href?: string }[]; value: T | null; onChange?: (id: T) => void; label: string; className?: string }) {
  // na tela estreita as abas rolam de lado: a escolhida nunca fica escondida
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const chosen = bar.current?.querySelector<HTMLElement>("[aria-selected=true]");
    if (bar.current && chosen) bar.current.scrollLeft = chosen.offsetLeft - (bar.current.clientWidth - chosen.offsetWidth) / 2;
  }, [value]);
  return (
    <nav ref={bar} className={"seg " + className} aria-label={label} role={onChange ? "tablist" : undefined}>
      {items.map((item) =>
        item.href ? (
          <Link key={item.id} to={item.href} aria-selected={item.id === value} aria-current={item.id === value ? "page" : undefined}>
            {item.label}
          </Link>
        ) : (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === value} onClick={() => onChange?.(item.id)}>
            {item.label}
          </button>
        ),
      )}
    </nav>
  );
}

/** Tudo que é consulta do jogo: Pokémon, Golpes, Itens, NPCs e Versões. */
export function CatalogTabs({ active }: { active: "pokedex" | "golpes" | "itens" | "npcs" | "versoes" }) {
  return (
    <Tabs
      label="Catálogo"
      value={active}
      items={[
        { id: "pokedex", label: "Pokémon", href: "/pokedex" },
        { id: "golpes", label: "Golpes", href: "/golpes" },
        { id: "itens", label: "Itens", href: "/itens" },
        { id: "npcs", label: "NPCs", href: "/npcs" },
        { id: "versoes", label: "Versões", href: "/versoes" },
      ]}
    />
  );
}

/** Quem joga no servidor, o ranking e o torneio. */
export function CommunityTabs({ active }: { active: "ranking" | "jogadores" | "torneio" }) {
  return (
    <Tabs
      label="Jogadores"
      value={active}
      items={[
        { id: "jogadores", label: "Todos", href: "/jogadores" },
        { id: "ranking", label: "Ranking", href: "/ranking" },
        { id: "torneio", label: "Torneio", href: "/torneio" },
      ]}
    />
  );
}

/** A Ajuda: as aulas e a lista de comandos. */
export function HelpTabs({ active }: { active: "tutorial" | "comandos" }) {
  return (
    <Tabs
      label="Ajuda"
      value={active}
      items={[
        { id: "tutorial", label: "Como jogar", href: "/tutorial" },
        { id: "comandos", label: "Comandos", href: "/comandos" },
      ]}
    />
  );
}
