import { eq } from "drizzle-orm";
import type { CampaignState } from "../../modules/campaign/state.js";
import type { Database } from "../client.js";
import { campaigns, type CampaignRow } from "../schema.js";

export class CampaignRepository {
  /** Avisado a cada salvamento (o bot usa para mandar o progresso ao site). */
  onSave: ((userId: string) => void) | undefined;

  constructor(private readonly db: Database) {}

  async all(): Promise<CampaignRow[]> {
    return this.db.query.campaigns.findMany();
  }

  async get(userId: string): Promise<CampaignRow | undefined> {
    return this.db.query.campaigns.findFirst({ where: eq(campaigns.userId, userId) });
  }

  async save(userId: string, state: CampaignState, message?: { channelId: string; messageId: string }): Promise<void> {
    const updatedAt = new Date();
    const set = { state, updatedAt, ...(message ?? {}) };
    await this.db
      .insert(campaigns)
      .values({ userId, state, updatedAt, channelId: message?.channelId ?? null, messageId: message?.messageId ?? null })
      .onConflictDoUpdate({ target: campaigns.userId, set });
    this.onSave?.(userId);
  }

  /** Fim de batalha (BattleService/npcBattle): o script da campanha continua a partir disso. */
  async noteBattle(userId: string, result: { victory: boolean; blackout: boolean }): Promise<void> {
    const row = await this.get(userId);
    if (!row) return;
    await this.save(userId, { ...row.state, battleResult: result });
  }
}
