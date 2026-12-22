import { playerQueue } from "../../core/playerQueue.js";

/**
 * Uma ação por vez por jogador (cliques rápidos e o fim da caminhada não se atropelam). Tudo o que muda o save, a equipe,
 * o PC, os itens segurados ou o uso de um item passa por aqui. Não é reentrante: quem já está na vez não pede de novo.
 */
export const withCampaignLock = playerQueue();

/** A vez de vários jogadores juntos (a troca): sempre na mesma ordem, para duas ações cruzadas não esperarem uma pela outra. */
export function withCampaignLocks<T>(userIds: readonly string[], task: () => Promise<T>): Promise<T> {
  return [...new Set(userIds)].sort().reduceRight<() => Promise<T>>((next, userId) => () => withCampaignLock(userId, next), task)();
}
