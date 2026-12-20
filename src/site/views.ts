import { mapLabel } from "../modules/campaign/world.js";
import { DARK_SIGHT, isDark, objectPosition, objectVisible } from "../modules/campaign/script.js";
import { DARK_RADIUS } from "../modules/campaign/render.js";
import { planJourney } from "../modules/campaign/journey.js";
import type { CampaignState, Facing } from "../modules/campaign/state.js";
import { achievement } from "../modules/missions/rules.js";
import { avatarUrl, type SiteUser } from "./auth.js";
import type { SiteContext } from "./context.js";
import { interaction } from "./interact.js";
import { photoOf, visualOf, type PlayerRecord } from "./players.js";
import { seenInDark } from "./client/map/dark.js";
import { darkMap, litFor, type Marker, type MapView } from "./map.js";
import { darknessOf, isOnline, playerStatus, stateVersion } from "./status.js";
import { storyStates } from "./story.js";
import { hideTrail, hostOf, trail, type TrailPoint } from "./travel.js";

/** Até quantos passos o boneco anda pelo caminho de verdade (mais que isso, entrou numa porta ou viajou: pula). */
const WALK_STEPS = 30;

const FACINGS: Facing[] = ["down", "up", "left", "right"];
const BADGE_FLAGS = Array.from({ length: 8 }, (_, index) => "FLAG_BADGE0" + (index + 1) + "_GET");

/** As insígnias de Kanto que o jogador já tem (pelas flags do save). */
export const badgesOf = (record: PlayerRecord) => BADGE_FLAGS.map((flag) => record.state.flags.includes(flag));

/**
 * O que o site mostra de cada jogador para cada pessoa: onde está no mapa (todo mundo vê), o nome e o cartão (só quem
 * divide um servidor do Discord com ele) e, para quem entrou, o próprio progresso e a viagem.
 */
export function createViews(ctx: SiteContext) {
  const { catalog, maps, players, requests } = ctx;

  /** Cada mapa no momento da história de quem entrou (storyStates), dos últimos que pediram. */
  const stories = new Map<string, Promise<Map<string, CampaignState>>>();
  const storiesOf = (record: PlayerRecord, state: CampaignState) => {
    const key = record.userId + "/" + stateVersion(record);
    let hit = stories.get(key);
    if (!hit) {
      hit = storyStates(catalog.world, state, Object.keys(catalog.world.maps));
      stories.set(key, hit);
      hit.catch(() => stories.delete(key));
      if (stories.size > 20) stories.delete(stories.keys().next().value!);
    }
    return hit;
  };

  /** Os itens escondidos que o Itemfinder já mostrou no mapa em que o jogador está (o bot mostra "Ver: Item escondido"). */
  const hiddenItems = (state: CampaignState) => {
    const map = catalog.world.maps[state.map];
    const place = maps.place(state.map);
    if (!map || !place) return [];
    return (state.session.revealed ?? []).flatMap((index) => {
      const bg = map.bgs[index];
      if (!bg || bg.type !== "hidden_item" || (bg.flag && state.flags.includes(bg.flag))) return [];
      return [{ view: place.view, x: place.ox + bg.x * 16, y: place.oy + bg.y * 16 }];
    });
  };

  /**
   * O que dá para ver de cada vista no jogo de quem entrou. Numa caverna escura (fora do /api/mapa de todos), só quem
   * está nela vê alguma coisa: com Flash, tudo; sem Flash, só o que está a até DARK_SIGHT blocos dele (o menu do bot).
   */
  const seenMarkers = (view: MapView, state: CampaignState): Marker[] => {
    const map = catalog.world.maps[view.id];
    if (!darkMap(map)) return view.markers;
    if (!map || state.map !== map.id) return [];
    if (litFor(map, state)) return view.markers;
    const place = maps.place(map.id)!;
    const me = { x: place.ox + state.player.x * 16, y: place.oy + state.player.y * 16 };
    return view.markers.filter((marker) => seenInDark(marker, me, DARK_SIGHT));
  };

  /** O que muda no mapa para quem entrou: onde ele está, quem aparece e o que vale agora em cada personagem. */
  async function personalMap(user: SiteUser, record: PlayerRecord | undefined) {
    const base = { logado: true, nome: user.name, avatar: avatarUrl(user) };
    if (!record) return { ...base, jogo: null };
    const state = players.stateOf(record);
    const story = await storiesOf(record, state);
    const where = maps.place(state.map);
    const objects: Record<string, { x: number; y: number; visible: boolean }> = {};
    const now: Record<string, Record<number, number[]>> = {};
    const escuro = darknessOf(catalog.world, record);
    const escondidos = hiddenItems(state).filter((spot) => !escuro || !where || seenInDark({ ...spot, w: 16, h: 16 }, { x: where.ox + state.player.x * 16, y: where.oy + state.player.y * 16 }, escuro.alcance));
    const marcadores: Record<string, Marker[]> = {};
    for (const view of maps.views) {
      const seen = seenMarkers(view, state);
      if (darkMap(catalog.world.maps[view.id]) && seen.length) marcadores[view.id] = seen;
      seen.forEach((marker, index) => {
        if (marker.oid) {
          const [mapId, objectId] = marker.oid.split(":") as [string, string];
          const template = catalog.world.maps[mapId]?.objects.find((object) => object.id === objectId);
          const place = maps.place(mapId);
          const there = story.get(mapId);
          if (template && place && there) {
            const position = objectPosition(there, template);
            objects[marker.oid] = { x: place.ox + position.x * 16, y: place.oy + position.y * 16, visible: objectVisible(there, template) };
          }
        }
        if (!marker.script || !marker.info) return;
        const current = interaction(catalog, marker.script, { state }).cases.map((entry) => JSON.stringify(entry.steps));
        const matches = marker.info.cases.flatMap((entry, caseIndex) => (current.includes(JSON.stringify(entry.steps)) ? [caseIndex] : []));
        if (matches.length) (now[view.id] ??= {})[index] = matches;
      });
    }
    return {
      ...base,
      jogo: {
        versao: stateVersion(record),
        lugar: mapLabel(state.map),
        mapa: state.map,
        menina: record.female,
        ...(visualOf(record) ? { visual: visualOf(record) } : {}),
        ...playerStatus(catalog.world, record),
        atualizado: record.updatedAt,
        voce: where ? { view: where.view, x: where.ox + state.player.x * 16, y: where.oy + state.player.y * 16 } : null,
        objetos: objects,
        agora: now,
        ...(Object.keys(marcadores).length ? { marcadores } : {}),
        ...(escondidos.length ? { escondidos } : {}),
        ...(escuro ? { escuro } : {}),
      },
    };
  }

  /** O caminho da viagem andando de cada um (o mesmo do bot), guardado até o próximo envio dele. */
  const trails = new Map<string, { at: number; caminho: TrailPoint[] | null }>();
  const trailOf = (record: PlayerRecord): TrailPoint[] | null => {
    const hit = trails.get(record.userId);
    if (hit && hit.at === record.updatedAt) return hit.caminho;
    const journey = record.state.journey;
    const host = hostOf(catalog.world, players, record);
    const plan = journey ? planJourney(host, journey) : null;
    const caminho = plan ? trail(host, plan, maps) : null;
    trails.set(record.userId, { at: record.updatedAt, caminho });
    return caminho;
  };

  /**
   * O caminho de verdade entre o lugar de antes e o de agora de quem andou sem viajar (o boneco anda por ele, contornando
   * paredes e árvores, em vez de ir em linha reta). Só no mesmo mapa e perto (até 30 passos); sem caminho, o boneco pula.
   */
  const spots = new Map<string, { at: number; map: string; x: number; y: number; passos?: { x: number; y: number }[] }>();
  const stepsOf = (record: PlayerRecord): { x: number; y: number }[] | undefined => {
    const last = spots.get(record.userId);
    if (last?.at === record.updatedAt) return last.passos;
    const { map, player } = record.state;
    let passos: { x: number; y: number }[] | undefined;
    const far = last ? Math.abs(last.x - player.x) + Math.abs(last.y - player.y) : 0;
    const where = maps.place(map);
    if (last && where && last.map === map && far > 0 && far <= WALK_STEPS && !record.state.journey) {
      const host = hostOf(catalog.world, players, record);
      const from = { ...host, state: { ...host.state, player: { ...host.state.player, x: last.x, y: last.y } } };
      const plan = planJourney(from, { map, x: player.x, y: player.y });
      const path = plan?.legs.length === 1 && plan.steps <= WALK_STEPS + 10 ? plan.legs[0]!.path : undefined;
      if (path?.length) passos = path.map((node) => ({ x: where.ox + node.x * 16, y: where.oy + node.y * 16 }));
    }
    spots.set(record.userId, { at: record.updatedAt, map, x: player.x, y: player.y, ...(passos ? { passos } : {}) });
    return passos;
  };

  /** O cartão do jogador no mapa (o título, as insígnias e a equipe), só para quem pode ver o nome dele. */
  const cardOf = (record: PlayerRecord) => {
    const profile = record.profile;
    const title = achievement(profile?.title)?.title;
    return {
      insignias: badgesOf(record).filter(Boolean).length,
      ...(title ? { titulo: title } : {}),
      equipe: (profile?.team ?? []).map((mon) => (mon.egg ? "egg" : (catalog.data.species(mon.species)?.name ?? ""))).filter(Boolean),
    };
  };

  /**
   * Um jogador no mapa: onde está, com qual personagem, como (a pé, de Bicycle, surfando), se está jogando agora e,
   * viajando, o caminho e os horários para o boneco andar nele (todo mundo vê). O nome e o cartão só vão para quem
   * divide algum servidor do Discord com ele; os servidores em si nunca saem do site.
   */
  function playerEntry(record: PlayerRecord, viewer: string | undefined, mine: Set<string>, now = Date.now()) {
    const where = maps.place(record.state.map);
    if (!where) return undefined;
    const self = viewer === record.userId;
    const shared = ctx.shares(record, viewer, mine);
    const journey = record.state.journey;
    const whole = journey?.until !== undefined ? trailOf(record) : null;
    // a viagem de outra pessoa não entrega o caminho de dentro de uma caverna escura (o boneco some lá dentro e volta na saída)
    const caminho = whole && !self ? hideTrail(whole, (point) => darkMap(catalog.world.maps[point.v])) : whole;
    const map = catalog.world.maps[record.state.map];
    // numa caverna escura, cada um aparece para os outros só como o círculo aceso em volta dele (mesmo com Flash)
    const dark = map && darkMap(map) && (!self || isDark(map, record.state as CampaignState));
    const passos = journey ? undefined : stepsOf(record);
    const luz = dark ? { src: "/img/mapa/luz/" + ctx.publicId(record.userId) + ".png?v=" + record.state.player.x + "_" + record.state.player.y + "_" + stateVersion(record), x: where.ox + record.state.player.x * 16 + 8 - DARK_RADIUS, y: where.oy + record.state.player.y * 16 + 8 - DARK_RADIUS, raio: DARK_RADIUS } : undefined;
    return {
      id: ctx.publicId(record.userId),
      view: where.view,
      x: where.ox + record.state.player.x * 16,
      y: where.oy + record.state.player.y * 16,
      lado: FACINGS.includes(record.state.player.facing) ? record.state.player.facing : "down",
      menina: record.female,
      foto: photoOf(record),
      ...(visualOf(record) ? { visual: visualOf(record) } : {}),
      ...playerStatus(catalog.world, record),
      lugar: mapLabel(record.state.map),
      online: isOnline(record, now),
      atualizado: record.updatedAt,
      ...(journey && caminho?.length ? { viagem: { destino: journey.label, saida: journey.clock, ...(journey.until !== undefined ? { ate: journey.until } : {}), ...(journey.eta !== undefined ? { chegada: journey.eta } : {}), caminho } } : {}),
      ...(luz ? { luz } : {}),
      ...(passos && !dark ? { passos } : {}),
      ...(self ? { voce: true } : {}),
      ...(shared && record.name ? { nome: record.name, cartao: cardOf(record) } : {}),
    };
  }

  function playersFor(viewer: string | undefined, records = players.all()) {
    const mine = ctx.guildsOf(viewer);
    const now = Date.now();
    return records.flatMap((record) => playerEntry(record, viewer, mine, now) ?? []);
  }

  /** O que muda a cada passo de quem entrou (a imagem do mapa só muda com a versão). */
  const selfUpdate = (record: PlayerRecord) => {
    const where = maps.place(record.state.map);
    return {
      versao: stateVersion(record),
      atualizado: record.updatedAt,
      lugar: mapLabel(record.state.map),
      mapa: record.state.map,
      menina: record.female,
      ...(visualOf(record) ? { visual: visualOf(record) } : {}),
      voce: where ? { view: where.view, x: where.ox + record.state.player.x * 16, y: where.oy + record.state.player.y * 16 } : null,
      ...playerStatus(catalog.world, record),
      escuro: darknessOf(catalog.world, record) ?? null,
      viagem: record.state.journey ? [record.state.journey.key, record.state.journey.clock, record.state.journey.until ?? null, record.state.journey.steps].join("|") : null,
    };
  };

  /** Um pedido de viagem (partir, cancelar, Repel…) de quem entrou: pelo POST /api/eu/viagem ou pelo WebSocket. */
  const travelRequest = (userId: string | undefined, body: unknown): { status: number; body: unknown } => {
    if (!userId) return { status: 401, body: { erro: "Entre com o Discord para viajar." } };
    if (!players.get(userId)) return { status: 404, body: { erro: "Você ainda não começou o jogo no Discord." } };
    const added = requests.add(userId, body);
    return "erro" in added ? { status: 400, body: added } : { status: 200, body: { ok: true, pedido: added.pedido } };
  };

  return { personalMap, playerEntry, playersFor, selfUpdate, travelRequest };
}

export type SiteViews = ReturnType<typeof createViews>;
