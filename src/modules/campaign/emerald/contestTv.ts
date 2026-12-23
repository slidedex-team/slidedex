import { random16 } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import type { ScriptHost } from "../script.js";
import { CONTESTANTS, playerOf, totalPoints, type Contest } from "./contestRules.js";
import { normalSlot, putShow, replaceOldShow, tvOf } from "./tv.js";
import type { ContestCategory, ShowOf } from "./tvShows.js";

/** O que a TV conta de um Contest: a entrevista do Bravo Trainer (contra os NPCs) e o Contest Live Updates (em grupo). */

/** CONTESTLIVE_FLAG_* de quem perdeu. */
const LOST = 1 << 0;
const LOST_SMALL_MARGIN = 1 << 2;
const NO_EXCITEMENT = 1 << 3;
const BLEW_LEAD = 1 << 4;
const LAST_BOTH_ROUNDS = 1 << 6;
const NO_APPEALS = 1 << 7;
/** Quantos pontos ainda são uma derrota por pouco. */
const SMALL_MARGIN = 50;

type Update = Pick<ShowOf<"CONTEST_LIVE_UPDATES">, "winningSpecies" | "losingSpecies" | "loser" | "round1" | "round2" | "winnerFlag" | "loserFlag" | "move">;

const bitsOf = (flags: number): number[] => [0, 1, 2, 3, 4, 5, 6, 7].filter((bit) => flags & (1 << bit));

/** CalculateContestLiveUpdateData e SetConestLiveUpdateTVData: o que o vencedor e um dos perdedores fizeram de mais marcante. */
function liveUpdate(contest: Contest, rng: Rng): Update {
  const standings = contest.standings!;
  const live = contest.live!.mons;
  const { round1 } = contest;
  const round2 = contest.status.map((status) => status.total);
  const totals = totalPoints(contest);
  const winner = standings.indexOf(0);
  const lastIn = (points: number[], who: number) => !points.some((other) => points[who]! > other);
  const flags = live.map((mon, who) => {
    let flag = mon.loser;
    if (standings[who] === CONTESTANTS - 1) flag |= LOST;
    if (who !== winner && totals[winner]! - totals[who]! <= SMALL_MARGIN) flag |= LOST_SMALL_MARGIN;
    if (!mon.excited) flag |= NO_EXCITEMENT;
    if (who !== winner && round1.every((other) => round1[who]! >= other)) flag |= BLEW_LEAD;
    if (lastIn(round1, who) && lastIn(round2, who)) flag |= LAST_BOTH_ROUNDS;
    if (!mon.moves.length) flag |= NO_APPEALS;
    return flag;
  });
  // a conta do golpe mais usado enche a lista inteira com o primeiro: é sempre dele que o programa fala
  random16(rng);
  const move = live[winner]!.moves[0] ?? "";
  const done = bitsOf(live[winner]!.winner);
  const winnerFlag = done.length ? 1 << done[random16(rng) % done.length]! : 0;
  const losers = [0, 1, 2, 3].filter((who) => who !== winner);
  const worst = Math.max(...losers.map((who) => flags[who]!));
  const candidates = losers.filter((who) => flags[who] === worst);
  const loser = candidates[random16(rng) % candidates.length]!;
  const placing = (points: number[]) => points.filter((other) => other > points[winner]!).length;
  return {
    winningSpecies: contest.mons[winner]!.species,
    losingSpecies: contest.mons[loser]!.species,
    loser: contest.mons[loser]!.trainer,
    round1: placing(round1),
    round2: placing(round2),
    winnerFlag,
    loserFlag: 1 << (bitsOf(worst).at(-1) ?? 0),
    move,
  };
}

/** BravoTrainerPokemonProfile_BeforeInterview1 e 2: o repórter do saguão vai querer saber deste Contest. */
function noteInterview({ state }: Pick<ScriptHost, "state">, contest: Contest, who: number): void {
  const tv = tvOf(state);
  replaceOldShow(state, "BRAVO_TRAINER_POKEMON_PROFILE");
  if (normalSlot(tv) === undefined) return;
  const mon = contest.mons[who]!;
  const move = contest.status[who]!.prev;
  tv.draft = {
    kind: "BRAVO_TRAINER_POKEMON_PROFILE",
    data: { species: mon.species, nickname: mon.name, category: contest.category, rank: contest.rank, result: contest.standings![who]!, ...(move ? { move } : {}) },
  };
}

/** No Concurso em grupo o programa vai direto ao ar na TV de quem venceu (Task_ShowContestResults). */
export function televiseContest(host: Pick<ScriptHost, "state" | "playerName" | "trainerId">, contest: Contest, rng: Rng): void {
  const who = playerOf(contest);
  if (who === undefined) return;
  if (!contest.players) return noteInterview(host, contest, who);
  if (contest.standings![who] !== 0 || !contest.live) return;
  const tv = tvOf(host.state);
  // ContestLiveUpdates_Init procura espaço antes de o programa antigo sair
  const room = normalSlot(tv) !== undefined;
  delete tv.draft;
  if (replaceOldShow(host.state, "CONTEST_LIVE_UPDATES") && room) putShow(host, tv.slot!, "CONTEST_LIVE_UPDATES", { category: contest.category as ContestCategory, ...liveUpdate(contest, rng) }, true);
}
