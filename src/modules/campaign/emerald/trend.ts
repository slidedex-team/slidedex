import { hasFlag, setFlag, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { random16 } from "./random.js";
import { putRecordMixShow } from "./tv.js";
import { randomWord } from "./vocabulary.js";

/** dewford_trend.c: a frase da moda de Dewford e as outras quatro que disputam o lugar dela. */

export interface Trend {
  words: [string, string];
  trendiness: number;
  max: number;
  gaining: boolean;
  rand: number;
}

const SAVED_TRENDS = 5;

type Host = Pick<ScriptHost, "state" | "rng" | "world">;

/** SeedTrendRng */
function seeded(host: Host, words: [string, string], gaining: boolean): Trend {
  let rand = random16(host) % 98;
  if (rand > 50) {
    rand = random16(host) % 98;
    if (rand > 80) rand = random16(host) % 98;
  }
  return { words, gaining, max: rand + 30, trendiness: (random16(host) % (rand + 1)) + 30, rand: random16(host) };
}

/** CompareTrends com SORT_MODE_NORMAL: o empate é no cara ou coroa. */
function trendier(host: Host, a: Trend, b: Trend): boolean {
  if (a.trendiness !== b.trendiness) return a.trendiness > b.trendiness;
  if (a.max !== b.max) return a.max > b.max;
  return (random16(host) & 1) === 1;
}

/** SortTrends */
function sortTrends(host: Host, trends: Trend[]): void {
  for (let i = 0; i < trends.length; i++) {
    for (let j = i + 1; j < trends.length; j++) if (trendier(host, trends[j]!, trends[i]!)) [trends[i], trends[j]] = [trends[j]!, trends[i]!];
  }
}

const samePhrase = (a: readonly string[], b: readonly string[]) => a.every((word, index) => word.toUpperCase() === b[index]!.toUpperCase());

/** InitDewfordTrend: as cinco frases de um jogo novo (a primeira vez que alguém pergunta por elas). */
export function trendsOf(host: Host): Trend[] {
  if (host.state.trends) return host.state.trends;
  const trends = Array.from({ length: SAVED_TRENDS }, () => {
    const first = randomWord(host, "CONDITIONS");
    const second = randomWord(host, random16(host) & 1 ? "LIFESTYLE" : "HOBBIES");
    return seeded(host, [first, second], (random16(host) & 1) === 1);
  });
  sortTrends(host, trends);
  return (host.state.trends = trends);
}

/** UpdateDewfordTrendPerDay */
export function updateTrendsPerDay(host: Host, days: number): void {
  if (days <= 0) return;
  const trends = trendsOf(host);
  for (const trend of trends) {
    let rand = days * 5;
    if (!trend.gaining) {
      if (trend.trendiness >= (rand & 0xffff)) {
        trend.trendiness -= rand;
        if (trend.trendiness === 0) trend.gaining = true;
        continue;
      }
      rand -= trend.trendiness;
      trend.trendiness = 0;
      trend.gaining = true;
    }
    const trendiness = trend.trendiness + rand;
    if ((trendiness & 0xffff) > trend.max) {
      const left = trendiness % trend.max;
      // trend->gainingTrendiness = trendiness ^ 1 num campo de 1 bit
      trend.gaining = ((Math.floor(trendiness / trend.max) ^ 1) & 1) === 1;
      trend.trendiness = trend.gaining ? left : trend.max - left;
    } else {
      trend.trendiness = trendiness;
      if (trend.trendiness === trend.max) trend.gaining = false;
    }
  }
  sortTrends(host, trends);
}

/** TrySetTrendyPhrase: verdadeiro quando a frase nova virou a da moda. Perdendo para as outras, vai para a TV. */
export function setTrendyPhrase(host: ScriptHost, words: [string, string]): boolean {
  const { state } = host;
  const trends = trendsOf(host);
  if (trends.some((trend) => samePhrase(words, trend.words))) return false;
  if (!hasFlag(state, "FLAG_SYS_CHANGED_DEWFORD_TREND")) {
    setFlag(state, "FLAG_SYS_CHANGED_DEWFORD_TREND");
    if (!hasFlag(state, "FLAG_SYS_MIX_RECORD")) {
      trends[0]!.words = words;
      return true;
    }
  }
  const trend = seeded(host, words, true);
  const beaten = trends.findIndex((other) => trendier(host, trend, other));
  const place = beaten < 0 ? SAVED_TRENDS - 1 : beaten;
  if (beaten < 0) trends[place] = trend;
  else state.trends = [...trends.slice(0, place), trend, ...trends.slice(place, -1)];
  if (place === SAVED_TRENDS - 1) putRecordMixShow(host, "TREND_WATCHER", () => ({ female: host.female, words: [...words] }));
  return place === 0;
}

/** ReceiveDewfordTrendData: das frases de todos, as cinco mais na moda. */
export function mixTrends(state: CampaignState, received: readonly (readonly Trend[])[]): void {
  const pool: Trend[] = [];
  for (const trend of [...(state.trends ?? []), ...received.flat()]) {
    const same = pool.findIndex((other) => samePhrase(other.words, trend.words));
    if (same < 0) pool.push(structuredClone(trend));
    else if (pool[same]!.trendiness < trend.trendiness) pool[same] = structuredClone(trend);
  }
  // SORT_MODE_FULL
  const rank = (a: Trend, b: Trend) => b.trendiness - a.trendiness || b.max - a.max || b.rand - a.rand || b.words[0].localeCompare(a.words[0]) || b.words[1].localeCompare(a.words[1]);
  if (pool.length >= SAVED_TRENDS) state.trends = pool.sort(rank).slice(0, SAVED_TRENDS);
}

/** IsTrendyPhraseBoring */
export function trendIsBoring(host: Host): boolean {
  const [first, second] = trendsOf(host) as [Trend, Trend];
  return first.trendiness - second.trendiness <= 1 && !first.gaining && second.gaining;
}
