import { mapLabel } from "../modules/campaign/world.js";
import { weekEnd, weekKey } from "../modules/chat/rules.js";
import type { RankingStats } from "../db/repositories/TrainerRepository.js";
import { ACHIEVEMENTS, type AchievementStats } from "../modules/missions/rules.js";
import { rankEntries, rankingCategory } from "../modules/ranking/ranking.js";
import { seasonEnd, seasonKey } from "../modules/season/rules.js";
import type { SiteContext } from "./context.js";
import type { IconName } from "./icons.js";
import { photoOf, visualOf, type PlayerRecord } from "./players.js";
import { isOnline, playerStatus } from "./status.js";
import { badgesOf, type SiteViews } from "./views.js";

/** As abas do ranking do site (só as que têm dado de verdade aparecem). */
const TABS: { id: string; label: string }[] = [
  { id: "season", label: "Temporada" },
  { id: "chat-week", label: "Semana do chat" },
  { id: "pokedex", label: "Pokédex" },
  { id: "badges", label: "Insígnias" },
  { id: "steps", label: "Passos" },
  { id: "hall-of-fame", label: "Hall of Fame" },
];

/** O ícone de cada conquista no site (no Discord é um emoji) e de qual número sai o progresso. */
const ACHIEVEMENT_KIND: Record<string, { icon: IconName; stat: keyof AchievementStats; unit?: number }> = {
  caught: { icon: "book-open", stat: "caught" },
  badge: { icon: "shield", stat: "badges" },
  champion: { icon: "crown", stat: "hallOfFame" },
  shiny: { icon: "sparkles", stat: "shinies" },
  hatch: { icon: "egg", stat: "hatched" },
  streak: { icon: "flame", stat: "bestStreak" },
  chat: { icon: "message-square-quote", stat: "chatMessages" },
  missions: { icon: "check", stat: "missions" },
  play: { icon: "clock", stat: "playMs", unit: 3_600_000 },
  podium: { icon: "trophy", stat: "podiums" },
  win: { icon: "trophy", stat: "wins" },
  tournament: { icon: "trophy", stat: "tournaments" },
  "tournament-final": { icon: "trophy", stat: "finals" },
  link: { icon: "swords", stat: "linkWins" },
  "sighting-1": { icon: "star", stat: "sightingWins" },
  sighting: { icon: "star", stat: "sightings" },
  outbreak: { icon: "sprout", stat: "outbreak" },
};

/** Os pontos do chat nesta semana nos servidores do site (os de outra semana já não valem). */
function chatPoints(record: PlayerRecord, guilds: string[], now: number): number {
  const chat = record.profile?.chat;
  if (!chat || chat.week !== weekKey(now)) return 0;
  return Object.entries(chat.points).reduce((sum, [guild, points]) => sum + (!guilds.length || guilds.includes(guild) ? points : 0), 0);
}

/** Os pontos da temporada deste mês (os de outro mês já não valem). */
function seasonPoints(record: PlayerRecord, now: number): number {
  const season = record.profile?.season;
  return season && season.key === seasonKey(now) ? season.points : 0;
}

function statsOf(record: PlayerRecord, guilds: string[], now: number): RankingStats | undefined {
  const profile = record.profile;
  if (!profile) return undefined;
  return { userId: record.userId, female: record.female, ...profile.ranking, badges: badgesOf(record).filter(Boolean).length, chatWeek: chatPoints(record, guilds, now), season: seasonPoints(record, now) };
}

const playTime = (ms: number) => {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return Math.floor(minutes / 60) + "h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") + "min" : "");
};

/** O perfil público, o ranking e quem tem cada Pokémon, sempre com os nomes que quem vê pode ver. */
export function createCommunity(ctx: SiteContext, views: SiteViews) {
  const { catalog, players } = ctx;
  const guilds = () => ctx.memberGuilds;

  /** Quem quem está vendo enxerga com nome (ele mesmo e quem divide algum servidor com ele). */
  const visible = (viewer: string | undefined) => {
    const mine = ctx.guildsOf(viewer);
    return players.all().filter((record) => record.name && ctx.shares(record, viewer, mine));
  };

  const findByName = (name: string, viewer: string | undefined) => {
    const wanted = name.toLowerCase();
    return visible(viewer).find((record) => record.name.toLowerCase() === wanted);
  };

  /** A posição de alguém num ranking entre quem quem vê enxerga. */
  const position = (categoryId: string, record: PlayerRecord, among: PlayerRecord[], now: number) => {
    const stats = among.flatMap((entry) => statsOf(entry, guilds(), now) ?? []);
    return rankEntries(rankingCategory(categoryId), stats).find((entry) => entry.stats.userId === record.userId)?.position ?? null;
  };

  function profile(record: PlayerRecord, viewer: string | undefined, now = Date.now()) {
    const data = record.profile;
    const among = visible(viewer);
    const entry = views.playerEntry(record, viewer, ctx.guildsOf(viewer), now);
    const unlocked = new Set(data?.achievements ?? []);
    return {
      nome: record.name,
      voce: viewer === record.userId,
      menina: record.female,
      foto: photoOf(record),
      ...(visualOf(record) ? { visual: visualOf(record) } : {}),
      online: isOnline(record, now),
      atualizado: record.updatedAt,
      lugar: mapLabel(record.state.map),
      ...playerStatus(catalog.world, record),
      jogador: entry ?? null,
      insignias: badgesOf(record),
      ...(data
        ? {
            treinador: {
              id: String(data.trainerId).padStart(5, "0"),
              titulo: ACHIEVEMENTS.find((entry) => entry.id === data.title)?.title ?? null,
              campeao: data.ranking.hallOfFame > 0,
              dinheiro: data.ranking.money,
              pokedex: data.ranking.caught,
              tempo: playTime(data.ranking.playMs),
              comecou: data.startedAt,
            },
            equipe: data.team.map((mon) => {
              const species = catalog.data.species(mon.species);
              return mon.egg
                ? { ovo: true, nome: "Ovo", nivel: 0, hp: 0, max: 0 }
                : { especie: species?.name ?? "", nome: mon.nickname || species?.displayName || "#" + mon.species, especieNome: species?.displayName ?? "", nivel: mon.level, hp: mon.hp, max: mon.maxHp, ...(mon.form ? { forma: mon.form } : {}), ...(mon.shiny ? { shiny: true } : {}) };
            }),
            placar: {
              passos: data.ranking.steps,
              capturados: data.ranking.caught,
              vitorias: data.ranking.linkWins,
              derrotas: data.ranking.linkLosses,
              semana: chatPoints(record, guilds(), now),
              sequencia: data.chat.streak,
              posicoes: { passos: position("steps", record, among, now), pokedex: position("pokedex", record, among, now), semana: position("chat-week", record, among, now) },
            },
            conquistas: ACHIEVEMENTS.map((entry) => {
              const [prefix = "", goalText] = entry.id.split("-");
              const kind = ACHIEVEMENT_KIND[entry.id] ?? ACHIEVEMENT_KIND[prefix] ?? { icon: "star" as IconName, stat: "caught" as const };
              const goal = Number(goalText) || 1;
              const value = Math.floor((data.progress[kind.stat] ?? 0) / (kind.unit ?? 1));
              return { id: entry.id, nome: entry.title, descricao: entry.description, icone: kind.icon, tem: unlocked.has(entry.id), valor: Math.min(value, goal), meta: goal, titulo: entry.id === data.title };
            }),
          }
        : {}),
    };
  }

  function ranking(viewer: string | undefined, categoryId: string | undefined, now = Date.now()) {
    const among = visible(viewer);
    const stats = among.flatMap((record) => statsOf(record, guilds(), now) ?? []);
    const tabs = TABS.filter((tab) => stats.some((entry) => rankingCategory(tab.id).include(entry)));
    const chosen = tabs.find((tab) => tab.id === categoryId) ?? tabs[0];
    const week = weekKey(now);
    const base = { abas: tabs, semanaFecha: weekEnd(week), temporadaFecha: seasonEnd(seasonKey(now)) };
    if (!chosen) return { ...base, aba: null, lista: [], voce: null };
    const category = rankingCategory(chosen.id);
    const ranked = rankEntries(category, stats);
    const byId = new Map(among.map((record) => [record.userId, record]));
    const lista = ranked.slice(0, 100).map((entry) => {
      const record = byId.get(entry.stats.userId)!;
      const champion = record.profile?.champion;
      return {
        posicao: entry.position,
        nome: record.name,
        menina: record.female,
        foto: photoOf(record),
        ...(visualOf(record) ? { visual: visualOf(record) } : {}),
        online: isOnline(record, now),
        voce: record.userId === viewer,
        valor: category.value(entry.stats),
        curto: category.short(entry.stats),
        numero: chosen.id === "chat-week" ? (entry.stats.chatWeek ?? 0) : chosen.id === "pokedex" ? entry.stats.caught : chosen.id === "badges" ? entry.stats.badges : chosen.id === "steps" ? entry.stats.steps : 0,
        detalhe: detailOf(chosen.id, entry.stats, record),
        ...(chosen.id === "hall-of-fame" && champion ? { equipe: champion.species.map((dex) => catalog.data.species(dex)?.name ?? "").filter(Boolean) } : {}),
      };
    });
    const mine = ranked.find((entry) => entry.stats.userId === viewer);
    return { ...base, aba: chosen.id, lista, voce: mine ? { posicao: mine.position, valor: category.value(mine.stats) } : null };
  }

  /** Quantas pessoas já capturaram cada espécie (só o número, sem nomes) e o total do servidor. */
  function dexOwners(): { porEspecie: Record<number, number>; total: number } {
    const counts: Record<number, number> = {};
    for (const record of players.all()) for (const dex of record.profile?.caught ?? []) counts[dex] = (counts[dex] ?? 0) + 1;
    return { porEspecie: counts, total: Object.keys(counts).length };
  }

  /** A lista de treinadores (página Jogadores e busca): quem quem vê enxerga, com a foto, as insígnias e a Pokédex. */
  function trainers(viewer: string | undefined, now = Date.now()) {
    return visible(viewer)
      .map((record) => {
        const data = record.profile;
        return {
          nome: record.name,
          voce: viewer === record.userId,
          menina: record.female,
          foto: photoOf(record),
          ...(visualOf(record) ? { visual: visualOf(record) } : {}),
          online: isOnline(record, now),
          atualizado: record.updatedAt,
          lugar: mapLabel(record.state.map),
          insignias: badgesOf(record).filter(Boolean).length,
          pokedex: data?.ranking.caught ?? 0,
          titulo: ACHIEVEMENTS.find((entry) => entry.id === data?.title)?.title ?? null,
          campeao: (data?.ranking.hallOfFame ?? 0) > 0,
        };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || b.atualizado - a.atualizado);
  }

  return { profile, ranking, findByName, visible, dexOwners, trainers };
}

/** A linha de baixo de cada um no ranking (a sequência do chat, os vistos, o Hall of Fame, a data de campeão). */
function detailOf(tab: string, stats: RankingStats, record: PlayerRecord): string {
  const streak = record.profile?.chat.streak ?? 0;
  const champion = record.profile?.champion;
  if (tab === "chat-week") return streak ? "sequência de " + streak + (streak === 1 ? " dia" : " dias") : "";
  if (tab === "pokedex") return stats.seen + " vistos";
  if (tab === "badges") return stats.hallOfFame ? "Hall of Fame" : "";
  if (tab === "steps") return "";
  if (tab === "hall-of-fame" && champion) return "Campeão em " + new Date(champion.at).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" });
  return "";
}

export type SiteCommunity = ReturnType<typeof createCommunity>;
