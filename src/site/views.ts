import { mapLabel } from "../modules/campaign/world.js";
import { objectPosition, objectVisible } from "../modules/campaign/script.js";
import { planJourney } from "../modules/campaign/journey.js";
import type { CampaignState, Facing } from "../modules/campaign/state.js";
import { achievement } from "../modules/missions/rules.js";
import { avatarUrl, type SiteUser } from "./auth.js";
import type { SiteContext } from "./context.js";
import { interaction } from "./interact.js";
import { photoOf, visualOf, type PlayerRecord } from "./players.js";
import { darknessOf, isOnline, playerStatus, stateVersion } from "./status.js";
import { storyStates } from "./story.js";
import { hostOf, trail, type TrailPoint } from "./travel.js";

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

  /** O que muda no mapa para quem entrou: onde ele está, quem aparece e o que vale agora em cada personagem. */
  async function personalMap(user: SiteUser, record: PlayerRecord | undefined) {
    const base = { logado: true, nome: user.name, avatar: avatarUrl(user) };
    if (!record) return { ...base, jogo: null };
    const state = players.stateOf(record);
    const story = await storiesOf(record, state);
    const where = maps.place(state.map);
    const objects: Record<string, { x: number; y: number; visible: boolean }> = {};
    const now: Record<string, Record<number, number[]>> = {};
    const escondidos = hiddenItems(state);
    const escuro = darknessOf(catalog.world, record);
    for (const view of maps.views) {
      view.markers.forEach((marker, index) => {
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
    const caminho = journey?.until !== undefined ? trailOf(record) : null;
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
