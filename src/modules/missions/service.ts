import { sql } from "drizzle-orm";
import { rooms as roomsTable } from "../../db/schema.js";
import { jsonArray } from "../../db/sql.js";
import type { Container } from "../../core/container.js";
import { playerQueue } from "../../core/playerQueue.js";
import { atomic } from "../../db/atomic.js";
import { TYPE_LABELS } from "../presentation/labels.js";
import { monMention } from "../pokemon/monEmoji.js";
import { dayKey, weekKey, type ChatReward } from "../chat/rules.js";
import { weeklyPool } from "../chat/pool.js";
import {
  applyProgress,
  DAILY_BONUS,
  dailyMissions,
  featuredSpecies,
  achievementEmoji,
  newAchievements,
  WEEKLY_BONUS,
  weeklyMissions,
  type Achievement,
  type AchievementStats,
  type Mission,
  type ProgressEvent,
  lifetimeStep,
  TOTAL_PERIOD,
} from "./rules.js";
import { addSeasonPoints, seasonPointsOf } from "../season/service.js";
import { botItemNote, giveBotItem } from "../items/bagSpace.js";

/** Um acontecimento por vez por jogador (o fim da batalha e o chat não somam por cima um do outro). */
const withLock = playerQueue();

/** O Pokémon da semana (o mesmo para todo mundo). */
export function weeklyFeatured(container: Container, now = Date.now()): number | undefined {
  const pool = weeklyPool(container.gameData);
  return pool.length ? featuredSpecies(weekKey(now), pool) : undefined;
}

export function rewardLabel(container: Container, reward: ChatReward): string {
  const parts = [...(reward.money ? ["**₽" + reward.money.toLocaleString("pt-BR") + "**"] : []), ...reward.items.map((entry) => entry.quantity + "× " + (container.emojis.item(entry.item, "") + " **" + (container.gameData.item(entry.item)?.displayName ?? entry.item) + "**").trim())];
  return parts.join(", ").replace(/, ([^,]*)$/, " e $1");
}

/** Paga o prêmio; devolve o aviso de onde foram os itens que não couberam na mochila ("" se couberam). */
export async function payReward(container: Container, userId: string, reward: ChatReward): Promise<string> {
  if (reward.money) await container.trainers.earn(userId, reward.money);
  let note = "";
  for (const entry of reward.items) note ||= botItemNote(await giveBotItem(container, userId, entry.item, entry.quantity));
  return note;
}

const plural = (count: number, one: string, many: string) => count + " " + (count === 1 ? one : many);

/** O texto da missão ("Capture 2 Pokémon do tipo 💧 Água"). */
export function missionLabel(container: Container, mission: Mission): string {
  switch (mission.kind) {
    case "catch":
      return "Capture " + plural(mission.target, "Pokémon", "Pokémon");
    case "catch-type":
      return "Capture " + plural(mission.target, "Pokémon", "Pokémon") + " do tipo " + (container.emojis.type(mission.type!, "") + " " + TYPE_LABELS[mission.type!]).trim();
    case "featured": {
      const name = container.gameData.species(mission.species!)?.displayName ?? "Pokémon";
      return "Capture o Pokémon da semana: " + monMention(container, mission.species!, name);
    }
    case "wild":
      return "Derrote " + plural(mission.target, "Pokémon selvagem", "Pokémon selvagens");
    case "trainer":
      return "Vença " + plural(mission.target, "batalha", "batalhas") + " contra treinadores";
    case "evolve":
      return "Evolua " + plural(mission.target, "Pokémon", "Pokémon");
    case "chat":
      return "Mande " + plural(mission.target, "mensagem", "mensagens") + " que contam no chat";
    case "journey":
      return "Chegue ao destino de " + plural(mission.target, "viagem", "viagens");
    case "outbreak":
      return "Capture " + plural(mission.target, "Pokémon", "Pokémon") + " de Surto";
    case "sighting":
      return "Enfrente " + plural(mission.target, "aparição", "aparições") + " do servidor";
    case "link":
      return "Termine " + plural(mission.target, "batalha", "batalhas") + " contra outros jogadores";
  }
}

/** As missões de agora do jogador: as do dia e as da semana, com o progresso. */
export async function currentMissions(container: Container, userId: string, now = Date.now()) {
  const day = dayKey(now);
  const week = weekKey(now);
  const featured = weeklyFeatured(container, now);
  const daily = dailyMissions(userId, day);
  const weekly = featured === undefined ? [] : weeklyMissions(userId, week, featured);
  const empty = { progress: {}, done: [] };
  return {
    featured,
    daily: { period: "d:" + day, missions: daily, saved: (await container.missions?.get(userId, "d:" + day)) ?? empty, bonus: DAILY_BONUS },
    weekly: { period: "w:" + week, missions: weekly, saved: (await container.missions?.get(userId, "w:" + week)) ?? empty, bonus: WEEKLY_BONUS },
  };
}

/** Os números das conquistas. */
export async function achievementStats(container: Container, userId: string): Promise<AchievementStats> {
  // roda a cada mensagem que conta no chat: só os números que as conquistas usam, e as consultas ao mesmo tempo
  const rooms = container.rooms;
  const [stats, chat, total, missions, podiums, tournaments, finals] = await Promise.all([
    container.trainers.achievementCounts(userId),
    container.chat?.player(userId),
    container.missions?.get(userId, TOTAL_PERIOD),
    container.missions?.completed(userId),
    container.seasons?.podiums(userId),
    rooms ? rooms.count("tournament-win", sql`${roomsTable.data} ->> 'userId' = ${userId}`).catch(() => 0) : 0,
    rooms ? rooms.count("tournament-final", sql`EXISTS (SELECT 1 FROM json_array_elements_text(${jsonArray(sql`${roomsTable.data} -> 'players'`)}) AS player(value) WHERE player.value = ${userId})`).catch(() => 0) : 0,
  ]);
  const progress = (total ?? { progress: {} as Record<string, number> }).progress;
  return {
    caught: stats?.caught ?? 0,
    shinies: stats?.shinies ?? 0,
    badges: stats?.badges ?? 0,
    hallOfFame: stats?.hallOfFame ?? 0,
    playMs: stats?.playMs ?? 0,
    hatched: stats?.hatched ?? 0,
    bestStreak: chat?.bestStreak ?? 0,
    chatMessages: chat?.messages ?? 0,
    missions: missions ?? 0,
    ...(podiums ?? { podiums: 0, wins: 0 }),
    tournaments,
    finals,
    linkWins: stats?.linkWins ?? 0,
    sightings: progress.sightings ?? 0,
    sightingWins: progress.sightingWins ?? 0,
    outbreak: progress.outbreak ?? 0,
  };
}

/** Guarda as conquistas que os números já dão e devolve as novas (o canal de atividade conta). */
export async function checkAchievements(container: Container, userId: string, now = Date.now()): Promise<Achievement[]> {
  const repo = container.missions;
  if (!repo) return [];
  const unlocked = await repo.achievements(userId);
  const candidates = newAchievements(await achievementStats(container, userId), unlocked.map((entry) => entry.id));
  const inserted = new Set(await repo.unlock(userId, candidates.map((entry) => entry.id), now));
  const fresh = candidates.filter((entry) => inserted.has(entry.id));
  for (const entry of fresh) container.activity?.({ kind: "achievement", userId, title: entry.title, emoji: achievementEmoji(container.emojis, entry) });
  return fresh;
}

/**
 * Um acontecimento do jogo: soma nas missões do dia e da semana, paga as cumpridas (e o bônus de fechar todas) e
 * desbloqueia as conquistas. Devolve as linhas para mostrar a quem jogou (o fim da batalha, a resposta no chat).
 */
export async function recordProgress(container: Container, event: ProgressEvent, now = Date.now()): Promise<string[]> {
  const repo = container.missions;
  if (!repo) return [];
  const { userId } = event;
  return withLock(userId, async () => {
    if (!(await container.trainers.find(userId))) return [];
    // a missão cumprida e o prêmio dela valem juntos: marcada como cumprida, ela não paga de novo
    const { lines, missionsDone } = await atomic(container, async () => {
      const lines: string[] = [];
      let missionsDone = 0;
      const current = await currentMissions(container, userId, now);
      for (const [label, group] of [["do dia", current.daily], ["da semana", current.weekly]] as const) {
        const { next, completed, all } = applyProgress(group.missions, group.saved, event);
        if (JSON.stringify(next) === JSON.stringify(group.saved)) continue;
        await repo.save(userId, group.period, next);
        for (const mission of completed) {
          missionsDone++;
          const note = await payReward(container, userId, mission.reward);
          lines.push("📋 Missão " + label + " cumprida: " + missionLabel(container, mission) + ". Ganhou " + rewardLabel(container, mission.reward) + note + ".");
        }
        if (all) {
          const note = await payReward(container, userId, group.bonus);
          lines.push("🎉 Todas as missões " + label + " cumpridas! Bônus: " + rewardLabel(container, group.bonus) + note + ".");
        }
      }
      const step = lifetimeStep(event);
      if (Object.keys(step).length) {
        const total = await repo.get(userId, TOTAL_PERIOD);
        for (const [key, value] of Object.entries(step)) total.progress[key] = (total.progress[key] ?? 0) + value;
        await repo.save(userId, TOTAL_PERIOD, total);
      }
      return { lines, missionsDone };
    });
    const fresh = await checkAchievements(container, userId, now);
    await addSeasonPoints(container, userId, seasonPointsOf(event, missionsDone, fresh.length), now);
    for (const entry of fresh) lines.push("🏅 Conquista desbloqueada: " + achievementEmoji(container.emojis, entry) + " **" + entry.title + "** (" + entry.description.replace(/\.$/, "") + "). Use como título no `" + container.config.discord.prefix + "conquistas`.");
    return lines;
  });
}
