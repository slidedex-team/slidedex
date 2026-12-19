import { useEffect, useState, useSyncExternalStore } from "react";
import { boot } from "../boot.js";
import * as live from "../live.js";
import type { LiveEvents } from "../live.js";
import type { Player } from "../types.js";

/** O ao vivo no React: a lista de jogadores (muda a cada passo de alguém) e se o WebSocket está aberto. */

let version = 0;
const watchers = new Set<() => void>();
let wired = false;

// a casca já traz os jogadores (GET /api/jogadores): a primeira pintura mostra quem está online, sem esperar o ao vivo
const seed = (boot.dados?.["/api/jogadores"]?.body as { jogadores?: Player[] } | undefined)?.jogadores;
for (const player of seed ?? []) if (!live.players.has(player.id)) live.players.set(player.id, player);
let snapshot: Player[] = [...live.players.values()];
let ready = Boolean(seed);

function wire(): void {
  if (wired) return;
  wired = true;
  const bump = () => {
    version++;
    snapshot = [...live.players.values()];
    for (const watcher of watchers) watcher();
  };
  live.on("players", (payload) => {
    if (payload.all) ready = true;
    bump();
  });
  live.on("status", bump);
  live.start();
}

const subscribe = (watcher: () => void) => {
  wire();
  watchers.add(watcher);
  return () => watchers.delete(watcher);
};

/** Todos os jogadores do mapa como o ao vivo mandou (com o nome só de quem divide um servidor com você). */
export function usePlayers(): Player[] {
  useSyncExternalStore(subscribe, () => version);
  return snapshot;
}

/** Se a lista de jogadores já é a de verdade (veio na casca ou do ao vivo); antes disso, as telas mostram o esqueleto. */
export function usePlayersReady(): boolean {
  useSyncExternalStore(subscribe, () => version);
  return ready;
}

/** Quantos estão jogando agora (ready: a conta já é a de verdade). */
export function useOnline(): { count: number; open: boolean; ready: boolean } {
  const players = usePlayers();
  return { count: players.filter((player) => player.online).length, open: live.isOpen(), ready };
}

/** Ouve um evento do ao vivo enquanto a tela está aberta (o "Acontecendo" novo, a resposta do bot). */
export function useLiveEvent<K extends keyof LiveEvents>(type: K, listener: (payload: LiveEvents[K]) => void): void {
  const [current] = useState(() => ({ listener }));
  current.listener = listener;
  useEffect(() => {
    wire();
    return live.on(type, (payload) => current.listener(payload));
  }, [type, current]);
}
