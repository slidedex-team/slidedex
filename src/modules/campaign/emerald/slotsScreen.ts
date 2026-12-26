import { ButtonStyle } from "discord.js";
import { editionOf } from "../../../domain/games.js";
import { renderSlotsOffThread } from "../../battle-anim/pool.js";
import { gifEnding, playbackStartDelay } from "../../battle/turnAnimation.js";
import { renderSlotsStill } from "../../hoenn-render/slots.js";
import { linesOf, MAX_BET, SlotsMatch, type SlotsResult } from "../../hoenn-scenes/slots.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { scriptText, type ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import { coinsOf } from "./roulette.js";
import { press, type EmeraldScreen, type EmeraldView } from "./screen.js";
import { betCoins, pressStop, spinReels, type SlotsPause } from "./slots.js";
import { stopGambling } from "./tvEvents.js";

const LINE_NAMES = ["Linha do meio", "Linha de cima", "Linha de baixo", "Diagonal ↘", "Diagonal ↗"];
const MATCH_NAMES: Record<SlotsMatch, string> = {
  [SlotsMatch.Cherry]: "Cereja", [SlotsMatch.SideCherry]: "Cereja", [SlotsMatch.Replay]: "Replay", [SlotsMatch.Lotad]: "3× Lotad", [SlotsMatch.Azurill]: "3× Azurill",
  [SlotsMatch.Power]: "3× raio", [SlotsMatch.MixedSeven]: "7 7 7 de duas cores", [SlotsMatch.RedSeven]: "7 7 7 vermelho", [SlotsMatch.BlueSeven]: "7 7 7 azul", [SlotsMatch.None]: "",
};
const PRIZES = "7 7 7 da mesma cor = 300 · 7 7 7 de duas cores = 90 · Azurill ×3 = 12 · Lotad ×3 = 6 · Raio ×3 = 3 e um raio no medidor · Replay ×3 = gira de novo de graça · Cereja no 1º rolo = 2 no meio, 4 em cima ou embaixo. 1 ficha joga a linha do meio, 2 fichas as 3 linhas, 3 fichas as diagonais também. Quanto mais raios no medidor, mais rodadas o Reel Time pode dar.";
/** O Discord recusa arquivos maiores que isto (com folga). */
const MAX_GIF_BYTES = 9_000_000;

const say = (host: ScriptHost, name: string): string => scriptText(host, "gText_" + name).replace(/\\[nlp]/g, "\n");
const line = (text: string): string => text.replace(/\n/g, " ");
const rounds = (count: number): string => count + (count === 1 ? " rodada" : " rodadas");

function outcome({ lines, payout, replay }: SlotsResult): string {
  if (!lines.length) return "Que pena! Nenhuma linha premiada.";
  const big = lines.some(({ match }) => match === SlotsMatch.RedSeven || match === SlotsMatch.BlueSeven);
  const won = lines.map(({ line: at, match }) => LINE_NAMES[at] + ": " + MATCH_NAMES[match]).join(" · ");
  return (big ? "🎰 **JACKPOT!** " : "🎉 ") + won + (payout ? " → **+" + payout + " fichas**" : "") + (replay ? "\nOs rolos giram de novo sem gastar fichas." : "");
}

async function draw<T>(session: Session, render: () => Promise<T>): Promise<T | undefined> {
  return render().catch((error: unknown) => {
    session.container.logger?.warn("Falha ao desenhar as slots de Mauville", error);
    return undefined;
  });
}

const description = "Slot machine";

/** O que toca uma vez (a jogada, ou o sorteio do Reel Time) e a tela que fica depois. */
async function clip(session: Session, round: NonNullable<SlotsPause["round"]>, during: string, after: { png?: Buffer; name: string; text: string }, rows: EmeraldView["rows"]): Promise<EmeraldView> {
  const gif = await draw(session, async () => {
    const shot = { edition: editionOf(session.state), round, mode: "play" } as const;
    const large = await renderSlotsOffThread(shot, 2);
    return large.length > MAX_GIF_BYTES ? renderSlotsOffThread(shot, 1) : large;
  });
  const ending = gif && (await draw(session, () => gifEnding(gif)));
  if (!gif || !ending) return { text: after.text, ...(after.png ? { image: { png: after.png, name: after.name, description } } : {}), rows };
  return {
    text: during,
    image: { png: gif, name: "slots.gif", description },
    still: { png: after.png ?? ending.png, name: after.png ? after.name : "slots.png", text: after.text, delayMs: ending.durationMs + playbackStartDelay(gif.length) },
    rows,
  };
}

export const slotsScreen: EmeraldScreen<"mauville-slots"> = {
  async view(session, pause): Promise<EmeraldView> {
    const { host, state } = session;
    const { round, moment, last, slots, bet } = pause;
    const edition = editionOf(state);
    const coins = coinsOf(state);
    const wallet = "🪙 **" + coins + "** fichas";
    if (round) {
      const id = round.stops.length;
      const reel = id % 3;
      const left = moment!.spinsLeft;
      const text = [
        ...(last ? [outcome(last.result)] : []),
        ...(left ? ["**Reel Time!** " + rounds(left) + (left === 1 ? " restante" : " restantes") + ". O rolo para bem onde você apertar."] : []),
        "Os rolos estão girando! Pare o " + (reel + 1) + "º rolo.",
        wallet,
      ].join("\n");
      const aims = left ? [press(session, "Mirar no 7 vermelho", ["stop", id, "red"], ButtonStyle.Primary), press(session, "Mirar no 7 azul", ["stop", id, "blue"], ButtonStyle.Primary)] : [];
      const rows = [row(...aims, press(session, "Parar", ["stop", id], left ? ButtonStyle.Secondary : ButtonStyle.Primary))];
      const loop = await draw(session, () => renderSlotsOffThread({ edition, round, mode: "loop" }, 2));
      const after = { ...(loop ? { png: loop } : {}), name: "rolos.gif", text };
      if (reel === 0 && (last || moment!.lottery)) return clip(session, round, last ? outcome(last.result) : "É a hora do **Reel Time**! O Pikachu está sorteando as rodadas…", after, rows);
      return { text, ...(loop ? { image: { png: loop, name: after.name, description } } : {}), rows };
    }
    const over = !coins && !bet;
    const text = [
      ...(last ? [outcome(last.result)] : []),
      ...(slots.spinsLeft ? ["**Reel Time!** " + rounds(slots.spinsLeft) + " pela frente."] : []),
      ...(over ? [line(say(host, "YouveRunOutOfCoins"))] : [wallet + " · Aposta: **" + bet + "**/" + MAX_BET + (bet ? " · Linhas: " + linesOf(bet) : "") + " · Raios: **" + slots.bolts + "**/16"]),
      ...(!over && slots.coins >= 9999 ? [line(say(host, "YouveGot9999Coins"))] : []),
      ...(pause.help ? ["-# " + PRIZES] : []),
    ].join("\n");
    const rest = MAX_BET - bet;
    const betting = [press(session, "Apostar 1", ["bet", 1, bet], ButtonStyle.Secondary, coins < 1), press(session, "Apostar " + rest + " (máx.)", ["bet", rest, bet, "max"], ButtonStyle.Success, coins < rest), press(session, "Girar", ["spin"], ButtonStyle.Primary, !bet)];
    const rows = [...(over ? [] : [row(...betting)]), row(...(over ? [] : [press(session, pause.help ? "Fechar ajuda" : "Ajuda", ["help"])]), press(session, "Sair", ["quit"], ButtonStyle.Danger))];
    const png = await draw(session, () => renderSlotsStill({ edition, state: slots, bet, message: say(host, "YouveRunOutOfCoins"), ...(pause.help ? { help: say(host, "ReelTimeHelp") } : {}) }));
    const after = { ...(png ? { png } : {}), name: "slots.png", text };
    if (last) return clip(session, last.round, "O último rolo está parando…", after, rows);
    return { text, ...(png ? { image: { png, name: after.name, description } } : {}), rows };
  },
  async act(session, pause, [verb, at, how]) {
    const { host, state } = session;
    try {
      if (verb === "bet") {
        // clique repetido numa tela que já passou
        if (Number(how) !== pause.bet || !betCoins(host, pause, Number(at))) return;
        delete pause.help;
        if (pause.bet === MAX_BET) await spinReels(host, pause);
      } else if (verb === "spin") {
        delete pause.help;
        await spinReels(host, pause);
      } else if (verb === "stop" && Number(at) === pause.round?.stops.length) await pressStop(host, pause, how === "red" || how === "blue" ? how : undefined);
    } catch (error) {
      session.container.logger?.warn("As slots de Mauville não rodaram", error);
      return { notice: "As slots estão fora do ar. Ao sair, a aposta volta para o Coin Case." };
    }
    if (verb === "help" && !pause.round) {
      if (pause.help) delete pause.help;
      else pause.help = true;
      delete pause.last;
    }
    if (verb !== "quit" || pause.round) return;
    // SlotTask_HandleQuitInput: a aposta que não girou volta
    const coins = coinsOf(state) + pause.bet;
    state.vars.SLIDEDEX_COINS = coins;
    stopGambling(host, coins);
    state.frames = [];
    await resumeScript(host);
  },
};
