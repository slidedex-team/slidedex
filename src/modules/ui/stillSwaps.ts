/**
 * Trocas do GIF pela imagem parada que ainda vão acontecer. Num desligamento (deploy, reinício) o timer se perderia e o
 * GIF ficaria na mensagem para sempre; por isso o desligamento faz todas as trocas pendentes na hora.
 */
const pending = new Set<() => Promise<void>>();

export function scheduleSwap(run: () => Promise<unknown>, delayMs: number): void {
  let done = false;
  const fire = async () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    pending.delete(fire);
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
