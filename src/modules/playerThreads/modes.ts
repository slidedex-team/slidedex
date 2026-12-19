import type { CampaignState } from "../campaign/state.js";

/** Onde o jogador quer os avisos do jogo (as paradas da viagem, os lembretes, o cabo ligado): no tópico, por DM ou nenhum. */
export type NotifyMode = "thread" | "dm" | "off";

export const NOTIFY_MODES: Record<NotifyMode, { label: string; description: string; emoji: string }> = {
  thread: { label: "No meu tópico", description: "Longe do jogo, a tela nova chega no seu tópico marcando você", emoji: "🧵" },
  dm: { label: "Por mensagem direta", description: "Longe do jogo, o aviso vai na sua DM com o link da tela", emoji: "📩" },
  off: { label: "Desligados", description: "A tela chega no tópico sem marcar e sem DM", emoji: "🔕" },
};

export function notifyMode(state: Pick<CampaignState, "options"> | undefined): NotifyMode {
  const mode = state?.options?.notify;
  return mode === "dm" || mode === "off" ? mode : "thread";
}
