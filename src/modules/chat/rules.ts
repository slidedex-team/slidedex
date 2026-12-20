import { randomInt } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";

/**
 * As regras puras da conversa como motor do jogo: o dia e a semana (horário de Brasília), a sequência de dias, a amizade,
 * os passos de ovo, a Hora do Rush, o Pokémon selvagem do chat e o prêmio da semana.
 */

/** Brasília não tem mais horário de verão: UTC-3 o ano inteiro. */
const BRASILIA_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/** O dia (AAAA-MM-DD) em Brasília. */
export function dayKey(now: number): string {
  return new Date(now - BRASILIA_MS).toISOString().slice(0, 10);
}

export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(day + "T00:00:00Z") + days * DAY_MS).toISOString().slice(0, 10);
}

/** Quando o dia começa (meia-noite de Brasília), em ms. */
export function dayStart(day: string): number {
  return Date.parse(day + "T00:00:00Z") + BRASILIA_MS;
}

/** A semana é a segunda-feira que a abre (AAAA-MM-DD). */
export function weekKey(now: number): string {
  const day = dayKey(now);
  const weekday = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  return shiftDay(day, -weekday);
}

/** Quando a semana acaba: a segunda seguinte, meia-noite de Brasília. */
export function weekEnd(week: string): number {
  return dayStart(shiftDay(week, 7));
}

/** Mensagens que contam num dia para cumprir a meta (e a sequência andar). */
export const CHAT_DAY_GOAL = 5;
/** Amizade que a conversa dá por dia ao primeiro da equipe. */
export const CHAT_FRIENDSHIP_DAILY = 30;
/** Passos de ovo por mensagem (conversando com alguém, o dobro). */
export const CHAT_EGG_STEPS = 64;
/** O stepCounter do jogo: a cada 256 passos sai um ciclo de cada ovo. */
export const EGG_CYCLE_STEPS = 256;

export interface ChatDay {
  day: string;
  dayMessages: number;
  friendshipDay: number;
  streak: number;
  streakDay: string | null;
  bestStreak: number;
  eggSteps: number;
  messages: number;
}

export function emptyChatDay(day: string): ChatDay {
  return { day, dayMessages: 0, friendshipDay: 0, streak: 0, streakDay: null, bestStreak: 0, eggSteps: 0, messages: 0 };
}

/** Mais uma mensagem que contou: o dia vira à meia-noite e, na meta, a sequência anda (ou recomeça se pulou um dia). */
export function countDay(previous: ChatDay | undefined, now: number): { next: ChatDay; completed: boolean } {
  const today = dayKey(now);
  const next: ChatDay = previous?.day === today ? { ...previous } : { ...(previous ?? emptyChatDay(today)), day: today, dayMessages: 0, friendshipDay: 0 };
  next.dayMessages++;
  next.messages++;
  if (next.dayMessages < CHAT_DAY_GOAL || next.streakDay === today) return { next, completed: false };
  next.streak = next.streakDay === shiftDay(today, -1) ? next.streak + 1 : 1;
  next.streakDay = today;
  next.bestStreak = Math.max(next.bestStreak, next.streak);
  return { next, completed: true };
}

/** A sequência que vale agora: quebra se o último dia cumprido foi antes de ontem. */
export function currentStreak(day: ChatDay | undefined, now: number): number {
  if (!day?.streakDay) return 0;
  const today = dayKey(now);
  return day.streakDay === today || day.streakDay === shiftDay(today, -1) ? day.streak : 0;
}

export interface ChatReward {
  money: number;
  items: { item: string; quantity: number }[];
}

/** O prêmio do dia da sequência: dinheiro que cresce até o 9º dia, Rare Candy a cada 7 dias e Master Ball a cada 30. */
export function streakReward(streak: number): ChatReward {
  const items: ChatReward["items"] = [];
  if (streak > 0 && streak % 7 === 0) items.push({ item: "rare-candy", quantity: 1 });
  if (streak > 0 && streak % 30 === 0) items.push({ item: "master-ball", quantity: 1 });
  return { money: 200 + 100 * Math.min(Math.max(streak - 1, 0), 8), items };
}

/** A amizade que a mensagem dá ao primeiro da equipe, sem passar do limite do dia. */
export function friendshipGain(weight: number, multiplier: number, givenToday: number): number {
  return Math.max(0, Math.min(weight * multiplier, CHAT_FRIENDSHIP_DAILY - givenToday));
}

/** Passos de ovo: a cada 256 sai um ciclo de cada ovo que ainda tem (sem ovo, os passos não ficam guardados). */
export function hatchSteps(saved: number, steps: number, cycles: number[]): { steps: number; cycles: number[] } {
  if (!cycles.length) return { steps: 0, cycles: [] };
  let total = saved + steps;
  const next = [...cycles];
  while (total >= EGG_CYCLE_STEPS) {
    total -= EGG_CYCLE_STEPS;
    for (let index = 0; index < next.length; index++) if (next[index]! > 0) next[index]!--;
  }
  return { steps: total, cycles: next };
}

/** Hora do Rush: 40 mensagens que contam, de 3 pessoas ou mais, em 30 minutos. Dura 20 minutos; outra só 3 horas depois. */
export const RUSH_WINDOW_MS = 30 * 60_000;
export const RUSH_MESSAGES = 40;
export const RUSH_PEOPLE = 3;
export const RUSH_MS = 20 * 60_000;
export const RUSH_COOLDOWN_MS = 3 * 3_600_000;

/** Pokémon selvagem do chat: um canal com 2 pessoas ou mais conversando nos últimos 10 minutos, a cada 10 a 18 mensagens. */
export const WILD_WINDOW_MS = 10 * 60_000;
export const WILD_PEOPLE = 2;
export const WILD_MIN_MESSAGES = 10;
export const WILD_MAX_MESSAGES = 18;
/** Um por servidor a cada 10 minutos (3 na Hora do Rush), e ele vai embora em 10 minutos. */
export const WILD_COOLDOWN_MS = 10 * 60_000;
export const WILD_RUSH_COOLDOWN_MS = 3 * 60_000;
export const WILD_TTL_MS = 10 * 60_000;

interface Seen {
  at: number;
  userId: string;
}

const people = (recent: Seen[]) => new Set(recent.map((entry) => entry.userId)).size;

/** O movimento de cada servidor e canal (em memória): decide a Hora do Rush e quando aparece um Pokémon selvagem. */
export class ChatHeat {
  private readonly guilds = new Map<string, { recent: Seen[]; rushUntil: number; nextRush: number; lastWild: number }>();
  private readonly channels = new Map<string, { recent: Seen[]; count: number; threshold: number }>();

  constructor(private readonly rng: Rng) {}

  /**
   * Uma mensagem que contou: se ela começou a Hora do Rush e se chama um Pokémon selvagem no canal. fire false (quem
   * mandou ainda não joga): a mensagem conta, mas o aviso espera a próxima de um jogador em vez de se perder.
   */
  record(guildId: string, channelId: string, userId: string, at: number, fire = true): { rush: boolean; wild: boolean } {
    const guild = this.guilds.get(guildId) ?? { recent: [], rushUntil: 0, nextRush: 0, lastWild: 0 };
    this.guilds.set(guildId, guild);
    guild.recent = guild.recent.filter((entry) => at - entry.at < RUSH_WINDOW_MS);
    guild.recent.push({ at, userId });
    let rush = false;
    if (fire && at >= guild.nextRush && guild.recent.length >= RUSH_MESSAGES && people(guild.recent) >= RUSH_PEOPLE) {
      guild.rushUntil = at + RUSH_MS;
      guild.nextRush = at + RUSH_COOLDOWN_MS;
      guild.recent = [];
      rush = true;
    }
    const rushing = at < guild.rushUntil;
    const channel = this.channels.get(channelId) ?? { recent: [], count: 0, threshold: this.threshold(rushing) };
    this.channels.set(channelId, channel);
    channel.recent = channel.recent.filter((entry) => at - entry.at < WILD_WINDOW_MS);
    channel.recent.push({ at, userId });
    channel.count++;
    const cooldown = rushing ? WILD_RUSH_COOLDOWN_MS : WILD_COOLDOWN_MS;
    const wild = fire && channel.count >= channel.threshold && people(channel.recent) >= WILD_PEOPLE && at - guild.lastWild >= cooldown;
    if (wild) {
      guild.lastWild = at;
      channel.count = 0;
      channel.threshold = this.threshold(rushing);
    }
    return { rush, wild };
  }

  /** Até quando vai a Hora do Rush do servidor (undefined: não está em uma). */
  rushUntil(guildId: string, now: number): number | undefined {
    const until = this.guilds.get(guildId)?.rushUntil ?? 0;
    return now < until ? until : undefined;
  }

  /** A Hora do Rush do servidor para guardar (até quando vale e quando pode começar outra). */
  rushState(guildId: string): { rushUntil: number; nextRush: number } {
    const guild = this.guilds.get(guildId);
    return { rushUntil: guild?.rushUntil ?? 0, nextRush: guild?.nextRush ?? 0 };
  }

  /** Depois de reiniciar: volta a Hora do Rush guardada. */
  restoreRush(guildId: string, state: { rushUntil: number; nextRush: number }): void {
    const guild = this.guilds.get(guildId) ?? { recent: [], rushUntil: 0, nextRush: 0, lastWild: 0 };
    guild.rushUntil = Math.max(guild.rushUntil, state.rushUntil);
    guild.nextRush = Math.max(guild.nextRush, state.nextRush);
    this.guilds.set(guildId, guild);
  }

  /** Mensagens que contaram no servidor na última meia hora e de quantas pessoas (para mostrar quanto falta para o Rush). */
  warmth(guildId: string, now: number): { messages: number; people: number } {
    const recent = (this.guilds.get(guildId)?.recent ?? []).filter((entry) => now - entry.at < RUSH_WINDOW_MS);
    return { messages: recent.length, people: people(recent) };
  }

  private threshold(rushing: boolean): number {
    const min = rushing ? Math.ceil(WILD_MIN_MESSAGES / 2) : WILD_MIN_MESSAGES;
    const max = rushing ? Math.ceil(WILD_MAX_MESSAGES / 2) : WILD_MAX_MESSAGES;
    return min + randomInt(this.rng, max - min + 1);
  }
}

export interface WildEntry {
  dex: number;
  /** O menor nível em que ele aparece no jogo. */
  min: number;
  /** Quantas vagas de encontro ele tem nos mapas (os comuns aparecem mais). */
  weight: number;
}

type EncounterTables = Record<string, { mons: { min: number; species: string }[] } | undefined> | null;

/** Os Pokémon selvagens do FireRed (mato, água, pesca e Rock Smash de todos os mapas), com o peso de cada um. */
export function wildPool(maps: { encounters: EncounterTables }[], dexOf: (constant: string) => number | undefined): WildEntry[] {
  const pool = new Map<number, WildEntry>();
  for (const map of maps) {
    for (const table of Object.values(map.encounters ?? {})) {
      for (const mon of table?.mons ?? []) {
        const dex = dexOf(mon.species);
        if (!dex) continue;
        const entry = pool.get(dex) ?? { dex, min: mon.min, weight: 0 };
        entry.min = Math.min(entry.min, mon.min);
        entry.weight++;
        pool.set(dex, entry);
      }
    }
  }
  return [...pool.values()].sort((a, b) => a.dex - b.dex);
}

export function pickWild(pool: WildEntry[], rng: Rng): WildEntry {
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = randomInt(rng, total);
  for (const entry of pool) {
    if (roll < entry.weight) return entry;
    roll -= entry.weight;
  }
  return pool[pool.length - 1]!;
}

/** O nível acompanha a equipe de quem clicou (1 a 4 abaixo do mais forte), sem ficar abaixo do nível dele no jogo. */
export function wildLevel(min: number, partyMax: number, rng: Rng): number {
  return Math.min(100, Math.max(2, min, partyMax - 1 - randomInt(rng, 4)));
}

/** Pontos mínimos na semana para entrar no pódio. */
export const WEEK_MIN_POINTS = 30;
export const WEEK_PRIZES: ChatReward[] = [
  { money: 10_000, items: [{ item: "rare-candy", quantity: 3 }] },
  { money: 5_000, items: [{ item: "rare-candy", quantity: 2 }] },
  { money: 2_500, items: [{ item: "rare-candy", quantity: 1 }] },
];

/** O pódio da semana: os 3 com mais pontos (com o mínimo); empate fica com quem chegou antes no ranking (a ordem dada). */
export function weekWinners<T extends { points: number }>(rows: T[]): (T & { place: number; prize: ChatReward })[] {
  return [...rows]
    .filter((row) => row.points >= WEEK_MIN_POINTS)
    .sort((a, b) => b.points - a.points)
    .slice(0, WEEK_PRIZES.length)
    .map((row, index) => ({ ...row, place: index + 1, prize: WEEK_PRIZES[index]! }));
}
