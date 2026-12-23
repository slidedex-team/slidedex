import { readFileSync } from "node:fs";
import { random16 } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { paths } from "../../../shared/paths.js";

/** As contas dos Contests de Lilycove: contest.c, contest_effect.c e contest_ai.c. */

interface ContestMove {
  id: number;
  effect: number;
  /** CONTEST_CATEGORY_* */
  category: number;
  starter: number;
  combos: number[];
}

export interface ContestOpponent {
  species: number;
  name: string;
  trainer: string;
  gfx: string;
  rank: number;
  pools: number[];
  moves: string[];
  condition: number[];
  sheen: number;
  /** gPostgameContestOpponentFilter: só depois da Liga (true) ou só antes (false). */
  postgame?: boolean;
}

interface ContestData {
  effects: { type: number; appeal: number; jam: number; text: string }[];
  results: Record<string, string>;
  rounds: string[];
  ai: { scripts: string[]; labels: Record<string, number>; code: [string, ...(string | number)[]][] };
  winners: { species: number; name: string; trainer: string; category: number; rank: number }[];
  opponents: ContestOpponent[];
  moves: Record<string, ContestMove>;
}

let loaded: ContestData | undefined;
export const contestData = (): ContestData => (loaded ??= JSON.parse(readFileSync(paths.resolve("data/generated/hoenn/contests.json"), "utf8")) as ContestData);

/** CONTEST_CATEGORY_* */
export const CONTEST_CATEGORIES = ["cool", "beauty", "cute", "smart", "tough"] as const;
export const CONTESTANTS = 4;
/** Contra os NPCs o jogador é sempre o último dos quatro (TryPutPlayerLast). */
export const PLAYER = CONTESTANTS - 1;
export const CONTEST_APPEALS = 5;
const LAST_APPEAL = CONTEST_APPEALS - 1;
const REPETITION_NOT_BORING = 3;

/** O que muda o desenho do Pokémon do jogador. */
export interface ContestLook {
  shiny: boolean;
  personality: number;
  form?: string;
}

/** struct ContestPokemon */
export interface ContestMon {
  species: number;
  name: string;
  trainer: string;
  gfx: string;
  moves: string[];
  /** cool, beauty, cute, smart e tough. */
  condition: number[];
  sheen: number;
  /** Só o do jogador: o Pokémon da equipe. */
  pokemonId?: number;
  look?: ContestLook;
}

/** struct ContestantStatus: só o que não é zero. */
export interface ContestantStatus {
  appeal: number;
  base: number;
  total: number;
  move?: string;
  prev?: string;
  repeats: number;
  noMoreTurns?: true;
  nervous?: true;
  skipping: number;
  /** As estrelas (10 cada). */
  condition: number;
  jam: number;
  jamReduction: number;
  resistant?: true;
  immune?: true;
  easilyStartled?: true;
  conditionMod?: "gain" | "lose";
  /** turnOrderMod: a vez da próxima rodada já está definida ou foi sorteada. */
  orderMod?: "set" | "random";
  orderAction?: "first" | "last" | "random";
  turnSkipped?: true;
  exploded?: true;
  excites?: true;
  tripleCondition?: true;
  safety: number;
  text?: string;
  text2?: string;
  repeated?: true;
  completedCombo?: true;
  /** hasJudgesAttention: começou uma combinação. */
  attention?: true;
  attentionRemoved?: true;
  usedCombo?: true;
  comboBonus: number;
  nextOrder?: number;
}

/** gContestResources->tv: o que cada um fez que rende assunto para a TV (CONTESTLIVE_FLAG_*). */
interface ContestLive {
  /** eContestExcitement: a última reação da plateia que o jogo calculou e os pontos dela. */
  excitement: number;
  bonus: number;
  mons: { winner: number; loser: number; excited?: true; moves: string[] }[];
}

export interface Contest {
  category: number;
  rank: number;
  mons: ContestMon[];
  /** gContestMonRound1Points: a avaliação da condição. */
  round1: number[];
  /** gContestantTurnOrder: a vez de cada competidor. */
  order: number[];
  status: ContestantStatus[];
  /** appealNumber: a rodada de agora, de 0 a 4 (5 = acabou). */
  appeal: number;
  applause: number;
  history: (string | undefined)[][];
  /** gContestFinalStandings: a colocação de cada um. */
  standings?: number[];
  /** gNumLinkContestPlayers: no Concurso em grupo os jogadores são os primeiros, e os NPCs completam os quatro. */
  players?: number;
  /** gContestPlayerMonIndex no Concurso em grupo: quem está vendo a tela (sem isto, a tela é de todos). */
  me?: number;
  live?: ContestLive;
}

/** gContestPlayerMonIndex: o competidor de quem vê a tela. */
export const playerOf = (contest: Pick<Contest, "players" | "me">): number | undefined => (contest.players ? contest.me : PLAYER);
export const isPlayer = (contest: Pick<Contest, "players">, who: number): boolean => (contest.players ? who < contest.players : who === PLAYER);

/** O que aparece na tela durante uma rodada, na ordem do jogo (Task_DoAppeals). */
export type ContestStep =
  | { kind: "enter"; who: number }
  | { kind: "text"; label: string; who?: number; move?: string; /** STR_VAR_3: o rótulo da qualidade, ou o nome do golpe ou do Pokémon. */ word?: { label: string } | { move: string } | { who: number }; /** Espera o botão. */ press?: true }
  | { kind: "move"; who: number; move: string; target: number }
  | { kind: "unnerved"; who: number[] }
  | { kind: "judge"; symbol: "swirl" | "one-exclamation" | "two-exclamations" | "first" | "last" | "random" | "star" }
  | { kind: "next"; order: (number | "random" | undefined)[] }
  | { kind: "hearts"; who: number; from: number; to: number }
  | { kind: "stars"; who: number; count: number; gain: boolean }
  | { kind: "status"; who: number; symbol?: StatusSymbol }
  | { kind: "eye"; who: number; on: boolean }
  | { kind: "crowd"; excited: boolean; level: number }
  | { kind: "exit"; who: number }
  /** O fim da rodada: os corações da barra de pontos de cada um andam até o total. */
  | { kind: "totals"; points: number[] }
  /** A cortina desce e sobe com a ordem da próxima rodada. */
  | { kind: "curtain"; order: number[]; symbols: (StatusSymbol | undefined)[] }
  /** Acabou o tempo: a cortina desce e fica. */
  | { kind: "end" };

export type StatusSymbol = "circle" | "wave" | "x";

/** sContestExcitementTable[categoria do Contest][categoria do golpe] */
const EXCITEMENT = [
  [1, 0, -1, -1, 0],
  [0, 1, 0, -1, -1],
  [-1, 0, 1, 0, -1],
  [-1, -1, 0, 1, 0],
  [0, -1, -1, 0, 1],
];

/** gContestMoves[MOVE_NONE] */
const NO_MOVE: ContestMove = { id: 0, effect: 0, category: 0, starter: 0, combos: [] };
export const contestMove = (move: string | undefined): ContestMove => (move && contestData().moves[move]) || NO_MOVE;
export const contestEffect = (move: string | undefined) => contestData().effects[contestMove(move).effect]!;

/** AreMovesContestCombo (todas as combinações valem 1 em gComboStarterLookupTable). */
export function movesCombo(last: string | undefined, next: string | undefined): boolean {
  const { starter } = contestMove(last);
  return starter !== 0 && contestMove(next).combos.includes(starter);
}

export const moveExcitement = (contest: Pick<Contest, "category">, move: string | undefined): number => EXCITEMENT[contest.category]![contestMove(move).category]!;

const div = (a: number, b: number): number => Math.trunc(a / b);
const hasTurn = (status: ContestantStatus): boolean => status.skipping === 0 && !status.noMoreTurns;
const allowedToCombo = (status: ContestantStatus): boolean => !status.repeated && !status.nervous;
export const canAppeal = (contest: Contest, who: number): boolean => hasTurn(contest.status[who]!);

/** CalculateContestantRound1Points: a condição da categoria, e metade das duas vizinhas e do SHEEN. */
export function conditionPoints(mon: Pick<ContestMon, "condition" | "sheen">, category: number): number {
  const at = (index: number) => mon.condition[(index + 5) % 5]!;
  return at(category) + div(at(category - 1) + at(category + 1) + mon.sheen, 2);
}

/** SetContestants e SetLinkAIContestants: os oponentes (três, ou os que faltam) sorteados entre os da categoria e do rank. */
export function pickOpponents(category: number, rank: number, champion: boolean, rng: Rng, count = CONTESTANTS - 1): ContestMon[] {
  const pool = contestData().opponents.filter((entry) => entry.rank === rank && entry.pools.includes(category) && (entry.postgame === undefined || entry.postgame === champion));
  return Array.from({ length: count }, () => {
    const { species, name, trainer, gfx, moves, condition, sheen } = pool.splice(random16(rng) % pool.length, 1)[0]!;
    return { species, name, trainer, gfx, moves, condition, sheen };
  });
}

/** Quatro números de Random() sem repetir, para desempatar. */
function tieBreakers(rng: Rng): number[] {
  const numbers: number[] = [];
  while (numbers.length < CONTESTANTS) {
    const next = random16(rng);
    if (!numbers.includes(next)) numbers.push(next);
  }
  return numbers;
}

/** InitContestResources: quem tem mais pontos na primeira avaliação se apresenta primeiro. */
export function startContest(category: number, rank: number, mons: ContestMon[], rng: Rng): Contest {
  const round1 = mons.map((mon) => conditionPoints(mon, category));
  const random = tieBreakers(rng);
  const sorted = [0, 1, 2, 3].sort((a, b) => round1[b]! - round1[a]! || random[b]! - random[a]!);
  return {
    category,
    rank,
    mons,
    round1,
    order: [0, 1, 2, 3].map((who) => sorted.indexOf(who)),
    status: mons.map(() => ({ appeal: 0, base: 0, total: 0, repeats: 0, skipping: 0, condition: 0, jam: 0, jamReduction: 0, safety: 0, comboBonus: 0 })),
    appeal: 0,
    applause: 0,
    history: [],
  };
}

/** DrawStatusSymbol */
export function statusSymbol(status: ContestantStatus): StatusSymbol | undefined {
  if (status.resistant || status.immune || status.safety !== 0 || status.jamReduction !== 0) return "circle";
  if (status.nervous) return "wave";
  return hasTurn(status) ? undefined : "x";
}

// ---------------------------------------------------------------------------------------------------------------------
// contest_ai.c

/**
 * if_random_less_than n compara Random() & 0xFF com eContestAI.vars[n], e não com n: vars só tem 3 posições, então o jogo
 * lê o que vem depois de eContestAI na memória. Pela ordem dos Alloc de AllocContestResources: 51 cai nos números dos
 * sprites, 60 e 127 em ponteiro e tamanho de blocos (sempre maiores que 255), 125 no "bloco em uso" (1), 80 no golpe que o
 * primeiro competidor usou na segunda rodada, e os outros em zeros.
 */
function randomLimit(contest: Contest, n: number): number {
  if (n === 51 || n === 60 || n === 127) return 256;
  if (n === 125) return 1;
  return n === 80 ? contestMove(contest.history[1]?.[0]).id : 0;
}

/** ContestAI_GetActionToUse: a nota de cada golpe começa em 100 e passa pelos scripts; empate é sorteado. */
export function aiChoice(contest: Contest, who: number, rng: Rng): number {
  const { scripts, labels, code } = contestData().ai;
  const mon = contest.mons[who]!;
  const moves = Array.from({ length: 4 }, (_, i) => mon.moves[i]);
  const scores = [100, 100, 100, 100];
  const user = contest.status[who]!;
  const byTurn = (turn: number) => contest.status[contest.order.indexOf(turn)]!;
  for (const script of scripts) {
    moves.forEach((move, index) => {
      if (!move) {
        scores[index] = 0;
        return;
      }
      const stack: number[] = [];
      let pc = labels[script]!;
      const test = (op: string, args: number[]): boolean => {
        const [a = 0, b = 0] = args;
        switch (op) {
          case "if_appeal_num_eq": return contest.appeal === a;
          case "if_appeal_num_not_eq": return contest.appeal !== a;
          case "if_last_appeal": return contest.appeal === LAST_APPEAL;
          case "if_not_last_appeal": return contest.appeal !== LAST_APPEAL;
          case "if_excitement_eq": return contest.applause === a;
          case "if_excitement_not_eq": return contest.applause !== a;
          case "if_excitement_less_than": return contest.applause < a;
          case "if_user_order_eq": return contest.order[who] === a;
          case "if_user_order_not_eq": return contest.order[who] !== a;
          case "if_user_order_more_than": return contest.order[who]! > a;
          case "if_user_condition_eq": return div(user.condition, 10) === a;
          case "if_user_condition_less_than": return div(user.condition, 10) < a;
          case "if_contest_type_eq": return contest.category === a;
          case "if_move_excitement_eq": return moveExcitement(contest, move) === a;
          case "if_move_excitement_less_than": return moveExcitement(contest, move) < a;
          case "if_effect_eq": return contestMove(move).effect === a;
          case "if_effect_not_eq": return contestMove(move).effect !== a;
          case "if_effect_type_eq": return contestEffect(move).type === a;
          case "if_effect_type_not_eq": return contestEffect(move).type !== a;
          case "if_most_appealing_move": return !moves.some((other) => other && contestEffect(other).appeal > contestEffect(move).appeal);
          case "if_move_used_count_eq": return usedCount(user, move) === a;
          case "if_move_used_count_not_eq": return usedCount(user, move) !== a;
          case "if_move_used_count_more_than": return usedCount(user, move) > a;
          case "if_not_combo_starter": return !moves.some((other) => other && movesCombo(move, other));
          case "if_not_combo_finisher": return !moves.some((other) => other && movesCombo(other, move));
          case "if_would_finish_combo": return movesCombo(user.prev, move);
          case "if_condition_eq": return div(byTurn(a).condition, 10) === b;
          case "if_used_combo_starter":
          case "if_not_used_combo_starter": {
            const used = allowedToCombo(byTurn(a)) && contestMove(byTurn(a).prev).starter !== 0;
            return used === (op === "if_used_combo_starter");
          }
          case "if_can_participate": return hasTurn(byTurn(a));
          case "if_cannot_participate": return !hasTurn(byTurn(a));
          // completedComboFlag nunca volta a zero durante o Contest
          case "if_not_completed_combo": return byTurn(a).comboBonus === 0;
          case "if_random_less_than": return (random16(rng) & 0xff) < randomLimit(contest, a);
          case "if_user_has_exciting_move": return moves.some((other) => other && moveExcitement(contest, other) === 1);
          // o script passa um efeito, mas o comando compara com o número do golpe
          case "if_user_doesnt_have_move": return !moves.some((other) => contestMove(other).id === a);
          default: throw new Error("contest_ai: comando " + op);
        }
      };
      for (;;) {
        const [op, ...args] = code[pc++]!;
        if (op === "end") {
          const back = stack.pop();
          if (back === undefined) return;
          pc = back;
        } else if (op === "score") {
          scores[index] = Math.min(255, Math.max(0, scores[index]! + Number(args[0])));
        } else if (op === "call") {
          stack.push(pc);
          pc = labels[String(args[0])]!;
        } else if (op === "goto" || test(op, args.map(Number))) {
          pc = labels[String(args.at(-1))]!;
        }
      }
    });
  }
  const best = Math.max(...scores);
  for (;;) {
    const index = random16(rng) & 3;
    if (scores[index] === best) return index;
  }
}

/** get_move_used_count */
const usedCount = (user: ContestantStatus, move: string): number => (move === user.prev ? user.repeats + 1 : 0);

// ---------------------------------------------------------------------------------------------------------------------
// contest_effect.c

interface Appeal {
  contest: Contest;
  who: number;
  me: ContestantStatus;
  move: ContestMove;
  jam: number;
  unnerved: Set<number>;
  rng: Rng;
  /** eContestExcitement.frozen: quem está prendendo a atenção da plateia nesta rodada. */
  crowd: { freezer?: number };
}

const before = (appeal: Appeal): number[] => [0, 1, 2, 3].filter((i) => appeal.contest.order[i]! < appeal.contest.order[appeal.who]!);
const atTurn = (appeal: Appeal, offset: number): number => appeal.contest.order.indexOf(appeal.contest.order[appeal.who]! + offset);

/** CanUnnerveContestant */
function canUnnerve(appeal: Appeal, target: number): boolean {
  const status = appeal.contest.status[target]!;
  appeal.unnerved.add(target);
  if (status.immune) {
    status.text = "AVOID_SEEING";
    return false;
  }
  if (status.safety !== 0) {
    status.safety--;
    status.text = "AVERT_GAZE";
    return false;
  }
  return hasTurn(status);
}

/** WasAtLeastOneOpponentJammed e SetStartledString */
function jamMons(appeal: Appeal, targets: number[]): boolean {
  let jammed = false;
  for (const target of targets) {
    if (!canUnnerve(appeal, target)) continue;
    const status = appeal.contest.status[target]!;
    const jam = appeal.jam * (status.easilyStartled ? 2 : 1) - status.jamReduction;
    if (status.resistant) status.text = "LITTLE_DISTRACTED";
    else if (jam <= 0) status.text = "NOT_FAZED";
    else {
      status.appeal -= jam;
      status.jam += jam;
      const text = jam >= 60 ? "TRIPPED_OVER" : jam >= 40 ? "LEAPT_UP" : jam >= 30 ? "UTTER_CRY" : jam >= 20 ? "TURNED_BACK" : jam >= 10 ? "LOOKED_DOWN" : undefined;
      if (text) status.text = text;
      jammed = true;
    }
  }
  return jammed;
}

/** Um susto de cada vez, com a força que depende de quem leva. */
function startleEach(appeal: Appeal, jamOf: (status: ContestantStatus) => number, text = "ATTEMPT_STARTLE", failed = "MESSED_UP2"): void {
  let hit = false;
  for (const target of before(appeal)) {
    appeal.jam = jamOf(appeal.contest.status[target]!);
    if (jamMons(appeal, [target])) hit = true;
  }
  if (!hit) appeal.me.text2 = failed;
  appeal.me.text = text;
}

function startleFront(appeal: Appeal): void {
  const front = atTurn(appeal, -1);
  if (front < 0 || !jamMons(appeal, [front])) appeal.me.text2 = "MESSED_UP2";
  appeal.me.text = "ATTEMPT_STARTLE";
}

function startlePrevious(appeal: Appeal): void {
  if (!jamMons(appeal, before(appeal))) appeal.me.text2 = "MESSED_UP2";
  appeal.me.text = "ATTEMPT_STARTLE";
}

const startleCategory = (category: number) => (appeal: Appeal) => startleEach(appeal, (status) => (contestMove(status.move).category === category ? 40 : 10));

function makeNervous(status: ContestantStatus): void {
  status.nervous = true;
  delete status.move;
  status.text = "NERVOUS";
}

function nextOrders(contest: Contest, change: (order: (number | undefined)[]) => void): void {
  const order = contest.status.map((status) => status.nextOrder);
  change(order);
  contest.status.forEach((status, i) => (status.nextOrder = order[i]));
}

/** NextAppealEarlier e NextAppealLater: quem já tinha essa vez marcada é empurrado. */
function moveInLine(appeal: Appeal, slot: number, step: 1 | -1): void {
  const { contest, who, me } = appeal;
  if (contest.appeal === LAST_APPEAL) return;
  nextOrders(contest, (order) => {
    order[who] = undefined;
    for (let turn = slot; turn >= 0 && turn < CONTESTANTS; turn += step) {
      const other = [0, 1, 2, 3].find((i) => i !== who && order[i] === turn && order[i] === contest.status[i]!.nextOrder);
      if (other === undefined) break;
      order[other] = turn + step;
    }
    order[who] = slot;
  });
  me.orderMod = "set";
}

const EFFECTS: ((appeal: Appeal) => void)[] = [
  () => {},
  ({ me }) => {
    me.easilyStartled = true;
    me.text = "MORE_CONSCIOUS";
  },
  ({ me }) => {
    me.exploded = true;
    me.text = "NO_APPEAL";
  },
  ({ me }) => {
    delete me.repeated;
    me.repeats = 0;
  },
  ({ me }) => {
    me.safety = 1;
    me.text = "SETTLE_DOWN";
  },
  ({ me }) => {
    me.immune = true;
    me.text = "OBLIVIOUS_TO_OTHERS";
  },
  ({ me }) => {
    me.jamReduction = 20;
    me.text = "LESS_AWARE";
  },
  ({ me }) => {
    me.resistant = true;
    me.text = "STOPPED_CARING";
  },
  startleFront,
  startlePrevious,
  startleFront,
  startlePrevious,
  startleFront,
  startlePrevious,
  // StartlePrevMon2
  (appeal) => {
    const roll = random16(appeal.rng) % 10;
    appeal.jam = roll < 2 ? 20 : roll < 8 ? 40 : 60;
    startleFront(appeal);
  },
  // StartlePrevMons2
  (appeal) =>
    startleEach(appeal, () => {
      const roll = random16(appeal.rng) % 10;
      return roll === 0 ? 0 : roll <= 2 ? 10 : roll <= 4 ? 20 : roll <= 6 ? 30 : roll <= 8 ? 40 : 60;
    }),
  // ShiftJudgeAttention
  (appeal) => {
    let hit = false;
    for (const target of before(appeal)) {
      const status = appeal.contest.status[target]!;
      if (!status.attention || !canUnnerve(appeal, target)) continue;
      delete status.attention;
      status.attentionRemoved = true;
      status.text = "JUDGE_LOOK_AWAY2";
      hit = true;
    }
    appeal.me.text = "DAZZLE_ATTEMPT";
    if (!hit) appeal.me.text2 = "MESSED_UP2";
  },
  (appeal) => startleEach(appeal, (status) => (status.attention ? 50 : 10)),
  (appeal) => {
    appeal.me.turnSkipped = true;
    startlePrevious(appeal);
  },
  (appeal) => startleCategory(appeal.move.category)(appeal),
  startleCategory(0),
  startleCategory(1),
  startleCategory(2),
  startleCategory(3),
  startleCategory(4),
  // MakeFollowingMonNervous
  (appeal) => {
    const next = atTurn(appeal, 1);
    if (next >= 0) {
      if (canUnnerve(appeal, next)) makeNervous(appeal.contest.status[next]!);
      else appeal.contest.status[next]!.text = "UNAFFECTED";
    } else appeal.me.text2 = "MESSED_UP2";
    appeal.me.text = "UNNERVE_ATTEMPT";
  },
  // MakeFollowingMonsNervous: a chance se divide entre quem falta, e a condição e a combinação começada mudam a de cada um
  (appeal) => {
    const { contest, who, me } = appeal;
    const after = [0, 1, 2, 3].filter((i) => contest.order[i]! > contest.order[who]! && !contest.status[i]!.nervous && hasTurn(contest.status[i]!));
    for (const target of after) {
      const status = contest.status[target]!;
      const combo = status.attention && allowedToCombo(status) && contestMove(status.prev).starter !== 0 ? 10 : 0;
      const odds = 60 / after.length + combo - div(status.condition, 10) * 10;
      if (random16(appeal.rng) % 100 < odds && canUnnerve(appeal, target)) makeNervous(status);
      else status.text = "UNAFFECTED";
      appeal.unnerved.add(target);
    }
    me.text = "UNNERVE_WAITING";
    if (after.length === 0) me.text2 = "MESSED_UP2";
  },
  // WorsenConditionOfPrevMons
  (appeal) => {
    let hit = false;
    for (const target of before(appeal)) {
      const status = appeal.contest.status[target]!;
      if (status.condition <= 0 || !canUnnerve(appeal, target)) continue;
      status.condition = 0;
      status.conditionMod = "lose";
      status.text = "REGAINED_FORM";
      hit = true;
    }
    appeal.me.text = "TAUNT_WELL";
    if (!hit) appeal.me.text2 = "IGNORED";
  },
  (appeal) => startleEach(appeal, (status) => (status.condition > 0 ? 40 : 10), "JAM_WELL", "IGNORED"),
  // BetterIfFirst e BetterIfLast
  ({ contest, who, me, move }) => {
    if (contest.order[who] !== 0) return;
    me.appeal += 2 * contestData().effects[move.effect]!.appeal;
    me.text = "HUSTLE_STANDOUT";
  },
  ({ contest, who, me, move }) => {
    if (contest.order[who] !== CONTESTANTS - 1) return;
    me.appeal += 2 * contestData().effects[move.effect]!.appeal;
    me.text = "WORK_HARD_UNNOTICED";
  },
  // AppealAsGoodAsPrevOnes
  (appeal) => {
    const sum = Math.max(0, before(appeal).reduce((total, i) => total + appeal.contest.status[i]!.appeal, 0));
    if (sum === 0) appeal.me.text = "APPEAL_NOT_WELL";
    else {
      appeal.me.appeal += div(sum, 2);
      appeal.me.text = "WORK_BEFORE";
    }
    appeal.me.appeal = Math.floor(appeal.me.appeal / 10) * 10;
  },
  (appeal) => {
    const points = appeal.contest.status[atTurn(appeal, -1)]?.appeal ?? 0;
    if (points <= 0) appeal.me.text = "APPEAL_NOT_WELL2";
    else {
      appeal.me.appeal += points;
      appeal.me.text = "WORK_PRECEDING";
    }
  },
  // BetterWhenLater
  ({ contest, who, me }) => {
    const turn = contest.order[who]!;
    me.appeal = turn === 0 ? 10 : 20 * turn;
    me.text = ["APPEAL_NOT_SHOWN_WELL", "APPEAL_SLIGHTLY_WELL", "APPEAL_PRETTY_WELL", "APPEAL_EXCELLENTLY"][turn]!;
  },
  // QualityDependsOnTiming
  ({ me, rng }) => {
    const roll = random16(rng) % 10;
    const quality = roll < 3 ? 0 : roll < 6 ? 1 : roll < 8 ? 2 : roll < 9 ? 3 : 4;
    me.appeal = [10, 20, 40, 60, 80][quality]!;
    me.text = QUALITY[quality]!;
  },
  // BetterIfSameType: pula quem não se apresentou
  (appeal) => {
    const { contest, me, move } = appeal;
    for (let offset = -1; ; offset--) {
      const other = contest.status[atTurn(appeal, offset)];
      if (!other) return;
      if (other.nervous || !hasTurn(other)) continue;
      if (contestMove(other.move).category !== move.category) return;
      me.appeal += 2 * contestData().effects[move.effect]!.appeal;
      me.text = "SAME_TYPE_GOOD";
      return;
    }
  },
  (appeal) => {
    const other = appeal.contest.status[atTurn(appeal, -1)];
    if (!other || contestMove(other.move).category === appeal.move.category) return;
    appeal.me.appeal += 2 * contestData().effects[appeal.move.effect]!.appeal;
    appeal.me.text = "DIFF_TYPE_GOOD";
  },
  // AffectedByPrevAppeal
  (appeal) => {
    const other = appeal.contest.status[atTurn(appeal, -1)];
    if (!other || appeal.me.appeal === other.appeal) return;
    const better = appeal.me.appeal > other.appeal;
    appeal.me.appeal = better ? appeal.me.appeal * 2 : 0;
    appeal.me.text = better ? "STOOD_OUT_AS_MUCH" : "NOT_AS_WELL";
  },
  // ImproveConditionPreventNervousness
  ({ me }) => {
    if (me.condition < 30) {
      me.condition += 10;
      me.conditionMod = "gain";
      me.text = "CONDITION_ROSE";
    } else me.text = "NO_CONDITION_IMPROVE";
  },
  ({ me }) => {
    me.tripleCondition = true;
    me.text = me.condition !== 0 ? "HOT_STATUS" : "BAD_CONDITION_WEAK_APPEAL";
  },
  (appeal) => {
    moveInLine(appeal, 0, 1);
    if (appeal.contest.appeal === LAST_APPEAL) return;
    appeal.me.orderAction = "first";
    appeal.me.text = "MOVE_UP_LINE";
  },
  (appeal) => {
    moveInLine(appeal, CONTESTANTS - 1, -1);
    if (appeal.contest.appeal === LAST_APPEAL) return;
    appeal.me.orderAction = "last";
    appeal.me.text = "MOVE_BACK_LINE";
  },
  // MakeScramblingTurnOrderEasier: não faz nada no jogo
  () => {},
  // ScrambleNextTurnOrder
  ({ contest, me, rng }) => {
    if (contest.appeal === LAST_APPEAL) return;
    const left = [0, 1, 2, 3];
    for (let turn = 0; turn < CONTESTANTS; turn++) contest.status[left.splice(random16(rng) % left.length, 1)[0]!]!.nextOrder = turn;
    for (const status of contest.status) status.orderMod = "random";
    me.orderAction = "random";
    me.text = "SCRAMBLE_ORDER";
  },
  // ExciteAudienceInAnyContest
  ({ contest, me, move }) => {
    if (move.category !== contest.category) me.excites = true;
  },
  // BadlyStartleMonsWithGoodAppeals: metade dos pontos de cada um, arredondada para cima
  (appeal) => startleEach(appeal, (status) => (status.appeal > 0 ? Math.ceil(div(status.appeal, 2) / 10) * 10 : 10)),
  // BetterWhenAudienceExcited
  ({ contest, me }) => {
    const quality = Math.min(4, contest.applause);
    me.appeal = [10, 20, 30, 50, 60][quality]!;
    me.text = QUALITY[quality]!;
  },
  // DontExciteAudience
  ({ who, me, crowd }) => {
    if (crowd.freezer !== undefined) return;
    crowd.freezer = who;
    me.text = "ATTRACTED_ATTENTION";
  },
];
const QUALITY = ["APPEAL_NOT_VERY_WELL", "APPEAL_SLIGHTLY_WELL2", "APPEAL_PRETTY_WELL2", "APPEAL_VERY_WELL", "APPEAL_EXCELLENTLY2"];

// ---------------------------------------------------------------------------------------------------------------------
// contest.c

/** gText_Contest_Shyness...: o defeito que cada categoria provoca nos outros (STR_VAR_3 dos textos de resultado). */
const FLAWS = ["gText_Contest_Shyness", "gText_Contest_Anxiety", "gText_Contest_Laziness", "gText_Contest_Hesitancy", "gText_Contest_Fear"];
/** sContestConditions */
const QUALITIES = ["gText_Contest_Coolness", "gText_Contest_Beauty", "gText_Contest_Cuteness", "gText_Contest_Smartness", "gText_Contest_Toughness"];

/** SetContestLiveUpdateFlags: quem não se apresenta ainda é julgado pela reação da plateia à apresentação de antes dele. */
function noteLive(contest: Contest, who: number, crowd: { freezer?: number }, excitement?: number): void {
  const live: ContestLive = (contest.live ??= { excitement: 0, bonus: 0, mons: contest.mons.map(() => ({ winner: 0, loser: 0, moves: [] })) });
  if (excitement !== undefined) Object.assign(live, { excitement, bonus: excitement <= 0 ? 0 : contest.applause + excitement > 4 ? 60 : 10 });
  const me = contest.status[who]!;
  const mine = live.mons[who]!;
  const watching = crowd.freezer === undefined;
  if (watching && live.excitement > 0 && !me.repeated) {
    mine.winner |= 1 << 0;
    mine.excited = true;
  }
  if (me.nervous) mine.winner |= 1 << 1;
  if (watching && live.bonus === 60) mine.winner |= 1 << 2;
  if (me.usedCombo && me.completedCombo) mine.winner |= 1 << 3;
  contest.status.forEach((status, other) => {
    if (other === who || !status.jam) return;
    mine.winner |= 1 << 4;
    live.mons[other]!.winner |= 1 << 6;
  });
  if (!hasTurn(me)) mine.winner |= 1 << 5;
  else if (!me.nervous) {
    mine.winner |= 1 << 7;
    if (me.move) mine.moves.push(me.move);
  }
  if (me.repeated) mine.loser |= 1 << 1;
  if (contest.applause === 4 && watching && live.excitement < 0) mine.loser |= 1 << 5;
}

/** CalculateAppealMoveImpact e Task_DoAppeals: a vez de um competidor. */
function appealTurn(contest: Contest, who: number, crowd: { freezer?: number }, rng: Rng, steps: ContestStep[]): void {
  const me = contest.status[who]!;
  me.appeal = 0;
  me.base = 0;
  if (!hasTurn(me)) {
    noteLive(contest, who, crowd);
    steps.push({ kind: "text", label: "gText_MonWasWatchingOthers", who });
    return;
  }
  const move = contestMove(me.move);
  if (me.move && me.move === me.prev) {
    me.repeated = true;
    me.repeats++;
  } else me.repeats = 0;
  const effect = contestData().effects[move.effect]!;
  me.base = effect.appeal;
  me.appeal = effect.appeal;
  for (const status of contest.status) status.jam = 0;
  const appeal: Appeal = { contest, who, me, move, jam: effect.jam, unnerved: new Set(), rng, crowd };
  if (me.attention && !movesCombo(me.prev, me.move)) delete me.attention;
  EFFECTS[move.effect]!(appeal);

  if (me.conditionMod === "gain") me.appeal += me.condition - 10;
  else me.appeal += me.condition * (me.tripleCondition ? 3 : 1);

  delete me.completedCombo;
  delete me.usedCombo;
  if (allowedToCombo(me)) {
    if (movesCombo(me.prev, me.move) && me.attention) {
      me.completedCombo = true;
      me.usedCombo = true;
      delete me.attention;
      me.comboBonus = me.base;
    } else if (move.starter !== 0) {
      me.attention = true;
      me.usedCombo = true;
    } else delete me.attention;
  }
  if (me.nervous) {
    delete me.attention;
    me.appeal = 0;
    me.base = 0;
  }
  const excitement = me.excites ? 1 : moveExcitement(contest, me.move);
  noteLive(contest, who, crowd, excitement);
  // o alvo que aparece no Transform e no Role Play
  const target = [0, 1, 2, 3].filter((i) => i !== who)[random16(rng) % (CONTESTANTS - 1)]!;

  steps.push({ kind: "enter", who });
  if (me.nervous) {
    steps.push({ kind: "eye", who, on: false }, { kind: "text", label: "gText_MonWasTooNervousToMove", who }, { kind: "exit", who });
    return;
  }
  steps.push({ kind: "text", label: "gText_MonAppealedWithMove", who, move: me.move! }, { kind: "move", who, move: me.move!, target });
  if (!me.attention) steps.push({ kind: "eye", who, on: false });
  const unnerved = [...appeal.unnerved].filter((i) => hasTurn(contest.status[i]!));
  if (unnerved.length) steps.push({ kind: "unnerved", who: unnerved });

  // PrintAppealMoveResultText
  const result = (i: number, key: string) => steps.push({ kind: "text", label: contestData().results[key]!, who: i, ...(contest.status[i]!.move ? { move: contest.status[i]!.move! } : {}), word: { label: FLAWS[move.category]! } });
  if (me.text) result(who, me.text);
  delete me.text;
  if (me.text2 && !contest.status.some((status) => status.text)) {
    result(who, me.text2);
    delete me.text2;
  }
  if (me.orderAction) steps.push({ kind: "judge", symbol: me.orderAction });
  if (contest.status.some((status) => status.orderMod)) steps.push({ kind: "next", order: contest.status.map((status) => (status.orderMod === "random" ? "random" : status.orderMod && status.nextOrder)) });
  steps.push({ kind: "hearts", who, from: 0, to: me.appeal });
  const stars = (i: number) => {
    const status = contest.status[i]!;
    if (status.conditionMod) steps.push({ kind: "stars", who: i, count: div(status.condition, 10), gain: status.conditionMod === "gain" });
    delete status.conditionMod;
  };
  if (me.conditionMod === "gain") steps.push({ kind: "judge", symbol: "star" });
  stars(who);
  steps.push({ kind: "status", who, symbol: statusSymbol(me) });
  for (let turn = 0; turn < CONTESTANTS; turn++) {
    const other = contest.order.indexOf(turn);
    const status = contest.status[other]!;
    if (other === who || !status.text) continue;
    result(other, status.text);
    delete status.text;
    if (status.jam) steps.push({ kind: "hearts", who: other, from: status.appeal + status.jam, to: status.appeal });
    stars(other);
    steps.push({ kind: "status", who: other, symbol: statusSymbol(status) });
    if (status.attentionRemoved) steps.push({ kind: "eye", who: other, on: false });
    delete status.attentionRemoved;
  }
  for (const other of unnerved) steps.push({ kind: "status", who: other, symbol: statusSymbol(contest.status[other]!) });
  if (me.turnSkipped) steps.push({ kind: "text", label: "gText_MonCantAppealNextTurn", who });

  if (me.usedCombo) {
    if (me.completedCombo) steps.push({ kind: "text", label: "gText_AppealComboWentOverWell" }, { kind: "judge", symbol: "two-exclamations" });
    else steps.push({ kind: "text", label: "gText_JudgeLookedAtMonExpectantly", who }, { kind: "judge", symbol: "one-exclamation" });
    steps.push({ kind: "eye", who, on: !!me.attention });
    if (!me.attention) {
      steps.push({ kind: "hearts", who, from: me.appeal, to: me.appeal + me.comboBonus });
      me.appeal += me.comboBonus;
    }
  }
  if (me.repeated) {
    const penalty = (me.repeats + 1) * 10;
    steps.push({ kind: "text", label: "gText_RepeatedAppeal", who }, { kind: "judge", symbol: "swirl" }, { kind: "hearts", who, from: me.appeal, to: me.appeal - penalty });
    me.appeal -= penalty;
  }

  if (crowd.freezer !== undefined && crowd.freezer !== who) {
    steps.push({ kind: "text", label: "gText_CrowdContinuesToWatchMon", who, move: me.move!, word: { who: crowd.freezer } }, { kind: "text", label: "gText_MonsMoveIsIgnored", who, move: me.move! });
  } else {
    const delta = excitement > 0 && me.repeated ? 0 : excitement;
    contest.applause = Math.max(0, contest.applause + delta);
    if (delta !== 0) {
      const label = delta < 0 ? "gText_MonsXDidntGoOverWell" : contest.applause <= 4 ? "gText_MonsXWentOverGreat" : "gText_MonsXGotTheCrowdGoing";
      steps.push({ kind: "text", label, who, word: me.excites ? { move: me.move! } : { label: QUALITIES[move.category]! } }, { kind: "crowd", excited: delta > 0, level: contest.applause });
      if (delta > 0) {
        const bonus = contest.applause > 4 ? 60 : 10;
        steps.push({ kind: "hearts", who, from: me.appeal, to: me.appeal + bonus });
        me.appeal += bonus;
      }
    }
    if (contest.applause > 4) contest.applause = 0;
  }
  steps.push({ kind: "exit", who });
}

/** RankContestants, SortContestants(TRUE) e ApplyNextTurnOrder: a ordem da próxima rodada. */
function rankContestants(contest: Contest, rng: Rng): void {
  for (const status of contest.status) status.total += status.appeal;
  const totals = contest.status.map((status) => status.total);
  const ranking = totals.map((points) => totals.filter((other) => other > points).length);
  const random = tieBreakers(rng);
  const taken: (number | undefined)[] = [];
  const order = ranking.map((rank, who) => {
    let slot = rank;
    while (taken[slot] !== undefined) slot++;
    taken[slot] = who;
    return slot;
  });
  // a troca só compara vizinhos, como no jogo
  for (let i = 0; i < CONTESTANTS - 1; i++) {
    for (let j = CONTESTANTS - 1; j > i; j--) {
      if (ranking[j - 1] === ranking[j] && order[j - 1]! < order[j]! && random[j - 1]! < random[j]!) [order[j - 1], order[j]] = [order[j]!, order[j - 1]!];
    }
  }
  const next = [...order];
  const free = [0, 1, 2, 3].filter((who) => contest.status[who]!.nextOrder === undefined).sort((a, b) => order[a]! - order[b]!);
  for (let turn = 0; turn < CONTESTANTS; turn++) {
    const chosen = contest.status.findIndex((status) => status.nextOrder === turn);
    next[chosen >= 0 ? chosen : free.shift()!] = turn;
  }
  contest.order = next;
  for (const status of contest.status) {
    delete status.nextOrder;
    delete status.orderMod;
  }
}

/** SetContestantStatusesForNextRound */
function resetStatuses(contest: Contest): void {
  contest.history[contest.appeal] = contest.status.map((status) => status.move);
  contest.status = contest.status.map((old) => ({
    appeal: 0,
    base: 0,
    total: old.total,
    repeats: old.repeats,
    skipping: old.turnSkipped ? 1 : Math.max(0, old.skipping - 1),
    condition: old.condition,
    jam: 0,
    jamReduction: 0,
    safety: 0,
    comboBonus: old.comboBonus,
    ...(old.move ? { prev: old.move } : {}),
    ...(old.noMoreTurns || old.exploded ? { noMoreTurns: true as const } : {}),
    ...(old.attention ? { attention: true as const } : {}),
  }));
}

/** gContestMonTotalPoints: a primeira avaliação mais o dobro das apresentações. */
export const totalPoints = (contest: Pick<Contest, "round1" | "status">): number[] => contest.round1.map((points, who) => points + contest.status[who]!.total * 2);

/** DetermineFinalStandings: empate vai para a primeira avaliação e depois para a sorte. */
function finalStandings(contest: Contest, rng: Rng): number[] {
  const totals = totalPoints(contest);
  const random = tieBreakers(rng);
  const sorted = [0, 1, 2, 3].sort((a, b) => totals[b]! - totals[a]! || contest.round1[b]! - contest.round1[a]! || random[b]! - random[a]!);
  return [0, 1, 2, 3].map((who) => sorted.indexOf(who));
}

/** Uma rodada de apresentações: todos escolhem o golpe, se apresentam na ordem e a próxima ordem é definida. */
export function playRound(contest: Contest, choice: number | undefined | readonly (number | undefined)[], rng: Rng): ContestStep[] {
  const steps: ContestStep[] = [];
  const picks = contest.mons.map((mon, who) => {
    if (!canAppeal(contest, who)) return undefined;
    return mon.moves[isPlayer(contest, who) ? ((typeof choice === "object" ? choice[who] : choice) ?? 0) : aiChoice(contest, who, rng)];
  });
  contest.status.forEach((status, who) => (status.move = picks[who]));
  const crowd: { freezer?: number } = {};
  for (let turn = 0; turn < CONTESTANTS; turn++) appealTurn(contest, contest.order.indexOf(turn), crowd, rng, steps);

  // SetAttentionLevels, antes de a rodada ser limpa
  const attention = contest.status.map(({ move, appeal }) => (!move ? 5 : appeal <= 0 ? 0 : appeal < 30 ? 1 : appeal < 60 ? 2 : appeal < 80 ? 3 : 4));
  rankContestants(contest, rng);
  steps.push({ kind: "totals", points: contest.status.map((status) => status.total) });
  // cada jogador lê a do próprio Pokémon; na tela de todos, uma depois da outra
  attention.forEach((level, who) => isPlayer(contest, who) && steps.push({ kind: "text", label: contestData().rounds[level]!, who, press: true }));
  resetStatuses(contest);
  contest.appeal++;
  steps.push({ kind: "curtain", order: [...contest.order], symbols: contest.status.map(statusSymbol) });
  if (contest.appeal === CONTEST_APPEALS) {
    contest.standings = finalStandings(contest, rng);
    steps.push({ kind: "text", label: "gText_AllOutOfAppealTime" }, { kind: "end" });
  }
  return steps;
}

/** Task_ShowMoveSelectScreen: o golpe que fecha a combinação brilha e o repetido fica azul. */
export function moveHint(contest: Contest, move: string): "combo" | "repeated" | undefined {
  const me = contest.status[playerOf(contest) ?? PLAYER]!;
  if (me.attention && movesCombo(me.prev, move)) return "combo";
  return me.prev === move && contestMove(move).effect !== REPETITION_NOT_BORING ? "repeated" : undefined;
}
