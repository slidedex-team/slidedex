import type { Container } from "../../core/container.js";
import type { LinkBattleOutcome } from "../../db/repositories/TrainerRepository.js";

export type LinkBattleFormat = "single" | "double" | "multi";

export interface LinkBattleResult {
  winners: string[];
  losers: string[];
  draw: boolean;
  format: LinkBattleFormat;
}

/**
 * Fim de uma batalha link (Colosseum): +1 em vitórias, derrotas ou empates de cada jogador (no empate, todos).
 * Quem aparece nos dois lados ou repetido conta uma vez só; erro no banco vai para o log e a batalha segue.
 */
export async function recordLinkBattle(container: Container, result: LinkBattleResult): Promise<void> {
  const winners = new Set(result.winners.filter(Boolean));
  const losers = new Set(result.losers.filter((id) => id && !winners.has(id)));
  const entries: [string, LinkBattleOutcome][] = result.draw
    ? [...new Set([...winners, ...losers])].map((id) => [id, "draw"])
    : [...[...winners].map((id): [string, LinkBattleOutcome] => [id, "win"]), ...[...losers].map((id): [string, LinkBattleOutcome] => [id, "loss"])];
  for (const [userId, outcome] of entries) {
    try {
      await container.trainers.addLinkBattle([userId], outcome);
    } catch (error) {
      container.logger?.warn("Falha ao gravar o placar da batalha link (" + result.format + ") de " + userId, error);
    }
    // missões e conquistas (terminar batalhas contra outros jogadores, vencer 10): as linhas ficam no .missoes
    void container.progress?.({ kind: "link-battle", userId, won: outcome === "win" });
  }
}
