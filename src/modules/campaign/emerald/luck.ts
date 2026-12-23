import { getVar, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";

/** Os dois números que mudam todo dia: o da Mirage Island (time_events.c) e o da loteria de Lilycove (lottery_corner.c). */

type Host = Pick<ScriptHost, "state" | "rng">;

/** ISO_RANDOMIZE2 */
const next = (value: number): number => (Math.imul(1103515245, value) + 12345) >>> 0;
const pass = (value: number, days: number): number => {
  for (let day = 0; day < days; day++) value = next(value);
  return value >>> 0;
};
const read = (state: CampaignState, name: string) => Number(getVar(state, name)) || 0;

/** UpdateMirageRnd */
export function updateMirage({ state }: Host, days: number): void {
  const value = pass(((read(state, "VAR_MIRAGE_RND_H") << 16) | read(state, "VAR_MIRAGE_RND_L")) >>> 0, days);
  state.vars.VAR_MIRAGE_RND_H = value >>> 16;
  state.vars.VAR_MIRAGE_RND_L = value & 0xffff;
}

/** SetRandomLotteryNumber; o bilhete só usa os 16 bits de baixo. */
export function newLotteryNumber(host: Host, days: number): void {
  const value = pass(random16(host), days);
  host.state.vars.VAR_POKELOT_RND1 = value & 0xffff;
  host.state.vars.VAR_POKELOT_RND2 = value >>> 16;
}

const PRIZES = ["ITEM_PP_UP", "ITEM_EXP_SHARE", "ITEM_MAX_REVIVE", "ITEM_MASTER_BALL"];

/** GetMatchingDigits: quantos dos 5 algarismos são iguais, do último para o primeiro. */
export function matchingDigits(ticket: number, otId: number): number {
  let digits = 0;
  for (let id = otId & 0xffff; digits < 5 && ticket % 10 === id % 10; digits++) {
    ticket = Math.floor(ticket / 10);
    id = Math.floor(id / 10);
  }
  return digits;
}

/** PickLotteryCornerTicket: o Pokémon da equipe ou do PC com mais algarismos do OT ID iguais (dois ou mais). */
async function pickTicket(host: ScriptHost): Promise<void> {
  const { state } = host;
  const ticket = read(state, "VAR_RESULT");
  let prize = 0;
  let winner: { name: string; boxed: boolean } | undefined;
  for (const entry of (await host.lotteryEntries?.()) ?? []) {
    const digits = matchingDigits(ticket, entry.otId);
    if (digits <= prize || digits < 2) continue;
    prize = digits - 1;
    winner = entry;
  }
  state.vars.VAR_0x8004 = prize;
  if (!winner) return;
  state.vars.VAR_0x8005 = PRIZES[prize - 1]!;
  state.vars.VAR_0x8006 = winner.boxed ? 1 : 0;
  state.strVars.STR_VAR_1 = winner.name;
}

export const LUCK_PART: EmeraldPart = {
  async special({ host, state }, name, result) {
    switch (name) {
      case "IsMirageIslandPresent": {
        const today = read(state, "VAR_MIRAGE_RND_H");
        result((await host.party()).some((member) => ((member.personality ?? -1) & 0xffff) === today && member.personality !== undefined) ? 1 : 0);
        return "next";
      }
      case "RetrieveLotteryNumber":
        // ResetLotteryCorner, do jogo novo
        if (state.vars.VAR_POKELOT_RND1 === undefined) newLotteryNumber(host, 0);
        state.vars.VAR_RESULT = read(state, "VAR_POKELOT_RND1");
        return "next";
      case "BufferLottoTicketNumber":
        state.strVars.STR_VAR_1 = String(read(state, "VAR_RESULT")).padStart(5, "0");
        return "next";
      case "PickLotteryCornerTicket":
        await pickTicket(host);
        return "next";
      // a tela do computador só pisca
      case "DoLotteryCornerComputerEffect":
      case "EndLotteryCornerComputerEffect":
        return "next";
      default:
        return undefined;
    }
  },
};
