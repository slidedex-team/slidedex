import type { Facing, Player, TrailPoint } from "../types.js";

/** Como cada jogador aparece no mapa: o desenho do boneco, o balão, e onde ele está numa viagem ou caminhada. */

// o tamanho de cada desenho, onde fica o bloco do jogador nele e quantos quadros tem a tira (/img/personagem/…)
export const FORMS: Record<string, { w: number; h: number; dx: number; dy: number; n: number }> = {
  "": { w: 16, h: 32, dx: 0, dy: -16, n: 4 },
  bike: { w: 32, h: 32, dx: -8, dy: -16, n: 4 },
  surf: { w: 32, h: 40, dx: -8, dy: -20, n: 2 },
};
export const FORM_OF: Record<string, string> = { b: "bike", s: "surf" };
export const FORM_ICON: Record<string, string> = { bike: "bike", surf: "waves" };
// o balão em cima do boneco: o que o jogador está fazendo agora (as batalhas em vermelho)
export const BALLOONS: Record<string, string> = {
  selvagem: "paw-print",
  treinador: "swords",
  jogador: "users",
  troca: "arrow-left-right",
  loja: "store",
  pc: "monitor",
  minijogo: "gamepad-2",
  lendo: "ellipsis",
  viagem: "navigation",
  parada: "hourglass",
  centro: "heart-pulse",
  mato: "sprout",
};
export const FIGHTS = new Set(["selvagem", "treinador", "jogador"]);
// um bloco a pé (16 quadros a 60 por segundo); de Bicycle e surfando, o dobro da velocidade
export const STEP_MS: Record<string, number> = { "": 267, bike: 133, surf: 133 };

/** Com visual: leaf-<código>-… ou red-<código>-… (o endereço muda com o visual) e ?v= da versão do desenho (data-look). */
export function spriteUrl(player: { menina?: boolean; visual?: string }, lado: string, forma: string, moving: boolean): string {
  const who = player.menina ? (player.visual ? "leaf-" + player.visual : "green") : player.visual ? "red-" + player.visual : "red";
  const version = player.visual && document.body.dataset.look ? "?v=" + document.body.dataset.look : "";
  return "/img/personagem/" + who + "-" + lado + (forma ? "-" + forma : "") + (moving || forma === "surf" ? "-andando" : "") + ".png" + version;
}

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
}

export interface Trip {
  caminho: TrailPoint[];
  saida: number;
  ate?: number;
  chegada?: number;
}

/** Onde está quem viaja agora (pelo relógio do servidor): o ponto do caminho, entre dois blocos, o lado e a forma. */
export function pathSpot(trip: Trip, now: number): Spot | null {
  const path = trip.caminho;
  if (!path?.length) return null;
  const elapsed = Math.max(0, Math.min(now, trip.ate || now) - trip.saida);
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
  spot.stopped = Boolean(trip.ate && now >= trip.ate && (!trip.chegada || trip.ate < trip.chegada - 1000));
  return spot;
}

/** Os passos até cada ponto do caminho (um por bloco; trocar de mapa também é um passo). */
export function stepCounts(path: TrailPoint[]): void {
  let steps = 0;
  path.forEach((point, index) => {
    const before = path[index - 1];
    if (before) steps += before.v === point.v ? Math.max(1, Math.round((Math.abs(point.x - before.x) + Math.abs(point.y - before.y)) / 16)) : 1;
    point.s = steps;
  });
}

export interface Walk {
  points: { x: number; y: number }[];
  start: number;
  step: number;
}

/**
 * O caminho bloco a bloco entre dois pontos (primeiro na horizontal, depois na vertical), cada passo no tempo do jogo
 * (mais rápido se a distância é grande, para não ficar para trás do bot). Longe demais (entrou numa porta): pula.
 */
export function walkPath(from: { x: number; y: number }, to: Player, now: number): Walk | null {
  const sx = Math.round(from.x / 16) * 16;
  const sy = Math.round(from.y / 16) * 16;
  const steps = Math.abs(to.x - sx) / 16 + Math.abs(to.y - sy) / 16;
  if (!steps || steps > 30) return null;
  const points = [{ x: from.x, y: from.y }];
  let x = sx;
  let y = sy;
  while (x !== to.x) points.push({ x: (x += Math.sign(to.x - x) * 16), y });
  while (y !== to.y) points.push({ x, y: (y += Math.sign(to.y - y) * 16) });
  return { points, start: now, step: Math.min(STEP_MS[to.forma ?? ""]!, 2500 / steps) };
}

export interface Shown {
  v: string;
  x: number;
  y: number;
  lado: Facing;
  forma: string;
  moving: boolean;
  passo?: number;
  trip?: boolean;
}

/** Onde o boneco aparece agora: o canto do bloco, o lado, a forma e se está andando. */
export function currentSpot(person: { data: Player; anim: Walk | null }, now: number, serverNow: number): Shown {
  const data = person.data;
  if (data.viagem?.caminho) {
    const spot = pathSpot(data.viagem, serverNow);
    if (spot) return { v: spot.v, x: spot.x - 8, y: spot.y - 8, lado: spot.lado, forma: spot.forma, moving: Boolean(spot.passo) && !spot.stopped, ...(spot.passo ? { passo: spot.passo } : {}), trip: true };
  }
  const anim = person.anim;
  if (anim) {
    const done = Math.max(0, (now - anim.start) / anim.step);
    const index = Math.floor(done);
    if (index < anim.points.length - 1) {
      const a = anim.points[index]!;
      const b = anim.points[index + 1]!;
      const k = done - index;
      const lado: Facing = b.x !== a.x ? (b.x > a.x ? "right" : "left") : b.y < a.y ? "up" : "down";
      return { v: data.view, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, lado, forma: data.forma ?? "", moving: true, passo: anim.step };
    }
    person.anim = null;
  }
  return { v: data.view, x: data.x, y: data.y, lado: data.lado, forma: data.forma ?? "", moving: false };
}

/** O que o jogador está fazendo, como uma frase curta ("viajando para Viridian City", "em Pallet Town"). */
export function statusLine(player: Player): string {
  if (!player.online) return "Fora do jogo · " + player.lugar;
  return player.estado ? player.estado.charAt(0).toUpperCase() + player.estado.slice(1) + (player.balao === "viagem" ? "" : " · " + player.lugar) : player.lugar;
}

export const statusIcon = (player: Player) => (!player.online ? "clock" : (BALLOONS[player.balao ?? ""] ?? FORM_ICON[player.forma ?? ""] ?? "footprints"));

/** O nome de quem quem vê pode ver; os outros aparecem como "Treinador" ou "Treinadora". */
export const nameOf = (player: Player) => (player.voce ? "Você" : (player.nome ?? (player.menina ? "Treinadora" : "Treinador")));
