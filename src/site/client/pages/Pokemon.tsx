import type { ReactNode } from "react";
import { TypeBadge } from "../components/Badge.js";
import { Missing } from "../components/EmptyState.js";
import { DetailSkeleton } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { MoveTable } from "../components/MoveTable.js";
import { Sources } from "../components/Sources.js";
import { PokemonSprite } from "../components/Sprites.js";
import { Heading, Page, Window } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";
import type { MoveRow, Ref, SourceEntry } from "../types.js";
import { dexNo } from "./Pokedex.js";

interface EvolutionNode {
  slug: string;
  nome: string;
  proximas: { como: string; para: EvolutionNode }[];
}

interface Detail extends Ref {
  kanto: number | null;
  especie: string;
  tipos: string[];
  textos: { texto: string; fonte: string }[];
  atributos: { nome: string; valor: number }[];
  dados: { nome: string; valor: string }[];
  itens: { slug: string; nome: string; chance: string }[];
  habilidades: { nome: string; texto: string }[];
  fraquezas: { vezes: string; tipos: string[] }[];
  onde: SourceEntry[];
  evolucao: EvolutionNode | null;
  golpes: { nivel: { quando: string; golpe: MoveRow }[]; maquina: { item: string | null; golpe: MoveRow }[]; tutor: MoveRow[]; ovo: MoveRow[] } | null;
  anterior: Ref | null;
  proximo: Ref | null;
}

/** As caixinhas de navegação (anterior e próximo, voltar à lista). */
export const navBox = "box inline-flex min-h-11 items-center gap-1.5 bg-raised px-3 text-read font-bold text-ink hover:bg-bg-2 [&_.i]:size-4";

/** A citação da Pokédex (ou a fala do NPC), com a fonte embaixo. */
export function Quote({ children, cite }: { children: ReactNode; cite: string }) {
  return (
    <blockquote className="box mt-4 max-w-[60ch] bg-raised px-4.5 py-3.5">
      {children}
      <cite className="mt-2 block pixel-1 not-italic text-ink-3">{cite}</cite>
    </blockquote>
  );
}

/** Os dados em duas colunas (nome e valor). */
export function Facts({ rows }: { rows: { nome: string; valor: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-5 gap-y-2 text-read max-[22.5rem]:grid-cols-1 max-[22.5rem]:gap-y-0.5 max-[22.5rem]:[&_dd]:mb-2">
      {rows.map((row) => (
        <div key={row.nome} className="contents">
          <dt className="text-ink-2">{row.nome}</dt>
          <dd className="min-w-0">{row.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

function Evolution({ node, current }: { node: EvolutionNode; current: string }) {
  return (
    <div className="flex items-center gap-1">
      <Link to={"/pokedex/" + node.slug} className={"flex min-w-24 flex-col items-center rounded-2xl px-3 py-2 text-read font-bold hover:bg-bg-2 " + (node.slug === current ? "bg-red-soft" : "")}>
        <PokemonSprite slug={node.slug} size={64} />
        <span>{node.nome}</span>
      </Link>
      {node.proximas.length ? (
        <div className="flex flex-col gap-1.5">
          {node.proximas.map((branch) => (
            <div key={branch.para.slug} className="flex items-center gap-1">
              <span className="flex max-w-32 flex-col items-center gap-0.5 px-2 text-center text-label text-ink-2">
                <span>{branch.como}</span>
                <Icon name="arrow-right" className="text-ink-3" />
              </span>
              <Evolution node={branch.para} current={current} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A página de um Pokémon: atributos, dados, habilidades, fraquezas, onde encontrar, evoluções, o visual e os golpes. */
export default function Pokemon({ slug }: { slug: string }) {
  const { data, error, status, reload } = useQuery<Detail>("/api/pokemon/" + encodeURIComponent(slug));
  useTitle(data?.nome);
  if (error) return <Missing title="Pokémon não encontrado" status={status} reload={reload} action={<Link className="btn btn-ghost" to="/pokedex">Voltar à Pokédex</Link>}>{error}</Missing>;
  if (!data) return <DetailSkeleton />;
  const total = data.atributos.reduce((sum, stat) => sum + stat.valor, 0);
  const sprites: [string, string][] = [["front", "Normal"], ["front-shiny", "Brilhante"], ["back", "De costas"], ["animated", "Emerald"]];
  return (
    <Page className="pt-5 md:pt-8">
      <nav className="mb-5 flex justify-between gap-3" aria-label="Pokémon vizinhos">
        {data.anterior ? (
          <Link to={"/pokedex/" + data.anterior.slug} className={navBox}>
            <Icon name="chevron-left" />
            <span>{dexNo(data.anterior.numero) + " " + data.anterior.nome}</span>
          </Link>
        ) : <span />}
        {data.proximo ? (
          <Link to={"/pokedex/" + data.proximo.slug} className={navBox}>
            <span>{dexNo(data.proximo.numero) + " " + data.proximo.nome}</span>
            <Icon name="chevron-right" />
          </Link>
        ) : null}
      </nav>
      <section className="mb-7 grid grid-cols-1 items-center gap-4 md:grid-cols-[240px_minmax(0,1fr)] md:gap-9">
        <div className="box mx-auto grid aspect-square w-full max-w-55 place-items-center rounded-[10px] bg-raised md:max-w-none">
          <PokemonSprite slug={data.slug} kind="animated" size={192} alt={data.nome} lazy={false} />
        </div>
        <div className="min-w-0">
          <p className="pixel-1 text-ink-3 tnum">{dexNo(data.numero) + (data.kanto ? " · Kanto " + dexNo(data.kanto) : "")}</p>
          <h1>{data.nome}</h1>
          <p className="mt-1 mb-3 text-ink-2">{data.especie}</p>
          <p className="flex flex-wrap items-center gap-1.5">{data.tipos.map((type) => <TypeBadge key={type} type={type} />)}</p>
          {data.textos.map((entry) => (
            <Quote key={entry.fonte} cite={entry.fonte}>
              {entry.texto}
            </Quote>
          ))}
        </div>
      </section>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Window>
          <Heading>Atributos base</Heading>
          <table className="w-full border-collapse text-read">
            <tbody>
              {data.atributos.map((stat) => (
                <tr key={stat.nome}>
                  <th className="w-32 py-1.5 text-left font-semibold text-ink-2">{stat.nome}</th>
                  <td className="w-12 px-2 py-1.5 text-right font-bold tnum">{stat.valor}</td>
                  <td className="py-1.5 pl-2">
                    <span className="block h-2 min-w-1 box-content border-2 border-frame shadow-[inset_0_-3px_0_rgba(0,0,0,.18)]" style={{ width: Math.min(100, (stat.valor / 200) * 100).toFixed(1) + "%", background: "hsl(" + Math.min(140, stat.valor) + " 62% 52%)" }} />
                  </td>
                </tr>
              ))}
              <tr>
                <th className="border-t-2 border-line pt-2.5 text-left font-semibold text-ink-2">Total</th>
                <td className="border-t-2 border-line px-2 pt-2.5 text-right font-bold tnum">{total}</td>
                <td className="border-t-2 border-line" />
              </tr>
            </tbody>
          </table>
        </Window>
        <Window>
          <Heading>Dados</Heading>
          <Facts
            rows={[
              ...data.dados,
              ...(data.itens.length
                ? [
                    {
                      nome: "Item segurado",
                      valor: data.itens.map((item) => (
                        <span key={item.slug} className="block">
                          <Link to={"/itens/" + item.slug} className="font-semibold hover:text-red">
                            {item.nome}
                          </Link>{" "}
                          <span className="text-ink-2">{item.chance}</span>
                        </span>
                      )),
                    },
                  ]
                : []),
            ]}
          />
        </Window>
        <Window>
          <Heading>Habilidades</Heading>
          {data.habilidades.map((ability) => (
            <div key={ability.nome} className="mt-3 first:mt-0">
              <b className="text-read font-extrabold">{ability.nome}</b>
              <p className="mt-0.5 text-read text-ink-2">{ability.texto}</p>
            </div>
          ))}
        </Window>
        <Window>
          <Heading>Fraquezas e resistências</Heading>
          <p className="text-read text-ink-2">Dano que golpes de cada tipo causam neste Pokémon.</p>
          <dl className="mt-3 grid grid-cols-[3em_1fr] items-start gap-2">
            {data.fraquezas.map((row) => (
              <div key={row.vezes} className="contents">
                <dt className="pixel-1 leading-[22px]">{row.vezes}</dt>
                <dd className="flex flex-wrap gap-1">{row.tipos.map((type) => <TypeBadge key={type} type={type} small />)}</dd>
              </div>
            ))}
          </dl>
        </Window>
      </div>
      <div className="grid gap-4">
        <Window>
          <Heading>Onde encontrar no SlideDex</Heading>
          {data.onde.some((source) => source.depois) ? (
            [{ title: "Durante a história", list: data.onde.filter((source) => !source.depois) }, { title: "Pós-game, depois da Liga", list: data.onde.filter((source) => source.depois) }].map(({ title, list }) =>
              list.length ? (
                <section key={title} className="mb-4 last:mb-0">
                  <h3 className="mb-1 text-read font-bold">{title}</h3>
                  <Sources list={list} />
                </section>
              ) : null,
            )
          ) : (
            <Sources list={data.onde} />
          )}
        </Window>
        <Window>
          <Heading>Evoluções</Heading>
          {data.evolucao ? (
            <div className="overflow-x-auto pb-1">
              <Evolution node={data.evolucao} current={data.slug} />
            </div>
          ) : (
            <p className="text-ink-2">Este Pokémon não evolui.</p>
          )}
        </Window>
        <Window>
          <Heading>Visual</Heading>
          <div className="flex flex-wrap gap-3">
            {sprites.map(([kind, label]) => (
              <figure key={kind} className="box bg-raised px-3 py-2 text-center">
                <PokemonSprite slug={data.slug} kind={kind} size={128} className="size-24 sm:size-32" />
                <figcaption className="text-label text-ink-2">{label}</figcaption>
              </figure>
            ))}
          </div>
        </Window>
        {data.golpes ? (
          <>
            <Window>
              <Heading>Golpes por nível</Heading>
              <MoveTable first="Nível" rows={data.golpes.nivel.map((row) => ({ first: row.quando, golpe: row.golpe }))} />
            </Window>
            {data.golpes.maquina.length ? (
              <Window>
                <Heading>TMs e HMs</Heading>
                <MoveTable first="Item" rows={data.golpes.maquina.map((row) => ({ ...(row.item ? { first: row.item.toUpperCase(), firstHref: "/itens/" + row.item } : {}), golpe: row.golpe }))} />
              </Window>
            ) : null}
            {data.golpes.tutor.length ? (
              <Window>
                <Heading>Com tutor</Heading>
                <MoveTable rows={data.golpes.tutor.map((golpe) => ({ golpe }))} />
              </Window>
            ) : null}
            {data.golpes.ovo.length ? (
              <Window>
                <Heading>Golpes de ovo</Heading>
                <MoveTable rows={data.golpes.ovo.map((golpe) => ({ golpe }))} />
              </Window>
            ) : null}
          </>
        ) : null}
      </div>
    </Page>
  );
}
