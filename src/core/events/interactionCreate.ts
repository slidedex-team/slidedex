import { Events, MessageFlags } from "discord.js";
import { errorNotice, ephemeral } from "../../modules/ui/v2.js";
import { autoAcknowledge } from "../interactions/autoAck.js";
import { trackBusy } from "../interactions/busy.js";
import { bumpScreen, onScreen } from "../../modules/ui/stillSwaps.js";
import { runAutocomplete, runSlashCommand } from "../slash/run.js";
import { defineEvent } from "./types.js";

export default defineEvent({
  event: Events.InteractionCreate,
  async execute(client, interaction) {
    if (interaction.isChatInputCommand()) return runSlashCommand(client, interaction);
    if (interaction.isAutocomplete()) return runAutocomplete(client, interaction);
    if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isUserSelectMenu() && !interaction.isModalSubmit()) return;
    const [prefix, ...args] = interaction.customId.split(":");
    const handler = client.buttons.get(prefix ?? "");
    if (!handler) return;
    const started = Date.now();
    void client.container.trainers.touch(interaction.user.id, started).catch(() => undefined);
    const stop = interaction.isModalSubmit()
      ? () => undefined
      : autoAcknowledge(interaction, () => client.container.logger.warn(`Botão ${prefix} demorou mais de 2 s para responder; resposta reservada automaticamente`));
    // tela com imagem: se a próxima demorar, a imagem atual escurece com a ampulheta
    const busy = interaction.isModalSubmit() || handler.busy === false ? undefined : trackBusy(interaction, undefined, undefined, (error) => client.container.logger.warn(`Ampulheta do botão ${prefix} falhou`, error));
    // clicou: a tela da mensagem avança e o que estava agendado para a tela anterior (troca do GIF) não acontece mais
    const messageId = interaction.isModalSubmit() ? undefined : interaction.message.id;
    const undoBump = messageId ? bumpScreen(messageId) : undefined;
    let touched = false;
    if (!interaction.isModalSubmit()) {
      const update = interaction.update.bind(interaction);
      const deferUpdate = interaction.deferUpdate.bind(interaction);
      interaction.update = ((options: Parameters<typeof update>[0]) => ((touched = true), update(options))) as typeof interaction.update;
      interaction.deferUpdate = ((options?: Parameters<typeof deferUpdate>[0]) => ((touched = true), deferUpdate(options))) as typeof interaction.deferUpdate;
    }
    try {
      if (interaction.isModalSubmit()) await handler.modal?.(interaction, args, client.container);
      else await onScreen(messageId!, () => handler.execute(interaction, args, client.container));
      // só respondeu à parte (aviso só para quem clicou): a mensagem continua na mesma tela
      if (!touched) undoBump?.();
    } catch (error) {
      client.container.logger.error(`Erro no botão ${interaction.customId}`, error);
      const payload = ephemeral(errorNotice("Algo deu errado com esse botão."));
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => undefined);
      else await interaction.reply(payload).catch(() => undefined);
    } finally {
      stop();
      await busy?.finish().catch(() => undefined);
      const elapsed = Date.now() - started;
      if (elapsed > 2_000) client.container.logger.info(`Botão ${prefix} levou ${elapsed} ms`);
    }
  },
});
