import { eq, or, sql } from "drizzle-orm";
import type { SavedApprentice } from "../../modules/campaign/emerald/apprentice.js";
import type { TowerRecord } from "../../modules/campaign/emerald/towerFriends.js";
import type { Trend } from "../../modules/campaign/emerald/trend.js";
import type { TrainerRecords } from "../../modules/campaign/emerald/tvMix.js";
import type { Lady } from "../../modules/campaign/emerald/lilycoveLady.js";
import type { OldMan } from "../../modules/campaign/emerald/mauvilleMan.js";
import type { PokeNews } from "../../modules/campaign/emerald/tv.js";
import type { TvShow } from "../../modules/campaign/emerald/tvShows.js";
import type { CampaignState, SecretBase } from "../../modules/campaign/state.js";
import type { Pokeblock } from "../../domain/battle/types.js";
import type { BattleReport } from "../../domain/battle/results.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { afterCommit } from "../atomic.js";
import type { Database } from "../client.js";
import { activeRows, discordId, saveKey, saveOwner } from "../saves.js";
import { campaigns, type CampaignRow } from "../schema.js";
import { jsonArray } from "../sql.js";

const owned = (rows: CampaignRow[]): CampaignRow[] => rows.map((row) => ({ ...row, userId: saveOwner(row.userId) }));

export class CampaignRepository {
  /** Avisado a cada salvamento (o bot usa para mandar o progresso ao site). */
  onSave: ((userId: string) => void) | undefined;

  private writes = 0;
  private readonly writesBy = new Map<string, number>();

  constructor(private readonly db: Database) {}

  /**
   * Muda a cada gravação do save de outra pessoa: quem guarda os saves dos outros por um instante (playersHere) sabe
   * quando estão velhos, sem contar as gravações do próprio jogador.
   */
  versionExcept(userId: string): number {
    return this.writes - (this.writesBy.get(userId) ?? 0);
  }

  private wrote(userId: string): void {
    this.writes++;
    this.writesBy.set(userId, (this.writesBy.get(userId) ?? 0) + 1);
  }

  /** Insígnias da campanha (FLAG_BADGE01_GET..FLAG_BADGE08_GET). */
  async badges(userId: string): Promise<boolean[]> {
    const flags = (await this.get(userId))?.state.flags ?? [];
    return Array.from({ length: 8 }, (_, index) => flags.includes("FLAG_BADGE0" + (index + 1) + "_GET"));
  }

  /** O save que vale agora de cada pessoa. */
  async all(): Promise<CampaignRow[]> {
    return activeRows(await this.db.query.campaigns.findMany());
  }

  /** Só quem tem save (sem carregar o estado de ninguém). */
  async userIds(): Promise<string[]> {
    return activeRows(await this.db.select({ userId: campaigns.userId }).from(campaigns)).map((row) => row.userId);
  }

  /** Onde cada um está e por onde já passou (só esses dois campos do save), para a aparição do servidor. */
  async places(): Promise<{ userId: string; map: string; visited: string[] }[]> {
    const rows = await this.db
      .select({ userId: campaigns.userId, map: sql<string>`${campaigns.state} ->> 'map'`, visited: sql<string | null>`(${campaigns.state} -> 'visited')::text` })
      .from(campaigns);
    return activeRows(rows).map((row) => ({ userId: row.userId, map: row.map, visited: row.visited ? (JSON.parse(row.visited) as string[] | null) ?? [] : [] }));
  }

  /** A Secret Base de cada jogador de Hoenn que tem uma, seja qual for o save que vale agora (sem carregar o resto do estado). */
  async secretBases(): Promise<{ userId: string; base: SecretBase }[]> {
    const rows = await this.db
      .select({ userId: campaigns.userId, base: sql<string>`(${campaigns.state} #> '{secretBases,0}')::text` })
      .from(campaigns)
      .where(sql`${campaigns.state} #>> '{secretBases,0,id}' <> ''`);
    return rows.map((row) => ({ userId: discordId(row.userId), base: JSON.parse(row.base) as SecretBase }));
  }

  /** O que cada treinador de Hoenn tem para misturar com os outros: os programas de TV, as notícias, as frases da moda, a lady de Lilycove e o velhinho de Mauville. */
  async records(): Promise<{ userId: string; updatedAt: Date; shows: TvShow[]; news: PokeNews[]; trends: Trend[]; frontier: Record<string, number>; lady?: Lady; oldMan?: OldMan; tower?: TowerRecord; apprentices?: TrainerRecords["apprentices"] }[]> {
    const rows = await this.db
      .select({
        userId: campaigns.userId,
        updatedAt: campaigns.updatedAt,
        shows: sql<string | null>`(${campaigns.state} #> '{tv,shows}')::text`,
        news: sql<string | null>`(${campaigns.state} #> '{tv,news}')::text`,
        trends: sql<string | null>`(${campaigns.state} #> '{trends}')::text`,
        frontier: sql<string | null>`(${campaigns.state} #> '{frontier,records}')::text`,
        tower: sql<string | null>`(${campaigns.state} #> '{frontier,record}')::text`,
        apprentices: sql<string | null>`(${campaigns.state} #> '{apprentices}')::text`,
        apprenticeSlot: sql<string | null>`${campaigns.state} ->> 'apprenticeSlot'`,
        lady: sql<string | null>`(${campaigns.state} #> '{lady}')::text`,
        oldMan: sql<string | null>`(${campaigns.state} #> '{oldMan}')::text`,
      })
      .from(campaigns)
      .where(sql`${campaigns.state} ->> 'region' = 'hoenn' AND (${campaigns.state} -> 'tv' IS NOT NULL OR ${campaigns.state} -> 'trends' IS NOT NULL OR ${campaigns.state} -> 'lady' IS NOT NULL OR ${campaigns.state} -> 'oldMan' IS NOT NULL OR ${campaigns.state} -> 'frontier' IS NOT NULL OR ${campaigns.state} -> 'apprentices' IS NOT NULL)`);
    const list = <T>(raw: string | null) => ((raw ? (JSON.parse(raw) as (T | null)[] | null) : undefined) ?? []).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    return rows.map((row) => ({ userId: discordId(row.userId), updatedAt: row.updatedAt, shows: list<TvShow>(row.shows), news: list<PokeNews>(row.news), trends: list<Trend>(row.trends), frontier: row.frontier ? (JSON.parse(row.frontier) as Record<string, number> | null) ?? {} : {}, ...(row.lady ? { lady: JSON.parse(row.lady) as Lady } : {}), ...(row.oldMan ? { oldMan: JSON.parse(row.oldMan) as OldMan } : {}), ...(row.tower ? { tower: JSON.parse(row.tower) as TowerRecord } : {}), ...(row.apprentices ? { apprentices: { saved: JSON.parse(row.apprentices) as (SavedApprentice | null)[], slot: Number(row.apprenticeSlot) || 0 } } : {}) }));
  }

  /** Os saves que ainda não passaram pela estimativa do tempo de jogo (playTime.ts). */
  async withoutPlayClock(): Promise<CampaignRow[]> {
    return owned(await this.db.query.campaigns.findMany({ where: sql`(${campaigns.state} ->> 'playClock') IS DISTINCT FROM 'true'` }));
  }

  /** Quem está viajando (andando ou parado no meio da viagem): o bot retoma depois de reiniciar. */
  async traveling(): Promise<CampaignRow[]> {
    return owned(await this.db.query.campaigns.findMany({ where: sql`${campaigns.state} #>> '{journey,key}' IS NOT NULL` }));
  }

  /** Está andando numa viagem agora (sem andar, batalhar com outros jogadores nem trocar até ela parar). */
  async isTraveling(userId: string): Promise<boolean> {
    return (await this.get(userId))?.state.journey?.until !== undefined;
  }

  /** Quem está neste mapa (ou saiu dele andando e ainda não chegou), para desenhar os outros jogadores na tela. */
  async onMap(map: string): Promise<CampaignRow[]> {
    return activeRows(await this.db.query.campaigns.findMany({
      where: or(sql`${campaigns.state} ->> 'map' = ${map}`, sql`${campaigns.state} #>> '{travel,scene,map}' = ${map}`),
    }));
  }

  /** Quem pode aparecer neste mapa numa consulta só: quem está nele, saiu dele andando ou está viajando (onMap e traveling juntos). */
  async around(map: string): Promise<CampaignRow[]> {
    return activeRows(await this.db.query.campaigns.findMany({
      where: or(sql`${campaigns.state} ->> 'map' = ${map}`, sql`${campaigns.state} #>> '{travel,scene,map}' = ${map}`, sql`${campaigns.state} #>> '{journey,key}' IS NOT NULL`),
    }));
  }

  /** O cabo do Cable Club: quem está na atendente esperando este jogador (TryTradeLinkup / TryBattleLinkup, cableClub.ts). */
  async linkInvites(userId: string): Promise<CampaignRow[]> {
    return activeRows(await this.db.query.campaigns.findMany({
      where: sql`${campaigns.state} #>> '{script,pause,kind}' = 'link' AND EXISTS (SELECT 1 FROM json_array_elements_text(${jsonArray(sql`${campaigns.state} #> '{script,pause,waiting}'`)}) AS waiting(value) WHERE waiting.value = ${userId})`,
    }));
  }

  /** Marca no save que o tempo de jogo já passou pela estimativa (só esse campo, sem mexer no resto do estado). */
  async markPlayClock(userId: string): Promise<void> {
    this.wrote(userId);
    // o json guarda as chaves na ordem do save: refaz o objeto na mesma ordem, com playClock no fim
    await this.db
      .update(campaigns)
      .set({ state: sql`(SELECT json_object_agg(entry.key, entry.value ORDER BY entry.ord) FROM (SELECT key, value, ord FROM json_each(${campaigns.state}) WITH ORDINALITY AS kv(key, value, ord) WHERE key <> 'playClock' UNION ALL SELECT 'playClock', 'true'::json, 2147483647) AS entry)` })
      .where(eq(campaigns.userId, saveKey(userId)));
  }

  async get(userId: string): Promise<CampaignRow | undefined> {
    const row = await this.db.query.campaigns.findFirst({ where: eq(campaigns.userId, saveKey(userId)) });
    return row && owned([row])[0];
  }

  /** O save com a linha travada até o fim da transação (dentro de atomic): o fim de uma batalha não grava no meio. */
  async lock(userId: string): Promise<CampaignRow | undefined> {
    const [row] = await this.db.select().from(campaigns).where(eq(campaigns.userId, saveKey(userId))).for("update");
    return row && owned([row])[0];
  }

  async save(userId: string, state: CampaignState, message?: { channelId: string; messageId: string }): Promise<void> {
    this.wrote(userId);
    const updatedAt = new Date();
    const set = { state, updatedAt, ...(message ?? {}) };
    await this.db
      .insert(campaigns)
      .values({ userId: saveKey(userId), state, updatedAt, channelId: message?.channelId ?? null, messageId: message?.messageId ?? null })
      .onConflictDoUpdate({ target: campaigns.userId, set });
    afterCommit(() => this.onSave?.(userId));
  }

  /** Fim de batalha (BattleService/npcBattle): o script da campanha continua a partir disso. */
  async noteBattle(userId: string, result: { victory: boolean; blackout: boolean; caught?: number; outcome?: number; safariBalls?: number; pokeblocks?: Pokeblock[]; rng?: number; foe?: { hp: number; status: PokemonInstance["status"] }; report?: BattleReport; team?: PokemonInstance[]; used?: Record<string, number>; lastMoves?: { player?: string; foe?: string }; lastSpecies?: { player?: number; foe?: number } }): Promise<void> {
    this.wrote(userId);
    // ler e gravar numa transação, com a linha travada: nada grava o save no meio
    const saved = await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(campaigns).where(eq(campaigns.userId, saveKey(userId))).for("update");
      if (!row) return false;
      const { rng, ...battleResult } = result;
      // o gRngValue segue de onde a batalha parou; os quadros desde o começo dela entram na próxima sincronização
      const state = rng !== undefined && row.state.rng ? { ...row.state, rng: { ...row.state.rng, value: rng } } : row.state;
      await tx.update(campaigns).set({ state: { ...state, battleResult }, updatedAt: new Date() }).where(eq(campaigns.userId, saveKey(userId)));
      return true;
    });
    if (saved) afterCommit(() => this.onSave?.(userId));
  }
}
