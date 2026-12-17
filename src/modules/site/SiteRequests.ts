import type { Logger } from "../../core/logger.js";

/** Um pedido feito no site por quem entrou com o Discord (a viagem roda no bot, então o bot busca e faz). */
export interface SiteRequest {
  id: string;
  userId: string;
  acao: "partir" | "cancelar" | "continuar" | "repel" | "fila" | "limparfila" | "visual";
  lugar?: string;
  item?: string;
  /** O trajeto escolhido (menos mato ou sem treinadores); sem ele, o mais rápido. */
  via?: "mato" | "treinadores";
  at: number;
}

export interface SiteResult {
  id: string;
  userId: string;
  erro?: string;
  aviso?: string;
}

const ACTIONS = new Set(["partir", "cancelar", "continuar", "repel", "fila", "limparfila", "visual"]);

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
        ...(request.via === "mato" || request.via === "treinadores" ? { via: request.via } : {}),
        at: Number(request.at) || Date.now(),
      },
    ];
  });
}

/**
 * O bot pergunta ao site, a cada poucos segundos, se há pedidos novos (o site não precisa achar o bot, e se o site
 * cair o bot segue normal). Cada pedido é feito uma vez e a resposta volta para o site mostrar.
 */
export class SiteRequests {
  private timer: ReturnType<typeof setInterval> | undefined;
  private busy = false;
  private lastWarning = 0;

  constructor(
    private readonly options: { url: string; token: string; logger: Logger; handle(request: SiteRequest): Promise<Omit<SiteResult, "id" | "userId">>; intervalMs?: number; fetch?: typeof fetch },
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), this.options.intervalMs ?? 3000);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private endpoint(path: string): string {
    return this.options.url.replace(/\/$/, "") + path;
  }

  /** Busca os pedidos, faz um por um e devolve as respostas. Quantos foram feitos. */
  async poll(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    try {
      const doFetch = this.options.fetch ?? fetch;
      const headers = { authorization: "Bearer " + this.options.token, "content-type": "application/json" };
      const response = await doFetch(this.endpoint("/api/bot/pedidos"), { headers, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error("O site respondeu " + response.status);
      const requests = parseRequests(await response.json());
      if (!requests.length) return 0;
      const results: SiteResult[] = [];
      for (const request of requests) {
        const result = await this.options.handle(request).catch((error: unknown) => {
          this.options.logger.warn("Pedido do site falhou", error);
          return { erro: "O bot não conseguiu fazer isso agora. Tente de novo." };
        });
        results.push({ id: request.id, userId: request.userId, ...result });
      }
      await doFetch(this.endpoint("/api/bot/resultados"), { method: "POST", headers, body: JSON.stringify({ resultados: results }), signal: AbortSignal.timeout(10_000) });
      return requests.length;
    } catch (error) {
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
