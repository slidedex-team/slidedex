import { useMemo } from "react";
import { Price, Tag } from "../components/Badge.js";
import { ButtonLink } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { CardGrid, ChipsSkeleton, Loading, Skeleton } from "../components/Skeleton.js";
import { ChipGroup, SearchInput, Select } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { ItemIcon, PokemonSprite } from "../components/Sprites.js";
import { CatalogTabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { fold } from "../dom.js";
import { fmt } from "../format.js";
import { useFilters } from "../hooks/useFilters.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";

export const KIND_ICONS: Record<string, string> = { treinador: "swords", lider: "shield", elite: "crown", rival: "flame", loja: "store", pessoa: "message-square-quote" };

interface Npc {
  slug?: string;
  tipo: string;
  classe: string;
  classeId?: string;
  treinador: boolean;
  nome: string;
  mapa: string;
  lugarId: string;
  link: string;
  boneco: string | null;
  etiquetas: { texto: string; cor?: "red" | "amber" }[];
  equipe?: { slug: string; nome: string; nivel: number }[];
  premio?: number;
  loja?: { slug: string; nome: string; preco: number }[];
}

interface Npcs {
  total: number;
  batalham: number;
  tipos: { id: string; nome: string; total: number }[];
  lugares: { id: string; nome: string }[];
  classes: { id: string; nome: string }[];
  npcs: Npc[];
}

/** O boneco do mapa de cada pessoa (ou o ícone do tipo, quando não tem). */
export function NpcSprite({ boneco, tipo, size = "s" }: { boneco: string | null; tipo: string; size?: "s" | "m" }) {
  // a imagem vem recortada; aumenta pelo maior número inteiro que cabe na caixa (pixels iguais em todos)
  const fit = (img: HTMLImageElement) => {
    const box = size === "s" ? 40 : 112;
    const scale = Math.max(1, Math.floor(Math.min(box / img.naturalWidth, box / img.naturalHeight)));
    img.style.width = img.naturalWidth * scale + "px";
    img.style.height = img.naturalHeight * scale + "px";
    img.style.visibility = "";
  };
  return boneco ? (
    <img
      ref={(img) => {
        if (img?.complete && img.naturalWidth) fit(img);
      }}
      onLoad={(event) => fit(event.currentTarget)}
      className="px max-w-none"
      style={{ visibility: "hidden" }}
      src={"/img/npc/" + boneco + ".png?v=2"}
      alt=""
      loading="lazy"
    />
  ) : (
    <span className="grid place-items-center self-center text-ink-3">
      <Icon name={KIND_ICONS[tipo] ?? "user-round"} />
    </span>
  );
}

function Row({ npc }: { npc: Npc }) {
  const title = npc.treinador ? (
    <>
      <span className="text-ink-2">{npc.classe}</span> <b>{npc.nome}</b>
    </>
  ) : (
    <b>{npc.nome}</b>
  );
  const sprite = "grid h-14 w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-bg-2 sm:h-16 sm:w-14";
  return (
    <article className="box lift grid grid-cols-[48px_minmax(0,1fr)] items-center gap-2.5 bg-raised py-2.5 pr-3.5 pl-2.5 sm:grid-cols-[56px_minmax(0,1fr)_auto] sm:gap-3.5">
      {npc.slug ? (
        <Link to={"/npcs/" + npc.slug} className={sprite} tabIndex={-1} aria-hidden="true">
          <NpcSprite boneco={npc.boneco} tipo={npc.tipo} />
        </Link>
      ) : (
        <span className={sprite}>
          <NpcSprite boneco={npc.boneco} tipo={npc.tipo} />
        </span>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {npc.slug ? (
            <Link to={"/npcs/" + npc.slug} className="hover:[&_b]:text-red">
              {title}
            </Link>
          ) : (
            <span>{title}</span>
          )}
          {npc.etiquetas.map((tag) => (
            <Tag key={tag.texto} {...(tag.cor ? { color: tag.cor } : {})}>
              {tag.texto}
            </Tag>
          ))}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-[13.5px] text-ink-2 [&_.i]:size-3.5 [&_.i]:text-red">
          <Icon name="map-pin" />
          <Link to={npc.link} data-tip="Ver no mapa" className="truncate hover:text-red hover:underline">
            {npc.mapa}
          </Link>
        </p>
        {npc.equipe ? (
          <span className="flex flex-wrap gap-0.5">
            {npc.equipe.map((mon, index) => (
              <Link key={mon.slug + index} to={"/pokedex/" + mon.slug} data-tip={mon.nome + ", nível " + mon.nivel} className="relative block h-8.5 w-9 rounded-md hover:bg-bg-2">
                <PokemonSprite slug={mon.slug} kind="icon" size={32} alt={mon.nome} className="mx-auto" />
                <small className="absolute right-0 -bottom-1 pixel-1 text-ink [--shc:var(--bg-raised)]">{mon.nivel}</small>
              </Link>
            ))}
          </span>
        ) : null}
        {npc.loja ? (
          <span className="flex flex-wrap gap-0.5">
            {npc.loja.map((entry) => (
              <Link key={entry.slug} to={"/itens/" + entry.slug} data-tip={entry.nome + ": ₽" + entry.preco.toLocaleString("pt-BR")} className="grid size-8 place-items-center rounded-md hover:bg-bg-2">
                <ItemIcon slug={entry.slug} size={24} alt={entry.nome} />
              </Link>
            ))}
          </span>
        ) : null}
      </div>
      <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1 sm:flex-col sm:items-end">
        {npc.premio !== undefined ? <Price value={npc.premio} /> : <span />}
        {npc.slug ? (
          <ButtonLink href={"/npcs/" + npc.slug} size="xs">
            Ver equipe
          </ButtonLink>
        ) : (
          <ButtonLink href={npc.link} size="xs" icon="map">
            No mapa
          </ButtonLink>
        )}
      </div>
    </article>
  );
}

/** NPCs: todo mundo do mapa, com busca e filtros por tipo, lugar e classe de treinador (no endereço). */
export default function Npcs() {
  useTitle("NPCs");
  const { data, error } = useQuery<Npcs>("/api/npcs");
  const [filters, set, clear] = useFilters(["q", "tipo", "lugar", "classe"] as const);
  const groups = useMemo(() => {
    if (!data) return [];
    const needle = fold(filters.q);
    const names = new Map(data.lugares.map((place) => [place.id, place.nome]));
    const shown = data.npcs.filter(
      (npc) =>
        (!filters.tipo || npc.tipo === filters.tipo) &&
        (!filters.lugar || npc.lugarId === filters.lugar) &&
        (!filters.classe || npc.classeId === filters.classe) &&
        (!needle || fold([npc.nome, npc.classe, npc.mapa, names.get(npc.lugarId) ?? "", ...(npc.loja ?? []).map((entry) => entry.nome), ...(npc.equipe ?? []).map((mon) => mon.nome)].join(" ")).includes(needle)),
    );
    return data.lugares.map((place) => ({ ...place, npcs: shown.filter((npc) => npc.lugarId === place.id) })).filter((place) => place.npcs.length);
  }, [data, filters.q, filters.tipo, filters.lugar, filters.classe]);
  return (
    <Page>
      <PageHeader title="NPCs" aside={<CatalogTabs active="npcs" />}>
        {data ? fmt(data.total) + " pessoas no mapa de Kanto e das Sevii Islands, " + fmt(data.batalham) + " delas para batalhar. Clique no lugar para ver no mapa." : <Skeleton className="inline-block h-[1em] w-[min(100%,26rem)] align-middle" />}
      </PageHeader>
      <div className="sticky top-(--head) z-5 -mx-4 mb-5 flex flex-wrap items-center gap-2.5 bg-bg/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:px-0">
        <SearchInput value={filters.q} onChange={(value) => set("q", value)} placeholder="Buscar nome, classe, lugar ou Pokémon" className="w-full sm:w-auto sm:flex-[1_1_260px]" />
        <Select className="min-w-0 flex-1 sm:flex-none" label="Lugar" value={filters.lugar} onChange={(value) => set("lugar", value)} options={[{ id: "", nome: "Todos os lugares" }, ...(data?.lugares ?? [])]} />
        <Select className="min-w-0 flex-1 sm:flex-none" label="Classe de treinador" value={filters.classe} onChange={(value) => set("classe", value)} options={[{ id: "", nome: "Todas as classes" }, ...(data?.classes ?? [])]} />
        {!data ? <ChipsSkeleton count={7} /> : <ChipGroup
          label="Tipo"
          className="basis-full"
          value={filters.tipo}
          onChange={(id) => set("tipo", id)}
          items={[{ id: "", label: "Todos", icon: "users", count: data?.total ?? 0 }, ...(data?.tipos ?? []).map((kind) => ({ id: kind.id, label: kind.nome, icon: KIND_ICONS[kind.id] ?? "users", count: kind.total }))]}
        />}
      </div>
      {error ? (
        <EmptyState title="Não deu para abrir os NPCs">{error}</EmptyState>
      ) : !data ? (
        <Loading>
          <Skeleton className="mb-4 h-6 w-48" />
          <CardGrid count={10} className="grid grid-cols-1 gap-2.5 lg:grid-cols-2" item="h-[132px] sm:h-[92px]" />
        </Loading>
      ) : !groups.length ? (
        <EmptyState title="Ninguém encontrado" action={<button type="button" className="btn btn-ghost" onClick={clear}>Limpar filtros</button>}>
          Ninguém encontrado com esses filtros.
        </EmptyState>
      ) : (
        groups.map((place) => (
          <section key={place.id} className="mb-8 [contain-intrinsic-size:auto_600px] [content-visibility:auto]" data-lugar={place.id}>
            <h2 className="menu-arrow mb-3 pixel-2">{place.nome}</h2>
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {place.npcs.map((npc, index) => (
                <Row key={(npc.slug ?? npc.link) + index} npc={npc} />
              ))}
            </div>
          </section>
        ))
      )}
    </Page>
  );
}
