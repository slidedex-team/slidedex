import { DiscordAPIError, Events, MessageFlags, RESTJSONErrorCodes } from "discord.js";
import { errorNotice, ephemeral } from "../../modules/ui/v2.js";
import { autoAcknowledge } from "../interactions/autoAck.js";
import { trackBusy } from "../interactions/busy.js";
import { claimClick } from "../interactions/inflight.js";
import { bumpScreen, onScreen } from "../../modules/ui/stillSwaps.js";
import { runAutocomplete, runSlashCommand } from "../slash/run.js";
import { SLASH_ENABLED } from "../slash/register.js";
import { componentKey } from "../../modules/usage/tracker.js";
import { defineEvent } from "./types.js";
import { accessBlock } from "../../modules/access/access.js";
import { bannedText } from "../../modules/moderation/moderation.js";
import { pauseBlock } from "../../modules/ops/pause.js";

/** O aviso da janela enviada que não vale mais. */
export const STALE_MODAL = "Essa janela não vale mais: a tela já mudou. Abra de novo e tente outra vez.";

/** A mensagem do botão sumiu no meio do clique (a viagem chegou, o jogo foi aberto de novo): a ação já valeu. */
export const STALE_SCREEN = "Essa tela foi trocada por uma mais nova. Use a última mensagem do jogo; se não achar, abra de novo.";

export default defineEvent({
  event: Events.InteractionCreate,
  async execute(client, interaction) {
    if (interaction.isChatInputCommand()) {
      if (SLASH_ENABLED) return runSlashCommand(client, interaction);
      // o Discord ainda pode mostrar o comando de barra por alguns minutos depois de desligado
      const prefix = client.container.config.discord.prefix;
      await interaction.reply({ content: "Os comandos de barra estão desligados. Use `" + prefix + interaction.commandName + "`.", flags: MessageFlags.Ephemeral }).catch(() => undefined);
      return;
    }
    if (interaction.isAutocomplete()) return SLASH_ENABLED ? runAutocomplete(client, interaction) : void (await interaction.respond([]).catch(() => undefined));
    if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isUserSelectMenu() && !interaction.isModalSubmit()) return;
    const [prefix, ...args] = interaction.customId.split(":");
    const handler = client.buttons.get(prefix ?? "");
    if (!handler) return;
    // banido do bot: nenhum botão ou menu funciona (o aviso só para quem clicou)
    const ban = await client.container.moderation?.banOf(interaction.user.id, interaction.guildId).catch(() => undefined);
    if (ban) {
      await interaction.reply(ephemeral(errorNotice(bannedText(ban)))).catch(() => undefined);
      return;
    }
    const closed = handler.anyone ? undefined : ((await accessBlock(client.container, interaction.user.id)) ?? (await pauseBlock(client.container, "tudo", interaction.user.id)));
    if (closed) {
      await interaction.reply(ephemeral(errorNotice(closed))).catch(() => undefined);
      return;
    }
    // clique duplo: o segundo clique na tela antiga só confirma o recebimento (os minijogos contam cada clique)
    const release = interaction.isModalSubmit() || handler.busy === false ? () => undefined : claimClick(interaction.user.id, interaction.message.id);
    if (!release) {
      await interaction.deferUpdate().catch(() => undefined);
      return;
    }
    const started = Date.now();
    void client.container.trainers.touch(interaction.user.id, started).catch(() => undefined);
    client.container.usage?.record(componentKey(prefix ?? "", args), interaction.user.id);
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
      if (interaction.isModalSubmit()) {
        await handler.modal?.(interaction, args, client.container);
        // a janela que ficou sem resposta (a tela já mudou, ou não era de quem enviou) não fica com "algo deu errado"
        if (!interaction.deferred && !interaction.replied) await interaction.reply(ephemeral(errorNotice(STALE_MODAL))).catch(() => undefined);
      } else await onScreen(messageId!, () => handler.execute(interaction, args, client.container));
      // só respondeu à parte (aviso só para quem clicou): a mensagem continua na mesma tela
      if (!touched) undoBump?.();
    } catch (error) {
      const gone = error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMessage;
      if (!gone) client.container.logger.error(`Erro no botão ${interaction.customId}`, error);
      const payload = ephemeral(errorNotice(gone ? STALE_SCREEN : "Algo deu errado com esse botão."));
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => undefined);
      else await interaction.reply(payload).catch(() => undefined);
    } finally {
      stop();
      await busy?.finish().catch(() => undefined);
      release();
      const elapsed = Date.now() - started;
      if (elapsed > 2_000) client.container.logger.info(`Botão ${prefix} levou ${elapsed} ms`);
    }
  },
});
