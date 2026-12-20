import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { EmptyState } from "../components/EmptyState.js";
import { Spinner } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { PokemonSprite } from "../components/Sprites.js";
import { useGameEvents, useSightings, whenOf } from "../events.js";
import { store } from "../dom.js";
import { capital, clockAt } from "../format.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { setMapMarks, showPlaceOnMap, startMap } from "../map/index.js";

const LAYERS: [string, string, string][] = [
  ["players", "users", "Jogadores"],
  ["person", "user-round", "Pessoas"],
  ["sign", "signpost", "Placas"],
  ["door", "door-open", "Portas"],
  ["item", "circle-dot", "Itens"],
  ["eventos", "sparkles", "Aparições e Surto"],
];

/**
 * A moldura do mapa em tela cheia. Quem desenha e mexe nela é o motor imperativo (client/map/index.ts), pelos ids: o
 * React monta uma vez e não toca mais (memo, sem estado), e ao sair da tela o motor para tudo.
 */
const Frame = memo(function Frame({ data }: { data: unknown }) {
  useEffect(() => startMap(structuredClone(data)), [data]);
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
        <button type="button" className="pill" id="back" hidden>
          <Icon name="arrow-left" />
          <span id="back-label">Voltar</span>
        </button>
        <div className="picker" id="picker">
          <button type="button" className="pill" id="jump" aria-haspopup="listbox" aria-expanded="false" aria-controls="jump-pop">
            <Icon name="map-pin" />
            <span id="jump-label">Ir para…</span>
            <Icon name="chevrons-up-down" />
          </button>
          <div className="pick-pop" id="jump-pop" hidden>
            <label className="input pick-search">
              <Icon name="search" />
              <input type="search" id="jump-q" placeholder="Buscar cidade, rota ou lugar" autoComplete="off" aria-label="Buscar lugar" />
            </label>
            <div className="pick-list" id="jump-list" role="listbox" aria-label="Lugares" />
          </div>
        </div>
      </div>
      <div className="follow-slot" id="follow-slot" />
      <button type="button" className="pill panel-toggle" id="panel-open" hidden aria-controls="panel-wrap" aria-expanded="false" title="Mostrar o painel">
        <Icon name="users" />
        <span>Jogadores</span>
        <span className="panel-n" id="panel-open-n">
          0
        </span>
        <Icon name="panel-right-open" />
      </button>
      <aside className="panel" id="panel-wrap" aria-label="Jogadores e lugares">
        <button type="button" className="sheet-handle" id="sheet-handle" aria-label="Abrir ou fechar o painel" />
        <div className="panel-h">
          <div className="seg" role="tablist">
            <button type="button" role="tab" data-ptab="jogadores" aria-selected="true">
              Jogadores
            </button>
            <button type="button" role="tab" data-ptab="lugar" aria-selected="false">
              Lugar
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
        <div className="layers" id="layers" hidden>
          {LAYERS.map(([kind, icon, label]) => (
            <label key={kind} className="layer-opt">
              <input type="checkbox" data-kind={kind} defaultChecked />
              <Icon name={icon} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div className="mtool-grp">
          <button type="button" className="mtool" id="zoom-in" aria-label="Aproximar" title="Aproximar">
            <Icon name="plus" />
          </button>
          <button type="button" className="mtool" id="zoom-out" aria-label="Afastar" title="Afastar">
            <Icon name="minus" />
          </button>
        </div>
        <div className="mtool-grp">
          <button type="button" className="mtool" id="find-me" aria-label="Ir até você" title="Ir até você" hidden>
            <Icon name="locate-fixed" />
          </button>
          <button type="button" className="mtool" id="layers-toggle" aria-label="Camadas" title="Camadas" aria-expanded="false" aria-controls="layers">
            <Icon name="layers" />
          </button>
          <button type="button" className="mtool" id="refresh" aria-label="Atualizar o mapa" title="Atualizar o mapa">
            <Icon name="refresh-cw" />
          </button>
        </div>
      </div>
    </div>
  );
});

/** Uma linha do "Agora no mapa": a arte, o nome, o detalhe e o botão que leva até o lugar. */
function NowRow({ art, title, name, place, children, onGo }: { art: ReactNode; title: string; name: string; place?: string; children: ReactNode; onGo?: () => void }) {
  return (
    <div className="now-row" title={title}>
      <span className="art" aria-hidden="true">
        {art}
      </span>
      <span className="txt">
        <b>
          {name}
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

function HpBar({ hp }: { hp: number }) {
  return (
    <span className="hpbar" aria-label={"HP " + hp + "%"}>
      <span style={{ width: hp + "%" }} className={hp <= 20 ? "low" : hp <= 50 ? "mid" : ""} />
    </span>
  );
}

/**
 * O cartão "Agora no mapa", no canto: as aparições dos seus servidores e o evento de agora (ou o próximo). Com mais de
 * uma coisa, fica recolhido numa linha (o resumo) e abre a lista por cima, com rolagem, sem cobrir o mapa todo.
 */
function NowCard() {
  const sightings = useSightings();
  const events = useGameEvents();
  const [open, setOpen] = useState(() => store.get("mapa-agora") === "1");
  const agora = events?.agora ?? null;
  const place = agora?.lugar?.mapa ?? null;
  const key = sightings.map((sighting) => sighting.id + ":" + sighting.hp).join(",");
  useEffect(() => {
    setMapMarks("evento", agora && place ? [{ nome: agora.nome, emoji: agora.emoji, mapa: place, efeito: agora.efeito, tom: "evento", ...(agora.especie ? { especie: agora.especie.slug } : {}) }] : []);
    return () => setMapMarks("evento", []);
  }, [agora?.nome, agora?.emoji, agora?.efeito, agora?.especie?.slug, place]);
  useEffect(() => {
    setMapMarks(
      "aparicao",
      sightings.map((sighting) => ({ nome: (sighting.shiny ? "✨ " : "") + sighting.nome + " Nv. " + sighting.nivel, emoji: "🌟", mapa: sighting.mapa, efeito: "Aparição do servidor: HP " + sighting.hp + "%, até " + clockAt(sighting.fim) + ". Venha até aqui no jogo e use o botão Enfrentar.", tom: "aparicao", especie: sighting.slug, hp: sighting.hp })),
    );
    return () => setMapMarks("aparicao", []);
  }, [key]);
  const event = agora ?? events?.proximos[0];
  // no celular, ir até o lugar recolhe a lista para o mapa aparecer (sem mudar o que ficou guardado)
  const go = (map: string) => {
    if (window.matchMedia("(max-width:767px)").matches) setOpen(false);
    showPlaceOnMap(map);
  };
  const rows: ReactNode[] = sightings.map((sighting) => (
    <NowRow
      key={sighting.id}
      art={<PokemonSprite slug={sighting.slug} kind="icon" size={32} lazy={false} />}
      title={"Aparição do servidor. Vá até " + sighting.lugar + " no jogo e use o botão Enfrentar. Uma batalha por vez." + (sighting.batalhando ? " Agora alguém está batalhando com ele." : "")}
      name={(sighting.shiny ? "✨ " : "") + sighting.nome + " Nv. " + sighting.nivel}
      place={sighting.lugar}
      onGo={() => go(sighting.mapa)}
    >
      <HpBar hp={sighting.hp} />
      {sighting.hp + "% · até " + clockAt(sighting.fim) + (sighting.batalhando ? " · ⚔️" : "")}
    </NowRow>
  ));
  if (event)
    rows.push(
      <NowRow
        key="evento"
        art={event.especie ? <PokemonSprite slug={event.especie.slug} kind="icon" size={32} lazy={false} /> : event.emoji}
        title={event.efeito}
        name={agora ? event.nome : "Próximo: " + event.nome}
        place={event.lugar?.nome}
        onGo={agora && place ? () => go(place) : undefined}
      >
        {agora ? "Até " + clockAt(event.fim) : capital(whenOf(event.inicio)) + " até " + clockAt(event.fim)}
      </NowRow>,
    );
  if (!rows.length) return null;
  if (rows.length === 1) return <div className="map-now single">{rows}</div>;
  const toggle = () => {
    store.set("mapa-agora", open ? null : "1");
    setOpen(!open);
  };
  const summary = [sightings.length ? (sightings.length === 1 ? "1 aparição" : sightings.length + " aparições") : "", agora ? agora.nome : event ? "Próximo: " + event.nome : ""].filter(Boolean).join(" · ");
  const extra = sightings.length < 3 && event ? (event.especie ? <PokemonSprite slug={event.especie.slug} kind="icon" size={32} lazy={false} /> : <span className="emo">{event.emoji}</span>) : null;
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

/** O mapa em tela cheia: os blocos de Kanto, quem está jogando, os lugares e a viagem pelo site. */
export default function Mapa() {
  useTitle("Mapa");
  const { data, error, reload } = useQuery<unknown>("/api/mapa");
  // o mapa nasce uma vez com os dados que vieram primeiro (conferir de novo por trás não pode recomeçar o mapa)
  const kept = useRef<unknown>(undefined);
  if (data && !kept.current) kept.current = data;
  if (error && !kept.current)
    return (
      <EmptyState title="Não deu para abrir o mapa" action={<button type="button" className="btn btn-ghost" onClick={() => void reload()}>Tentar de novo</button>}>
        {error}
      </EmptyState>
    );
  if (!kept.current)
    return (
      <div className="grid h-full place-items-center bg-grass">
        <Spinner size={40} label="Abrindo o mapa" />
      </div>
    );
  return (
    <div className="relative h-full">
      <Frame data={kept.current} />
      <NowCard />
    </div>
  );
}
