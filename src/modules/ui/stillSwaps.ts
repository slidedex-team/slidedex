import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Trocas do GIF pela imagem parada que ainda vão acontecer. Num desligamento (deploy, reinício) o timer se perderia e o
 * GIF ficaria na mensagem para sempre; por isso o desligamento faz todas as trocas pendentes na hora.
 */
const pending = new Set<() => Promise<void>>();

/**
 * Versão da tela de cada mensagem: cada clique que muda a mensagem avança a versão, e uma troca agendada numa tela
 * antiga não acontece mais (senão o fim de um GIF de batalha traria a batalha de volta por cima do mapa).
 */
const screens = new Map<string, number>();
const screenContext = new AsyncLocalStorage<string>();
const MAX_SCREENS = 5000;

/** Roda o tratamento de um clique ligado à mensagem clicada: as trocas agendadas dentro dele ficam presas a ela. */
export function onScreen<T>(messageId: string, task: () => T): T {
  return screenContext.run(messageId, task);
}

/** Nova tela na mensagem: as trocas pendentes dela são canceladas. Devolve como desfazer (o clique não mexeu nela). */
export function bumpScreen(messageId: string): () => void {
  const before = screens.get(messageId);
  const now = (before ?? 0) + 1;
  screens.delete(messageId);
  screens.set(messageId, now);
  if (screens.size > MAX_SCREENS) screens.delete(screens.keys().next().value!);
  return () => {
    if (screens.get(messageId) !== now) return;
    if (before === undefined) screens.delete(messageId);
    else screens.set(messageId, before);
  };
}

export function scheduleSwap(run: () => Promise<unknown>, delayMs: number): void {
  const messageId = screenContext.getStore();
  const version = messageId ? screens.get(messageId) : undefined;
  let done = false;
  const fire = async () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    pending.delete(fire);
    if (messageId && screens.get(messageId) !== version) return;
    await run();
  };
  const timer = setTimeout(() => void fire().catch(() => undefined), delayMs);
  timer.unref();
  pending.add(fire);
}

/** Faz agora as trocas pendentes (com um limite de tempo para não segurar o desligamento). Devolve quantas eram. */
export async function flushSwaps(limitMs = 5000): Promise<number> {
  const all = [...pending];
  if (!all.length) return 0;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([Promise.allSettled(all.map((fire) => fire())), new Promise((resolve) => (timer = setTimeout(resolve, limitMs)))]);
  clearTimeout(timer);
  return all.length;
}

export function pendingSwaps(): number {
  return pending.size;
}
