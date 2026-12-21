import type { Container } from "../../core/container.js";
import { TYPE_LABELS } from "../presentation/labels.js";
import { monMention } from "../pokemon/monEmoji.js";
import { dayKey, weekKey, type ChatReward } from "../chat/rules.js";
import { chatWildPool } from "../chat/wild.js";
import {
  applyProgress,
  DAILY_BONUS,
  dailyMissions,
  featuredSpecies,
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

const locks = new Map<string, Promise<unknown>>();

/** Um acontecimento por vez por jogador (o fim da batalha e o chat não somam por cima um do outro). */
function withLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const next = (locks.get(userId) ?? Promise.resolve()).catch(() => undefined).then(task);
  locks.set(userId, next);
  void next.finally(() => {
    if (locks.get(userId) === next) locks.delete(userId);
  }).catch(() => undefined);
  return next;
}

/** O Pokémon da semana (o mesmo para todo mundo). */
export function weeklyFeatured(container: Container, now = Date.now()): number | undefined {
  const pool = chatWildPool(container);
  return pool.length ? featuredSpecies(weekKey(now), pool) : undefined;
}

export function rewardLabel(container: Container, reward: ChatReward): string {
  const parts = [...(reward.money ? ["**₽" + reward.money.toLocaleString("pt-BR") + "**"] : []), ...reward.items.map((entry) => entry.quantity + "× " + (container.emojis.item(entry.item, "") + " **" + (container.gameData.item(entry.item)?.displayName ?? entry.item) + "**").trim())];
  return parts.join(", ").replace(/, ([^,]*)$/, " e $1");
}

export async function payReward(container: Container, userId: string, reward: ChatReward): Promise<void> {
  if (reward.money) await container.trainers.earn(userId, reward.money);
  for (const entry of reward.items) await container.bag.add(userId, entry.item, entry.quantity);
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
  const [stats] = await container.trainers.rankingStats(userId);
  const vars = (await container.campaigns.get(userId))?.state.vars ?? {};
  const chat = await container.chat?.player(userId);
  const total = (await container.missions?.get(userId, TOTAL_PERIOD)) ?? { progress: {}, done: [] };
  return {
    caught: stats?.caught ?? 0,
    shinies: stats?.shinies ?? 0,
    badges: stats?.badges ?? 0,
    hallOfFame: stats?.hallOfFame ?? 0,
    playMs: stats?.playMs ?? 0,
    hatched: Number(vars.SLIDEDEX_STAT_HATCHED_EGGS ?? 0) || 0,
    bestStreak: chat?.bestStreak ?? 0,
    chatMessages: chat?.messages ?? 0,
    missions: (await container.missions?.completed(userId)) ?? 0,
    ...((await container.seasons?.podiums(userId)) ?? { podiums: 0, wins: 0 }),
    tournaments: ((await container.rooms?.list<{ userId: string }>("tournament-win").catch(() => [])) ?? []).filter((win) => win.userId === userId).length,
    finals: ((await container.rooms?.list<{ players: string[] }>("tournament-final").catch(() => [])) ?? []).filter((final) => final.players?.includes(userId)).length,
    linkWins: stats?.linkWins ?? 0,
    sightings: total.progress.sightings ?? 0,
    sightingWins: total.progress.sightingWins ?? 0,
    outbreak: total.progress.outbreak ?? 0,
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
  for (const entry of fresh) container.activity?.({ kind: "achievement", userId, title: entry.title, emoji: entry.emoji });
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
    const lines: string[] = [];
    let missionsDone = 0;
    const current = await currentMissions(container, userId, now);
    for (const [label, group] of [["do dia", current.daily], ["da semana", current.weekly]] as const) {
      const { next, completed, all } = applyProgress(group.missions, group.saved, event);
      if (JSON.stringify(next) === JSON.stringify(group.saved)) continue;
      await repo.save(userId, group.period, next);
      for (const mission of completed) {
        missionsDone++;
        await payReward(container, userId, mission.reward);
        lines.push("📋 Missão " + label + " cumprida: " + missionLabel(container, mission) + ". Ganhou " + rewardLabel(container, mission.reward) + ".");
      }
      if (all) {
        await payReward(container, userId, group.bonus);
        lines.push("🎉 Todas as missões " + label + " cumpridas! Bônus: " + rewardLabel(container, group.bonus) + ".");
      }
    }
    const step = lifetimeStep(event);
    if (Object.keys(step).length) {
      const total = await repo.get(userId, TOTAL_PERIOD);
      for (const [key, value] of Object.entries(step)) total.progress[key] = (total.progress[key] ?? 0) + value;
      await repo.save(userId, TOTAL_PERIOD, total);
    }
    const fresh = await checkAchievements(container, userId, now);
    await addSeasonPoints(container, userId, seasonPointsOf(event, missionsDone, fresh.length), now);
    for (const entry of fresh) lines.push("🏅 Conquista desbloqueada: " + entry.emoji + " **" + entry.title + "** (" + entry.description.replace(/\.$/, "") + "). Use como título no `" + container.config.discord.prefix + "conquistas`.");
    return lines;
  });
}
