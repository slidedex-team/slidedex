import type { Container } from "../../core/container.js";
import type { LinkBattleOutcome } from "../../db/repositories/TrainerRepository.js";
import { atomic } from "../../db/atomic.js";
import { regionOf } from "../../db/saves.js";
import { fansAfterLinkBattle, noteLinkBattle } from "../campaign/emerald/fanClub.js";
import { lockedCampaign } from "../campaign/gameStats.js";
import { withCampaignLock } from "../campaign/lock.js";

export type LinkBattleFormat = "single" | "double" | "multi";

export interface LinkBattleResult {
  winners: string[];
  losers: string[];
  draw: boolean;
  format: LinkBattleFormat;
}

/** CB2_ReturnFromCableClubBattle no Emerald: os fãs de Lilycove e, fora da multi, o adversário nos linkBattleRecords. */
async function noteHoennRecords(container: Container, result: LinkBattleResult, names: Record<string, string>, userId: string, outcome: LinkBattleOutcome): Promise<void> {
  if (regionOf(userId) !== "hoenn") return;
  const rival = result.format === "multi" ? undefined : [...result.winners, ...result.losers].find((id) => id && id !== userId);
  const opponent = rival ? await container.trainers.find(rival) : undefined;
  const trainer = await container.trainers.find(userId);
  await withCampaignLock(userId, () =>
    atomic(container, async () => {
      const row = await lockedCampaign(container, userId);
      if (row?.state.region !== "hoenn") return;
      await fansAfterLinkBattle({ state: row.state, playHours: async () => Math.floor((trainer?.playMs ?? 0) / 3_600_000) }, outcome === "win");
      if (rival && opponent) noteLinkBattle(row.state, { trainerId: opponent.trainerId, name: names[rival] ?? "???" }, outcome);
      await container.campaigns.save(userId, row.state);
    }),
  );
}

/**
 * Fim de uma batalha link (Colosseum): +1 em vitórias, derrotas ou empates de cada jogador (no empate, todos).
 * names é o nome de cada jogador na batalha, para os linkBattleRecords do Emerald.
 * Quem aparece nos dois lados ou repetido conta uma vez só; erro no banco vai para o log e a batalha segue.
 */
export async function recordLinkBattle(container: Container, result: LinkBattleResult, names: Record<string, string> = {}): Promise<void> {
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
    await noteHoennRecords(container, result, names, userId, outcome).catch((error: unknown) => container.logger?.warn("Falha ao gravar a batalha link no save de " + userId, error));
    // missões e conquistas (terminar batalhas contra outros jogadores, vencer 10): as linhas ficam no .missoes
    void container.progress?.({ kind: "link-battle", userId, won: outcome === "win" });
  }
}
