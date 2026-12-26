import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EmptyState } from "../components/EmptyState.js";
import { AccountMenu } from "../components/Header.js";
import { openSearch } from "../components/Search.js";
import { Spinner } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { EmojiText } from "../components/Emoji.js";
import { PokemonSprite } from "../components/Sprites.js";
import { useGameEvents, useSightings, whenOf, type SightingView } from "../events.js";
import { store } from "../dom.js";
import { capital, clockAt } from "../format.js";
import { useTitle } from "../hooks/usePage.js";
import { useMe } from "../hooks/useMe.js";
import { useOnline } from "../hooks/useLive.js";
import { useMobile } from "../hooks/useMediaQuery.js";
import { useTheme } from "../hooks/useTheme.js";
import { Link, useLocation } from "../router.js";
import { useQuery } from "../hooks/useQuery.js";
import { setMapMarks, showPlaceOnMap, startMap } from "../map/index.js";
import { arrive, MAP_URL, type Arrival } from "../map/arrival.js";
import { CARD_OPENED, NOW_OPENED } from "../map/corner.js";

const LAYERS: [string, string, string][] = [
  ["players", "users", "Jogadores"],
  ["person", "user-round", "Pessoas"],
  ["sign", "signpost", "Placas"],
  ["door", "door-open", "Portas"],
  ["item", "circle-dot", "Itens"],
  ["eventos", "sparkles", "Aparições e Surto"],
  ["missoes", "scroll-text", "Missões"],
];

/** GET /api/eu/missoes: as missões de agora e onde dá para cumprir cada uma. */
export interface MissionView {
  id: string;
  periodo: "dia" | "semana";
  texto: string;
  valor: number;
  meta: number;
  feita: boolean;
  onde?: "lugares" | "surto" | "aparicoes";
  lugares?: { mapa: string; nome: string }[];
  total?: number;
  especie?: string;
  tipo?: string;
}

/** As missões de quem joga (de 30 em 30 segundos: o bot manda o progresso quando ele muda). */
function useMissions(): MissionView[] {
  const me = useMe();
  const { data, reload } = useQuery<{ missoes: MissionView[] }>(me?.jogo ? "/api/eu/missoes" : null);
  useEffect(() => {
    if (!me?.jogo) return;
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [me?.jogo, reload]);
  return data?.missoes ?? [];
}

/**
 * No celular o mapa ocupa a tela toda (sem a faixa de cima e sem as abas de baixo): o menu da barra do mapa leva às
 * outras telas, à busca, ao tema e mostra quem está online.
 */
function MapMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const { theme, toggle } = useTheme();
  const { count, ready } = useOnline();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const item = "map-menu-item";
  return (
    <div ref={box} className="map-menu">
      <button type="button" className="map-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label="Menu do SlideDex" onClick={() => setOpen(!open)}>
        <span aria-hidden="true" className="ball" style={{ ["--s" as string]: "24px" }} />
      </button>
      {open ? (
        <div role="menu" className="win-pop map-menu-pop">
          <Link role="menuitem" to="/" className={item}>
            <Icon name="house" />
            Início
          </Link>
          <Link role="menuitem" to="/jogadores" className={item}>
            <Icon name="users" />
            Jogadores
          </Link>
          <Link role="menuitem" to="/pokedex" className={item}>
            <Icon name="book-open" />
            Pokédex
          </Link>
          <Link role="menuitem" to="/perfil" className={item}>
            <Icon name="user-round" />
            Você
          </Link>
          <Link role="menuitem" to="/tutorial" className={item}>
            <Icon name="circle-help" />
            Ajuda
          </Link>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              openSearch();
            }}
          >
            <Icon name="search" />
            Buscar no site
          </button>
          <button type="button" role="menuitem" className={item} onClick={toggle} aria-pressed={theme === "dark"}>
            <Icon name={theme === "dark" ? "sun" : "moon"} />
            {theme === "dark" ? "Modo claro" : "Modo escuro"}
          </button>
          {ready ? (
            <p className="map-menu-online">
              <span className="pulse" />
              {!count ? "Ninguém jogando agora" : count === 1 ? "1 pessoa jogando agora" : count + " pessoas jogando agora"}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A moldura do mapa em tela cheia. Quem desenha e mexe nela é o motor imperativo (client/map/index.ts), pelos ids: o
 * React monta uma vez e não toca mais (memo, sem estado), e ao sair da tela o motor para tudo.
 */
const Frame = memo(function Frame({ data, jogo }: { data: unknown; jogo: unknown }) {
  useLayoutEffect(() => startMap(data, jogo), [data, jogo]);
  return (
    <div className="mapx" id="mapx">
      <div className="viewport" id="viewport">
        <div className="stage" id="stage">
          <div className="map-tiles" id="tiles" />
          <img id="map-img" alt="" draggable="false" />
        </div>
      </div>
      <div className="map-loading" id="map-loading" hidden role="status">
        <span className="spinner" style={{ ["--s" as string]: "40px" }} aria-hidden="true" />
        <span className="sr-only">Carregando o mapa</span>
      </div>
      <div className="map-status" id="map-status" hidden />
      <div className="mtop">
        <MapMenu />
        <button type="button" className="pill" id="back" hidden>
          <Icon name="arrow-left" />
          <span id="back-label">Voltar</span>
        </button>
        <div className="picker" id="picker">
          <button type="button" className="pill" id="jump" aria-haspopup="listbox" aria-expanded="false" aria-controls="jump-pop">
            <Icon name="map-pin" />
            <span id="jump-label">Ir para…</span>
            <Icon name="search" />
          </button>
          <div className="pick-pop" id="jump-pop" hidden>
            <label className="input pick-search">
              <Icon name="search" />
              <input type="search" id="jump-q" placeholder="Buscar um lugar" autoComplete="off" aria-label="Buscar lugar" />
            </label>
            <div className="pick-list" id="jump-list" role="listbox" aria-label="Lugares" />
          </div>
        </div>
        <div className="mtop-me">
          <AccountMenu />
        </div>
      </div>
      <div className="follow-slot" id="follow-slot" />
      <div className="map-tip" id="map-tip" role="status" hidden>
        <Icon name="footprints" />
        <span id="map-tip-text" />
        <button type="button" id="map-tip-x" aria-label="Fechar a dica">
          <Icon name="x" />
        </button>
      </div>
      <button type="button" className="pill panel-toggle" id="panel-open" hidden aria-controls="panel-wrap" aria-expanded="false" data-tip="Mostrar o painel">
        <Icon name="users" />
        <span>Jogadores</span>
        <span className="panel-n" id="panel-open-n">
          0
        </span>
        <Icon name="panel-right-open" />
      </button>
      <aside className="panel" id="panel-wrap" aria-label="Jogadores e lugares">
        <button type="button" className="sheet-handle" id="sheet-handle" aria-label="Abrir ou fechar o painel" />
        <div className="sheet-top" id="sheet-top" />
        <div className="panel-h">
          <div className="seg" role="tablist">
            <button type="button" role="tab" data-ptab="voce" aria-selected="false">
              Você
            </button>
            <button type="button" role="tab" data-ptab="lugar" aria-selected="false">
              Lugar
            </button>
            <button type="button" role="tab" data-ptab="jogadores" aria-selected="true">
              Online
            </button>
          </div>
          <button type="button" className="icon-btn panel-hide" id="panel-x" aria-label="Recolher o painel" aria-controls="panel-wrap" aria-expanded="true" data-tip="Recolher">
            <Icon name="panel-right-close" />
          </button>
        </div>
        <div className="panel-b" id="panel-players" role="tabpanel" />
        <div className="panel-b panel-place" id="panel" role="tabpanel" hidden />
      </aside>
      <div className="mtools">
        <div className="cond" id="cond" role="status" hidden />
        <div className="layers" id="layers" hidden>
          {LAYERS.map(([kind, icon, label]) => (
            <label key={kind} className="layer-opt">
              <input type="checkbox" data-kind={kind} defaultChecked />
              <span className={"layer-ic " + kind}>
                <Icon name={icon} />
              </span>
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div className="mtool-grp">
          <button type="button" className="mtool" id="zoom-in" aria-label="Aproximar" data-tip="Aproximar">
            <Icon name="plus" />
          </button>
          <button type="button" className="mtool" id="zoom-out" aria-label="Afastar" data-tip="Afastar">
            <Icon name="minus" />
          </button>
        </div>
        <div className="mtool-grp">
          <button type="button" className="mtool" id="find-me" aria-label="Ir até você" data-tip="Ir até você" hidden>
            <Icon name="locate-fixed" />
            <span className="mtool-label">Você</span>
          </button>
          <button type="button" className="mtool" id="cond-toggle" aria-label="Como está a equipe" data-tip="Como está a equipe" aria-expanded="false" aria-controls="cond" hidden>
            <Icon name="heart-pulse" />
            <span className="mtool-label">Equipe</span>
          </button>
          <button type="button" className="mtool" id="layers-toggle" aria-label="O que mostrar no mapa" data-tip="O que mostrar no mapa" aria-expanded="false" aria-controls="layers">
            <Icon name="layers" />
            <span className="mtool-label">Mostrar</span>
          </button>
        </div>
      </div>
    </div>
  );
});

/** Uma linha do "Agora no mapa": a arte, o nome, o detalhe e o botão que leva até o lugar. */
function NowRow({ art, title, name, place, children, onGo, className = "" }: { art: ReactNode; title: string; name: string; place?: string; children: ReactNode; onGo?: () => void; className?: string }) {
  return (
    <div className={"now-row " + className} data-tip={title}>
      <span className="art" aria-hidden="true">
        {art}
      </span>
      <span className="txt">
        <b>
          <EmojiText text={name} />
          {place ? <small>{" · " + place}</small> : null}
        </b>
        <span className="sub">{children}</span>
      </span>
      {onGo ? (
        <button type="button" className="go" onClick={onGo} aria-label={"Ver " + (place ?? name) + " no mapa"} data-tip="Ver no mapa">
          <Icon name="map-pin" />
        </button>
      ) : null}
    </div>
  );
}

function MissionBar({ value, goal }: { value: number; goal: number }) {
  return (
    <span className="hpbar mission" aria-label={value + " de " + goal}>
      <span style={{ width: Math.round((100 * value) / Math.max(1, goal)) + "%" }} />
    </span>
  );
}

function HpBar({ hp }: { hp: number }) {
  return (
    <span className="hpbar" aria-label={"HP " + hp + "%"}>
      <span style={{ width: hp + "%" }} className={hp <= 20 ? "low" : hp <= 50 ? "mid" : ""} />
    </span>
  );
}

/** O que a raid é e como entrar (a dica da linha e do lugar marcado no mapa). */
function raidText(raid: SightingView): string {
  const when = (raid.inicio ?? 0) > Date.now() ? "começa às " + clockAt(raid.inicio!) : "HP " + raid.hp + "%, até " + clockAt(raid.fim) + (raid.treinadores ? ", com " + raid.treinadores + (raid.treinadores === 1 ? " treinador" : " treinadores") + " na batalha" : "");
  return "Raid do servidor: " + when + ". Vá até " + raid.lugar + " no jogo e use o botão Entrar na raid. Todo mundo batalha ao mesmo tempo. Só dá EXP.";
}

/**
 * O cartão "Agora no mapa", no canto: as raids e as aparições dos seus servidores e o evento de agora (ou o próximo). Com mais de
 * uma coisa, fica recolhido numa linha (o resumo) e abre a lista por cima, com rolagem, sem cobrir o mapa todo.
 */
function NowCard() {
  const sightings = useSightings();
  const events = useGameEvents();
  const allMissions = useMissions();
  const [turn, setTurn] = useState<Record<string, number>>({});
  // no celular a lista começa recolhida: aberta, ela cobre quase todo o mapa
  const [open, setOpen] = useState(() => store.get("mapa-agora") === "1" && !window.matchMedia("(max-width:767px)").matches);
  const agora = events?.agora ?? null;
  const place = agora?.lugar?.mapa ?? null;
  // as raids vêm na mesma lista, mas não contam para a missão das aparições
  const wild = sightings.filter((sighting) => !sighting.raid);
  const raids = sightings.length - wild.length;
  const key = sightings.map((sighting) => sighting.id + ":" + sighting.hp + ":" + (sighting.treinadores ?? "")).join(",");
  useEffect(() => {
    setMapMarks("evento", agora && place ? [{ nome: agora.nome, emoji: agora.emoji, mapa: place, efeito: agora.efeito, tom: "evento", ...(agora.especie ? { especie: agora.especie.slug } : {}) }] : []);
    return () => setMapMarks("evento", []);
  }, [agora?.nome, agora?.emoji, agora?.efeito, agora?.especie?.slug, place]);
  useEffect(() => {
    setMapMarks(
      "aparicao",
      sightings.map((sighting) => ({ nome: (sighting.raid ? "Raid: " : "") + (sighting.shiny ? "✨ " : "") + sighting.nome + " Nv. " + sighting.nivel, emoji: sighting.raid ? "🔥" : "🌟", mapa: sighting.mapa, efeito: sighting.raid ? raidText(sighting) : "Aparição do servidor: HP " + sighting.hp + "%, até " + clockAt(sighting.fim) + ". Venha até aqui no jogo e use o botão Enfrentar.", tom: "aparicao", especie: sighting.slug, hp: sighting.hp })),
    );
    return () => setMapMarks("aparicao", []);
  }, [key]);
  // só as missões que o mapa ajuda a cumprir, e que ainda não foram cumpridas: com lugares, o Surto de agora ou as aparições
  const surto = agora?.tipo === "surto" && place ? place : null;
  const missions = allMissions.filter((mission) => !mission.feita && ((mission.onde === "lugares" && mission.lugares?.length) || (mission.onde === "surto" && surto) || (mission.onde === "aparicoes" && wild.length)));
  const missionKey = missions.map((mission) => mission.id + ":" + (mission.lugares?.length ?? 0)).join(",");
  useEffect(() => {
    setMapMarks(
      "missao",
      missions.flatMap((mission) => (mission.onde === "lugares" ? (mission.lugares ?? []).map((spot) => ({ nome: mission.texto, emoji: "📋", mapa: spot.mapa, efeito: "Missão " + (mission.periodo === "dia" ? "do dia" : "da semana") + ": " + mission.texto + ".", tom: "missao" as const })) : [])),
    );
    return () => setMapMarks("missao", []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missionKey]);
  // o cartão de um jogador abriu no mesmo canto: a lista recolhe (sem mudar o que ficou guardado)
  useEffect(() => {
    const collapse = () => setOpen(false);
    window.addEventListener(CARD_OPENED, collapse);
    return () => window.removeEventListener(CARD_OPENED, collapse);
  }, []);
  const event = agora ?? events?.proximos[0];
  // no celular, ir até o lugar recolhe a lista para o mapa aparecer (sem mudar o que ficou guardado)
  const go = (map: string) => {
    if (window.matchMedia("(max-width:767px)").matches) setOpen(false);
    showPlaceOnMap(map);
  };
  /** Cada clique leva ao próximo lugar da missão (os já visitados primeiro). */
  const goMission = (mission: MissionView) => {
    const spots = mission.onde === "surto" && surto ? [surto] : mission.onde === "aparicoes" ? wild.map((sighting) => sighting.mapa) : (mission.lugares ?? []).map((spot) => spot.mapa);
    if (!spots.length) return;
    const index = (turn[mission.id] ?? 0) % spots.length;
    setTurn({ ...turn, [mission.id]: index + 1 });
    go(spots[index]!);
  };
  const missionRows: ReactNode[] = missions.map((mission) => {
    const spots = mission.onde === "lugares" ? (mission.lugares ?? []) : [];
    const next = spots.length ? spots[(turn[mission.id] ?? 0) % spots.length] : undefined;
    const total = mission.total ?? spots.length;
    const where =
      mission.onde === "surto"
        ? (agora?.lugar?.nome ?? "Surto")
        : mission.onde === "aparicoes"
          ? wild.length === 1
            ? wild[0]!.lugar
            : wild.length + " lugares"
          : spots[0]!.nome + (total > 1 ? " e mais " + (total - 1) : "");
    return (
      <NowRow
        key={"m-" + mission.id}
        art={mission.especie ? <PokemonSprite slug={mission.especie} kind="icon" size={32} lazy={false} /> : <Icon name="scroll-text" />}
        title={
          "Missão " +
          (mission.periodo === "dia" ? "do dia" : "da semana") +
          ". " +
          (spots.length > 1 ? "O botão vai de um lugar para o outro, do mais perto de você para o mais longe" + (total > spots.length ? " (o mapa marca os " + spots.length + " mais perto, de " + total + ")" : "") + (next ? "; o próximo é " + next.nome : "") + "." : "")
        }
        className="ms"
        name={mission.texto}
        place={where}
        onGo={() => goMission(mission)}
      >
        <MissionBar value={mission.valor} goal={mission.meta} />
        {mission.valor + "/" + mission.meta + " · missão " + (mission.periodo === "dia" ? "do dia" : "da semana")}
      </NowRow>
    );
  });
  const rows: ReactNode[] = sightings.map((sighting) => (
    <NowRow
      key={sighting.id}
      art={<PokemonSprite slug={sighting.slug} kind="icon" size={32} lazy={false} />}
      title={sighting.raid ? raidText(sighting) : "Aparição do servidor. Vá até " + sighting.lugar + " no jogo e use o botão Enfrentar. Uma batalha por vez." + (sighting.batalhando ? " Agora alguém está batalhando com ele." : "")}
      name={(sighting.raid ? "Raid: " : "") + (sighting.shiny ? "✨ " : "") + sighting.nome + " Nv. " + sighting.nivel}
      place={sighting.lugar}
      onGo={() => go(sighting.mapa)}
    >
      <HpBar hp={sighting.hp} />
      <EmojiText text={(sighting.raid && (sighting.inicio ?? 0) > Date.now() ? "Começa às " + clockAt(sighting.inicio!) : sighting.hp + "% · até " + clockAt(sighting.fim)) + (sighting.batalhando ? " · ⚔️" : sighting.treinadores ? " · ⚔️ " + sighting.treinadores : "")} />
    </NowRow>
  ));
  if (event)
    rows.push(
      <NowRow
        key="evento"
        art={event.especie ? <PokemonSprite slug={event.especie.slug} kind="icon" size={32} lazy={false} /> : <EmojiText text={event.emoji} />}
        title={event.efeito}
        name={agora ? event.nome : "Próximo: " + event.nome}
        place={event.lugar?.nome}
        onGo={agora && place ? () => go(place) : undefined}
      >
        {agora ? "Até " + clockAt(event.fim) : capital(whenOf(event.inicio)) + " até " + clockAt(event.fim)}
      </NowRow>,
    );
  if (missionRows.length && rows.length)
    rows.push(
      <p key="m-sec" className="now-sec">
        Suas missões
      </p>,
    );
  rows.push(...missionRows);
  if (!rows.length) return null;
  if (rows.length === 1) return <div className="map-now single">{rows}</div>;
  const toggle = () => {
    store.set("mapa-agora", open ? null : "1");
    if (!open) window.dispatchEvent(new CustomEvent(NOW_OPENED));
    setOpen(!open);
  };
  const summary = [raids ? (raids === 1 ? "1 raid" : raids + " raids") : "", wild.length ? (wild.length === 1 ? "1 aparição" : wild.length + " aparições") : "", agora ? agora.nome : event ? "Próximo: " + event.nome : "", missions.length ? (missions.length === 1 ? "1 missão" : missions.length + " missões") : ""].filter(Boolean).join(" · ");
  const extra = sightings.length < 3 && event ? (event.especie ? <PokemonSprite slug={event.especie.slug} kind="icon" size={32} lazy={false} /> : <span className="emo"><EmojiText text={event.emoji} /></span>) : null;
  return (
    <div className={"map-now" + (open ? " open" : "")}>
      {open ? (
        <div className="now-list" id="now-list">
          {rows}
        </div>
      ) : null}
      <button type="button" className="now-head" onClick={toggle} aria-expanded={open} aria-controls="now-list">
        <span className="now-icons" aria-hidden="true">
          {sightings.slice(0, 3).map((sighting) => (
            <PokemonSprite key={sighting.id} slug={sighting.slug} kind="icon" size={32} lazy={false} />
          ))}
          {extra}
        </span>
        <span className="txt">
          <b>
            {agora || sightings.length ? <span className="live" /> : null}
            Agora no mapa
          </b>
          <small>{summary}</small>
        </span>
        <Icon name={open ? "chevron-down" : "chevron-up"} />
      </button>
    </div>
  );
}

/** No celular o "Agora no mapa" fica no topo da gaveta (o resumo numa linha); no computador, no canto do mapa. */
function NowSlot() {
  const mobile = useMobile();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setSlot(document.getElementById("sheet-top")), []);
  return mobile && slot ? createPortal(<NowCard />, slot) : <NowCard />;
}

/** O mapa em tela cheia: os blocos de Kanto, quem está jogando, os lugares e a viagem pelo site. */
export default function Mapa() {
  useTitle("Mapa");
  const { data, error, reload } = useQuery<unknown>(MAP_URL);
  // o mapa nasce uma vez com os dados que vieram primeiro (conferir de novo por trás não pode recomeçar o mapa)
  const kept = useRef<unknown>(undefined);
  if (data && !kept.current) kept.current = data;
  const [arrival, setArrival] = useState<Arrival | null>(null);
  useEffect(() => {
    let on = true;
    void arrive().then((reply) => on && setArrival(reply));
    return () => {
      on = false;
    };
  }, []);
  if (error && !kept.current)
    return (
      <EmptyState title="Não deu para abrir o mapa" action={<button type="button" className="btn btn-ghost" onClick={() => void reload()}>Tentar de novo</button>}>
        {error}
      </EmptyState>
    );
  if (!kept.current || !arrival)
    return (
      <div className="grid h-full place-items-center bg-grass">
        <Spinner size={40} label="Abrindo o mapa" />
      </div>
    );
  return (
    <div className="relative h-full">
      <Frame data={kept.current} jogo={arrival.jogo} />
      <NowSlot />
    </div>
  );
}
