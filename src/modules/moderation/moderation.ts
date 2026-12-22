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

export type ModAction = "banir" | "desbanir" | "fechar" | "abrir" | "barrar" | "liberar" | "destravar";

/**
 * Um lugar do jogo fechado pela moderação: para o servidor inteiro (fechar) ou só para um jogador (barrar), até uma hora
 * ou até alguém abrir. Quem já está lá dentro pode sair; ninguém entra (andando, pela viagem ou de Fly).
 */
export interface PlaceLock {
  guildId: string;
  /** O lugar (o nome sem o andar, normalizado): todos os mapas dele fecham juntos. */
  place: string;
  label: string;
  maps: string[];
  /** Só este jogador (barrar); sem: todo mundo do servidor (fechar). */
  userId?: string;
  by: string;
  at: number;
  until?: number;
  reason?: string;
}

/** O aviso para quem tenta entrar num lugar fechado. */
export function closedText(lock: PlaceLock): string {
  return "🚧 **" + lock.label + "** está fechado " + (lock.userId ? "para você" : "neste servidor") + " pela moderação, " + untilText(lock.until) + "." + (lock.reason ? " Motivo: " + lock.reason : "");
}

/** Uma ação de moderação, para o registro do servidor. */
export interface ModLog {
  guildId: string;
  at: number;
  by: string;
  action: ModAction;
  target: string;
  until?: number;
  reason?: string;
  /** O lugar (fechar, abrir, barrar, liberar e destravar). */
  place?: string;
}

export const GLOBAL = "*";
const lockKey = (guildId: string, place: string, userId: string | undefined) => guildId + ":" + (userId ?? "*") + ":" + place;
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
  /** Alguém foi banido ou desbanido: o site recebe a lista nova. */
  onBanChange: (() => void) | undefined;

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
    this.onBanChange?.();
    await this.log({ guildId: ban.guildId, at: ban.at, by: ban.by, action: "banir", target: ban.userId, ...(ban.until ? { until: ban.until } : {}), ...(ban.reason ? { reason: ban.reason } : {}) });
  }

  /** Um lugar fechou ou abriu: o site recebe de novo quem mudou (undefined: todo mundo). */
  onPlaceChange: ((userId?: string) => void) | undefined;
  private readonly locks = new Map<string, PlaceLock>();
  private locksLoading: Promise<void> | undefined;

  private loadLocks(): Promise<void> {
    this.locksLoading ??= (async () => {
      if (!this.rooms) return;
      for (const lock of await this.rooms.list<PlaceLock>("mod-place")) this.locks.set(lockKey(lock.guildId, lock.place, lock.userId), lock);
    })().catch((error: unknown) => {
      this.locksLoading = undefined;
      throw error;
    });
    return this.locksLoading;
  }

  /** Fecha o lugar (para o servidor ou para um jogador). */
  async lock(lock: PlaceLock): Promise<void> {
    await this.loadLocks();
    const key = lockKey(lock.guildId, lock.place, lock.userId);
    this.locks.set(key, lock);
    await this.rooms?.save("mod-place", key, lock, lock.until ?? lock.at + FOREVER);
    this.onPlaceChange?.(lock.userId);
    await this.log({ guildId: lock.guildId, at: lock.at, by: lock.by, action: lock.userId ? "barrar" : "fechar", target: lock.userId ?? "", place: lock.label, ...(lock.until ? { until: lock.until } : {}), ...(lock.reason ? { reason: lock.reason } : {}) });
  }

  /** Abre de novo (o do servidor, ou o de um jogador). Devolve o que estava fechado. */
  async unlock(guildId: string, place: string, userId: string | undefined, by: string, now = Date.now()): Promise<PlaceLock | undefined> {
    await this.loadLocks();
    const key = lockKey(guildId, place, userId);
    const had = this.locks.get(key);
    this.locks.delete(key);
    await this.rooms?.delete("mod-place", key);
    if (had) this.onPlaceChange?.(userId);
    if (had) await this.log({ guildId, at: now, by, action: userId ? "liberar" : "abrir", target: userId ?? "", place: had.label });
    return had;
  }

  /** Os lugares fechados no servidor (os do servidor e os de cada jogador; os globais também), os mais novos antes. */
  async locksIn(guildId: string, now = Date.now()): Promise<PlaceLock[]> {
    await this.loadLocks();
    return [...this.locks.values()].filter((lock) => (lock.guildId === guildId || lock.guildId === GLOBAL) && (lock.until === undefined || lock.until > now)).sort((a, b) => b.at - a.at);
  }

  /** Há lugar fechado só num servidor valendo para o jogador: sem nenhum, o closedMaps dá o mesmo em qualquer servidor. */
  async guildScoped(userId: string, now = Date.now()): Promise<boolean> {
    await this.loadLocks();
    for (const lock of this.locks.values()) if (lock.guildId !== GLOBAL && (!lock.userId || lock.userId === userId) && (lock.until === undefined || lock.until > now)) return true;
    return false;
  }

  /** Os mapas em que o jogador não entra agora (neste servidor): mapa -> o que fechou (o dele primeiro). */
  async closedMaps(userId: string, guildId: string | null | undefined, now = Date.now()): Promise<Map<string, PlaceLock>> {
    await this.loadLocks();
    const closed = new Map<string, PlaceLock>();
    for (const [key, lock] of this.locks) {
      if (lock.until !== undefined && lock.until <= now) {
        this.locks.delete(key);
        continue;
      }
      if (lock.guildId !== GLOBAL && lock.guildId !== guildId) continue;
      if (lock.userId && lock.userId !== userId) continue;
      for (const map of lock.maps) if (!closed.has(map) || lock.userId) closed.set(map, lock);
    }
    return closed;
  }

  /** Registra que a moderação levou o jogador preso de volta para o Centro Pokémon. */
  async logUnstuck(guildId: string, userId: string, by: string, place: string, now = Date.now()): Promise<void> {
    await this.log({ guildId, at: now, by, action: "destravar", target: userId, place });
  }

  /** Tira o ban (do servidor e, se pedir, o global). Devolve se tinha. */
  async unban(guildId: string, userId: string, by: string, now = Date.now()): Promise<boolean> {
    await this.load();
    const key = guildId + ":" + userId;
    const had = this.bans.has(key);
    this.bans.delete(key);
    await this.rooms?.delete("mod-ban", key);
    if (had) this.onBanChange?.();
    if (had) await this.log({ guildId, at: now, by, action: "desbanir", target: userId });
    return had;
  }

  /** Os bans que valem no servidor (os dele e os globais), os mais novos antes. */
  async bansIn(guildId: string, now = Date.now()): Promise<Ban[]> {
    await this.load();
    return [...this.bans.values()].filter((ban) => (ban.guildId === guildId || ban.guildId === GLOBAL) && (ban.until === undefined || ban.until > now)).sort((a, b) => b.at - a.at);
  }

  /** Os bans que valem agora em qualquer servidor (o site decide quais valem nele). */
  async allBans(now = Date.now()): Promise<Ban[]> {
    await this.load();
    return [...this.bans.values()].filter((ban) => ban.until === undefined || ban.until > now);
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
    await this.rooms.save("mod-log", entry.guildId + ":" + entry.at + ":" + entry.action + ":" + entry.target + ":" + (entry.place ?? ""), entry, entry.at + LOG_KEEP_MS);
  }
}
