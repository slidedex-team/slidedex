type Queue = <T>(key: string, task: () => Promise<T>) => Promise<T>;

const queues = new Set<Map<string, Promise<unknown>>>();

/** Uma fila por chave (o jogador, a batalha, a troca): uma tarefa por vez, na ordem em que chegaram. */
export function playerQueue(): Queue {
  const running = new Map<string, Promise<unknown>>();
  queues.add(running);
  return (key, task) => {
    const previous = running.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    running.set(key, next);
    void next.finally(() => {
      if (running.get(key) === next) running.delete(key);
    }).catch(() => undefined);
    return next;
  };
}

/** Ao desligar: espera as ações que já começaram acabarem de gravar (até timeoutMs). Devolve quantas ainda faltavam. */
export async function queuesIdle(timeoutMs: number): Promise<number> {
  const pending = () => [...queues].flatMap((running) => [...running.values()]);
  const deadline = Date.now() + timeoutMs;
  for (let tasks = pending(); tasks.length && Date.now() < deadline; tasks = pending()) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([Promise.allSettled(tasks), new Promise((resolve) => (timer = setTimeout(resolve, deadline - Date.now())))]);
    clearTimeout(timer);
  }
  return pending().length;
}
