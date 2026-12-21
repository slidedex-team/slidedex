/** Um clique preso por mais que isso (o handler travou) não segura mais a mensagem. */
export const CLICK_HOLD_MS = 60_000;

const clicks = new Map<string, number>();

/**
 * Clique duplo: enquanto o clique de uma pessoa numa mensagem ainda está sendo tratado, outro clique dela na mesma
 * mensagem foi dado na tela antiga (antes da próxima chegar) e não vale. É como o jogo, que só lê o botão quando a tela
 * nova já está pronta (Task_YesNoMenu_HandleInput ignora os primeiros quadros do Sim/Não, script_menu.c). Devolve como
 * soltar a mensagem quando o tratamento acaba, ou undefined se já há um clique dela em andamento.
 */
export function claimClick(userId: string, messageId: string, now = Date.now()): (() => void) | undefined {
  const key = userId + ":" + messageId;
  const since = clicks.get(key);
  if (since !== undefined && now - since < CLICK_HOLD_MS) return undefined;
  clicks.set(key, now);
  return () => {
    if (clicks.get(key) === now) clicks.delete(key);
  };
}
