import type { Facing } from "../types.js";

/**
 * As pessoas do mapa como o jogo mexe nelas (src/event_object_movement.c): quem só olha para os lados, quem anda
 * sozinho dentro da área dele e quem faz um caminho fixo. Sem DOM: os testes rodam isto no Node.
 */

/** Os blocos animados (data.animacao): a imagem com os quadros, o tempo de cada animação e as variantes. */
export interface AnimMeta {
  atlas: string;
  versao: string;
  columns: number;
  anims: [number, number, number][];
  variants: number[][];
}

/** Quadros do GBA por segundo. */
export const GBA_HZ = 59.7275;
export const frames = (count: number) => (count * 1000) / GBA_HZ;

/** Uma pessoa como o site manda (/api/eu/atores). */
export interface Actor {
  id: string;
  /** o desenho: /img/folha/<g>.png */
  g: string;
  x: number;
  y: number;
  l: Facing;
  w: number;
  h: number;
  /** no alto: o pedaço de cima do mapa não cobre */
  alto?: true;
  /** o que cobre os pés no bloco dele (o mato) */
  mato?: string;
  n: number;
  /** movement_type sem o MOVEMENT_TYPE_ */
  m: string;
  rx?: number;
  ry?: number;
  /** onde pode pisar, linha por linha, na área em volta do lugar de origem (1 = pode), para quem anda sozinho */
  a?: string;
  parado?: boolean;
  /** o caminho da última cena em que andou (applymovement, o treinador que vem até você), em pixels; n cresce a cada cena */
  cena?: { n: number; p: [number, number][] };
  /** sumiu no fim da cena: anda o caminho e some */
  sai?: boolean;
  /** a viagem corta a árvore (ou quebra a pedra) neste momento do relógio do servidor e, saindo do mapa, ela volta */
  corte?: [number, number?];
  /** o VS Seeker achou revanche com ele: o balão "!!" (MOVEMENT_ACTION_EMOTE_DOUBLE_EXCL_MARK) em cima da cabeça */
  revanche?: boolean;
}

export interface Step {
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  start: number;
  dur: number;
  /** andando sem sair do lugar (WalkInPlace): o boneco mexe as pernas parado */
  inPlace?: boolean;
}

export interface ActorState {
  a: Actor;
  /** o bloco em que está (o de destino enquanto anda) */
  x: number;
  y: number;
  /** de onde começou: a área de quem anda sozinho é em volta daqui */
  ox: number;
  oy: number;
  facing: Facing;
  step: Step | null;
  /** os blocos que ainda faltam andar (mudou de lugar no jogo) */
  path: { x: number; y: number }[];
  /** quando decide o próximo movimento */
  next: number;
  /** passos dados (o pé que vai na frente alterna) */
  steps: number;
  /** a sequência e a ida e volta (directionSequenceIndex) */
  seq: number;
  alpha: number;
  fade: { from: number; to: number; start: number; dur: number } | null;
  /** sumiu no jogo: some devagar e sai */
  leaving: boolean;
  /** some quando terminar o caminho (o fim da cena) */
  exit?: boolean;
  /** a animação do Cut/Rock Smash começou (performance.now); -1: já estava cortada quando a página abriu */
  cutAt?: number;
  /** o último passo do caminho chega onde o jogo deixou a pessoa: ao parar, vira para o lado que o jogo deixou */
  settle?: boolean;
  /** mudou de lugar sem andar (no jogo ela some e aparece lá): some aqui e aparece neste ponto */
  jump?: { x: number; y: number };
}

/** ANIM_REMOVE_OBSTACLE: os 4 quadros da árvore partindo (ou da pedra quebrando), 8 quadros do GBA cada; depois ela pisca 32 quadros e some. */
export const CUT_FRAME = frames(8);
export const CUT_FRAMES = 4;
export const CUT_BLINK = frames(32);
/** O corte inteiro: começa este tanto antes de o boneco pisar no bloco dela (a viagem não para para cortar). */
export const CUT_TOTAL = CUT_FRAME * CUT_FRAMES + CUT_BLINK;

/** A árvore (ou pedra) está cortada agora: do corte (antes de o boneco chegar nela) até a volta (a viagem saiu do mapa). */
export function isCut(corte: [number, number?] | undefined, serverNow: number): boolean {
  if (!corte) return false;
  return serverNow >= corte[0] - CUT_TOTAL && (corte[1] === undefined || serverNow < corte[1]);
}

const DIRS: Record<Facing, [number, number]> = { down: [0, 16], up: [0, -16], left: [-16, 0], right: [16, 0] };
const OPPOSITE: Record<Facing, Facing> = { down: "up", up: "down", left: "right", right: "left" };
const CLOCKWISE: Record<Facing, Facing> = { down: "left", left: "up", up: "right", right: "down" };
const COUNTERCLOCKWISE: Record<Facing, Facing> = { down: "right", right: "up", up: "left", left: "down" };
const MEDIUM = [32, 64, 96, 128];
const SHORT = [32, 48, 64, 80];
const WORDS: Record<string, Facing> = { DOWN: "down", UP: "up", LEFT: "left", RIGHT: "right" };
const ALL: Facing[] = ["up", "down", "left", "right"];

/** FACE_DOWN_AND_UP, FACE_UP_LEFT_AND_RIGHT...: para quais lados vira (e o tempo entre uma virada e outra). */
function facings(movement: string): { dirs: Facing[]; delays: number[] } | null {
  if (movement === "LOOK_AROUND") return { dirs: ALL, delays: MEDIUM };
  const match = /^FACE_((?:DOWN|UP|LEFT|RIGHT)(?:_(?:AND_)?(?:DOWN|UP|LEFT|RIGHT))+)$/.exec(movement);
  if (!match) return null;
  const dirs = match[1]!.split("_").filter((word) => word !== "AND").map((word) => WORDS[word]!);
  return { dirs, delays: movement === "FACE_DOWN_AND_UP" || movement === "FACE_LEFT_AND_RIGHT" ? MEDIUM : SHORT };
}

/** As direções do caminho fixo (WALK_SEQUENCE_UP_RIGHT_LEFT_DOWN). */
const sequenceOf = (movement: string): Facing[] | null => (/^WALK_SEQUENCE_/.test(movement) ? movement.slice(14).split("_").map((word) => WORDS[word]!) : null);
/** WALK_DOWN_AND_UP: o lado em que começa a ida e volta. */
const backAndForth = (movement: string): Facing | null => {
  const match = /^WALK_(DOWN|UP|LEFT|RIGHT)_AND_(?:DOWN|UP|LEFT|RIGHT)$/.exec(movement);
  return match ? WORDS[match[1]!]! : null;
};
const wanderDirs = (movement: string): Facing[] | null =>
  movement === "WANDER_AROUND" || movement === "WANDER_AROUND_SLOWER" ? ALL : movement === "WANDER_UP_AND_DOWN" ? ["up", "down"] : movement === "WANDER_LEFT_AND_RIGHT" ? ["left", "right"] : null;

/** Quem anda sozinho (precisa saber onde pode pisar). */
export const walks = (movement: string) => Boolean(sequenceOf(movement) || backAndForth(movement) || wanderDirs(movement));

/** Quem se mexe sozinho no jogo (os FACE_<lado> ficam parados). */
export function moves(actor: Actor): boolean {
  if (actor.parado) return false;
  return Boolean(facings(actor.m) || walks(actor.m) || /^ROTATE_/.test(actor.m));
}

export function newState(actor: Actor, now: number, alpha = 1): ActorState {
  return { a: actor, x: actor.x, y: actor.y, ox: actor.x, oy: actor.y, facing: actor.l, step: null, path: [], next: now, steps: 0, seq: 0, alpha, fade: null, leaving: false };
}

/** O que impede o passo (GetCollisionAtCoords): fora da área, parede/água/altura (a máscara do site) ou outra pessoa. */
export type Collision = "range" | "wall" | "object" | null;

/** A máscara cobre a área do jogo; sem limite num eixo (range 0), até MASK_FREE blocos para cada lado. */
export const MASK_FREE = 6;
export const maskSpan = (actor: Pick<Actor, "rx" | "ry">) => ({ x: actor.rx || MASK_FREE, y: actor.ry || MASK_FREE });

export function collision(state: ActorState, x: number, y: number, busy: (x: number, y: number) => boolean): Collision {
  const actor = state.a;
  const span = maskSpan(actor);
  const dx = (x - state.ox) / 16;
  const dy = (y - state.oy) / 16;
  if ((actor.rx && Math.abs(dx) > actor.rx) || (actor.ry && Math.abs(dy) > actor.ry)) return "range";
  const col = dx + span.x;
  const row = dy + span.y;
  if (!actor.a || col < 0 || row < 0 || col > span.x * 2 || row > span.y * 2 || actor.a[row * (span.x * 2 + 1) + col] !== "1") return "wall";
  return busy(x, y) ? "object" : null;
}

function walk(state: ActorState, dir: Facing, now: number, dur: number, inPlace = false) {
  const [dx, dy] = DIRS[dir];
  state.facing = dir;
  state.step = { fx: state.x, fy: state.y, tx: inPlace ? state.x : state.x + dx, ty: inPlace ? state.y : state.y + dy, start: now, dur, ...(inPlace ? { inPlace } : {}) };
  state.x = state.step.tx;
  state.y = state.step.ty;
  state.steps++;
}

/**
 * Um tique da pessoa: termina o passo, segue o caminho que falta (mudou de lugar no jogo) ou, parada, faz o que o
 * movement_type dela manda quando chega a hora. random: 0 <= r < 1. idle: false para quem não deve se mexer sozinho
 * (movimento reduzido).
 */
export function tick(state: ActorState, now: number, busy: (x: number, y: number) => boolean, random: () => number = Math.random, idle = true): void {
  if (state.step && now >= state.step.start + state.step.dur) {
    state.step = null;
    while (state.path.length && state.path[0]!.x === state.x && state.path[0]!.y === state.y) state.path.shift();
    if (state.settle && !state.path.length) state.facing = state.a.l;
    state.settle = false;
  }
  if (state.step) return;
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length) % list.length]!;
  while (state.path.length && state.path[0]!.x === state.x && state.path[0]!.y === state.y) state.path.shift();
  if (state.path.length) {
    const target = state.path[0]!;
    const dir: Facing = target.x !== state.x ? (target.x > state.x ? "right" : "left") : target.y > state.y ? "down" : "up";
    walk(state, dir, now, frames(16));
    state.settle = state.path.length === 1 && target.x === state.a.x && target.y === state.a.y;
    state.ox = state.x;
    state.oy = state.y;
    state.next = now + frames(16) + frames(pick(MEDIUM));
    return;
  }
  if (!idle || state.leaving || now < state.next || !moves(state.a)) return;
  const movement = state.a.m;
  const look = facings(movement);
  if (look) {
    state.facing = pick(look.dirs);
    state.next = now + frames(pick(look.delays));
    return;
  }
  if (/^ROTATE_/.test(movement)) {
    state.facing = (movement === "ROTATE_CLOCKWISE" ? CLOCKWISE : COUNTERCLOCKWISE)[state.facing];
    state.next = now + frames(48);
    return;
  }
  const wander = wanderDirs(movement);
  if (wander) {
    const dir = pick(wander);
    state.facing = dir;
    const [dx, dy] = DIRS[dir];
    const slow = movement === "WANDER_AROUND_SLOWER";
    if (!collision(state, state.x + dx, state.y + dy, busy)) {
      walk(state, dir, now, frames(slow ? 32 : 16));
      state.next = now + frames(slow ? 32 : 16) + frames(pick(MEDIUM));
    } else state.next = now + frames(pick(MEDIUM));
    return;
  }
  const first = backAndForth(movement);
  if (first) {
    if (state.seq && state.x === state.ox && state.y === state.oy) state.seq = 0;
    let dir = state.seq ? OPPOSITE[first] : first;
    let hit = collision(state, state.x + DIRS[dir][0], state.y + DIRS[dir][1], busy);
    if (hit === "range") {
      state.seq = state.seq ? 0 : 1;
      dir = OPPOSITE[dir];
      hit = collision(state, state.x + DIRS[dir][0], state.y + DIRS[dir][1], busy);
    }
    walk(state, dir, now, frames(16), Boolean(hit));
    state.next = now + frames(16);
    return;
  }
  const route = sequenceOf(movement);
  if (route) {
    const back = (dir: Facing) => (dir === "left" || dir === "right" ? state.x === state.ox : state.y === state.oy);
    if (state.seq === 2 && back(route[2]!)) state.seq = 3;
    if (state.seq === 3 && state.x === state.ox && state.y === state.oy) state.seq = 0;
    let dir = route[state.seq % 4]!;
    let hit = collision(state, state.x + DIRS[dir][0], state.y + DIRS[dir][1], busy);
    if (hit === "range") {
      state.seq = (state.seq + 1) % 4;
      dir = route[state.seq]!;
      hit = collision(state, state.x + DIRS[dir][0], state.y + DIRS[dir][1], busy);
    }
    walk(state, dir, now, frames(16), Boolean(hit));
    state.next = now + frames(16);
  }
}

/** Onde a pessoa aparece agora (no meio do passo) e o quadro da folha (parado ou com um dos pés na frente). */
export function pose(state: ActorState, now: number): { x: number; y: number; frame: number; flip: boolean } {
  let x = state.x;
  let y = state.y;
  let foot: 0 | 1 | 2 = 0;
  const step = state.step;
  if (step && now < step.start + step.dur) {
    const k = Math.max(0, (now - step.start) / step.dur);
    x = step.fx + (step.tx - step.fx) * k;
    y = step.fy + (step.ty - step.fy) * k;
    // sAnim_GoSouth: meio passo com um pé na frente, meio passo parado; o pé troca a cada bloco
    if (k < 0.5) foot = state.steps % 2 ? 1 : 2;
  }
  if (state.cutAt !== undefined) return { x, y, frame: state.cutAt < 0 ? CUT_FRAMES - 1 : Math.min(CUT_FRAMES - 1, Math.floor((now - state.cutAt) / CUT_FRAME)), flip: false };
  const { index, flip } = spriteFrame(state.facing, state.a.parado ? 1 : state.a.n, foot);
  return { x, y, frame: index, flip };
}

/** O quadro da folha para o lado (render.ts frameFor): 0 baixo, 1 cima, 2 esquerda (a direita é ela espelhada). */
export function spriteFrame(facing: Facing, count: number, foot: 0 | 1 | 2 = 0): { index: number; flip: boolean } {
  if (count < 3) return { index: 0, flip: false };
  const base = facing === "up" ? 1 : facing === "left" || facing === "right" ? 2 : 0;
  return { index: foot && count >= 9 ? 3 + base * 2 + foot - 1 : base, flip: facing === "right" };
}

/** O caminho em L (primeiro na horizontal) de um bloco até outro, bloco a bloco. */
export function lPath(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number }[] {
  const path: { x: number; y: number }[] = [];
  let { x, y } = from;
  while (x !== to.x) path.push({ x: (x += Math.sign(to.x - x) * 16), y });
  while (y !== to.y) path.push({ x, y: (y += Math.sign(to.y - y) * 16) });
  return path;
}

/** Os blocos animados: em que quadro da sequência cada animação está agora (tileset_anims.c, pelo relógio). */
export function animPositions(anims: [number, number, number][], ms: number): number[] {
  const tick = Math.floor((ms * GBA_HZ) / 1000);
  return anims.map(([period, phase, length]) => {
    const step = Math.floor((tick - phase) / period);
    return ((step % length) + length) % length;
  });
}

/** O quadro (na imagem de quadros) de uma variante: [início, ...animações], na base mista da ordem das animações. */
export function variantFrame(variant: number[], anims: [number, number, number][], positions: number[]): number {
  let index = 0;
  let stride = 1;
  for (let i = 1; i < variant.length; i++) {
    const id = variant[i]!;
    index += positions[id]! * stride;
    stride *= anims[id]![2];
  }
  return variant[0]! + index;
}
