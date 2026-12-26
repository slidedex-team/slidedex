import { boot } from "./boot.js";
import { createClock } from "./clock.js";
import type { FeedEntry, Player, SelfUpdate } from "./types.js";

/**
 * O site ao vivo, a parte de rede: um WebSocket com o servidor (/api/ao-vivo) e um store dos jogadores e eventos que as
 * telas assinam. Ao conectar (e a cada reconexão) vem a foto inteira (hello); depois, só o que muda. As ações vão pelo
 * mesmo canal e voltam com resposta (reply com o mesmo id). Protocolo: src/site/live.ts.
 */
export const PROTOCOL = 1;

export interface LiveEvents {
  status: { open: boolean };
  players: { all: boolean; list: Player[] };
  self: SelfUpdate;
  result: { id: string; at: number; erro?: string; aviso?: string };
  feed: FeedEntry;
  event: { kind: string; data: unknown };
}

type Listener<K extends keyof LiveEvents> = (payload: LiveEvents[K]) => void;

const listeners = new Map<keyof LiveEvents, Set<Listener<any>>>();
/** id → jogador como o servidor manda (onde está, forma, estado, viagem). */
export const players = new Map<string, Player>();
const pending = new Map<string, { resolve: (reply: { status: number; body: any }) => void; reject: (error: Error) => void; timer: number }>();
let socket: WebSocket | null = null;
let open = false;
let started = false;
let attempt = 0;
let timer = 0;
let self: SelfUpdate | null = null;
const serverClock = createClock();
let counter = 0;

function emit<K extends keyof LiveEvents>(type: K, payload: LiveEvents[K]): void {
  for (const listener of listeners.get(type) ?? []) {
    try {
      listener(payload);
    } catch (error) {
      console.error(error);
    }
  }
}

function receive(message: any): void {
  if (message.v !== PROTOCOL) {
    // a página é de outra versão do site (houve um deploy): recarrega uma vez
    if (message.v > PROTOCOL && !sessionStorage.getItem("slidedex-live-reload")) {
      sessionStorage.setItem("slidedex-live-reload", "1");
      location.reload();
    }
    return;
  }
  sessionStorage.removeItem("slidedex-live-reload");
  if (message.agora) serverClock.hear(message.agora);
  if (message.type === "hello") {
    players.clear();
    for (const entry of message.jogadores) players.set(entry.id, entry);
    emit("players", { all: true, list: message.jogadores });
    self = message.eu ?? null;
    if (self) emit("self", self);
  } else if (message.type === "players") {
    for (const entry of message.jogadores) players.set(entry.id, entry);
    emit("players", { all: false, list: message.jogadores });
  } else if (message.type === "self") {
    self = message.eu;
    emit("self", message.eu);
  } else if (message.type === "result") emit("result", message.resultado);
  else if (message.type === "event") {
    // trocou de save no Discord com o site aberto: a página volta no mapa da outra região
    if (message.kind === "regiao") {
      if (message.data !== (boot.config.regiao ?? "kanto")) location.reload();
      return;
    }
    if (message.kind === "feed") emit("feed", message.data);
    emit("event", { kind: message.kind, data: message.data });
  } else if (message.type === "reply") {
    const waiting = pending.get(message.id);
    if (waiting) {
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      waiting.resolve({ status: message.status, body: message.body });
    }
  }
}

function connect(): void {
  clearTimeout(timer);
  if (socket && socket.readyState <= 1) return;
  const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/ao-vivo");
  socket = ws;
  ws.addEventListener("open", () => {
    open = true;
    attempt = 0;
    emit("status", { open: true });
  });
  ws.addEventListener("message", (event) => {
    let message: unknown;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    receive(message);
  });
  ws.addEventListener("close", () => {
    const was = open;
    open = false;
    for (const [id, waiting] of pending) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error("caiu"));
      pending.delete(id);
    }
    if (was) emit("status", { open: false });
    // reconecta sozinho: logo na primeira vez, depois esperando um pouco mais a cada tentativa (até 15 s)
    timer = window.setTimeout(connect, Math.min(15000, 300 * 2 ** attempt++) + Math.random() * 300);
  });
}

/** Liga o ao vivo (uma vez por página). */
export function start(): void {
  if (started || !("WebSocket" in window)) return;
  started = true;
  // de volta à aba (o celular costuma derrubar a conexão em segundo plano): reconecta na hora
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !open) connect();
  });
  window.addEventListener("online", () => !open && connect());
  connect();
}

/** Uma ação com resposta pelo WebSocket ({ status, body }); rejeita se a conexão não está aberta. */
export function request(action: string, body: unknown, timeoutMs = 10000): Promise<{ status: number; body: any }> {
  if (!open || !socket) return Promise.reject(new Error("fechado"));
  const id = String(++counter);
  const ws = socket;
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error("sem resposta"));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer: timeout });
    ws.send(JSON.stringify({ v: PROTOCOL, type: "action", id, action, body }));
  });
}

export function on<K extends keyof LiveEvents>(type: K, listener: Listener<K>): () => void {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type)!.add(listener);
  return () => listeners.get(type)!.delete(listener);
}

export const isOpen = () => open;
export const selfNow = () => self;
/** O relógio do servidor (a viagem anda por ele). */
export const clock = serverClock.now;
export const hearClock = serverClock.hear;
