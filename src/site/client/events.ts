import { useEffect } from "react";
import { toast } from "./components/Toasts.js";
import { clockAt } from "./format.js";
import { useLiveEvent } from "./hooks/useLive.js";
import { useQuery } from "./hooks/useQuery.js";
import { showPlaceOnMap } from "./map/index.js";
import { navigate } from "./router.js";

/** Um evento do jogo como o site mostra (o de agora ou um da agenda). */
export interface GameEventView {
  tipo: "surto" | "brilho" | "experiencia";
  nome: string;
  emoji: string;
  efeito: string;
  inicio: number;
  fim: number;
  especie?: { slug: string; nome: string };
  lugar?: { nome: string; mapa: string | null };
}

export interface GameEvents {
  agora: GameEventView | null;
  proximos: GameEventView[];
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
/** "hoje às 19:00", "amanhã às 12:00" ou "sábado às 12:00". */
export function whenOf(time: number, now = Date.now()): string {
  const day = (value: number) => new Date(value).toDateString();
  const label = day(time) === day(now) ? "hoje" : day(time) === day(now + 86_400_000) ? "amanhã" : WEEKDAYS[new Date(time).getDay()]!;
  return label + " às " + clockAt(time);
}

/** O evento de agora e os próximos, que se atualizam sozinhos quando um evento começa ou acaba. */
export function useGameEvents(): GameEvents | undefined {
  const { data, reload } = useQuery<GameEvents>("/api/evento");
  useLiveEvent("feed", (entry) => {
    if (entry.evento) void reload();
  });
  useEffect(() => {
    const edge = data ? (data.agora ? data.agora.fim : data.proximos[0]?.inicio) : undefined;
    if (!edge) return;
    const timer = window.setTimeout(() => void reload(), Math.min(Math.max(1000, edge - Date.now() + 1500), 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [data, reload]);
  return data;
}

/** O aviso na hora, em qualquer tela: começou um evento (o do Surto leva ao lugar no mapa). */
export function useEventAlerts(): void {
  useLiveEvent("feed", (entry) => {
    const event = entry.evento;
    if (!event || event.fim <= Date.now()) return;
    const map = event.mapa;
    toast(event.emoji + " Começou: " + event.nome + ", até " + clockAt(event.fim) + ".", {
      icon: "sparkles",
      ms: 10_000,
      ...(map ? { action: { label: "Ver no mapa", run: () => location.pathname === "/mapa" && showPlaceOnMap(map) ? undefined : navigate("/mapa?local=" + encodeURIComponent(map)) } } : {}),
    });
  });
}
