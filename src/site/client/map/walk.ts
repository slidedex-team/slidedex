import type { Player } from "../types.js";

// um bloco a pé (16 quadros a 60 por segundo); de Bicycle e surfando, o dobro da velocidade
export const STEP_MS: Record<string, number> = { "": 267, bike: 133, surf: 133, acro: 133, dive: 133 };

export type Step = NonNullable<Player["passos"]>[number];

export interface Walk {
  points: Step[];
  start: number;
  step: number;
}

/**
 * O caminho bloco a bloco até onde a pessoa está agora, pelo caminho de verdade que o site mandou (passos: contorna
 * paredes, árvores e água como no jogo), cada passo no tempo do jogo (mais rápido se a distância é grande, para não
 * ficar para trás do bot). Sem o caminho, ou com o boneco fora dele (entrou numa porta, viajou): pula, nunca corta
 * caminho em linha reta. ahead: os blocos que a caminhada de antes ainda ia andar (o bot salvou de novo antes de o boneco
 * chegar): o caminho novo emenda no fim dela, sem pular.
 */
export function walkPath(from: { x: number; y: number }, to: Player, now: number, ahead: Step[] = []): Walk | null {
  const sx = Math.round(from.x / 16) * 16;
  const sy = Math.round(from.y / 16) * 16;
  if (sx === to.x && sy === to.y && !ahead.length) return null;
  // os cantos do caminho viram os blocos, um por um
  const tiles: Step[] = [];
  for (const corner of to.passos ?? []) {
    const last = tiles.at(-1);
    if (!last) {
      tiles.push({ ...corner });
      continue;
    }
    let { x, y } = last;
    while (x !== corner.x) tiles.push({ x: (x += Math.sign(corner.x - x) * 16), y });
    while (y !== corner.y) tiles.push({ x, y: (y += Math.sign(corner.y - y) * 16) });
    Object.assign(tiles.at(-1)!, corner);
  }
  const end = tiles.at(-1);
  if (!end || end.x !== to.x || end.y !== to.y) return null;
  const last = ahead.at(-1);
  const height = tiles[0]?.e ? { e: tiles[0].e } : {};
  const join = last ? tiles.findIndex((tile) => tile.x === last.x && tile.y === last.y) : -1;
  if (join >= 0) {
    const rest = [...ahead, ...tiles.slice(join + 1)];
    const step = Math.min(STEP_MS[to.forma ?? ""]!, 2500 / rest.length);
    // no meio do passo: a caminhada nova começa do bloco de trás, já com o pedaço andado (o passo não fica mais lento)
    const next = rest[0]!;
    const gap = Math.abs(next.x - from.x) + Math.abs(next.y - from.y);
    if (!gap || gap > 16) return { points: [{ x: from.x, y: from.y }, ...rest], start: now, step };
    const back = { x: next.x - (Math.sign(next.x - from.x) * 16), y: next.y - (Math.sign(next.y - from.y) * 16) };
    return { points: [back, ...rest], start: now - (1 - gap / 16) * step, step };
  }
  if (sx === to.x && sy === to.y) return null;
  const at = tiles.findIndex((tile) => tile.x === sx && tile.y === sy);
  if (at < 0) return null;
  const rest = tiles.slice(at + 1);
  if (!rest.length) return null;
  // no meio de um passo: termina o passo até o bloco e segue dali (sem cortar a quina)
  const head = from.x === sx && from.y === sy ? [tiles[at]!] : [{ x: from.x, y: from.y, ...height }, tiles[at]!];
  return { points: [...head, ...rest], start: now, step: Math.min(STEP_MS[to.forma ?? ""]!, 2500 / rest.length) };
}

/** Os blocos que a caminhada ainda vai andar daqui para a frente (o fim do passo de agora e os seguintes). */
export function walkAhead(anim: Walk | null, now: number): Step[] {
  if (!anim) return [];
  const index = Math.floor(Math.max(0, (now - anim.start) / anim.step));
  return index < anim.points.length - 1 ? anim.points.slice(index + 1) : [];
}
