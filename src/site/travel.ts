import { randomUUID } from "node:crypto";
import { canJourney, isJourneyVia, JOURNEY_QUEUE, JOURNEY_VIA_NAMES, JOURNEY_VIAS, type JourneyVia, journeyBlocker, journeyOptions, journeyStartBlocker, journeyPlaces, journeyPreview, journeyTrail, placeByKey, planJourney, pointKey, reachedJourney, routeNames, type JourneyPlan } from "../modules/campaign/journey.js";
import type { Walker } from "../modules/campaign/engine.js";
import { biking } from "../modules/campaign/script.js";
import { decodeLook, decodeRedLook } from "../modules/look/catalog.js";
import { isEdition } from "../domain/games.js";
import { cellBehavior, cellElevation, liveCell, mapLabel, type World, type WorldMap } from "../modules/campaign/world.js";
import type { SitePc } from "../modules/site/pc.js";
import { MAX_REQUESTS, parsePlace, type SiteRequest, type SiteResult } from "../modules/site/SiteRequests.js";
import { parsePc } from "./pc.js";
import { darkMap, litFor, type MapSet } from "./map.js";
import type { PlayerRecord, PlayerStore } from "./players.js";

/** Um ponto do caminho no mapa do site (a vista e os pixels do meio do bloco) e quando o jogador passa por ele. */
export interface TrailPoint {
  v: string;
  x: number;
  y: number;
  t: number;
  /** Como o boneco passa por ali: de Bicycle (b), de Acro Bike (a) ou surfando (s); sem ele, a pé. */
  a?: "a" | "b" | "s";
  /** Logo depois de um trecho escondido (caverna escura): a linha e o boneco não ligam este ponto ao anterior. */
  g?: 1;
  /** No alto (aboveRoofs): o pedaço de cima do mapa não cobre o boneco. */
  e?: 1;
  /** O que cobre os pés ali (feetCover). */
  m?: string;
}

/** O pedaço de cima de um mapa (telhados, copas) e onde ele fica na vista: cobre quem passa atrás. */
export interface Roof {
  v: string;
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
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

/**
 * ObjectEventUpdateElevation: a altura de quem está no bloco. Na escada (0) e embaixo ou em cima de uma ponte (15) fica a
 * de antes.
 */
export function heightAt(map: WorldMap, x: number, y: number, before = 3): number {
  const cell = liveCell(map, undefined, x, y);
  const elevation = cell === undefined ? 3 : cellElevation(cell);
  return elevation === 0 || elevation === 15 ? before : elevation;
}

/**
 * sElevationToPriority (a mesma tabela no FireRed e no Emerald): nas alturas pares de 4 a 14 (o alto da Safari Zone e da
 * Cerulean Cave, as pontes de Fortree e da Rota 120) a pessoa fica por cima do pedaço de cima do mapa.
 */
export const aboveRoofs = (elevation: number): boolean => elevation >= 4 && elevation <= 14 && (elevation % 2 === 0 || elevation === 13);

/** O que cobre os pés de quem pisa no bloco, como na tela do bot: o mato e, em Hoenn, também a fonte termal. */
export const FEET_COVERS: Record<string, { gfx: string; behaviors: string[] }> = {
  t: { gfx: "TALL_GRASS", behaviors: ["MB_TALL_GRASS", "MB_CYCLING_ROAD_PULL_DOWN_GRASS"] },
  l: { gfx: "LONG_GRASS", behaviors: ["MB_LONG_GRASS"] },
  s: { gfx: "SHORT_GRASS", behaviors: ["MB_SHORT_GRASS"] },
  h: { gfx: "HOT_SPRINGS_WATER", behaviors: ["MB_HOT_SPRINGS"] },
};
export function feetCover(world: World, map: WorldMap, x: number, y: number): string | undefined {
  const cell = liveCell(map, undefined, x, y);
  if (cell === undefined) return undefined;
  const behavior = cellBehavior(cell);
  return Object.keys(FEET_COVERS).find((key) => world.graphics[FEET_COVERS[key]!.gfx] && FEET_COVERS[key]!.behaviors.some((name) => world.behaviors[name] === behavior));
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
  let height = host.state.player.elevation || 3;
  journeyTrail(host, plan).forEach((point, index) => {
    const where = maps.place(point.map);
    if (!where) return;
    const map = host.world.maps[point.map];
    if (!bike.has(point.map)) bike.set(point.map, Boolean(map && biking(map, { ...host.state, map: point.map, surfing: false })));
    const avatar = nodes[index]?.water ? "s" : bike.get(point.map) ? (host.state.region && host.state.bike === "acro" ? "a" : "b") : undefined;
    if (map) height = heightAt(map, point.x, point.y, height);
    const cover = map && avatar !== "s" ? feetCover(host.world, map, point.x, point.y) : undefined;
    points.push({ v: where.view, x: where.ox + point.x * 16 + 8, y: where.oy + point.y * 16 + 8, t: point.t, ...(avatar ? { a: avatar } : {}), ...(aboveRoofs(height) ? { e: 1 as const } : {}), ...(cover ? { m: cover } : {}) });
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
    else if (!ready) planoErro = journeyStartBlocker(host);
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
    lugar: mapLabel(state.map, record.female),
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

const ACTIONS = new Set<SiteRequest["acao"]>(["partir", "cancelar", "continuar", "repel", "fila", "limparfila", "visual", "versao", "batalhar", "trocar"]);
/** O pedido como o navegador recebe: sem o ID do Discord de quem foi chamado. */
const shown = ({ com: _com, ...pedido }: SiteRequest): SiteRequest => pedido;
const BOT_SILENCE_MS = 20_000;
const REQUEST_TTL_MS = 30_000;
const BOT_OFFLINE = "O bot não está respondendo agora (pode estar reiniciando). Tente de novo em instantes.";
const BOT_SILENT = "O bot não respondeu. Ele pode estar reiniciando: tente de novo em instantes.";
/** O PC que o bot mandou vale por 15 s (abrir de novo a página não pede outra vez) e sai da memória em 2 minutos. */
const PC_FRESH_MS = 15_000;
const PC_KEEP_MS = 120_000;

/** A resposta do PC de um jogador: o PC (só para ele; com os dois saves, os dois) e como foi a mudança de lugar, ou o erro, e quando chegou. */
export type PcReply = ({ pc: SitePc; hoenn?: SitePc; aviso?: string; recusa?: string } | { erro: string }) & { at: number };

/** A resposta do painel dos donos: o que o bot leu ou fez, ou o motivo de não ter feito. */
export type PanelReply = Pick<SiteResult, "erro" | "aviso" | "adm">;
/** Os ids do painel começam assim: a resposta deles nunca entra nas dos outros pedidos. */
const PANEL_ID = "adm-";
/** Quanto a tela espera por um pedido que o bot já pegou (um backup ou um presente para todos demora). */
const PANEL_WAIT_MS = 60_000;
const PANEL_MAX = 40;
const PANEL_SLOW = "O bot ainda está fazendo isso. Antes de repetir, confira no Histórico se já terminou.";

/** A resposta do bot como o navegador recebe, com a ação do pedido. */
export type SiteAnswer = SiteResult & { at: number; acao?: SiteRequest["acao"] };

/** Os pedidos do site esperando o bot buscar (um por jogador: o último vale) e a última resposta de cada um. */
export class TravelRequests {
  private readonly pending = new Map<string, SiteRequest>();
  private readonly results = new Map<string, SiteAnswer>();
  /** O último pedido de cada um: a resposta dele leva a ação, e a do convite ou do visual não passa por resposta de viagem. */
  private readonly asked = new Map<string, SiteRequest>();
  /** Quando o bot buscou pela última vez. */
  private polledAt = 0;
  /** A última entrega ao bot: se ela se perder no caminho, ele avisa e os pedidos voltam para a fila. */
  private sent: SiteRequest[] = [];
  /** As buscas do bot penduradas esperando um pedido (long-poll): cada pedido novo acorda todas. */
  private readonly waiters = new Set<(dropped?: boolean) => void>();
  /**
   * Os pedidos do PC (a página Pokémon Box), à parte dos de viagem: um por jogador, sem tirar a vez do pedido de viagem
   * dele. pcAsked: o pedido em andamento de cada um (o bot ainda não buscou ou ainda não respondeu); pcQueue: os que o bot
   * ainda não buscou. A resposta só vale com o id e o jogador do pedido em andamento.
   */
  private readonly pcAsked = new Map<string, SiteRequest>();
  private readonly pcQueue = new Set<string>();
  /** O último PC de cada um (só na memória e por pouco tempo) e quem está esperando por ele. */
  private readonly pcs = new Map<string, PcReply>();
  private readonly pcWaiters = new Map<string, Set<() => void>>();
  /** Os pedidos do painel dos donos: cada um espera a própria resposta, que só volta para quem pediu. */
  private readonly panels = new Map<string, { request: SiteRequest; queued: boolean; done: (reply: PanelReply) => void }>();
  /** Cada resposta do bot (o site avisa na hora o navegador de quem pediu). */
  onResult: ((result: SiteAnswer) => void) | undefined;

  /** O bot está com uma busca pendurada ou buscou nos últimos 20 s. */
  online(now = Date.now()): boolean {
    return this.waiters.size > 0 || now - this.polledAt <= BOT_SILENCE_MS;
  }

  /**
   * A busca do bot: devolve os pedidos na hora ou, sem nenhum, espera até waitMs por um (o bot recebe assim que a
   * pessoa clica). Se o bot desconectar no meio (signal), os pedidos ficam para a próxima busca; com again, a entrega
   * anterior não chegou nele e vai de novo.
   */
  async next(waitMs = 0, signal?: AbortSignal, again = false): Promise<SiteRequest[]> {
    this.polledAt = Date.now();
    if (again) this.requeue();
    if (waitMs > 0 && !this.pending.size && !this.pcQueue.size && ![...this.panels.values()].some((panel) => panel.queued) && !signal?.aborted) {
      const dropped = await new Promise<boolean>((resolve) => {
        const wake = (drop = false) => {
          clearTimeout(timer);
          this.waiters.delete(wake);
          signal?.removeEventListener("abort", stop);
          resolve(drop);
        };
        const stop = () => wake();
        const timer = setTimeout(stop, waitMs);
        this.waiters.add(wake);
        signal?.addEventListener("abort", stop);
      });
      if (dropped) return [];
      this.polledAt = Date.now();
    }
    return signal?.aborted ? [] : this.take();
  }

  private result(result: SiteResult & { at: number }): void {
    const asked = this.asked.get(result.userId);
    const answer: SiteAnswer = asked?.id === result.id ? { ...result, acao: asked.acao } : result;
    this.results.set(result.userId, answer);
    this.onResult?.(answer);
  }

  /** Guarda o pedido de quem entrou; devolve o erro se o pedido não faz sentido. */
  add(userId: string, body: unknown): { pedido: SiteRequest } | { erro: string } {
    const input = (body ?? {}) as { acao?: unknown; lugar?: unknown; item?: unknown; via?: unknown; com?: unknown; formato?: unknown };
    const acao = String(input.acao) as SiteRequest["acao"];
    const via = acao === "partir" && isJourneyVia(input.via) ? input.via : undefined;
    if (!ACTIONS.has(acao)) return { erro: "Pedido desconhecido." };
    const lugar = typeof input.lugar === "string" ? input.lugar.slice(0, 60) : undefined;
    const item = acao === "versao" ? (isEdition(input.item) ? input.item : undefined) : acao === "visual" ? (decodeLook(input.item) || decodeRedLook(input.item) ? String(input.item) : undefined) : typeof input.item === "string" && /^(super-|max-)?repel$/.test(input.item) ? input.item : undefined;
    if (acao === "visual" && !item) return { erro: "Visual inválido." };
    if (acao === "versao" && !item) return { erro: "Escolha uma das versões." };
    if ((acao === "partir" || acao === "fila") && !lugar) return { erro: "Escolha para onde viajar." };
    const meeting = acao === "batalhar" || acao === "trocar";
    const com = meeting && typeof input.com === "string" && /^\d{5,25}$/.test(input.com) && input.com !== userId ? input.com : undefined;
    if (meeting && !com) return { erro: "Escolha um treinador no mapa." };
    const formato = acao === "batalhar" ? (input.formato === "double" ? "double" : "single") : undefined;
    if (!this.online()) return { erro: BOT_OFFLINE };
    if (acao === "repel" && !item) return { erro: "Escolha o Repel." };
    const pedido: SiteRequest = { id: randomUUID().slice(0, 8), userId, acao, ...(lugar ? { lugar } : {}), ...(item ? { item } : {}), ...(via ? { via } : {}), ...(com ? { com } : {}), ...(formato ? { formato } : {}), at: Date.now() };
    this.asked.set(userId, pedido);
    // escolheu o lugar errado e cancelou antes de o bot buscar: a viagem nem sai (não precisa do bot)
    if (acao === "cancelar" && this.pending.get(userId)?.acao === "partir") {
      this.pending.delete(userId);
      this.result({ id: pedido.id, userId, aviso: "Viagem cancelada antes de sair. Você continua onde estava.", at: Date.now() });
      return { pedido };
    }
    this.pending.set(userId, pedido);
    this.results.delete(userId);
    for (const wake of [...this.waiters]) wake();
    return { pedido: shown(pedido) };
  }

  /** Alguém entrou na waitlist: acorda a busca do bot, que vem buscar o pedido (site/access.ts guarda até ele gravar). */
  wakeAccess(userId: string): void {
    const pedido: SiteRequest = { id: randomUUID().slice(0, 8), userId, acao: "acesso", at: Date.now() };
    this.pending.set(userId, pedido);
    this.asked.set(userId, pedido);
    for (const wake of [...this.waiters]) wake();
  }

  pendingOf(userId: string): SiteRequest | undefined {
    const request = this.pending.get(userId);
    // pedido que o bot não buscou (bot caiu logo depois) não fica pendurado
    if (request && Date.now() - request.at > REQUEST_TTL_MS) {
      this.pending.delete(userId);
      this.result({ id: request.id, userId, erro: BOT_SILENT, at: Date.now() });
      return undefined;
    }
    return request && shown(request);
  }

  resultOf(userId: string): SiteAnswer | undefined {
    return this.results.get(userId);
  }

  /** O bot buscou: os pedidos saem da fila (cada um é feito uma vez), até o tanto que ele lê por vez. */
  take(): SiteRequest[] {
    this.polledAt = Date.now();
    const list = [...this.pending.values()].filter((request) => Date.now() - request.at <= REQUEST_TTL_MS).slice(0, MAX_REQUESTS);
    for (const request of list) this.pending.delete(request.userId);
    for (const userId of this.pcQueue) {
      if (list.length >= MAX_REQUESTS) break;
      this.pcQueue.delete(userId);
      const asked = this.pcAsked.get(userId);
      if (asked && Date.now() - asked.at <= REQUEST_TTL_MS) list.push(asked);
    }
    for (const panel of this.panels.values()) {
      if (list.length >= MAX_REQUESTS) break;
      if (!panel.queued) continue;
      panel.queued = false;
      list.push(panel.request);
    }
    if (list.length) this.sent = list;
    return list;
  }

  /** O que o bot não recebeu volta para a fila (menos o que já teve resposta ou deu lugar a um pedido mais novo). */
  private requeue(): void {
    // a busca que caiu ainda pode estar pendurada aqui: ela sai de mãos vazias, sem levar o próximo pedido
    for (const drop of [...this.waiters]) drop(true);
    for (const request of this.sent) {
      const panel = this.panels.get(request.id);
      if (panel) panel.queued = true;
      else if (request.acao === "adm") continue;
      else if (request.acao === "pc" || request.acao === "mover") {
        if (this.pcAsked.get(request.userId) === request) this.pcQueue.add(request.userId);
      } else if (!this.pending.has(request.userId)) this.pending.set(request.userId, request);
    }
    this.sent = [];
  }

  /** Um pedido do painel dos donos (a rota já conferiu que é um): espera o bot responder, sem segurar os outros pedidos. */
  panel(userId: string, dados: Record<string, unknown>, signal?: AbortSignal): Promise<PanelReply> {
    const now = Date.now();
    if (!this.online(now)) return Promise.resolve({ erro: BOT_OFFLINE });
    if (this.panels.size >= PANEL_MAX) return Promise.resolve({ erro: "O painel está com muitos pedidos ao mesmo tempo. Espere um instante." });
    const request: SiteRequest = { id: PANEL_ID + randomUUID().slice(0, 12), userId, acao: "adm", dados, at: now };
    return new Promise((resolve) => {
      const done = (reply: PanelReply) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", left);
        this.panels.delete(request.id);
        resolve(reply);
      };
      const late = () => {
        if (this.panels.get(request.id)?.queued) return done({ erro: BOT_SILENT });
        timer = setTimeout(() => done({ erro: PANEL_SLOW }), PANEL_WAIT_MS - REQUEST_TTL_MS);
      };
      const left = () => done({ erro: BOT_SILENT });
      let timer = setTimeout(late, REQUEST_TTL_MS);
      signal?.addEventListener("abort", left);
      this.panels.set(request.id, { request, queued: true, done });
      for (const wake of [...this.waiters]) wake();
    });
  }

  /**
   * O PC de quem entrou (a página Pokémon Box): o que o bot respondeu há pouco (o PC ou o erro) ou, sem ele (ou com novo), um pedido ao bot,
   * esperando a resposta até waitMs. Só volta o PC do próprio userId: o site nunca pede nem guarda um PC para outra pessoa.
   * undefined: o bot ainda não respondeu (a página pergunta de novo).
   */
  async pcOf(userId: string, options: { waitMs?: number; novo?: boolean; signal?: AbortSignal } = {}): Promise<PcReply | undefined> {
    const now = Date.now();
    this.forgetPcs(now);
    const known = this.pcs.get(userId);
    let asked = this.pcAsked.get(userId);
    if (!asked && known && !options.novo && now - known.at <= PC_FRESH_MS) return known;
    if (!asked) {
      if (!this.online(now)) return { erro: BOT_OFFLINE, at: now };
      asked = this.askPc({ id: randomUUID().slice(0, 8), userId, acao: "pc", at: now });
    }
    const request = asked;
    const answered = () => {
      const reply = this.pcs.get(userId);
      return reply && reply.at >= request.at && this.pcAsked.get(userId) !== request ? reply : undefined;
    };
    const waitMs = Math.max(0, options.waitMs ?? 0);
    if (!answered() && waitMs > 0 && !options.signal?.aborted) {
      await new Promise<void>((resolve) => {
        const waiters = this.pcWaiters.get(userId) ?? new Set<() => void>();
        this.pcWaiters.set(userId, waiters);
        const wake = () => {
          clearTimeout(timer);
          waiters.delete(wake);
          if (!waiters.size) this.pcWaiters.delete(userId);
          options.signal?.removeEventListener("abort", wake);
          resolve();
        };
        const timer = setTimeout(wake, waitMs);
        waiters.add(wake);
        options.signal?.addEventListener("abort", wake);
      });
    }
    const reply = answered();
    if (reply) return reply;
    // o bot não buscou ou não respondeu a tempo (caiu ou está reiniciando): o pedido não fica pendurado
    if (this.pcAsked.get(userId) === request && Date.now() - request.at > REQUEST_TTL_MS) {
      this.pcAsked.delete(userId);
      this.pcQueue.delete(userId);
      return { erro: BOT_SILENT, at: Date.now() };
    }
    return undefined;
  }

  private askPc(request: SiteRequest): SiteRequest {
    this.pcAsked.set(request.userId, request);
    this.pcQueue.add(request.userId);
    for (const wake of [...this.waiters]) wake();
    return request;
  }

  /**
   * Muda um Pokémon de lugar na Box: um pedido por vez de cada jogador, na mesma fila do PC. A resposta é a do pcOf (os
   * PCs de depois, com o aviso ou o motivo de não ter ido); aqui só volta o erro de um pedido que nem saiu.
   */
  move(userId: string, body: unknown): { erro: string } | undefined {
    const { ref, de, para, alvo } = (body ?? {}) as Record<string, unknown>;
    const place = parsePlace(para);
    const known = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9]{1,8}$/.test(value);
    if (!known(ref) || (de !== "kanto" && de !== "hoenn") || !place || (alvo !== undefined && !known(alvo))) return { erro: "Atualize a página e escolha o Pokémon de novo." };
    const now = Date.now();
    const asked = this.pcAsked.get(userId);
    if (asked && now - asked.at <= REQUEST_TTL_MS) return { erro: "O bot ainda está cuidando do seu PC. Tente de novo em instantes." };
    if (!this.online(now)) return { erro: BOT_OFFLINE };
    this.pcs.delete(userId);
    this.askPc({ id: randomUUID().slice(0, 8), userId, acao: "mover", ref, de, para: place, ...(alvo ? { alvo } : {}), at: now });
    return undefined;
  }

  /**
   * A resposta de um pedido do PC: vale só se o id é o do pedido em andamento daquele mesmo jogador (uma resposta com o
   * id de um e o userId de outro não entra). undefined: não é resposta de PC; false: era de PC, mas não vale.
   */
  private answerPc(result: SiteResult): boolean | undefined {
    const asked = [...this.pcAsked.values()].find((request) => request.id === result.id);
    if (!asked) return result.pc !== undefined ? false : undefined;
    if (asked.userId !== result.userId) return false;
    const now = Date.now();
    const pc = result.pc !== undefined ? parsePc(result.pc) : undefined;
    const erro = typeof result.erro === "string" ? result.erro.slice(0, 300) : "O bot não conseguiu abrir o PC agora. Tente de novo.";
    this.pcAsked.delete(asked.userId);
    this.pcQueue.delete(asked.userId);
    const hoenn = pc && result.hoenn !== undefined ? parsePc(result.hoenn) : undefined;
    const line = (value: unknown) => (typeof value === "string" && asked.acao === "mover" ? value.slice(0, 300) : undefined);
    const [aviso, recusa] = [line(result.aviso), line(result.recusa)];
    this.pcs.set(asked.userId, pc ? { pc, ...(hoenn ? { hoenn } : {}), ...(aviso ? { aviso } : {}), ...(recusa ? { recusa } : {}), at: now } : { erro, at: now });
    for (const wake of [...(this.pcWaiters.get(asked.userId) ?? [])]) wake();
    this.forgetPcs(now);
    return true;
  }

  /** O PC não fica na memória do site: some 2 minutos depois de chegar. */
  private forgetPcs(now: number): void {
    for (const [userId, reply] of this.pcs) if (now - reply.at > PC_KEEP_MS) this.pcs.delete(userId);
  }

  /** As respostas do bot. */
  answer(body: unknown): number {
    const list = (body as { resultados?: unknown })?.resultados;
    if (!Array.isArray(list)) return 0;
    let count = 0;
    for (const entry of list.slice(0, 200)) {
      const result = (entry ?? {}) as Partial<SiteResult>;
      if (typeof result.id !== "string" || typeof result.userId !== "string") continue;
      this.sent = this.sent.filter((request) => request.id !== result.id);
      if (result.id.startsWith(PANEL_ID)) {
        const panel = this.panels.get(result.id);
        if (panel?.request.userId !== result.userId) continue;
        panel.done({ ...(typeof result.erro === "string" ? { erro: result.erro.slice(0, 600) } : {}), ...(typeof result.aviso === "string" ? { aviso: result.aviso.slice(0, 600) } : {}), ...(result.adm !== undefined ? { adm: result.adm } : {}) });
        count++;
        continue;
      }
      const pc = this.answerPc(result as SiteResult);
      if (pc !== undefined) {
        if (pc) count++;
        continue;
      }
      this.result({
        id: result.id,
        userId: result.userId,
        ...(typeof result.erro === "string" ? { erro: result.erro.slice(0, 300) } : {}),
        ...(typeof result.aviso === "string" ? { aviso: result.aviso.slice(0, 300) } : {}),
        ...(typeof result.link === "string" && /^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/.test(result.link) ? { link: result.link } : {}),
        at: Date.now(),
      });
      count++;
    }
    return count;
  }
}
