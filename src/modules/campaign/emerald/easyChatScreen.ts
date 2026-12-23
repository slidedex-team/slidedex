import { ButtonStyle } from "discord.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { easyChatType, finishWords } from "./easyChat.js";
import { press, wordsModal, type EmeraldScreen } from "./screen.js";

export const wordsScreen: EmeraldScreen<"words"> = {
  async view(session, pause) {
    const type = easyChatType(pause.type)!;
    const now = type.read(session.state, pause.at).filter(Boolean);
    return {
      text: "💬 **" + type.title + "** " + (typeof type.prompt === "string" ? type.prompt : type.prompt(session.state)) + (now.length ? "\n> " + now.join(type.fields ? "\n> " : " ") : ""),
      rows: [row(press(session, "Escrever", ["write"], ButtonStyle.Primary), ...(type.required ? [] : [press(session, "Desistir", ["no"])]))],
    };
  },
  async act(session, pause, [verb], words) {
    const type = easyChatType(pause.type)!;
    if (verb === "write") {
      const labels = type.fields ?? Array.from({ length: type.count }, (_, index) => (type.count > 1 ? index + 1 + "ª palavra ou frase" : "Palavra ou frase"));
      return { modal: wordsModal(session, type.title, labels, { values: type.read(session.state, pause.at), required: type.full ? type.count : 1 }) };
    }
    if (verb !== "words" && verb !== "no") return;
    const error = finishWords(session.host, pause, verb === "words" ? words : undefined);
    if (error) return { notice: error };
    await resumeScript(session.host);
  },
};
