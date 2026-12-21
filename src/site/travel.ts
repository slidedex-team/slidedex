import { randomUUID } from "node:crypto";
import { canJourney, isJourneyVia, JOURNEY_QUEUE, JOURNEY_VIA_NAMES, JOURNEY_VIAS, type JourneyVia, journeyBlocker, journeyOptions, journeyPlaces, journeyPreview, journeyTrail, placeByKey, planJourney, pointKey, reachedJourney, routeNames, type JourneyPlan } from "../modules/campaign/journey.js";
import type { Walker } from "../modules/campaign/engine.js";
import { biking } from "../modules/campaign/script.js";
import { decodeLook, decodeRedLook } from "../modules/look/catalog.js";
import { mapLabel, type World } from "../modules/campaign/world.js";
import type { SiteRequest, SiteResult } from "../modules/site/SiteRequests.js";
import { darkMap, litFor, type MapSet } from "./map.js";
import type { PlayerRecord, PlayerStore } from "./players.js";

/** Um ponto do caminho no mapa do site (a vista e os pixels do meio do bloco) e quando o jogador passa por ele. */
export interface TrailPoint {
  v: string;
  x: number;
  y: number;
  t: number;
  /** Como o boneco passa por ali: de Bicycle (b) ou surfando (s); sem ele, a pé. */
  a?: "b" | "s";
  /** Logo depois de um trecho escondido (caverna escura): a linha e o boneco não ligam este ponto ao anterior. */
  g?: 1;
}

/** Tira do caminho os pontos escondidos; o primeiro ponto depois de cada trecho tirado leva o g (a quebra). */
export function hideTrail(points: TrailPoint[], hidden: (point: TrailPoint) => boolean): TrailPoint[] {
  const kept: TrailPoint[] = [];
  let gap = false;
  for (const point of points) {
    if (hidden(point)) gap = kept.length > 0;
    else {
      kept.push(gap ? { ...point, g: 1 } : point);
      gap = false;
    }
  }
  return kept;
}

/** O caminho da viagem no mapa do site. Numa caverna escura ele só aparece para quem está nela com Flash (como no bot). */
export function trail(host: Walker, plan: JourneyPlan, maps: MapSet): TrailPoint[] {
  const points: TrailPoint[] = [];
  const hidden = (viewId: string) => {
    const map = host.world.maps[viewId];
    return Boolean(map && darkMap(map) && !litFor(map, host.state));
  };
  // os blocos do plano na mesma ordem do journeyTrail: a água vem do bloco, a Bicycle do mapa (biking, como na tela do bot)
  const nodes = plan.legs.flatMap((leg) => leg.path.map((node) => ({ map: leg.map, water: Boolean(node.water) })));
  const bike = new Map<string, boolean>();
  journeyTrail(host, plan).forEach((point, index) => {
    const where = maps.place(point.map);
    if (!where) return;
    const map = host.world.maps[point.map];
    if (!bike.has(point.map)) bike.set(point.map, Boolean(map && biking(map, { ...host.state, map: point.map, surfing: false })));
    const avatar = nodes[index]?.water ? "s" : bike.get(point.map) ? "b" : undefined;
    points.push({ v: where.view, x: where.ox + point.x * 16 + 8, y: where.oy + point.y * 16 + 8, t: point.t, ...(avatar ? { a: avatar } : {}) });
  });
  return hideTrail(points, (point) => hidden(point.v));
}

/** O bloco onde a pessoa clicou no mapa do site ("vista,x,y" em pixels da imagem) vira a chave do ponto marcado. */
export function clickedPoint(maps: MapSet, click: string): string | undefined {
  const [viewId = "", px = NaN, py = NaN] = click.split(",").map((part, index) => (index ? Number(part) : part)) as [string, number, number];
  if (!Number.isFinite(px) || !Number.isFinite(py)) return undefined;
  const area = maps.views.find((entry) => entry.id === viewId)?.areas.find((entry) => !entry.soon && px >= entry.x && px < entry.x + entry.w && py >= entry.y && py < entry.y + entry.h);
  const placed = area && maps.place(area.map);
  if (!placed || placed.view !== viewId) return undefined;
  const x = Math.floor((px - placed.ox) / 16);
  const y = Math.floor((py - placed.oy) / 16);
  return x >= 0 && y >= 0 && x < placed.map.width && y < placed.map.height ? pointKey(placed.map.id, x, y) : undefined;
}

export function hostOf(world: World, players: PlayerStore, record: PlayerRecord): Walker {
  const closed = record.travel?.closed;
  return { world, state: players.stateOf(record), abilities: record.travel?.abilities ?? { moves: {}, rods: [], items: [] }, ...(closed?.length ? { closed: new Map(closed.map((map) => [map, "Esse lugar está fechado pela moderação do servidor."])) } : {}) };
}

/**
 * A viagem de quem entrou, para o painel do mapa: para onde dá para ir (com o tempo), a viagem em andamento com o
 * caminho para animar o boneco, o plano do lugar escolhido, os Repels e o pedido que ainda espera o bot.
 */
/** O nome de cada trajeto alternativo (como no Google Maps). */
const VIA_NAMES: Record<"" | JourneyVia, string> = { "": "Mais rápido", ...JOURNEY_VIA_NAMES };

export function travelInfo(world: World, maps: MapSet, players: PlayerStore, requests: TravelRequests, record: PlayerRecord, options: { lugar?: string; ponto?: string; leve?: boolean; via?: string } = {}) {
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
  let planoErro: string | undefined;
  const key = options.ponto ? clickedPoint(maps, options.ponto) : options.lugar;
  if (options.ponto && !key) planoErro = "Esse ponto fica fora dos mapas do jogo.";
  else if (key) {
    const place = placeByKey(host, key);
    if (!place) planoErro = key.startsWith("p:") ? "A viagem não entra aí (prédio, Safari Zone, Trainer Tower ou caverna escura sem Flash)." : "Esse lugar não está no menu Viajar.";
    // viajando: o ponto entra na fila (a viagem segue para ele depois)
    else if (journey) plano = { chave: place.key, nome: place.label, mapa: place.map, fila: true, cheia: (journey.next?.length ?? 0) >= JOURNEY_QUEUE };
    else if (!ready) planoErro = "Daqui não dá para começar uma viagem. Saia para uma rua, rota ou caverna no jogo.";
    else if (reachedJourney(state, place)) planoErro = "Você já está aí.";
    else {
      const spot = (map: string, x: number, y: number) => {
        const where = maps.place(map);
        const dark = world.maps[map];
        return where && !(dark && darkMap(dark) && !litFor(dark, state)) ? { v: where.view, x: where.ox + x * 16 + 8, y: where.oy + y * 16 + 8 } : null;
      };
      // o mais rápido e as alternativas (menos mato, sem treinadores, todos os treinadores); as que dão no mesmo caminho saem
      const seen = new Set<string>();
      // a alternativa que não serve aqui aparece desativada, com o motivo (todos os treinadores sem nenhum a enfrentar)
      const indisponiveis: { via: JourneyVia; rotulo: string; motivo: string }[] = [];
      const rotas = (["", ...JOURNEY_VIAS] as ("" | JourneyVia)[]).flatMap((via) => {
        const plan = planJourney(host, via ? { ...place, via } : place);
        if (!plan) return [];
        const shape = plan.legs.map((leg) => leg.map + ":" + leg.path.map((node) => node.x + "," + node.y).join(";")).join("|");
        if (seen.has(shape) && via !== "desafiar") return [];
        seen.add(shape);
        const preview = journeyPreview(host, plan);
        return [
          {
            via,
            rotulo: VIA_NAMES[via],
            passos: plan.steps,
            ms: plan.ms,
            nomes: routeNames(plan.maps, world),
            caminho: trail(host, plan, maps),
            previa: {
              treinadores: preview.trainers.map((trainer) => ({ nome: trainer.label, lugar: mapLabel(trainer.map), ponto: spot(trainer.map, trainer.x, trainer.y) })),
              cenas: preview.scenes.map((scene) => ({ lugar: mapLabel(scene.map), ponto: spot(scene.map, scene.x, scene.y) })),
              mato: preview.wildSteps,
              selvagens: preview.wildMaps.map((map) => mapLabel(map)),
              centros: preview.centers,
              cavernas: preview.caves,
            },
          },
        ];
      });
      // a alternativa só aparece se ela for melhor no que promete (menos mato, menos treinadores, mais treinadores) que o mais rápido
      const fastest = rotas.find((rota) => rota.via === "");
      if (fastest) {
        for (let index = rotas.length - 1; index > 0; index--) {
          const rota = rotas[index]!;
          const trainers = rota.previa.treinadores.length;
          const better = rota.via === "mato" ? rota.previa.mato < fastest.previa.mato : rota.via === "desafiar" ? trainers > fastest.previa.treinadores.length : trainers < fastest.previa.treinadores.length;
          if (better) continue;
          rotas.splice(index, 1);
          if (rota.via === "desafiar") indisponiveis.unshift({ via: rota.via, rotulo: rota.rotulo, motivo: trainers ? "O mais rápido já passa por todos os treinadores que dá para enfrentar." : "Nenhum treinador para enfrentar nos mapas do caminho." });
        }
      }
      const chosen = rotas.find((rota) => rota.via === options.via) ?? rotas[0];
      if (chosen) plano = { ...chosen, chave: place.key, nome: place.label, mapa: place.map, rotas, ...(indisponiveis.length ? { indisponiveis } : {}) };
      else planoErro = "Não dá para chegar a pé nesse ponto daqui. " + journeyBlocker(host, place);
    }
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
          ...(journey.healing ? { cura: journey.healing.label } : {}),
          fila: (journey.next ?? []).map((entry) => entry.label),
          // as cidades que dá para pôr na fila (não repete o destino logo antes)
          cidades:
            (journey.next?.length ?? 0) >= JOURNEY_QUEUE
              ? []
              : journeyPlaces(host)
                  .filter((place) => place.key.startsWith("h:") && place.key !== (journey.next?.at(-1)?.key ?? journey.key))
                  .map((place) => ({ chave: place.key, nome: place.label })),
        }
      : null,
    lugares,
    ...(plano ? { plano } : {}),
    ...(planoErro ? { planoErro } : {}),
    bot: requests.online(),
    // o relógio do servidor: o site acerta o tempo da viagem por ele (o relógio do computador da pessoa pode estar errado)
    agora: Date.now(),
    pedido: requests.pendingOf(record.userId) ?? null,
    resultado: requests.resultOf(record.userId) ?? null,
  };
}

const ACTIONS = new Set<SiteRequest["acao"]>(["partir", "cancelar", "continuar", "repel", "fila", "limparfila", "visual"]);
const BOT_SILENCE_MS = 20_000;
const REQUEST_TTL_MS = 30_000;

/** Os pedidos do site esperando o bot buscar (um por jogador: o último vale) e a última resposta de cada um. */
export class TravelRequests {
  private readonly pending = new Map<string, SiteRequest>();
  private readonly results = new Map<string, SiteResult & { at: number }>();
  /** Quando o bot buscou pela última vez. */
  private polledAt = 0;
  /** As buscas do bot penduradas esperando um pedido (long-poll): cada pedido novo acorda todas. */
  private readonly waiters = new Set<() => void>();
  /** Cada resposta do bot (o site avisa na hora o navegador de quem pediu). */
  onResult: ((result: SiteResult & { at: number }) => void) | undefined;

  /** O bot está com uma busca pendurada ou buscou nos últimos 20 s. */
  online(now = Date.now()): boolean {
    return this.waiters.size > 0 || now - this.polledAt <= BOT_SILENCE_MS;
  }

  /**
   * A busca do bot: devolve os pedidos na hora ou, sem nenhum, espera até waitMs por um (o bot recebe assim que a
   * pessoa clica). Se o bot desconectar no meio (signal), os pedidos ficam para a próxima busca.
   */
  async next(waitMs = 0, signal?: AbortSignal): Promise<SiteRequest[]> {
    this.polledAt = Date.now();
    if (waitMs > 0 && !this.pending.size && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          this.waiters.delete(wake);
          signal?.removeEventListener("abort", wake);
          resolve();
        };
        const timer = setTimeout(wake, waitMs);
        this.waiters.add(wake);
        signal?.addEventListener("abort", wake);
      });
      this.polledAt = Date.now();
    }
    return signal?.aborted ? [] : this.take();
  }

  private result(result: SiteResult & { at: number }): void {
    this.results.set(result.userId, result);
    this.onResult?.(result);
  }

  /** Guarda o pedido de quem entrou; devolve o erro se o pedido não faz sentido. */
  add(userId: string, body: unknown): { pedido: SiteRequest } | { erro: string } {
    const input = (body ?? {}) as { acao?: unknown; lugar?: unknown; item?: unknown; via?: unknown };
    const acao = String(input.acao) as SiteRequest["acao"];
    const via = acao === "partir" && isJourneyVia(input.via) ? input.via : undefined;
    if (!ACTIONS.has(acao)) return { erro: "Pedido desconhecido." };
    const lugar = typeof input.lugar === "string" ? input.lugar.slice(0, 60) : undefined;
    const item = acao === "visual" ? (decodeLook(input.item) || decodeRedLook(input.item) ? String(input.item) : undefined) : typeof input.item === "string" && /^(super-|max-)?repel$/.test(input.item) ? input.item : undefined;
    if (acao === "visual" && !item) return { erro: "Visual inválido." };
    if ((acao === "partir" || acao === "fila") && !lugar) return { erro: "Escolha para onde viajar." };
    if (!this.online()) return { erro: "O bot não está respondendo agora (pode estar reiniciando). Tente de novo em instantes." };
    if (acao === "repel" && !item) return { erro: "Escolha o Repel." };
    const pedido: SiteRequest = { id: randomUUID().slice(0, 8), userId, acao, ...(lugar ? { lugar } : {}), ...(item ? { item } : {}), ...(via ? { via } : {}), at: Date.now() };
    // escolheu o lugar errado e cancelou antes de o bot buscar: a viagem nem sai (não precisa do bot)
    if (acao === "cancelar" && this.pending.get(userId)?.acao === "partir") {
      this.pending.delete(userId);
      this.result({ id: pedido.id, userId, aviso: "Viagem cancelada antes de sair. Você continua onde estava.", at: Date.now() });
      return { pedido };
    }
    this.pending.set(userId, pedido);
    this.results.delete(userId);
    for (const wake of [...this.waiters]) wake();
    return { pedido };
  }

  pendingOf(userId: string): SiteRequest | undefined {
    const request = this.pending.get(userId);
    // pedido que o bot não buscou (bot caiu logo depois) não fica pendurado
    if (request && Date.now() - request.at > REQUEST_TTL_MS) {
      this.pending.delete(userId);
      this.result({ id: request.id, userId, erro: "O bot não respondeu. Ele pode estar reiniciando: tente de novo em instantes.", at: Date.now() });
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
      this.result({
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
