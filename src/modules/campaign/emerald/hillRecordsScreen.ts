import { row } from "../../ui/picker.js";
import { renderHillRecords } from "../../hoenn-render/hillRecords.js";
import { resumeScript } from "../engine.js";
import { formatText, scriptText, type ScriptHost } from "../script.js";
import { press, type EmeraldScreen } from "./screen.js";
import { hillState, timeStrings } from "./trainerHill.js";

/** sModeStrings */
const MODES = ["gText_NormalTagMatch", "gText_VarietyTagMatch", "gText_UniqueTagMatch", "gText_ExpertTagMatch"];

/** O quadro de tempos: quem ainda não subiu num modo aparece com HILL_MAX_TIME, como no jogo. */
export function hillRecords(host: ScriptHost) {
  const { times } = hillState(host.state);
  const text = (label: string) => formatText(host, scriptText(host, label));
  return {
    title: text("gText_TimeBoard"),
    rows: MODES.map((label, mode) => {
      const strings = timeStrings(times[mode]!);
      return { mode: text(label), time: scriptText(host, "gText_TimeCleared") + scriptText(host, "gText_XMinYDotZSec").replace(/\{(STR_VAR_\d)\}/g, (_all, name: keyof typeof strings) => strings[name]) };
    }),
  };
}

/** ShowTrainerHillRecords (battle_records.c). */
export const hillRecordsScreen: EmeraldScreen<"hill-records"> = {
  async view(session) {
    const records = hillRecords(session.host);
    const png = await renderHillRecords(records).catch((error: unknown) => {
      session.container.logger?.warn("Falha ao desenhar o quadro de tempos do Trainer Hill", error);
      return undefined;
    });
    return {
      ...(png ? { image: { png, name: "tempos.png", description: records.title } } : { text: "**" + records.title + "**\n" + records.rows.map(({ mode, time }) => mode + ": " + time).join("\n") }),
      rows: [row(press(session, "Fechar", ["close"]))],
    };
  },
  async act({ host }) {
    await resumeScript(host);
  },
};
