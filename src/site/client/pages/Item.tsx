import { TypeBadge } from "../components/Badge.js";
import { Missing } from "../components/EmptyState.js";
import { DetailSkeleton } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { Sources } from "../components/Sources.js";
import { ItemIcon } from "../components/Sprites.js";
import { Heading, Page, Window } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";
import type { MoveRow, SourceEntry } from "../types.js";
import type { ItemRef } from "./Itens.js";
import { navBox } from "./Pokemon.js";

interface Detail extends ItemRef {
  texto: string;
  bolso: { id: string; nome: string; icone: string };
  categoria: string | null;
  quadros: { icone: string; nome: string; valor: string; apagado: boolean }[];
  golpeInfo: (MoveRow & { texto: string }) | null;
  onde: SourceEntry[];
  parecidos: ItemRef[];
}

/** Um item: preço, uso em batalha, o golpe da TM, onde conseguir e os parecidos. */
export default function Item({ slug }: { slug: string }) {
  const { data, error, status, reload } = useQuery<Detail>("/api/itens/" + encodeURIComponent(slug));
  useTitle(data ? data.nome + (data.golpe ? " (" + data.golpe.nome + ")" : "") : undefined);
  if (error) return <Missing title="Item não encontrado" status={status} reload={reload} action={<Link className="btn btn-ghost" to="/itens">Ver os itens</Link>}>{error}</Missing>;
  if (!data) return <DetailSkeleton tiles={4} />;
  const move = data.golpeInfo;
  return (
    <Page className="pt-5 md:pt-8">
      <p className="mb-4">
        <Link to="/itens" className={navBox}>
          <Icon name="chevron-left" />
          <span>Itens</span>
        </Link>
      </p>
      <section className="mb-6 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 md:gap-7">
        <div className="box grid size-22 place-items-center rounded-[10px] bg-raised md:size-32">
          <ItemIcon slug={data.slug} size={96} className="size-16 md:size-24" />
        </div>
        <div className="min-w-0">
          <p className="mb-3 flex flex-wrap gap-1.5">
            <span className="chip static whitespace-normal">
              <Icon name={data.bolso.icone} />
              {data.bolso.nome}
            </span>
            {data.categoria ? (
              <span className="chip static whitespace-normal">
                <Icon name="tag" />
                {data.categoria}
              </span>
            ) : null}
          </p>
          <h1>
            {data.nome}
            {data.golpe ? <span className="text-read text-ink-2"> {data.golpe.nome}</span> : null}
          </h1>
          {data.texto ? <p className="mt-2 max-w-[42em] text-read text-ink-2">{data.texto}</p> : null}
        </div>
      </section>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data.quadros.map((tile) => (
          <div key={tile.nome} className="box grid grid-cols-[auto_1fr] items-center gap-x-3 bg-raised px-4 py-3.5">
            <span className="row-span-2 grid size-10 place-items-center rounded-md bg-bg-2">
              <Icon name={tile.icone} />
            </span>
            <span className="text-label text-ink-2">{tile.nome}</span>
            <b className={"text-read font-extrabold " + (tile.apagado ? "text-ink-3" : "")}>{tile.valor}</b>
          </div>
        ))}
      </div>
      {move ? (
        <Window className="mb-4">
          <Heading>Golpe que ensina</Heading>
          <Link to={"/golpes/" + move.slug} className="box lift grid gap-2.5 bg-raised px-4.5 py-4">
            <span className="flex flex-wrap items-center gap-2">
              <b className="text-read font-extrabold">{move.nome}</b>
              {move.tipo ? <TypeBadge type={move.tipo} small link={false} /> : null}
              <span className="pill">{move.categoria}</span>
            </span>
            <span className="flex gap-6">
              {[
                ["Poder", move.poder ?? "–"],
                ["Precisão", move.precisao ? move.precisao + "%" : "–"],
                ["PP", move.pp ?? "–"],
              ].map(([label, value]) => (
                <span key={label} className="flex flex-col text-read font-extrabold">
                  <small className="pixel-1 text-ink-3">{label}</small>
                  {value}
                </span>
              ))}
            </span>
            <span className="text-read text-ink-2">{move.texto}</span>
            <span className="link">
              Ver quem aprende <Icon name="arrow-right" />
            </span>
          </Link>
        </Window>
      ) : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Window>
          <Heading>Onde conseguir no SlideDex</Heading>
          <Sources list={data.onde} />
        </Window>
        <Window>
          <Heading>Itens parecidos</Heading>
          {data.parecidos.length ? (
            <div className="flex flex-wrap gap-1.5">
              {data.parecidos.map((other) => (
                <Link key={other.slug} to={"/itens/" + other.slug} className="box inline-flex min-h-11 items-center gap-1.5 bg-raised py-1 pr-3 pl-1.5 text-read font-bold hover:bg-bg-2">
                  <ItemIcon slug={other.slug} size={24} />
                  <span>{other.nome}</span>
                  {other.golpe ? <span className="text-ink-2">{other.golpe.nome}</span> : null}
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-ink-2">Nenhum outro item desse tipo.</p>
          )}
        </Window>
      </div>
    </Page>
  );
}
