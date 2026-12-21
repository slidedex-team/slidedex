import type { RoomRepository } from "../../db/repositories/RoomRepository.js";

/**
 * Os limites do .oak: uma pergunta a cada 20 s por pessoa, 10 por hora e 30 por dia; no servidor, no máximo 6 por minuto;
 * e no bot todo, 300 por hora (o teto de gasto da IA). Ficam no banco (não zeram quando o bot reinicia ou atualiza).
 */
export const OAK_LIMITS = {
  cooldownMs: 20_000,
  perHour: 10,
  perDay: 30,
  guildBurst: 6,
  guildWindowMs: 60_000,
  globalPerHour: 300,
};

export type OakLimitKind = "cooldown" | "hour" | "day" | "guild" | "global";
export type OakLimitResult = { ok: true } | { ok: false; kind: OakLimitKind; retryMs: number };

const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Os horários das perguntas de cada chave ("u:<pessoa>", "g:<servidor>", "global"), lidos e gravados juntos. */
export interface OakLimitStore {
  update<R>(ids: string[], change: (current: Map<string, number[]>) => { result: R; save: { id: string; at: number[]; expiresAt: number }[] }, now: number): Promise<R>;
}

/** Na memória (sem banco: testes e o bot rodando sem rooms). */
export class MemoryLimitStore implements OakLimitStore {
  private readonly entries = new Map<string, { at: number[]; expiresAt: number }>();

  async update<R>(ids: string[], change: (current: Map<string, number[]>) => { result: R; save: { id: string; at: number[]; expiresAt: number }[] }, now: number): Promise<R> {
    const current = new Map(ids.map((id) => {
      const entry = this.entries.get(id);
      return [id, entry && entry.expiresAt > now ? entry.at : []] as const;
    }));
    const { result, save } = change(current);
    for (const entry of save) this.entries.set(entry.id, { at: entry.at, expiresAt: entry.expiresAt });
    if (this.entries.size > 10_000) for (const [id, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(id);
    return result;
  }
}

/** No banco (rooms, tipo oak-limit): uma transação por pergunta, com as três linhas travadas pela chave. */
export function roomLimitStore(rooms: RoomRepository): OakLimitStore {
  let pruned = 0;
  return {
    async update(ids, change, now) {
      const result = await rooms.update<{ at: number[] }, ReturnType<typeof change>["result"]>(
        "oak-limit",
        ids,
        (current) => {
          const { result, save } = change(new Map(ids.map((id) => [id, current.get(id)?.at ?? []])));
          return { result, save: save.map((entry) => ({ id: entry.id, data: { at: entry.at }, expiresAt: entry.expiresAt })) };
        },
        now,
      );
      // as linhas vencidas (de um dia atrás) saem do banco no máximo uma vez por hora
      if (now - pruned > HOUR) {
        pruned = now;
        void rooms.prune(now).catch(() => undefined);
      }
      return result;
    },
  };
}

export class OakLimits {
  /** As perguntas de cada pessoa que esta instância já viu: se elas bastam para recusar, nem vai ao banco. */
  private readonly seen = new Map<string, number[]>();

  constructor(
    private readonly limits = OAK_LIMITS,
    private readonly store: OakLimitStore = new MemoryLimitStore(),
  ) {}

  /** O limite da pessoa (espera, hora e dia) pelas perguntas dela. */
  private userLimit(user: number[], now: number): OakLimitResult {
    const last = user.at(-1);
    if (last !== undefined && now - last < this.limits.cooldownMs) return { ok: false, kind: "cooldown", retryMs: last + this.limits.cooldownMs - now };
    const hour = user.filter((at) => now - at < HOUR);
    if (hour.length >= this.limits.perHour) return { ok: false, kind: "hour", retryMs: hour[0]! + HOUR - now };
    if (user.length >= this.limits.perDay) return { ok: false, kind: "day", retryMs: user[0]! + DAY - now };
    return { ok: true };
  }

  /** Confere todos os limites e, se couber, conta a pergunta (tudo numa leitura e gravação só). */
  async take(userId: string, guildId: string | null, now = Date.now()): Promise<OakLimitResult> {
    const cached = (this.seen.get(userId) ?? []).filter((at) => now - at < DAY);
    const early = this.userLimit(cached, now);
    if (!early.ok) return early;
    const userKey = "u:" + userId;
    const guildKey = guildId ? "g:" + guildId : undefined;
    const ids = [userKey, "global", ...(guildKey ? [guildKey] : [])];
    const result = await this.store.update(
      ids,
      (current) => {
        const user = (current.get(userKey) ?? []).filter((at) => now - at < DAY).sort((a, b) => a - b);
        const guild = guildKey ? (current.get(guildKey) ?? []).filter((at) => now - at < this.limits.guildWindowMs) : [];
        const global = (current.get("global") ?? []).filter((at) => now - at < HOUR);
        this.seen.set(userId, user);
        const mine = this.userLimit(user, now);
        if (!mine.ok) return { result: mine, save: [] };
        if (guildKey && guild.length >= this.limits.guildBurst) return { result: { ok: false, kind: "guild", retryMs: guild[0]! + this.limits.guildWindowMs - now } as OakLimitResult, save: [] };
        if (global.length >= this.limits.globalPerHour) return { result: { ok: false, kind: "global", retryMs: global[0]! + HOUR - now } as OakLimitResult, save: [] };
        user.push(now);
        guild.push(now);
        global.push(now);
        this.seen.set(userId, user);
        return {
          result: { ok: true } as OakLimitResult,
          save: [
            { id: userKey, at: user, expiresAt: now + DAY },
            { id: "global", at: global, expiresAt: now + HOUR },
            ...(guildKey ? [{ id: guildKey, at: guild, expiresAt: now + this.limits.guildWindowMs }] : []),
          ],
        };
      },
      now,
    );
    if (this.seen.size > 5_000) for (const [id, times] of this.seen) if (!times.some((at) => now - at < DAY)) this.seen.delete(id);
    return result;
  }
}
