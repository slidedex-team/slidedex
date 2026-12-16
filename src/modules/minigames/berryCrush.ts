/**
 * Berry Crush (berry_crush.c): de 2 a 5 treinadores esmagam uma Berry cada no Direct Corner. Cada aperto
 * conta, quem aperta junto ganha bônus (sSyncPressBonus) e o jogo acaba quando o total chega à soma da
 * dificuldade das Berries (gBerryCrush_BerryData). A maciez (silkiness) sai das checagens de "brilho grande"
 * e o pó é a soma do pó das Berries x jogadores x maciez, para cada um.
 *
 * No Discord o aperto é um botão: "juntos" vira o mesmo intervalo de SYNC_MS (no GBA é o mesmo quadro) e a
 * checagem do brilho grande olha SPARKLE_MS em vez de 30 quadros, porque ninguém clica 8 vezes por segundo.
 */

/** gBerryCrush_BerryData: apertos que a Berry pede e o pó que ela rende. */
export const BERRY_CRUSH_DATA: Record<string, { difficulty: number; powder: number }> = {
  "cheri-berry": { difficulty: 50, powder: 20 },
  "chesto-berry": { difficulty: 50, powder: 20 },
  "pecha-berry": { difficulty: 50, powder: 20 },
  "rawst-berry": { difficulty: 50, powder: 20 },
  "aspear-berry": { difficulty: 50, powder: 20 },
  "leppa-berry": { difficulty: 50, powder: 30 },
  "oran-berry": { difficulty: 50, powder: 30 },
  "persim-berry": { difficulty: 50, powder: 30 },
  "lum-berry": { difficulty: 50, powder: 30 },
  "sitrus-berry": { difficulty: 50, powder: 30 },
  "figy-berry": { difficulty: 60, powder: 50 },
  "wiki-berry": { difficulty: 60, powder: 50 },
  "mago-berry": { difficulty: 60, powder: 50 },
  "aguav-berry": { difficulty: 60, powder: 50 },
  "iapapa-berry": { difficulty: 60, powder: 50 },
  "razz-berry": { difficulty: 80, powder: 70 },
  "bluk-berry": { difficulty: 80, powder: 70 },
  "nanab-berry": { difficulty: 80, powder: 70 },
  "wepear-berry": { difficulty: 80, powder: 70 },
  "pinap-berry": { difficulty: 80, powder: 70 },
  "pomeg-berry": { difficulty: 100, powder: 100 },
  "kelpsy-berry": { difficulty: 100, powder: 100 },
  "qualot-berry": { difficulty: 100, powder: 100 },
  "hondew-berry": { difficulty: 100, powder: 100 },
  "grepa-berry": { difficulty: 100, powder: 100 },
  "tamato-berry": { difficulty: 130, powder: 150 },
  "cornn-berry": { difficulty: 130, powder: 150 },
  "magost-berry": { difficulty: 130, powder: 150 },
  "rabuta-berry": { difficulty: 130, powder: 150 },
  "nomel-berry": { difficulty: 130, powder: 150 },
  "spelon-berry": { difficulty: 160, powder: 250 },
  "pamtre-berry": { difficulty: 160, powder: 250 },
  "watmel-berry": { difficulty: 160, powder: 250 },
  "durin-berry": { difficulty: 160, powder: 250 },
  "belue-berry": { difficulty: 160, powder: 250 },
  "liechi-berry": { difficulty: 180, powder: 500 },
  "ganlon-berry": { difficulty: 180, powder: 500 },
  "salac-berry": { difficulty: 180, powder: 500 },
  "petaya-berry": { difficulty: 180, powder: 500 },
  "apicot-berry": { difficulty: 180, powder: 500 },
  "lansat-berry": { difficulty: 200, powder: 750 },
  "starf-berry": { difficulty: 200, powder: 750 },
  "enigma-berry": { difficulty: 150, powder: 200 },
};

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
/** sSyncPressBonus: apertos extras quando 1, 2, 3, 4 ou 5 apertam juntos. */
const SYNC_PRESS_BONUS = [0, 1, 2, 3, 5];
/** sBigSparkleThresholds: apertos (sem bônus) por checagem para o brilho grande, de 2 a 5 jogadores. */
const BIG_SPARKLE_THRESHOLDS = [5, 7, 9, 12];
/** sSparkleThresholds: apertos na checagem para 1 a 4 de sparkleAmount (com o BUGFIX: no jogo só saem 0, 1 e 4). */
const SPARKLE_THRESHOLDS = [
  [2, 4, 6, 7],
  [3, 5, 8, 11],
  [3, 7, 11, 15],
  [4, 8, 12, 17],
];
export const SYNC_MS = 250;
export const SPARKLE_MS = 1500;
/** MAX_TIME (10 * 60 * 60 quadros): passou disso, "Time's up". */
export const MAX_TIME_MS = 10 * 60_000;
/** O esmagador desce até 32 (newDepth). */
export const MAX_DEPTH = 32;

export interface CrushPlayer {
  userId: string;
  name: string;
  berry: string;
  presses: number;
  /** numSyncedAPresses */
  synced: number;
}

export interface CrushGame {
  players: CrushPlayer[];
  startedAt: number;
  /** targetAPresses */
  target: number;
  /** Soma do pó das Berries (game->powder). */
  powderSum: number;
  /** totalAPresses, com os bônus */
  total: number;
  bucket: { index: number; pressers: number[]; presses: number };
  sparkle: { window: number; counter: number; big: number; checks: number; amount?: number; bigNow?: boolean };
  /** O último intervalo fechado (os impactos na tela): quem apertou e quantos apertos. */
  last?: { pressers: number[]; presses: number; at: number };
  endedAt?: number;
  timeUp?: boolean;
}

export interface CrushResults {
  timeMs: number;
  /** Q24.8 (& 0xFFFF): apertos por segundo, como no SaveResults. */
  pressingSpeed: number;
  silkiness: number;
  powder: number;
  /** Jogadores do que mais apertou para o que menos apertou. */
  ranking: { userId: string; name: string; presses: number; synced: number }[];
}

export function newCrushGame(players: { userId: string; name: string; berry: string }[], now: number): CrushGame {
  const stats = players.map((player) => BERRY_CRUSH_DATA[player.berry] ?? BERRY_CRUSH_DATA["cheri-berry"]!);
  return {
    players: players.map((player) => ({ ...player, presses: 0, synced: 0 })),
    startedAt: now,
    target: stats.reduce((sum, stat) => sum + stat.difficulty, 0),
    powderSum: stats.reduce((sum, stat) => sum + stat.powder, 0),
    total: 0,
    bucket: { index: 0, pressers: [], presses: 0 },
    sparkle: { window: 0, counter: 0, big: 0, checks: 0 },
  };
}

function closeSparkleWindow(game: CrushGame): void {
  const { sparkle } = game;
  const big = sparkle.counter > BIG_SPARKLE_THRESHOLDS[game.players.length - 2]!;
  if (big) sparkle.big++;
  sparkle.amount = SPARKLE_THRESHOLDS[game.players.length - 2]!.filter((threshold) => sparkle.counter >= threshold).length;
  sparkle.bigNow = big;
  sparkle.checks++;
  sparkle.counter = 0;
  sparkle.window++;
}

/** Fecha o intervalo de agora: quem apertou nele apertou "junto" e os apertos entram no total. */
function flush(game: CrushGame): void {
  const { bucket } = game;
  if (!bucket.presses) return;
  const at = bucket.index * SYNC_MS;
  while (game.sparkle.window < Math.floor(at / SPARKLE_MS)) closeSparkleWindow(game);
  const together = bucket.pressers.length;
  if (together > 1) for (const index of bucket.pressers) game.players[index]!.synced++;
  game.sparkle.counter += bucket.presses;
  game.total += bucket.presses + SYNC_PRESS_BONUS[together - 1]!;
  game.last = { pressers: [...bucket.pressers], presses: bucket.presses, at: game.startedAt + (bucket.index + 1) * SYNC_MS };
  game.bucket = { index: bucket.index, pressers: [], presses: 0 };
  if (game.total >= game.target) finish(game, game.startedAt + (bucket.index + 1) * SYNC_MS);
}

function finish(game: CrushGame, at: number): void {
  game.endedAt = at;
  closeSparkleWindow(game);
}

/** Um aperto do botão (o A no GBA). */
export function pressCrush(game: CrushGame, playerIndex: number, now: number): void {
  if (game.endedAt !== undefined || !game.players[playerIndex]) return;
  const index = Math.max(0, Math.floor((now - game.startedAt) / SYNC_MS));
  if (index !== game.bucket.index) {
    flush(game);
    if (game.endedAt !== undefined) return;
    game.bucket = { index, pressers: [], presses: 0 };
  }
  game.players[playerIndex]!.presses++;
  game.bucket.presses++;
  if (!game.bucket.pressers.includes(playerIndex)) game.bucket.pressers.push(playerIndex);
}

/** O relógio: fecha o intervalo que já passou e vê se o tempo acabou. */
export function tickCrush(game: CrushGame, now: number): void {
  if (game.endedAt !== undefined) return;
  if (Math.floor((now - game.startedAt) / SYNC_MS) > game.bucket.index) flush(game);
  if (game.endedAt === undefined && now - game.startedAt >= MAX_TIME_MS) {
    game.timeUp = true;
    finish(game, game.startedAt + MAX_TIME_MS);
  }
}

/** Quanto o esmagador já desceu (0 a 32). */
export function crushDepth(game: CrushGame): number {
  return game.endedAt !== undefined && !game.timeUp ? MAX_DEPTH : Math.min(MAX_DEPTH, Math.floor((game.total * MAX_DEPTH) / Math.max(1, game.target)));
}

/** Os cálculos do fim do jogo (Q24.8 como no GBA). */
export function crushResults(game: CrushGame): CrushResults {
  const timeMs = (game.endedAt ?? game.startedAt) - game.startedAt;
  const frames = Math.max(1, Math.floor((timeMs * 60) / 1000));
  const time = Math.floor((frames * 256) / 60);
  const presses = game.players.reduce((sum, player) => sum + player.presses, 0);
  const pressingSpeed = Math.floor((presses * 256 * 256) / Math.max(1, time)) & 0xffff;
  const checks = Math.max(1, game.sparkle.checks);
  const silkinessQ8 = Math.floor((game.sparkle.big * 50 * 256 * 256) / (checks * 256)) + 50 * 256;
  const silkiness = (silkinessQ8 >> 8) & 0x7f;
  const fraction = Math.floor((silkiness * 256 * 256) / (100 * 256));
  const powder = game.timeUp ? 0 : Math.floor((game.powderSum * game.players.length * 256 * fraction) / 256) >> 8;
  const ranking = game.players.map(({ userId, name, presses: count, synced }) => ({ userId, name, presses: count, synced })).sort((a, b) => b.presses - a.presses);
  return { timeMs, pressingSpeed, silkiness, powder, ranking };
}

/** sPressingSpeedConversionTable: a parte de baixo do Q24.8 vira 2 casas decimais ("12.34 vezes/s"). */
const SPEED_FRACTIONS = [50000000, 25000000, 12500000, 6250000, 3125000, 1562500, 781250, 390625];

export function pressingSpeedText(speed: number): string {
  let score = 0;
  for (let bit = 0; bit < 8; bit++) if (((speed & 0xff) >> (7 - bit)) & 1) score += SPEED_FRACTIONS[bit]!;
  return String(speed >> 8) + "." + String(Math.floor(score / 1000000)).padStart(2, "0");
}
