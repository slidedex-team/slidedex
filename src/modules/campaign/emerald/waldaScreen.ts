import { ButtonStyle } from "discord.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { press, wordsModal, type EmeraldScreen } from "./screen.js";
import { giveWaldaPhrase, WALDA_PHRASE_LENGTH } from "./walda.js";

/** A tela de nomes com gText_TellHimTheWords (NAMING_SCREEN_WALDA). */
export const waldaScreen: EmeraldScreen<"walda"> = {
  async view(session) {
    const phrase = session.state.walda?.phrase;
    return {
      text: "💬 **Diga a frase a ele** São até " + WALDA_PHRASE_LENGTH + " letras, e maiúsculas e minúsculas fazem diferença." + (phrase ? "\n> " + phrase : ""),
      rows: [row(press(session, "Escrever", ["write"], ButtonStyle.Primary), press(session, "Não conheço nenhuma", ["no"]))],
    };
  },
  async act(session, _pause, [verb], [typed]) {
    if (verb === "write") return { modal: wordsModal(session, "Diga a frase a ele", [{ label: "A frase", length: WALDA_PHRASE_LENGTH }], { values: [session.state.walda?.phrase ?? ""], required: 0 }) };
    if (verb !== "words" && verb !== "no") return;
    giveWaldaPhrase(session.host, verb === "words" ? typed ?? "" : "");
    await resumeScript(session.host);
  },
};
