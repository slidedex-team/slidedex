import { randomUUID } from "node:crypto";
import { canJourney, journeyOptions, journeyTrail, placeByKey, planJourney, routeNames, type JourneyPlan } from "../modules/campaign/journey.js";
import type { Walker } from "../modules/campaign/engine.js";
import { mapLabel, type World } from "../modules/campaign/world.js";
import type { SiteRequest, SiteResult } from "../modules/site/SiteRequests.js";
import type { MapSet } from "./map.js";
import type { PlayerRecord, PlayerStore } from "./players.js";

/** Um ponto do caminho no mapa do site (a vista e os pixels do meio do bloco) e quando o jogador passa por ele. */
export interface TrailPoint {
  v: string;
  x: number;
  y: number;
  t: number;
}

function trail(host: Walker, plan: JourneyPlan, maps: MapSet): TrailPoint[] {
  const points: TrailPoint[] = [];
  for (const point of journeyTrail(host, plan)) {
    const where = maps.place(point.map);
    if (where) points.push({ v: where.view, x: where.ox + point.x * 16 + 8, y: where.oy + point.y * 16 + 8, t: point.t });
  }
  return points;
}

function hostOf(world: World, players: PlayerStore, record: PlayerRecord): Walker {
  return { world, state: players.stateOf(record), abilities: record.travel?.abilities ?? { moves: {}, rods: [], items: [] } };
}

/**
 * A viagem de quem entrou, para o painel do mapa: para onde dá para ir (com o tempo), a viagem em andamento com o
 * caminho para animar o boneco, o plano do lugar escolhido, os Repels e o pedido que ainda espera o bot.
 */
export function travelInfo(world: World, maps: MapSet, players: PlayerStore, requests: TravelRequests, record: PlayerRecord, options: { lugar?: string; leve?: boolean } = {}) {
  const host = hostOf(world, players, record);
  const state = host.state;
  const journey = state.journey;
  const ready = canJourney(host);
  const moving = journey?.until !== undefined;
  let caminho: TrailPoint[] | undefined;
  if (journey && moving) {
    const plan = planJourney(host, journey);
    if (plan) caminho = trail(host, plan, maps);
  }
  const lugares =
    options.leve || !ready || journey
      ? []
      : journeyOptions(host).map(({ place, steps, ms }) => ({ chave: place.key, nome: place.label, mapa: place.map, passos: steps, ms }));
  let plano;
  if (options.lugar && ready) {
    const place = placeByKey(host, options.lugar);
    const plan = place && place.map !== state.map ? planJourney(host, place) : null;
    if (place && plan) plano = { chave: place.key, nome: place.label, mapa: place.map, passos: plan.steps, ms: plan.ms, nomes: routeNames(plan.maps, world), caminho: trail(host, plan, maps) };
  }
  return {
    lugar: mapLabel(state.map),
    canal: Boolean(record.travel?.channel),
    podeViajar: ready,
    repels: record.travel?.repels ?? [],
    repelAtivo: Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0),
    viagem: journey
      ? {
          destino: journey.label,
          chave: journey.key,
          andando: moving,
          saida: journey.clock,
          ...(journey.until !== undefined ? { ate: journey.until } : {}),
          ...(journey.eta !== undefined ? { chegada: journey.eta } : {}),
          passos: journey.steps,
          ...(journey.total ? { total: journey.total } : {}),
          ...(journey.chat ? { conversa: journey.chat } : {}),
          ...(journey.repel ? { repel: journey.repel } : {}),
          ...(caminho ? { caminho } : {}),
        }
      : null,
    lugares,
    ...(plano ? { plano } : {}),
    bot: requests.online(),
    pedido: requests.pendingOf(record.userId) ?? null,
    resultado: requests.resultOf(record.userId) ?? null,
  };
}

const ACTIONS = new Set<SiteRequest["acao"]>(["partir", "cancelar", "continuar", "repel"]);
const BOT_SILENCE_MS = 20_000;
const REQUEST_TTL_MS = 30_000;

/** Os pedidos do site esperando o bot buscar (um por jogador: o último vale) e a última resposta de cada um. */
export class TravelRequests {
  private readonly pending = new Map<string, SiteRequest>();
  private readonly results = new Map<string, SiteResult & { at: number }>();
  /** Quando o bot buscou pela última vez (ele busca a cada 3 s). */
  private polledAt = 0;

  /** O bot buscou nos últimos 20 s. */
  online(now = Date.now()): boolean {
    return now - this.polledAt <= BOT_SILENCE_MS;
  }

  /** Guarda o pedido de quem entrou; devolve o erro se o pedido não faz sentido. */
  add(userId: string, body: unknown): { pedido: SiteRequest } | { erro: string } {
    const input = (body ?? {}) as { acao?: unknown; lugar?: unknown; item?: unknown };
    const acao = String(input.acao) as SiteRequest["acao"];
    if (!ACTIONS.has(acao)) return { erro: "Pedido desconhecido." };
    const lugar = typeof input.lugar === "string" ? input.lugar.slice(0, 60) : undefined;
    const item = typeof input.item === "string" && /^(super-|max-)?repel$/.test(input.item) ? input.item : undefined;
    if (acao === "partir" && !lugar) return { erro: "Escolha para onde viajar." };
    if (!this.online()) return { erro: "O bot não está respondendo agora (pode estar reiniciando). Tente de novo em instantes." };
    if (acao === "repel" && !item) return { erro: "Escolha o Repel." };
    const pedido: SiteRequest = { id: randomUUID().slice(0, 8), userId, acao, ...(lugar ? { lugar } : {}), ...(item ? { item } : {}), at: Date.now() };
    this.pending.set(userId, pedido);
    this.results.delete(userId);
    return { pedido };
  }

  pendingOf(userId: string): SiteRequest | undefined {
    const request = this.pending.get(userId);
    // pedido que o bot não buscou (bot caiu logo depois) não fica pendurado
    if (request && Date.now() - request.at > REQUEST_TTL_MS) {
      this.pending.delete(userId);
      this.results.set(userId, { id: request.id, userId, erro: "O bot não respondeu. Ele pode estar reiniciando: tente de novo em instantes.", at: Date.now() });
      return undefined;
    }
    return request;
  }

  resultOf(userId: string): (SiteResult & { at: number }) | undefined {
    return this.results.get(userId);
  }

  /** O bot buscou: os pedidos saem da fila (cada um é feito uma vez). */
  take(): SiteRequest[] {
    this.polledAt = Date.now();
    const list = [...this.pending.values()].filter((request) => Date.now() - request.at <= REQUEST_TTL_MS);
    for (const request of list) this.pending.delete(request.userId);
    return list;
  }

  /** As respostas do bot. */
  answer(body: unknown): number {
    const list = (body as { resultados?: unknown })?.resultados;
    if (!Array.isArray(list)) return 0;
    let count = 0;
    for (const entry of list.slice(0, 200)) {
      const result = (entry ?? {}) as Partial<SiteResult>;
      if (typeof result.id !== "string" || typeof result.userId !== "string") continue;
      this.results.set(result.userId, {
        id: result.id,
        userId: result.userId,
        ...(typeof result.erro === "string" ? { erro: result.erro.slice(0, 300) } : {}),
        ...(typeof result.aviso === "string" ? { aviso: result.aviso.slice(0, 300) } : {}),
        at: Date.now(),
      });
      count++;
    }
    return count;
  }
}
