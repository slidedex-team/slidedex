import { BALLS_PER_ROUND, SPECIAL_RATE, spinBoard, type RouletteBoard, type RouletteResult } from "../../hoenn-scenes/roulette.js";
import { getVar, pauseScript, pushScriptText, scriptText, type ScriptHost } from "../script.js";
import type { CampaignState, ScriptPause } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { countGamble, startGambling } from "./tvEvents.js";

/** src/roulette.c no save: sentar à mesa, apostar e as fichas. A bola e os prêmios são do próprio jogo (hoenn-scenes/roulette.ts). */

export type RoulettePause = Extract<ScriptPause, { kind: "roulette" }>;

/** sTableMinBets: a mesa da esquerda, a da direita e as duas no dia de bônus. */
const MIN_BETS = [1, 3, 1, 6];
export const minBetOf = (table: number): number => MIN_BETS[(table & 1) + (table & SPECIAL_RATE ? 2 : 0)]!;

const COLUMNS = 5;
const POKES = 4;
const COLORS = 3;
/** GetMultiplier: 12 numa casa; na linha e na coluna, mais a cada casa que já saiu dela. */
const MULTIPLIERS = [0, 3, 4, 6, 12];

/** Quanto a aposta paga com estas casas já fora; 0 se não dá mais para apostar nela. */
export function multiplierOf(hits: readonly number[], bet: number): number {
  const column = bet % COLUMNS;
  const row = Math.floor(bet / COLUMNS);
  if (column && row) return hits.includes(bet) ? 0 : MULTIPLIERS.at(-1)!;
  const out = hits.filter((square) => (column ? square % COLUMNS === column : Math.floor(square / COLUMNS) === row)).length;
  if (column) return out >= COLORS ? 0 : MULTIPLIERS[out + 2]!;
  return out >= POKES ? 0 : MULTIPLIERS[out + 1]!;
}

/** As apostas que a mesa aceita, na ordem do tabuleiro: colunas, linhas com as casas delas. */
export const openBets = (hits: readonly number[]): number[] => Array.from({ length: (COLORS + 1) * COLUMNS - 1 }, (_, index) => index + 1).filter((bet) => multiplierOf(hits, bet) > 0);

export const coinsOf = (state: CampaignState): number => Number(state.vars.SLIDEDEX_COINS ?? 0);

const WINS = "SLIDEDEX_STAT_CONSECUTIVE_ROULETTE_WINS";

/** Task_PlaceBet até o fim da bola. As fichas só mudam quando a jogada deu certo. */
export async function placeBet(host: ScriptHost, pause: RoulettePause, bet: number): Promise<RouletteResult> {
  const { state } = host;
  const { played, next, result } = await spinBoard(pause.board, { bet, seed: random16(host) });
  countGamble(state, "roulette");
  state.vars.SLIDEDEX_COINS = result.coins;
  state.vars[WINS] = Math.max(Number(state.vars[WINS] ?? 0), result.wins);
  const hits = [...pause.hits, result.square];
  pause.last = { board: played, result };
  pause.board = next;
  pause.hits = hits.length === BALLS_PER_ROUND ? [] : hits;
  return result;
}

export const roulettePart: EmeraldPart = {
  async special({ host, state, run }, name) {
    if (name !== "PlayRoulette") return undefined;
    const table = Number(getVar(state, "VAR_0x8004")) || 0;
    const coins = coinsOf(state);
    if (coins < minBetOf(table)) {
      state.vars.VAR_0x8004 = 1;
      pushScriptText(host, scriptText(host, "Roulette_Text_NotEnoughCoins"));
      return "next";
    }
    startGambling(state, "roulette", coins);
    const party = (await host.party()).filter((member) => !member.egg).map((member) => member.dex);
    const board: RouletteBoard = { table, coins, hours: host.localTime?.().hours ?? 12, spins: [] };
    if (party.includes(285)) board.shroomish = true;
    if (party.includes(276)) board.taillow = true;
    return pauseScript(host, run, { kind: "roulette", board, hits: [] });
  },
};
