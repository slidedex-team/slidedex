import { MAX_BET, newSlots, SlotsSymbol, startRound, stopReel, type SlotsResult } from "../../hoenn-scenes/slots.js";
import { getVar, pauseScript, scriptValue, type ScriptHost } from "../script.js";
import type { ScriptPause } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { coinsOf } from "./roulette.js";
import { trendsOf } from "./trend.js";
import { pokeNewsActive } from "./tv.js";
import { countGamble } from "./tvEvents.js";

/** src/slot_machine.c no save: qual máquina é, as fichas e os apertos. Os rolos e os prêmios são do próprio jogo (hoenn-scenes/slots.ts). */

export type SlotsPause = Extract<ScriptPause, { kind: "mauville-slots" }>;

const POKENEWS_GAME_CORNER = 2;
/** GetSlotMachineId: a sorte de cada uma das 12 máquinas muda com a frase da moda de Dewford. */
const MACHINE_SEEDS = [12, 2, 4, 5, 1, 8, 7, 11, 3, 10, 9, 6];
const MACHINES = [0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5];
const SERVICE_DAY_MACHINES = [3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5];

export function slotMachineId(host: ScriptHost, seat: number): number {
  const trend = trendsOf(host)[0]!;
  const ids = pokeNewsActive(host, POKENEWS_GAME_CORNER) ? SERVICE_DAY_MACHINES : MACHINES;
  return ids[(trend.trendiness + trend.rand + (MACHINE_SEEDS[seat] ?? 0)) % ids.length]!;
}

/** A mira do Reel Time, quando o rolo para onde o jogador aperta: até 0,2 s antes ou depois da hora certa. */
const AIM_ERROR = 12;
export const AIMS = { red: SlotsSymbol.RedSeven, blue: SlotsSymbol.BlueSeven } as const;
export type Aim = keyof typeof AIMS;

/** SlotTask_HandleBetInput: ▼ põe uma ficha e R completa as três, se houver. */
export function betCoins(host: ScriptHost, pause: SlotsPause, count: number): boolean {
  const coins = coinsOf(host.state);
  if (pause.round || count < 1 || pause.bet + count > MAX_BET || coins < count) return false;
  pause.bet += count;
  host.state.vars.SLIDEDEX_COINS = coins - count;
  delete pause.last;
  return true;
}

export async function spinReels(host: ScriptHost, pause: SlotsPause): Promise<void> {
  if (pause.round || !pause.bet) return;
  Object.assign(pause, await startRound(pause.slots, pause.bet, random16(host)));
  delete pause.last;
  countGamble(host.state, "slots");
}

/** Aperta o botão do rolo da vez; no Reel Time dá para mirar num 7. */
export async function pressStop(host: ScriptHost, pause: SlotsPause, aim?: Aim): Promise<SlotsResult | undefined> {
  if (!pause.round) return undefined;
  const { round, moment, result } = await stopReel(pause.round, (game) => {
    const { turn } = game;
    if (!aim || !game.reelTime) return random16(host) % turn;
    const wait = game.untilSymbol(AIMS[aim]) + (random16(host) % (2 * AIM_ERROR + 1)) - AIM_ERROR;
    return wait < 0 ? wait + turn : wait;
  });
  delete pause.last;
  if (result) pause.last = { round, result };
  if (!result || result.replay) {
    Object.assign(pause, { round, moment });
    if (result) countGamble(host.state, "slots");
  } else {
    delete pause.round;
    delete pause.moment;
    pause.slots = result.state;
    pause.bet = 0;
  }
  if (result) host.state.vars.SLIDEDEX_COINS = result.state.coins;
  return result;
}

export const slotsPart: EmeraldPart = {
  async command({ host, state, run }, op, args) {
    if (op !== "playslotmachine") return undefined;
    const machine = Number(scriptValue(host, args[0])) || 0;
    return pauseScript(host, run, { kind: "mauville-slots", slots: newSlots(machine, coinsOf(state), (random16(host) & 1) === 1), bet: 0 });
  },
  async special({ host, state }, name, result) {
    if (name !== "GetSlotMachineId") return undefined;
    result(slotMachineId(host, Number(getVar(state, "VAR_0x8004")) || 0));
    return "next";
  },
};
