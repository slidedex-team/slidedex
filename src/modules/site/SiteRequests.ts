import type { Logger } from "../../core/logger.js";
import type { RegionId } from "../../domain/games.js";
import type { SitePc } from "./pc.js";
import type { BoxPlace } from "./transfer.js";
import { parsePcSpot } from "../trainers/pcSlots.js";

/** Um pedido feito no site por quem entrou com o Discord (a viagem roda no bot, então o bot busca e faz). */
export interface SiteRequest {
  id: string;
  userId: string;
  /**
   * "pc": a página Pokémon Box pede o PC de quem entrou.
   * "mover": leva um Pokémon para outro lugar da Box, no mesmo save ou no da outra região (modules/site/transfer.ts).
   * "batalhar" e "trocar": o convite para outro treinador do mapa (commands/battle/siteMeet.ts).
   * "versao": a escolha da versão do save (commands/game/edition.ts), com ela em item.
   * "acesso": alguém entrou na waitlist (o bot busca na hora, sem esperar os 5 minutos).
   * "adm": o painel dos donos (commands/admin/panel.ts), com o que ele pede em dados.
   */
  acao: "partir" | "cancelar" | "continuar" | "repel" | "fila" | "limparfila" | "visual" | "versao" | "pc" | "mover" | "batalhar" | "trocar" | "acesso" | "adm";
  /** O que o painel dos donos leu ou mandou fazer. O bot confere cada campo. */
  dados?: Record<string, unknown>;
  /** Quem é chamado para a batalha ou a troca (o ID do Discord, que não volta para o navegador), e o formato da batalha. */
  com?: string;
  formato?: "single" | "double";
  /** O Pokémon que muda de lugar, o save de onde ele sai, para onde vai e quem a pessoa viu lá (sem ninguém: vaga livre). */
  ref?: string;
  de?: RegionId;
  para?: BoxPlace;
  alvo?: string;
  lugar?: string;
  item?: string;
  /** O trajeto escolhido (menos mato, sem treinadores ou enfrentando todos); sem ele, o mais rápido. */
  via?: "mato" | "treinadores" | "desafiar";
  at: number;
}

export interface SiteResult {
  id: string;
  userId: string;
  erro?: string;
  aviso?: string;
  /** A mensagem do Discord onde o convite abriu. */
  link?: string;
  /** A resposta do pedido "pc" e do "mover": o PC de quem pediu (com os dois saves, o de Kanto e o de Hoenn). */
  pc?: SitePc;
  hoenn?: SitePc;
  /** O Pokémon não mudou de lugar: o motivo. */
  recusa?: string;
  /** A resposta do painel dos donos: só vai para o dono que pediu. */
  adm?: unknown;
}

/** Espera ms (ou até o stop). */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    signal.addEventListener("abort", wake);
  });
}

const ACTIONS = new Set(["partir", "cancelar", "continuar", "repel", "fila", "limparfila", "visual", "versao", "pc", "mover", "batalhar", "trocar", "acesso", "adm"]);
const VIAS = new Set(["mato", "treinadores", "desafiar"]);

/** Um lugar da Box que veio de fora: o save e a vaga. */
export function parsePlace(value: unknown): BoxPlace | undefined {
  const save = (value as { save?: unknown } | null | undefined)?.save;
  const spot = parsePcSpot(value);
  return spot && (save === "kanto" || save === "hoenn") ? { save, ...spot } : undefined;
}

/** Quanto cabe num pedido do painel dos donos (o aviso aos servidores é o maior). */
export const MAX_PANEL = 12_000;

/** O pedido do painel, se é um objeto que cabe. */
export function parsePanel(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) && JSON.stringify(value).length <= MAX_PANEL ? (value as Record<string, unknown>) : undefined;
}

/** Quantos pedidos vão em cada busca. */
export const MAX_REQUESTS = 200;

/** Confere o que veio do site (o bot não confia em nada além do formato). */
export function parseRequests(body: unknown): SiteRequest[] {
  const list = (body as { pedidos?: unknown })?.pedidos;
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_REQUESTS).flatMap((entry): SiteRequest[] => {
    const request = (entry ?? {}) as Partial<SiteRequest>;
    if (typeof request.id !== "string" || typeof request.userId !== "string" || !/^\d{5,25}$/.test(request.userId) || !ACTIONS.has(String(request.acao))) return [];
    return [
      {
        id: request.id.slice(0, 40),
        userId: request.userId,
        acao: request.acao!,
        ...(typeof request.lugar === "string" ? { lugar: request.lugar.slice(0, 60) } : {}),
        ...(typeof request.item === "string" ? { item: request.item.slice(0, 40) } : {}),
        ...(request.via && VIAS.has(request.via) ? { via: request.via } : {}),
        ...(typeof request.com === "string" && /^\d{5,25}$/.test(request.com) ? { com: request.com } : {}),
        ...(request.formato === "single" || request.formato === "double" ? { formato: request.formato } : {}),
        ...(typeof request.ref === "string" ? { ref: request.ref.slice(0, 8) } : {}),
        ...(request.de === "kanto" || request.de === "hoenn" ? { de: request.de } : {}),
        ...(typeof request.alvo === "string" ? { alvo: request.alvo.slice(0, 8) } : {}),
        ...(((para) => (para ? { para } : {}))(parsePlace(request.para))),
        ...(((dados) => (dados ? { dados } : {}))(request.acao === "adm" ? parsePanel(request.dados) : undefined)),
        at: Number(request.at) || Date.now(),
      },
    ];
  });
}

/** O motivo de o site não ter atendido, numa linha só (o erro do fetch vem com a pilha inteira e a causa dentro). */
export function siteFailure(error: unknown): string {
  const { name, message, cause } = error as Error & { cause?: { code?: string; message?: string } };
  if (name === "TimeoutError") return "ele não respondeu a tempo";
  if (error instanceof SyntaxError) return "a resposta não veio em JSON";
  const reason = cause?.code ?? cause?.message;
  return reason ? "a conexão caiu: " + reason : String(message).split("\n")[0]!;
}

/** Quanto uma resposta espera o site voltar: depois disso, a página de quem pediu já desistiu dela. */
const ANSWER_TTL_MS = 60_000;

/**
 * Os pedidos feitos no site chegam ao bot na hora: o bot deixa uma busca pendurada no site (long-poll), que o site
 * responde assim que entra um pedido (ou vazia depois de uns 25 s, e o bot pendura outra). O site não precisa achar o
 * bot, e se o site cair o bot segue normal e tenta de novo. Cada pedido é feito uma vez e a resposta volta para o site: se
 * a entrega se perdeu no caminho, o bot pede de novo (repetir), e a resposta que o site não recebeu vai antes da próxima
 * busca.
 */
export class SiteRequests {
  private running = false;
  private controller: AbortController | undefined;
  private busy = false;
  private lastWarning = 0;
  /** A última busca falhou (o site fora do ar ou reiniciando). */
  private failed = false;
  /** A última busca não chegou inteira: o site pode ter entregado pedidos que o bot não viu. */
  private lost = false;
  /** Os pedidos que o bot já começou (os últimos): o que chegar repetido não é feito de novo. */
  private readonly done = new Set<string>();
  /** As respostas que o site ainda não recebeu. */
  private unsent: { at: number; result: SiteResult }[] = [];
  private looping: Promise<void> = Promise.resolve();
  /** Os pedidos do painel dos donos em andamento: um backup ou um presente para todos demora, e ninguém espera por eles. */
  private readonly panels = new Set<Promise<void>>();

  constructor(
    private readonly options: {
      url: string;
      token: string;
      logger: Logger;
      handle(request: SiteRequest): Promise<Omit<SiteResult, "id" | "userId">>;
      /** Quanto a busca fica pendurada no site esperando um pedido. */
      waitMs?: number;
      /** Pausa entre buscas quando o site responde na hora sem esperar (um site antigo, sem o long-poll). */
      intervalMs?: number;
      fetch?: typeof fetch;
    },
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.controller = new AbortController();
    this.looping = this.loop(this.controller.signal);
  }

  /** Para de buscar e espera o pedido que já começou terminar e a resposta dele sair (até timeoutMs). */
  async stop(timeoutMs = 5000): Promise<void> {
    this.running = false;
    this.controller?.abort();
    this.controller = undefined;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([Promise.all([this.looping, ...this.panels]), new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
    clearTimeout(timer);
  }

  private async loop(signal: AbortSignal): Promise<void> {
    let backoff = 0;
    while (!signal.aborted) {
      const started = Date.now();
      const handled = await this.poll(this.options.waitMs ?? 25_000, signal);
      if (signal.aborted) break;
      backoff = this.failed ? Math.min(15_000, backoff ? backoff * 2 : 1000) : 0;
      const pause = backoff || (!handled && Date.now() - started < 500 ? (this.options.intervalMs ?? 2000) : 0);
      if (pause) await sleep(pause, signal);
    }
  }

  private endpoint(path: string): string {
    return this.options.url.replace(/\/$/, "") + path;
  }

  private request(path: string, init: RequestInit): Promise<Response> {
    return (this.options.fetch ?? fetch)(this.endpoint(path), { ...init, headers: { authorization: "Bearer " + this.options.token, "content-type": "application/json" } });
  }

  private async search(waitMs: number, signal?: AbortSignal): Promise<SiteRequest[]> {
    const timeout = AbortSignal.timeout(waitMs + 10_000);
    const query = [...(waitMs ? ["espera=" + waitMs] : []), ...(this.lost ? ["repetir=1"] : [])].join("&");
    this.lost = true;
    const response = await this.request("/api/bot/pedidos" + (query ? "?" + query : ""), { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response.ok) throw new Error("ele respondeu " + response.status);
    const requests = parseRequests(await response.json());
    this.lost = false;
    return requests.filter((request) => !this.done.has(request.id));
  }

  /** Entrega as respostas que faltam; se o site não receber, elas ficam para a próxima vez. */
  private async deliver(): Promise<void> {
    this.unsent = this.unsent.filter(({ at }) => Date.now() - at < ANSWER_TTL_MS);
    const batch = this.unsent;
    if (!batch.length) return;
    const response = await this.request("/api/bot/resultados", { method: "POST", body: JSON.stringify({ resultados: batch.map(({ result }) => result) }), signal: AbortSignal.timeout(10_000) });
    // o site leu e não aceitou: mandar igual de novo só seguraria os próximos pedidos
    if (response.ok || response.status === 400 || response.status === 413) this.unsent = this.unsent.filter((entry) => !batch.includes(entry));
    if (!response.ok) throw new Error("ele respondeu " + response.status + " às respostas");
  }

  private async run(request: SiteRequest): Promise<SiteResult> {
    const result = await this.options.handle(request).catch((error: unknown) => {
      this.options.logger.warn("Pedido do site falhou", error);
      return { erro: "O bot não conseguiu fazer isso agora. Tente de novo." };
    });
    return { id: request.id, userId: request.userId, ...result };
  }

  /** Faz o pedido do painel por fora da fila e entrega assim que termina (se o site cair, a resposta vai na próxima busca). */
  private runPanel(request: SiteRequest): void {
    const task: Promise<void> = this.run(request)
      .then((result) => {
        this.unsent.push({ at: Date.now(), result });
        return this.deliver();
      })
      .catch(() => {})
      .finally(() => this.panels.delete(task));
    this.panels.add(task);
  }

  /** Busca os pedidos (esperando até waitMs por um), faz cada um e devolve as respostas. Quantos foram feitos. */
  async poll(waitMs = 0, signal?: AbortSignal): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    try {
      await this.deliver();
      const requests = await this.search(waitMs, signal);
      this.failed = false;
      if (!requests.length) return 0;
      for (const request of requests) this.done.add(request.id);
      for (const id of [...this.done].slice(0, -1000)) this.done.delete(id);
      // o site guarda só o último pedido de viagem de cada jogador, mais os do PC (cada um entra na vez do jogador no bot)
      for (const request of requests) if (request.acao === "adm") this.runPanel(request);
      const results = await Promise.all(requests.filter((request) => request.acao !== "adm").map((request) => this.run(request)));
      const at = Date.now();
      this.unsent.push(...results.map((result) => ({ at, result })));
      await this.deliver();
      return requests.length;
    } catch (error) {
      if (signal?.aborted) return 0;
      this.failed = true;
      // o site fora do ar não enche o log: um aviso a cada 10 minutos
      if (Date.now() - this.lastWarning > 600_000) {
        this.lastWarning = Date.now();
        this.options.logger.warn("Não consegui falar com o site para fazer os pedidos dele (" + siteFailure(error) + "). Tento de novo sozinho.");
      }
      return 0;
    } finally {
      this.busy = false;
    }
  }
}
