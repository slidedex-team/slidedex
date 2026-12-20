import type { Player } from "../types.js";

// um bloco a pé (16 quadros a 60 por segundo); de Bicycle e surfando, o dobro da velocidade
export const STEP_MS: Record<string, number> = { "": 267, bike: 133, surf: 133 };

export interface Walk {
  points: { x: number; y: number }[];
  start: number;
  step: number;
}

/**
 * O caminho bloco a bloco até onde a pessoa está agora, pelo caminho de verdade que o site mandou (passos: contorna
 * paredes, árvores e água como no jogo), cada passo no tempo do jogo (mais rápido se a distância é grande, para não
 * ficar para trás do bot). Sem o caminho, ou com o boneco fora dele (entrou numa porta, viajou): pula, nunca corta
 * caminho em linha reta.
 */
export function walkPath(from: { x: number; y: number }, to: Player, now: number): Walk | null {
  const sx = Math.round(from.x / 16) * 16;
  const sy = Math.round(from.y / 16) * 16;
  if (sx === to.x && sy === to.y) return null;
  // os cantos do caminho viram os blocos, um por um
  const tiles: { x: number; y: number }[] = [];
  for (const corner of to.passos ?? []) {
    const last = tiles.at(-1);
    if (!last) {
      tiles.push({ ...corner });
      continue;
    }
    let { x, y } = last;
    while (x !== corner.x) tiles.push({ x: (x += Math.sign(corner.x - x) * 16), y });
    while (y !== corner.y) tiles.push({ x, y: (y += Math.sign(corner.y - y) * 16) });
  }
  const at = tiles.findIndex((tile) => tile.x === sx && tile.y === sy);
  const end = tiles.at(-1);
  if (at < 0 || !end || end.x !== to.x || end.y !== to.y) return null;
  const rest = tiles.slice(at + 1);
  if (!rest.length) return null;
  // no meio de um passo: termina o passo até o bloco e segue dali (sem cortar a quina)
  const head = from.x === sx && from.y === sy ? [{ x: sx, y: sy }] : [{ x: from.x, y: from.y }, { x: sx, y: sy }];
  return { points: [...head, ...rest], start: now, step: Math.min(STEP_MS[to.forma ?? ""]!, 2500 / rest.length) };
}

