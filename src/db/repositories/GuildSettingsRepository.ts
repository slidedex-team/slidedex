import { eq } from "drizzle-orm";
import type { RegionId } from "../../domain/games.js";
import type { Database } from "../client.js";
import { guildSettings } from "../schema.js";

export interface GuildSettings {
  guildId: string;
  region: RegionId;
  spawnChannelIds: string[];
  spawnsEnabled: boolean;
}

export class GuildSettingsRepository {
  private readonly cache = new Map<string, GuildSettings>();

  constructor(private readonly db: Database) {}

  async get(guildId: string): Promise<GuildSettings> {
    const cached = this.cache.get(guildId);
    if (cached) return cached;
    const row = await this.db.query.guildSettings.findFirst({ where: eq(guildSettings.guildId, guildId) });
    const settings: GuildSettings = row
      ? { guildId, region: row.region as RegionId, spawnChannelIds: row.spawnChannelIds, spawnsEnabled: row.spawnsEnabled }
      : { guildId, region: "kanto", spawnChannelIds: [], spawnsEnabled: true };
    this.cache.set(guildId, settings);
    return settings;
  }

  async update(guildId: string, patch: Partial<Omit<GuildSettings, "guildId">>): Promise<GuildSettings> {
    const next = { ...(await this.get(guildId)), ...patch };
    await this.db
      .insert(guildSettings)
      .values(next)
      .onConflictDoUpdate({ target: guildSettings.guildId, set: { region: next.region, spawnChannelIds: next.spawnChannelIds, spawnsEnabled: next.spawnsEnabled } });
    this.cache.set(guildId, next);
    return next;
  }
}
