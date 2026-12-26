import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { requestUrl, sameOrigin } from "./guard.js";

/**
 * O site ao vivo: um barramento de eventos em que qualquer fonte publica (hoje o envio do bot pelo /api/sincronizar e
 * as respostas aos pedidos; depois o LISTEN/NOTIFY do banco) e um WebSocket por navegador que recebe, na hora, o que
 * mudou. Ao conectar (e a cada reconexão) o navegador recebe a foto inteira (hello) e, depois, só as diferenças.
 */

/** A versão do protocolo: o navegador com outra versão (página velha depois de um deploy) recarrega. */
export const LIVE_PROTOCOL = 1;
export const LIVE_PATH = "/api/ao-vivo";

/** O que as fontes publicam no barramento. */
export type BusEvent<Player = unknown, Result = unknown> =
  /** Jogadores que mudaram (salvaram no bot). */
  | { type: "players"; records: Player[] }
  /** A resposta do bot a um pedido feito no site (vai só para quem pediu). */
  | { type: "result"; userId: string; result: Result }
  /** Um acontecimento ao vivo (um Pokémon aparecendo, um evento do servidor); sem userId, vai para todo mundo. */
  | { type: "event"; kind: string; userId?: string; data: unknown };

export class EventBus<Player = unknown, Result = unknown> {
  private readonly listeners = new Set<(event: BusEvent<Player, Result>) => void>();

  publish(event: BusEvent<Player, Result>): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error("[site] erro ao repassar um evento ao vivo", error);
      }
    }
  }

  subscribe(listener: (event: BusEvent<Player, Result>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Servidor → navegador (todas levam v, a versão do protocolo). */
export type ServerMessage =
  | { type: "hello"; agora: number; jogadores: unknown[]; eu: unknown }
  | { type: "players"; agora: number; jogadores: unknown[] }
  | { type: "self"; eu: unknown }
  | { type: "result"; resultado: unknown }
  | { type: "event"; kind: string; data: unknown }
  | { type: "reply"; id: string; status: number; body: unknown }
  | { type: "pong"; agora: number };

/** Navegador → servidor: ações com resposta (reply com o mesmo id) e o ping para acertar o relógio. */
export type ClientMessage = { type: "action"; id: string; action: string; body: unknown } | { type: "ping" };

export function parseClientMessage(raw: string): ClientMessage | undefined {
  let message: Partial<ClientMessage & { action: unknown; id: unknown }>;
  try {
    message = JSON.parse(raw) as typeof message;
  } catch {
    return undefined;
  }
  if (message?.type === "ping") return { type: "ping" };
  if (message?.type === "action" && typeof message.id === "string" && message.id.length <= 40 && typeof message.action === "string" && message.action.length <= 40) {
    return { type: "action", id: message.id, action: message.action, body: (message as { body?: unknown }).body ?? null };
  }
  return undefined;
}

type Hello = Omit<Extract<ServerMessage, { type: "hello" }>, "type">;

/** O que o site fornece para o ao vivo (quem é, a foto inicial, o que cada evento vira para cada um e as ações). */
export interface LiveHandlers<Player, Result> {
  user(request: IncomingMessage): string | undefined;
  /** Quem pode conectar (sem isso, todo mundo); os recusados recebem 401 antes do WebSocket abrir. */
  accept?(request: IncomingMessage): boolean;
  /** Esta conta está pedindo demais (sem isso, ninguém): abrir o ao vivo monta a foto inteira do mapa. */
  busy?(userId: string): boolean;
  hello(userId: string | undefined): Hello | Promise<Hello>;
  /** As mensagens que um evento do barramento vira para quem está vendo (cada um vê os nomes que pode ver). */
  project(event: BusEvent<Player, Result>, userId: string | undefined): ServerMessage[];
  action(userId: string | undefined, action: string, body: unknown): Promise<{ status: number; body: unknown }>;
}

interface Session {
  socket: WebSocket;
  userId: string | undefined;
  alive: boolean;
  /** Mensagens desde o último ping do servidor. */
  heard: number;
}

/** Quantas páginas abertas cada conta pode ter ao vivo. */
const TABS = 20;
/** Quantas mensagens um navegador manda entre dois pings; o site manda bem menos que isso. */
const CHATTER = 400;
/** Quanto fica esperando para sair por uma conexão lenta; passou disso, ela cai e volta com a foto inteira. */
const BACKLOG = 4 * 1024 * 1024;

/** Os WebSockets dos navegadores, ligados ao barramento. */
export class LiveServer<Player = unknown, Result = unknown> {
  private readonly sessions = new Set<Session>();
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
  private readonly heartbeat: NodeJS.Timeout;
  private readonly texts = new WeakMap<ServerMessage, Buffer>();

  constructor(
    bus: EventBus<Player, Result>,
    private readonly handlers: LiveHandlers<Player, Result>,
    private readonly options: { limit?: number; tabs?: number; pingMs?: number; siteUrl?: string } = {},
  ) {
    bus.subscribe((event) => {
      for (const session of this.sessions) for (const message of this.handlers.project(event, session.userId)) this.send(session, message);
    });
    // a cada 25 s um ping: quem não respondeu o anterior caiu (celular que dormiu, rede que trocou)
    this.heartbeat = setInterval(() => {
      for (const session of this.sessions) {
        if (!session.alive) {
          session.socket.terminate();
          continue;
        }
        session.alive = false;
        session.heard = 0;
        session.socket.ping();
      }
    }, options.pingMs ?? 25_000);
    this.heartbeat.unref();
  }

  get size(): number {
    return this.sessions.size;
  }

  /** Alguém com a página aberta passa no teste. */
  some(test: (userId: string | undefined) => boolean): boolean {
    return [...this.sessions].some((session) => test(session.userId));
  }

  /** O upgrade do http para WebSocket em /api/ao-vivo (só do próprio site: o Origin tem que ser o mesmo host). */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (requestUrl(request)?.pathname !== LIVE_PATH) return false;
    // quem foi recusado e já desligou: sem isto, o erro da conexão derrubaria o site
    socket.on("error", () => socket.destroy());
    const sameHost = sameOrigin(request.headers, this.options.siteUrl);
    if (!sameHost || this.sessions.size >= (this.options.limit ?? 5000)) {
      socket.end("HTTP/1.1 " + (sameHost ? "503 Service Unavailable" : "403 Forbidden") + "\r\nConnection: close\r\n\r\n");
      return true;
    }
    if (this.handlers.accept && !this.handlers.accept(request)) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nCache-Control: private, no-store\r\nConnection: close\r\n\r\n");
      return true;
    }
    const userId = this.handlers.user(request);
    if (userId && (this.handlers.busy?.(userId) || [...this.sessions].filter((session) => session.userId === userId).length >= (this.options.tabs ?? TABS))) {
      socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
      return true;
    }
    this.wss.handleUpgrade(request, socket, head, (ws) => this.open(ws, userId));
    return true;
  }

  private open(socket: WebSocket, userId: string | undefined): void {
    const session: Session = { socket, userId, alive: true, heard: 0 };
    this.sessions.add(session);
    socket.on("pong", () => (session.alive = true));
    socket.on("close", () => this.sessions.delete(session));
    socket.on("error", () => this.sessions.delete(session));
    socket.on("message", (data: RawData) => void this.receive(session, data));
    const hello = this.handlers.hello(userId);
    if (hello instanceof Promise) hello.then((ready) => this.send(session, { type: "hello", ...ready }), () => socket.terminate());
    else this.send(session, { type: "hello", ...hello });
  }

  private async receive(session: Session, data: RawData): Promise<void> {
    session.alive = true;
    if (++session.heard > CHATTER) return session.socket.close(1008);
    const message = parseClientMessage(data.toString());
    if (!message) return;
    if (message.type === "ping") {
      this.send(session, { type: "pong", agora: Date.now() });
      return;
    }
    const reply = await this.handlers.action(session.userId, message.action, message.body).catch(() => ({ status: 500, body: { erro: "Não deu para fazer isso agora." } }));
    this.send(session, { type: "reply", id: message.id, ...reply });
  }

  private send(session: Session, message: ServerMessage): void {
    if (session.socket.bufferedAmount > BACKLOG) return session.socket.terminate();
    if (session.socket.readyState !== session.socket.OPEN) return;
    // a mesma mensagem para muita gente vira texto uma vez só
    let text = this.texts.get(message);
    if (!text) this.texts.set(message, (text = Buffer.from(JSON.stringify({ v: LIVE_PROTOCOL, ...message }))));
    session.socket.send(text, { binary: false });
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const session of this.sessions) session.socket.terminate();
    this.wss.close();
  }
}

/** Liga o ao vivo ao servidor http (o upgrade de /api/ao-vivo; os outros upgrades são recusados). */
export function attachLive(server: Server, live: { upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean }): void {
  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      if (!live.upgrade(request, socket, head)) socket.destroy();
    } catch (error) {
      console.error("[site] erro ao abrir o ao vivo", error);
      socket.destroy();
    }
  });
}
