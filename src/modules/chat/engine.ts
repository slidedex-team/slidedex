import { ContainerBuilder, MessageFlags, PermissionFlagsBits, type Client, type Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { applyFriendshipChange, MAX_FRIENDSHIP } from "../../domain/battle/friendship.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { CHAT_BOOST_MS, chatCount, type ChatPace } from "../campaign/chatBoost.js";
import { hurryJourney, isJourneyMoving } from "../campaign/journeyService.js";
import { withCampaignLock } from "../campaign/service.js";
import { COLORS, text, v2 } from "../ui/v2.js";
import { CHAT_EGG_STEPS, ChatHeat, countDay, friendshipGain, hatchSteps, streakReward, weekKey, weekWinners, type ChatDay, type ChatReward } from "./rules.js";
import { resumeChatWilds, spawnChatWild } from "./wild.js";

/** Amizade das evoluções por amizade (Golbat, Eevee, Pichu, Togepi…). */
const FRIENDSHIP_EVOLVES = 220;

const paces = new Map<string, ChatPace>();
const heat = new ChatHeat(cryptoRng);

/** A Hora do Rush do servidor e quanto o chat já esquentou (para o .conversa). */
export function chatStatus(guildId: string, now = Date.now()): { rushUntil?: number; messages: number; people: number } {
  const until = heat.rushUntil(guildId, now);
  return { ...(until ? { rushUntil: until } : {}), ...heat.warmth(guildId, now) };
}

/** Na Hora do Rush a conversa vale o dobro. */
export function chatMultiplier(guildId: string, now = Date.now()): number {
  return heat.rushUntil(guildId, now) ? 2 : 1;
}

export function rewardText(container: Container, reward: ChatReward): string {
  const items = reward.items.map((entry) => entry.quantity + "× " + container.emojis.item(entry.item, "") + " **" + (container.gameData.item(entry.item)?.displayName ?? entry.item) + "**");
  return ["**₽" + reward.money.toLocaleString("pt-BR") + "**", ...items].join(", ").replace(/, ([^,]*)$/, " e $1");
}

async function pay(container: Container, userId: string, reward: ChatReward): Promise<void> {
  await container.trainers.earn(userId, reward.money);
  for (const entry of reward.items) await container.bag.add(userId, entry.item, entry.quantity);
}

/**
 * Os ovos e a amizade da equipe: os passos de ovo tiram ciclos (o ovo que chega a 0 choca no próximo passo no jogo) e o
 * primeiro da equipe ganha amizade, até o limite do dia. Fora durante a batalha (ela tem a própria cópia da equipe).
 */
async function partyEffects(container: Container, userId: string, day: ChatDay, weight: number, multiplier: number): Promise<{ eggReady: boolean; beloved: boolean }> {
  return withCampaignLock(userId, async () => {
    const none = { eggReady: false, beloved: false };
    if (await container.battles.get(userId)) return none;
    const party = await container.pokemon.party(userId);
    const eggs = party.filter((owned) => owned.data.isEgg);
    const hatched = hatchSteps(day.eggSteps, weight * multiplier * CHAT_EGG_STEPS, eggs.map((owned) => owned.data.friendship));
    day.eggSteps = hatched.steps;
    let eggReady = false;
    for (const [index, owned] of eggs.entries()) {
      const cycles = hatched.cycles[index]!;
      if (cycles === owned.data.friendship) continue;
      await container.pokemon.update(owned.id, { friendship: cycles });
      if (cycles === 0) eggReady = true;
    }
    // o stepCounter quase dando a volta: o ovo pronto choca no próximo passo dado no jogo
    if (eggReady) {
      const row = await container.campaigns.get(userId);
      if (row) {
        const daycare = (row.state.eggDaycare ??= { mons: [], compatibility: 0, offspring: 0, counter: 0 });
        daycare.counter = 254;
        await container.campaigns.save(userId, row.state);
      }
    }
    const lead = party.find((owned) => !owned.data.isEgg);
    const gain = friendshipGain(weight, multiplier, day.friendshipDay);
    let beloved = false;
    if (lead && gain > 0 && lead.data.friendship < MAX_FRIENDSHIP) {
      const instance = { ...lead.data };
      const before = instance.friendship;
      applyFriendshipChange(container.gameData, instance, gain);
      day.friendshipDay += gain;
      await container.pokemon.update(lead.id, { friendship: instance.friendship });
      beloved = before < FRIENDSHIP_EVOLVES && instance.friendship >= FRIENDSHIP_EVOLVES;
    }
    return { eggReady, beloved };
  });
}

/** O bot pode mandar cartão com imagem neste canal. */
function canPost(message: Message<true>): boolean {
  const me = message.guild?.members.me;
  if (!me || !("permissionsFor" in message.channel)) return false;
  return Boolean(message.channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles]));
}

async function announceRush(message: Message<true>, until: number): Promise<void> {
  if (!message.channel.isSendable()) return;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.warning)
    .addTextDisplayComponents(
      text(
        "## 🔥 Hora do Rush!",
        "O chat está pegando fogo! Até <t:" + Math.floor(until / 1000) + ":t> toda conversa neste servidor vale o **dobro**: adianta mais a viagem, choca os ovos mais rápido, dá mais amizade e mais pontos na semana. E os Pokémon selvagens aparecem com mais frequência.",
      ),
    );
  await message.channel.send(v2(card));
}

/**
 * Uma mensagem comum (não comando) num servidor: se ela conta (anti-flood), move o jogo de quem mandou (a viagem, os ovos,
 * a amizade, a sequência do dia e os pontos da semana) e o do servidor (a Hora do Rush e o Pokémon selvagem do canal).
 */
export async function chatMessage(container: Container, message: Message<true>): Promise<void> {
  const userId = message.author.id;
  const now = message.createdTimestamp;
  const other = (user: { id: string; bot: boolean } | null | undefined) => Boolean(user && !user.bot && user.id !== userId);
  const dialog = other(message.mentions.repliedUser) || message.mentions.users.some((user) => other(user));
  const { weight, pace } = chatCount(paces.get(userId), { content: message.content, at: now, dialog });
  if (pace) paces.set(userId, pace);
  if (paces.size > 20_000) for (const [id, entry] of paces) if (now - entry.at > 3_600_000) paces.delete(id);
  if (!weight) return;

  const guildId = message.guildId;
  const { rush, wild } = heat.record(guildId, message.channelId, userId, now);
  const multiplier = chatMultiplier(guildId, now);
  // os avisos só saem com um jogador na conversa (servidor sem ninguém jogando não recebe cartão) e onde o bot pode postar
  const trainer = await container.trainers.find(userId);
  if (!trainer) return;
  const postable = canPost(message);
  if (rush) {
    const state = heat.rushState(guildId);
    void container.rooms?.save("chat-rush", guildId, { guildId, ...state }, state.nextRush).catch(() => undefined);
  }
  if (rush && postable) void announceRush(message, heat.rushUntil(guildId, now) ?? now).catch((error: unknown) => container.logger.warn("Não consegui avisar a Hora do Rush", error));
  if (wild && postable && message.channel.isSendable()) void spawnChatWild(container, message.channel, guildId, now).catch((error: unknown) => container.logger.warn("Falha no Pokémon selvagem do chat", error));

  if (isJourneyMoving(userId)) await hurryJourney(container, userId, weight * multiplier * CHAT_BOOST_MS);
  const chat = container.chat;
  if (!chat) return;
  const { next, completed } = countDay(await chat.player(userId), now);
  const effects = await partyEffects(container, userId, next, weight, multiplier);
  await chat.savePlayer(userId, next);
  await chat.addPoints(guildId, weekKey(now), userId, weight * multiplier, message.channelId);
  if (effects.eggReady) void message.react("🥚").catch(() => undefined);
  if (effects.beloved) void message.react("💖").catch(() => undefined);
  const lines: string[] = [];
  if (completed) {
    const reward = streakReward(next.streak);
    await pay(container, userId, reward);
    const prefix = container.config.discord.prefix;
    lines.push(
      next.streak === 1
        ? "🔥 Meta de conversa de hoje cumprida! Ganhou " + rewardText(container, reward) + ". Volte amanhã para a sequência crescer (`" + prefix + "conversa`)."
        : "🔥 **" + next.streak + " dias seguidos** conversando! Ganhou " + rewardText(container, reward) + ". Veja tudo em `" + prefix + "conversa`.",
    );
  }
  lines.push(...((await container.progress?.({ kind: "chat", userId, weight })) ?? []));
  if (lines.length) await message.reply({ content: lines.join("\n").slice(0, 2000), allowedMentions: { parse: [], repliedUser: false }, flags: MessageFlags.SuppressNotifications }).catch(() => undefined);
}

/** Paga as semanas que acabaram em cada servidor (o pódio ganha dinheiro e Rare Candy) e avisa no canal do 1º lugar. */
export async function payChatWeeks(client: Client, container: Container, now = Date.now()): Promise<number> {
  const chat = container.chat;
  if (!chat) return 0;
  let paid = 0;
  for (const { guildId, week } of await chat.unpaid(weekKey(now))) {
    const winners = weekWinners(await chat.week(guildId, week));
    if (!(await chat.markPaid(guildId, week, now))) continue;
    if (!winners.length) continue;
    for (const winner of winners) await pay(container, winner.userId, winner.prize);
    paid++;
    const medals = ["🥇", "🥈", "🥉"];
    const card = new ContainerBuilder()
      .setAccentColor(COLORS.shiny)
      .addTextDisplayComponents(
        text(
          "## 🏆 Fim da semana no chat!",
          "Quem mais movimentou a conversa neste servidor na semana que acabou:",
          ...winners.map((winner) => medals[winner.place - 1] + " <@" + winner.userId + "> · " + winner.points.toLocaleString("pt-BR") + " pontos · ganhou " + rewardText(container, winner.prize)),
          "-# Os prêmios já estão na mochila. Uma semana nova começou: `" + container.config.discord.prefix + "conversa` mostra o placar.",
        ),
      );
    const channel = await client.channels.fetch(winners[0]!.channelId).catch(() => null);
    if (channel?.isSendable()) await channel.send({ ...v2(card), allowedMentions: { users: winners.map((winner) => winner.userId), repliedUser: false } }).catch(() => undefined);
  }
  return paid;
}

/**
 * Ao ligar: a Hora do Rush e os selvagens que estavam valendo voltam, e as semanas que terminaram (inclusive com o bot
 * desligado na virada) são pagas, depois de hora em hora.
 */
export async function startChat(client: Client, container: Container): Promise<{ rushes: number; wilds: number }> {
  const rushes = (await container.rooms?.list<{ guildId: string; rushUntil: number; nextRush: number }>("chat-rush")) ?? [];
  for (const rush of rushes) heat.restoreRush(rush.guildId, rush);
  const wilds = await resumeChatWilds(client, container);
  startChatWeeks(client, container);
  return { rushes: rushes.length, wilds };
}

function startChatWeeks(client: Client, container: Container): void {
  const run = () =>
    void payChatWeeks(client, container).then(
      (paid) => paid && container.logger.info("Prêmio da semana da conversa pago em " + paid + " servidor(es)."),
      (error: unknown) => container.logger.warn("Falha ao pagar a semana da conversa", error),
    );
  run();
  setInterval(run, 3_600_000).unref();
}
