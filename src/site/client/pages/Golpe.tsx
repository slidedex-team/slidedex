import { TypeBadge } from "../components/Badge.js";
import { Missing } from "../components/EmptyState.js";
import { DetailSkeleton } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { PokemonSprite } from "../components/Sprites.js";
import { Heading, Page, Window } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";
import type { MoveRow } from "../types.js";
import { Facts, navBox, Quote } from "./Pokemon.js";

interface Detail extends MoveRow {
  descricao: string;
  efeito: string;
  chance: number | null;
  dados: { nome: string; valor: string }[];
  maquina: string | null;
  aprendem: { titulo: string; pokemon: { slug: string; nome: string; como?: string }[] }[];
}

/** Um golpe: o efeito, os dados (poder, precisão, PP, prioridade, alvo, contato) e quem aprende. */
export default function Golpe({ slug }: { slug: string }) {
  const { data, error, status, reload } = useQuery<Detail>("/api/golpes/" + encodeURIComponent(slug));
  useTitle(data?.nome);
  if (error) return <Missing title="Golpe não encontrado" status={status} reload={reload} action={<Link className="btn btn-ghost" to="/golpes">Ver os golpes</Link>}>{error}</Missing>;
  if (!data) return <DetailSkeleton art={false} tiles={4} />;
  return (
    <Page className="pt-5 md:pt-8">
      <p className="mb-4">
        <Link to="/golpes" className={navBox}>
          <Icon name="chevron-left" />
          <span>Golpes</span>
        </Link>
      </p>
      <section className="mb-7">
        <h1>{data.nome}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-1.5">
          {data.tipo ? <TypeBadge type={data.tipo} /> : null}
          <span className="pill">{data.categoria}</span>
        </p>
        {data.descricao ? <Quote cite="Descrição do jogo">{data.descricao}</Quote> : null}
      </section>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Window>
          <Heading>Dados</Heading>
          <Facts
            rows={[
              ...data.dados,
              ...(data.maquina
                ? [{ nome: "Item", valor: <Link to={"/itens/" + data.maquina} className="font-semibold hover:text-red">{data.maquina.toUpperCase()}</Link> }]
                : []),
            ]}
          />
        </Window>
        <Window>
          <Heading>Efeito</Heading>
          <p>{data.efeito}</p>
          {data.chance ? <p className="mt-2 text-ink-2">Chance do efeito: {data.chance}%</p> : null}
        </Window>
      </div>
      <Window>
        <Heading>Quem aprende</Heading>
        {data.aprendem.length ? (
          data.aprendem.map((group) => (
            <div key={group.titulo}>
              <h3 className="mt-4 mb-2 pixel-1">{group.titulo}</h3>
              <div className={"grid gap-0.5 " + (group.pokemon.some((mon) => mon.como) ? "grid-cols-[repeat(auto-fill,minmax(230px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(180px,1fr))]")}>
                {group.pokemon.map((mon) => (
                  <Link key={mon.slug} to={"/pokedex/" + mon.slug} className="flex min-h-11 items-center gap-1.5 rounded-xl py-0.5 pr-2.5 pl-0.5 text-read hover:bg-bg-2">
                    <PokemonSprite slug={mon.slug} kind="icon" size={32} />
                    <span className="truncate">{mon.nome}</span>
                    {mon.como ? <small className="ml-auto text-label whitespace-nowrap text-ink-3">{mon.como}</small> : null}
                  </Link>
                ))}
              </div>
            </div>
          ))
        ) : (
          <p className="text-ink-2">Nenhum Pokémon aprende este golpe na Gen 3.</p>
        )}
      </Window>
    </Page>
  );
}
