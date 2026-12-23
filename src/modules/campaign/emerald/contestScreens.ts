import { ButtonBuilder, ButtonStyle } from "discord.js";
import { cryptoRng, random16 } from "../../../domain/pokemon/rng.js";
import { row, selectMenu } from "../../ui/picker.js";
import { renderContestResultsOffThread, renderContestRoundOffThread } from "../../battle-anim/pool.js";
import { gifEnding, playbackStartDelay } from "../../battle/turnAnimation.js";
import { renderContestChoice, type ContestMoveAnim } from "../../hoenn-render/contest.js";
import { renderPainting } from "../../hoenn-render/painting.js";
import { resumeScript } from "../engine.js";
import type { ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { CONTEST_NAMES, paintingCaption, RANK_NAMES, rankOf, saveContestWinner, winnerOf } from "./contest.js";
import { canAppeal, CONTEST_APPEALS, contestData, isPlayer, moveHint, PLAYER, playerOf, playRound, type Contest, type ContestStep } from "./contestRules.js";
import { press, screenId, type EmeraldScreen, type EmeraldView } from "./screen.js";

type ContestPause = Extract<ScriptPause, { kind: "contest" }>;
/** O que as telas usam da sessão: a sala do Concurso em grupo não é de um jogador só. */
export type Stage = Pick<Session, "container"> & { host: Pick<ScriptHost, "world"> };

/** O Discord recusa arquivos maiores que isto (com folga); a rodada sai menor em vez de falhar. */
const MAX_GIF_BYTES = 9_000_000;

const CATEGORY_NAMES = ["Estilo", "Beleza", "Fofura", "Inteligência", "Força"] as const;

export const moveName = (session: Pick<Session, "container">, move: string | undefined): string => (move ? (session.container.gameData.move(move)?.displayName ?? move) : "");

/** Um texto do Contest com os nomes no lugar, sem as pausas do jogo. */
export function contestText(host: Pick<ScriptHost, "world">, label: string, words: { [key: string]: string } = {}): string {
  const text = (host.world.texts[label] ?? label).replace(/\{(STR_VAR_\d)\}/g, (_, name: string) => words[name] ?? "").replace(/\{PAUSE[^}]*\}/g, "");
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** A fala de um passo: STR_VAR_1 é o Pokémon, STR_VAR_2 o golpe dele e STR_VAR_3 a palavra que o passo traz. */
export function stepText(session: Stage, contest: Contest, step: Extract<ContestStep, { kind: "text" }>): string {
  const { host } = session;
  const word = !step.word ? "" : "label" in step.word ? contestText(host, step.word.label).toLowerCase() : "move" in step.word ? moveName(session, step.word.move) : contest.mons[step.word.who]!.name;
  return contestText(host, step.label, { STR_VAR_1: step.who === undefined ? "" : contest.mons[step.who]!.name, STR_VAR_2: moveName(session, step.move), STR_VAR_3: word });
}

/** MOVE_SOLAR_BEAM, MOVE_RAZOR_WIND, MOVE_SKULL_BASH e MOVE_SKY_ATTACK: o preparo e o ataque seguidos. */
const TWO_TURNS = new Set(["solar-beam", "razor-wind", "skull-bash", "sky-attack"]);

/** Como anima o golpe de cada passo. */
export function contestMoves({ container }: Pick<Session, "container">, contest: Contest, steps: ContestStep[]): (ContestMoveAnim | undefined)[] {
  return steps.map((step) => {
    const move = step.kind === "move" ? container.gameData.move(step.move) : undefined;
    if (step.kind !== "move" || !move) return undefined;
    const ghost = () => container.gameData.species(contest.mons[step.who]!.species)?.types.includes("ghost");
    return {
      id: move.id,
      self: move.target === "USER" || move.target === "USER_OR_SELECTED",
      turns: TWO_TURNS.has(step.move) ? [0, 1] : [step.move === "curse" && !ghost() ? 1 : 0],
      friendship: step.move === "return" ? 255 : 0,
    };
  });
}

const oneLine = (text: string): string => text.replace(/\\[nlp]|\s*\n\s*/g, " ");
const title = (contest: Contest): string => "🎀 **" + CONTEST_NAMES[contest.category] + "** · " + RANK_NAMES[rankOf(contest)];
const heartsOf = (points: number): string => (points === 0 ? "sem corações" : (points > 0 ? "❤️" : "🖤").repeat(Math.min(16, Math.abs(Math.trunc(points / 10)))));

/** O que cada um fez na rodada, na ordem em que se apresentaram. */
function roundSummary(session: Stage, before: Contest, played: ContestStep[]): string {
  const lines = [0, 1, 2, 3].map((turn) => {
    const who = before.order.indexOf(turn);
    const mon = before.mons[who]!;
    const hearts = played.findLast((step) => step.kind === "hearts" && step.who === who) as Extract<ContestStep, { kind: "hearts" }> | undefined;
    const move = played.find((step) => step.kind === "move" && step.who === who) as Extract<ContestStep, { kind: "move" }> | undefined;
    const name = isPlayer(before, who) ? "**" + mon.name + "**" : mon.name;
    return turn + 1 + ". " + name + ": " + (move ? moveName(session, move.move) + " " + heartsOf(hearts?.to ?? 0) : "não se apresentou");
  });
  const last = played.filter((step): step is Extract<ContestStep, { kind: "text" }> => step.kind === "text" && step.press === true);
  return [...lines, ...(last.length ? ["", ...last.map((step) => oneLine(stepText(session, before, step)))] : [])].join("\n");
}

/** O GIF, a imagem parada do fim dele e quando trocar uma pela outra. */
export interface ContestClip {
  gif: Buffer;
  png: Buffer;
  delayMs: number;
}

async function contestClip(session: Stage, what: string, render: (scale: number) => Promise<Buffer>): Promise<ContestClip | undefined> {
  try {
    let gif = await render(3);
    if (gif.length > MAX_GIF_BYTES) gif = await render(2);
    const { png, durationMs } = await gifEnding(gif);
    return { gif, png, delayMs: durationMs + playbackStartDelay(gif.length) };
  } catch (error) {
    session.container.logger?.warn("Falha ao animar " + what, error);
    return undefined;
  }
}

/** As quatro apresentações de uma rodada: o GIF, o que dizer enquanto ele toca e o resumo de depois. */
export async function roundClip(session: Stage, before: Contest, played: ContestStep[]): Promise<{ clip?: ContestClip | undefined; head: string; summary: string }> {
  const head = title(before) + " · Apresentação " + (before.appeal + 1) + " de " + CONTEST_APPEALS;
  const scene = { contest: before, steps: played, texts: played.map((step) => (step.kind === "text" ? stepText(session, before, step) : undefined)), moves: contestMoves(session, before, played) };
  const clip = await contestClip(session, "as apresentações do Contest", (scale) => renderContestRoundOffThread(scene, scale));
  return { clip, head, summary: head + "\n\n" + roundSummary(session, before, played) };
}

async function roundView(session: Session, pause: ContestPause, contest: Contest): Promise<EmeraldView> {
  const over = contest.appeal === CONTEST_APPEALS;
  const { clip, head, summary } = await roundClip(session, pause.before!, pause.played!);
  return {
    // com a animação, o resumo só aparece quando ela acaba
    text: clip ? head : summary,
    ...(clip ? { image: { png: clip.gif, name: "apresentacoes.gif", description: "As apresentações desta rodada" }, still: { png: clip.png, text: summary, delayMs: clip.delayMs } } : {}),
    rows: [row(press(session, over ? "Voltar ao palco" : "Próxima apresentação", ["next"], ButtonStyle.Primary))],
  };
}

/** "Apresentação nº 1! Qual golpe vai ser usado?" */
export const askMove = (session: Stage, contest: Contest, able = true): string => contestText(session.host, able ? "gText_AppealNumWhichMoveWillBePlayed" : "gText_AppealNumButItCantParticipate", { STR_VAR_1: String(contest.appeal + 1) });

/** A tela da escolha do golpe (ou a do palco, quando ele não pode se apresentar ou a tela é de todos). */
export async function choiceImage(session: Stage, contest: Contest, cursor: number, message?: string): Promise<Pick<EmeraldView, "image">> {
  const moves = contest.mons[playerOf(contest) ?? PLAYER]!.moves;
  const { appeal, jam, text } = effectOf(moves[cursor]!);
  const png = await renderContestChoice({
    contest,
    message,
    moves: moves.map((move) => ({ name: moveName(session, move), hint: moveHint(contest, move) })),
    cursor,
    info: { category: contestData().moves[moves[cursor]!]!.category, appeal, jam, text: contestText(session.host, text) },
  }).catch((error: unknown) => {
    session.container.logger?.warn("Falha ao desenhar o Contest", error);
    return undefined;
  });
  return png ? { image: { png, name: "concurso.png", description: "O palco do Concurso" } } : {};
}

const effectOf = (move: string) => contestData().effects[contestData().moves[move]!.effect]!;

/** A tela da escolha, com o menu e o botão que levam os ids de quem a mostra. */
export async function moveChoice(session: Stage, contest: Contest, picked: number, ids: { select: string; use(cursor: number): string }): Promise<EmeraldView> {
  const { host } = session;
  const me = contest.mons[playerOf(contest) ?? PLAYER]!;
  const head = [title(contest), oneLine(askMove(session, contest))];
  const cursor = me.moves[picked] ? picked : 0;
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
    ...(await choiceImage(session, contest, cursor)),
    text: [...head, "", "**" + moveName(session, move) + "** · " + CATEGORY_NAMES[contestData().moves[move]!.category] + " · Apelo " + (heartsOf(appeal) || "0") + (jam ? " · Atrapalha " + heartsOf(-jam) : ""), oneLine(contestText(host, text)), ...(known ? [hint[known]] : [])].join("\n"),
    rows: [row(selectMenu(ids.select, "Escolha o golpe", options, String(cursor))), row(new ButtonBuilder().setCustomId(ids.use(cursor)).setLabel(("Usar " + moveName(session, move)).slice(0, 80)).setStyle(ButtonStyle.Success))],
  };
}

async function chooseView(session: Session, pause: ContestPause, contest: Contest): Promise<EmeraldView> {
  if (canAppeal(contest, PLAYER)) return moveChoice(session, contest, pause.move ?? 0, { select: screenId(session, "sel"), use: (cursor) => screenId(session, "play", contest.appeal, cursor) });
  const ask = askMove(session, contest, false);
  return { text: title(contest) + "\n" + oneLine(ask), ...(await choiceImage(session, contest, 0, ask)), rows: [row(press(session, "Ver as apresentações", ["play"], ButtonStyle.Primary))] };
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

/** ShowContestResults: o GIF das duas avaliações, o que dizer enquanto ele toca e as colocações de depois. */
export async function resultsClip(session: Stage, contest: Contest): Promise<{ clip?: ContestClip | undefined; head: string; summary: string }> {
  const { name, trainer } = contest.mons[winnerOf(contest)]!;
  const say = (label: string) => oneLine(contestText(session.host, label, { STR_VAR_1: trainer, STR_VAR_2: name }));
  const texts = { announcing: say("gText_AnnouncingResults"), preliminary: say("gText_PreliminaryResults"), round2: say("gText_Round2Results"), winner: say("gText_ContestantsMonWon") };
  const clip = await contestClip(session, "o resultado do Contest", (scale) => renderContestResultsOffThread({ contest, texts, seed: random16(cryptoRng) }, scale));
  const places = [0, 1, 2, 3].sort((a, b) => contest.standings![a]! - contest.standings![b]!);
  const summary = [title(contest), texts.winner, "", ...places.map((who, place) => place + 1 + "º " + (isPlayer(contest, who) ? "**" + contest.mons[who]!.name + "**" : contest.mons[who]!.name) + " (" + contest.mons[who]!.trainer + ")")].join("\n");
  return { clip, head: title(contest) + "\n" + texts.announcing, summary };
}

/** Ao sair do resultado, o vencedor ganha o quadro do salão. */
export const contestResultsScreen: EmeraldScreen<"contest-results"> = {
  async view(session) {
    const { clip, head, summary } = await resultsClip(session, session.state.contest!);
    return {
      // com a animação, quem venceu só aparece quando ela acaba
      text: clip ? head : summary,
      ...(clip ? { image: { png: clip.gif, name: "resultado.gif", description: "O resultado do Concurso" }, still: { png: clip.png, text: summary, delayMs: clip.delayMs } } : {}),
      rows: [row(press(session, "Continuar", ["ok"], ButtonStyle.Primary))],
    };
  },
  async act(session, _pause, [verb]) {
    if (verb !== "ok") return;
    if (session.state.contest?.standings) saveContestWinner(session.state, session.state.contest, session.host.rng ?? cryptoRng);
    await resumeScript(session.host);
  },
};

/** showcontestpainting: o quadro na parede, até fechar. */
export const paintingScreen: EmeraldScreen<"painting"> = {
  async view(session, pause) {
    const caption = paintingCaption(session.host, pause);
    const png = await renderPainting({ place: pause.place, winner: pause.winner, caption }).catch((error: unknown) => {
      session.container.logger?.warn("Falha ao desenhar o quadro do Contest", error);
      return undefined;
    });
    return { text: "🖼️ " + oneLine(caption ?? "O quadro que o artista pintou."), ...(png ? { image: { png, name: "quadro.png", description: "O quadro de " + pause.winner.name } } : {}), rows: [row(press(session, "Fechar", ["ok"]))] };
  },
  async act(session, _pause, [verb]) {
    if (verb === "ok") await resumeScript(session.host);
  },
};
