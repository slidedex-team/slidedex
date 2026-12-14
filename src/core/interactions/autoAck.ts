import type { ComponentInteraction } from "./types.js";

/** O Discord dá 3 s para responder a um clique; antes disso o bot reserva a resposta sozinho. */
export const AUTO_ACK_MS = 2_000;

/**
 * Se o handler ainda não respondeu em AUTO_ACK_MS (imagem/GIF sendo desenhado, fila do lock da batalha), faz o
 * deferUpdate no lugar dele e traduz as respostas que vierem depois: update vira editReply, reply vira followUp
 * (efêmero continua efêmero) e deferUpdate vira nada. Assim o botão não mostra "A interação falhou" enquanto o bot
 * termina o trabalho. Devolve a função que desliga o temporizador quando o handler acaba.
 */
export function autoAcknowledge(interaction: ComponentInteraction, onAuto?: () => void, delayMs = AUTO_ACK_MS): () => void {
  let responding = false;
  let auto: Promise<unknown> | null = null;
  const original = {
    reply: interaction.reply.bind(interaction),
    update: interaction.update.bind(interaction),
    deferUpdate: interaction.deferUpdate.bind(interaction),
    showModal: interaction.showModal.bind(interaction),
  };
  // marca a resposta na hora da chamada (as flags deferred/replied do discord.js só mudam quando a requisição volta)
  const claim = () => {
    const pending = auto;
    responding = true;
    return pending;
  };
  const patched = interaction as unknown as Record<keyof typeof original, (...args: unknown[]) => Promise<unknown>>;
  patched.update = async (options: unknown) => {
    const pending = claim();
    if (!pending) return original.update(options as never);
    await pending;
    return interaction.editReply(options as never);
  };
  patched.reply = async (options: unknown) => {
    const pending = claim();
    if (!pending) return original.reply(options as never);
    await pending;
    return interaction.followUp(options as never);
  };
  patched.deferUpdate = async (options?: unknown) => {
    const pending = claim();
    if (!pending) return original.deferUpdate(options as never);
    return pending;
  };
  patched.showModal = async (modal: unknown, options?: unknown) => {
    claim();
    return original.showModal(modal as never, options as never);
  };
  const timer = setTimeout(() => {
    if (responding || interaction.deferred || interaction.replied) return;
    onAuto?.();
    auto = original.deferUpdate().catch(() => undefined);
  }, delayMs);
  timer.unref?.();
  return () => clearTimeout(timer);
}
