const locks = new Map<string, Promise<unknown>>();

/** Uma ação por vez por jogador (cliques rápidos e o fim da caminhada não se atropelam). */
export function withCampaignLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  locks.set(userId, next);
  void next.finally(() => {
    if (locks.get(userId) === next) locks.delete(userId);
  }).catch(() => undefined);
  return next;
}
