import type { Container } from "../../core/container.js";
import { currentHpOf, maxHpOf } from "../../domain/evolution/stats.js";
import type { CampaignRow } from "../../db/schema.js";
import type { Activity } from "../activity/activity.js";
import type { Spot } from "../activity/links.js";
import { currentStreak, weekKey } from "../chat/rules.js";
import { achievementStats, currentMissions } from "../missions/service.js";
import type { Mission, MissionProgress } from "../missions/rules.js";
import { seasonKey } from "../season/rules.js";
import type { SiteFeedEvent, SiteMission, SiteProfile } from "./SiteSync.js";
import { regionOf } from "../../db/saves.js";
import { metPlaceLabel } from "../pokemon/metLocation.js";

const siteMissions = (group: { missions: Mission[]; saved: MissionProgress }, periodo: SiteMission["periodo"]): SiteMission[] =>
  group.missions.map((mission) => ({
    id: mission.id,
    periodo,
    kind: mission.kind,
    target: mission.target,
    progress: Math.min(mission.target, group.saved.progress[mission.id] ?? 0),
    done: group.saved.done.includes(mission.id),
    ...(mission.type ? { type: mission.type } : {}),
    ...(mission.species !== undefined ? { species: mission.species } : {}),
  }));

/** O perfil público do site a partir do banco: o cartão de treinador, a equipe, as conquistas, a Pokédex e o chat. */
export async function siteProfile(container: Container, row: CampaignRow, now = Date.now()): Promise<SiteProfile> {
  const userId = row.userId;
  const [[stats], trainer, party, unlocked, progress, dex, chat, missions] = await Promise.all([
    container.trainers.rankingStats(userId),
    container.trainers.find(userId),
    container.game.party(userId),
    container.missions?.achievements(userId) ?? Promise.resolve([]),
    achievementStats(container, userId),
    container.pokedex?.get(userId),
    container.chat?.player(userId),
    container.missions ? currentMissions(container, userId, now) : undefined,
  ]);
  const week = weekKey(now);
  const points = (await container.chat?.pointsOf(userId, week)) ?? [];
  const season = seasonKey(now);
  const seasonPoints = (await container.seasons?.of(userId, season)) ?? 0;
  const { userId: _id, female: _female, look: _look, chatWeek: _chat, season: _season, ...ranking } = stats ?? {
    userId,
    female: false,
    money: 0,
    playMs: 0,
    caught: 0,
    seen: 0,
    shinies: 0,
    badges: 0,
    hallOfFame: 0,
    firstHallOfFameMs: null,
    firstHallOfFameAt: null,
    pokemonJump: 0,
    dodrio: 0,
    berryCrush: 0,
    steps: 0,
    linkWins: 0,
    linkLosses: 0,
    linkDraws: 0,
  };
  const first = row.state.hallOfFame?.[0];
  return {
    trainerId: trainer?.trainerId ?? 0,
    startedAt: trainer?.createdAt.getTime() ?? row.updatedAt.getTime(),
    ranking,
    title: trainer?.title ?? null,
    achievements: unlocked.map((entry) => entry.id),
    progress,
    chat: { week, points: Object.fromEntries(points.map((entry) => [entry.guildId, entry.points])), streak: currentStreak(chat, now) },
    season: { key: season, points: seasonPoints },
    team: party.slice(0, 6).map(({ data }) => {
      const egg = Boolean(data.isEgg);
      return {
        species: data.species,
        level: data.level,
        hp: egg ? 0 : currentHpOf(container.gameData, data),
        maxHp: egg ? 0 : maxHpOf(container.gameData, data),
        ...(data.nickname && !egg ? { nickname: data.nickname } : {}),
        ...(data.form && data.form !== "default" && !egg ? { form: data.form } : {}),
        ...(data.shiny && !egg ? { shiny: true } : {}),
        ...(egg ? { egg: true } : {}),
      };
    }),
    caught: [...(dex?.caught ?? [])].sort((a, b) => a - b),
    ...(first ? { champion: { at: first.at, ...(first.playMs !== undefined ? { playMs: first.playMs } : {}), species: first.mons.map((mon) => mon.species) } } : {}),
    ...(missions ? { missions: { day: missions.daily.period.slice(2), week: missions.weekly.period.slice(2), list: [...siteMissions(missions.daily, "dia"), ...siteMissions(missions.weekly, "semana")] } } : {}),
  };
}

/** O acontecimento do canal de atividade como o "Acontecendo" do site guarda (sem o que não vale aviso lá). */
export function siteFeedEvent(event: Activity, now = Date.now(), spot?: Spot): SiteFeedEvent | undefined {
  const at = now;
  switch (event.kind) {
    case "caught":
    case "received":
    case "hatched": {
      if (event.pokemon.isEgg && event.kind !== "hatched") return undefined;
      const tipo = event.kind === "caught" ? "captura" : event.kind === "received" ? "recebeu" : "ovo";
      return { at, tipo, userId: event.userId, especie: event.pokemon.species, nivel: event.pokemon.level, ...(event.pokemon.shiny ? { shiny: true } : {}), ...(event.pokemon.metLocation ? { lugar: metPlaceLabel(event.pokemon.metLocation) } : {}), ...(spot ? { ponto: { mapa: spot.map, x: spot.x, y: spot.y } } : {}) };
    }
    case "evolved":
      return { at, tipo: "evolucao", userId: event.userId, de: event.from.species, para: event.to.species };
    case "badge":
      return { at, tipo: "insignia", userId: event.userId, insignia: event.badge, ...(regionOf(event.userId) === "hoenn" ? { regiao: "hoenn" as const } : {}) };
    case "hall-of-fame":
      return { at, tipo: "campeao", userId: event.userId, vezes: event.count, especies: event.species };
    case "traded":
      return { at, tipo: "troca", a: { userId: event.a.userId, especie: event.a.pokemon.species }, b: { userId: event.b.userId, especie: event.b.pokemon.species } };
    case "trainer-battle":
      return event.victory && !event.tower ? { at, tipo: "treinador", userId: event.userId, treinador: event.trainer } : undefined;
    case "link-battle":
      return { at, tipo: "batalha", formato: event.format, vencedores: event.winners, perdedores: event.losers, empate: event.draw };
    case "achievement":
      return { at, tipo: "conquista", userId: event.userId, titulo: event.title };
    default:
      return undefined;
  }
}
