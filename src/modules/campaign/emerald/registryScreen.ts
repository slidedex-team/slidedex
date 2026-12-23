import { ButtonStyle } from "discord.js";
import { row, selectMenu } from "../../ui/picker.js";
import { mapEntry, settle } from "../engine.js";
import { mapLabel } from "../world.js";
import { baseName, entranceMapOf, registeredBases, registryInput, registryText } from "./baseRegistry.js";
import { renderRegistry } from "./decorScreen.js";
import { press, screenId, type EmeraldScreen } from "./screen.js";

/** O registro das Secret Bases no PC da base (secret_base.c). */
export const registryScreen: EmeraldScreen<"registry"> = {
  async view(session, pause) {
    const { host, container } = session;
    const png = await renderRegistry(host, pause).catch((error: unknown) => {
      container.logger?.warn("Falha ao desenhar o registro de Secret Bases", error);
      return undefined;
    });
    const line = registryText(host, pause);
    const bases = registeredBases(host.state);
    const options = bases.map(({ index, base }) => ({ label: baseName(base), value: String(index), description: mapLabel(entranceMapOf(host.world, base)) }));
    return {
      ...(line ? { text: "💬 " + line } : {}),
      ...(png ? { image: { png, name: "registro.png", description: "Registro de Secret Bases" } } : {}),
      rows: pause.ask
        ? [row(press(session, "Sim", ["yes"], ButtonStyle.Success), press(session, "Não", ["no"], ButtonStyle.Danger))]
        : [
            ...(options.length ? [row(selectMenu(screenId(session, "pick"), "Escolha a Secret Base…", options, pause.base === undefined ? undefined : String(pause.base)))] : []),
            row(...(pause.base === undefined ? [] : [press(session, "Apagar do registro", ["delete"], ButtonStyle.Danger)]), press(session, "Cancelar", ["back"])),
          ],
    };
  },
  async act({ host }, pause, args, values) {
    await registryInput(host, pause, args[0] ?? "", values[0], mapEntry);
    await settle(host);
  },
};
