import { STAT_KEYS, type StatKey } from "../../../domain/stats.js";
import { getVar, pauseScript, pushScriptText, scriptText, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { FACILITIES, frontierState, streakKey } from "./frontier.js";
import { hoennScrollMenu } from "./menus.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";

/** O que existe em volta dos prédios do Battle Frontier: a troca de Battle Points, os tutores, os Lounges e o Ranking Hall. */

const MAX_POINTS = 9999;
const read = (state: CampaignState, name: string): number => Number(getVar(state, name)) || 0;

/** sBattleFrontier_TutorMoves1 e 2 */
const TUTORS = [
  ["SOFTBOILED", "SEISMIC_TOSS", "DREAM_EATER", "MEGA_PUNCH", "MEGA_KICK", "BODY_SLAM", "ROCK_SLIDE", "COUNTER", "THUNDER_WAVE", "SWORDS_DANCE"],
  ["DEFENSE_CURL", "SNORE", "MUD_SLAP", "SWIFT", "ICY_WIND", "ENDURE", "PSYCH_UP", "ICE_PUNCH", "THUNDER_PUNCH", "FIRE_PUNCH"],
];

const SHOP = "BattleFrontier_ExchangeServiceCorner_Text_";
/** sFrontierExchangeCorner_*Descriptions, pelo SCROLL_MULTI_BF_EXCHANGE_CORNER_*. */
const DESCRIPTIONS: Record<number, string[]> = {
  3: ["KissPoster", "KissCushion", "SmoochumDoll", "TogepiDoll", "MeowthDoll", "ClefairyDoll", "DittoDoll", "CyndaquilDoll", "ChikoritaDoll", "TotodileDoll"],
  4: ["LargeDoll", "LargeDoll", "LargeDoll", "LargeDoll", "LargeDoll"],
  5: ["Protein", "Calcium", "Iron", "Zinc", "Carbos", "HPUp"],
  6: ["Leftovers", "WhiteHerb", "QuickClaw", "MentalHerb", "Brightpowder", "ChoiceBand", "KingsRock", "FocusBand", "ScopeLens"],
};
const TUTOR_MENUS: Record<number, number> = { 9: 0, 10: 1 };

const GAMBLER = ["BattleTowerSingle", "BattleTowerDouble", "BattleTowerMulti", "BattleDomeSingle", "BattleDomeDouble", "BattleFactorySingle", "BattleFactoryDouble", "BattlePalaceSingle", "BattlePalaceDouble", "BattleArena", "BattlePike", "BattlePyramid"];

/** sFrontierManiacMessages e sFrontierManiacStreakThresholds: [prédio, modo, falas, limites]. */
const brain = (name: string) => [name + "IsThere", name + "SilverMons", name + "GoldMons"];
const same = (name: string) => [name, name, name];
const MANIAC: readonly (readonly [facility: string, mode: number, texts: string[], thresholds: [number, number]])[] = [
  ["tower", 0, brain("SalonMaiden"), [21, 56]],
  ["tower", 1, ["DoubleBattleAdvice1", "DoubleBattleAdvice2", "DoubleBattleAdvice3"], [21, 35]],
  ["tower", 2, same("MultiBattleAdvice"), [255, 255]],
  ["tower", 3, same("LinkMultiBattleAdvice"), [255, 255]],
  ["dome", 0, brain("DomeAce"), [2, 4]],
  ["factory", 0, brain("FactoryHead"), [7, 21]],
  ["palace", 0, brain("PalaceMaven"), [7, 21]],
  ["arena", 0, brain("ArenaTycoon"), [14, 28]],
  ["pike", 0, brain("PikeQueen"), [13, 112]],
  ["pyramid", 0, brain("PyramidKing"), [7, 56]],
];

/** RANKING_HALL_*: o título, a sequência que conta e como ela se chama. */
const HALL: readonly (readonly [title: string, facility: string, mode: number, unit: string])[] = [
  ["Battle Tower: individual", "tower", 0, "vitórias seguidas"],
  ["Battle Tower: dupla", "tower", 1, "vitórias seguidas"],
  ["Battle Tower: Multi", "tower", 2, "vitórias seguidas"],
  ["Battle Dome: individual", "dome", 0, "torneios seguidos"],
  ["Battle Palace: individual", "palace", 0, "vitórias seguidas"],
  ["Battle Arena", "arena", 0, "nocautes seguidos"],
  ["Battle Factory: individual", "factory", 0, "vitórias seguidas"],
  ["Battle Pike", "pike", 0, "salas concluídas"],
  ["Battle Pyramid", "pyramid", 0, "andares concluídos"],
  ["Battle Tower: Multi em grupo", "tower", 3, "vitórias seguidas"],
];
const HALL_ROWS = 3;

const keyOf = (facility: string, mode: number, lvl: number): string => streakKey(FACILITIES.findIndex((name) => name === facility), mode, lvl);

/** PrintHallRecords: os três maiores entre o jogador e os outros treinadores do servidor. */
async function hallRecords(host: ScriptHost, hall: number, lvl: number): Promise<string> {
  const [title, facility, mode, unit] = HALL[hall] ?? HALL[0]!;
  const key = keyOf(facility, mode, lvl);
  const own = { name: host.playerName, streak: frontierState(host.state).records[key] ?? 0 };
  const others = ((await host.serverRecords?.()) ?? []).map((friend) => ({ name: friend.name, streak: friend.frontier?.[key] ?? 0 }));
  // no empate o jogador fica na frente
  const best = [own, ...others].filter((entry) => entry.streak > 0).sort((a, b) => b.streak - a.streak);
  const lines = Array.from({ length: HALL_ROWS }, (_, index) => index + 1 + ". " + (best[index] ? best[index].name + ": " + Math.min(MAX_POINTS, best[index].streak) + " " + unit : "---"));
  return title + " (" + (lvl ? "Nível Livre" : "Nível 50") + ")\\n" + lines.join("\\n");
}

/** ShowFrontierManiacMessage: o conselho muda conforme a sequência atual do jogador no prédio do dia. */
function maniacText(state: CampaignState): string {
  const [facility, mode, texts, thresholds] = MANIAC[read(state, "VAR_FRONTIER_MANIAC_FACILITY")] ?? MANIAC[0]!;
  const { streaks } = frontierState(state);
  const streak = Math.max(streaks[keyOf(facility, mode, 0)] ?? 0, streaks[keyOf(facility, mode, 1)] ?? 0);
  return "BattleFrontier_Lounge2_Text_" + texts[thresholds.filter((limit) => limit < streak).length]!;
}

const NATURE_TOGETHER = new Set(["docile", "naive", "quiet", "quirky"]);
const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);
/** A ordem dos STAT_* do jogo: HP, ataque, defesa, velocidade, ataque especial e defesa especial. */
const IV_ORDER: readonly StatKey[] = ["hp", "attack", "defense", "speed", "spAttack", "spDefense"];

export const FRONTIER_SERVICES_PART: EmeraldPart = {
  async special({ host, state, run, collectText }, name, result) {
    const value = read(state, "VAR_0x8004");
    const say = (label: string): "next" => {
      if (collectText) pushScriptText(host, scriptText(host, label));
      return "next";
    };
    const points = (amount: number): "next" => {
      const frontier = frontierState(state);
      frontier.points = Math.min(MAX_POINTS, Math.max(0, amount));
      if (state.session.boxes?.battlePoints !== undefined) state.session.boxes.battlePoints = frontier.points;
      return "next";
    };
    switch (name) {
      case "ShowScrollableMultichoice": {
        const shop = DESCRIPTIONS[value];
        const tutor = TUTOR_MENUS[value];
        if (!shop && tutor === undefined) return undefined;
        const about = shop ? shop.map((item) => scriptText(host, SHOP + item + "Desc")) : TUTORS[tutor!]!.map((move) => host.moveText?.("MOVE_" + move) ?? "");
        return pauseScript(host, run, { kind: "choice", options: hoennScrollMenu(value), about: about.map((line) => line.replace(/\\[nlp]/g, " ")) });
      }
      case "ShowBattlePointsWindow":
        state.session.boxes = { ...state.session.boxes, battlePoints: frontierState(state).points };
        return "next";
      case "CloseBattlePointsWindow":
        delete state.session.boxes?.battlePoints;
        return "next";
      case "UpdateBattlePointsWindow":
        return points(frontierState(state).points);
      case "GetFrontierBattlePoints":
        result(frontierState(state).points);
        return "next";
      case "TakeFrontierBattlePoints":
        return points(frontierState(state).points - value);
      case "GiveFrontierBattlePoints":
        return points(frontierState(state).points + value);
      case "BufferBattleFrontierTutorMoveName": {
        const move = TUTORS[read(state, "VAR_0x8005") ? 1 : 0]![value];
        if (move) state.strVars.STR_VAR_1 = host.moveName?.("MOVE_" + move) ?? move;
        return "next";
      }
      case "GetBattleFrontierTutorMoveIndex":
        state.vars.VAR_0x8005 = "MOVETUTOR_" + TUTORS[read(state, "VAR_TEMP_FRONTIER_TUTOR_ID") ? 1 : 0]![read(state, "VAR_TEMP_FRONTIER_TUTOR_SELECTION")];
        return "next";
      case "ShowFrontierGamblerLookingMessage": {
        const challenge = read(state, "VAR_FRONTIER_GAMBLER_CHALLENGE");
        state.vars.VAR_FRONTIER_GAMBLER_SET_CHALLENGE = challenge;
        return say("BattleFrontier_Lounge3_Text_Challenge" + GAMBLER[challenge]);
      }
      case "ShowFrontierGamblerGoMessage":
        return say("BattleFrontier_Lounge3_Text_GetTo" + GAMBLER[read(state, "VAR_FRONTIER_GAMBLER_SET_CHALLENGE")]);
      case "ShowFrontierManiacMessage":
        return say(maniacText(state));
      case "ShowNatureGirlMessage": {
        const party = (await host.partyPokemon?.()) ?? [];
        const nature = (party[value] ?? party[0])?.data.nature;
        return nature ? say("BattleFrontier_Lounge5_Text_NatureGirl" + (NATURE_TOGETHER.has(nature) ? "DocileNaiveQuietQuirky" : capital(nature))) : "next";
      }
      case "BufferVarsForIVRater": {
        const ivs = (await host.partyPokemon?.())?.[value]?.data.ivs;
        if (!ivs) return "next";
        let best = 0;
        // no empate, uma moeda decide se o próximo toma o lugar
        IV_ORDER.forEach((stat, index) => {
          const [now, next] = [ivs[IV_ORDER[best]!], ivs[stat]];
          if (index && (next > now || (next === now && random16(host) & 1))) best = index;
        });
        state.vars.VAR_0x8005 = STAT_KEYS.reduce((sum, stat) => sum + ivs[stat], 0);
        state.vars.VAR_0x8006 = best;
        state.vars.VAR_0x8007 = ivs[IV_ORDER[best]!];
        return "next";
      }
      case "ShowRankingHallRecordsWindow":
      case "ScrollRankingHallRecordsWindow":
        if (collectText) pushScriptText(host, await hallRecords(host, read(state, "VAR_0x8005"), name === "ScrollRankingHallRecordsWindow" ? 1 : 0));
        return "next";
      default:
        return undefined;
    }
  },
};
