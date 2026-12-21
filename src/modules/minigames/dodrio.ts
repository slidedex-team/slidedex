/**
 * Dodrio Berry Picking (dodrio_berry_picking.c): de 3 a 5 treinadores, cada um com um Dodrio, pegam as Berries
 * que caem da árvore. Cada Dodrio alcança 3 colunas com as 3 cabeças (sDodrioHeadToColumnMap) e divide as das
 * pontas com os vizinhos. Azul vale 10, verde 30 e dourada 50; cada Berry que cai no chão pinta um dos 10
 * quadrados de cinza e tira 50 de quem podia pegá-la. Com os 10 cinzas o jogo acaba. As Berries ficam mais
 * difíceis conforme cada um come (sDifficultyThresholds) e quem fizer mais pontos, com 3000 ou mais, ganha uma Berry.
 *
 * No Discord a árvore anda em passos de TICK_MS: cada jogador escolhe qual cabeça fica pronta (esquerda, meio
 * ou direita) e a Berry que chega embaixo numa coluna vai para a cabeça que está nela.
 */

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const TICK_MS = 1250;
/** Fileiras que a Berry desce antes de chegar às cabeças (MAX_FALL_DIST, encurtado para o Discord). */
export const LEVELS = 4;
/** NUM_STATUS_SQUARES */
export const STATUS_SQUARES = 10;
export const PRIZE_SCORE = 3000;
const MAX_SCORE = 999990;
const MAX_BERRIES = 9999;

export type BerryKind = 0 | 1 | 2;
export const BERRY_BLUE = 0;
export const BERRY_GREEN = 1;
export const BERRY_GOLD = 2;
/** sBerryScoreMultipliers (o último, das perdidas, é descontado). */
const SCORE_MULTIPLIERS = [10, 30, 50];
const MISSED_PENALTY = 50;
/** sBerryFallDelays (40, 24, 13 quadros por passo) virou passos do relógio por fileira. */
const FALL_TICKS = [3, 2, 1];
/** sDifficultyThresholds */
const DIFFICULTY_THRESHOLDS = [5, 10, 20, 30, 50, 70, 100];
const NUM_DIFFICULTIES = DIFFICULTY_THRESHOLDS.length;

/** As colunas em jogo para 3, 4 e 5 jogadores (sActiveColumnMap). */
export const ACTIVE_COLUMNS: Record<number, number[]> = { 3: [2, 3, 4, 5, 6, 7], 4: [1, 2, 3, 4, 5, 6, 7, 8], 5: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] };
/** sDodrioHeadToColumnMap: {esquerda, meio, direita} de cada jogador. */
export const HEAD_COLUMNS: Record<number, [number, number, number][]> = {
  3: [[4, 5, 6], [6, 7, 2], [2, 3, 4]],
  4: [[3, 4, 5], [5, 6, 7], [7, 8, 1], [1, 2, 3]],
  5: [[4, 5, 6], [6, 7, 8], [8, 9, 0], [0, 1, 2], [2, 3, 4]],
};
/** sDodrioNeighborMap: {vizinho da esquerda, ele, vizinho da direita}. */
const NEIGHBORS: Record<number, [number, number, number][]> = {
  3: [[2, 0, 1], [0, 1, 2], [1, 2, 0]],
  4: [[3, 0, 1], [0, 1, 2], [1, 2, 3], [2, 3, 0]],
  5: [[4, 0, 1], [0, 1, 2], [1, 2, 3], [2, 3, 4], [3, 4, 0]],
};
/** sPlayerIdAtColumn: o dono da coluna (9 = ninguém). */
const PLAYER_AT_COLUMN: Record<number, number[]> = {
  3: [9, 9, 2, 2, 0, 0, 1, 1, 1, 9, 9],
  4: [9, 3, 3, 0, 0, 1, 1, 2, 2, 3, 9],
  5: [3, 3, 4, 4, 0, 0, 1, 1, 2, 2, 3],
};
/** sUnsharedColumns (com o BUG do jogo: com 5 jogadores a coluna 6 conta como só de um e a 7 não). */
const UNSHARED_COLUMNS: Record<number, number[]> = { 3: [3, 5, 7], 4: [2, 4, 6, 8], 5: [1, 3, 5, 6, 9] };
/** sPrizeBerryIds: as Berries do prêmio com 3, 4 e 5 jogadores. */
export const PRIZE_BERRIES: Record<number, string[]> = {
  3: ["razz-berry", "bluk-berry", "nanab-berry", "wepear-berry", "pinap-berry", "pinap-berry", "wepear-berry", "nanab-berry", "bluk-berry", "razz-berry"],
  4: ["pomeg-berry", "kelpsy-berry", "qualot-berry", "hondew-berry", "grepa-berry", "tamato-berry", "cornn-berry", "magost-berry", "rabuta-berry", "nomel-berry"],
  5: ["spelon-berry", "pamtre-berry", "watmel-berry", "durin-berry", "belue-berry", "belue-berry", "durin-berry", "watmel-berry", "pamtre-berry", "spelon-berry"],
};

export interface DodrioPlayer {
  userId: string;
  name: string;
  /** Cabeça pronta: 0 esquerda, 1 meio, 2 direita. */
  head: 0 | 1 | 2;
  /** berryResults: azuis, verdes, douradas e perdidas. */
  picked: [number, number, number];
  missed: number;
  eaten: number;
  difficulty: number;
  inRow: number;
  maxInRow: number;
}

export interface DodrioColumn {
  berry?: BerryKind;
  /** 0 = acabou de nascer no alto, LEVELS = chegou às cabeças. */
  level: number;
  /** Passos até descer mais uma fileira (ou até nascer outra Berry, sem Berry). */
  wait: number;
  prev?: BerryKind;
}

export interface DodrioGame {
  players: DodrioPlayer[];
  columns: Record<number, DodrioColumn>;
  gray: number;
  ticks: number;
  over: boolean;
  /** O que aconteceu no último passo (para a mensagem). */
  events: { column: number; player?: number; berry: BerryKind }[];
}

export function newDodrioGame(players: { userId: string; name: string }[], random: () => number): DodrioGame {
  const columns: Record<number, DodrioColumn> = {};
  for (const column of ACTIVE_COLUMNS[players.length] ?? []) columns[column] = { level: 0, wait: 1 + Math.floor(random() * 4) };
  return {
    players: players.map((player) => ({ ...player, head: 1, picked: [0, 0, 0], missed: 0, eaten: 0, difficulty: 0, inRow: 0, maxInRow: 0 })),
    columns,
    gray: 0,
    ticks: 0,
    over: false,
    events: [],
  };
}

export function headColumns(game: DodrioGame, playerIndex: number): [number, number, number] {
  return HEAD_COLUMNS[game.players.length]![playerIndex]!;
}

/** A coluna para onde a cabeça pronta do jogador está virada. */
export function aimedColumn(game: DodrioGame, playerIndex: number): number {
  return headColumns(game, playerIndex)[game.players[playerIndex]!.head];
}

export function setHead(game: DodrioGame, playerIndex: number, head: 0 | 1 | 2): void {
  const player = game.players[playerIndex];
  if (player && !game.over) player.head = head;
}

/** GetNewBerryIdByDifficulty: a mistura de Berries muda conforme a dificuldade. */
function berryByDifficulty(difficulty: number, prev: BerryKind | undefined): BerryKind {
  switch (difficulty % NUM_DIFFICULTIES) {
    case 1: return BERRY_GREEN;
    case 2: return BERRY_GOLD;
    case 3: return prev === BERRY_BLUE ? BERRY_GREEN : BERRY_BLUE;
    case 4: return prev === BERRY_BLUE ? BERRY_GOLD : BERRY_BLUE;
    case 5: return prev === BERRY_GOLD ? BERRY_GREEN : BERRY_GOLD;
    case 6: return prev === BERRY_BLUE ? BERRY_GREEN : prev === BERRY_GREEN ? BERRY_GOLD : BERRY_BLUE;
    default: return BERRY_BLUE;
  }
}

/** GetNewBerryId: coluna de um só usa a dificuldade dele; dividida, a maior entre os vizinhos. */
function newBerry(game: DodrioGame, column: number): BerryKind {
  const count = game.players.length;
  const owner = PLAYER_AT_COLUMN[count]![column]!;
  const [left, middle, right] = NEIGHBORS[count]![owner === 9 ? 0 : owner]!;
  const difficulty = UNSHARED_COLUMNS[count]!.includes(column)
    ? game.players[middle]!.difficulty
    : Math.max(game.players[left]!.difficulty, game.players[middle]!.difficulty, game.players[right]!.difficulty);
  return berryByDifficulty(difficulty, game.columns[column]!.prev);
}

/** TryIncrementDifficulty: o limite e a dificuldade são u8, então passam de 255 dando a volta. */
function tryIncrementDifficulty(player: DodrioPlayer): void {
  const threshold = (DIFFICULTY_THRESHOLDS[player.difficulty % NUM_DIFFICULTIES]! + Math.floor(player.difficulty / NUM_DIFFICULTIES) * 100) & 0xff;
  if (player.eaten >= threshold) player.difficulty = (player.difficulty + 1) & 0xff;
}

/** Um passo da árvore: as Berries descem, as que chegam embaixo são comidas ou caem, e nascem novas. */
export function tickDodrio(game: DodrioGame, random: () => number): void {
  if (game.over) return;
  game.ticks++;
  game.events = [];
  for (const [key, column] of Object.entries(game.columns)) {
    const index = Number(key);
    if (--column.wait > 0) continue;
    if (column.berry === undefined) {
      column.berry = newBerry(game, index);
      column.level = 0;
      column.wait = FALL_TICKS[column.berry]!;
      continue;
    }
    column.level++;
    if (column.level < LEVELS) {
      column.wait = FALL_TICKS[column.berry]!;
      continue;
    }
    const berry = column.berry;
    const reach = game.players.map((_, player) => player).filter((player) => headColumns(game, player).includes(index));
    const ready = reach.filter((player) => aimedColumn(game, player) === index);
    // HandlePickBerries: com duas cabeças na mesma Berry, Random() & 1 decide quem come
    const eater = ready.length > 1 ? ready[Math.floor(random() * 2)] : ready[0];
    if (eater !== undefined) {
      const player = game.players[eater]!;
      player.picked[berry] = Math.min(20000, player.picked[berry] + 1);
      player.eaten++;
      player.inRow++;
      player.maxInRow = Math.max(player.maxInRow, player.inRow);
      tryIncrementDifficulty(player);
      game.events.push({ column: index, player: eater, berry });
    } else {
      // IncrementBerryResult(BERRY_MISSED): perde quem podia pegar e o quadrado fica cinza
      for (const player of reach) {
        game.players[player]!.missed++;
        game.players[player]!.inRow = 0;
      }
      game.gray = Math.min(STATUS_SQUARES, game.gray + 1);
      game.events.push({ column: index, berry });
    }
    column.prev = berry;
    delete column.berry;
    column.level = 0;
    column.wait = 1 + Math.floor(random() * 3);
  }
  if (game.gray >= STATUS_SQUARES) game.over = true;
}

/** GetScore: as Berries pegas menos 50 por perdida (nunca abaixo de 0). */
export function dodrioScore(player: DodrioPlayer): number {
  const score = player.picked.reduce((sum, amount, kind) => sum + amount * SCORE_MULTIPLIERS[kind]!, 0);
  const lost = player.missed * MISSED_PENALTY;
  return Math.min(MAX_SCORE, Math.max(0, score - lost));
}

export function berriesPicked(player: DodrioPlayer): number {
  return Math.min(MAX_BERRIES, player.picked[0] + player.picked[1] + player.picked[2]);
}

/** SetRandomPrize e TryGivePrize: com o maior placar em 3000 ou mais, quem fez esse placar ganha a Berry sorteada. */
export function dodrioPrize(game: DodrioGame, random: () => number): { item: string; winners: number[] } | undefined {
  const scores = game.players.map(dodrioScore);
  const best = Math.max(...scores);
  if (best < PRIZE_SCORE) return undefined;
  const set = PRIZE_BERRIES[game.players.length]!;
  return { item: set[Math.floor(random() * set.length)]!, winners: scores.flatMap((score, index) => (score === best ? [index] : [])) };
}
