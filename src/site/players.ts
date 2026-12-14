import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { newGame, type CampaignState } from "../modules/campaign/state.js";

/** O progresso de um jogador como o bot manda para o site (só o que o mapa precisa). */
export interface PlayerRecord {
  userId: string;
  name: string;
  female: boolean;
  /** Servidores do Discord em que o bot vê o jogador: o nome dele só aparece no mapa para quem divide algum. Nunca sai do site. */
  guilds?: string[];
  state: Pick<CampaignState, "map" | "player" | "flags" | "vars" | "objectPerm">;
  updatedAt: number;
}

/** Guarda o último progresso de cada jogador (em memória e num arquivo, para sobreviver a um reinício do site). */
export class PlayerStore {
  private readonly players = new Map<string, PlayerRecord>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly file: string | undefined) {
    if (!file) return;
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as PlayerRecord[];
      for (const record of saved) this.players.set(record.userId, record);
    } catch {
      // primeiro uso: ainda não tem arquivo
    }
  }

  get size(): number {
    return this.players.size;
  }

  get(userId: string): PlayerRecord | undefined {
    return this.players.get(userId);
  }

  all(): PlayerRecord[] {
    return [...this.players.values()];
  }

  put(records: PlayerRecord[]): number {
    let changed = 0;
    for (const record of records) {
      const current = this.players.get(record.userId);
      if (current && current.updatedAt > record.updatedAt) continue;
      // um envio sem nome ou servidores (bot ainda conectando) não apaga o que já se sabia
      this.players.set(record.userId, { ...record, name: record.name || current?.name || "", guilds: record.guilds?.length ? record.guilds : (current?.guilds ?? []) });
      changed++;
    }
    if (changed) this.persist();
    return changed;
  }

  /** Estado completo da campanha (o que não vem do bot fica como no começo do jogo). */
  stateOf(record: PlayerRecord): CampaignState {
    return { ...newGame(), ...record.state, session: { objects: {}, hidden: [], shown: [] } };
  }

  private persist(): void {
    if (!this.file || this.timer) return;
    const file = this.file;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify([...this.players.values()]));
    }, 2000);
    this.timer.unref();
  }
}

/** Confere e limpa o que chegou do bot. */
export function parsePlayers(body: unknown): PlayerRecord[] {
  const list = (body as { players?: unknown })?.players;
  if (!Array.isArray(list)) throw new Error("Esperava { players: [...] }");
  return list.slice(0, 5000).flatMap((entry): PlayerRecord[] => {
    const record = entry as Partial<PlayerRecord>;
    const state = record.state as Partial<CampaignState> | undefined;
    if (typeof record.userId !== "string" || !/^\d{5,25}$/.test(record.userId) || !state || typeof state.map !== "string" || !state.player) return [];
    return [
      {
        userId: record.userId,
        name: String(record.name ?? "").slice(0, 64),
        female: Boolean(record.female),
        guilds: Array.isArray(record.guilds) ? record.guilds.filter((guild): guild is string => typeof guild === "string" && /^\d{5,25}$/.test(guild)).slice(0, 200) : [],
        updatedAt: Number(record.updatedAt) || Date.now(),
        state: {
          map: state.map,
          player: { x: Number(state.player.x) || 0, y: Number(state.player.y) || 0, facing: state.player.facing ?? "down", elevation: Number(state.player.elevation) || 0 },
          flags: Array.isArray(state.flags) ? state.flags.filter((flag): flag is string => typeof flag === "string").slice(0, 2000) : [],
          vars: typeof state.vars === "object" && state.vars ? state.vars : {},
          objectPerm: typeof state.objectPerm === "object" && state.objectPerm ? state.objectPerm : {},
        },
      },
    ];
  });
}
