/** Por quanto tempo uma mensagem ainda conta para acertar o relógio. */
const KEEP_MS = 120_000;
/** Uma diferença maior que esta é outro relógio (o do computador mudou), não a rede: acerta de uma vez. */
const RESET_MS = 5000;
/** O quanto o relógio acelera ou freia enquanto se acerta: quem viaja nunca pula nem volta. */
const SLEW = 0.1;

/**
 * O relógio do servidor visto daqui. Cada mensagem traz a hora do servidor, mas chega com o atraso da rede: vale a que
 * demorou menos nos últimos minutos, e a diferença entra aos poucos.
 */
export function createClock(local: () => number = Date.now) {
  let heard: { at: number; diff: number }[] = [];
  let shown: number | undefined;
  let last = 0;
  return {
    hear(server: number): void {
      const at = local();
      const diff = server - at;
      heard = heard.filter((entry) => at - entry.at < KEEP_MS && at >= entry.at && Math.abs(entry.diff - diff) < RESET_MS);
      heard.push({ at, diff });
    },
    now(): number {
      const at = local();
      const target = heard.length ? Math.max(...heard.map((entry) => entry.diff)) : 0;
      const step = Math.max(0, at - last) * SLEW;
      if (shown === undefined || Math.abs(target - shown) > RESET_MS) shown = target;
      else shown += Math.max(-step, Math.min(step, target - shown));
      if (!heard.length) shown = undefined;
      last = at;
      return at + (shown ?? 0);
    },
  };
}
