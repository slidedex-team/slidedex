import type { Rgb } from "../battle-render/image.js";
import { KEY, loadScenePacks, SceneMachine, type ScenePacks } from "./machine.js";
import type { SceneShot } from "./roulette.js";

/** slot_machine.c jogada de verdade: cada rodada parte do estado da máquina e é refeita com a semente e os apertos dela. */

export const MAX_BET = 3;
export const MAX_COINS = 9999;
const SYMBOLS_PER_REEL = 21;
const REEL_SYMBOL_HEIGHT = 24;
const REEL_HEIGHT = SYMBOLS_PER_REEL * REEL_SYMBOL_HEIGHT;

/** Os estados de Task_SlotMachine em que o jogo espera por alguém. */
const BET_INPUT = 5, WAIT_REEL_STOP = 12, WAIT_PAYOUT = 15, NO_MATCHES = 20, WAIT_MAX_COINS = 24, WAIT_NO_MORE_COINS = 26;
const BIAS_REELTIME = 1 << 5;
const LIMIT = 8000;
/** Quanto dos prêmios se vê cair na bandeja antes do START, que paga o resto de uma vez. */
const PAYOUT_FRAMES = 200;

export enum SlotsSymbol { RedSeven, BlueSeven, Azurill, Lotad, Cherry, Power, Replay }
export enum SlotsMatch { Cherry, SideCherry, Replay, Lotad, Azurill, Power, MixedSeven, RedSeven, BlueSeven, None }

/** As linhas na ordem de MATCH_*: em que altura de cada rolo elas passam. */
const LINES = [[2, 2, 2], [1, 1, 1], [3, 3, 3], [1, 2, 3], [3, 2, 1]] as const;
/** sBetToMatchLineIds: 1 ficha joga a do meio, 2 as de cima e de baixo, 3 as diagonais. */
export const linesOf = (bet: number): number => [0, 1, 3, 5][bet]!;

/** O que a máquina guarda de uma rodada para a outra (struct SlotMachine). */
export interface SlotsState {
  machine: number;
  coins: number;
  lucky: boolean;
  /** machineBias: só o dos 7, que fica até sair. */
  bias: number;
  reels: [number, number, number];
  bolts: number;
  spinsLeft: number;
  spinsUsed: number;
  loss: number;
}

export interface SlotsRound {
  start: SlotsState;
  bet: number;
  seed: number;
  /** Quantos quadros cada rolo girou até o aperto; com o Replay, a rodada segue e a lista passa de 3. */
  stops: number[];
}

export interface SlotsResult {
  /** As linhas premiadas (índice em MATCH_*) e o que saiu em cada uma. */
  lines: { line: number; match: SlotsMatch }[];
  payout: number;
  /** Replay: os rolos já estão girando de novo, sem gastar fichas. */
  replay: boolean;
  state: SlotsState;
}

/** InitSlotMachine */
export function newSlots(machine: number, coins: number, lucky: boolean): SlotsState {
  return { machine, coins, lucky, bias: 0, reels: lucky ? [6, 10, 2] : [0, 0, 0], bolts: 0, spinsLeft: 0, spinsUsed: 0, loss: 0 };
}

export class Slots extends SceneMachine {
  /** O sorteio do Reel Time rodou desde a última partida dos rolos. */
  lottery = false;

  constructor(packs: ScenePacks, start: SlotsState) {
    let prepare = () => {};
    let leave = () => {};
    super(packs, {
      seed: 0,
      externals: {
        GetCoins: () => start.coins,
        SetCoins: () => 0,
        // a última linha de InitSlotMachine: daqui para a frente a máquina é a do save
        AlertTVThatPlayerPlayedSlotMachine: () => prepare(),
        TryPutFindThatGamerOnAir: () => 0,
        IncrementDailySlotsUses: () => leave(),
        IncrementGameStat: () => 0,
        CreateYesNoMenuParameterized: () => 0,
      },
    });
    const { S, R } = this;
    // DrawMachineBias já sorteou quando os rolos partem
    leave = () => void (this.lottery = (this.data.machineBias & BIAS_REELTIME) !== 0);
    prepare = () => {
      const { data } = this;
      Object.assign(data, { luckyGame: start.lucky ? 1 : 0, machineBias: start.bias, pikaPowerBolts: start.bolts, reelTimeSpinsLeft: start.spinsLeft, reelTimeSpinsUsed: start.spinsUsed, netCoinLoss: start.loss });
      start.reels.forEach((position, reel) => {
        data.reelPositions[reel] = position;
        data.reelPixelOffsets[reel] = (REEL_HEIGHT - position * REEL_SYMBOL_HEIGHT) % REEL_HEIGHT;
      });
    };
    S.PlaySlotMachine(start.machine, null);
    R.gMain.callback2 = S.CB2_SlotMachineSetup;
    this.until(() => R.gMain.callback2 === S.CB2_SlotMachine && this.waiting);
    if (this.phase === WAIT_MAX_COINS) {
      this.step(KEY.A);
      this.step();
    }
  }

  private get data(): any {
    return this.G.sSlotMachine;
  }
  private get phase(): number {
    return this.data.state;
  }
  /** A máquina espera a aposta (ou o A de uma mensagem). */
  private get waiting(): boolean {
    return [BET_INPUT, WAIT_MAX_COINS, WAIT_NO_MORE_COINS].includes(this.phase);
  }
  get spinning(): boolean {
    return this.phase === WAIT_REEL_STOP;
  }
  get over(): boolean {
    return this.phase === WAIT_NO_MORE_COINS;
  }
  get reelTime(): boolean {
    return this.data.reelTimeSpinsLeft > 0;
  }
  /** Os quadros de uma volta inteira dos rolos. */
  get turn(): number {
    return REEL_HEIGHT / this.data.reelSpeed;
  }

  get state(): SlotsState {
    const { data } = this;
    return {
      machine: data.machineId, coins: data.coins, lucky: Boolean(data.luckyGame), bias: data.machineBias & 0xc0,
      reels: [0, 1, 2].map((reel) => data.reelPositions[reel] % SYMBOLS_PER_REEL) as [number, number, number],
      bolts: data.pikaPowerBolts, spinsLeft: data.reelTimeSpinsLeft, spinsUsed: data.reelTimeSpinsUsed, loss: data.netCoinLoss,
    };
  }

  private until(done: () => boolean, shot?: SceneShot, keys?: () => number): void {
    for (let i = 0; !done(); i++) {
      if (i > LIMIT) throw new Error("A slot machine não saiu do lugar: " + this.phase);
      this.show(keys?.() ?? 0, shot);
    }
  }
  private show(keys: number, shot?: SceneShot): void {
    this.step(keys);
    if (shot) shot(() => this.render(), this.message);
  }

  /** Quantos quadros faltam para este símbolo passar pela linha do meio do rolo da vez (o centro da janela do aperto). */
  untilSymbol(symbol: SlotsSymbol): number {
    const { S, data } = this;
    const reel = data.currentReel;
    const now = data.reelPixelOffsets[reel];
    const waits = Array.from({ length: SYMBOLS_PER_REEL }, (_, ahead) => ahead).flatMap((ahead) => {
      // o rolo para no próximo múltiplo de 24, e cada um traz o símbolo anterior da fita
      const stop = Math.ceil(now / REEL_SYMBOL_HEIGHT) + ahead;
      const position = (2 * SYMBOLS_PER_REEL - stop) % SYMBOLS_PER_REEL;
      const at = S.GetSymbolAtRest(reel, position - data.reelPositions[reel] + 2);
      const wait = Math.round((stop * REEL_SYMBOL_HEIGHT - REEL_SYMBOL_HEIGHT / 2 - now) / data.reelSpeed);
      return at === symbol && wait >= 0 ? [wait] : [];
    });
    return waits[0] ?? 0;
  }

  /** As fichas da aposta, uma por toque para baixo. */
  bet(count: number): void {
    for (let i = 0; i < count; i++) {
      this.step(KEY.DOWN);
      this.step();
    }
  }

  /** Aposta e gira, até os rolos esperarem o primeiro aperto (o Reel Time vem antes). */
  spin(bet: number, seed: number, shot?: SceneShot): void {
    if (this.phase !== BET_INPUT) throw new Error("A máquina não espera aposta");
    for (let i = 0; i < bet; i++) {
      if (i === bet - 1) this.S.SeedRng(seed);
      this.show(KEY.DOWN, shot);
    }
    if (bet < MAX_BET) this.show(KEY.A, shot);
    this.until(() => this.spinning, shot);
  }

  /** Aperta o botão do rolo da vez depois de `wait` quadros; no terceiro, vai até a próxima aposta (ou o Replay girar de novo). */
  stop(wait: number, shot?: SceneShot): SlotsResult | undefined {
    if (!this.spinning) throw new Error("Os rolos não estão girando");
    for (let i = 0; i < wait; i++) this.step();
    const { S, data } = this;
    const reel = data.currentReel;
    this.show(KEY.A, shot);
    if (reel < 2) {
      this.until(() => this.spinning, shot);
      return undefined;
    }
    this.until(() => this.phase === WAIT_PAYOUT || this.phase === NO_MATCHES, shot);
    const { payout } = data;
    const lines = LINES.slice(0, linesOf(data.bet)).flatMap((rows, line) => {
      const match: SlotsMatch = S.GetMatchFromSymbols(...rows.map((row, at) => S.GetSymbolAtRest(at, row)));
      // a cereja das diagonais é a mesma da linha de cima ou de baixo
      if (match === SlotsMatch.None || (match === SlotsMatch.Cherry && line > 2)) return [];
      return [{ line, match: match === SlotsMatch.Cherry && line ? SlotsMatch.SideCherry : match }];
    });
    let paying = 0;
    this.until(() => this.waiting || this.spinning, shot, () => (this.phase === WAIT_PAYOUT && ++paying > PAYOUT_FRAMES ? KEY.START : 0));
    return { lines, payout, replay: this.spinning, state: this.state };
  }

  /** Os rolos girando enquanto ninguém aperta. */
  idle(frames: number, shot?: SceneShot): void {
    for (let i = 0; i < frames; i++) this.show(0, shot);
  }

  /** sColors_ReeltimeHelp na paleta 13. */
  get helpInk(): { fg: Rgb; shadow: Rgb } {
    const color = (index: number): Rgb => {
      const value = this.G.gPlttBufferFaded[13 * 16 + index];
      return [value & 31, (value >> 5) & 31, (value >> 10) & 31].map((channel) => (channel << 3) | (channel >> 2)) as unknown as Rgb;
    };
    return { fg: color(1), shadow: color(2) };
  }

  /** A tela do SELECT (OpenInfoBox), sem o texto. */
  openHelp(): void {
    this.step(KEY.SELECT);
    this.until(() => this.G.gTasks.some((task: any) => task.isActive && task.func === this.S.Task_InfoBox && task.data[0] === 6));
  }
}

/** A rodada refeita: até o último aperto, que é o que tem os quadros (sem aperto nenhum, a aposta e os rolos partindo). */
export function playRound(packs: ScenePacks, round: SlotsRound, shot?: SceneShot): { game: Slots; result?: SlotsResult } {
  const game = new Slots(packs, round.start);
  game.spin(round.bet, round.seed, round.stops.length ? undefined : shot);
  let result: SlotsResult | undefined;
  round.stops.forEach((wait, index) => (result = game.stop(wait, index === round.stops.length - 1 ? shot : undefined)));
  return { game, ...(result ? { result } : {}) };
}

/** As rodadas abertas, para um aperto não refazer os anteriores. */
const open = new Map<string, Slots>();
const MAX_OPEN = 16;

function keep(round: SlotsRound, game: Slots): void {
  open.set(JSON.stringify(round), game);
  if (open.size > MAX_OPEN) open.delete(open.keys().next().value!);
}

/** O que a tela diz de uma rodada: se o Pikachu do Reel Time apareceu nesta partida dos rolos e quantas rodadas dele há. */
export interface SlotsMoment {
  lottery: boolean;
  spinsLeft: number;
}

/** Gira: as fichas já saíram, e a rodada espera o primeiro aperto. */
export async function startRound(start: SlotsState, bet: number, seed: number): Promise<{ round: SlotsRound; moment: SlotsMoment }> {
  const round: SlotsRound = { start, bet, seed, stops: [] };
  const { game } = playRound(await loadScenePacks(), round);
  keep(round, game);
  return { round, moment: { lottery: game.lottery, spinsLeft: game.state.spinsLeft } };
}

/** Aperta o próximo botão; `pick` diz quantos quadros o jogador esperou. */
export async function stopReel(round: SlotsRound, pick: (game: Slots) => number): Promise<{ round: SlotsRound; moment: SlotsMoment; result?: SlotsResult }> {
  const key = JSON.stringify(round);
  const game = open.get(key) ?? playRound(await loadScenePacks(), round).game;
  open.delete(key);
  const wait = pick(game);
  const result = game.stop(wait);
  const next = { ...round, stops: [...round.stops, wait] };
  if (game.spinning) keep(next, game);
  return { round: next, moment: { lottery: game.lottery, spinsLeft: game.state.spinsLeft }, ...(result ? { result } : {}) };
}
