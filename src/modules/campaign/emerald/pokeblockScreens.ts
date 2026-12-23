import { ButtonStyle } from "discord.js";
import { activeRoomOf } from "../../minigames/MinigameService.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { berryBag, berryRows, ownedBerries } from "./berryScreens.js";
import { press, type EmeraldScreen } from "./screen.js";

/** ChooseBerryForMachine: o bolso de Berries aberto para o Berry Blender (sem voltar: no jogo o B não fecha a mochila aqui). */
export const blenderScreen: EmeraldScreen<"blender"> = {
  async view(session, pause) {
    const owned = await ownedBerries(session);
    const cursor = Math.max(0, owned.findIndex((berry) => berry.item === pause.item));
    const chosen = owned[cursor];
    return {
      text: "🌀 Ligando o Berry Blender. Escolha uma Berry da mochila para pôr nele.",
      image: { png: await berryBag(session, owned, cursor), name: "berries.png", description: "O bolso de Berries" },
      rows: chosen ? [...berryRows(session, owned, cursor), row(press(session, "Usar " + chosen.name, ["ok", chosen.item], ButtonStyle.Success))] : [row(press(session, "Voltar", ["no"]))],
    };
  },
  async act(session, pause, [verb, item], [picked]) {
    if (verb === "sel" || verb === "go") {
      pause.item = verb === "sel" ? picked! : item!;
      return;
    }
    const berry = (await ownedBerries(session)).find((owned) => verb === "ok" && owned.item === item)?.item;
    if (verb === "ok" && !berry) return { notice: "Essa Berry não está mais na mochila." };
    if (berry && activeRoomOf(session.userId)) return { notice: "Você já está em outra sala de minijogo." };
    const { npcs } = pause;
    await resumeScript(session.host);
    return berry ? { blender: { berry, npcs } } : undefined;
  },
};
