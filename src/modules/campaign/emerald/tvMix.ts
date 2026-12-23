import { hasFlag, setFlag, type ScriptHost } from "../script.js";
import { resetContestLady } from "./contestLady.js";
import type { Trend } from "./trend.js";
import { resetLady, type Lady } from "./lilycoveLady.js";
import { resetOldMan, type OldMan } from "./mauvilleMan.js";
import { random16 } from "./random.js";
import { mixTrends, trendsOf } from "./trend.js";
import { compactShows, hideUnseen, LAST_SLOT, NEWS_COUNT, NORMAL_SLOTS, recordMixSlot, tvOf, type PokeNews } from "./tv.js";
import type { TvShow } from "./tvShows.js";
import type { SavedApprentice } from "./apprentice.js";
import { mixTower, type TowerRecord } from "./towerFriends.js";

/** A mistura de registros (record_mixing.c), que no bot é com os outros treinadores do servidor: programas de TV, notícias e frases da moda. */

export interface TrainerRecords {
  userId: string;
  name: string;
  shows: TvShow[];
  /** Só de quem jogou há pouco: as contagens de um save parado não andam. */
  news: PokeNews[];
  trends: Trend[];
  /** hallRecords: as maiores sequências no Battle Frontier. */
  frontier?: Record<string, number>;
  lady?: Lady;
  oldMan?: OldMan;
  /** towerPlayer: a equipe do último desafio na Battle Tower. */
  tower?: TowerRecord;
  /** apprentices e playerApprentice.saveId */
  apprentices?: { saved: (SavedApprentice | null)[]; slot: number };
}

const MIX_EVERY_MS = 3_600_000;
/** Quantos programas recebidos ficam na memória, para não passarem de novo. */
const RECEIVED_MAX = 300;

/** Um programa que o próprio treinador fez (os recebidos têm "<jogador>:<número>"). */
const isOwn = (show: TvShow) => !show.id.includes(":");

/** ReceiveTvShowsData, ReceivePokeNewsData, ReceiveDewfordTrendData, ReceiveOldManData e ReceiveLilycoveLadyData. Fora do Record Corner (atCorner), no máximo uma vez por hora. */
export async function mixRecords(host: ScriptHost, atCorner = false): Promise<void> {
  const { state } = host;
  const tv = tvOf(state);
  const now = host.clock?.() ?? Date.now();
  if (!atCorner && tv.mixedAt !== undefined && now - tv.mixedAt < MIX_EVERY_MS) return;
  const friends = await host.serverRecords?.();
  if (!friends) return;
  tv.mixedAt = now;
  if (!friends.length) return;
  setFlag(state, "FLAG_SYS_MIX_RECORD");
  mixShows(host, friends);
  resetContestLady(host);
  hideUnseen(state, (await host.seenSpecies?.()) ?? new Set());
  for (const { kind, days } of friends.flatMap((friend) => friend.news)) {
    if (tv.news.length < NEWS_COUNT && !tv.news.some((news) => news.kind === kind)) tv.news.push({ kind, days, state: hasFlag(state, "FLAG_SYS_GAME_CLEAR") ? "upcoming" : "inactive" });
  }
  const trends = friends.map((friend) => friend.trends).filter((list) => list.length);
  if (trends.length) {
    trendsOf(host);
    mixTrends(state, trends);
  }
  mixPeople(host, friends);
  mixTower(host, friends);
}

/** O velhinho de Mauville e a lady de Lilycove de outro treinador vêm no lugar dos do jogador. */
function mixPeople(host: ScriptHost, friends: readonly TrainerRecords[]): void {
  const pick = <T>(list: readonly T[]): T | undefined => (list.length ? list[random16(host) % list.length] : undefined);
  const oldMan = pick(friends.flatMap((friend) => friend.oldMan ?? []));
  if (oldMan) host.state.oldMan = resetOldMan(structuredClone(oldMan));
  // a Contest Lady ainda não é deste save
  const lady = pick(friends.flatMap((friend) => (friend.lady && friend.lady.id !== 2 ? friend.lady : [])));
  if (lady) host.state.lady = resetLady(structuredClone(lady));
}

function mixShows(host: ScriptHost, friends: readonly TrainerRecords[]): void {
  const tv = tvOf(host.state);
  // os de outros treinadores que já passaram dão lugar aos novos
  tv.shows = tv.shows.map((show) => (show && !isOwn(show) && !show.active ? null : show));
  compactShows(tv);
  const received = (tv.received ??= []);
  const known = new Set(received);
  const shared = friends.map((friend) =>
    friend.shows
      // DeactivateAllNormalTVShows: os normais vão mesmo sem o dono ter assistido; o surto, só depois
      .filter((show) => isOwn(show) && (show.kind !== "MASS_OUTBREAK" || !show.active))
      .map((show) => ({ ...show, name: friend.name, id: friend.userId + ":" + show.id }))
      .filter((show) => !known.has(show.id)),
  );
  // um de cada treinador por vez, deixando 5 espaços para os programas do jogador (DeleteExcessMixedShows)
  let room = tv.shows.slice(NORMAL_SLOTS, LAST_SLOT).filter((show) => !show).length - NORMAL_SLOTS;
  for (let round = 0; room > 0 && shared.some((list) => list.length > round); round++) {
    for (const list of shared) {
      const show = list[round];
      const slot = show && room > 0 ? recordMixSlot(tv) : undefined;
      if (!show || slot === undefined) continue;
      tv.shows[slot] = { ...show, active: true, ...(show.kind === "MASS_OUTBREAK" ? { days: 1 } : {}) };
      received.push(show.id);
      room--;
    }
  }
  tv.received = received.slice(-RECEIVED_MAX);
}
