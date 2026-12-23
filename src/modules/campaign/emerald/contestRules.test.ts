import assert from "node:assert/strict";
import { test } from "node:test";
import { lcgRng } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { aiChoice, conditionPoints, contestData, moveHint, movesCombo, pickOpponents, playRound, PLAYER, startContest, totalPoints, type Contest, type ContestMon, type ContestStep } from "./contestRules.js";

const mon = (moves: string[], condition = [0, 0, 0, 0, 0], sheen = 0): ContestMon => ({ species: 1, name: moves[0]!, trainer: "X", gfx: "", moves, condition, sheen });
/** Quatro com um golpe só: a ordem é a da lista (pontos de condição 40, 30, 20, 10), e quem joga é o último. */
const line = (category: number, moves: string[], rng: Rng = lcgRng(1)): Contest => startContest(category, 0, moves.map((move, i) => mon(move.split(","), [0, 1, 2, 3, 4].map((c) => (c === category ? 40 - i * 10 : 0)))), rng);
const hearts = (steps: ContestStep[], who: number) => steps.filter((step) => step.kind === "hearts" && step.who === who).map((step) => (step as { from: number; to: number }).to);
const texts = (steps: ContestStep[]) => steps.flatMap((step) => (step.kind === "text" ? [step.label.replace("gText_", "")] : []));

test("Contest: dados dos 354 golpes, 96 oponentes e a primeira avaliação", () => {
  const { moves, opponents } = contestData();
  assert.equal(Object.keys(moves).length, 354);
  assert.ok(opponents.every((entry) => entry.moves.length === 4 && entry.moves.every((move) => moves[move])));
  // CalculateContestantRound1Points: Beauty + (Cool + Cute + sheen) / 2
  assert.equal(conditionPoints({ condition: [11, 100, 20, 7, 9], sheen: 50 }, 1), 100 + 40);
  assert.equal(conditionPoints({ condition: [11, 100, 20, 7, 9], sheen: 50 }, 4), 9 + 34);
  for (const category of [0, 1, 2, 3, 4]) {
    for (const rank of [0, 1, 2, 3]) {
      for (const champion of [false, true]) {
        const picked = pickOpponents(category, rank, champion, lcgRng(category * 40 + rank));
        assert.equal(new Set(picked.map((entry) => entry.name)).size, 3);
      }
    }
  }
});

test("Contest: os pontos da primeira avaliação dão a ordem, e a colocação da rodada dá a próxima", () => {
  const contest = line(0, ["pound", "pound", "pound", "tackle"]);
  assert.deepEqual(contest.order, [0, 1, 2, 3]);
  // o primeiro repete o Tackle do último? não: cada um tem 40 pontos, então a ordem vem do desempate
  contest.status[3]!.condition = 30;
  playRound(contest, 0, lcgRng(9));
  assert.equal(contest.order[3], 0, "quem fez mais pontos passa a ser o primeiro");
  assert.deepEqual(totalPoints(contest).map((points, i) => points - contest.round1[i]!), [80, 80, 80, 140]);
});

test("Contest: combinação, golpe repetido e plateia", () => {
  assert.ok(movesCombo("rain-dance", "surf"));
  const contest = line(1, ["splash", "splash", "splash", "rain-dance,surf"]);
  const first = playRound(contest, 0, lcgRng(3));
  // Rain Dance é Tough: a plateia de um Contest de Beauty não gosta, e o juiz fica esperando
  assert.ok(texts(first).includes("JudgeLookedAtMonExpectantly") && contest.status[PLAYER]!.attention);
  assert.equal(moveHint(contest, "surf"), "combo");
  assert.equal(moveHint(contest, "rain-dance"), "repeated");
  const before = contest.applause;
  const second = playRound(contest, 1, lcgRng(4));
  const { appeal } = contestData().effects[contestData().moves.surf!.effect]!;
  assert.ok(texts(second).includes("AppealComboWentOverWell"));
  assert.ok(hearts(second, PLAYER).includes(appeal * 2), "a combinação dobra os pontos do golpe");
  assert.ok(contest.applause > 0 || before === 4);
  assert.equal(contest.status[PLAYER]!.attention, undefined);
  const third = playRound(contest, 1, lcgRng(5));
  // moveRepeatCount 1: perde 20 pontos, e a plateia não se empolga com repetição
  const mine = hearts(third, PLAYER);
  assert.equal(mine.at(-1), mine.at(-2)! - 20);
  assert.ok(texts(third).includes("RepeatedAppeal"));
});

test("Contest: sustos, quem se protege, nervosismo e ordem sorteada", () => {
  // um golpe de cada efeito, de preferência um que não comece combinação
  const byEffect = (effect: number) => Object.entries(contestData().moves).find(([, move]) => move.effect === effect && move.starter === 0)![0];
  const quiet = byEffect(0);
  const jam = byEffect(13); // BADLY_STARTLE_PREV_MONS: 30 em cada um
  let contest = line(0, [byEffect(4), byEffect(5), byEffect(1), jam]);
  let steps = playRound(contest, 0, lcgRng(2));
  assert.ok(texts(steps).includes("MonManagedToAvertGaze") && texts(steps).includes("MonManagedToAvoidSeeingIt") && texts(steps).includes("MonTrippedOutOfDistraction"), "o distraído leva o dobro");
  const hit = steps.find((step) => step.kind === "hearts" && step.who === 2 && step.to < step.from) as { from: number; to: number };
  assert.equal(hit.from - hit.to, 60);

  // MAKE_FOLLOWING_MONS_NERVOUS: 60% com um só depois; quem fica nervoso não se apresenta
  const nervous = Array.from({ length: 200 }, (_, seed) => {
    contest = line(0, [quiet, quiet, byEffect(26), quiet]);
    return texts(playRound(contest, 0, lcgRng(seed * 7919))).includes("MonBecameNervous");
  });
  assert.ok(Math.abs(nervous.filter(Boolean).length - 120) < 25);
  contest = line(0, [quiet, quiet, byEffect(26), quiet]);
  steps = playRound(contest, 0, lcgRng(nervous.indexOf(true) * 7919));
  assert.ok(texts(steps).includes("MonBecameNervous") && texts(steps).includes("MonWasTooNervousToMove") && texts(steps).includes("MonHasntMadeItsAppeal"));
  assert.equal(contest.status[PLAYER]!.total, 0);
  assert.equal(contest.history[0]![PLAYER], undefined);

  // GREAT_APPEAL_BUT_NO_MORE_MOVES: fica de fora até o fim
  contest = line(0, [quiet, quiet, quiet, byEffect(2)]);
  playRound(contest, 0, lcgRng(2));
  steps = playRound(contest, undefined, lcgRng(2));
  assert.ok(texts(steps).includes("MonWasWatchingOthers"));

  // NEXT_APPEAL_LATER e NEXT_APPEAL_EARLIER
  contest = line(0, [quiet, quiet, byEffect(40), byEffect(41)]);
  steps = playRound(contest, 0, lcgRng(2));
  assert.equal(contest.order[2], 0);
  assert.equal(contest.order[3], 3);
  assert.deepEqual(steps.filter((step) => step.kind === "judge").map((step) => (step as { symbol: string }).symbol).filter((symbol) => symbol === "first" || symbol === "last"), ["first", "last"]);
  // SCRAMBLE_NEXT_TURN_ORDER
  contest = line(0, [quiet, quiet, quiet, byEffect(43)]);
  playRound(contest, 0, lcgRng(2));
  assert.deepEqual([...contest.order].sort(), [0, 1, 2, 3]);
});

test("Contest: plateia no máximo dá 60 pontos e volta a zero", () => {
  const cool = Object.entries(contestData().moves).filter(([, move]) => move.category === 0 && move.effect === 0).map(([name]) => name);
  const contest = line(0, [cool[0]!, cool[1]!, cool[2]!, cool[3]!]);
  contest.applause = 1;
  const steps = playRound(contest, 0, lcgRng(6));
  assert.deepEqual(steps.filter((step) => step.kind === "crowd").map((step) => (step as { level: number }).level), [2, 3, 4, 5]);
  assert.ok(texts(steps).includes("MonsXGotTheCrowdGoing"));
  assert.equal(contest.applause, 0);
  const mine = hearts(steps, PLAYER);
  assert.equal(mine.at(-1)! - mine.at(-2)!, 60);
});

test("Contest: a IA joga Contests inteiros e escolhe entre os golpes que tem", () => {
  const rng = lcgRng(77);
  const chosen = new Map<string, number>();
  for (let i = 0; i < 400; i++) {
    const category = i % 5;
    const rank = (i >> 2) % 4;
    const contest = startContest(category, rank, [...pickOpponents(category, rank, i % 2 === 0, rng), mon(["tackle", "growl"])], rng);
    for (let round = 0; round < 5; round++) {
      for (let who = 0; who < PLAYER; who++) {
        const pick = aiChoice(contest, who, rng);
        assert.ok(contest.mons[who]!.moves[pick]);
        const repeated = contest.mons[who]!.moves[pick] === contest.status[who]!.prev && !contest.status[who]!.nervous;
        chosen.set(repeated ? "repetiu" : "mudou", (chosen.get(repeated ? "repetiu" : "mudou") ?? 0) + 1);
      }
      const steps = playRound(contest, round % 2, rng);
      for (const step of steps) if (step.kind === "text") assert.ok(step.label.startsWith("gText_"));
      assert.deepEqual([...contest.order].sort(), [0, 1, 2, 3]);
      assert.ok(contest.applause >= 0 && contest.applause <= 4);
    }
    assert.deepEqual([...contest.standings!].sort(), [0, 1, 2, 3]);
    const totals = totalPoints(contest);
    assert.equal(totals[contest.standings!.indexOf(0)], Math.max(...totals));
  }
  // AI_CheckBoring desconta quem repete o golpe
  assert.ok(chosen.get("repetiu")! < chosen.get("mudou")! / 4, JSON.stringify([...chosen]));
});
