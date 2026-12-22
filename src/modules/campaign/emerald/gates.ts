import { DELTA_OF } from "./facing.js";
import { cellAt, cellCollision, type WorldMap } from "../world.js";
import type { CampaignState, Facing } from "../state.js";

/** src/rotating_gate.c: os portões giratórios do Ginásio de Fortree e do sexto quebra-cabeça da Trick House. */

/** Os braços do portão sem girar, na ordem norte, leste, sul e oeste: [curto, longo]. */
const ARMS = {
  L1: [1, 0, 1, 0, 0, 0, 0, 0],
  L2: [1, 1, 1, 0, 0, 0, 0, 0],
  L3: [1, 0, 1, 1, 0, 0, 0, 0],
  L4: [1, 1, 1, 1, 0, 0, 0, 0],
  T1: [1, 0, 1, 0, 1, 0, 0, 0],
  T2: [1, 1, 1, 0, 1, 0, 0, 0],
  T3: [1, 0, 1, 1, 1, 0, 0, 0],
} as const;

export type GateShape = keyof typeof ARMS;

export interface Gate {
  x: number;
  y: number;
  shape: GateShape;
  /** Quantos quartos de volta no sentido horário. */
  turns: number;
}

const gate = (x: number, y: number, shape: GateShape, turns: number): Gate => ({ x, y, shape, turns });

export const GATE_PUZZLES: Record<string, readonly Gate[]> = {
  MAP_FORTREE_CITY_GYM: [gate(6, 7, "T2", 1), gate(9, 15, "T2", 2), gate(3, 19, "T2", 1), gate(2, 6, "T1", 1), gate(9, 12, "T1", 0), gate(6, 23, "T1", 0), gate(12, 22, "T1", 0), gate(6, 3, "L4", 2)],
  MAP_ROUTE110_TRICK_HOUSE_PUZZLE6: [
    gate(14, 5, "T1", 1),
    gate(10, 6, "L2", 2),
    gate(6, 6, "L4", 1),
    gate(14, 8, "T1", 1),
    gate(3, 10, "L3", 3),
    gate(9, 14, "L1", 1),
    gate(3, 15, "T3", 0),
    gate(2, 17, "L2", 2),
    gate(12, 18, "T3", 3),
    gate(5, 18, "L4", 1),
    gate(10, 19, "L3", 2),
  ],
};

/** Por onde cada braço passa girando, na mesma ordem dos braços (curto, longo). */
const SWEEP = {
  cw: [[0, -1], [1, -2], [0, 0], [1, 0], [-1, 0], [-1, 1], [-1, -1], [-2, -1]],
  acw: [[-1, -1], [-1, -2], [0, -1], [1, -1], [0, 0], [0, 1], [-1, 0], [-2, 0]],
} as const;

type Turn = keyof typeof SWEEP;

/** sRotatingGate_RotationInfo*: andando para cá e entrando neste bloco (a partir do canto do portão), o braço empurrado e o giro. */
const PUSHES: Record<Facing, Record<string, [turn: Turn, arm: number, long: 0 | 1]>> = {
  up: { "0,1": ["cw", 3, 1], "1,1": ["cw", 3, 0], "2,1": ["acw", 1, 0], "3,1": ["acw", 1, 1] },
  down: { "0,2": ["acw", 3, 1], "1,2": ["acw", 3, 0], "2,2": ["cw", 1, 0], "3,2": ["cw", 1, 1] },
  left: { "1,0": ["acw", 0, 1], "1,1": ["acw", 0, 0], "1,2": ["cw", 2, 0], "1,3": ["cw", 2, 1] },
  right: { "2,0": ["cw", 0, 1], "2,1": ["cw", 0, 0], "2,2": ["acw", 2, 0], "2,3": ["acw", 2, 1] },
};

/** Como cada portão está agora (volta ao começo ao entrar no mapa: RotatingGate_InitPuzzle). */
export function gateTurns(state: Pick<CampaignState, "session">, map: string): readonly number[] {
  return state.session.gates ?? (GATE_PUZZLES[map] ?? []).map((entry) => entry.turns);
}

function canTurn(map: WorldMap, entry: Gate, turns: number, turn: Turn): boolean {
  for (let arm = 0; arm < 4; arm++) {
    for (const long of [0, 1]) {
      if (!ARMS[entry.shape][2 * arm + long]) continue;
      const [dx, dy] = SWEEP[turn][2 * ((turns + arm) % 4) + long]!;
      const cell = cellAt(map, entry.x + dx, entry.y + dy);
      if (cell === undefined || cellCollision(cell)) return false;
    }
  }
  return true;
}

/**
 * CheckForRotatingGatePuzzleCollision: entrando em (x, y) nessa direção, o portão que gira (e como todos ficam), "stuck"
 * se o braço bate na parede, ou undefined se não há braço no caminho.
 */
export function pushGate(state: Pick<CampaignState, "session">, map: WorldMap, x: number, y: number, facing: Facing): number[] | "stuck" | undefined {
  const gates = GATE_PUZZLES[map.id];
  if (!gates) return undefined;
  const turns = gateTurns(state, map.id);
  for (const [index, entry] of gates.entries()) {
    const push = PUSHES[facing][x - entry.x + 2 + "," + (y - entry.y + 2)];
    if (!push) continue;
    const [turn, arm, long] = push;
    const now = turns[index]!;
    if (!ARMS[entry.shape][2 * ((arm - now + 4) % 4) + long]) continue;
    if (!canTurn(map, entry, now, turn)) return "stuck";
    return turns.map((value, other) => (other === index ? (value + (turn === "cw" ? 1 : 3)) % 4 : value));
  }
  return undefined;
}

/** Os braços de cada portão como estão agora, para o desenho do mapa. */
export function gatesNow(state: Pick<CampaignState, "session">, map: string): Gate[] {
  const turns = gateTurns(state, map);
  return (GATE_PUZZLES[map] ?? []).map((entry, index) => ({ ...entry, turns: turns[index]! }));
}

/** O bloco para onde o jogador vai empurrando o portão. */
export const beyond = (spot: { x: number; y: number }, facing: Facing) => ({ x: spot.x + DELTA_OF[facing][0], y: spot.y + DELTA_OF[facing][1] });
