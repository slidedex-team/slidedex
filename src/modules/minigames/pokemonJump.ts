/**
 * Pokémon Jump (pokemon_jump.c): de 2 a 5 treinadores, cada um com um Pokémon pequeno, pulam a corda de cipó
 * do Joyful Game Corner. Cada volta que todos passam vale 10 pontos e uma sequência a mais; quem pula junto
 * ganha bônus (sScoreBonuses) e 5 juntos é um "Excelente". O primeiro que tropeça acaba o jogo para todos.
 *
 * No Discord a corda é a mensagem: ela avisa quando o cipó chega embaixo e o botão Pular precisa ser apertado
 * dentro da janela. Pular antes do aviso é tropeçar (no GBA, quem pula cedo cai antes do cipó passar). Os
 * Pokémon lentos (JUMP_TYPE_SLOW) ficam mais tempo no ar e os rápidos menos, então a janela muda com eles.
 */

export type JumpType = "slow" | "normal" | "fast";

/** sPokeJumpMons: quem pode entrar e como pula. */
export const POKEMON_JUMP_SPECIES: Record<string, JumpType> = {
  "bulbasaur": "slow", "charmander": "fast", "squirtle": "normal", "caterpie": "fast", "metapod": "fast", "weedle": "fast",
  "kakuna": "fast", "rattata": "fast", "raticate": "fast", "pikachu": "normal", "sandshrew": "normal", "nidoran-f": "normal",
  "nidoran-m": "normal", "clefairy": "normal", "vulpix": "normal", "jigglypuff": "slow", "oddish": "slow", "paras": "fast",
  "meowth": "normal", "psyduck": "slow", "mankey": "fast", "growlithe": "fast", "poliwag": "slow", "bellsprout": "slow",
  "shellder": "fast", "krabby": "fast", "exeggcute": "slow", "cubone": "normal", "ditto": "slow", "eevee": "normal",
  "omanyte": "fast", "kabuto": "fast", "chikorita": "slow", "cyndaquil": "fast", "totodile": "normal", "spinarak": "fast",
  "pichu": "normal", "cleffa": "normal", "igglybuff": "slow", "togepi": "slow", "mareep": "normal", "bellossom": "slow",
  "marill": "slow", "sunkern": "slow", "wooper": "slow", "pineco": "slow", "snubbull": "normal", "shuckle": "slow",
  "teddiursa": "normal", "slugma": "slow", "swinub": "normal", "houndour": "fast", "phanpy": "normal", "porygon2": "normal",
  "tyrogue": "fast", "smoochum": "slow", "elekid": "fast", "magby": "fast", "larvitar": "fast", "treecko": "fast",
  "torchic": "slow", "mudkip": "normal", "marshtomp": "normal", "poochyena": "fast", "zigzagoon": "normal", "linoone": "normal",
  "wurmple": "fast", "silcoon": "slow", "cascoon": "slow", "lotad": "slow", "seedot": "fast", "ralts": "normal",
  "kirlia": "normal", "surskit": "slow", "shroomish": "slow", "nincada": "fast", "whismur": "normal", "azurill": "slow",
  "skitty": "normal", "sableye": "normal", "mawile": "normal", "aron": "fast", "meditite": "slow", "electrike": "fast",
  "plusle": "fast", "minun": "fast", "volbeat": "normal", "illumise": "normal", "roselia": "slow", "gulpin": "slow",
  "numel": "slow", "torkoal": "slow", "spoink": "normal", "trapinch": "slow", "cacnea": "slow", "anorith": "fast",
  "wynaut": "normal", "snorunt": "normal", "clamperl": "fast", "bagon": "fast",
};

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
/** MAX_JUMP_SCORE e MAX_JUMPS */
const MAX_SCORE = 99990;
const MAX_JUMPS = 9999;
/** sScoreBonuses: pontos extras por quantos pularam juntos. */
const SCORE_BONUSES = [0, 0, 50, 100, 200, 500];
/** Pulos "juntos": no mesmo SYNC_MS (no GBA, todos no alto do pulo quando o cipó passa). */
export const SYNC_MS = 400;
/** O tempo em que o cipó sobe e desce antes de chegar embaixo de novo. */
const SWING_MIN_MS = 1500;
const SWING_MAX_MS = 3000;
/** A janela do pulo começa larga e fecha conforme o cipó acelera (vineSpeedStage). */
const WINDOW_START_MS = 2600;
const WINDOW_MIN_MS = 1300;
const AIR_TIME_MS: Record<JumpType, number> = { slow: 200, normal: 0, fast: -200 };
/** sPrizeItems e sPrizeQuantityData */
export const PRIZE_BERRIES = ["leppa-berry", "lum-berry", "sitrus-berry", "figy-berry", "wiki-berry", "mago-berry", "aguav-berry", "iapapa-berry"];
const PRIZE_QUANTITIES: [number, number][] = [[5000, 1], [8000, 2], [12000, 3], [16000, 4], [20000, 5]];

export interface JumpPlayer {
  userId: string;
  name: string;
  species: number;
  jumpType: JumpType;
  /** Quando apertou Pular nesta volta. */
  pressedAt?: number;
  hit?: boolean;
}

export interface JumpGame {
  players: JumpPlayer[];
  phase: "swing" | "window" | "over";
  /** Quando o cipó chega embaixo (a janela abre). */
  opensAt: number;
  score: number;
  jumpsInRow: number;
  excellentsInRow: number;
  excellentsRecord: number;
  /** Quantos pularam juntos na última volta (para mostrar o bônus). */
  lastBonus?: number;
}

export function windowMs(game: JumpGame, player: JumpPlayer): number {
  return Math.max(WINDOW_MIN_MS, WINDOW_START_MS - 50 * Math.floor(game.jumpsInRow / 5)) + AIR_TIME_MS[player.jumpType];
}

export function newJumpGame(players: { userId: string; name: string; species: number; jumpType: JumpType }[], now: number, random: () => number): JumpGame {
  const game: JumpGame = { players: players.map((player) => ({ ...player })), phase: "swing", opensAt: 0, score: 0, jumpsInRow: 0, excellentsInRow: 0, excellentsRecord: 0 };
  nextSwing(game, now, random);
  return game;
}

function nextSwing(game: JumpGame, now: number, random: () => number): void {
  game.phase = "swing";
  game.opensAt = now + SWING_MIN_MS + Math.floor(random() * (SWING_MAX_MS - SWING_MIN_MS));
  for (const player of game.players) delete player.pressedAt;
}

/** ResetVineAfterHit: alguém tropeçou e o jogo acaba. */
function trip(game: JumpGame, player: JumpPlayer): void {
  player.hit = true;
  game.phase = "over";
}

/** Apertou Pular: antes do cipó chegar é tropeço; dentro da janela, passou. */
export function pressJump(game: JumpGame, playerIndex: number, now: number): void {
  const player = game.players[playerIndex];
  if (!player || game.phase === "over" || player.pressedAt !== undefined) return;
  if (now < game.opensAt) return trip(game, player);
  player.pressedAt = now;
}

/** O relógio: abre a janela, e quando ela fecha conta a volta (TryUpdateScore) ou derruba quem não pulou. */
export function tickJump(game: JumpGame, now: number, random: () => number): void {
  if (game.phase === "over") return;
  if (game.phase === "swing" && now >= game.opensAt) game.phase = "window";
  if (game.phase !== "window") return;
  const late = game.players.filter((player) => player.pressedAt === undefined && now > game.opensAt + windowMs(game, player));
  if (late.length) {
    for (const player of late) trip(game, player);
    return;
  }
  if (game.players.some((player) => player.pressedAt === undefined)) return;
  const together = largestGroup(game.players.map((player) => player.pressedAt!));
  game.excellentsInRow = together === MAX_PLAYERS ? game.excellentsInRow + 1 : 0;
  game.excellentsRecord = Math.max(game.excellentsRecord, game.excellentsInRow);
  game.jumpsInRow = Math.min(MAX_JUMPS, game.jumpsInRow + 1);
  game.lastBonus = together > 1 ? together : undefined;
  game.score = Math.min(MAX_SCORE, game.score + 10 + (together > 1 ? SCORE_BONUSES[together]! : 0));
  nextSwing(game, now, random);
}

/** Maior grupo de pulos dentro de SYNC_MS (GetNumPlayersForBonus). */
function largestGroup(times: number[]): number {
  const sorted = [...times].sort((a, b) => a - b);
  let best = 0;
  for (let start = 0; start < sorted.length; start++) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1]! - sorted[start]! <= SYNC_MS) end++;
    best = Math.max(best, end - start + 1);
  }
  return best;
}

/** GetPrizeData: com 5000 pontos ou mais, uma Berry da lista (a mesma para todos) e a quantidade pela pontuação. */
export function jumpPrize(score: number, random: () => number): { item: string; quantity: number } | undefined {
  let quantity = 0;
  for (const [needed, amount] of PRIZE_QUANTITIES) {
    if (score >= needed) quantity = amount;
    else break;
  }
  if (!quantity) return undefined;
  return { item: PRIZE_BERRIES[Math.floor(random() * PRIZE_BERRIES.length)]!, quantity };
}
