import { getVar, setFlag, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";

/** O Trainer Fan Club de Lilycove (field_specials.c): oito fãs que escolhem entre o jogador e outro treinador. */

/** Um adversário de batalhas contra outros jogadores (linkBattleRecords: os 5 com mais batalhas). */
export interface LinkRecord {
  trainerId: number;
  name: string;
  wins: number;
  losses: number;
  draws: number;
}

const LINK_RECORDS = 5;
const LINK_RECORD_MAX = 9999;
const total = (record: LinkRecord) => record.wins + record.losses + record.draws;

/** UpdateLinkBattleRecords */
export function noteLinkBattle(state: CampaignState, opponent: { trainerId: number; name: string }, outcome: "win" | "loss" | "draw"): void {
  const records = [...(state.linkRecords ?? [])].sort((a, b) => total(b) - total(a));
  let record = records.find((entry) => entry.trainerId === opponent.trainerId && entry.name === opponent.name);
  if (!record) {
    record = { ...opponent, wins: 0, losses: 0, draws: 0 };
    records[Math.min(records.length, LINK_RECORDS - 1)] = record;
  }
  const key = ({ win: "wins", loss: "losses", draw: "draws" } as const)[outcome];
  record[key] = Math.min(LINK_RECORD_MAX, record[key] + 1);
  state.linkRecords = records.sort((a, b) => total(b) - total(a));
}

const COUNTER = "VAR_FANCLUB_FAN_COUNTER";
const TIMER = "VAR_FANCLUB_LOSE_FAN_TIMER";
const STATE = "VAR_LILYCOVE_FAN_CLUB_STATE";
/** FANCLUB_GOT_FIRST_FANS, e os fãs (FANCLUB_MEMBER1 a 8) nos bits 8 a 15. */
const FIRST_FANS = 1 << 7;
const MEMBERS = 8;
const GAIN_ORDER = [0, 1, 2, 3, 4, 5, 6, 7];
const LOSE_ORDER = [0, 5, 6, 3, 2, 4, 7, 1];
/** FANCOUNTER_DEFEATED_DRAKE, _BATTLED_AT_BASE, _FINISHED_CONTEST e _USED_BATTLE_TOWER */
const STEPS = [2, 1, 2, 1];

const read = (state: CampaignState, name: string) => Number(getVar(state, name)) || 0;
const bit = (member: number) => 1 << (8 + member);
const isFan = (state: CampaignState, member: number) => (read(state, COUNTER) & bit(member)) !== 0;
const fans = (state: CampaignState) => GAIN_ORDER.filter((member) => isFan(state, member)).length;
const flip = (state: CampaignState, member: number) => {
  state.vars[COUNTER] = read(state, COUNTER) ^ bit(member);
};
type Host = Pick<ScriptHost, "state" | "rng" | "playHours">;
const hours = async (host: Host) => Math.min(999, Math.floor((await host.playHours?.()) ?? 0));

/** PlayerGainRandomTrainerFan e PlayerLoseRandomTrainerFan: cada um na ordem tem 50%; sem ninguém, fica o último. */
function change(host: Host, order: readonly number[], fan: boolean): void {
  const { state } = host;
  let last = order[0]!;
  for (const member of order) {
    if (isFan(state, member) === fan) continue;
    last = member;
    if (random16(host) & 1) break;
  }
  if (isFan(state, last) !== fan) flip(state, last);
}
const gainFan = (host: Host) => change(host, GAIN_ORDER, true);
const loseFan = (host: Host) => {
  if (fans(host.state) !== 1) change(host, LOSE_ORDER, false);
};

/** TryLoseFansFromPlayTime: com 5 fãs ou mais, um a menos a cada 12 horas de jogo. */
async function loseFansFromPlayTime(host: Host): Promise<void> {
  const { state } = host;
  const now = await hours(host);
  if (now >= 999) return;
  for (let lost = 0; ; lost++) {
    if (fans(state) < 5) {
      state.vars[TIMER] = now;
      return;
    }
    if (lost === MEMBERS || now - read(state, TIMER) < 12) return;
    loseFan(host);
    state.vars[TIMER] = read(state, TIMER) + 12;
  }
}

/** UpdateTrainerFanClubGameClear */
async function firstFans(host: ScriptHost): Promise<void> {
  const { state } = host;
  if (read(state, COUNTER) & FIRST_FANS) return;
  state.vars[COUNTER] = read(state, COUNTER) | FIRST_FANS | bit(5) | bit(0) | bit(2);
  state.vars[TIMER] = await hours(host);
  for (const flag of ["FANCLUB_OLD_LADY", "FANCLUB_BOY", "FANCLUB_LITTLE_BOY", "FANCLUB_LADY", "LILYCOVE_FAN_CLUB_INTERVIEWER"]) setFlag(state, "FLAG_HIDE_" + flag, false);
  state.vars[STATE] = 1;
}

/** TryGainNewFanFromCounter: 20 pontos (Drake, batalhas na base, concursos, Battle Tower) trazem um fã a quem tem menos de 3. */
export function countForFans(host: ScriptHost, reason: number): number {
  const { state } = host;
  const counter = () => read(state, COUNTER) & 0x7f;
  if (read(state, STATE) === 2) {
    let next = counter() + STEPS[reason & 3]!;
    if (next > 19) {
      next = 20;
      if (fans(state) < 3) {
        gainFan(host);
        next = 0;
      }
    }
    state.vars[COUNTER] = (read(state, COUNTER) & ~0x7f) | next;
  }
  return counter();
}

/** UpdateTrainerFansAfterLinkBattle: ganhar de outro jogador traz um fã; perder ou empatar leva um. */
export async function fansAfterLinkBattle(host: Host, won: boolean): Promise<void> {
  const { state } = host;
  if (read(state, STATE) !== 2) return;
  if (read(state, COUNTER) & FIRST_FANS) {
    await loseFansFromPlayTime(host);
    state.vars[TIMER] = await hours(host);
  }
  if (won) gainFan(host);
  else loseFan(host);
}

/** BufferFanClubTrainerName: o adversário das batalhas contra outros jogadores ou, sem ele, um treinador de Hoenn. */
const IDOLS: Record<number, [record: number, name: string]> = { 2: [0, "Winona"], 3: [0, "Steven"], 4: [1, "Wallace"], 5: [0, "Phoebe"], 6: [1, "Glacia"] };

export const FAN_CLUB_PART: EmeraldPart = {
  async special({ host, state }, name, result) {
    const member = read(state, "VAR_0x8004") & 7;
    switch (name) {
      case "UpdateTrainerFanClubGameClear":
        await firstFans(host);
        return "next";
      case "Script_TryGainNewFanFromCounter":
        result(countForFans(host, read(state, "VAR_0x8004")));
        return "next";
      case "TryLoseFansFromPlayTime":
        await loseFansFromPlayTime(host);
        return "next";
      case "GetNumFansOfPlayerInTrainerFanClub":
        result(fans(state));
        return "next";
      case "IsFanClubMemberFanOfPlayer":
        result(isFan(state, member) ? 1 : 0);
        return "next";
      case "BufferFanClubTrainerName": {
        const [record, idol] = IDOLS[member] ?? [0, "Wallace"];
        state.strVars.STR_VAR_1 = state.linkRecords?.[record]?.name ?? idol;
        return "next";
      }
      default:
        return undefined;
    }
  },
};
