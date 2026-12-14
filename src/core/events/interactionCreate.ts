import { Events, MessageFlags } from "discord.js";
import { errorNotice } from "../../modules/ui/v2.js";
import { autoAcknowledge } from "../interactions/autoAck.js";
import { defineEvent } from "./types.js";

export default defineEvent({
  event: Events.InteractionCreate,
  async execute(client, interaction) {
    if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) return;
    const [prefix, ...args] = interaction.customId.split(":");
    const handler = client.buttons.get(prefix ?? "");
    if (!handler) return;
    const started = Date.now();
    const stop = interaction.isModalSubmit()
      ? () => undefined
      : autoAcknowledge(interaction, () => client.container.logger.warn(`Botão ${prefix} demorou mais de 2 s para responder; resposta reservada automaticamente`));
    try {
      if (interaction.isModalSubmit()) await handler.modal?.(interaction, args, client.container);
      else await handler.execute(interaction, args, client.container);
    } catch (error) {
      client.container.logger.error(`Erro no botão ${interaction.customId}`, error);
      const payload = { ...errorNotice("Algo deu errado com esse botão."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => undefined);
      else await interaction.reply(payload).catch(() => undefined);
    } finally {
      stop();
      const elapsed = Date.now() - started;
      if (elapsed > 2_000) client.container.logger.info(`Botão ${prefix} levou ${elapsed} ms`);
    }
  },
});
