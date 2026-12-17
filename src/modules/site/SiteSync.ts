import type { Logger } from "../../core/logger.js";
import type { CampaignRow } from "../../db/schema.js";
import type { CampaignState, FieldAbilities } from "../campaign/state.js";

/** O que o site precisa para montar a viagem: golpes de campo e Repels da mochila, e se já há canal do jogo. */
export interface SiteTravel {
  abilities: FieldAbilities;
  repels: { item: string; label: string; count: number }[];
  /** O jogador já abriu o jogo num canal (os avisos da viagem vão para lá). */
  channel: boolean;
}

/** Os campos do save que o site recebe. */
export type SiteState = Pick<CampaignState, "map" | "player" | "flags" | "vars" | "objectPerm" | "visited" | "surfing" | "journey" | "options" | "look">;

/** O que o site precisa de cada jogador para desenhar o mapa no ponto da história dele. */
export interface SitePlayer {
  userId: string;
  name: string;
  female: boolean;
  /** Servidores em que o bot vê o jogador (o site só mostra o nome para quem divide algum). */
  guilds: string[];
  updatedAt: number;
  state: SiteState;
  travel?: SiteTravel;
}

export interface SiteSyncSource {
  campaign(userId: string): Promise<CampaignRow | undefined>;
  campaigns(): Promise<CampaignRow[]>;
  female(userId: string): Promise<boolean>;
  /** Nome no Discord e servidores em comum com o bot. */
  profile?(userId: string): Promise<{ name: string; guilds: string[] }>;
  /** Golpes de campo e Repels (a viagem pelo site). */
  travel?(row: CampaignRow): Promise<SiteTravel>;
}

export function sitePlayer(row: CampaignRow, female: boolean, profile: { name: string; guilds: string[] } = { name: "", guilds: [] }, travel?: SiteTravel): SitePlayer {
  const { map, player, flags, vars, objectPerm, visited, surfing, journey, options, look } = row.state;
  return {
    userId: row.userId,
    name: profile.name,
    female,
    guilds: profile.guilds,
    updatedAt: row.updatedAt.getTime(),
    state: { map, player, flags, vars, objectPerm, ...(visited ? { visited } : {}), ...(surfing ? { surfing } : {}), ...(journey ? { journey } : {}), ...(options?.dodgeTrainers ? { options: { dodgeTrainers: true } } : {}), ...(look ? { look } : {}) },
    ...(travel ? { travel } : {}),
  };
}

/** Manda o progresso da campanha para o site (protegido por um token que só o bot e o site conhecem). */
export class SiteSync {
  private readonly pending = new Set<string>();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly options: { url: string; token: string; source: SiteSyncSource; logger: Logger; delayMs?: number; fetch?: typeof fetch },
  ) {}

  /** Chamado a cada vez que a campanha é salva: junta os jogadores por alguns segundos e manda de uma vez. */
  notify(userId: string): void {
    this.pending.add(userId);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.options.delayMs ?? 3000);
    this.timer.unref?.();
  }

  async flush(): Promise<void> {
    const ids = [...this.pending];
    this.pending.clear();
    if (!ids.length) return;
    try {
      const rows = (await Promise.all(ids.map((id) => this.options.source.campaign(id)))).filter((row): row is CampaignRow => Boolean(row));
      await this.send(await this.players(rows));
    } catch (error) {
      this.options.logger.warn("Não consegui mandar o progresso para o site", error);
    }
  }

  /** O mapa do trajeto que falta (desenhado pelo site), mandando antes o progresso desse jogador se ele estava na fila. */
  async routeImage(userId: string): Promise<Buffer | undefined> {
    try {
      if (this.pending.has(userId)) {
        this.pending.delete(userId);
        const row = await this.options.source.campaign(userId);
        if (row) await this.send(await this.players([row]));
      }
      const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/img/viagem/" + userId + ".png", {
        headers: { authorization: "Bearer " + this.options.token },
        signal: AbortSignal.timeout(15_000),
      });
      return response.ok ? Buffer.from(await response.arrayBuffer()) : undefined;
    } catch (error) {
      this.options.logger.warn("Não consegui buscar o mapa da viagem no site", error);
      return undefined;
    }
  }

  /** Ao ligar o bot: manda todo mundo (o site pode ter reiniciado sem os dados). */
  async pushAll(): Promise<number> {
    const players = await this.players(await this.options.source.campaigns());
    for (let i = 0; i < players.length; i += 200) await this.send(players.slice(i, i + 200));
    return players.length;
  }

  private players(rows: CampaignRow[]): Promise<SitePlayer[]> {
    const { source } = this.options;
    return Promise.all(rows.map(async (row) => sitePlayer(row, await source.female(row.userId), await source.profile?.(row.userId).catch(() => undefined), await source.travel?.(row).catch(() => undefined))));
  }

  private async send(players: SitePlayer[]): Promise<void> {
    if (!players.length) return;
    const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/api/sincronizar", {
      method: "POST",
      headers: { authorization: "Bearer " + this.options.token, "content-type": "application/json" },
      body: JSON.stringify({ players }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("O site respondeu " + response.status);
  }
}
