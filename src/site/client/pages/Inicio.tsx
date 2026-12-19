import { ButtonLink } from "../components/Button.js";
import { Feed } from "../components/Feed.js";
import { Icon } from "../components/Icon.js";
import { MiniMap } from "../components/MiniMap.js";
import { Loading, Skeleton, Spinner } from "../components/Skeleton.js";
import { Avatar, PokemonSprite, TrainerPhoto } from "../components/Sprites.js";
import { Page } from "../components/Window.js";
import { capital, clockAt } from "../format.js";
import { usePlayers, usePlayersReady } from "../hooks/useLive.js";
import { useMe } from "../hooks/useMe.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { nameOf, statusIcon, statusLine } from "../map/people.js";
import { Link } from "../router.js";
import type { MapMeta, Me, Player } from "../types.js";
import type { Profile } from "./Perfil.js";

interface GameEventView {
  tipo: "surto" | "brilho" | "experiencia";
  nome: string;
  emoji: string;
  efeito: string;
  inicio: number;
  fim: number;
  especie?: { slug: string; nome: string };
  lugar?: { nome: string; mapa: string | null };
}

interface Home {
  mapa: MapMeta;
  semana: { slug: string; nome: string } | null;
  eventos?: { agora: GameEventView | null; proximos: GameEventView[] };
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
/** "hoje às 19:00", "amanhã às 12:00" ou "sábado às 12:00". */
function whenOf(time: number, now = Date.now()): string {
  const day = (value: number) => new Date(value).toDateString();
  const label = day(time) === day(now) ? "hoje" : day(time) === day(now + 86_400_000) ? "amanhã" : WEEKDAYS[new Date(time).getDay()]!;
  return label + " às " + clockAt(time);
}

/** O evento de agora (ou o próximo) e os seguintes da agenda; a agenda inteira está no .eventos do Discord. */
function EventsPanel({ events }: { events: NonNullable<Home["eventos"]> }) {
  const { agora, proximos } = events;
  const art = (event: GameEventView, size: number) =>
    event.especie ? <PokemonSprite slug={event.especie.slug} size={size} lazy={false} /> : <span className="grid shrink-0 place-items-center text-[28px]" style={{ width: size, height: size }} aria-hidden="true">{event.emoji}</span>;
  const main = agora ?? proximos[0];
  const rest = agora ? proximos : proximos.slice(1);
  if (!main) return null;
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2">
        {agora ? <span className="size-2 animate-blink rounded-full bg-red" /> : null}
        {agora ? "Evento agora" : "Próximo evento"}
      </h3>
      <div className="box flex items-center gap-3.5 bg-raised py-3.5 pr-4 pl-2.5">
        {art(main, 64)}
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="font-round text-[16px] font-extrabold">{main.nome}</b>
          <span className="text-[13px] text-ink-2">{main.efeito}</span>
          <span className="text-[12.5px] font-semibold text-ink-3">{agora ? "Até " + clockAt(main.fim) : capital(whenOf(main.inicio)) + " até " + clockAt(main.fim)}</span>
          {main.lugar?.mapa ? (
            <Link to={"/mapa?local=" + encodeURIComponent(main.lugar.mapa)} className="text-[13px] font-semibold text-red hover:underline">
              Ver {main.lugar.nome} no mapa
            </Link>
          ) : null}
        </span>
      </div>
      {rest.length ? (
        <ul className="mt-2.5 grid gap-1 text-[13px] text-ink-2">
          {rest.map((event) => (
            <li key={event.inicio} className="flex items-center gap-2">
              <span aria-hidden="true">{event.emoji}</span>
              <span className="min-w-0 flex-1 truncate">
                <b className="text-ink">{event.nome}</b> · {whenOf(event.inicio)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Do lado do mapa: o seu jogo (entrou e joga), o convite para começar ou o convite para entrar. */
function HeroPanel({ me }: { me: Me | undefined }) {
  const { data: profile, error: profileError } = useQuery<Profile>(me?.perfil ? "/api/perfil/" + encodeURIComponent(me.perfil) : null);
  const kicker = (text: string) => (
    <p className="flex items-center gap-2 font-round text-[13px] font-extrabold text-red">
      <span className="size-2 animate-blink rounded-full bg-red" />
      {text}
    </p>
  );
  const photo = (player: { menina: boolean; foto?: string }) => (
    <span className="box grid size-21 shrink-0 place-items-center bg-bg-2 md:size-28">
      <TrainerPhoto player={player} size={96} className="size-20 md:size-24" />
    </span>
  );
  const box = "flex flex-col gap-4 p-5 md:gap-4.5 md:px-8 md:py-7";
  if (!me || (me.logado && me.perfil && !profile && !profileError))
    return (
      <Loading className={box + " h-full"}>
        <Skeleton className="h-3.5 w-28" />
        <div className="flex items-center gap-4.5">
          <Skeleton variant="card" className="size-21 shrink-0 md:size-28" />
          <div className="grid flex-1 gap-2.5">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-full max-w-56" />
          </div>
        </div>
        <Skeleton variant="card" className="h-16" />
        <div className="mt-auto flex gap-2">
          <Skeleton variant="card" className="h-11 flex-1 md:w-40 md:flex-none" />
          <Skeleton variant="card" className="h-11 flex-1 md:w-36 md:flex-none" />
        </div>
      </Loading>
    );
  if (me.logado && me.perfil && profile) {
    const trainer = profile.treinador;
    const badges = profile.insignias.filter(Boolean).length;
    const doing = profile.online && profile.estado ? capital(profile.estado) : profile.online ? "Em " + profile.lugar : "Fora do jogo";
    return (
      <div className={box}>
        {kicker("Seu jogo agora")}
        <div className="flex items-center gap-4.5">
          {photo({ menina: profile.menina, ...(profile.foto ? { foto: profile.foto } : {}) })}
          <div className="min-w-0">
            <h2 className="truncate">{me.perfil}</h2>
            <p className="mt-1 text-ink-2">{doing + (profile.estado || !profile.online ? " · " + profile.lugar : "")}</p>
          </div>
        </div>
        <div className="box grid grid-cols-3 bg-raised [&>div+div]:border-l-2 [&>div+div]:border-line">
          {[
            [badges + "/8", "Insígnias"],
            [String(trainer?.pokedex ?? 0), "Pokédex"],
            [trainer?.tempo ?? "0h", "Jogado"],
          ].map(([value, label]) => (
            <div key={label} className="px-3 py-2.5 md:px-3.5 md:py-3">
              <b className="block pixel-2 tnum max-md:pixel-1">{value}</b>
              <span className="text-[12.5px] text-ink-2">{label}</span>
            </div>
          ))}
        </div>
        <div className="mt-auto flex flex-wrap gap-2 [&>*]:max-md:flex-1">
          <ButtonLink href="/mapa?eu=1" variant="red" icon="locate-fixed" game>
            Ver no mapa
          </ButtonLink>
          <ButtonLink href={"/perfil/" + encodeURIComponent(me.perfil)} game>
            Meu perfil
          </ButtonLink>
        </div>
        <p className="text-[13px] text-ink-3">No mapa dá para viajar a pé até qualquer lugar já aberto no seu jogo.</p>
      </div>
    );
  }
  if (me?.logado)
    return (
      <div className={box}>
        {kicker("Ao vivo")}
        <div className="flex items-center gap-4.5">
          {photo({ menina: false })}
          <div>
            <h2>Comece o seu jogo</h2>
            <p className="mt-1 text-ink-2">Use /cadastro num canal com o SlideDex e escolha o seu personagem.</p>
          </div>
        </div>
        <div className="mt-auto flex flex-wrap gap-2 [&>*]:max-md:flex-1">
          <ButtonLink href="/comandos" variant="red" game>
            Como jogar
          </ButtonLink>
          <ButtonLink href="/mapa" game>
            Ver o mapa
          </ButtonLink>
        </div>
      </div>
    );
  return (
    <div className={box}>
      {kicker("Ao vivo")}
      <div className="flex items-center gap-4.5">
        {photo({ menina: false })}
        <div>
          <h2>Kanto está rolando</h2>
          <p className="mt-1 text-ink-2">Entre com o Discord para ver quem é quem, o seu jogo e o ranking do servidor.</p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap gap-2 [&>*]:max-md:flex-1">
        {me?.configurado === false ? null : (
          <ButtonLink href="/entrar" variant="ink" icon="log-in" game>
            Entrar
          </ButtonLink>
        )}
        <ButtonLink href="/pokedex" game>
          Ver a Pokédex
        </ButtonLink>
      </div>
    </div>
  );
}

function OnlineList({ players, ready }: { players: Player[]; ready: boolean }) {
  const list = players.filter((player) => player.online).sort((a, b) => Number(Boolean(b.voce)) - Number(Boolean(a.voce)) || b.atualizado - a.atualizado);
  return (
    <section>
      <h3 className="mb-3 flex items-center justify-between">
        Online agora <span className="font-sans text-[13px] font-semibold text-ink-3 no-shade">{list.length || ""}</span>
      </h3>
      {!ready ? (
        <Loading className="-mx-2.5">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="flex min-h-12 items-center gap-3 px-2.5 py-1.5">
              <Skeleton variant="circle" className="size-10" />
              <span className="grid flex-1 gap-1.5">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3 w-40" />
              </span>
            </div>
          ))}
        </Loading>
      ) : list.length ? (
        <ul className="-mx-2.5">
          {list.slice(0, 7).map((player) => (
            <li key={player.id}>
              <Link to={"/mapa?jogador=" + encodeURIComponent(player.id)} className="flex min-h-12 items-center gap-3 rounded-lg px-2.5 py-1.5 hover:bg-bg-2">
                <Avatar player={player} size={40} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate font-round text-[14.5px] leading-tight">{nameOf(player)}</b>
                  <span className="flex items-center gap-1.5 truncate text-[13px] text-ink-2 [&_.i]:size-3.5">
                    <Icon name={statusIcon(player)} />
                    <span className="truncate">{statusLine(player)}</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-2">Ninguém jogando agora.</p>
      )}
      <Link to="/mapa" className="link mt-2">
        Ver todos no mapa <Icon name="arrow-right" />
      </Link>
    </section>
  );
}

/** Início: a saudação, o mapa ao vivo com o seu jogo do lado, o "Acontecendo" e quem está online. */
export default function Inicio() {
  useTitle("SlideDex");
  const { data } = useQuery<Home>("/api/inicio");
  const me = useMe();
  const players = usePlayers();
  const ready = usePlayersReady();
  const mine = players.find((player) => player.voce);
  const target = mine ?? players.filter((player) => player.online).sort((a, b) => b.atualizado - a.atualizado)[0];
  const count = players.filter((player) => player.online).length;
  const name = me?.logado ? (me.perfil ?? me.nome) : null;
  return (
    <Page>
      <div className="pt-6 pb-4.5 md:pt-11 md:pb-6.5">
        {me ? <h1>{name ? "Olá, " + name + "." : "Olá."}</h1> : <Skeleton className="h-8 w-64 md:h-12" />}
        <p className="mt-2.5 text-[15.5px] text-ink-2">
          {ready ? (
            <>
              <b className="font-semibold text-ink">{count === 1 ? "1 pessoa jogando agora" : count + " pessoas jogando agora"}</b>
              {mine ? ". Você está em " + mine.lugar + "." : "."}
            </>
          ) : (
            <Skeleton className="inline-block h-[1em] w-72 max-w-full align-middle" />
          )}
        </p>
      </div>
      <section aria-label="Ao vivo" className="win grid grid-cols-1 gap-1.5 p-1.5 md:min-h-100 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] md:gap-2 md:p-2">
        <div className="relative h-60 overflow-hidden rounded border-2 border-frame bg-grass md:h-auto">
          {!data ? (
            <span className="absolute inset-0 z-2 grid place-items-center">
              <Spinner size={32} label="Abrindo o mapa" />
            </span>
          ) : null}
          <MiniMap meta={data?.mapa} focus={target ? { view: target.view, x: target.x + 8, y: target.y + 8 } : null} follow={target?.id ?? null} className="[&_.pl]:pointer-events-none" />
          <span className="absolute top-3 left-3 z-3 inline-flex h-7.5 items-center gap-1.5 rounded-md border-2 border-[#293131] bg-white px-3 font-round text-[12.5px] font-extrabold text-[#151515] md:top-4.5 md:left-4.5">
            <span className="pulse" />
            {ready && target ? (target.voce ? "Você · " : "Ao vivo · ") + target.lugar : "Ao vivo"}
          </span>
          <ButtonLink href="/mapa" size="s" variant="float" icon="map" className="absolute bottom-3 left-3 z-3 md:bottom-4.5 md:left-4.5">
            Abrir o mapa
          </ButtonLink>
        </div>
        <div className="rounded bg-raised">
          <HeroPanel me={me} />
        </div>
      </section>
      <div className="grid grid-cols-1 gap-11 pt-11 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16 lg:pt-16">
        <Feed />
        <aside className="flex flex-col gap-11">
          <OnlineList players={players} ready={ready} />
          {data?.eventos ? <EventsPanel events={data.eventos} /> : null}
          {!data ? (
            <Loading>
              <Skeleton className="mb-3 h-7 w-52" />
              <Skeleton variant="card" className="h-[92px]" />
            </Loading>
          ) : data.semana ? (
            <section>
              <h3 className="mb-3">Pokémon da semana</h3>
              <Link to={"/pokedex?ver=" + data.semana.slug} className="box lift flex items-center gap-3.5 bg-raised py-3.5 pr-4 pl-2.5">
                <PokemonSprite slug={data.semana.slug} size={64} lazy={false} />
                <span className="flex flex-col gap-0.5">
                  <b className="font-round text-[16px] font-extrabold">{data.semana.nome}</b>
                  <span className="text-[13px] text-ink-2">Aparece mais nos selvagens do chat até domingo.</span>
                </span>
              </Link>
            </section>
          ) : null}
        </aside>
      </div>
    </Page>
  );
}
