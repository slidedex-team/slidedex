import type { Pokeblock, PokeblockColor } from "../../domain/battle/types.js";
import { randomCall } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { berries, berryOf, type Berry } from "../campaign/emerald/berryData.js";

/**
 * Berry Blender (berry_blender.c): de 2 a 4 pessoas põem uma Berry cada, e quem aperta A quando a seta passa no próprio
 * marcador acelera o copo. Quando a barra enche, todos ganham o mesmo Pokéblock, que sai das Berries e da velocidade.
 *
 * O jogo daqui anda quadro a quadro com as contas do GBA (a seta, a velocidade, a barra e os apertos dos NPCs). Só o
 * aperto muda: ninguém acerta 8 quadros pelo Discord, então a cada volta a mensagem avisa quando a seta chega e o tempo
 * da resposta diz se foi Best, Good ou nada. Apertar fora da hora é Miss, como no jogo.
 */

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
const MAX_PROGRESS = 1000;
const MIN_SPEED = 0x80;
/** sPlayerIdMap: que marcador (alto à esquerda, alto à direita, embaixo à esquerda, embaixo à direita) é de quem. */
export const ARROW_OF: Record<number, readonly number[]> = { 2: [1, 2], 3: [1, 2, 3], 4: [0, 1, 2, 3] };
/** sArrowHitRangeStart */
const HIT_START = [32, 224, 96, 160] as const;
/** sArrowStartPos[sArrowStartPosIds] */
export const startPos = (players: number): number => (players === 4 ? 0 : 0xc000);
/** sNumPlayersToSpeedDivisor */
const DIVISOR: Record<number, number> = { 2: 2, 3: 3, 4: 4 };
/** 99 min 59 s em quadros. */
const MAX_FRAMES = 99 * 3600 + 59 * 60;

/** A volta da seta até o aviso, e quanto tempo depois dele ainda vale: mais curto conforme o copo acelera. */
export const SPIN_MS = 1300;
const BEST_MS = [1100, 750] as const;
const GOOD_MS = [2200, 1500] as const;
/** O segundo clique de um aperto duplo não conta como fora da hora. */
const ECHO_MS = 600;

export type BlenderScore = "best" | "good" | "miss";
export type BlenderNpc = "mister" | "laddie" | "lassie" | "master" | "dude" | "miss";

export interface BlenderPlayer {
  /** Sem userId é um NPC. */
  userId?: string;
  npc?: BlenderNpc;
  name: string;
  berry: string;
  best: number;
  good: number;
  miss: number;
}

export interface BlenderGame {
  players: BlenderPlayer[];
  /** "spin": a seta ainda não chegou; "now": é a hora de apertar. */
  phase: "spin" | "now" | "over";
  changesAt: number;
  openedAt: number;
  /** Quem já apertou nesta volta, e o que valeu. */
  pressed: (BlenderScore | undefined)[];
  /** O que cada um fez na volta que acabou de passar (os símbolos na tela). */
  shown: (BlenderScore | undefined)[];
  arrow: number;
  speed: number;
  progress: number;
  /** maxProgressBarValue: a barra desenhada, que anda 2 por quadro. */
  bar: number;
  maxRpm: number;
  frames: number;
  slowdown: number;
  /** Voltas seguidas em que ninguém apertou. */
  idle: number;
  /** tDidInput e o Miss que o NPC marca 5 quadros depois. */
  npcs: { did: boolean; miss?: number }[];
}

/** InitLocalPlayers: quem está em cada mesa do saguão do Contest Hall. */
export const BLENDER_TABLES: Record<number, readonly BlenderNpc[]> = { 1: ["mister"], 2: ["dude", "lassie"], 3: ["miss", "laddie", "lassie"] };
export const BLENDER_NPC_NAMES: Record<BlenderNpc, string> = { mister: "MISTER", laddie: "LADDIE", lassie: "LASSIE", master: "MASTER", dude: "DUDE", miss: "MISS" };

/** sOpponentBerrySets, pela posição da Berry (0 é a Cheri). */
const OPPONENT_SETS = [
  [4, 3, 2], [0, 4, 3], [1, 0, 4], [2, 1, 0], [3, 2, 1],
  [0, 2, 3], [1, 3, 4], [2, 4, 0], [3, 0, 1], [4, 1, 2],
] as const;
/** sBerryMasterBerries: Spelon, Pamtre, Watmel, Durin e Belue. */
const MASTER_BERRIES = [30, 31, 32, 33, 34] as const;

/** SetOpponentsBerryData: a Berry que cada NPC põe, conforme a do jogador. */
export function opponentBerries(item: string, npcs: readonly BlenderNpc[]): string[] {
  const all = berries();
  const index = all.findIndex((berry) => berry.item === item);
  let set: number;
  if (item === "enigma-berry") {
    const { flavors } = berryOf(item)!;
    set = 5 + flavors.reduce((lowest, value, flavor) => (flavors[lowest]! > value ? flavor : lowest), 0);
  } else set = index >= 5 ? (index % 5) + 5 : index;
  return npcs.map((npc, seat) => {
    if (npc !== "master") return all[OPPONENT_SETS[set]![seat]!]!.item;
    const berry = MASTER_BERRIES[set % 5]!;
    return all[index >= 30 && index < 35 ? berry - 5 : berry]!.item;
  });
}

export function newBlenderGame(players: Pick<BlenderPlayer, "userId" | "npc" | "name" | "berry">[], now: number): BlenderGame {
  return {
    players: players.map((player) => ({ ...player, best: 0, good: 0, miss: 0 })),
    phase: "spin",
    changesAt: now + SPIN_MS,
    openedAt: 0,
    pressed: players.map(() => undefined),
    shown: players.map(() => undefined),
    arrow: startPos(players.length),
    speed: MIN_SPEED,
    progress: 0,
    bar: 0,
    maxRpm: 0,
    frames: 0,
    slowdown: 0,
    idle: 0,
    npcs: players.map(() => ({ did: false })),
  };
}

/** Onde a seta aparece na tela parada: no marcador de quem falta apertar na hora certa, e meia volta antes enquanto gira. */
export function shownArrow(game: BlenderGame): number {
  const waiting = Math.max(0, game.players.findIndex((player, index) => player.userId && !game.pressed[index]));
  return ((HIT_START[ARROW_OF[game.players.length]![waiting]!]! << 8) + (game.phase === "spin" ? 0x8000 : 0)) & 0xffff;
}

/** ArrowSpeedToRPM: em centésimos. */
export const rpmOf = (speed: number): number => Math.floor((60 * 60 * 100 * speed) / 0x10000);

export const blenderRpm = (rpm: number): string => Math.floor(rpm / 100) + "." + String(rpm % 100).padStart(2, "0") + " RPM";

const windowOf = (range: readonly [number, number], speed: number): number => Math.round(range[0] - ((range[0] - range[1]) * Math.min(2000, speed)) / 2000);

export function pressBlender(game: BlenderGame, index: number, now: number): void {
  if (game.phase === "over" || game.pressed[index] || !game.players[index]?.userId) return;
  if (game.phase === "spin") {
    if (game.shown[index] && now < game.changesAt - SPIN_MS + ECHO_MS) return;
    game.pressed[index] = "miss";
    return;
  }
  game.pressed[index] = now - game.openedAt <= windowOf(BEST_MS, game.speed) ? "best" : "good";
}

/** Anda o relógio: abre a hora de apertar e, quando todos apertaram (ou ela passou), a seta dá a volta. */
export function tickBlender(game: BlenderGame, now: number, rng: Rng): void {
  if (game.phase === "over") return;
  if (game.phase === "spin") {
    if (now < game.changesAt) return;
    game.phase = "now";
    game.openedAt = now;
    game.changesAt = now + windowOf(GOOD_MS, game.speed);
    return;
  }
  const waiting = game.players.some((player, index) => player.userId && !game.pressed[index]);
  if (waiting && now < game.changesAt) return;
  game.idle = game.pressed.some(Boolean) ? 0 : game.idle + 1;
  turn(game, rng);
  if (game.bar >= MAX_PROGRESS) return;
  game.phase = "spin";
  game.changesAt = now + SPIN_MS;
}

/** Uma volta inteira da seta, quadro a quadro (CB2_PlayBlender), com o que cada um apertou valendo quando ela passa. */
export function turn(game: BlenderGame, rng: Rng): void {
  const count = game.players.length;
  const arrows = ARROW_OF[count]!;
  const todo = game.pressed.map((score) => score);
  game.shown = [...game.pressed];
  game.pressed = game.players.map(() => undefined);
  // o que chega no quadro seguinte (gRecvCmds)
  const commands: (BlenderScore | undefined)[] = game.players.map(() => undefined);
  let turned = 0;
  while (turned < 0x10000) {
    game.arrow = (game.arrow + game.speed) & 0xffff;
    turned += game.speed;
    if (game.frames < MAX_FRAMES) game.frames++;
    const place = (game.arrow >> 8) + 24;
    for (const [index, score] of todo.entries()) {
      if (!score) continue;
      const at = place - HIT_START[arrows[index]!]!;
      // sArrowHitRangeStart passa de 256 no marcador do alto à direita: a conta do jogo não dá a volta
      if (score === "miss" || (score === "good" ? at >= 0 && at < 48 : at >= 20 && at < 48) || turned >= 0x10000) {
        commands[index] = score;
        todo[index] = undefined;
      }
    }
    if (++game.slowdown > 5) {
      if (game.speed > MIN_SPEED) game.speed--;
      game.slowdown = 0;
    }
    for (const [index, score] of commands.entries()) {
      if (!score) continue;
      commands[index] = undefined;
      hit(game, index, score);
    }
    if (game.bar < Math.min(0xffff, game.progress)) game.bar += 2;
    game.maxRpm = Math.max(game.maxRpm, rpmOf(game.speed));
    if (game.bar >= MAX_PROGRESS) {
      game.phase = "over";
      return;
    }
    for (const [index, player] of game.players.entries()) if (player.npc) npcTurn(game, index, player.npc, place, arrows[index]!, commands, rng);
  }
}

/** UpdateSpeedFromHit e a barra de UpdateOpponentScores. */
function hit(game: BlenderGame, index: number, score: BlenderScore): void {
  const divisor = DIVISOR[game.players.length]!;
  const player = game.players[index]!;
  if (score === "best") game.speed += Math.trunc((game.speed < 1500 ? 384 : 128) / divisor);
  else if (score === "good") game.speed += game.speed < 1500 ? Math.trunc(256 / divisor) : 0;
  else game.speed = Math.max(MIN_SPEED, game.speed - Math.trunc(256 / divisor));
  if (score === "best") game.progress = Math.min(MAX_PROGRESS, game.progress + Math.floor(game.speed / 55));
  if (score === "good") game.progress += Math.floor(game.speed / 70);
  player[score] = Math.min(999, player[score] + 1);
  game.shown[index] = score;
}

/** Task_HandleOpponent1 a 3 e Task_HandleBerryMaster. */
function npcTurn(game: BlenderGame, index: number, npc: BlenderNpc, place: number, arrow: number, commands: (BlenderScore | undefined)[], rng: Rng): void {
  const state = game.npcs[index]!;
  if (state.miss !== undefined && --state.miss < 0) {
    delete state.miss;
    commands[index] = "miss";
  }
  const start = HIT_START[arrow]!;
  // o 2 e o 3 olham um pedaço diferente do BEST, com a conta de 16 bits dando a volta
  const near = index === 1 ? place >= start + 20 && place < start + 28 : (place & 0xff) > start + 20 && (place & 0xff) < start + 40;
  if (!near) {
    state.did = false;
    return;
  }
  if (state.did) return;
  state.did = true;
  if (npc === "master") {
    commands[index] = "best";
    return;
  }
  const roll = Math.floor(randomCall(rng) / 655);
  const set = (score: BlenderScore) => (commands[index] = score);
  const slow = game.speed < 500;
  if (index === 1) {
    // o jogo sorteia o Best na velocidade baixa e escreve o Good por cima (o BUG do Task_HandleOpponent1)
    if (slow) set("good");
    else if (game.speed < 1500) {
      if (roll > 80) set("best");
      else if (roll >= 21) set("good");
      else if (roll < 10) state.miss = 5;
    } else if (roll > 90) set("best");
    else if (roll >= 71) set("good");
    else if (roll < 30) state.miss = 5;
  } else if (index === 2) {
    if (slow) set(roll > 66 ? "best" : "good");
    else if (roll > 65) set("best");
    else if (roll > 40) set("good");
    else if (roll < 10) state.miss = 5;
  } else if (slow) set(roll > 88 ? "best" : "good");
  else if (roll > 60) set("best");
  else if (roll > 55) set("good");
  else if (roll < 5) state.miss = 5;
}

/** SortScores: Best vale mais que Good, e o Miss desempata. */
export function blenderPlaces(game: BlenderGame): number[] {
  const points = (player: BlenderPlayer) => 1_000_000 * player.best + 1000 * player.good + 1000 - player.miss;
  return game.players.map((_, index) => index).sort((a, b) => points(game.players[b]!) - points(game.players[a]!) || a - b);
}

/** sBlackPokeblockFlavorFlags: os três sabores do Pokéblock preto (picante, seco, doce, amargo e azedo). */
const BLACK_FLAVORS = [[2, 3, 4], [1, 2, 4], [0, 1, 4], [1, 3, 4], [0, 3, 4], [1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2], [0, 2, 4]] as const;
const PLAIN: readonly PokeblockColor[] = ["red", "blue", "pink", "green", "yellow"];
const MIXED: readonly PokeblockColor[] = ["purple", "indigo", "brown", "lite-blue", "olive"];

/** CalculatePokeblock: o Pokéblock que sai das Berries e da velocidade máxima (em centésimos de RPM). */
export function makePokeblock(items: readonly string[], maxRpm: number, rng: Rng): Pokeblock {
  const blended = items.map((item) => berryOf(item)!);
  const total = (value: (berry: Berry) => number) => blended.reduce((sum, berry) => sum + value(berry), 0);
  const sums = [0, 1, 2, 3, 4].map((flavor) => total((berry) => berry.flavors[flavor]!));
  let flavors = sums.map((sum, flavor) => sum - sums[(flavor + 1) % 5]!);
  const negatives = flavors.filter((flavor) => flavor < 0).length;
  flavors = flavors.map((flavor) => (flavor <= 0 || flavor < negatives ? 0 : flavor - negatives));
  const factor = Math.floor(maxRpm / 333) + 100;
  flavors = flavors.map((flavor) => {
    const tenths = Math.floor((flavor * factor) / 10);
    return Math.floor(tenths / 10) + (tenths % 10 > 4 ? 1 : 0);
  });
  const color = colorOf(items, flavors, negatives);
  const feel = Math.max(0, Math.floor(total((berry) => berry.smoothness) / items.length) - items.length);
  if (color === "black") {
    const picked: readonly number[] = BLACK_FLAVORS[randomCall(rng) % BLACK_FLAVORS.length]!;
    flavors = flavors.map((_, flavor) => (picked.includes(flavor) ? 2 : 0));
  }
  const [spicy, dry, sweet, bitter, sour] = flavors.map((flavor) => Math.min(255, flavor)) as [number, number, number, number, number];
  return { color, spicy, dry, sweet, bitter, sour, feel: Math.min(255, feel) };
}

/** CalculatePokeblockColor */
function colorOf(items: readonly string[], flavors: readonly number[], negatives: number): PokeblockColor {
  const present = flavors.flatMap((value, flavor) => (value > 0 ? [flavor] : []));
  if (!present.length || negatives > 3 || new Set(items).size < items.length) return "black";
  if (present.length > 3) return "white";
  if (present.length === 3) return "gray";
  if (flavors.some((flavor) => flavor > 50)) return "gold";
  if (present.length === 1) return PLAIN[present[0]!]!;
  const [first, second] = present as [number, number];
  return MIXED[flavors[first]! >= flavors[second]! ? first : second]!;
}
