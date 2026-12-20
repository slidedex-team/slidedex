import type { RoomRepository } from "../../db/repositories/RoomRepository.js";

/** O ban de um jogador: num servidor ou em todos ("*", só o dono do bot), até uma hora ou até alguém tirar. */
export interface Ban {
  userId: string;
  guildId: string;
  by: string;
  at: number;
  until?: number;
  reason?: string;
}

export type ModAction = "banir" | "desbanir";

/** Uma ação de moderação, para o registro do servidor. */
export interface ModLog {
  guildId: string;
  at: number;
  by: string;
  action: ModAction;
  target: string;
  until?: number;
  reason?: string;
}

export const GLOBAL = "*";
const FOREVER = 100 * 365 * 86_400_000;
const LOG_KEEP_MS = 90 * 86_400_000;
const UNITS: Record<string, number> = { s: 1000, m: 60_000, min: 60_000, h: 3_600_000, d: 86_400_000, sem: 7 * 86_400_000 };

/** "30m", "2h", "7d", "1sem": o tempo do ban em ms (undefined: não é um tempo). */
export function parseDuration(text: string | undefined): number | undefined {
  const match = /^(\d{1,4})\s*(s|m|min|h|d|sem)$/i.exec((text ?? "").trim());
  if (!match) return undefined;
  const ms = Number(match[1]) * UNITS[match[2]!.toLowerCase()]!;
  return ms > 0 ? ms : undefined;
}

/** "até <t:…:f>" ou "sem prazo", para os avisos e a lista. */
export function untilText(until: number | undefined): string {
  return until ? "até <t:" + Math.floor(until / 1000) + ":f> (<t:" + Math.floor(until / 1000) + ":R>)" : "sem prazo";
}

/** O aviso para quem está banido (a resposta do comando ou do botão). */
export function bannedText(ban: Ban): string {
  return "🛑 Você está banido do SlideDex " + (ban.guildId === GLOBAL ? "em todos os servidores" : "neste servidor") + ", " + untilText(ban.until) + "." + (ban.reason ? " Motivo: " + ban.reason : "");
}

/**
 * A moderação dos servidores: os bans, guardados no banco (sobrevivem ao reinício) e numa cópia em
 * memória, porque todo comando, clique e mensagem do chat passa por aqui.
 */
export class Moderation {
  private readonly bans = new Map<string, Ban>();
  private loading: Promise<void> | undefined;

  constructor(private readonly rooms?: RoomRepository) {}

  private load(): Promise<void> {
    this.loading ??= (async () => {
      if (!this.rooms) return;
      for (const ban of await this.rooms.list<Ban>("mod-ban")) this.bans.set(ban.guildId + ":" + ban.userId, ban);
    })().catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  /** O ban que vale para o jogador neste servidor (o do servidor ou o global), se ainda não venceu. */
  async banOf(userId: string, guildId: string | null | undefined, now = Date.now()): Promise<Ban | undefined> {
    await this.load();
    for (const key of [GLOBAL + ":" + userId, ...(guildId ? [guildId + ":" + userId] : [])]) {
      const ban = this.bans.get(key);
      if (!ban) continue;
      if (ban.until !== undefined && ban.until <= now) {
        this.bans.delete(key);
        continue;
      }
      return ban;
    }
    return undefined;
  }

  async ban(ban: Ban): Promise<void> {
    await this.load();
    this.bans.set(ban.guildId + ":" + ban.userId, ban);
    await this.rooms?.save("mod-ban", ban.guildId + ":" + ban.userId, ban, ban.until ?? ban.at + FOREVER);
    await this.log({ guildId: ban.guildId, at: ban.at, by: ban.by, action: "banir", target: ban.userId, ...(ban.until ? { until: ban.until } : {}), ...(ban.reason ? { reason: ban.reason } : {}) });
  }

  /** Tira o ban (do servidor e, se pedir, o global). Devolve se tinha. */
  async unban(guildId: string, userId: string, by: string, now = Date.now()): Promise<boolean> {
    await this.load();
    const key = guildId + ":" + userId;
    const had = this.bans.has(key);
    this.bans.delete(key);
    await this.rooms?.delete("mod-ban", key);
    if (had) await this.log({ guildId, at: now, by, action: "desbanir", target: userId });
    return had;
  }

  /** Os bans que valem no servidor (os dele e os globais), os mais novos antes. */
  async bansIn(guildId: string, now = Date.now()): Promise<Ban[]> {
    await this.load();
    return [...this.bans.values()].filter((ban) => (ban.guildId === guildId || ban.guildId === GLOBAL) && (ban.until === undefined || ban.until > now)).sort((a, b) => b.at - a.at);
  }

  /** O registro do servidor (as ações globais aparecem em todos), os mais novos antes. */
  async logs(guildId: string, limit = 15): Promise<ModLog[]> {
    const all = (await this.rooms?.list<ModLog>("mod-log")) ?? this.memoryLog;
    return all.filter((entry) => entry.guildId === guildId || entry.guildId === GLOBAL).sort((a, b) => b.at - a.at).slice(0, limit);
  }

  private readonly memoryLog: ModLog[] = [];

  private async log(entry: ModLog): Promise<void> {
    if (!this.rooms) {
      this.memoryLog.push(entry);
      return;
    }
    await this.rooms.save("mod-log", entry.guildId + ":" + entry.at + ":" + entry.target, entry, entry.at + LOG_KEEP_MS);
  }
}
