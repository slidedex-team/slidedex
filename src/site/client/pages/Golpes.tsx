import { useMemo } from "react";
import { boot } from "../boot.js";
import { TypeBadge } from "../components/Badge.js";
import { EmptyState } from "../components/EmptyState.js";
import { Loading, Skeleton } from "../components/Skeleton.js";
import { SearchInput, Select } from "../components/Fields.js";
import { CatalogTabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { fold } from "../dom.js";
import { useFilters } from "../hooks/useFilters.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";
import type { MoveRow } from "../types.js";

interface Moves {
  golpes: (MoveRow & { categoriaId: string; efeito: string })[];
  categorias: { id: string; nome: string }[];
}

const none = <span className="text-ink-3">–</span>;

/** Os golpes: busca, tipo e categoria (no endereço), a tabela no computador e cartões no celular. */
export default function Golpes() {
  useTitle("Golpes");
  const { data, error } = useQuery<Moves>("/api/golpes");
  const [filters, set, clear] = useFilters(["q", "tipo", "cat"] as const);
  const shown = useMemo(() => {
    const needle = fold(filters.q);
    return (data?.golpes ?? []).filter((move) => (!needle || fold(move.nome).includes(needle)) && (!filters.tipo || move.tipo === filters.tipo) && (!filters.cat || move.categoriaId === filters.cat));
  }, [data, filters.q, filters.tipo, filters.cat]);
  const head = "border-b-2 border-line px-2 py-2.5 text-left pixel-1 text-ink-2 whitespace-nowrap";
  const cell = "border-b-2 border-line px-2 py-1.5 align-middle";
  return (
    <Page>
      <PageHeader title="Golpes" aside={<CatalogTabs active="golpes" />}>
        {data ? data.golpes.length + " golpes da Gen 3. Clique no nome para ver o efeito completo e quem aprende." : <Skeleton className="inline-block h-[1em] w-[min(100%,26rem)] align-middle" />}
      </PageHeader>
      <div className="sticky top-(--head) z-5 -mx-4 mb-5 flex flex-wrap items-center gap-2.5 bg-bg/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:px-0">
        <SearchInput value={filters.q} onChange={(value) => set("q", value)} placeholder="Buscar golpe" className="w-full sm:w-auto sm:flex-[1_1_260px]" />
        <Select className="flex-1 sm:flex-none" label="Tipo" value={filters.tipo} onChange={(value) => set("tipo", value)} options={[{ id: "", nome: "Todos os tipos" }, ...Object.entries(boot.config.tipos).map(([id, info]) => ({ id, nome: info.nome }))]} />
        <Select className="flex-1 sm:flex-none" label="Categoria" value={filters.cat} onChange={(value) => set("cat", value)} options={[{ id: "", nome: "Todas as categorias" }, ...(data?.categorias ?? [])]} />
      </div>
      {error ? (
        <EmptyState title="Não deu para abrir os golpes">{error}</EmptyState>
      ) : !data ? (
        <Loading className="grid gap-2">
          {Array.from({ length: 14 }, (_, index) => (
            <Skeleton key={index} variant="rect" className="h-11 md:h-10" />
          ))}
        </Loading>
      ) : !shown.length ? (
        <EmptyState title="Nenhum golpe encontrado" action={<button type="button" className="btn btn-ghost" onClick={clear}>Limpar filtros</button>}>
          Tente outro nome ou tire os filtros.
        </EmptyState>
      ) : (
        <>
          <table className="hidden w-full border-collapse text-[14px] md:table">
            <thead>
              <tr>
                <th className={head}>Golpe</th>
                <th className={head}>Tipo</th>
                <th className={head}>Categoria</th>
                <th className={head + " text-right"}>Poder</th>
                <th className={head + " text-right"}>Precisão</th>
                <th className={head + " text-right"}>PP</th>
                <th className={head + " max-lg:hidden"}>Efeito</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((move) => (
                <tr key={move.slug} className="hover:bg-bg-2">
                  <td className={cell + " whitespace-nowrap"}>
                    <Link to={"/golpes/" + move.slug} className="font-semibold hover:text-red">
                      {move.nome}
                    </Link>
                  </td>
                  <td className={cell}>{move.tipo ? <TypeBadge type={move.tipo} small /> : null}</td>
                  <td className={cell}>{move.categoria}</td>
                  <td className={cell + " text-right tnum"}>{move.poder ?? none}</td>
                  <td className={cell + " text-right tnum"}>{move.precisao ? move.precisao + "%" : none}</td>
                  <td className={cell + " text-right tnum"}>{move.pp}</td>
                  <td className={cell + " text-[13px] text-ink-2 max-lg:hidden"}>{move.efeito}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="grid gap-2 md:hidden">
            {shown.map((move) => (
              <li key={move.slug}>
                <Link to={"/golpes/" + move.slug} className="box flex min-h-11 items-start gap-3 bg-raised px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <b className="block font-round text-[15px]">{move.nome}</b>
                    <span className="block text-[12.5px] text-ink-2">
                      {move.categoria}
                      {move.poder ? " · Poder " + move.poder : ""}
                      {move.precisao ? " · " + move.precisao + "%" : ""}
                      {" · PP " + move.pp}
                    </span>
                    {move.efeito ? <span className="mt-1 line-clamp-2 block text-[12.5px] text-ink-3">{move.efeito}</span> : null}
                  </span>
                  {move.tipo ? <TypeBadge type={move.tipo} small link={false} /> : null}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
