import { createHash } from "node:crypto";
import { loadTrainerCatalog } from "../domain/trainers/index.js";
import { mapLabel } from "../modules/campaign/world.js";
import { weekKey, wildPool } from "../modules/chat/rules.js";
import { featuredSpecies } from "../modules/missions/rules.js";
import { itemsList, movesList, pokedexList } from "./catalogData.js";
import type { SiteContext } from "./context.js";
import { REGION, type MapView } from "./map.js";
import { START_VERSION } from "./status.js";
import { npcList } from "./npcData.js";
import { buildNpcs, type Npc } from "./npcs.js";

/**
 * Os dados do site que são iguais para todo mundo, montados uma vez (na primeira vez que alguém pede): as listas da
 * central de consulta, as pessoas do mapa, o mapa para o navegador e o Pokémon da semana. As rotas de página (a casca
 * com os dados dentro) e as da API usam os mesmos.
 */
export function createSiteData(ctx: SiteContext) {
  const { catalog, maps } = ctx;
  const views = maps.views;
  const once = <T>(build: () => T) => {
    let value: T | undefined;
    return () => (value ??= build());
  };

  /** O Pokémon da semana (o mesmo do bot: o mais comum dos selvagens do chat, sorteado pela semana). */
  let pool: ReturnType<typeof wildPool> | undefined;
  const featured = () => {
    pool ??= wildPool(Object.values(catalog.world.maps), (constant) => catalog.data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex);
    const species = pool.length ? catalog.data.species(featuredSpecies(weekKey(Date.now()), pool)) : undefined;
    return species ? { slug: species.name, nome: species.displayName } : null;
  };

  /** As pessoas do mapa (montadas uma vez, na primeira visita à página NPCs). */
  let npcs: Promise<{ list: Npc[]; bySlug: Map<string, Npc>; json: ReturnType<typeof npcList> }> | undefined;
  const npcIndex = () => {
    npcs ??= loadTrainerCatalog().then((trainers) => {
      const list = buildNpcs(catalog, maps, trainers);
      return { list, bySlug: new Map(list.filter((npc) => npc.slug).map((npc) => [npc.slug!, npc])), json: npcList(list) };
    });
    npcs.catch(() => (npcs = undefined));
    return npcs;
  };

  /**
   * O mapa em tela cheia: cada vista com o tamanho, os blocos, os marcadores e as áreas. A caverna escura vai sem
   * marcadores (escura: true): quem está nela recebe só o que vê no /api/eu/mapa (marcadores).
   */
  const mapData = once(() => ({
    region: REGION,
    versao: START_VERSION,
    views: Object.fromEntries(
      views.map((view) => {
        const dark = Boolean(view.dark);
        return [view.id, { id: view.id, label: view.label, width: view.width, height: view.height, v: viewVersion(view), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}), markers: dark ? [] : view.markers, areas: view.areas, ...(dark ? { escura: true } : {}) }];
      }),
    ),
  }));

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
    npcIndex,
    mapData,
    mapMeta: once(() => ({ ...mapMeta(views), versao: START_VERSION })),
    placeOf: (label: string) => placeIds().get(label),
    pokedex: once(() => pokedexList(catalog)),
    moves: once(() => movesList(catalog)),
    items: once(() => itemsList(catalog)),
  };
}

export type SiteData = ReturnType<typeof createSiteData>;

const viewVersion = (view: MapView) => view.version ?? createHash("sha1").update(view.png ?? view.id).digest("hex").slice(0, 10);

/** O tamanho e a versão de cada vista do mapa: o bastante para os mapas pequenos (início, perfil, entrar) desenharem os blocos. */
export function mapMeta(views: MapView[]) {
  const pallet = views.find((view) => view.id === REGION)?.areas.find((area) => area.map === "MAP_PALLET_TOWN");
  return {
    region: REGION,
    inicio: pallet ? { x: pallet.x + pallet.w / 2, y: pallet.y + pallet.h / 2 } : { x: 0, y: 0 },
    views: Object.fromEntries(views.map((view) => [view.id, { w: view.width, h: view.height, v: viewVersion(view), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}), ...(view.dark ? { escura: true } : {}) }])),
  };
}
