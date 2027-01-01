import type { Facing, TrailPoint } from "../types.js";

/** A viagem andando pelo relógio do servidor (sem DOM: os testes rodam isto no Node). */

export const FORM_OF: Record<string, string> = { b: "bike", a: "acro", s: "surf" };

export interface Spot {
  v: string;
  x: number;
  y: number;
  lado: Facing;
  forma: string;
  index: number;
  passo?: number;
  k?: number;
  stopped?: boolean;
  alto?: boolean;
  /** o que cobre os pés em cada bloco do passo de agora (o canto do bloco) */
  pes?: { x: number; y: number; m: string }[];
}

export interface Trip {
  caminho: TrailPoint[];
  saida: number;
  ate?: number;
  chegada?: number;
  /** a conversa adiantou a viagem: o tanto (ms) que o boneco ainda está atrás e desde quando ele corre para alcançar */
  lag?: { ms: number; at: number };
}

const NOT_TRIP = new Set(["visual", "versao", "acesso", "batalhar", "trocar"]);
/** O pedido (ou a resposta) é de outra coisa: o visual, a versão ou o convite para outro treinador não aparecem na viagem. */
export const otherAsk = (entry: { acao?: string } | null | undefined): boolean => NOT_TRIP.has(entry?.acao ?? "");

/** Quanto tempo o boneco leva para alcançar a viagem adiantada (corre pelo caminho em vez de pular). */
export const CATCH_UP_MS = 1500;

const lagLeft = (trip: Trip, now: number) => (trip.lag ? trip.lag.ms * Math.max(0, 1 - (now - trip.lag.at) / CATCH_UP_MS) : 0);

/**
 * A viagem nova de quem já estava viajando: se a saída ficou mais cedo pelo mesmo caminho (cada mensagem no chat adianta
 * a viagem), o boneco não pula para a frente, corre pelo caminho até alcançar. A mesma viagem de novo guarda a corrida.
 */
export function carryLag(before: Trip | null | undefined, next: Trip, now: number): void {
  const a = before?.caminho?.[0];
  const b = next.caminho?.[0];
  if (!before || !a || !b || a.v !== b.v || a.x !== b.x || a.y !== b.y || next.saida > before.saida) return;
  const left = lagLeft(before, now);
  const ms = before.saida - next.saida + left;
  if (ms > 0) next.lag = { ms, at: now };
}

/** Onde está quem viaja agora (pelo relógio do servidor): o ponto do caminho, entre dois blocos, o lado e a forma. */
export function pathSpot(trip: Trip, now: number): Spot | null {
  const path = trip.caminho;
  if (!path?.length) return null;
  const elapsed = Math.max(0, Math.min(now, trip.ate || now) - trip.saida - lagLeft(trip, now));
  let index = 0;
  while (index + 1 < path.length && path[index + 1]!.t <= elapsed) index++;
  const from = path[index]!;
  const to = path[index + 1];
  const spot: Spot = { v: from.v, x: from.x, y: from.y, lado: "down", forma: FORM_OF[from.a ?? ""] ?? "", index };
  if (to && to.v === from.v && !to.g && to.t > from.t) {
    const k = Math.min(1, Math.max(0, (elapsed - from.t) / (to.t - from.t)));
    spot.x = from.x + (to.x - from.x) * k;
    spot.y = from.y + (to.y - from.y) * k;
    spot.lado = Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? (to.x > from.x ? "right" : "left") : to.y < from.y ? "up" : "down";
    spot.forma = FORM_OF[to.a ?? ""] ?? "";
    spot.passo = (to.t - from.t) / Math.max(1, (to.s ?? index + 1) - (from.s ?? index));
    spot.k = k;
  }
  if (from.e || (spot.k !== undefined && to?.e)) spot.alto = true;
  const covers = [from, ...(spot.k !== undefined && to ? [to] : [])].flatMap((point) => (point.m ? [{ x: point.x - 8, y: point.y - 8, m: point.m }] : []));
  if (covers.length) spot.pes = covers;
  spot.stopped = Boolean(trip.ate && now >= trip.ate && (!trip.chegada || trip.ate < trip.chegada - 1000));
  return spot;
}

