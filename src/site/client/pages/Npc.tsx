import { Price } from "../components/Badge.js";
import { ButtonLink } from "../components/Button.js";
import { Missing } from "../components/EmptyState.js";
import { DetailSkeleton } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { ItemIcon, PokemonSprite } from "../components/Sprites.js";
import { Heading, Page, Window } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";
import { NpcSprite } from "./Npcs.js";
import { navBox, Quote } from "./Pokemon.js";

interface Detail {
  slug: string | null;
  tipo: string;
  tipoNome: string;
  classe: string;
  nome: string;
  mapa: string;
  lugar: string;
  dupla: boolean;
  insignia: string | null;
  link: string;
  foto: string | null;
  boneco: string | null;
  falas: { quando: string; texto: string }[];
  lutas: { titulo: string; premio: number; itens?: { slug: string; nome: string; qtd: number }[]; equipe: { slug: string; nome: string; nivel: number; item?: { slug: string; nome: string }; golpes: { slug: string; nome: string }[] }[] }[];
}

/** A página de um treinador: a foto de batalha, o que ele fala, cada equipe com os golpes e o prêmio. */
export default function Npc({ slug }: { slug: string }) {
  const { data, error, status, reload } = useQuery<Detail>("/api/npcs/" + encodeURIComponent(slug));
  useTitle(data ? data.classe + " " + data.nome : undefined);
  if (error) return <Missing title="NPC não encontrado" status={status} reload={reload} action={<Link className="btn btn-ghost" to="/npcs">Ver os NPCs</Link>}>{error}</Missing>;
  if (!data) return <DetailSkeleton />;
  const kicker = [data.tipoNome, data.dupla ? "Batalha dupla" : ""].filter(Boolean).join(" · ");
  return (
    <Page className="pt-5 md:pt-8">
      <p className="mb-4">
        <Link to="/npcs" className={navBox}>
          <Icon name="chevron-left" />
          <span>NPCs</span>
        </Link>
      </p>
      <section className="mb-7 grid grid-cols-1 items-start gap-4 md:grid-cols-[200px_minmax(0,1fr)] md:gap-9">
        <div className="win grid aspect-square w-full max-w-45 place-items-center p-3 md:max-w-none">
          {data.foto ? <img className="px size-32" src={"/img/treinador/" + data.foto + ".png"} alt={data.classe + " " + data.nome} width={128} height={128} /> : <NpcSprite boneco={data.boneco} tipo={data.tipo} size="m" />}
        </div>
        <div className="min-w-0">
          {kicker ? <p className="pixel-1 text-ink-3">{kicker}</p> : null}
          <h1>
            <span className="block pixel-2 text-ink-2">{data.classe}</span>
            {data.nome}
          </h1>
          <p className="mt-1 text-ink-2">{data.lugar === data.mapa ? data.lugar : data.mapa + " · " + data.lugar}</p>
          <p className="mt-3 mb-1 flex flex-wrap items-center gap-2">
            {data.insignia ? <span className="pill">{data.insignia}</span> : null}
            <ButtonLink href={data.link} variant="ink" size="s" icon="map">
              Ver no mapa
            </ButtonLink>
          </p>
          {data.falas.map((line) => (
            <Quote key={line.quando} cite={line.quando}>
              {line.texto}
            </Quote>
          ))}
        </div>
      </section>
      <div className="grid gap-4">
        {data.lutas.map((battle) => (
          <Window key={battle.titulo}>
            <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-3">
              <Heading className="mb-0!">{battle.titulo}</Heading>
              <span className="inline-flex items-center gap-2">
                <span className="text-read text-ink-2">Prêmio</span>
                <Price value={battle.premio} />
              </span>
            </div>
            {battle.itens ? (
              <p className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-read text-ink-2">
                <span>Usa na batalha</span>
                {battle.itens.map((item) => (
                  <Link key={item.slug} to={"/itens/" + item.slug} className="inline-flex items-center gap-1 hover:text-red">
                    <ItemIcon slug={item.slug} size={24} />
                    {item.qtd > 1 ? item.qtd + "× " : ""}
                    {item.nome}
                  </Link>
                ))}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
              {battle.equipe.map((mon, index) => (
                <div key={mon.slug + index} className="box flex flex-col gap-1.5 bg-raised px-3 pt-2.5 pb-3">
                  <Link to={"/pokedex/" + mon.slug} className="grid h-26 place-items-center rounded-md bg-bg-2">
                    <PokemonSprite slug={mon.slug} size={96} />
                  </Link>
                  <p className="flex items-baseline justify-between gap-1.5">
                    <Link to={"/pokedex/" + mon.slug} className="truncate font-semibold hover:text-red">
                      {mon.nome}
                    </Link>
                    <span className="shrink-0 pixel-1 text-ink-2 no-shade">Nv. {mon.nivel}</span>
                  </p>
                  {mon.item ? (
                    <Link to={"/itens/" + mon.item.slug} className="inline-flex items-center gap-1 text-read text-ink-2 hover:text-red">
                      <ItemIcon slug={mon.item.slug} size={24} />
                      {mon.item.nome}
                    </Link>
                  ) : null}
                  <ul className="grid gap-0.5 text-read">
                    {mon.golpes.map((move) => (
                      <li key={move.slug} className="border-t-2 border-line pt-0.5">
                        <Link to={"/golpes/" + move.slug} className="hover:text-red">
                          {move.nome}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Window>
        ))}
      </div>
      <p className="mt-4 text-read text-ink-2">Os golpes são os do jogo: os escolhidos para ele ou, sem escolha, os quatro últimos que o Pokémon aprende até aquele nível.</p>
    </Page>
  );
}
