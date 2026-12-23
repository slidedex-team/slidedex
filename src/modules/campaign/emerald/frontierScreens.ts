import { ButtonStyle } from "discord.js";
import type { FrontierFacility } from "../../../domain/battle/state.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { rentAct, rentView, swapAct, swapView } from "./factoryScreens.js";
import { FACILITIES, frontierState, streakKey } from "./frontier.js";
import { press, type EmeraldScreen } from "./screen.js";

const LEVELS = ["Nível 50", "Nível Livre"];
/** gText_*Results: o título de cada quadro, pelo modo. */
const TITLES: Partial<Record<FrontierFacility, string[]>> = {
  tower: ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Batalha Multi por Link"],
  palace: ["Salão de Batalha Simples", "Salão de Batalha Dupla"],
  arena: ["Set KO Tourney"],
  factory: ["Battle Swap Simples", "Battle Swap Dupla"],
  pike: ["Battle Choice"],
};

/** gText_WinStreak, gText_KOsInARow... */
const COUNTS: Partial<Record<FrontierFacility, string>> = { arena: "nocautes seguidos", pike: "salas concluídas" };

/** Show*ResultsWindow: a sequência atual (ou a anterior, se já acabou) e o recorde de cada nível. */
export function resultsText(playerName: string, frontier: ReturnType<typeof frontierState>, facility: number, mode: number): string {
  const count = COUNTS[FACILITIES[facility]!] ?? "vitórias seguidas";
  const lines = LEVELS.map((level, lvl) => {
    const key = streakKey(facility, mode, lvl);
    const label = frontier.active.includes(key) ? "Atual" : "Anterior";
    // gText_RentalSwap: quantas vezes alugou ou trocou
    const swaps = (from: Record<string, number> | undefined) => (FACILITIES[facility] === "factory" ? " · aluguéis e trocas: **" + (from?.[key] ?? 0) + "**" : "");
    return "**" + level + "**\n" + label + " · " + count + ": **" + (frontier.streaks[key] ?? 0) + "**" + swaps(frontier.swaps) + "\nRecorde · " + count + ": **" + (frontier.records[key] ?? 0) + "**" + swaps(frontier.recordSwaps) + (FACILITIES[facility] === "pike" ? "\nTotal · desafios concluídos: **" + (frontier.totals?.[key] ?? 0) + "**" : "");
  });
  const titles = TITLES[FACILITIES[facility]!];
  return "### Resultados de " + playerName + (titles ? ": " + (titles[mode] ?? titles[0]) : "") + "\n" + lines.join("\n\n");
}

export const frontierScreen: EmeraldScreen<"frontier"> = {
  async view(session, pause) {
    if (pause.screen === "rest") return { text: "💾 O desafio está salvo. Quando quiser, continue de onde parou.", rows: [row(press(session, "Continuar o desafio", ["go"], ButtonStyle.Success))] };
    if (pause.screen === "rent") return rentView(session, pause);
    if (pause.screen === "swap") return swapView(session, pause);
    return { text: resultsText(session.playerName, frontierState(session.state), pause.facility, pause.mode), rows: [row(press(session, "Fechar", ["go"], ButtonStyle.Primary))] };
  },
  async act(session, pause, args, values) {
    if (pause.screen === "rent") return rentAct(session, pause, args, values);
    if (pause.screen === "swap") return swapAct(session, pause, args, values);
    await resumeScript(session.host);
  },
};
