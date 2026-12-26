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
   */
  acao: "partir" | "cancelar" | "continuar" | "repel" | "fila" | "limparfila" | "visual" | "versao" | "pc" | "mover" | "batalhar" | "trocar" | "acesso";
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

const ACTIONS = new Set(["partir", "cancelar", "continuar", "repel", "fila", "limparfila", "visual", "versao", "pc", "mover", "batalhar", "trocar", "acesso"]);
const VIAS = new Set(["mato", "treinadores", "desafiar"]);

/** Um lugar da Box que veio de fora: o save e a vaga. */
export function parsePlace(value: unknown): BoxPlace | undefined {
  const save = (value as { save?: unknown } | null | undefined)?.save;
  const spot = parsePcSpot(value);
  return spot && (save === "kanto" || save === "hoenn") ? { save, ...spot } : undefined;
}

/** Confere o que veio do site (o bot não confia em nada além do formato). */
export function parseRequests(body: unknown): SiteRequest[] {
  const list = (body as { pedidos?: unknown })?.pedidos;
  if (!Array.isArray(list)) return [];
  return list.slice(0, 200).flatMap((entry): SiteRequest[] => {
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
        at: Number(request.at) || Date.now(),
      },
    ];
  });
}

/**
 * Os pedidos feitos no site chegam ao bot na hora: o bot deixa uma busca pendurada no site (long-poll), que o site
 * responde assim que entra um pedido (ou vazia depois de uns 25 s, e o bot pendura outra). O site não precisa achar o
 * bot, e se o site cair o bot segue normal e tenta de novo. Cada pedido é feito uma vez e a resposta volta para o site.
 */
export class SiteRequests {
  private running = false;
  private controller: AbortController | undefined;
  private busy = false;
  private lastWarning = 0;
  /** A última busca falhou (o site fora do ar ou reiniciando). */
  private failed = false;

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
    void this.loop(this.controller.signal);
  }

  stop(): void {
    this.running = false;
    this.controller?.abort();
    this.controller = undefined;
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

  /** Busca os pedidos (esperando até waitMs por um), faz cada um e devolve as respostas. Quantos foram feitos. */
  async poll(waitMs = 0, signal?: AbortSignal): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    try {
      const doFetch = this.options.fetch ?? fetch;
      const headers = { authorization: "Bearer " + this.options.token, "content-type": "application/json" };
      const timeout = AbortSignal.timeout(waitMs + 10_000);
      const response = await doFetch(this.endpoint("/api/bot/pedidos" + (waitMs ? "?espera=" + waitMs : "")), { headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (!response.ok) throw new Error("O site respondeu " + response.status);
      const requests = parseRequests(await response.json());
      this.failed = false;
      if (!requests.length) return 0;
      // o site guarda só o último pedido de viagem de cada jogador, mais os do PC (cada um entra na vez do jogador no bot)
      const results: SiteResult[] = await Promise.all(
        requests.map(async (request) => {
          const result = await this.options.handle(request).catch((error: unknown) => {
            this.options.logger.warn("Pedido do site falhou", error);
            return { erro: "O bot não conseguiu fazer isso agora. Tente de novo." };
          });
          return { id: request.id, userId: request.userId, ...result };
        }),
      );
      await doFetch(this.endpoint("/api/bot/resultados"), { method: "POST", headers, body: JSON.stringify({ resultados: results }), signal: AbortSignal.timeout(10_000) });
      return requests.length;
    } catch (error) {
      if (signal?.aborted) return 0;
      this.failed = true;
      // o site fora do ar não enche o log: um aviso a cada 10 minutos
      if (Date.now() - this.lastWarning > 600_000) {
        this.lastWarning = Date.now();
        this.options.logger.warn("Não consegui buscar os pedidos do site", error);
      }
      return 0;
    } finally {
      this.busy = false;
    }
  }
}
