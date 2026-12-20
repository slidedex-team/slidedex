import { useCallback, useMemo, useState } from "react";
import { boot } from "../boot.js";
import { ButtonLink } from "../components/Button.js";
import { Drawer } from "../components/Drawer.js";
import { EmptyState } from "../components/EmptyState.js";
import { Loading, Skeleton } from "../components/Skeleton.js";
import { ChipGroup, SearchInput, Toggle } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { PokemonSprite } from "../components/Sprites.js";
import { CatalogTabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { fold } from "../dom.js";
import { fmt } from "../format.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link, setSearch, useLocation } from "../router.js";

interface Entry {
  slug: string;
  nome: string;
  numero: number;
  tipos: string[];
  jogo?: true;
}

interface Dex {
  pokemon: Entry[];
  porEspecie: Record<number, number>;
  total: number;
}

interface Summary {
  nome: string;
  slug: string;
  numero: number;
  especie: string;
  tipos: { id: string; nome: string; cor: string }[];
  texto: string;
  atributos: { nome: string; valor: number }[];
  onde: { lugar: string; mapa: string; como: string }[];
}

export const dexNo = (numero: number) => "#" + String(numero).padStart(3, "0");

/** O que aparece na gaveta: a arte animada, os atributos e onde encontrar, com as setas para o vizinho. */
function DexDrawer({ slug, owners, prev, next, go }: { slug: string; owners: number; prev?: Entry; next?: Entry; go: (slug: string) => void }) {
  const { data, error } = useQuery<Summary>("/api/pokedex/" + encodeURIComponent(slug));
  if (error) return <EmptyState title="Não deu para abrir">{error}</EmptyState>;
  if (!data)
    return (
      <Loading className="pb-8">
        <Skeleton variant="rect" className="h-52 rounded-b-none md:h-64" />
        <div className="grid gap-3 px-5 pt-5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-3 w-full" />
          ))}
        </div>
      </Loading>
    );
  const max = Math.max(...data.atributos.map((stat) => stat.valor));
  const arrow = "pointer-events-auto grid size-11 place-items-center rounded-full bg-raised shadow-soft disabled:opacity-35";
  return (
    <div className="pb-8">
      <div className="relative grid h-52 place-items-center rounded-t-[5px] border-b-2 border-line-2 bg-bg-2 md:h-64">
        <PokemonSprite slug={data.slug} kind="animated" size={192} alt={data.nome} lazy={false} className="size-40 md:size-48" />
        <div className="pointer-events-none absolute inset-x-3.5 bottom-3.5 flex justify-between">
          <button type="button" className={arrow} aria-label={prev ? "Anterior: " + prev.nome : "Anterior"} disabled={!prev} onClick={() => prev && go(prev.slug)}>
            <Icon name="chevron-left" />
          </button>
          <button type="button" className={arrow} aria-label={next ? "Próximo: " + next.nome : "Próximo"} disabled={!next} onClick={() => next && go(next.slug)}>
            <Icon name="chevron-right" />
          </button>
        </div>
      </div>
      <div className="px-5 md:px-7.5">
        <div className="pt-5">
          <p className="pixel-1 text-ink-3">{dexNo(data.numero)}</p>
          <h2 className="mt-0.5">{data.nome}</h2>
          <p className="mt-0.5 text-ink-2">{data.especie}</p>
          <div className="mt-3 flex gap-1.5">
            {data.tipos.map((tipo) => (
              <span key={tipo.id} className="type" style={{ ["--c" as string]: tipo.cor }}>
                {tipo.nome}
              </span>
            ))}
          </div>
        </div>
        {data.texto ? <p className="mt-4 leading-relaxed">{data.texto}</p> : null}
        {owners ? (
          <p className="mt-7 flex items-center gap-3 text-[14px] text-ink-2">
            <Icon name="users" />
            {owners === 1 ? "1 treinador do servidor já pegou." : owners + " treinadores do servidor já pegaram."}
          </p>
        ) : null}
        <section className="mt-7">
          <h3 className="mb-3 pixel-1">Atributos base</h3>
          <div className="grid grid-cols-[96px_34px_1fr] items-center gap-x-3 gap-y-2.5 text-[13.5px]">
            {data.atributos.map((stat) => (
              <div key={stat.nome} className="contents">
                <span className="text-ink-2">{stat.nome}</span>
                <b className="text-right font-semibold tnum">{stat.valor}</b>
                <div className="meter">
                  <i className={"animate-grow " + (stat.valor === max ? "bg-red" : "bg-ink")} style={{ width: Math.min(100, (stat.valor / 180) * 100).toFixed(1) + "%" }} />
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="mt-7">
          <h3 className="mb-3 pixel-1">Onde encontrar</h3>
          {data.onde.length ? (
            <ul>
              {data.onde.map((place, index) => (
                <li key={index} className="flex items-center gap-3 border-t-2 border-line py-2.5 last:border-b-2">
                  <span className="box grid size-9 shrink-0 place-items-center bg-bg-2 text-red [&_.i]:size-4">
                    <Icon name="map-pin" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-round text-[14.5px] font-bold">{place.lugar}</p>
                    <span className="text-[12.5px] text-ink-2">{place.como}</span>
                  </div>
                  <Link to={"/mapa?local=" + encodeURIComponent(place.mapa)} className="link shrink-0 text-[13px]">
                    Ver no mapa
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-2">Não aparece em nenhum lugar do mapa do jogo.</p>
          )}
        </section>
        <p className="mt-7">
          <ButtonLink href={"/pokedex/" + data.slug}>
            Ver a página completa <Icon name="arrow-right" />
          </ButtonLink>
        </p>
      </div>
    </div>
  );
}

/** Pokédex: a busca, os filtros (tipo, o que o servidor já tem, o que dá para pegar) e a gaveta de cada Pokémon. */
export default function Pokedex() {
  useTitle("Pokédex");
  const { data, error } = useQuery<Dex>("/api/pokedex");
  const { search } = useLocation();
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [own, setOwn] = useState(false);
  const [game, setGame] = useState(false);
  const open = search.get("ver");
  const owners = data?.porEspecie ?? {};
  const shown = useMemo(() => {
    const needle = fold(query).replace(/^#0*/, "");
    return (data?.pokemon ?? []).filter((entry) => (!needle || fold(entry.nome + " " + entry.numero).includes(needle)) && (!type || entry.tipos.includes(type)) && (!own || Boolean(owners[entry.numero])) && (!game || entry.jogo));
  }, [data, query, type, own, game, owners]);
  const show = useCallback((slug: string | null) => {
    const params = new URLSearchParams(location.search);
    if (slug) params.set("ver", slug);
    else params.delete("ver");
    setSearch(params);
  }, []);
  const close = useCallback(() => show(null), [show]);
  const index = open ? shown.findIndex((entry) => entry.slug === open) : -1;
  const list = index >= 0 ? shown : (data?.pokemon ?? []);
  const at = list.findIndex((entry) => entry.slug === open);
  const prev = at > 0 ? list[at - 1] : undefined;
  const next = at >= 0 ? list[at + 1] : undefined;
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && prev) show(prev.slug);
      else if (event.key === "ArrowRight" && next) show(next.slug);
    },
    [prev, next, show],
  );
  const clear = () => {
    setQuery("");
    setType("");
    setOwn(false);
    setGame(false);
  };
  const tipos = Object.entries(boot.config.tipos).map(([id, info]) => ({ id, label: info.nome, color: info.cor }));
  const openEntry = open ? (data?.pokemon ?? []).find((entry) => entry.slug === open || String(entry.numero) === open) : undefined;
  return (
    <Page>
      <PageHeader title="Pokédex" aside={<CatalogTabs active="pokedex" />}>
        {data ? data.pokemon.length + " Pokémon da Gen 3" + (data.total ? ". O servidor já capturou " + data.total + "." : ", do Bulbasaur ao Deoxys.") : <Skeleton className="inline-block h-[1em] w-[min(100%,26rem)] align-middle" />}
      </PageHeader>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar por nome ou número" className="w-full sm:max-w-105 sm:flex-1" />
        <Toggle checked={own} onChange={setOwn} disabled={!data?.total}>
          Só os que o servidor já tem
        </Toggle>
        <Toggle checked={game} onChange={setGame}>
          Só os que dá para pegar no jogo
        </Toggle>
      </div>
      <ChipGroup label="Tipo" items={[{ id: "", label: "Todos" }, ...tipos]} value={type} onChange={(id) => setType(id === type ? "" : id)} className="mb-5" />
      <p className="mb-3 text-[13.5px] text-ink-3" aria-live="polite">
        {!data ? <Skeleton className="inline-block h-[1em] w-24 align-middle" /> : shown.length === 1 ? "1 Pokémon" : fmt(shown.length) + " Pokémon"}
      </p>
      {error ? (
        <EmptyState title="Não deu para abrir a Pokédex">{error}</EmptyState>
      ) : !data ? (
        <Loading className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] sm:gap-x-2.5">
          {Array.from({ length: 24 }, (_, index) => (
            <div key={index} className="flex flex-col px-0.5 pt-1 pb-2 sm:px-2 sm:pt-2 sm:pb-3">
              <Skeleton variant="card" className="aspect-square" />
              <Skeleton className="mx-1 mt-2.5 h-3 w-10" />
              <Skeleton className="mx-1 mt-2 h-3.5 w-3/4" />
            </div>
          ))}
        </Loading>
      ) : shown.length ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] sm:gap-x-2.5">
          {shown.map((entry) => {
            const count = owners[entry.numero];
            return (
              <a
                key={entry.slug}
                href={"/pokedex/" + entry.slug}
                data-dex={entry.slug}
                className="group relative flex flex-col rounded-[10px] px-0.5 pt-1 pb-2 transition-transform duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 sm:px-2 sm:pt-2 sm:pb-3"
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                  event.preventDefault();
                  show(entry.slug);
                }}
              >
                <span className="box grid aspect-square place-items-center bg-raised transition-shadow group-hover:shadow-[var(--box),var(--lift)]">
                  <PokemonSprite slug={entry.slug} size={96} className="size-[84%]" />
                </span>
                <span className="mt-2 px-1 pixel-1 text-ink-3 tnum">{dexNo(entry.numero)}</span>
                <b className="mt-0.5 truncate px-1 font-round text-[13.5px] font-extrabold sm:text-[14.5px]">{entry.nome}</b>
                {count ? (
                  <span data-tip={count === 1 ? "1 treinador do servidor tem" : count + " treinadores do servidor têm"} className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md border-2 border-frame bg-raised px-1.5 py-0.5 font-round text-[11px] font-bold text-ink-2 sm:top-3.5 sm:right-3.5">
                    <i className="size-1.5 rounded-full bg-red" />
                    {count}
                  </span>
                ) : null}
              </a>
            );
          })}
        </div>
      ) : (
        <EmptyState title="Nenhum Pokémon assim" action={<button type="button" className="btn btn-ghost" onClick={clear}>Limpar filtros</button>}>
          Tente outro nome ou tire os filtros.
        </EmptyState>
      )}
      <Drawer open={Boolean(open)} onClose={close} label={openEntry ? openEntry.nome + " na Pokédex" : "Pokémon"} onKey={onKey}>
        {open ? <DexDrawer slug={openEntry?.slug ?? open} owners={openEntry ? (owners[openEntry.numero] ?? 0) : 0} prev={prev} next={next} go={show} /> : null}
      </Drawer>
    </Page>
  );
}
