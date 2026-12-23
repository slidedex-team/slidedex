import { towerStreak } from "./frontier.js";
import { getVar, profileOf, setFlag, type PartyMember, type ScriptHost } from "../script.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { otherSeenSpecies, putRecordMixShow, putShow, replaceOldShow, tvOf } from "./tv.js";
import type { ShowKind, ShowOf } from "./tvShows.js";

/** As entrevistas (interview.inc): o repórter pergunta, o jogador combina palavras e o programa vai ao ar (InterviewBefore e InterviewAfter). */

/** TVSHOW_*, só os que têm entrevista. */
const INTERVIEWS: Record<number, ShowKind> = {
  1: "FAN_CLUB_LETTER",
  2: "RECENT_HAPPENINGS",
  3: "PKMN_FAN_CLUB_OPINIONS",
  5: "NAME_RATER_SHOW",
  6: "BRAVO_TRAINER_POKEMON_PROFILE",
  7: "BRAVO_TRAINER_BATTLE_TOWER_PROFILE",
  8: "CONTEST_LIVE_UPDATES",
  9: "3_CHEERS_FOR_POKEBLOCKS",
  11: "FAN_CLUB_SPECIAL",
};
const CONTESTS = ["Coolness", "Beauty", "Cuteness", "Smartness", "Toughness"];

/** GetLeadMonIndex: o primeiro da equipe que não é ovo. */
const leadMon = async (host: ScriptHost): Promise<PartyMember | undefined> => (await host.party()).find((member) => !member.egg);
const nicknameOf = (host: ScriptHost, member: PartyMember): string => member.name ?? host.speciesName(member.dex);

async function interviewBefore(host: ScriptHost): Promise<void> {
  const { state } = host;
  const kind = INTERVIEWS[Number(getVar(state, "VAR_0x8005"))];
  if (!kind) {
    state.vars.VAR_RESULT = 1;
    return;
  }
  if (!replaceOldShow(state, kind)) return;
  delete tvOf(state).words;
  if (kind !== "FAN_CLUB_LETTER" && kind !== "PKMN_FAN_CLUB_OPINIONS") return;
  const lead = await leadMon(host);
  if (!lead) return;
  state.strVars.STR_VAR_1 = host.speciesName(lead.dex);
  if (kind === "PKMN_FAN_CLUB_OPINIONS") state.strVars.STR_VAR_2 = nicknameOf(host, lead);
}

async function interviewAfter(host: ScriptHost): Promise<void> {
  const { state } = host;
  const tv = tvOf(state);
  const kind = INTERVIEWS[Number(getVar(state, "VAR_0x8005"))];
  const words = tv.words ?? [];
  delete tv.words;
  if (tv.slot === undefined || tv.shows[tv.slot]) return;
  const lead = await leadMon(host);
  switch (kind) {
    case "FAN_CLUB_LETTER":
      return putShow(host, tv.slot, kind, { species: lead?.dex ?? 0, words }, true);
    case "RECENT_HAPPENINGS":
      return putShow(host, tv.slot, kind, { words }, true);
    case "PKMN_FAN_CLUB_OPINIONS":
      if (lead) putShow(host, tv.slot, kind, { species: lead.dex, nickname: nicknameOf(host, lead), question: Number(getVar(state, "VAR_0x8007")) || 0, friendship: (lead.friendship ?? 0) >> 4, words }, true);
      return;
    case "BRAVO_TRAINER_POKEMON_PROFILE":
    case "CONTEST_LIVE_UPDATES":
      if (tv.draft?.kind !== kind) return;
      putShow(host, tv.slot, kind, { ...tv.draft.data, ...(kind === "CONTEST_LIVE_UPDATES" ? {} : { words }) } as never, true);
      delete tv.draft;
      return;
    case "BRAVO_TRAINER_BATTLE_TOWER_PROFILE":
      if (tv.tower) putShow(host, tv.slot, kind, { ...tv.tower, fights: towerStreak(state, tv.tower.openLevel), response: Number(getVar(state, "VAR_0x8004")) || 0, words }, true);
      return;
  }
}

/** O que a Battle Tower guarda para o repórter (towerInterview), quando o desafio acaba. */
export type TowerInterview = Pick<ShowOf<"BRAVO_TRAINER_BATTLE_TOWER_PROFILE">, "species" | "opponent" | "defeatedSpecies" | "won" | "openLevel">;

export function noteTowerInterview(host: Pick<ScriptHost, "state">, interview: TowerInterview): void {
  tvOf(host.state).tower = interview;
}

/** PutNameRaterShowOnTheAir */
async function nameRaterShow(host: ScriptHost, member: PartyMember): Promise<void> {
  const { state } = host;
  if (!replaceOldShow(state, "NAME_RATER_SHOW")) return;
  const nickname = nicknameOf(host, member);
  if (host.playerName.length <= 1 || nickname.length <= 1) return;
  const random = random16(host) % 3;
  // random2 (Random() % 2) o programa não usa
  random16(host);
  const randomSpecies = otherSeenSpecies(host, (await host.seenSpecies?.()) ?? new Set(), member.dex);
  putShow(host, tvOf(state).slot!, "NAME_RATER_SHOW", { species: member.dex, nickname, random, randomSpecies }, true);
}

export const INTERVIEW_PART: EmeraldPart = {
  async special({ host, state }, name, result) {
    const tv = tvOf(state);
    switch (name) {
      case "InterviewBefore":
        await interviewBefore(host);
        return "next";
      case "InterviewAfter":
        await interviewAfter(host);
        return "next";
      case "IsLeadMonNicknamedOrNotEnglish": {
        const lead = await leadMon(host);
        result(lead && nicknameOf(host, lead).toUpperCase() !== host.speciesName(lead.dex).toUpperCase() ? 1 : 0);
        return "next";
      }
      case "TryPutNameRaterShowOnTheAir": {
        const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
        const renamed = member !== undefined && nicknameOf(host, member) !== state.strVars.STR_VAR_3;
        if (renamed) await nameRaterShow(host, member);
        result(renamed ? 1 : 0);
        return "next";
      }
      case "MonOTNameNotPlayer": {
        const member = (await host.party())[Number(getVar(state, "VAR_0x8004"))];
        result(member?.traded ? 1 : 0);
        return "next";
      }
      case "ShouldHideFanClubInterviewer":
        // sem uma batalha contra outro jogador não há de quem falar (linkBattleRecords)
        result(replaceOldShow(state, "FAN_CLUB_SPECIAL") && state.linkRecords?.length ? 0 : 1);
        return "next";
      case "PutFanClubSpecialOnTheAir": {
        const slot = Number(getVar(state, "VAR_0x8006"));
        putShow(host, slot, "FAN_CLUB_SPECIAL", { idol: state.strVars.STR_VAR_1 ?? "", score: (Number(getVar(state, "VAR_0x8005")) || 0) * 10, words: tv.words ?? [] }, true);
        delete tv.words;
        return "next";
      }
      case "TryPutTrainerFanClubOnAir":
        putRecordMixShow(host, "TRAINER_FAN_CLUB", () => ({ words: profileOf(state).slice(0, 2) }));
        return "next";
      case "SetContestCategoryStringVarForInterview": {
        const category = tv.draft?.kind === "BRAVO_TRAINER_POKEMON_PROFILE" ? Number(tv.draft.data.category) : 0;
        state.strVars.STR_VAR_2 = host.world.texts["gText_" + CONTESTS[category] + "Contest"] ?? "";
        return "next";
      }
      case "HideBattleTowerReporter":
        state.vars.VAR_BRAVO_TRAINER_BATTLE_TOWER_ON = 0;
        setFlag(state, "FLAG_HIDE_BATTLE_TOWER_REPORTER");
        return "next";
      default:
        return undefined;
    }
  },
};
