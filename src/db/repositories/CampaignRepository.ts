import { eq, or, sql } from "drizzle-orm";
import type { CampaignState } from "../../modules/campaign/state.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { Database } from "../client.js";
import { campaigns, type CampaignRow } from "../schema.js";

export class CampaignRepository {
  /** Avisado a cada salvamento (o bot usa para mandar o progresso ao site). */
  onSave: ((userId: string) => void) | undefined;

  constructor(private readonly db: Database) {}

  /** Insígnias da campanha (FLAG_BADGE01_GET..FLAG_BADGE08_GET). */
  async badges(userId: string): Promise<boolean[]> {
    const flags = (await this.get(userId))?.state.flags ?? [];
    return Array.from({ length: 8 }, (_, index) => flags.includes("FLAG_BADGE0" + (index + 1) + "_GET"));
  }

  async all(): Promise<CampaignRow[]> {
    return this.db.query.campaigns.findMany();
  }

  /** Quem está viajando (andando ou parado no meio da viagem): o bot retoma depois de reiniciar. */
  async traveling(): Promise<CampaignRow[]> {
    return this.db.query.campaigns.findMany({ where: sql`json_extract(${campaigns.state}, '$.journey.key') IS NOT NULL` });
  }

  /** Está andando numa viagem agora (sem andar, batalhar com outros jogadores nem trocar até ela parar). */
  async isTraveling(userId: string): Promise<boolean> {
    return (await this.get(userId))?.state.journey?.until !== undefined;
  }

  /** Quem está neste mapa (ou saiu dele andando e ainda não chegou), para desenhar os outros jogadores na tela. */
  async onMap(map: string): Promise<CampaignRow[]> {
    return this.db.query.campaigns.findMany({
      where: or(sql`json_extract(${campaigns.state}, '$.map') = ${map}`, sql`json_extract(${campaigns.state}, '$.travel.scene.map') = ${map}`),
    });
  }

  /** O cabo do Cable Club: quem está na atendente esperando este jogador (TryTradeLinkup / TryBattleLinkup, cableClub.ts). */
  async linkInvites(userId: string): Promise<CampaignRow[]> {
    return this.db.query.campaigns.findMany({
      where: sql`json_extract(${campaigns.state}, '$.script.pause.kind') = 'link' AND EXISTS (SELECT 1 FROM json_each(json_extract(${campaigns.state}, '$.script.pause.waiting')) WHERE json_each.value = ${userId})`,
    });
  }

  /** Marca no save que o tempo de jogo já passou pela estimativa (só esse campo, sem mexer no resto do estado). */
  async markPlayClock(userId: string): Promise<void> {
    await this.db.update(campaigns).set({ state: sql`json_set(${campaigns.state}, '$.playClock', json('true'))` }).where(eq(campaigns.userId, userId));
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
  async noteBattle(userId: string, result: { victory: boolean; blackout: boolean; caught?: number; outcome?: number; safariBalls?: number; rng?: number; foe?: { hp: number; status: PokemonInstance["status"] } }): Promise<void> {
    const row = await this.get(userId);
    if (!row) return;
    const { rng, ...battleResult } = result;
    // o gRngValue segue de onde a batalha parou; os quadros desde o começo dela entram na próxima sincronização
    const state = rng !== undefined && row.state.rng ? { ...row.state, rng: { ...row.state.rng, value: rng } } : row.state;
    await this.save(userId, { ...state, battleResult });
  }
}
