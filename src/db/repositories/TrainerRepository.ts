import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { atomically } from "../atomic.js";
import { selectRows, type Database } from "../client.js";
import { jsonArray } from "../sql.js";
import { discordId, saveKey, saveOwner } from "../saves.js";
import { trainers, type TrainerRow } from "../schema.js";
import { lookCode } from "../../modules/look/catalog.js";

/** Pausa maior que isso não conta como tempo de jogo (o jogador saiu); até ela, lendo, andando ou pensando, conta. */
export const PLAY_GAP_MS = 5 * 60_000;

export class TrainerRepository {
  constructor(private readonly db: Database) {}

  /** Várias gravações (de qualquer repositório do mesmo banco) que só valem juntas: ver db/atomic.ts. */
  atomic<T>(task: () => Promise<T>): Promise<T> {
    return atomically(this.db, task);
  }

  async find(userId: string): Promise<TrainerRow | undefined> {
    const row = await this.db.query.trainers.findFirst({ where: eq(trainers.userId, saveKey(userId)) });
    return row && { ...row, userId: saveOwner(row.userId) };
  }

  async create(userId: string, ids: { trainerId: number; secretId: number }, profile: TrainerProfile): Promise<TrainerRow> {
    const [row] = await this.db
      .insert(trainers)
      .values({ userId: saveKey(userId), trainerId: ids.trainerId, secretId: ids.secretId, gender: profile.gender, clockOffset: profile.clockOffset, createdAt: new Date() })
      .onConflictDoNothing()
      .returning();
    return row ? { ...row, userId: saveOwner(row.userId) } : (await this.find(userId))!;
  }

  /** Marca uma ação do jogador: o tempo desde a anterior entra no tempo de jogo se a pausa foi curta. */
  async touch(userId: string, now = Date.now()): Promise<void> {
    await this.db
      .update(trainers)
      .set({
        playMs: sql`${trainers.playMs} + CASE WHEN ${trainers.lastActiveAt} IS NOT NULL AND ${now}::bigint - ${trainers.lastActiveAt} BETWEEN 0 AND ${PLAY_GAP_MS} THEN ${now}::bigint - ${trainers.lastActiveAt} ELSE 0 END`,
        lastActiveAt: now,
      })
      .where(eq(trainers.userId, saveKey(userId)));
  }

  /**
   * Tempo andando na viagem (de from a to): entra no tempo de jogo sem contar duas vezes o que o touch já contou
   * (só o que passou depois da última ação), e o relógio de atividade vai até o último passo.
   */
  async creditTravel(userId: string, from: number, to: number): Promise<void> {
    if (!(to > from)) return;
    await this.db
      .update(trainers)
      .set({
        playMs: sql`${trainers.playMs} + GREATEST(0, ${Math.round(to)}::bigint - GREATEST(${Math.round(from)}::bigint, COALESCE(${trainers.lastActiveAt}, 0)))`,
        lastActiveAt: sql`GREATEST(COALESCE(${trainers.lastActiveAt}, 0), ${Math.round(to)}::bigint)`,
      })
      .where(eq(trainers.userId, saveKey(userId)));
  }

  /** Garante pelo menos esse tempo de jogo (a estimativa de quem jogou antes do relógio novo). */
  async raisePlayMs(userId: string, atLeast: number): Promise<void> {
    await this.db
      .update(trainers)
      .set({ playMs: sql`GREATEST(${trainers.playMs}, ${Math.max(0, Math.round(atLeast))}::bigint)` })
      .where(eq(trainers.userId, saveKey(userId)));
  }

  async select(userId: string, pokemonId: number | null): Promise<void> {
    await this.db.update(trainers).set({ selectedPokemonId: pokemonId }).where(eq(trainers.userId, saveKey(userId)));
  }

  async setProfile(userId: string, profile: TrainerProfile): Promise<void> {
    await this.db.update(trainers).set(profile).where(eq(trainers.userId, saveKey(userId)));
  }

  async setClock(userId: string, clockOffset: number): Promise<void> {
    await this.db.update(trainers).set({ clockOffset }).where(eq(trainers.userId, saveKey(userId)));
  }

  async spend(userId: string, amount: number): Promise<boolean> {
    const rows = await this.db
      .update(trainers)
      .set({ money: sql`${trainers.money} - ${amount}` })
      .where(and(eq(trainers.userId, saveKey(userId)), gte(trainers.money, amount)))
      .returning({ money: trainers.money });
    return rows.length > 0;
  }

  /** Só para os comandos do dono do bot: o dinheiro vira esse valor (0 a 999.999). */
  async setMoney(userId: string, amount: number): Promise<void> {
    await this.db.update(trainers).set({ money: Math.max(0, Math.min(999_999, Math.floor(amount))) }).where(eq(trainers.userId, saveKey(userId)));
  }

  async earn(userId: string, amount: number): Promise<void> {
    await this.db
      .update(trainers)
      .set({ money: sql`LEAST(${trainers.money} + ${amount}, 999999)` })
      .where(eq(trainers.userId, saveKey(userId)));
  }

  async reserveIndex(userId: string): Promise<number> {
    const [row] = await this.db
      .update(trainers)
      .set({ nextIndex: sql`${trainers.nextIndex} + 1` })
      .where(eq(trainers.userId, saveKey(userId)))
      .returning({ next: trainers.nextIndex });
    if (!row) throw new Error(`Treinador ${userId} não existe`);
    return row.next - 1;
  }

  /**
   * Fim de uma batalha link: +1 no placar de cada um, direto no banco (sem ler antes, duas batalhas ao mesmo tempo não se perdem).
   * Como UpdateLinkBattleGameStats (battle_records.c): cada número para em 9999.
   */
  async addLinkBattle(userIds: string[], outcome: LinkBattleOutcome): Promise<void> {
    if (userIds.length === 0) return;
    const column = { win: trainers.linkWins, loss: trainers.linkLosses, draw: trainers.linkDraws }[outcome];
    const key = ({ win: "linkWins", loss: "linkLosses", draw: "linkDraws" } as const)[outcome];
    await this.db
      .update(trainers)
      .set({ [key]: sql`LEAST(${column} + 1, ${LINK_BATTLE_STAT_MAX})` })
      .where(inArray(trainers.userId, userIds.map(saveKey)));
  }

  /** Os números do ranking de todos os treinadores numa consulta só (o save da campanha é lido pelo banco, sem carregar o JSON). */
  async setTitle(userId: string, title: string | null): Promise<void> {
    await this.db.update(trainers).set({ title }).where(eq(trainers.userId, saveKey(userId)));
  }

  /** Os ids de todos os treinadores (o autocompletar do /perfil). */
  async ids(): Promise<string[]> {
    const rows = await this.db.select({ userId: trainers.userId }).from(trainers);
    return [...new Set(rows.map((row) => discordId(row.userId)))];
  }

  /** Quem fez algo no jogo desde essa hora (o ID do Discord, uma vez cada). */
  async activeSince(at: number): Promise<string[]> {
    const rows = await this.db.select({ userId: trainers.userId }).from(trainers).where(gte(trainers.lastActiveAt, at));
    return [...new Set(rows.map((row) => discordId(row.userId)))];
  }

  /** Só os números das conquistas (missions/service.ts achievementStats), sem os campos do ranking que leem o save inteiro. */
  async achievementCounts(userId: string): Promise<{ caught: number; shinies: number; badges: number; hallOfFame: number; playMs: number; linkWins: number; hatched: number } | undefined> {
    const [row] = await selectRows<Record<string, unknown>>(this.db, sql`
      SELECT t.play_ms AS "playMs", t.link_wins AS "linkWins",
        (SELECT COUNT(*) FROM (SELECT p.species FROM pokedex p WHERE p.user_id = t.user_id AND p.caught UNION SELECT m.species FROM pokemon m WHERE m.owner_id = t.user_id AND NOT m.is_egg) AS owned) AS "caught",
        (SELECT COUNT(*) FROM pokemon m WHERE m.owner_id = t.user_id AND m.shiny AND NOT m.is_egg) AS "shinies",
        (SELECT COUNT(*) FROM json_array_elements_text(${jsonArray(sql`c.state -> 'flags'`)}) AS flag(value) WHERE flag.value IN ('FLAG_BADGE01_GET', 'FLAG_BADGE02_GET', 'FLAG_BADGE03_GET', 'FLAG_BADGE04_GET', 'FLAG_BADGE05_GET', 'FLAG_BADGE06_GET', 'FLAG_BADGE07_GET', 'FLAG_BADGE08_GET')) AS "badges",
        COALESCE(json_array_length(${jsonArray(sql`c.state -> 'hallOfFame'`)}), 0) AS "hallOfFame",
        c.state #>> '{vars,SLIDEDEX_STAT_HATCHED_EGGS}' AS "hatched"
      FROM trainers t LEFT JOIN campaigns c ON c.user_id = t.user_id
      WHERE t.user_id = ${saveKey(userId)}`);
    if (!row) return undefined;
    const num = (value: unknown) => (typeof value === "number" ? value : typeof value === "bigint" ? Number(value) : Number(value ?? 0) || 0);
    return { caught: num(row.caught), shinies: num(row.shinies), badges: num(row.badges), hallOfFame: num(row.hallOfFame), playMs: num(row.playMs), linkWins: num(row.linkWins), hatched: num(row.hatched) };
  }

  /** Os números do ranking de Kanto de todos, ou os do save ativo de um treinador. */
  async rankingStats(userId?: string): Promise<RankingStats[]> {
    // os campos do save saem como texto (#>>), como o json_extract do SQLite dava: número, texto ou a lista em JSON
    const rows = await selectRows<Record<string, unknown>>(this.db, sql`
      SELECT t.user_id AS "userId", t.gender AS "gender", t.money AS "money", t.play_ms AS "playMs",
        t.link_wins AS "linkWins", t.link_losses AS "linkLosses", t.link_draws AS "linkDraws",
        (SELECT COUNT(*) FROM (SELECT p.species FROM pokedex p WHERE p.user_id = t.user_id AND p.caught UNION SELECT m.species FROM pokemon m WHERE m.owner_id = t.user_id AND NOT m.is_egg) AS owned) AS "caught",
        (SELECT COUNT(*) FROM (SELECT p.species FROM pokedex p WHERE p.user_id = t.user_id UNION SELECT m.species FROM pokemon m WHERE m.owner_id = t.user_id AND NOT m.is_egg) AS known) AS "seen",
        (SELECT COUNT(*) FROM pokemon m WHERE m.owner_id = t.user_id AND m.shiny AND NOT m.is_egg) AS "shinies",
        (SELECT COUNT(*) FROM json_array_elements_text(${jsonArray(sql`c.state -> 'flags'`)}) AS flag(value) WHERE flag.value IN ('FLAG_BADGE01_GET', 'FLAG_BADGE02_GET', 'FLAG_BADGE03_GET', 'FLAG_BADGE04_GET', 'FLAG_BADGE05_GET', 'FLAG_BADGE06_GET', 'FLAG_BADGE07_GET', 'FLAG_BADGE08_GET')) AS "badges",
        COALESCE(json_array_length(${jsonArray(sql`c.state -> 'hallOfFame'`)}), 0) AS "hallOfFame",
        c.state #>> '{hallOfFame,0,playMs}' AS "firstHallOfFameMs",
        c.state #>> '{hallOfFame,0,at}' AS "firstHallOfFameAt",
        c.state #>> '{minigames,pokemonJump,bestScore}' AS "pokemonJump",
        c.state #>> '{minigames,dodrio,bestScore}' AS "dodrio",
        c.state #>> '{minigames,berryCrush}' AS "berryCrush",
        c.state #>> '{vars,SLIDEDEX_STAT_STEPS}' AS "steps",
        c.state ->> 'look' AS "look"
      FROM trainers t LEFT JOIN campaigns c ON c.user_id = t.user_id
      WHERE ${userId === undefined ? sql`t.user_id NOT LIKE '%.%'` : sql`t.user_id = ${saveKey(userId)}`}`);
    const num = (value: unknown) => (typeof value === "number" ? value : typeof value === "bigint" ? Number(value) : Number(value ?? 0) || 0);
    return rows.map((row) => {
      let crush = 0;
      try {
        const speeds = typeof row.berryCrush === "string" ? (JSON.parse(row.berryCrush) as unknown[]) : [];
        crush = Math.max(0, ...speeds.map(num));
      } catch {
        crush = 0;
      }
      return {
        userId: discordId(String(row.userId)),
        female: row.gender === "female",
        money: num(row.money),
        playMs: num(row.playMs),
        caught: num(row.caught),
        seen: num(row.seen),
        shinies: num(row.shinies),
        badges: num(row.badges),
        hallOfFame: num(row.hallOfFame),
        firstHallOfFameMs: row.firstHallOfFameMs == null ? null : num(row.firstHallOfFameMs),
        firstHallOfFameAt: row.firstHallOfFameAt == null ? null : String(row.firstHallOfFameAt),
        pokemonJump: num(row.pokemonJump),
        dodrio: num(row.dodrio),
        berryCrush: crush,
        steps: num(row.steps),
        linkWins: num(row.linkWins),
        linkLosses: num(row.linkLosses),
        linkDraws: num(row.linkDraws),
        ...withLook(savedLook(row.gender === "female", row.look)),
      };
    });
  }
}

/** O visual guardado no save (o ->> do PostgreSQL dá o JSON como texto) como código curto. */
function savedLook(female: boolean, value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("{")) return undefined;
  try {
    return lookCode(female, JSON.parse(value));
  } catch {
    return undefined;
  }
}

const withLook = (look: string | undefined) => (look ? { look } : {});

export interface RankingStats {
  userId: string;
  female: boolean;
  /** O código do visual da Leaf escolhido no site (look/catalog.ts), se não for o padrão. */
  look?: string;
  money: number;
  playMs: number;
  caught: number;
  seen: number;
  shinies: number;
  badges: number;
  hallOfFame: number;
  /** Tempo de jogo na primeira entrada no Hall of Fame (null em saves antigos sem esse dado). */
  firstHallOfFameMs: number | null;
  firstHallOfFameAt: string | null;
  pokemonJump: number;
  dodrio: number;
  /** O melhor aperto por segundo do Berry Crush (Q24.8). */
  berryCrush: number;
  /** Passos andados no jogo (a pé, correndo, de Bicycle e surfando, na viagem também). */
  steps: number;
  /** Placar das batalhas link contra outros jogadores. */
  linkWins: number;
  linkLosses: number;
  linkDraws: number;
  /** Pontos de conversa nesta semana no servidor do ranking (vem do ChatRepository). */
  chatWeek?: number;
  /** Pontos da temporada deste mês (vem do SeasonRepository). */
  season?: number;
}

export type LinkBattleOutcome = "win" | "loss" | "draw";

/** GetGameStat(...) < 9999 em UpdateLinkBattleGameStats: o placar das batalhas link para aí. */
export const LINK_BATTLE_STAT_MAX = 9999;

export interface TrainerProfile {
  gender: "male" | "female";
  /** Minutos somados à hora real (UTC) para dar a hora do relógio do jogo. */
  clockOffset: number;
}

export function otIdOf(trainer: Pick<TrainerRow, "trainerId" | "secretId">): number {
  return ((trainer.secretId << 16) | trainer.trainerId) >>> 0;
}
