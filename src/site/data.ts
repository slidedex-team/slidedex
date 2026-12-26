import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { paths } from "../shared/paths.js";
import { loadTrainerCatalog } from "../domain/trainers/index.js";
import type { EditionId } from "../domain/games.js";
import { mapLabel } from "../modules/campaign/world.js";
import { regionWildPool } from "../modules/chat/pool.js";
import { weekKey } from "../modules/chat/rules.js";
import { featuredSpecies } from "../modules/missions/rules.js";
import { EVENT_INFO, eventAt, eventEffect, outbreakFor, OUTBREAKS, upcomingEvents, type EventKind, type GameEvent, type Outbreak } from "../modules/events/rules.js";
import type { FeedRecord } from "./feed.js";
import { itemsList, movesList, pokedexList } from "./catalogData.js";
import type { SiteContext } from "./context.js";
import { textReply } from "./http.js";
import { HOME_TOWN, type MapSet, type MapView } from "./map.js";
import { START_VERSION } from "./status.js";
import { npcList } from "./npcData.js";
import { buildNpcs, type Npc } from "./npcs.js";

/** As pessoas do mapa: a lista, a de cada endereço e o JSON da página NPCs. */
interface NpcIndex {
  list: Npc[];
  bySlug: Map<string, Npc>;
  json: ReturnType<typeof npcList>;
}

/**
 * Os dados do site que são iguais para todo mundo, montados uma vez (na primeira vez que alguém pede): as listas da
 * central de consulta, as pessoas do mapa, o mapa para o navegador e o Pokémon da semana. As rotas de página (a casca
 * com os dados dentro) e as da API usam os mesmos.
 */
export function createSiteData(ctx: SiteContext, shared: { npcIndex?: () => Promise<NpcIndex> } = {}) {
  const { catalog, maps } = ctx;
  const views = maps.views;
  const once = <T>(build: () => T) => {
    let value: T | undefined;
    return () => (value ??= build());
  };

  /** O Pokémon da semana (o mesmo do bot: o mais comum dos selvagens do chat, sorteado pela semana). */
  const featured = () => {
    const pool = regionWildPool(catalog.data);
    const species = pool.length ? catalog.data.species(featuredSpecies(weekKey(Date.now()), pool)) : undefined;
    return species ? { slug: species.name, nome: species.displayName } : null;
  };

  /** O evento para o navegador: o nome, o que faz (texto simples), até quando e, no Surto, a espécie e o lugar. */
  const eventView = (edition: EditionId | undefined, kind: EventKind, start: number, end: number, scheduled?: Outbreak, from?: { especie?: number; lugar?: string }) => {
    const speciesOf = (constant: string) => catalog.data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"));
    // o Surto começado pelo dono chega só com a espécie e o lugar: é um dos da lista, com a espécie de cada versão
    const known = scheduled ?? OUTBREAKS.find((entry) => from?.especie !== undefined && speciesOf(entry.species)?.dex === from.especie && mapLabel(entry.map) === from.lugar);
    // quem já escolheu a versão vê o Pokémon da sua; sem versão, os dois
    const outbreak = known && outbreakFor(known, edition);
    const versions = known && Object.fromEntries(Object.entries(known.versions ?? {}).map(([id, constant]) => [id, speciesOf(constant)?.displayName ?? constant]));
    const others = edition ? [] : Object.values(versions ?? {});
    const species = outbreak ? speciesOf(outbreak.species) : from?.especie ? catalog.data.species(from.especie) : undefined;
    const place = outbreak ? mapLabel(outbreak.map) : from?.lugar;
    const event = { id: "", kind, start, end, ...(outbreak ? { outbreak } : {}) } as GameEvent;
    const effect = kind === "surto" && !outbreak ? "Metade dos Pokémon do mato de " + (place ?? "") + " são " + (species?.displayName ?? "") + "." : eventEffect(event, { species: species?.displayName ?? "", place: place ?? "", ...(edition || !versions ? {} : { versions }) });
    return {
      tipo: kind,
      nome: EVENT_INFO[kind].name + (kind === "surto" && species ? " de " + [species.displayName, ...others].join(" ou ") : ""),
      emoji: EVENT_INFO[kind].emoji,
      efeito: effect.replace(/\*\*/g, ""),
      inicio: start,
      fim: end,
      ...(kind === "surto" && species ? { especie: { slug: species.name, nome: species.displayName } } : {}),
      ...(kind === "surto" && place ? { lugar: { nome: place, mapa: outbreak?.map ?? placeIds().get(place) ?? null } } : {}),
    };
  };
  /**
   * O evento de agora e os próximos da agenda. O de agora vem do que o bot avisou (o começado pelo dono do bot vale no
   * lugar do da agenda); sem aviso, o da agenda.
   */
  const events = (records: FeedRecord[], now = Date.now(), edition?: EditionId) => {
    const told = records.find((record): record is Extract<FeedRecord, { tipo: "evento" }> => record.tipo === "evento" && record.at <= now && now < record.fim);
    const scheduled = eventAt(now);
    const agora = told
      ? scheduled && scheduled.kind === told.evento && Math.abs(scheduled.start - told.at) < 120_000
        ? eventView(edition, scheduled.kind, scheduled.start, scheduled.end, scheduled.outbreak)
        : eventView(edition, told.evento, told.at, told.fim, undefined, { ...(told.especie ? { especie: told.especie } : {}), ...(told.lugar ? { lugar: told.lugar } : {}) })
      : scheduled
        ? eventView(edition, scheduled.kind, scheduled.start, scheduled.end, scheduled.outbreak)
        : null;
    const proximos = upcomingEvents(now, 5)
      .filter((event) => event.start > now)
      .slice(0, 3)
      .map((event) => eventView(edition, event.kind, event.start, event.end, event.outbreak));
    return { agora, proximos };
  };

  /** As pessoas do mapa (montadas uma vez, na primeira visita à página NPCs). */
  let npcs: Promise<NpcIndex> | undefined;
  const npcIndex = () => {
    npcs ??= loadTrainerCatalog().then((trainers) => {
      const list = buildNpcs(catalog, maps, trainers);
      return { list, bySlug: new Map(list.filter((npc) => npc.slug).flatMap((npc) => [npc.slug!, ...(npc.trainers ?? [])].map((key) => [key, npc] as const))), json: npcList(list) };
    });
    npcs.catch(() => (npcs = undefined));
    return npcs;
  };

  /**
   * O mapa em tela cheia: cada vista com o tamanho, os blocos, os marcadores e as áreas. A caverna escura vai sem
   * marcadores (escura: true): quem está nela recebe só o que vê no /api/eu/mapa (marcadores).
   */
  const mapData = once(() => ({
    region: maps.region,
    versao: START_VERSION,
    animacao: tileAnimsData(),
    views: Object.fromEntries(
      views.map((view) => {
        const dark = Boolean(view.dark);
        return [view.id, { id: view.id, label: view.label, width: view.width, height: view.height, v: viewVersion(view), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}), markers: dark ? [] : view.markers, areas: view.areas, ...(dark ? { escura: true } : {}), ...(view.anim ? { anim: view.anim.length / 12 } : {}) }];
      }),
    ),
  }));
  /** O mapData pronto para mandar (o texto e o comprimido, feitos uma vez) e a versão do conteúdo, que vai no endereço. */
  const mapFile = once(() => {
    const reply = textReply(JSON.stringify(mapData()), "application/json; charset=utf-8");
    return { reply, version: createHash("sha1").update(reply.body).digest("hex").slice(0, 10) };
  });
  /** Os blocos animados (tileset_anims.c): o endereço da imagem com os quadros, o tempo de cada animação e as variantes. */
  const tileAnimsData = () => {
    const { atlas, columns, anims, variants } = catalog.world.tileAnims;
    if (!atlas || !variants.length) return null;
    let body: Buffer;
    try {
      body = readFileSync(paths.resolve(atlas));
    } catch {
      return null;
    }
    const version = createHash("sha1").update(body).update(JSON.stringify(variants)).digest("hex").slice(0, 10);
    return { atlas: "/img/mapa/anim.png?v=" + version, versao: version, columns, anims: anims.map((anim) => [anim.period, anim.phase, anim.length]), variants: variants.map((variant) => [variant.start, ...variant.anims]) };
  };

  /** O lugar de cada nome ("Viridian Forest" leva a MAP_VIRIDIAN_FOREST): o lugar do "Acontecendo" vira link do mapa. */
  const placeIds = once(() => {
    const byLabel = new Map<string, string>();
    for (const id of Object.keys(catalog.world.maps)) {
      const label = mapLabel(id);
      if (!byLabel.has(label) && maps.place(id)) byLabel.set(label, id);
    }
    return byLabel;
  });

  return {
    featured,
    events,
    npcIndex: shared.npcIndex ?? npcIndex,
    mapData,
    mapFile,
    mapMeta: once(() => ({ ...mapMeta(maps, HOME_TOWN[catalog.world.region]), versao: START_VERSION, animacao: tileAnimsData() })),
    placeOf: (label: string) => placeIds().get(label),
    pokedex: once(() => pokedexList(catalog)),
    moves: once(() => movesList(catalog)),
    items: once(() => itemsList(catalog)),
  };
}

export type SiteData = ReturnType<typeof createSiteData>;

const viewVersion = (view: MapView) => view.version ?? createHash("sha1").update(view.png ?? view.id).digest("hex").slice(0, 10);

/** O tamanho e a versão de cada vista do mapa: o bastante para os mapas pequenos (início, perfil, entrar) desenharem os blocos. */
export function mapMeta({ region, views }: Pick<MapSet, "region" | "views">, homeTown: string) {
  const home = views.find((view) => view.id === region)?.areas.find((area) => area.map === homeTown);
  return {
    region,
    inicio: home ? { x: home.x + home.w / 2, y: home.y + home.h / 2 } : { x: 0, y: 0 },
    views: Object.fromEntries(views.map((view) => [view.id, { w: view.width, h: view.height, v: viewVersion(view), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}), ...(view.dark ? { escura: true } : {}), ...(view.anim ? { anim: view.anim.length / 12 } : {}) }])),
  };
}
