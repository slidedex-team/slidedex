import type { Channel, Client, Guild, GuildMember, SendableChannels } from "discord.js";
import type { Container } from "../../core/container.js";
import { isPresent, MEET_NEED_TWO_MONS, meetProblem } from "../../modules/campaign/meet.js";
import { bannedText } from "../../modules/moderation/moderation.js";
import { bringToThread, playerThread } from "../../modules/playerThreads/threads.js";
import type { SiteRequest, SiteResult } from "../../modules/site/SiteRequests.js";
import { openTradeInvite } from "../trade/trade.js";
import { openChallenge } from "./challenge.js";

type Reply = Omit<SiteResult, "id" | "userId">;
interface Meeting {
  guild: Guild;
  channel: SendableChannels;
  from: GuildMember;
  to: GuildMember;
}

const plain = (line: string) => line.replace(/\*\*|`/g, "").replace(/^🛑 /, "");
const memberOf = (guild: Guild, userId: string) => guild.members.cache.get(userId) ?? guild.members.fetch(userId).catch(() => undefined);

/**
 * O servidor em que os dois estão e o canal do convite: o tópico de jogo de quem chamou (primeiro o do servidor onde ele
 * joga; sem tópico, o canal da última tela dele).
 */
async function meetingPlace(client: Client, container: Container, userId: string, otherId: string, lastChannelId: string | null): Promise<Meeting | { erro: string } | undefined> {
  const last: Channel | null = lastChannelId ? await client.channels.fetch(lastChannelId).catch(() => null) : null;
  const played = last && "guild" in last ? last.guild : undefined;
  let refused: string | undefined;
  for (const guild of new Set([...(played ? [played] : []), ...client.guilds.cache.values()])) {
    const [from, to] = await Promise.all([memberOf(guild, userId), memberOf(guild, otherId)]);
    if (!from || !to) continue;
    const ban = await container.moderation?.banOf(userId, guild.id);
    if (ban || (await container.moderation?.banOf(otherId, guild.id))) {
      refused ??= ban ? plain(bannedText(ban)) : to.displayName + " não pode jogar neste servidor agora.";
      continue;
    }
    const channel = (await playerThread(client, container, guild.id, userId)) ?? (guild === played ? last : undefined);
    if (channel?.isSendable()) return { guild, channel, from, to };
  }
  return refused ? { erro: refused } : undefined;
}

/**
 * Clicar num treinador no mapa do site e escolher batalhar ou trocar: a sala do Colosseum ou o convite do Trade Center
 * abre no tópico de jogo de quem clicou, marcando só o outro. As regras são as da Union Room (a Pokédex e 2 Pokémon dos
 * dois lados); vale de qualquer lugar do mapa, com quem jogou há pouco e não está viajando.
 */
export async function siteMeet(client: Client, container: Container, request: SiteRequest): Promise<Reply> {
  const { userId, com: otherId } = request;
  const prefix = container.config.discord.prefix;
  if (!otherId || otherId === userId) return { erro: "Escolha outro treinador no mapa." };
  const [mine, theirs, trainer] = await Promise.all([container.campaigns.get(userId), container.campaigns.get(otherId), container.trainers.find(otherId)]);
  if (!mine) return { erro: "Você ainda não começou o jogo. Use " + prefix + "jogar no Discord." };
  if (!theirs || !trainer || !isPresent(trainer.lastActiveAt)) return { erro: "Esse treinador saiu do jogo. Chame de novo quando ele voltar." };
  if (mine.state.region !== theirs.state.region) return { erro: "Vocês estão em regiões diferentes. Para jogar juntos, usem a Union Room no 2º andar do Centro Pokémon." };
  if (mine.state.journey?.until !== undefined) return { erro: "Você está viajando agora. Espere a viagem parar ou cancele ela antes." };
  if (theirs.state.journey?.until !== undefined) return { erro: "Esse treinador está viajando agora. Chame de novo quando a viagem dele parar." };
  const { state } = mine;
  if (state.battle || state.script || state.frames.length || state.travel) return { erro: "Termine o que está acontecendo no jogo do Discord antes." };
  const problems = await Promise.all([mine, theirs].map(async (row) => meetProblem(row.state, (await container.pokemon.party(row.userId)).filter((owned) => !owned.data.isEgg).length)));
  if (problems[0]) return { erro: problems[0] === "party" ? MEET_NEED_TWO_MONS : "Você precisa da Pokédex do Prof. Oak para batalhar ou trocar." };
  if (problems[1]) return { erro: "Esse treinador ainda está começando: ele precisa da Pokédex e de 2 Pokémon." };
  const place = await meetingPlace(client, container, userId, otherId, mine.channelId);
  if (!place) return { erro: "Abra o jogo com " + prefix + "jogar num servidor em que vocês dois estão: o convite vai para o seu tópico de jogo." };
  if ("erro" in place) return place;
  const { guild, channel, from, to } = place;
  let url: string | undefined;
  const send = async (payload: unknown) => {
    await bringToThread(channel, [otherId]);
    const sent = await channel.send(payload as Parameters<SendableChannels["send"]>[0]);
    url = sent.url;
    return sent;
  };
  if (request.acao === "trocar") {
    const opened = await openTradeInvite(container, prefix, { userId, name: from.displayName }, { userId: otherId, name: to.displayName, bot: to.user.bot });
    if ("error" in opened) return { erro: plain(opened.error) };
    await send(opened.payload).catch(async (error: unknown) => {
      await opened.close();
      throw error;
    });
    return { aviso: "Pedido de troca enviado para " + to.displayName + ". Ele responde no seu tópico do Discord.", ...(url ? { link: url } : {}) };
  }
  const opened = await openChallenge(container, { client, guild, channelId: channel.id, send }, userId, otherId, request.formato === "double" ? "double" : "single");
  // a sala marca as pessoas (<@id>): no site vai o nome, e o ID do Discord não sai do bot
  if ("error" in opened) return { erro: plain(opened.error.replace(/<@!?(\d+)>/g, (_, id) => (id === userId ? from : to).displayName)) };
  return { aviso: "A sala da batalha com " + to.displayName + " está aberta no seu tópico do Discord.", ...(url ? { link: url } : {}) };
}
