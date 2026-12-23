import { ButtonStyle } from "discord.js";
import { cryptoRng } from "../../../domain/pokemon/rng.js";
import { row, selectMenu } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import type { ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { CONTEST_NAMES, paintingCaption, RANK_NAMES, saveContestWinner, winnerOf } from "./contest.js";
import { canAppeal, CONTEST_APPEALS, contestData, moveHint, PLAYER, playRound, type Contest, type ContestStep } from "./contestRules.js";
import { press, screenId, type EmeraldScreen, type EmeraldView } from "./screen.js";

type ContestPause = Extract<ScriptPause, { kind: "contest" }>;

const CATEGORY_NAMES = ["Estilo", "Beleza", "Fofura", "Inteligência", "Força"] as const;

const moveName = (session: Session, move: string | undefined): string => (move ? (session.container.gameData.move(move)?.displayName ?? move) : "");

/** Um texto do Contest com os nomes no lugar, sem as pausas do jogo. */
export function contestText(host: Pick<ScriptHost, "world">, label: string, words: { [key: string]: string } = {}): string {
  const text = (host.world.texts[label] ?? label).replace(/\{(STR_VAR_\d)\}/g, (_, name: string) => words[name] ?? "").replace(/\{PAUSE[^}]*\}/g, "");
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** A fala de um passo: STR_VAR_1 é o Pokémon, STR_VAR_2 o golpe dele e STR_VAR_3 a palavra que o passo traz. */
export function stepText(session: Session, contest: Contest, step: Extract<ContestStep, { kind: "text" }>): string {
  const { host } = session;
  const word = !step.word ? "" : "label" in step.word ? contestText(host, step.word.label).toLowerCase() : "move" in step.word ? moveName(session, step.word.move) : contest.mons[step.word.who]!.name;
  return contestText(host, step.label, { STR_VAR_1: step.who === undefined ? "" : contest.mons[step.who]!.name, STR_VAR_2: moveName(session, step.move), STR_VAR_3: word });
}

const oneLine = (text: string): string => text.replace(/\\[nlp]|\s*\n\s*/g, " ");
const title = (contest: Contest): string => "🎀 **" + CONTEST_NAMES[contest.category] + "** · " + RANK_NAMES[contest.rank];
const heartsOf = (points: number): string => (points === 0 ? "sem corações" : (points > 0 ? "❤️" : "🖤").repeat(Math.min(16, Math.abs(Math.trunc(points / 10)))));

/** O que cada um fez na rodada, na ordem em que se apresentaram. */
function roundSummary(session: Session, pause: ContestPause): string {
  const before = pause.before!;
  const lines = [0, 1, 2, 3].map((turn) => {
    const who = before.order.indexOf(turn);
    const mon = before.mons[who]!;
    const hearts = pause.played!.findLast((step) => step.kind === "hearts" && step.who === who) as Extract<ContestStep, { kind: "hearts" }> | undefined;
    const move = pause.played!.find((step) => step.kind === "move" && step.who === who) as Extract<ContestStep, { kind: "move" }> | undefined;
    const name = who === PLAYER ? "**" + mon.name + "**" : mon.name;
    return turn + 1 + ". " + name + ": " + (move ? moveName(session, move.move) + " " + heartsOf(hearts?.to ?? 0) : "não se apresentou");
  });
  const last = pause.played!.findLast((step) => step.kind === "text" && step.press) as Extract<ContestStep, { kind: "text" }> | undefined;
  return [...lines, ...(last ? ["", oneLine(stepText(session, before, last))] : [])].join("\n");
}

function roundView(session: Session, pause: ContestPause, contest: Contest): EmeraldView {
  const over = contest.appeal === CONTEST_APPEALS;
  return {
    text: [title(contest) + " · Apresentação " + contest.appeal + " de " + CONTEST_APPEALS, "", roundSummary(session, pause)].join("\n"),
    rows: [row(press(session, over ? "Voltar ao palco" : "Próxima apresentação", ["next"], ButtonStyle.Primary))],
  };
}

const effectOf = (move: string) => contestData().effects[contestData().moves[move]!.effect]!;

function chooseView(session: Session, pause: ContestPause, contest: Contest): EmeraldView {
  const { host } = session;
  const me = contest.mons[PLAYER]!;
  const able = canAppeal(contest, PLAYER);
  const ask = contestText(host, able ? "gText_AppealNumWhichMoveWillBePlayed" : "gText_AppealNumButItCantParticipate", { STR_VAR_1: String(contest.appeal + 1) });
  const head = [title(contest), oneLine(ask)];
  if (!able) return { text: head.join("\n"), rows: [row(press(session, "Ver as apresentações", ["play"], ButtonStyle.Primary))] };
  const cursor = me.moves[pause.move ?? 0] ? (pause.move ?? 0) : 0;
  const move = me.moves[cursor]!;
  const { appeal, jam, text } = effectOf(move);
  const hint = { combo: "✨ Completa uma combinação!", repeated: "🔁 É o mesmo golpe da última apresentação." };
  const options = me.moves.map((name, index) => {
    const effect = effectOf(name);
    const known = moveHint(contest, name);
    return {
      label: moveName(session, name) + (known === "combo" ? " ✨" : known === "repeated" ? " 🔁" : ""),
      value: String(index),
      description: (CATEGORY_NAMES[contestData().moves[name]!.category]! + " · Apelo " + effect.appeal / 10 + " · Atrapalha " + effect.jam / 10).slice(0, 100),
    };
  });
  const known = moveHint(contest, move);
  return {
    text: [...head, "", "**" + moveName(session, move) + "** · " + CATEGORY_NAMES[contestData().moves[move]!.category] + " · Apelo " + (heartsOf(appeal) || "0") + (jam ? " · Atrapalha " + heartsOf(-jam) : ""), oneLine(contestText(host, text)), ...(known ? [hint[known]] : [])].join("\n"),
    rows: [row(selectMenu(screenId(session, "sel"), "Escolha o golpe", options, String(cursor))), row(press(session, ("Usar " + moveName(session, move)).slice(0, 80), ["play", contest.appeal, cursor], ButtonStyle.Success))],
  };
}

/** StartContest: as cinco apresentações. */
export const contestScreen: EmeraldScreen<"contest"> = {
  async view(session, pause) {
    const { contest } = session.state;
    if (!contest) return { text: "O Concurso já terminou.", rows: [row(press(session, "Continuar", ["next"]))] };
    return pause.played && pause.before ? roundView(session, pause, contest) : chooseView(session, pause, contest);
  },
  async act(session, pause, [verb, appeal, move], [picked]) {
    const { contest } = session.state;
    if (verb === "next") {
      if (contest && !pause.played) return;
      delete pause.played;
      delete pause.before;
      delete pause.move;
      if (!contest || contest.standings) await resumeScript(session.host);
      return;
    }
    if (!contest || pause.played) return;
    if (verb === "sel") {
      const index = Number(picked);
      if (contest.mons[PLAYER]!.moves[index]) pause.move = index;
      return;
    }
    if (verb !== "play") return;
    const able = canAppeal(contest, PLAYER);
    // o botão de uma apresentação que já passou
    if (able && (Number(appeal) !== contest.appeal || !contest.mons[PLAYER]!.moves[Number(move)])) return;
    pause.before = structuredClone(contest);
    pause.played = playRound(contest, able ? Number(move) : undefined, session.host.rng ?? cryptoRng);
  },
};

/** ShowContestResults: as duas avaliações e quem venceu; ao sair, o vencedor ganha o quadro do salão. */
export const contestResultsScreen: EmeraldScreen<"contest-results"> = {
  async view(session) {
    const contest = session.state.contest!;
    const { name, trainer } = contest.mons[winnerOf(contest)]!;
    const places = [0, 1, 2, 3].sort((a, b) => contest.standings![a]! - contest.standings![b]!);
    return {
      text: [title(contest), oneLine(contestText(session.host, "gText_ContestantsMonWon", { STR_VAR_1: trainer, STR_VAR_2: name })), "", ...places.map((who, place) => place + 1 + "º " + (who === PLAYER ? "**" + contest.mons[who]!.name + "**" : contest.mons[who]!.name) + " (" + contest.mons[who]!.trainer + ")")].join("\n"),
      rows: [row(press(session, "Continuar", ["ok"], ButtonStyle.Primary))],
    };
  },
  async act(session, _pause, [verb]) {
    if (verb !== "ok") return;
    if (session.state.contest?.standings) saveContestWinner(session.host, session.state.contest);
    await resumeScript(session.host);
  },
};

/** showcontestpainting: o quadro na parede, até fechar. */
export const paintingScreen: EmeraldScreen<"painting"> = {
  async view(session, pause) {
    return { text: "🖼️ " + oneLine(paintingCaption(session.host, pause) ?? "O quadro que o artista pintou."), rows: [row(press(session, "Fechar", ["ok"]))] };
  },
  async act(session, _pause, [verb]) {
    if (verb === "ok") await resumeScript(session.host);
  },
};
