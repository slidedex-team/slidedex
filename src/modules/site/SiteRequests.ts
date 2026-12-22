import type { Logger } from "../../core/logger.js";
import { parsePcSpot, type PcSpot } from "../trainers/pcSlots.js";
import type { SitePc } from "./pc.js";

/** Um pedido feito no site por quem entrou com o Discord (a viagem roda no bot, então o bot busca e faz). */
export interface SiteRequest {
  id: string;
  userId: string;
  /**
   * "pc": a página Pokémon Box pede o PC de quem entrou (só leitura). "pcmover", "pcnome" e "pcpapel": as escritas da
   * página (mover um Pokémon, dar nome a uma caixa, trocar o papel de parede), cada uma com a versão do PC que a pessoa viu.
   * "acesso": alguém entrou na waitlist (o bot busca na hora, sem esperar os 5 minutos).
   */
  acao: "partir" | "cancelar" | "continuar" | "repel" | "fila" | "limparfila" | "visual" | "pc" | "acesso" | PcWriteAction;
  lugar?: string;
  item?: string;
  /** O trajeto escolhido (menos mato, sem treinadores ou enfrentando todos); sem ele, o mais rápido. */
  via?: "mato" | "treinadores" | "desafiar";
  /** As escritas do PC: a versão que a pessoa viu (pcVersion), de onde e para onde, e o Pokémon que ela pegou (ref). */
  versao?: string;
  de?: PcSpot;
  para?: PcSpot;
  ref?: string;
  /** A caixa (0 a 13) do nome e do papel de parede, o nome novo e o papel (0 a 15). */
  caixa?: number;
  nome?: string;
  papel?: number;
  at: number;
}

export type PcWriteAction = "pcmover" | "pcnome" | "pcpapel";
export const PC_WRITE_ACTIONS: ReadonlySet<string> = new Set<PcWriteAction>(["pcmover", "pcnome", "pcpapel"]);

/**
 * Os campos de uma escrita do PC, conferidos (do navegador para o site e do site para o bot). undefined: falta algo ou
 * veio fora do formato. O resto (se a versão bate, se a regra do jogo deixa) quem confere é o bot.
 */
export function parsePcWrite(acao: unknown, body: unknown): Pick<SiteRequest, "versao" | "de" | "para" | "ref" | "caixa" | "nome" | "papel"> | undefined {
  const input = (body ?? {}) as Record<string, unknown>;
  if (!PC_WRITE_ACTIONS.has(String(acao)) || typeof input.versao !== "string" || !/^[a-z0-9]{1,16}$/.test(input.versao)) return undefined;
  const versao = input.versao;
  if (acao === "pcmover") {
    const de = parsePcSpot(input.de);
    const para = parsePcSpot(input.para);
    const ref = input.ref;
    if (!de || !para || typeof ref !== "string" || !/^[a-z0-9]{1,8}$/.test(ref)) return undefined;
    return { versao, de, para, ref };
  }
  const caixa = input.caixa;
  if (!Number.isInteger(caixa) || (caixa as number) < 0 || (caixa as number) > 13) return undefined;
  if (acao === "pcnome") return typeof input.nome === "string" ? { versao, caixa: caixa as number, nome: input.nome.slice(0, 40) } : undefined;
  const papel = input.papel;
  return Number.isInteger(papel) && (papel as number) >= 0 && (papel as number) <= 15 ? { versao, caixa: caixa as number, papel: papel as number } : undefined;
}

export interface SiteResult {
  id: string;
  userId: string;
  erro?: string;
  aviso?: string;
  /** A resposta do pedido "pc": o PC de quem pediu. */
  pc?: SitePc;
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

const ACTIONS = new Set(["partir", "cancelar", "continuar", "repel", "fila", "limparfila", "visual", "pc", "acesso", ...PC_WRITE_ACTIONS]);
const VIAS = new Set(["mato", "treinadores", "desafiar"]);

/** Confere o que veio do site (o bot não confia em nada além do formato). */
export function parseRequests(body: unknown): SiteRequest[] {
  const list = (body as { pedidos?: unknown })?.pedidos;
  if (!Array.isArray(list)) return [];
  return list.slice(0, 200).flatMap((entry): SiteRequest[] => {
    const request = (entry ?? {}) as Partial<SiteRequest>;
    if (typeof request.id !== "string" || typeof request.userId !== "string" || !/^\d{5,25}$/.test(request.userId) || !ACTIONS.has(String(request.acao))) return [];
    const write = PC_WRITE_ACTIONS.has(String(request.acao)) ? parsePcWrite(request.acao, request) : undefined;
    if (PC_WRITE_ACTIONS.has(String(request.acao)) && !write) return [];
    return [
      {
        id: request.id.slice(0, 40),
        userId: request.userId,
        acao: request.acao!,
        ...(typeof request.lugar === "string" ? { lugar: request.lugar.slice(0, 60) } : {}),
        ...(typeof request.item === "string" ? { item: request.item.slice(0, 40) } : {}),
        ...(request.via && VIAS.has(request.via) ? { via: request.via } : {}),
        ...write,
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
