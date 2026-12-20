import { useMemo } from "react";
import { Price, TypeBadge } from "../components/Badge.js";
import { EmptyState } from "../components/EmptyState.js";
import { CardGrid, ChipsSkeleton, Loading, Skeleton } from "../components/Skeleton.js";
import { ChipGroup, SearchInput, Toggle } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { ItemIcon } from "../components/Sprites.js";
import { CatalogTabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { fold } from "../dom.js";
import { useFilters } from "../hooks/useFilters.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";

export interface ItemRef {
  slug: string;
  nome: string;
  golpe?: { slug: string; nome: string; tipo: string };
}

interface Items {
  total: number;
  bolsos: { id: string; nome: string; icone: string; itens: (ItemRef & { texto: string; preco: number | null; jogo?: true })[] }[];
}

/** Os itens pelos bolsos da mochila: busca (também pelo golpe da TM), bolso e "só os que dá para conseguir no jogo". */
export default function Itens() {
  useTitle("Itens");
  const { data, error } = useQuery<Items>("/api/itens");
  const [filters, set, clear] = useFilters(["q", "bolso", "jogo"] as const);
  const groups = useMemo(() => {
    const needle = fold(filters.q);
    return (data?.bolsos ?? [])
      .filter((pocket) => !filters.bolso || pocket.id === filters.bolso)
      .map((pocket) => ({ ...pocket, itens: pocket.itens.filter((item) => (!needle || fold(item.nome + " " + (item.golpe?.nome ?? "")).includes(needle)) && (!filters.jogo || item.jogo)) }))
      .filter((pocket) => pocket.itens.length);
  }, [data, filters.q, filters.bolso, filters.jogo]);
  return (
    <Page>
      <PageHeader title="Itens" aside={<CatalogTabs active="itens" />}>
        {data ? data.total + " itens da Gen 3, separados pelos bolsos da mochila." : <Skeleton className="inline-block h-[1em] w-[min(100%,26rem)] align-middle" />}
      </PageHeader>
      <div className="sticky top-(--head) z-5 -mx-4 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 bg-bg/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:px-0">
        <SearchInput value={filters.q} onChange={(value) => set("q", value)} placeholder="Buscar item ou golpe de TM" className="w-full sm:w-auto sm:flex-[1_1_260px]" />
        <Toggle checked={filters.jogo === "1"} onChange={(checked) => set("jogo", checked ? "1" : "")}>
          <Icon name="map-pin" className="size-4!" />
          Só os que dá para conseguir no jogo
        </Toggle>
        {!data ? <ChipsSkeleton count={7} /> : <ChipGroup
          label="Bolso da mochila"
          className="basis-full"
          value={filters.bolso}
          onChange={(id) => set("bolso", id)}
          items={[{ id: "", label: "Todos", icon: "backpack", count: data?.total ?? 0 }, ...(data?.bolsos ?? []).map((pocket) => ({ id: pocket.id, label: pocket.nome, icon: pocket.icone, count: pocket.itens.length }))]}
        />}
      </div>
      {error ? (
        <EmptyState title="Não deu para abrir os itens">{error}</EmptyState>
      ) : !data ? (
        <Loading>
          <Skeleton className="mb-4 h-6 w-40" />
          <CardGrid count={12} className="grid grid-cols-1 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]" item="h-[76px]" />
        </Loading>
      ) : !groups.length ? (
        <EmptyState title="Nenhum item encontrado" action={<button type="button" className="btn btn-ghost" onClick={clear}>Limpar filtros</button>}>
          Tente outro nome ou tire os filtros.
        </EmptyState>
      ) : (
        groups.map((pocket) => (
          <section key={pocket.id} className="mb-8 [contain-intrinsic-size:auto_800px] [content-visibility:auto]">
            <h2 className="menu-arrow mb-3 pixel-2">{pocket.nome}</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
              {pocket.itens.map((item) => (
                <Link key={item.slug} to={"/itens/" + item.slug} className="box lift grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 bg-raised py-2.5 pr-3.5 pl-2.5">
                  <span className="grid size-13 place-items-center rounded-md bg-bg-2">
                    <ItemIcon slug={item.slug} size={48} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <b className="font-round text-[15px] font-extrabold">{item.nome}</b>
                      {item.golpe ? (
                        <>
                          <span className="text-[13.5px] font-semibold text-ink-2">{item.golpe.nome}</span>
                          <TypeBadge type={item.golpe.tipo} small link={false} />
                        </>
                      ) : null}
                    </span>
                    <span className="line-clamp-2 text-[13px] leading-snug text-ink-2">{item.texto}</span>
                  </span>
                  <span className="flex flex-col items-end gap-1.5">
                    <Price value={item.preco} />
                    {item.jogo ? (
                      <span data-tip="Dá para conseguir no jogo" className="inline-flex items-center gap-1 rounded-full bg-red-soft py-1 pr-2 pl-1.5 font-round text-[11.5px] font-bold whitespace-nowrap text-red-ink [&_.i]:size-3.5">
                        <Icon name="map-pin" />
                        No jogo
                      </span>
                    ) : null}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))
      )}
    </Page>
  );
}
