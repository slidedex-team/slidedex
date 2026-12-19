import { eq, isNotNull } from "drizzle-orm";
import type { RegionId } from "../../domain/games.js";
import type { Database } from "../client.js";
import { guildSettings } from "../schema.js";

export interface GuildSettings {
  guildId: string;
  region: RegionId;
  spawnChannelIds: string[];
  spawnsEnabled: boolean;
  /** O canal onde nascem os tópicos de jogo (null: o canal onde o .jogar foi usado). */
  gameChannelId: string | null;
  /** O canal de avisos (o "Acontecendo" em cartões agrupados); null: desligado. */
  announceChannelId: string | null;
  /** Intervalo mínimo entre os selvagens do chat no servidor, em minutos (null: o padrão). */
  spawnIntervalMinutes: number | null;
}

export class GuildSettingsRepository {
  private readonly cache = new Map<string, GuildSettings>();

  constructor(private readonly db: Database) {}

  async get(guildId: string): Promise<GuildSettings> {
    const cached = this.cache.get(guildId);
    if (cached) return cached;
    const row = await this.db.query.guildSettings.findFirst({ where: eq(guildSettings.guildId, guildId) });
    const settings: GuildSettings = row
      ? { guildId, region: row.region as RegionId, spawnChannelIds: row.spawnChannelIds, spawnsEnabled: row.spawnsEnabled, gameChannelId: row.gameChannelId, announceChannelId: row.announceChannelId, spawnIntervalMinutes: row.spawnIntervalMinutes }
      : { guildId, region: "kanto", spawnChannelIds: [], spawnsEnabled: true, gameChannelId: null, announceChannelId: null, spawnIntervalMinutes: null };
    this.cache.set(guildId, settings);
    return settings;
  }

  /** Os servidores com o canal de avisos ligado. */
  async withAnnouncements(): Promise<GuildSettings[]> {
    const rows = await this.db.query.guildSettings.findMany({ where: isNotNull(guildSettings.announceChannelId) });
    return Promise.all(rows.map((row) => this.get(row.guildId)));
  }

  async update(guildId: string, patch: Partial<Omit<GuildSettings, "guildId">>): Promise<GuildSettings> {
    const next = { ...(await this.get(guildId)), ...patch };
    await this.db
      .insert(guildSettings)
      .values(next)
      .onConflictDoUpdate({ target: guildSettings.guildId, set: { region: next.region, spawnChannelIds: next.spawnChannelIds, spawnsEnabled: next.spawnsEnabled, gameChannelId: next.gameChannelId, announceChannelId: next.announceChannelId, spawnIntervalMinutes: next.spawnIntervalMinutes } });
    this.cache.set(guildId, next);
    return next;
  }
}
