import { ButtonStyle } from "discord.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { FACILITIES, frontierState, streakKey } from "./frontier.js";
import { press, type EmeraldScreen } from "./screen.js";

const LEVELS = ["Nível 50", "Nível Livre"];
const TOWER_ROOMS = ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Batalha Multi por Link"];

/** ShowTowerResultsWindow: a sequência atual (ou a anterior, se já acabou) e o recorde de cada nível. */
export function resultsText(playerName: string, frontier: ReturnType<typeof frontierState>, facility: number, mode: number): string {
  const lines = LEVELS.map((level, lvl) => {
    const key = streakKey(facility, mode, lvl);
    const label = frontier.active.includes(key) ? "Atual" : "Anterior";
    return "**" + level + "**\n" + label + " · vitórias seguidas: **" + (frontier.streaks[key] ?? 0) + "**\nRecorde · vitórias seguidas: **" + (frontier.records[key] ?? 0) + "**";
  });
  const title = FACILITIES[facility] === "tower" ? "Resultados de " + playerName + ": " + (TOWER_ROOMS[mode] ?? TOWER_ROOMS[0]) : "Resultados de " + playerName;
  return "### " + title + "\n" + lines.join("\n\n");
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
