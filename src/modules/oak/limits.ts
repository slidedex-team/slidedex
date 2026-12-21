/**
 * Os limites do .oak, em memória (zeram quando o bot reinicia): uma pergunta a cada 20 s por pessoa, 10 por hora e 30
 * por dia; no servidor, no máximo 6 por minuto; e no bot todo, 300 por hora (o teto de gasto da IA).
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

export class OakLimits {
  private readonly users = new Map<string, number[]>();
  private readonly guilds = new Map<string, number[]>();
  private global: number[] = [];

  constructor(private readonly limits = OAK_LIMITS) {}

  /** Confere todos os limites e, se couber, conta a pergunta. */
  take(userId: string, guildId: string | null, now = Date.now()): OakLimitResult {
    const user = (this.users.get(userId) ?? []).filter((at) => now - at < DAY);
    const guild = guildId ? (this.guilds.get(guildId) ?? []).filter((at) => now - at < this.limits.guildWindowMs) : [];
    this.global = this.global.filter((at) => now - at < HOUR);
    const last = user.at(-1);
    if (last !== undefined && now - last < this.limits.cooldownMs) return { ok: false, kind: "cooldown", retryMs: last + this.limits.cooldownMs - now };
    const hour = user.filter((at) => now - at < HOUR);
    if (hour.length >= this.limits.perHour) return { ok: false, kind: "hour", retryMs: hour[0]! + HOUR - now };
    if (user.length >= this.limits.perDay) return { ok: false, kind: "day", retryMs: user[0]! + DAY - now };
    if (guildId && guild.length >= this.limits.guildBurst) return { ok: false, kind: "guild", retryMs: guild[0]! + this.limits.guildWindowMs - now };
    if (this.global.length >= this.limits.globalPerHour) return { ok: false, kind: "global", retryMs: this.global[0]! + HOUR - now };
    user.push(now);
    this.users.set(userId, user);
    if (guildId) {
      guild.push(now);
      this.guilds.set(guildId, guild);
    }
    this.global.push(now);
    if (this.users.size > 5_000) for (const [id, times] of this.users) if (!times.some((at) => now - at < DAY)) this.users.delete(id);
    if (this.guilds.size > 1_000) for (const [id, times] of this.guilds) if (!times.some((at) => now - at < this.limits.guildWindowMs)) this.guilds.delete(id);
    return { ok: true };
  }
}
