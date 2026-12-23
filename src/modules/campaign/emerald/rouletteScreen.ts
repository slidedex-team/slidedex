import { ButtonStyle } from "discord.js";
import { renderRouletteOffThread } from "../../battle-anim/pool.js";
import { gifEnding, playbackStartDelay } from "../../battle/turnAnimation.js";
import { renderRouletteBoard } from "../../hoenn-render/roulette.js";
import { SPECIAL_RATE, type RouletteBoard } from "../../hoenn-scenes/roulette.js";
import { row, selectMenu } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { scriptText, type ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import { coinsOf, minBetOf, multiplierOf, openBets, placeBet, type RoulettePause } from "./roulette.js";
import { press, screenId, type EmeraldScreen, type EmeraldView } from "./screen.js";
import { stopGambling } from "./tvEvents.js";

const POKES = ["", "Wynaut", "Azurill", "Skitty", "Makuhita"];
const COLORS = ["", "laranja", "verde", "roxa"];
const COLUMNS = 5;
/** O Discord recusa arquivos maiores que isto (com folga). */
const MAX_GIF_BYTES = 9_000_000;

const betName = (bet: number): string => {
  const poke = POKES[bet % COLUMNS]!;
  const color = COLORS[Math.floor(bet / COLUMNS)]!;
  return poke && color ? poke + " " + color : poke ? "Coluna " + poke : "Linha " + color;
};
const say = (host: ScriptHost, name: string, value?: number): string => scriptText(host, "Roulette_Text_" + name).replace("{STR_VAR_1}", String(value ?? "")).replace(/\\[nlp]/g, "\n");
const line = (text: string): string => text.replace(/\n/g, " ");
const fichas = (count: number): string => count + (count === 1 ? " ficha" : " fichas");

/** A janela tem duas linhas: da mensagem mais longa vai só a primeira. */
const fits = (text: string): string => (text.split("\n").length > 2 ? text.split("\n")[0]! : text);

/** Todas as mensagens que a bola pode mostrar, para a tela desenhar. */
function messages(host: ScriptHost, payout = 0): Record<string, string> {
  const names = ["Jackpot", "ItsAHit", "NothingDoing", "BoardWillBeCleared", "NoCoinsLeft", "CoinCaseIsFull", "KeepPlaying", "ControlsInstruction"];
  return { ...Object.fromEntries(names.map((name) => ["Roulette_Text_" + name, fits(say(host, name))])), Roulette_Text_YouveWonXCoins: say(host, "YouveWonXCoins", payout) };
}

const count = (board: RouletteBoard): number => (board.balls ?? 0) + board.spins.length;

function outcome(host: ScriptHost, { last }: RoulettePause): string[] {
  const { board, result } = last!;
  const { bet } = board.spins.at(-1)!;
  const won = result.payout === 12 * minBetOf(board.table) ? "Jackpot" : "ItsAHit";
  return [
    "A bola parou em **" + betName(result.square) + "** (você apostou em " + betName(bet) + ").",
    result.won ? "🎉 " + say(host, won) + " " + line(say(host, "YouveWonXCoins", result.payout)) : say(host, "NothingDoing"),
    ...(result.over ? [line(say(host, "NoCoinsLeft"))] : result.cleared ? [line(say(host, "BoardWillBeCleared"))] : []),
    ...(!result.over && result.coins >= 9999 ? [line(say(host, "CoinCaseIsFull"))] : []),
  ];
}

async function draw<T>(session: Session, render: () => Promise<T>): Promise<T | undefined> {
  return render().catch((error: unknown) => {
    session.container.logger?.warn("Falha ao desenhar a Roulette", error);
    return undefined;
  });
}

export const rouletteScreen: EmeraldScreen<"roulette"> = {
  async view(session, pause): Promise<EmeraldView> {
    const { host, state } = session;
    const { board, last, hits } = pause;
    const over = last?.result.over === true;
    const min = minBetOf(board.table);
    const wallet = "🪙 **" + fichas(coinsOf(state)) + "** · Aposta desta mesa: **" + fichas(min) + "**";
    const intro = [...(board.table & SPECIAL_RATE && board.table & 1 ? [say(host, "SpecialRateTable")] : []), line(say(host, "PlayMinimumWagerIsX", min))];
    const text = [...(last ? outcome(host, pause) : intro), "", wallet].join("\n");
    const bets = openBets(hits).map((bet) => ({ label: betName(bet), value: String(bet), description: "Paga " + fichas(multiplierOf(hits, bet) * min) }));
    const rows = [...(over ? [] : [row(selectMenu(screenId(session, "bet", count(board)), "Aposte " + fichas(min) + " em…", bets))]), row(press(session, "Sair da mesa", ["quit"], ButtonStyle.Danger))];
    const description = "A mesa da Roulette";
    const texts = messages(host, last?.result.payout);
    const table = over ? undefined : await draw(session, () => renderRouletteBoard({ board, texts }));
    const gif = last && (await draw(session, async () => {
      const large = await renderRouletteOffThread({ board: last.board, texts }, 2);
      return large.length > MAX_GIF_BYTES ? renderRouletteOffThread({ board: last.board, texts }, 1) : large;
    }));
    const ending = gif && (await draw(session, () => gifEnding(gif)));
    if (!gif || !ending) return { text, ...(table ? { image: { png: table, name: "roulette.png", description } } : {}), rows };
    return {
      text: "A bola está rolando! Você apostou em **" + betName(last.board.spins.at(-1)!.bet) + "**.",
      image: { png: gif, name: "roulette.gif", description },
      still: { png: table ?? ending.png, text, delayMs: ending.durationMs + playbackStartDelay(gif.length) },
      rows,
    };
  },
  async act(session, pause, [verb, balls], [picked]) {
    const { host, state } = session;
    if (verb === "bet") {
      const bet = Number(picked);
      // clique repetido numa tela que já passou
      if (Number(balls) !== count(pause.board) || pause.last?.result.over || !multiplierOf(pause.hits, bet)) return;
      try {
        await placeBet(host, pause, bet);
      } catch (error) {
        session.container.logger?.warn("A Roulette não rodou", error);
        return { notice: "A Roulette está fora do ar. Nenhuma ficha foi gasta." };
      }
      return;
    }
    if (verb !== "quit") return;
    const coins = coinsOf(state);
    state.vars.VAR_0x8004 = coins < minBetOf(pause.board.table) ? 1 : 0;
    stopGambling(host, coins);
    state.frames = [];
    await resumeScript(host);
  },
};
