import type { CampaignState } from "../campaign/state.js";

/** Onde o jogador quer os avisos do jogo (as paradas da viagem, os lembretes, o cabo ligado): no tópico, por DM ou nenhum. */
export type NotifyMode = "thread" | "dm" | "off";

export const NOTIFY_MODES: Record<NotifyMode, { label: string; description: string; emoji: string }> = {
  thread: { label: "No meu tópico", description: "A tela nova chega no seu tópico de jogo, marcando você lá", emoji: "🧵" },
  dm: { label: "Por mensagem direta", description: "A tela chega no tópico sem marcar, e o aviso vai na sua DM", emoji: "📩" },
  off: { label: "Desligados", description: "A tela chega no tópico sem marcar e sem DM", emoji: "🔕" },
};

export function notifyMode(state: Pick<CampaignState, "options"> | undefined): NotifyMode {
  const mode = state?.options?.notify;
  return mode === "dm" || mode === "off" ? mode : "thread";
}
