import { ButtonStyle } from "discord.js";
import type { FrontierFacility } from "../../../domain/battle/state.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { FACILITIES, frontierState, streakKey } from "./frontier.js";
import { press, type EmeraldScreen } from "./screen.js";

const LEVELS = ["Nível 50", "Nível Livre"];
/** gText_*Results: o título de cada quadro, pelo modo. */
const TITLES: Partial<Record<FrontierFacility, string[]>> = {
  tower: ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Batalha Multi por Link"],
  palace: ["Salão de Batalha Simples", "Salão de Batalha Dupla"],
  arena: ["Set KO Tourney"],
};

/** gText_WinStreak, gText_KOsInARow... */
const COUNTS: Partial<Record<FrontierFacility, string>> = { arena: "nocautes seguidos" };

/** Show*ResultsWindow: a sequência atual (ou a anterior, se já acabou) e o recorde de cada nível. */
export function resultsText(playerName: string, frontier: ReturnType<typeof frontierState>, facility: number, mode: number): string {
  const count = COUNTS[FACILITIES[facility]!] ?? "vitórias seguidas";
  const lines = LEVELS.map((level, lvl) => {
    const key = streakKey(facility, mode, lvl);
    const label = frontier.active.includes(key) ? "Atual" : "Anterior";
    return "**" + level + "**\n" + label + " · " + count + ": **" + (frontier.streaks[key] ?? 0) + "**\nRecorde · " + count + ": **" + (frontier.records[key] ?? 0) + "**";
  });
  const titles = TITLES[FACILITIES[facility]!];
  return "### Resultados de " + playerName + (titles ? ": " + (titles[mode] ?? titles[0]) : "") + "\n" + lines.join("\n\n");
}

export const frontierScreen: EmeraldScreen<"frontier"> = {
  async view(session, pause) {
    if (pause.screen === "rest") return { text: "💾 O desafio está salvo. Quando quiser, continue de onde parou.", rows: [row(press(session, "Continuar o desafio", ["go"], ButtonStyle.Success))] };
    return { text: resultsText(session.playerName, frontierState(session.state), pause.facility, pause.mode), rows: [row(press(session, "Fechar", ["go"], ButtonStyle.Primary))] };
  },
  async act(session) {
    await resumeScript(session.host);
  },
};
