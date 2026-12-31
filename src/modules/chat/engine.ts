import { clockTurn } from "../../core/clockLease.js";
import { ContainerBuilder, PermissionFlagsBits, type Client, type GuildMember, type Message, type SendableChannels } from "discord.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { applyFriendshipChange, MAX_FRIENDSHIP } from "../../domain/battle/friendship.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { CHAT_BOOST_MS, chatCount, type ChatPace } from "../campaign/chatBoost.js";
import { hurryJourney, isJourneyMoving } from "../campaign/journeyService.js";
import { withCampaignLock } from "../campaign/service.js";
import { linkRow } from "../ui/siteLink.js";
import { COLORS, text, v2 } from "../ui/v2.js";
import { CHAT_EGG_STEPS, ChatHeat, countDay, friendshipGain, hatchSteps, streakReward, weekKey, weekWinners, type ChatDay, type ChatReward } from "./rules.js";
import { resumeChatWilds, spawnChatWild } from "./wild.js";
import { giveBotItem } from "../items/bagSpace.js";
import { pauseBlock } from "../ops/pause.js";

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
  // a mesma regra de espaço da mochila; Rare Candy sem lugar vai para o PC de itens
  for (const entry of reward.items) await giveBotItem(container, userId, entry.item, entry.quantity);
}

/**
 * Os ovos e a amizade da equipe: os passos de ovo tiram ciclos (o ovo que chega a 0 choca no próximo passo no jogo) e o
 * primeiro da equipe ganha amizade, até o limite do dia. Fora durante a batalha (ela tem a própria cópia da equipe).
 * Quem chama já está na vez do jogador (withCampaignLock).
 */
async function partyEffects(container: Container, userId: string, day: ChatDay, weight: number, multiplier: number): Promise<{ eggReady: boolean; beloved: boolean }> {
  if (await container.battles.get(userId)) return { eggReady: false, beloved: false };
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
}

/** O bot pode mandar cartão com imagem neste canal. */
function canPost(channel: unknown, me: GuildMember | null | undefined): channel is SendableChannels {
  const target = channel as { isSendable?: () => boolean; permissionsFor?: (member: GuildMember) => { has(flags: bigint[]): boolean } | null } | null;
  if (!me || !target?.isSendable?.() || !target.permissionsFor) return false;
  return Boolean(target.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles]));
}

/**
 * Onde sai o que a conversa chama no servidor: o Pokémon selvagem vai para o canal de aparições (se o servidor escolheu
 * um) e a Hora do Rush, para o canal de avisos (ou o de aparições). Sem canal escolhido, sai na própria conversa, nunca
 * dentro de um tópico de jogo. undefined: não tem onde (ou o bot não pode postar lá).
 */
const blockedWarned = new Map<string, number>();

async function chatTarget(container: Container, message: Message<true>, kind: "wild" | "rush"): Promise<SendableChannels | undefined> {
  const settings = await container.guildSettings?.get(message.guildId).catch(() => undefined);
  const id = kind === "rush" ? (settings?.announceChannelId ?? settings?.spawnChannelIds[0]) : settings?.spawnChannelIds[0];
  const me = message.guild?.members.me;
  if (!id && container.quiet && !(await container.quiet.speaks(message.channelId))) return undefined;
  if (!id) return message.channel.isThread?.() || !canPost(message.channel, me) ? undefined : message.channel;
  const channel = message.guild?.channels.cache.get(id) ?? (await message.guild?.channels.fetch(id).catch(() => null));
  if (canPost(channel, me)) return channel;
  // o canal escolhido sumiu ou o bot não pode postar lá: sem isso o selvagem some sem ninguém saber por quê
  const warned = blockedWarned.get(id) ?? 0;
  if (Date.now() - warned > 3_600_000) {
    blockedWarned.set(id, Date.now());
    container.logger.warn("O canal " + id + " do servidor " + message.guildId + " (" + kind + ") não existe mais ou o bot não pode ver, enviar mensagens e anexar arquivos lá");
  }
  return undefined;
}

async function announceRush(channel: SendableChannels, until: number): Promise<void> {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.warning)
    .addTextDisplayComponents(
      text(
        "## 🔥 Hora do Rush!",
        "O chat está pegando fogo! Até <t:" + Math.floor(until / 1000) + ":t> toda conversa neste servidor vale o **dobro**: adianta mais a viagem, choca os ovos mais rápido, dá mais amizade e mais pontos na semana. E os Pokémon selvagens aparecem com mais frequência.",
      ),
    );
  await channel.send(v2(card));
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
  // banido: a conversa não conta para nada do jogo
  if (await container.moderation?.banOf(userId, guildId)) return;
  // os avisos só saem com um jogador na conversa (servidor sem ninguém jogando não recebe cartão) e onde o bot pode postar
  const trainer = await container.trainers.find(userId);
  const { rush, wild } = heat.record(guildId, message.channelId, userId, now, Boolean(trainer));
  const multiplier = chatMultiplier(guildId, now);
  if (!trainer) return;
  // com duas instâncias ligadas (o deploy), só a que segura o relógio avisa o Rush e chama o selvagem
  const lead = (rush || wild) && (await clockTurn(container.clock, "chat", now).catch(() => "lead" as const)) !== "skip";
  if (rush && lead && !(await pauseBlock(container, "eventos"))) {
    const state = heat.rushState(guildId);
    void container.rooms?.save("chat-rush", guildId, { guildId, ...state }, state.nextRush).catch(() => undefined);
    void chatTarget(container, message, "rush")
      .then((channel) => channel && announceRush(channel, heat.rushUntil(guildId, now) ?? now))
      .catch((error: unknown) => container.logger.warn("Não consegui avisar a Hora do Rush", error));
  }
  if (wild && lead && !(await pauseBlock(container, "selvagens")))
    void chatTarget(container, message, "wild")
      .then((channel) => channel && spawnChatWild(container, channel, guildId, now))
      .catch((error: unknown) => container.logger.warn("Falha no Pokémon selvagem do chat", error));

  if (isJourneyMoving(userId)) await hurryJourney(container, userId, weight * multiplier * CHAT_BOOST_MS);
  const chat = container.chat;
  if (!chat) return;
  // na vez do jogador e tudo junto: a meta do dia marcada como cumprida e o prêmio dela não se separam, e duas mensagens
  // ao mesmo tempo (em dois servidores) não contam o mesmo dia duas vezes
  const { completed, effects } = await withCampaignLock(userId, () =>
    atomic(container, async () => {
      const { next, completed } = countDay(await chat.player(userId), now);
      const effects = await partyEffects(container, userId, next, weight, multiplier);
      await chat.savePlayer(userId, next);
      await chat.addPoints(guildId, weekKey(now), userId, weight * multiplier, message.channelId);
      if (completed) await pay(container, userId, streakReward(next.streak));
      return { completed, effects };
    }),
  );
  // o que a conversa deu vira reação na própria mensagem (sem cartão no chat): 🥚 ovo pronto, 💖 amizade, 🔥 meta do dia
  // (a sequência), 📋 missão, 🎉 todas as missões, 🏅 conquista. O detalhe fica no .conversa, .missoes e .conquistas.
  const reactions: string[] = [];
  if (effects.eggReady) reactions.push("🥚");
  if (effects.beloved) reactions.push("💖");
  if (completed) reactions.push("🔥");
  for (const line of (await container.progress?.({ kind: "chat", userId, weight })) ?? []) reactions.push(...chatReactions(line));
  for (const emoji of new Set(reactions)) await message.react(emoji).catch(() => undefined);
}

/** O emoji do começo da linha (📋 missão, 🎉 todas, 🏅 conquista), que vira a reação. */
export function chatReactions(line: string): string[] {
  const emoji = /^\p{Extended_Pictographic}\uFE0F?/u.exec(line.trim())?.[0];
  return emoji ? [emoji] : [];
}

/** Paga as semanas que acabaram em cada servidor (o pódio ganha dinheiro e Rare Candy) e avisa no canal de avisos (ou no do 1º lugar). */
export async function payChatWeeks(client: Client, container: Container, now = Date.now()): Promise<number> {
  const chat = container.chat;
  if (!chat) return 0;
  if ((await clockTurn(container.clock, "chat-semana", now)) === "skip") return 0;
  let paid = 0;
  for (const { guildId, week } of await chat.unpaid(weekKey(now))) {
    const winners = weekWinners(await chat.week(guildId, week));
    // a semana marcada como paga e os prêmios valem juntos: se o bot cai no meio, a próxima hora paga todos
    const mine = await atomic(container, async () => {
      if (!(await chat.markPaid(guildId, week, now))) return false;
      for (const winner of winners) await pay(container, winner.userId, winner.prize);
      return true;
    });
    if (!mine || !winners.length) continue;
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
      )
      .addActionRowComponents(linkRow(container, { label: "Ver ranking", path: "/ranking?aba=chat-week" }));
    // o cartão dos vencedores continua: no canal de avisos, se o servidor escolheu um, senão no canal do 1º lugar
    const settings = await container.guildSettings?.get(guildId).catch(() => undefined);
    const channel = await client.channels.fetch(settings?.announceChannelId ?? winners[0]!.channelId).catch(() => null);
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
