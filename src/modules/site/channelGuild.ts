/** O pedaço do discord.js que o envio ao site usa para achar o servidor de um canal. */
export interface ChannelLookup {
  cache: { get(id: string): unknown };
  fetch(id: string): Promise<unknown>;
}

/** Quanto tempo o canal que não deu para buscar (apagado, sem acesso, a API fora) fica sem nova busca. */
export const CHANNEL_RETRY_MS = 10 * 60_000;

const guildOf = (channel: unknown): string | null => (channel && typeof channel === "object" && "guildId" in channel && typeof channel.guildId === "string" ? channel.guildId : null);

/**
 * O servidor de cada canal (null: DM ou canal que não deu para achar). O servidor de um canal nunca muda, então cada
 * canal vai à API do Discord no máximo uma vez: o cache do discord.js primeiro, depois o que já foi buscado; quem
 * pede junto espera a mesma busca, e o canal que falhou só é buscado de novo depois de CHANNEL_RETRY_MS.
 */
export function channelGuilds(channels: () => Promise<ChannelLookup>, retryMs = CHANNEL_RETRY_MS, clock: () => number = Date.now) {
  const known = new Map<string, string | null>();
  const failed = new Map<string, number>();
  const pending = new Map<string, Promise<string | null>>();
  return async (channelId: string): Promise<string | null> => {
    const lookup = await channels();
    const cached = guildOf(lookup.cache.get(channelId));
    if (cached) return cached;
    if (known.has(channelId)) return known.get(channelId)!;
    if (clock() - (failed.get(channelId) ?? -Infinity) < retryMs) return null;
    let asking = pending.get(channelId);
    if (!asking) {
      asking = lookup.fetch(channelId).then(
        (channel) => {
          const guildId = guildOf(channel);
          known.set(channelId, guildId);
          failed.delete(channelId);
          return guildId;
        },
        () => {
          failed.set(channelId, clock());
          return null;
        },
      );
      pending.set(channelId, asking);
      void asking.finally(() => pending.delete(channelId));
    }
    return asking;
  };
}
