import type { RgbaImage } from "../battle-render/image.js";
import { KEY, loadScenePacks, SceneMachine, type ScenePacks } from "./machine.js";

/** roulette.c jogada de verdade: o tabuleiro desde a primeira bola, com as apostas e a semente de cada uma. */

export const BALLS_PER_ROUND = 6;
/** ROULETTE_SPECIAL_RATE: a mesa no dia de bônus do Game Corner. */
export const SPECIAL_RATE = 1 << 7;
const COLUMNS = 5;
const SPECIES_TAILLOW = 304, SPECIES_SHROOMISH = 306;

export interface RouletteSpin {
  /** tSelectionId: 1 a 4 as colunas; 5, 10 e 15 as linhas; o resto, uma casa. */
  bet: number;
  seed: number;
}

export interface RouletteBoard {
  /** VAR_0x8004: a mesa (0 ou 1), mais SPECIAL_RATE no dia de bônus. */
  table: number;
  /** As fichas de quando a primeira bola do tabuleiro saiu. */
  coins: number;
  /** gLocalTime.hours e quem está na equipe, lidos quando o jogador senta: mudam a força da bolinha. */
  hours: number;
  shroomish?: true;
  taillow?: true;
  /** tTotalBallNum e tConsecutiveWins, que continuam quando o tabuleiro é limpo. */
  balls?: number;
  wins?: number;
  spins: RouletteSpin[];
}

export interface RouletteResult {
  /** A casa em que a bola parou (tWinningSquare). */
  square: number;
  won: boolean;
  /** O que a banca pagou (aposta mínima vezes o multiplicador; as fichas param em 9999). */
  payout: number;
  coins: number;
  wins: number;
  /** A sexta bola: o tabuleiro foi limpo. */
  cleared: boolean;
  /** Faltam fichas para a aposta mínima: o jogo acabou. */
  over: boolean;
}

/** Um quadro desenhado: a tela e a mensagem (o nome da string do jogo) que vai na janela dela. */
export type SceneShot = (image: () => RgbaImage, message: string | null) => void;

/** Quanto uma mensagem fica na tela antes de o A passar dela. */
const READ_FRAMES = 45;
const LIMIT = 6000;

export class Roulette extends SceneMachine {
  private readonly task: number;

  constructor(packs: ScenePacks, private readonly board: RouletteBoard) {
    const party = [board.shroomish ? SPECIES_SHROOMISH : 0, board.taillow ? SPECIES_TAILLOW : 0, 0, 0, 0, 0];
    let stat = 0;
    super(packs, {
      seed: 0,
      externals: {
        gSpecialVar_0x8004: board.table,
        gLocalTime: { days: 0, hours: board.hours, minutes: 0, seconds: 0 },
        GetCoins: () => board.coins,
        SetCoins: () => 0,
        AlertTVThatPlayerPlayedRoulette: () => 0,
        TryPutFindThatGamerOnAir: () => 0,
        IncrementDailyRouletteUses: () => 0,
        GetGameStat: () => stat,
        SetGameStat: (_: number, value: number) => void (stat = value),
        DisplayYesNoMenuDefaultYes: () => 0,
      },
    });
    const { R, S, G } = this;
    const mons = R.sarr(party.map((species) => ({ species })));
    R.gPlayerParty = mons;
    R.GetMonData2 = (mon: { species: number }) => mon.species;
    R.gMain.callback2 = S.CB2_LoadRoulette;
    this.until(() => this.func === S.Task_WaitForNextTask);
    this.task = G.sRoulette.playTaskId;
    this.data[8] = board.balls ?? 0;
    this.data[11] = board.wins ?? 0;
    this.step(KEY.A);
    this.until(() => this.betting);
  }

  /** A tarefa do jogo (a da roda é outra); antes de ela existir, nenhuma. */
  private get func(): unknown {
    const { G, S } = this;
    const id = G.sRoulette?.playTaskId;
    return id !== undefined && this.R.gMain.callback2 === S.CB2_Roulette ? G.gTasks[id].func : null;
  }

  private get data(): Int16Array {
    return this.G.gTasks[this.task].data;
  }

  get betting(): boolean {
    return this.func === this.S.Task_HandleBetGridInput;
  }

  private until(done: () => boolean, each?: () => number): void {
    for (let i = 0; !done(); i++) {
      if (i > LIMIT) throw new Error("A Roulette não saiu do lugar");
      this.step(each?.() ?? 0);
    }
  }

  /** GetMultiplier: quanto cada aposta paga agora (0 = já saiu). */
  multiplier(bet: number): number {
    return this.S.GetMultiplier(bet);
  }

  get minBet(): number {
    return this.G.sRoulette.minBet;
  }

  /** O cursor do tabuleiro, uma casa por quadro, como no direcional. */
  private select(bet: number, shot?: SceneShot): void {
    const column = bet % COLUMNS;
    const row = Math.floor(bet / COLUMNS);
    for (let i = 0; this.data[4] !== bet; i++) {
      if (i > 12) throw new Error("Aposta fora do tabuleiro: " + bet);
      const at = this.data[4]!;
      const atRow = Math.floor(at / COLUMNS);
      // numa linha o cursor chega primeiro à linha e depois à ponta; numa coluna, o contrário
      const key = row === 0 ? (at % COLUMNS !== column ? KEY.RIGHT : KEY.UP) : atRow !== row ? KEY.DOWN : at % COLUMNS > column ? KEY.LEFT : KEY.RIGHT;
      this.show(key, shot);
    }
  }

  private show(keys: number, shot?: SceneShot): void {
    this.step(keys);
    if (shot) shot(() => this.render(), this.message);
  }

  /** Uma bola: da escolha da aposta até "Continuar jogando?" (ou até faltarem fichas). */
  spin({ bet, seed }: RouletteSpin, shot?: SceneShot): RouletteResult {
    const { S, G } = this;
    if (!this.betting || !this.multiplier(bet)) throw new Error("Aposta que a mesa não aceita: " + bet);
    this.select(bet, shot);
    S.SeedRng(seed);
    this.show(KEY.A, shot);
    const paid = this.minBet * this.multiplier(bet);
    let waited = 0;
    let result: Pick<RouletteResult, "square" | "won" | "wins"> | undefined;
    let over = false;
    for (let i = 0; this.func !== S.Task_CallYesOrNoCallback && !over; i++) {
      if (i > LIMIT) throw new Error("A bola não parou");
      const waiting = this.func === S.Task_WaitForNextTask && G.sRoulette.taskWaitKey !== 0;
      waited = waiting ? waited + 1 : 0;
      if (this.func === S.Task_EndTurn) result = { square: this.data[12]!, won: this.data[5] === 1, wins: this.data[11]! };
      over = waiting && this.message === "Roulette_Text_NoCoinsLeft" && waited > READ_FRAMES;
      if (!over) this.show(waiting && waited > READ_FRAMES ? KEY.A : 0, shot);
      if (waiting && waited > READ_FRAMES) waited = 0;
    }
    return { ...result!, payout: result!.won ? paid : 0, coins: this.data[13]!, cleared: !over && this.data[6] === 0, over };
  }

  /** SIM em "Continuar jogando?": o tabuleiro esperando a próxima aposta. */
  keepPlaying(): void {
    this.answer = 0;
    this.until(() => this.betting);
  }

  /** As casas que já saíram neste tabuleiro, na ordem. */
  get hits(): number[] {
    return [...(this.G.sRoulette.hitSquares as Uint8Array)].filter(Boolean);
  }
}

/** O tabuleiro depois de todas as bolas menos a última, e a última com os quadros dela. */
export function playBoard(packs: ScenePacks, board: RouletteBoard, shot?: SceneShot): { game: Roulette; result?: RouletteResult } {
  const game = new Roulette(packs, board);
  let result: RouletteResult | undefined;
  board.spins.forEach((spin, index) => {
    if (index) game.keepPlaying();
    result = game.spin(spin, index === board.spins.length - 1 ? shot : undefined);
  });
  return { game, ...(result ? { result } : {}) };
}

/** Os tabuleiros abertos, para uma jogada não refazer as anteriores (o mesmo tabuleiro sempre refaz igual). */
const open = new Map<string, Roulette>();
const MAX_OPEN = 16;

function keep(board: RouletteBoard, game: Roulette): void {
  open.set(JSON.stringify(board), game);
  if (open.size > MAX_OPEN) open.delete(open.keys().next().value!);
}

/** O tabuleiro esperando a aposta. */
export async function openBoard(board: RouletteBoard): Promise<Roulette> {
  const known = open.get(JSON.stringify(board));
  if (known) return known;
  const { game } = playBoard(await loadScenePacks(), board);
  if (board.spins.length) game.keepPlaying();
  keep(board, game);
  return game;
}

/** Joga mais uma bola; o tabuleiro continua de onde parou ou, na sexta bola, volta vazio. */
export async function spinBoard(board: RouletteBoard, spin: RouletteSpin): Promise<{ played: RouletteBoard; next: RouletteBoard; result: RouletteResult }> {
  const game = await openBoard(board);
  open.delete(JSON.stringify(board));
  const result = game.spin(spin);
  const played = { ...board, spins: [...board.spins, spin] };
  if (!result.cleared && !result.over) {
    game.keepPlaying();
    keep(played, game);
  }
  const next = result.cleared ? { ...board, coins: result.coins, balls: (board.balls ?? 0) + played.spins.length, wins: result.wins, spins: [] } : played;
  return { played, next, result };
}
