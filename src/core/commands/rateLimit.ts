/**
 * Limite de ritmo dos comandos digitados (com ponto ou de barra): cada pessoa pode mandar até LIMIT comandos numa janela
 * curta. Passou disso, o comando é ignorado e a pessoa recebe um aviso discreto uma vez por janela. Os cliques nos botões
 * do jogo não passam por aqui.
 */
export const COMMAND_LIMIT = 5;
export const COMMAND_WINDOW_MS = 10_000;

export type RateResult = { ok: true } | { ok: false; retryMs: number; warn: boolean };

export class CommandRateLimit {
  private readonly hits = new Map<string, { at: number[]; warned: boolean }>();

  constructor(
    private readonly limit = COMMAND_LIMIT,
    private readonly windowMs = COMMAND_WINDOW_MS,
  ) {}

  take(userId: string, now = Date.now()): RateResult {
    const entry = this.hits.get(userId) ?? { at: [], warned: false };
    entry.at = entry.at.filter((at) => now - at < this.windowMs);
    if (!entry.at.length) entry.warned = false;
    this.hits.set(userId, entry);
    if (entry.at.length >= this.limit) {
      const warn = !entry.warned;
      entry.warned = true;
      return { ok: false, retryMs: Math.max(0, entry.at[0]! + this.windowMs - now), warn };
    }
    entry.at.push(now);
    if (this.hits.size > 10_000) for (const [id, other] of this.hits) if (!other.at.some((at) => now - at < this.windowMs)) this.hits.delete(id);
    return { ok: true };
  }
}

/** O limite de todos os comandos do bot (o mesmo para o ponto e a barra). */
export const commandRateLimit = new CommandRateLimit();

/** O aviso discreto de quem passou do limite. */
export function rateLimitText(retryMs: number): string {
  return "⏳ Calma! Espere " + Math.max(1, Math.ceil(retryMs / 1000)) + " s para mandar outro comando.";
}
