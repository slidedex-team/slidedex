import { useEffect, type ReactNode } from "react";
import { boot } from "../boot.js";
import { BadgeIcon, Tag } from "../components/Badge.js";
import { ButtonLink, JoinServer } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { CardGrid, Loading, Skeleton } from "../components/Skeleton.js";
import { yours } from "../components/Header.js";
import { Icon } from "../components/Icon.js";
import { MiniMap } from "../components/MiniMap.js";
import { PokemonSprite, TrainerPhoto } from "../components/Sprites.js";
import { Page, Window } from "../components/Window.js";
import { ago, capital, dateOf, fmt } from "../format.js";
import { usePlayers } from "../hooks/useLive.js";
import { useMe } from "../hooks/useMe.js";
import { useNow, useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link, navigate } from "../router.js";
import type { MapMeta, Player } from "../types.js";
import type { MissionView } from "./Mapa.js";
import { navBox } from "./Pokemon.js";

interface Mon {
  ovo?: boolean;
  especie?: string;
  nome: string;
  especieNome?: string;
  forma?: string;
  nivel: number;
  hp: number;
  max: number;
  shiny?: boolean;
}

/** GET /api/perfil/<nome>: o Cartão de Treinador, onde está, a equipe, o placar e as conquistas. */
export interface Profile {
  nome: string;
  voce: boolean;
  menina: boolean;
  foto?: string;
  visual?: string;
  regiao?: "hoenn";
  online: boolean;
  atualizado: number;
  lugar: string;
  estado?: string;
  jogador: Player | null;
  insignias: boolean[];
  treinador?: { id: string; titulo: string | null; campeao: boolean; dinheiro: number; pokedex: number; tempo: string; comecou: number };
  equipe?: Mon[];
  placar?: { passos: number; capturados: number; vitorias: number; derrotas: number; semana: number; sequencia: number; posicoes: { passos: number | null; pokedex: number | null; semana: number | null } };
  conquistas?: { id: string; nome: string; descricao: string; icone: string; tem: boolean; valor: number; meta: number; titulo: boolean }[];
}

const BADGE_NAMES = ["Boulder", "Cascade", "Thunder", "Rainbow", "Soul", "Marsh", "Volcano", "Earth"];
const HOENN_BADGE_NAMES = ["Stone", "Knuckle", "Dynamo", "Heat", "Balance", "Feather", "Mind", "Rain"];

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-9 md:mt-12">
      <div className="mb-3.5 flex items-baseline justify-between gap-3">
        <h2 className="menu-arrow pixel-2">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** O Cartão de Treinador (como o do jogo): a foto, o ID, o dinheiro, a Pokédex, o tempo e as insígnias. */
function Card({ p, now }: { p: Profile; now: number }) {
  const trainer = p.treinador;
  const got = p.insignias.filter(Boolean).length;
  return (
    <section aria-label="Cartão de Treinador" className="win relative overflow-hidden p-4 md:p-6">
      <div className="mb-3 flex items-center gap-2 text-label font-extrabold text-ink-3 uppercase">
        <span className="h-3 w-6 rounded-sm bg-red" />
        <span>Cartão de Treinador</span>
        {trainer ? <span className="ml-auto tnum">ID {trainer.id}</span> : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="truncate">{p.nome}</h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {trainer?.titulo ? (
              <Tag color="red" icon="star">
                {trainer.titulo}
              </Tag>
            ) : null}
            {trainer?.campeao ? (
              <Tag color="amber" icon="crown">
                Hall da Fama
              </Tag>
            ) : null}
            {p.online ? (
              <span className="tag green">
                <span className="pulse" />
                Jogando agora
              </span>
            ) : (
              <Tag icon="clock">{"Visto " + ago(p.atualizado, now)}</Tag>
            )}
          </div>
        </div>
        <div className="box grid size-24 place-items-center self-start sm:row-span-2 bg-bg-2 sm:size-32 md:size-40">
          <TrainerPhoto player={p} size={160} className="size-22 sm:size-30 md:size-38" />
        </div>
        {trainer ? (
          <dl className="grid grid-cols-1 gap-x-6 self-end text-read max-sm:col-span-2 sm:grid-cols-2">
            {[
              ["Dinheiro", "₽" + fmt(trainer.dinheiro)],
              ["Pokédex", fmt(trainer.pokedex)],
              ["Tempo de jogo", trainer.tempo],
              ["Começou em", dateOf(trainer.comecou)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 border-b-2 border-dashed border-line py-1.5">
                <dt className="text-ink-2">{label}</dt>
                <dd className="font-extrabold tnum">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t-2 border-line pt-3.5">
        <span className="text-read font-semibold text-ink-2">{"Insígnias de " + (p.regiao ? "Hoenn" : "Kanto") + ": " + got + " de 8"}</span>
        <span className="grid w-full grid-cols-8 gap-1 sm:flex sm:w-auto sm:gap-1.5">
          {p.insignias.map((owned, index) => (
            <span key={index} data-tip={(p.regiao ? HOENN_BADGE_NAMES : BADGE_NAMES)[index] + (owned ? "" : " (ainda não)")} className={"grid aspect-square place-items-center rounded-md sm:size-9 " + (owned ? "bg-bg-2" : "bg-bg-2/60")}>
              <BadgeIcon index={index + 1} size={26} owned={owned} hoenn={Boolean(p.regiao)} />
            </span>
          ))}
        </span>
      </div>
    </section>
  );
}

/** Onde está agora: o mapa pequeno seguindo o boneco ao vivo. */
function Now({ p, meta, now }: { p: Profile; meta: MapMeta | undefined; now: number }) {
  const players = usePlayers();
  const live = (p.jogador && players.find((player) => player.id === p.jogador!.id)) ?? p.jogador;
  const online = live ? live.online : p.online;
  const place = live?.lugar ?? p.lugar;
  return (
    <section aria-label="Onde está agora" className="win flex min-h-72 flex-col overflow-hidden p-1.5">
      <div className="relative min-h-52 flex-1 overflow-hidden rounded border-2 border-frame bg-grass">
        {live || !boot.config.regiao ? <MiniMap meta={meta} focus={live ? { view: live.view, x: live.x + 8, y: live.y + 8 } : null} follow={live?.id ?? null} /> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
        <div className="min-w-0">
          <p className="truncate text-read font-extrabold">{place}</p>
          <span className="flex items-center gap-1.5 text-read text-ink-2 [&_.i]:size-3.5">
            <Icon name={online ? "navigation" : "clock"} />
            {online ? capital(p.estado ?? "jogando agora") : "Visto " + ago(live?.atualizado ?? p.atualizado, now)}
          </span>
        </div>
        {p.jogador ? (
          <ButtonLink href={"/mapa?jogador=" + encodeURIComponent(p.jogador.id)} size="s" icon="map">
            Ver no mapa
          </ButtonLink>
        ) : null}
      </div>
    </section>
  );
}

function Team({ team }: { team: Mon[] }) {
  const slots: ReactNode[] = team.map((mon, index) => {
    if (mon.ovo)
      return (
        <div key={index} className="box flex flex-col items-center gap-1 bg-raised px-2 py-3 text-center">
          <span className="grid size-24 place-items-center text-ink-3 [&_.i]:size-10">
            <Icon name="egg" />
          </span>
          <b className="">Ovo</b>
          <span className="text-label text-ink-2">Ainda vai chocar</span>
        </div>
      );
    const share = mon.max ? mon.hp / mon.max : 0;
    const color = share <= 0.2 ? "bg-red" : share <= 0.5 ? "bg-amber" : "bg-green";
    return (
      <Link key={index} to={"/pokedex/" + mon.especie} className="box lift flex flex-col items-center gap-1 bg-raised px-2 pt-2 pb-3 text-center">
        <img className="px size-24" src={"/img/pokemon/" + mon.especie + "/" + (mon.shiny ? "front-shiny" : "front") + ".png" + (mon.forma ? "?forma=" + mon.forma : "")} alt="" width={96} height={96} loading="lazy" />
        <b className="max-w-full truncate text-read">{mon.nome}</b>
        <span className="text-label text-ink-2">{"Nv. " + mon.nivel + (mon.especieNome && mon.especieNome !== mon.nome ? " · " + mon.especieNome : "")}</span>
        <span className="meter mt-1 w-full max-w-28" data-tip={mon.hp + " de " + mon.max + " PS"}>
          <i className={color} style={{ width: Math.round(share * 100) + "%" }} />
        </span>
      </Link>
    );
  });
  while (slots.length < 6)
    slots.push(
      <div key={"vaga" + slots.length} className="grid min-h-40 place-items-center rounded-lg border-2 border-dashed border-line-2 text-read text-ink-3">
        Vaga livre
      </div>,
    );
  return <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">{slots}</div>;
}

function Score({ s }: { s: NonNullable<Profile["placar"]> }) {
  const rank = (position: number | null) =>
    position ? (
      <small className="mt-1 flex items-center gap-1 text-label font-semibold text-red-ink [&_.i]:size-3.5">
        <Icon name="trophy" />
        {position}º no servidor
      </small>
    ) : null;
  const cells: [string, string, ReactNode][] = [
    [fmt(s.passos), "passos andados", rank(s.posicoes.passos)],
    [fmt(s.capturados), "Pokémon capturados", rank(s.posicoes.pokedex)],
    [fmt(s.semana), "pontos no chat nesta semana", rank(s.posicoes.semana)],
    [
      fmt(s.sequencia),
      s.sequencia === 1 ? "dia seguido no chat" : "dias seguidos no chat",
      s.vitorias || s.derrotas ? (
        <small className="mt-1 flex items-center gap-1 text-label font-semibold text-ink-2 [&_.i]:size-3.5">
          <Icon name="swords" />
          {s.vitorias + " × " + s.derrotas + " contra jogadores"}
        </small>
      ) : null,
    ],
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {cells.map(([value, label, extra]) => (
        <div key={label} className="box flex flex-col bg-raised px-4 py-3.5">
          <b className="pixel-2 tnum">{value}</b>
          <span className="text-read text-ink-2">{label}</span>
          {extra}
        </div>
      ))}
    </div>
  );
}

function Achievements({ list }: { list: NonNullable<Profile["conquistas"]> }) {
  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {list.map((entry) => (
        <div key={entry.id} className={"box grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 " + (entry.tem ? "bg-raised" : "bg-bg-2/60")}>
          <span className={"grid size-10 place-items-center rounded-md " + (entry.tem ? "bg-amber-soft text-amber-ink" : "bg-bg-2 text-ink-3")}>
            <Icon name={entry.tem ? entry.icone : "lock"} />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 font-extrabold">
              {entry.nome}
              {entry.titulo ? <Tag color="red">Título</Tag> : null}
            </p>
            <span className="block text-read text-ink-2">{entry.descricao}</span>
            {entry.tem ? null : (
              <span className="meter mt-1.5 block max-w-60">
                <i className="bg-amber" style={{ width: Math.round((entry.valor / entry.meta) * 100) + "%" }} />
              </span>
            )}
          </div>
          <span className="text-read font-bold text-ink-2 tnum">{entry.tem ? <Icon name="check" className="text-green" /> : fmt(entry.valor) + "/" + fmt(entry.meta)}</span>
        </div>
      ))}
    </div>
  );
}

/** No próprio perfil: todas as missões do dia e da semana, com o progresso. */
function Missions() {
  const me = useMe();
  const { data } = useQuery<{ missoes: MissionView[] }>(me?.jogo ? "/api/eu/missoes" : null);
  const list = data?.missoes ?? [];
  if (!list.length) return null;
  return (
    <Section title="Missões" aside={<span className="text-read font-semibold text-ink-3">{list.filter((mission) => mission.feita).length + " de " + list.length}</span>}>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {list.map((mission) => (
          <div key={mission.id} className={"box grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 " + (mission.feita ? "bg-bg-2/60" : "bg-raised")}>
            <div className="min-w-0">
              <p className="font-extrabold">{mission.texto}</p>
              <span className="block text-read text-ink-2">{mission.periodo === "dia" ? "Missão do dia" : "Missão da semana"}</span>
              {mission.feita ? null : (
                <span className="meter mt-1.5 block max-w-60">
                  <i className="bg-amber" style={{ width: Math.round((mission.valor / mission.meta) * 100) + "%" }} />
                </span>
              )}
            </div>
            <span className="text-read font-bold text-ink-2 tnum">{mission.feita ? <Icon name="check" className="text-green" /> : mission.valor + "/" + mission.meta}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}

/** O lugar das partes do perfil enquanto ele carrega. */
const ProfileLoading = () => (
  <Loading>
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <Skeleton variant="card" className="h-[330px] rounded-[var(--radius-win)]" />
      <Skeleton variant="card" className="h-[330px] rounded-[var(--radius-win)]" />
    </div>
    <Skeleton className="mt-9 mb-3.5 h-7 w-36 md:mt-12" />
    <CardGrid count={6} className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6" item="h-44" />
  </Loading>
);

/** No próprio perfil: o que é só seu (o mesmo do menu da foto) e, no celular, a Ajuda. */
function Yours() {
  const me = useMe();
  if (!me?.jogo) return <Skeleton variant="card" className="h-16" />;
  return (
    <nav aria-label="Você" className="grid grid-cols-2 gap-2 md:grid-cols-3">
      {[...yours(me.jogo), { to: "/tutorial", icon: "circle-help", title: "Ajuda", about: "Como jogar e os comandos" }].map(({ to, icon, title, about }) => (
        <Link key={to} to={to} className={"box lift flex min-h-16 min-w-0 items-center gap-3 bg-raised px-3 py-2 [&_.i]:shrink-0 [&_.i]:text-red " + (to === "/tutorial" ? "md:hidden" : "")}>
          <Icon name={icon} />
          <span className="min-w-0">
            <b className="block text-read font-extrabold max-[23rem]:text-label">{title}</b>
            <span className="block text-label text-ink-2">{about}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

/** O perfil: o Cartão de Treinador, onde ele está agora, a equipe, o placar e as conquistas. */
export default function Perfil({ name }: { name: string }) {
  const { data: p, error, status } = useQuery<Profile>("/api/perfil/" + encodeURIComponent(name));
  const { data: meta } = useQuery<MapMeta>("/api/mapa/meta");
  const now = useNow();
  useTitle(p ? p.nome : error ? "Perfil" : undefined);
  const back = (
    <p className="pt-5 md:pt-8">
      <Link to="/jogadores" className={navBox}>
        <Icon name="chevron-left" />
        <span>Jogadores</span>
      </Link>
    </p>
  );
  if (error)
    return (
      <Page>
        {back}
        <EmptyState
          title={status === 401 ? "Perfil dos jogadores" : "Perfil não encontrado"}
          action={
            status === 401 ? (
              <ButtonLink href="/entrar" variant="ink" icon="log-in">
                Entrar
              </ButtonLink>
            ) : (
              <ButtonLink href="/jogadores">Ver os jogadores</ButtonLink>
            )
          }
        >
          {error}
        </EmptyState>
      </Page>
    );
  if (!p)
    return (
      <Page>
        {back}
        <ProfileLoading />
      </Page>
    );
  const got = (p.conquistas ?? []).filter((entry) => entry.tem).length;
  return (
    <Page>
      {p.voce ? (
        <div className="pt-5 md:pt-8">
          <Yours />
        </div>
      ) : (
        back
      )}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card p={p} now={now} />
        <Now p={p} meta={meta} now={now} />
      </div>
      {p.voce ? <Missions /> : null}
      {p.equipe ? (
        <Section title="Equipe">
          <Team team={p.equipe} />
        </Section>
      ) : null}
      {p.placar ? (
        <Section
          title="Placar"
          aside={
            <Link to="/ranking" className="link">
              Ver o ranking <Icon name="arrow-right" />
            </Link>
          }
        >
          <Score s={p.placar} />
        </Section>
      ) : null}
      {p.conquistas ? (
        <Section title="Conquistas" aside={<span className="text-read font-semibold text-ink-3">{got + " de " + p.conquistas.length}</span>}>
          <Achievements list={p.conquistas} />
        </Section>
      ) : null}
    </Page>
  );
}

/** /perfil, o endereço sem nome: leva ao perfil de quem entrou (ou à entrada), como o servidor faz ao abrir direto. */
export function MyProfile() {
  const me = useMe();
  const to = !me ? undefined : !me.logado ? "/entrar?volta=%2Fperfil" : me.perfil ? "/perfil/" + encodeURIComponent(me.perfil) : undefined;
  useEffect(() => {
    if (to) navigate(to, { replace: true });
  }, [to]);
  if (me && !to) return <NoGame />;
  return (
    <Page>
      <ProfileLoading />
    </Page>
  );
}

/** Quem entrou mas ainda não começou o jogo. */
function NoGame() {
  useTitle("Perfil");
  const me = useMe();
  return (
    <Page>
      <EmptyState
        title="Você ainda não começou"
        action={
          <>
            <JoinServer convite={me?.convite} />
            <ButtonLink href="/tutorial" variant="red" icon="sparkles">
              Como jogar
            </ButtonLink>
          </>
        }
      >
        Use .cadastro num canal com o SlideDex e escolha o seu personagem. O perfil aparece aqui depois.
      </EmptyState>
    </Page>
  );
}
