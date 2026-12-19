import { memo, useEffect, useRef } from "react";
import { EmptyState } from "../components/EmptyState.js";
import { Spinner } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { PokemonSprite } from "../components/Sprites.js";
import { useGameEvents, useSightings, whenOf, type SightingView } from "../events.js";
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

/** A faixa do evento no canto do mapa: o de agora (o lugar do Surto fica marcado e o botão leva até ele) ou o próximo. */
function EventBanner() {
  const events = useGameEvents();
  const agora = events?.agora ?? null;
  const place = agora?.lugar?.mapa ?? null;
  useEffect(() => {
    setMapMarks("evento", agora && place ? [{ nome: agora.nome, emoji: agora.emoji, mapa: place, efeito: agora.efeito, tom: "evento", ...(agora.especie ? { especie: agora.especie.slug } : {}) }] : []);
    return () => setMapMarks("evento", []);
  }, [agora?.nome, agora?.emoji, agora?.efeito, agora?.especie?.slug, place]);
  const main = agora ?? events?.proximos[0];
  if (!main) return null;
  return (
    <div className="map-event" role="status" title={main.efeito}>
      <span className="art" aria-hidden="true">
        {main.especie ? <PokemonSprite slug={main.especie.slug} kind="icon" size={40} lazy={false} /> : main.emoji}
      </span>
      <span className="txt">
        <b>
          {agora ? <span className="live" /> : null}
          {agora ? main.nome + (main.lugar ? " em " + main.lugar.nome : "") : "Próximo: " + main.nome}
        </b>
        <small>{agora ? "Até " + clockAt(main.fim) : capital(whenOf(main.inicio)) + " até " + clockAt(main.fim)}</small>
        {agora ? <small className="more">{main.efeito}</small> : null}
      </span>
      {place ? (
        <button type="button" className="go" onClick={() => showPlaceOnMap(place)}>
          Ver
        </button>
      ) : null}
    </div>
  );
}

/** A faixa de uma aparição do servidor: o Pokémon, onde está, o HP que sobrou e o botão que leva até ele. */
function SightingBanner({ sighting }: { sighting: SightingView }) {
  const name = (sighting.shiny ? "✨ " : "") + sighting.nome;
  return (
    <div className="map-event sighting" role="status" title={"Vá até " + sighting.lugar + " no jogo e use o botão Enfrentar. Uma batalha por vez."}>
      <span className="art" aria-hidden="true">
        <PokemonSprite slug={sighting.slug} kind="icon" size={40} lazy={false} />
      </span>
      <span className="txt">
        <b>
          <span className="live" />
          {"🌟 " + name + " Nv. " + sighting.nivel + " em " + sighting.lugar}
        </b>
        <span className="hpbar" aria-label={"HP " + sighting.hp + "%"}>
          <span style={{ width: sighting.hp + "%" }} className={sighting.hp <= 20 ? "low" : sighting.hp <= 50 ? "mid" : ""} />
        </span>
        <small>{"HP " + sighting.hp + "% · até " + clockAt(sighting.fim) + (sighting.batalhando ? " · alguém está batalhando com ele" : "")}</small>
      </span>
      <button type="button" className="go" onClick={() => showPlaceOnMap(sighting.mapa)}>
        Ver
      </button>
    </div>
  );
}

/** As faixas do canto: as aparições dos seus servidores e o evento de agora (ou o próximo). */
function Banners() {
  const sightings = useSightings();
  const key = sightings.map((sighting) => sighting.id + ":" + sighting.hp).join(",");
  useEffect(() => {
    setMapMarks(
      "aparicao",
      sightings.map((sighting) => ({ nome: (sighting.shiny ? "✨ " : "") + sighting.nome + " Nv. " + sighting.nivel, emoji: "🌟", mapa: sighting.mapa, efeito: "Aparição do servidor: HP " + sighting.hp + "%, até " + clockAt(sighting.fim) + ". Venha até aqui no jogo e use o botão Enfrentar.", tom: "aparicao", especie: sighting.slug, hp: sighting.hp })),
    );
    return () => setMapMarks("aparicao", []);
  }, [key]);
  return (
    <div className="map-events">
      {sightings.map((sighting) => (
        <SightingBanner key={sighting.id} sighting={sighting} />
      ))}
      <EventBanner />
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
      <Banners />
    </div>
  );
}
