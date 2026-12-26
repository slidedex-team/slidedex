import { useState } from "react";
import { Tag } from "../components/Badge.js";
import { ButtonLink } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { Icon } from "../components/Icon.js";
import { EmojiText } from "../components/Emoji.js";
import { Loading, Skeleton } from "../components/Skeleton.js";
import { Avatar } from "../components/Sprites.js";
import { CommunityTabs } from "../components/Tabs.js";
import { Heading, Page, PageHeader, Window } from "../components/Window.js";
import { whenOf } from "../events.js";
import { duration } from "../format.js";
import { useLiveEvent } from "../hooks/useLive.js";
import { useNow, useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";

/** Uma partida da chave: quem passou (null: os dois saíram), como passou e quem já chamou a batalha. */
interface Match {
  a: string;
  b: string | null;
  winner?: string | null;
  how?: string;
  ready: string[];
}

interface PlayerView {
  nome: string;
  menina: boolean;
  visual?: string;
  perfil?: string;
}

/** GET /api/torneios: o torneio de cada servidor de quem vê (os de agora e os que acabaram na última semana). */
interface TournamentView {
  id: string;
  servidor: string;
  status: "inscricoes" | "andamento" | "fim";
  closesAt: number;
  deadline?: number;
  endedAt?: number;
  cancelled?: boolean;
  champion?: string;
  runnerUp?: string;
  players: string[];
  rounds: Match[][];
  jogadores: Record<string, PlayerView>;
}

/** O nome da rodada como no bot: Final, Semifinal, Quartas de final ou "1ª rodada". */
function roundName(matches: number, index: number): string {
  if (matches === 1) return "Final";
  if (matches === 2) return "Semifinal";
  if (matches <= 4) return "Quartas de final";
  return index + 1 + "ª rodada";
}

/** As colunas da chave: as rodadas que já existem e as que faltam (com as partidas "a definir"). */
function columns(tournament: TournamentView): { name: string; matches: (Match | null)[] }[] {
  const list: { name: string; matches: (Match | null)[] }[] = [];
  let count = tournament.rounds[0]?.length ?? Math.ceil(tournament.players.length / 2);
  for (let index = 0; count >= 1; index++) {
    const real = tournament.rounds[index];
    const matches: (Match | null)[] = real ?? Array.from({ length: count }, () => null);
    list.push({ name: roundName(matches.length, index), matches });
    if (matches.length === 1) break;
    count = Math.ceil(matches.length / 2);
  }
  return list;
}

const HOW: Record<string, string> = { wo: "W.O.", sorteio: "Sorteio" };

function PlayerRow({ id, tournament, match, me }: { id: string; tournament: TournamentView; match: Match; me: string | null }) {
  const player = tournament.jogadores[id] ?? { nome: "Treinador", menina: false };
  const decided = match.winner !== undefined;
  const won = match.winner === id;
  const lost = decided && !won;
  const name = player.perfil ? (
    <Link to={"/perfil/" + encodeURIComponent(player.perfil)} className="truncate hover:underline">
      {player.nome}
    </Link>
  ) : (
    <span className="truncate">{player.nome}</span>
  );
  return (
    <div className={"flex min-w-0 items-center gap-2 px-2 py-1.5 " + (lost ? "opacity-45" : "") + (id === me ? " bg-red/8" : "")}>
      <Avatar player={player} size={28} className="shrink-0" />
      <b className={"flex min-w-0 flex-1 text-read " + (won ? "font-extrabold" : "font-bold") + (lost ? " line-through" : "")}>
        {name}
        {id === me ? <span className="ml-1 shrink-0 font-semibold text-red-ink">(você)</span> : null}
      </b>
      {won ? <Icon name="check" className="size-4! shrink-0 text-green" /> : !decided && match.ready.includes(id) ? <span className="shrink-0 text-label font-semibold text-ink-3" data-tip="Já chamou a batalha (.torneio jogar)">⚔️ chamou</span> : null}
    </div>
  );
}

function MatchCard({ match, tournament, me }: { match: Match | null; tournament: TournamentView; me: string | null }) {
  if (!match)
    return (
      <div className="grid h-[78px] place-items-center rounded-md border-2 border-dashed border-line text-read font-semibold text-ink-3" aria-label="Partida a definir">
        A definir
      </div>
    );
  const mine = match.a === me || match.b === me;
  const note = match.winner === null ? "Ninguém jogou: os dois saíram" : match.how && HOW[match.how] ? HOW[match.how] : null;
  return (
    <div className={"box overflow-hidden bg-raised " + (mine ? "ring-2 ring-red ring-offset-2 ring-offset-bg" : "")}>
      <PlayerRow id={match.a} tournament={tournament} match={match} me={me} />
      <div className="h-px bg-line" />
      {match.b ? <PlayerRow id={match.b} tournament={tournament} match={match} me={me} /> : <div className="px-2 py-1.5 text-read text-ink-3 italic">Sem adversário nesta rodada</div>}
      {note ? <div className="border-t border-line bg-bg-2 px-2 py-1 text-label font-semibold text-ink-3">{note}</div> : null}
    </div>
  );
}

/** A chave inteira, uma coluna por rodada (no celular, rola para o lado). */
function Bracket({ tournament, me }: { tournament: TournamentView; me: string | null }) {
  const list = columns(tournament);
  const current = tournament.status === "andamento" ? tournament.rounds.length - 1 : -1;
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-4">
        {list.map((column, index) => (
          <section key={index} aria-label={column.name} className="flex min-w-0 flex-col">
            <h3 className={"mb-2 flex items-center gap-2 text-read font-extrabold uppercase " + (index === current ? "text-red-ink" : "text-ink-3")}>
              {column.name}
              {index === current ? <span className="pulse" /> : null}
            </h3>
            <div className="flex flex-1 flex-col justify-around gap-3">
              {column.matches.map((match, slot) => (
                <MatchCard key={slot} match={match} tournament={tournament} me={me} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const RULES = "Eliminação simples, 1 contra 1, com o time de cada um no nível 50. Cada rodada tem 24 horas: quem chamou a batalha e o outro não apareceu passa por W.O.; se os dois chamaram e não terminaram, é sorteio; se ninguém chamou, os dois saem. O campeão ganha ₽20.000, 30 pontos na temporada e a conquista Campeão do Torneio; o vice, ₽8.000 e 10 pontos.";

/** O que vale agora: as inscrições, a rodada (com a sua partida) ou o campeão. */
function Status({ tournament, me, now }: { tournament: TournamentView; me: string | null; now: number }) {
  const name = (id: string | undefined) => (id ? (tournament.jogadores[id]?.nome ?? "Treinador") : "");
  if (tournament.status === "inscricoes") {
    const joined = me ? tournament.players.includes(me) : false;
    return (
      <>
        <Heading>Inscrições abertas</Heading>
        <p className="text-ink-2">
          A 1ª rodada começa <b>{whenOf(tournament.closesAt, now)}</b> (em {duration(Math.max(0, tournament.closesAt - now))}). {joined ? "Você está inscrito." : "Para entrar, use .torneio entrar no Discord."}
        </p>
        <p className="mt-4 mb-2 text-read font-extrabold text-ink-3 uppercase">Inscritos ({tournament.players.length})</p>
        {tournament.players.length ? (
          <div className="flex flex-wrap gap-2">
            {tournament.players.map((id) => (
              <span key={id} className={"box inline-flex items-center gap-2 bg-raised py-1 pr-3 pl-1 text-read font-bold " + (id === me ? "ring-2 ring-red" : "")}>
                <Avatar player={tournament.jogadores[id] ?? { menina: false }} size={26} />
                {name(id)}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-ink-3">Ninguém ainda. Seja o primeiro!</p>
        )}
      </>
    );
  }
  if (tournament.status === "andamento") {
    const round = tournament.rounds[tournament.rounds.length - 1] ?? [];
    const mine = me ? round.find((match) => match.a === me || match.b === me) : undefined;
    const opponent = mine ? (mine.a === me ? mine.b : mine.a) : undefined;
    const line = !me || !tournament.players.includes(me) ? "Você não está neste torneio." : !mine ? "Você saiu do torneio." : mine.winner === undefined && opponent ? "A sua partida é contra " + name(opponent) + ". Use .torneio jogar no Discord para abrir a sala." : mine.winner === me ? "Você passou de fase! Espere a próxima rodada." : mine.winner === undefined ? "Você passa direto nesta rodada." : "Você saiu do torneio.";
    return (
      <>
        <Heading>{roundName(round.length, tournament.rounds.length - 1)}</Heading>
        {tournament.deadline ? (
          <p className="text-ink-2">
            Prazo: <b>{whenOf(tournament.deadline, now)}</b> (falta {duration(Math.max(0, tournament.deadline - now))}).
          </p>
        ) : null}
        <p className={"mt-2 font-semibold " + (mine && mine.winner === undefined && opponent ? "text-red-ink" : "text-ink-2")}>{line}</p>
      </>
    );
  }
  if (tournament.cancelled)
    return (
      <>
        <Heading>Torneio cancelado</Heading>
        <p className="text-ink-2">{tournament.players.length < 2 ? "Menos de 2 pessoas se inscreveram." : "Quem gerencia o servidor cancelou o torneio."}</p>
      </>
    );
  const champion = tournament.champion ? tournament.jogadores[tournament.champion] : undefined;
  return (
    <>
      <Heading>{champion ? "Temos um campeão!" : "O torneio acabou"}</Heading>
      {champion ? (
        <div className="flex flex-wrap items-center gap-4">
          <span className="relative grid size-20 place-items-center rounded-md bg-bg-2">
            <Avatar player={champion} size={64} />
            <span className="absolute -top-2 -right-2 text-[26px]" aria-hidden="true">
              <EmojiText text="🏆" />
            </span>
          </span>
          <div className="min-w-0">
            <p className="pixel-2 truncate">{champion.nome}</p>
            <p className="text-ink-2">Ganhou ₽20.000, 30 pontos na temporada e a conquista Campeão do Torneio.</p>
            {tournament.runnerUp ? <p className="text-read text-ink-3">
                <EmojiText text="🥈" /> Vice: {name(tournament.runnerUp)} (₽8.000 e 10 pontos)
              </p> : null}
          </div>
        </div>
      ) : (
        <p className="text-ink-2">Ninguém jogou a última rodada, então o torneio acabou sem campeão.</p>
      )}
    </>
  );
}

/** Torneio: a chave do torneio de cada servidor, ao vivo, com a sua partida em destaque. */
export default function Torneio() {
  useTitle("Torneio");
  const now = useNow(15_000);
  const { data, error, status, reload } = useQuery<{ torneios: TournamentView[]; voce: string | null }>("/api/torneios");
  const [live, setLive] = useState<TournamentView[] | undefined>(undefined);
  useLiveEvent("event", (event) => {
    if (event.kind === "torneios" && Array.isArray(event.data)) setLive(event.data as TournamentView[]);
    // o site reiniciou com a página aberta: as chaves das pessoas mudaram, e a sua ("voce") vem na leitura
    void reload();
  });
  const list = live ?? data?.torneios;
  const me = data?.voce ?? null;
  const running = (list ?? []).filter((tournament) => tournament.status !== "fim").length;
  const header = (
    <PageHeader title="Torneio" aside={<CommunityTabs active="torneio" />}>
      {list ? (running ? (running === 1 ? "1 torneio acontecendo agora." : running + " torneios acontecendo agora.") : "A chave de cada rodada, ao vivo.") : <Skeleton className="inline-block h-[1em] w-[min(100%,20rem)] align-middle" />}
    </PageHeader>
  );
  if (error)
    return (
      <Page>
        {header}
        <EmptyState
          title="Torneio do servidor"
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
  if (!list)
    return (
      <Page>
        {header}
        <Loading>
          <Skeleton className="h-60 w-full" variant="rect" />
        </Loading>
      </Page>
    );
  if (!list.length)
    return (
      <Page>
        {header}
        <EmptyState title="Nenhum torneio agora" art={<span className="text-[48px]"><EmojiText text="🏆" /></span>}>
          Quem gerencia o servidor abre as inscrições com .torneio abrir, e quem quer jogar entra com .torneio entrar. Quando abrir, a chave aparece aqui e o site avisa.
        </EmptyState>
      </Page>
    );
  // o seu primeiro, depois os que estão rolando, as inscrições e, por último, os que acabaram
  const rank = (tournament: TournamentView) => (me && tournament.players.includes(me) && tournament.status !== "fim" ? 0 : tournament.status === "andamento" ? 1 : tournament.status === "inscricoes" ? 2 : 3);
  const sorted = [...list].sort((a, b) => rank(a) - rank(b) || b.closesAt - a.closesAt);
  return (
    <Page>
      {header}
      <div className="flex flex-col gap-8">
        {sorted.map((tournament) => (
          <section key={tournament.servidor + tournament.id} aria-label={"Torneio de " + tournament.servidor} className="flex flex-col gap-4">
            {list.length > 1 || sorted.some((other) => other.servidor !== tournament.servidor) ? (
              <p className="flex items-center gap-2 text-read font-extrabold text-ink-2">
                <Icon name="users" className="size-4!" />
                {tournament.servidor}
                {tournament.status === "fim" ? <Tag>Encerrado</Tag> : <Tag color="green">Ao vivo</Tag>}
              </p>
            ) : null}
            <Window>
              <Status tournament={tournament} me={me} now={now} />
            </Window>
            {tournament.rounds.length ? <Bracket tournament={tournament} me={me} /> : null}
          </section>
        ))}
      </div>
      <p className="mt-8 text-read text-ink-3">{RULES}</p>
    </Page>
  );
}
