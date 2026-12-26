import type { Facing, Player, TrailPoint } from "../types.js";
import type { Walk } from "./walk.js";

export { STEP_MS, walkAhead, walkPath, type Walk } from "./walk.js";
export { CATCH_UP_MS, carryLag, FORM_OF, pathSpot, type Spot, type Trip } from "./trip.js";
import { pathSpot } from "./trip.js";

/** Como cada jogador aparece no mapa: o desenho do boneco, o balão, e onde ele está numa viagem ou caminhada. */

// o tamanho de cada desenho, onde fica o bloco do jogador nele e quantos quadros tem a tira (/img/personagem/…)
export const FORMS: Record<string, { w: number; h: number; dx: number; dy: number; n: number }> = {
  "": { w: 16, h: 32, dx: 0, dy: -16, n: 4 },
  bike: { w: 32, h: 32, dx: -8, dy: -16, n: 4 },
  surf: { w: 32, h: 40, dx: -8, dy: -20, n: 2 },
  // só em Hoenn: a Acro Bike (o desenho é o da Bicycle) e debaixo d'água (o do surf, na cor do fundo do mar)
  acro: { w: 32, h: 32, dx: -8, dy: -16, n: 4 },
  dive: { w: 32, h: 40, dx: -8, dy: -20, n: 2 },
};
export const FORM_ICON: Record<string, string> = { bike: "bike", surf: "waves", acro: "bike", dive: "waves" };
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

/** Na prancha, ela balança mesmo com a pessoa parada. */
export const floats = (forma: string) => forma === "surf" || forma === "dive";

/** Com visual: leaf-<código>-… ou red-<código>-… (o endereço muda com o visual) e ?v= da versão do desenho (data-look). */
export function spriteUrl(player: { menina?: boolean; visual?: string }, lado: string, forma: string, moving: boolean): string {
  const who = player.menina ? (player.visual ? "leaf-" + player.visual : "green") : player.visual ? "red-" + player.visual : "red";
  const version = player.visual && document.body.dataset.look ? "?v=" + document.body.dataset.look : "";
  return "/img/personagem/" + who + "-" + lado + (forma ? "-" + (forma === "acro" ? "bike" : forma) : "") + (moving || floats(forma) ? "-andando" : "") + ".png" + version;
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

export interface Shown {
  v: string;
  x: number;
  y: number;
  lado: Facing;
  forma: string;
  moving: boolean;
  passo?: number;
  trip?: boolean;
  alto?: boolean;
  /** o que cobre os pés em cada bloco em que ele pisa agora (o mato) */
  pes?: { x: number; y: number; m: string }[];
}

function feetOf(tiles: { x: number; y: number; m?: string | undefined }[]): Pick<Shown, "pes"> {
  const pes = tiles.flatMap(({ x, y, m }) => (m ? [{ x, y, m }] : []));
  return pes.length ? { pes } : {};
}

/** Onde o boneco aparece agora: o canto do bloco, o lado, a forma e se está andando. */
export function currentSpot(person: { data: Player; anim: Walk | null }, now: number, serverNow: number): Shown {
  const data = person.data;
  if (data.viagem?.caminho) {
    const spot = pathSpot(data.viagem, serverNow);
    if (spot) return { v: spot.v, x: spot.x - 8, y: spot.y - 8, lado: spot.lado, forma: spot.forma, moving: Boolean(spot.passo) && !spot.stopped, ...(spot.passo ? { passo: spot.passo } : {}), ...(spot.alto ? { alto: true } : {}), ...(spot.pes ? { pes: spot.pes } : {}), trip: true };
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
      return { v: data.view, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, lado, forma: data.forma ?? "", moving: true, passo: anim.step, ...(a.e || b.e ? { alto: true } : {}), ...feetOf([a, b]) };
    }
    person.anim = null;
  }
  return { v: data.view, x: data.x, y: data.y, lado: data.lado, forma: data.forma ?? "", moving: false, ...(data.alto ? { alto: true } : {}), ...feetOf([{ x: data.x, y: data.y, m: data.mato }]) };
}

/** O que o jogador está fazendo, como uma frase curta ("viajando para Viridian City", "em Pallet Town"). */
export function statusLine(player: Player): string {
  if (!player.online) return "Fora do jogo · " + player.lugar;
  return player.estado ? player.estado.charAt(0).toUpperCase() + player.estado.slice(1) + (player.balao === "viagem" ? "" : " · " + player.lugar) : player.lugar;
}

export const statusIcon = (player: Player) => (!player.online ? "clock" : (BALLOONS[player.balao ?? ""] ?? FORM_ICON[player.forma ?? ""] ?? "footprints"));

/** O nome de quem quem vê pode ver; os outros aparecem como "Treinador" ou "Treinadora". */
export const nameOf = (player: Player) => (player.voce ? "Você" : (player.nome ?? (player.menina ? "Treinadora" : "Treinador")));
