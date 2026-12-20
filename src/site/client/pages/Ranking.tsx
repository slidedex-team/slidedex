import { ButtonLink } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { Loading, Skeleton } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { Avatar, PokemonSprite, TrainerPhoto } from "../components/Sprites.js";
import { CommunityTabs, Tabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link, setSearch, useLocation } from "../router.js";

interface Row {
  posicao: number;
  nome: string;
  menina: boolean;
  foto?: string;
  visual?: string;
  online: boolean;
  voce: boolean;
  valor: string;
  curto: string;
  numero: number;
  detalhe: string;
  equipe?: string[];
}

interface Ranking {
  abas: { id: string; label: string }[];
  semanaFecha: number;
  temporadaFecha: number;
  aba: string | null;
  lista: Row[];
  voce: { posicao: number; valor: string } | null;
}

const SUBTITLES: Record<string, string> = {
  season: "A temporada do mês: capturas, treinadores, missões, conquistas, insígnias e batalhas entre jogadores dão pontos, e todo mundo volta ao zero no dia 1º.",
  "chat-week": "Pontos da conversa nesta semana. Mensagem conta 1, responder ou mencionar alguém conta 2.",
  pokedex: "Quem já capturou mais espécies diferentes.",
  badges: "As insígnias dos ginásios de Kanto.",
  steps: "Passos andados no jogo, a pé, de Bicycle ou viajando pelo site.",
  "hall-of-fame": "Quem venceu a Liga Pokémon, na ordem em que entrou no Hall of Fame.",
};

const profileOf = (row: Row) => "/perfil/" + encodeURIComponent(row.nome);
const nameOf = (row: Row) => (row.voce ? row.nome + " (você)" : row.nome);

/** O pódio dos três primeiros: o 1º no meio, mais alto. */
function Podium({ rows }: { rows: Row[] }) {
  const order = [rows[1], rows[0], rows[2]];
  const heights = ["h-20 md:h-28", "h-28 md:h-40", "h-14 md:h-20"];
  const colors = ["bg-[#c8c8d0] text-[#383840]", "bg-amber text-[#383840]", "bg-[#d89060] text-[#383840]"];
  return (
    <div className="mx-auto mb-6 grid max-w-2xl grid-cols-3 items-end gap-2 md:gap-4">
      {order.map((row, index) =>
        row ? (
          <Link key={row.nome} to={profileOf(row)} className="group flex min-w-0 flex-col items-center">
            <span className={"box mb-2 grid place-items-center bg-raised group-hover:-translate-y-1 transition-transform " + (index === 1 ? "size-24 md:size-32" : "size-20 md:size-26")}>
              <TrainerPhoto player={row} size={128} className={index === 1 ? "size-22 md:size-30" : "size-18 md:size-24"} />
            </span>
            <span className={"w-full truncate text-center font-round text-[14px] font-extrabold md:text-[15px] " + (row.voce ? "text-red" : "")}>{nameOf(row)}</span>
            <span className="mb-1.5 text-[12.5px] text-ink-2 tnum">{row.valor}</span>
            <span className={"box grid w-full place-items-start justify-center rounded-b-none pt-2 " + heights[index] + " " + colors[index]}>
              <span className="pixel-2 no-shade">{row.posicao}</span>
            </span>
          </Link>
        ) : (
          <span key={"vazio" + index} aria-hidden="true" />
        ),
      )}
    </div>
  );
}

function List({ rows, max }: { rows: Row[]; max: number }) {
  return (
    <ol className="win divide-y-2 divide-line overflow-hidden p-1.5">
      {rows.map((row) => (
        <li key={row.nome}>
          <Link to={profileOf(row)} className={"grid grid-cols-[2.25rem_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2.5 py-2 hover:bg-bg-2 md:grid-cols-[2.5rem_auto_minmax(0,1fr)_minmax(0,14rem)_5.5rem] " + (row.voce ? "bg-red-soft hover:bg-red-soft" : "")}>
            <span className="pixel-1 text-ink-2 tnum">{row.posicao}</span>
            <Avatar player={row} size={40} />
            <span className="min-w-0">
              <b className="block truncate font-round text-[15px]">{nameOf(row)}</b>
              {row.detalhe ? <small className="block truncate text-[12.5px] text-ink-2">{row.detalhe}</small> : null}
            </span>
            <span className="meter hidden md:block" aria-hidden="true">
              <i className="bg-red" style={{ width: (max ? Math.max(3, (row.numero / max) * 100) : 0).toFixed(1) + "%" }} />
            </span>
            <span className="text-right font-round text-[15px] font-extrabold tnum" data-tip={row.valor}>
              {row.curto}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function HallOfFame({ rows }: { rows: Row[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {rows.map((row) => (
        <Link key={row.nome} to={profileOf(row)} className={"win lift flex flex-col gap-3 p-4 " + (row.voce ? "ring-2 ring-red" : "")}>
          <span className="flex items-center gap-3">
            <Avatar player={row} size={44} />
            <span className="min-w-0 flex-1">
              <b className="block truncate font-round text-[16px]">{row.nome}</b>
              <span className="text-[13px] text-ink-2">{row.detalhe || row.valor}</span>
            </span>
            <span className={"tag" + (row.posicao === 1 ? " red" : "")}>{row.posicao}º</span>
          </span>
          <span className="flex flex-wrap gap-1 rounded-md bg-bg-2 p-1.5">
            {(row.equipe ?? []).map((slug, index) => (
              <PokemonSprite key={slug + index} slug={slug} size={64} className="size-12 md:size-16" />
            ))}
          </span>
        </Link>
      ))}
    </div>
  );
}

/** Ranking: as abas com dado de verdade, o pódio dos três primeiros e a lista, com a sua linha destacada. */
export default function RankingPage() {
  useTitle("Ranking");
  const { search } = useLocation();
  const tab = search.get("aba");
  const { data, error, status } = useQuery<Ranking>("/api/ranking" + (tab ? "?aba=" + encodeURIComponent(tab) : ""));
  const choose = (id: string) => {
    const params = new URLSearchParams(search);
    params.set("aba", id);
    setSearch(params);
  };
  const header = (
    <PageHeader title="Ranking" aside={<CommunityTabs active="ranking" />}>
      {!data && !error ? <Skeleton className="inline-block h-[1em] w-[min(100%,26rem)] align-middle" /> : data?.aba ? (SUBTITLES[data.aba] ?? "O placar de quem está no servidor.") : "O placar de quem está no servidor."}
    </PageHeader>
  );
  if (error)
    return (
      <Page>
        {header}
        <EmptyState
          title="Ranking do servidor"
          action={
            status === 401 ? (
              <ButtonLink href="/entrar" variant="ink" icon="log-in">
                Entrar
              </ButtonLink>
            ) : null
          }
        >
          {error}
        </EmptyState>
      </Page>
    );
  if (!data)
    return (
      <Page>
        {header}
        <Loading>
          <Skeleton variant="rect" className="mb-6 h-11 w-full max-w-xl" />
          <div className="mx-auto mb-6 grid max-w-2xl grid-cols-3 items-end gap-2 md:gap-4">
            {["h-20 md:h-28", "h-28 md:h-40", "h-14 md:h-20"].map((height, index) => (
              <div key={index} className="flex flex-col items-center gap-2">
                <Skeleton variant="card" className={index === 1 ? "size-24 md:size-32" : "size-20 md:size-26"} />
                <Skeleton className="h-3.5 w-20" />
                <Skeleton variant="card" className={"w-full rounded-b-none " + height} />
              </div>
            ))}
          </div>
          <div className="win grid gap-1 p-1.5">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 px-2.5 py-2">
                <Skeleton className="h-4 w-6" />
                <Skeleton variant="circle" className="size-10" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-14" />
              </div>
            ))}
          </div>
        </Loading>
      </Page>
    );
  const rows = data.lista;
  const max = Math.max(1, ...rows.map((row) => row.numero));
  return (
    <Page>
      {header}
      {data.abas.length > 1 ? <Tabs label="Categoria" className="mb-6" value={data.aba} onChange={choose} items={data.abas} /> : null}
      {!data.aba || !rows.length ? (
        <EmptyState title="Ainda sem placar">Quando o pessoal do servidor jogar, o ranking aparece aqui.</EmptyState>
      ) : (
        <>
          {data.aba === "hall-of-fame" ? (
            <HallOfFame rows={rows} />
          ) : rows.length >= 3 ? (
            <>
              <Podium rows={rows} />
              {rows.length > 3 ? <List rows={rows.slice(3)} max={max} /> : null}
            </>
          ) : (
            <List rows={rows} max={max} />
          )}
          <p className="mt-5 flex items-start gap-2 text-[14px] text-ink-2 [&_.i]:mt-0.5 [&_.i]:text-red">
            <Icon name={data.aba === "chat-week" || data.aba === "season" ? "calendar" : "trophy"} />
            <span>
              {data.voce ? (
                <>
                  Você está em <b className="text-ink">{data.voce.posicao}º lugar</b> ({data.voce.valor}).{" "}
                </>
              ) : (
                "Você ainda não aparece nesta lista. "
              )}
              {data.aba === "chat-week" ? "A semana fecha " + new Date(data.semanaFecha - 60000).toLocaleString("pt-BR", { weekday: "long", hour: "2-digit", minute: "2-digit" }) + " e o pódio ganha prêmio no jogo." : ""}
              {data.aba === "season" ? "A temporada fecha " + new Date(data.temporadaFecha - 60000).toLocaleString("pt-BR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) + " e o pódio de cada servidor ganha prêmio no jogo." : ""}
            </span>
          </p>
        </>
      )}
    </Page>
  );
}
