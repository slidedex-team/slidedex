import { ButtonStyle } from "discord.js";
import type { FrontierFacility } from "../../../domain/battle/state.js";
import { row } from "../../ui/picker.js";
import { resumeScript, returnToField } from "../engine.js";
import { domeAct, domeView } from "./domeScreens.js";
import { rentAct, rentView, swapAct, swapView } from "./factoryScreens.js";
import { FACILITIES, frontierState, streakKey } from "./frontier.js";
import { inBattlePyramid } from "./pyramid.js";
import { pyramidBagAct, pyramidBagView } from "./pyramidBagScreens.js";
import { press, type EmeraldScreen } from "./screen.js";

const LEVELS = ["Nível 50", "Nível Livre"];
/** gText_*Results: o título de cada quadro, pelo modo. */
const TITLES: Partial<Record<FrontierFacility, string[]>> = {
  tower: ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Batalha Multi por Link"],
  dome: ["Torneio de Batalha Simples", "Torneio de Batalha Dupla"],
  palace: ["Salão de Batalha Simples", "Salão de Batalha Dupla"],
  arena: ["Set KO Tourney"],
  factory: ["Battle Swap Simples", "Battle Swap Dupla"],
  pike: ["Battle Choice"],
  pyramid: ["Battle Quest"],
};

/** gText_WinStreak, gText_KOsInARow... */
const COUNTS: Partial<Record<FrontierFacility, string>> = { dome: "torneios vencidos seguidos", arena: "nocautes seguidos", pike: "salas concluídas", pyramid: "andares concluídos" };

/** gText_TimesCleared e gText_Championships: quantos desafios já foram até o fim. */
const TOTALS: Partial<Record<FrontierFacility, string>> = { dome: "títulos", pike: "desafios concluídos" };

/** Show*ResultsWindow: a sequência atual (ou a anterior, se já acabou) e o recorde de cada nível. */
export function resultsText(playerName: string, frontier: ReturnType<typeof frontierState>, facility: number, mode: number): string {
  const count = COUNTS[FACILITIES[facility]!] ?? "vitórias seguidas";
  const total = TOTALS[FACILITIES[facility]!];
  const lines = LEVELS.map((level, lvl) => {
    const key = streakKey(facility, mode, lvl);
    const label = frontier.active.includes(key) ? "Atual" : "Anterior";
    // gText_RentalSwap: quantas vezes alugou ou trocou
    const swaps = (from: Record<string, number> | undefined) => (FACILITIES[facility] === "factory" ? " · aluguéis e trocas: **" + (from?.[key] ?? 0) + "**" : "");
    return "**" + level + "**\n" + label + " · " + count + ": **" + (frontier.streaks[key] ?? 0) + "**" + swaps(frontier.swaps) + "\nRecorde · " + count + ": **" + (frontier.records[key] ?? 0) + "**" + swaps(frontier.recordSwaps) + (total ? "\nTotal · " + total + ": **" + (frontier.totals?.[key] ?? 0) + "**" : "");
  });
  const titles = TITLES[FACILITIES[facility]!];
  return "### Resultados de " + playerName + (titles ? ": " + (titles[mode] ?? titles[0]) : "") + "\n" + lines.join("\n\n");
}

export const frontierScreen: EmeraldScreen<"frontier"> = {
  async view(session, pause) {
    if (pause.screen === "rest") return { text: "💾 O desafio está salvo. Quando quiser, continue de onde parou.", rows: [row(press(session, "Continuar o desafio", ["go"], ButtonStyle.Success))] };
    if (pause.screen === "rent") return rentView(session, pause);
    if (pause.screen === "swap") return swapView(session, pause);
    if (pause.screen === "dome") return domeView(session, pause);
    if (pause.screen === "bag") return pyramidBagView(session, pause);
    return { text: resultsText(session.playerName, frontierState(session.state), pause.facility, pause.mode), rows: [row(press(session, "Fechar", ["go"], ButtonStyle.Primary))] };
  },
  async act(session, pause, args, values) {
    if (pause.screen === "rent") return rentAct(session, pause, args, values);
    if (pause.screen === "swap") return swapAct(session, pause, args, values);
    if (pause.screen === "dome") return domeAct(session, pause, args, values);
    if (pause.screen === "bag") return pyramidBagAct(session, pause, args, values);
    if (pause.screen === "rest" && inBattlePyramid(session.state.map)) {
      session.state.script = undefined;
      return returnToField(session.host);
    }
    await resumeScript(session.host);
  },
};
