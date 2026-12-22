import { useEffect, useState } from "react";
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

/** Uma aparição do servidor de agora: o Pokémon que todo mundo do servidor pode enfrentar, com o HP que sobrou. */
export interface SightingView {
  id: string;
  guildId: string;
  especie: number;
  nivel: number;
  shiny?: boolean;
  lugar: string;
  mapa: string;
  hp: number;
  fim: number;
  batalhando?: boolean;
  /** é o chefe da raid: quando ela abre e quantos treinadores estão na batalha */
  raid?: boolean;
  inicio?: number;
  treinadores?: number;
  slug: string;
  nome: string;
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

/** As aparições de agora dos seus servidores, que mudam ao vivo (o HP baixa a cada batalha). */
export function useSightings(): SightingView[] {
  const { data, reload } = useQuery<{ aparicoes: SightingView[] }>("/api/aparicoes");
  const [live, setLive] = useState<SightingView[] | undefined>(undefined);
  useLiveEvent("event", (event) => {
    if (event.kind === "aparicoes" && Array.isArray(event.data)) setLive(event.data as SightingView[]);
  });
  const list = (live ?? data?.aparicoes ?? []).filter((sighting) => sighting.fim > Date.now());
  const edge = list.length ? Math.min(...list.map((sighting) => sighting.fim)) : undefined;
  useEffect(() => {
    if (!edge) return;
    const timer = window.setTimeout(() => {
      setLive(undefined);
      void reload();
    }, Math.min(Math.max(1000, edge - Date.now() + 1500), 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [edge, reload]);
  return list;
}

/** O aviso na hora, em qualquer tela: começou um evento ou uma aparição (o lugar dele fica a um clique no mapa). */
export function useEventAlerts(): void {
  useLiveEvent("feed", (entry) => {
    const alert = entry.alerta;
    if (alert) toast(alert.aviso, { icon: "trophy", ms: 10_000, ...(location.pathname === alert.link ? {} : { action: { label: alert.botao, run: () => navigate(alert.link) } }) });
  });
  useLiveEvent("feed", (entry) => {
    const event = entry.evento;
    if (!event || event.fim <= Date.now()) return;
    const map = event.mapa;
    toast(event.aviso ?? event.emoji + " Começou: " + event.nome + ", até " + clockAt(event.fim) + ".", {
      icon: "sparkles",
      ms: 10_000,
      ...(map ? { action: { label: "Ver no mapa", run: () => location.pathname === "/mapa" && showPlaceOnMap(map) ? undefined : navigate("/mapa?local=" + encodeURIComponent(map)) } } : {}),
    });
  });
}
