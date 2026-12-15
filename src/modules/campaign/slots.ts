import type { Rng } from "../../domain/pokemon/types.js";
import { random16 } from "../../domain/pokemon/rng.js";

/**
 * Slot machines do Game Corner (src/slot_machine.c do pokefirered): os 3 rolos de 21 símbolos, a tendência (bias) que
 * cada rodada sorteia em CalcSlotBias e decide onde os rolos param (StopReel1/2/3), e o pagamento das linhas (CalcPayout).
 * O momento do aperto do botão, que no GBA depende do reflexo, aqui é uma posição sorteada do rolo girando.
 */

export const REEL_LENGTH = 21;
export const MAX_COINS = 9999;
export const MAX_BET = 3;

export enum Icon {
  Seven,
  Rocket,
  Pikachu,
  Psyduck,
  Cherries,
  Magnemite,
  Shellder,
}

export enum Payout {
  None,
  Cherries2,
  Cherries3,
  MagShell,
  PikaPsy,
  Rocket,
  Seven,
}

export const ICON_NAMES: Record<Icon, string> = {
  [Icon.Seven]: "7",
  [Icon.Rocket]: "Rocket",
  [Icon.Pikachu]: "Pikachu",
  [Icon.Psyduck]: "Psyduck",
  [Icon.Cherries]: "Cereja",
  [Icon.Magnemite]: "Magnemite",
  [Icon.Shellder]: "Shellder",
};

const { Seven: S7, Rocket: RO, Pikachu: PI, Psyduck: PS, Cherries: CH, Magnemite: MA, Shellder: SH } = Icon;

/** sReelIconAnimByReelAndPos */
export const REELS: readonly (readonly Icon[])[] = [
  [S7, PS, CH, RO, PI, SH, PI, MA, S7, SH, PS, RO, CH, PI, SH, S7, MA, PI, RO, SH, PI],
  [S7, MA, CH, PS, RO, MA, CH, PS, PI, MA, CH, PS, S7, MA, CH, RO, PS, SH, MA, PS, CH],
  [S7, PS, SH, MA, PI, PS, SH, MA, PI, PS, MA, SH, PI, PS, MA, SH, PI, PS, MA, SH, RO],
];

/** sPayoutTable */
export const PAYOUTS: Record<Payout, number> = { [Payout.None]: 0, [Payout.Cherries2]: 2, [Payout.Cherries3]: 6, [Payout.MagShell]: 8, [Payout.PikaPsy]: 15, [Payout.Rocket]: 100, [Payout.Seven]: 300 };

/** sReelBiasChances: uma linha por máquina (GetRandomSlotMachineId escolhe qual). */
const BIAS_CHANCES = [
  [0x1fa1, 0x2eab, 0x3630, 0x39f3, 0x3bd4, 0x3bfc, 0x0049],
  [0x1f97, 0x2ea2, 0x3627, 0x39e9, 0x3bca, 0x3bf8, 0x0049],
  [0x1f91, 0x2e9b, 0x3620, 0x39e3, 0x3bc4, 0x3bf4, 0x0049],
  [0x1f87, 0x2e92, 0x3617, 0x39d9, 0x3bba, 0x3bef, 0x0050],
  [0x1f7f, 0x2e89, 0x360e, 0x39d1, 0x3bb2, 0x3bea, 0x0050],
  [0x1fc9, 0x2efc, 0x3696, 0x3a63, 0x3c49, 0x3c8b, 0x0073],
];

/** sSlotMachineIndices (field_specials.c): a máquina 0 é a mais comum, a 5 (a mais generosa) a mais rara. */
const MACHINE_INDICES = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5];

/** As 5 linhas na ordem de sRowAttributes / sLineStateTileIdxs: os 3 primeiros são as colunas (índice 3 * rolo + linha), o último a aposta mínima. */
export const LINES: readonly (readonly [number, number, number, number])[] = [
  [0, 4, 8, 3], // diagonal de cima para baixo
  [0, 3, 6, 2], // linha de cima
  [1, 4, 7, 1], // linha do meio
  [2, 5, 8, 2], // linha de baixo
  [2, 4, 6, 3], // diagonal de baixo para cima
];

const SECOND_REEL_PAIRS = [
  [0, 3], [0, 6], [3, 6],
  [1, 4], [1, 7], [4, 7],
  [2, 5], [2, 8], [5, 8],
  [0, 4], [0, 8], [4, 8],
  [2, 4], [2, 6], [4, 6],
] as const;

const THIRD_REEL_LINES = [
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

export interface SlotMachine {
  /** sReelBiasChances[machine] */
  machine: number;
  /** machineBias: o prêmio que os rolos tentam formar (Rocket e 7 ficam até sair). */
  bias: Payout;
  biasCooldown: number;
  bet: number;
  /** reelPositions: o símbolo logo acima da janela; as 3 linhas visíveis são as 3 posições seguintes. */
  reels: [number, number, number];
  /** Rolos já parados nesta rodada (sempre da esquerda para a direita); undefined fora da rodada. */
  stopped?: number;
  /** Resultado da última rodada (com a aposta que ela teve). */
  last?: { payout: number; reward: Payout; wins: boolean[]; bet: number };
}

export function randomMachineId(rng: Rng): number {
  return MACHINE_INDICES[random(rng) % MACHINE_INDICES.length]!;
}

export function newSlotMachine(machine: number): SlotMachine {
  return { machine: machine >= 0 && machine < BIAS_CHANCES.length ? machine : 0, bias: Payout.None, biasCooldown: 0, bet: 0, reels: [0, 0, 0] };
}

function random(rng: Rng): number {
  return random16(rng);
}

function icon(reel: number, pos: number): number {
  // StopReel1 lê fora da tabela quando a posição fica negativa: nunca é uma cereja
  return pos >= 0 && pos < REEL_LENGTH ? REELS[reel]![pos]! : -1;
}

/** TestReelIconAttribute */
export function iconPays(attr: Payout, value: number): boolean {
  switch (attr) {
    case Payout.None:
      return value !== Icon.Cherries;
    case Payout.Cherries2:
    case Payout.Cherries3:
      return value === Icon.Cherries;
    case Payout.MagShell:
      return value === Icon.Magnemite || value === Icon.Shellder;
    case Payout.PikaPsy:
      return value === Icon.Pikachu || value === Icon.Psyduck;
    case Payout.Rocket:
      return value === Icon.Rocket;
    case Payout.Seven:
      return value === Icon.Seven;
  }
  return false;
}

function rankOf(value: number): Payout {
  switch (value) {
    case Icon.Magnemite:
    case Icon.Shellder:
      return Payout.MagShell;
    case Icon.Pikachu:
    case Icon.Psyduck:
      return Payout.PikaPsy;
    case Icon.Rocket:
      return Payout.Rocket;
    case Icon.Seven:
      return Payout.Seven;
    default:
      return Payout.Cherries2;
  }
}

/** Os 9 símbolos à mostra (índice 3 * rolo + linha). */
export function visibleIcons(reels: readonly number[]): Icon[] {
  const icons: Icon[] = [];
  for (let reel = 0; reel < 3; reel++) for (let row = 0; row < 3; row++) icons[reel * 3 + row] = REELS[reel]![(reels[reel]! + 1 + row) % REEL_LENGTH]!;
  return icons;
}

/** Linhas acesas pela aposta (SetLineStatesByBet): 1 = meio, 2 = mais cima e baixo, 3 = mais as diagonais. */
export function lineActive(line: number, bet: number): boolean {
  return bet >= LINES[line]![3];
}

/**
 * Apostar (MainTask_SlotsGameLoop): ▼ põe 1 ficha, R completa até 3. Devolve as fichas tiradas do Coin Case e se a
 * rodada já começa sozinha (aposta 3 ou acabaram as fichas).
 */
export function placeBet(machine: SlotMachine, coins: number, amount: "one" | "max"): { taken: number; spin: boolean } {
  if (machine.stopped !== undefined || machine.bet >= MAX_BET || coins <= 0) return { taken: 0, spin: false };
  const taken = amount === "one" ? 1 : Math.min(MAX_BET - machine.bet, coins);
  machine.bet += taken;
  delete machine.last;
  return { taken, spin: machine.bet === MAX_BET || coins - taken === 0 };
}

/** CalcSlotBias + StartReels */
export function startSpin(machine: SlotMachine, rng: Rng): boolean {
  if (machine.stopped !== undefined || machine.bet <= 0) return false;
  const rval = Math.floor(random(rng) / 4);
  const chances = BIAS_CHANCES[machine.machine]!;
  let i = 0;
  for (; i < Payout.Seven; i++) if (rval < chances[i]!) break;
  if (machine.bias < Payout.Rocket) {
    if (machine.biasCooldown === 0 && (random(rng) & 0x3fff) < chances[Payout.Seven]!) machine.biasCooldown = random(rng) & 1 ? 5 : 60;
    if (machine.biasCooldown !== 0) {
      if (i === 0 && (random(rng) & 0x3fff) < Math.trunc(0.7 * 0x3fff)) machine.biasCooldown = random(rng) & 1 ? 5 : 60;
      machine.biasCooldown--;
    }
    machine.bias = i;
  }
  machine.stopped = 0;
  delete machine.last;
  return true;
}

/** StopReel1: o primeiro rolo para até 4 posições depois do aperto, puxando para o símbolo da tendência. */
function stopReel1(machine: SlotMachine, reel: number, nextPos: number, rng: Rng): number {
  const samples: number[] = [];
  if (machine.bias === Payout.None && reel === 0) {
    for (let i = 0; i < 5; i++) {
      let j = 0;
      for (let pos = nextPos - i + 1; j < 3; j++, pos++) {
        if (pos >= REEL_LENGTH) pos = 0;
        if (iconPays(Payout.Cherries2, icon(reel, pos))) break;
      }
      if (j === 3) samples.push(i);
    }
  } else if (machine.bias !== Payout.Cherries2 || reel === 0) {
    for (let i = 0, pos = nextPos + 1; i < 3; i++, pos++) {
      if (pos >= REEL_LENGTH) pos = 0;
      if (iconPays(machine.bias, icon(reel, pos))) {
        samples[0] = 0;
        break;
      }
    }
    for (let i = 0, pos = nextPos; i < 4; i++, pos--) {
      if (pos < 0) pos = REEL_LENGTH - 1;
      if (iconPays(machine.bias, icon(reel, pos))) samples.push(i + 1);
    }
  }
  const back = samples.length === 0 ? random(rng) % 5 : samples[random(rng) % samples.length]!;
  const dest = nextPos - back;
  return dest < 0 ? dest + REEL_LENGTH : dest;
}

/** TwoReelBiasCheck */
function twoReelCheck(reel0: number, pos0: number, reel1: number, pos1: number, bias: Payout): boolean {
  const icons = new Array<number>(9).fill(7);
  for (let i = 0; i < 3; i++) {
    icons[3 * reel0 + i] = REELS[reel0]![pos0]!;
    icons[3 * reel1 + i] = REELS[reel1]![pos1]!;
    if (++pos0 >= REEL_LENGTH) pos0 = 0;
    if (++pos1 >= REEL_LENGTH) pos1 = 0;
  }
  switch (bias) {
    case Payout.None:
      for (let i = 0; i < 3; i++) if (iconPays(Payout.Cherries2, icons[i]!)) return false;
      return SECOND_REEL_PAIRS.some(([a, b]) => icons[a] === icons[b]);
    case Payout.Cherries2:
      if (reel0 !== 0 && reel1 !== 0) return true;
      if (reel0 === 1 || reel1 === 1) for (let i = 0; i < 15; i += 3) if (icons[SECOND_REEL_PAIRS[i]![0]] === icons[SECOND_REEL_PAIRS[i]![1]]) return false;
      for (let i = 0; i < 3; i++) if (iconPays(bias, icons[i]!)) return true;
      return false;
    case Payout.Cherries3:
      if (reel0 === 2 || reel1 === 2) {
        for (let i = 0; i < 9; i++) if (iconPays(bias, icons[i]!)) return true;
        return false;
      }
  }
  return SECOND_REEL_PAIRS.some(([a, b]) => icons[a] === icons[b] && iconPays(bias, icons[a]!));
}

/** StopReel2 */
function stopReel2(machine: SlotMachine, reel: number, nextPos: number): number {
  const first = 0;
  let firstPos = machine.reels[first]! + 1;
  if (firstPos >= REEL_LENGTH) firstPos = 0;
  let pos = nextPos + 1;
  if (pos >= REEL_LENGTH) pos = 0;
  const possible: number[] = [];
  for (let i = 0; i < 5; i++) {
    if (twoReelCheck(first, firstPos, reel, pos, machine.bias)) possible.push(i);
    if (--pos < 0) pos = REEL_LENGTH - 1;
  }
  const back = possible.length ? possible[0]! : machine.bias === Payout.Rocket || machine.bias === Payout.Seven ? 4 : 0;
  const dest = nextPos - back;
  return dest < 0 ? dest + REEL_LENGTH : dest;
}

/** OneReelBiasCheck */
function oneReelCheck(machine: SlotMachine, reel: number, reelPos: number, bias: Payout): boolean {
  const icons: number[] = [];
  let firstPos = (machine.reels[0]! + 1) % REEL_LENGTH;
  let secondPos = (machine.reels[1]! + 1) % REEL_LENGTH;
  let pos = (reelPos + 1) % REEL_LENGTH;
  for (let i = 0; i < 3; i++) {
    icons[i] = REELS[0]![firstPos]!;
    icons[3 + i] = REELS[1]![secondPos]!;
    icons[reel * 3 + i] = REELS[reel]![pos]!;
    if (++firstPos >= REEL_LENGTH) firstPos = 0;
    if (++secondPos >= REEL_LENGTH) secondPos = 0;
    if (++pos >= REEL_LENGTH) pos = 0;
  }
  const pair = (line: readonly number[]) => icons[line[0]!] === icons[line[1]!];
  const triple = (line: readonly number[]) => pair(line) && icons[line[0]!] === icons[line[2]!];
  switch (bias) {
    case Payout.None:
      for (let i = 0; i < 3; i++) if (iconPays(Payout.Cherries2, icons[i]!)) return false;
      return !THIRD_REEL_LINES.some(triple);
    case Payout.Cherries2:
      if (THIRD_REEL_LINES.some((line) => pair(line) && iconPays(bias, icons[line[0]]!))) return false;
      for (let i = 0; i < 3; i++) if (iconPays(bias, icons[i]!)) return true;
      return false;
    case Payout.Cherries3:
      return THIRD_REEL_LINES.some((line) => pair(line) && iconPays(bias, icons[line[0]]!));
  }
  return THIRD_REEL_LINES.some((line) => triple(line) && iconPays(bias, icons[line[0]]!));
}

/** StopReel3 */
function stopReel3(machine: SlotMachine, reel: number, nextPos: number): number {
  let testPos = nextPos;
  const possible: number[] = [];
  for (let i = 0; i < 5; i++) {
    if (oneReelCheck(machine, reel, testPos, machine.bias)) possible.push(i);
    if (--testPos < 0) testPos = REEL_LENGTH - 1;
  }
  const back = possible.length ? possible[0]! : machine.bias === Payout.Rocket || machine.bias === Payout.Seven ? 4 : 0;
  const dest = nextPos - back;
  return dest < 0 ? dest + REEL_LENGTH : dest;
}

/** CalcPayout: cada linha apostada paga; a cereja na 1ª coluna já paga sozinha (2 seguidas pagam mais). */
export function calcPayout(reels: readonly number[], bet: number): { payout: number; reward: Payout; wins: boolean[] } {
  const icons = visibleIcons(reels);
  let payout = 0;
  let reward = Payout.None;
  const wins = LINES.map(([a, b, c, minBet]) => {
    if (bet < minBet) return false;
    let match = Payout.None;
    if (iconPays(Payout.Cherries2, icons[a]!)) match = iconPays(Payout.Cherries3, icons[b]!) ? Payout.Cherries3 : Payout.Cherries2;
    else if (icons[a] === icons[b] && icons[a] === icons[c]) match = rankOf(icons[a]!);
    payout += PAYOUTS[match];
    if (match > reward) reward = match;
    return match !== Payout.None;
  });
  return { payout, reward, wins };
}

/**
 * Aperta o botão do próximo rolo (StopCurrentReel). nextPos é onde o rolo estava no aperto (sorteado se não vier).
 * No 3º rolo a rodada acaba: devolve o resultado, zera a aposta e, com prêmio, a tendência (ResetMachineBias).
 */
export function stopReel(machine: SlotMachine, rng: Rng, nextPos = random(rng) % REEL_LENGTH): SlotMachine["last"] | undefined {
  const reel = machine.stopped;
  if (reel === undefined) return undefined;
  const dest = reel === 0 ? stopReel1(machine, reel, nextPos, rng) : reel === 1 ? stopReel2(machine, reel, nextPos) : stopReel3(machine, reel, nextPos);
  machine.reels[reel] = dest;
  if (reel < 2) {
    machine.stopped = reel + 1;
    return undefined;
  }
  const result = { ...calcPayout(machine.reels, machine.bet), bet: machine.bet };
  machine.bet = 0;
  delete machine.stopped;
  if (result.reward !== Payout.None) machine.bias = Payout.None;
  machine.last = result;
  return result;
}

/** AddCoins: o Coin Case não passa de 9.999 (cheio, nada entra). */
export function addCoins(have: number, add: number): number {
  if (have >= MAX_COINS) return have;
  return Math.min(MAX_COINS, have + add);
}
