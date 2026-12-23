import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { CampaignRow } from "../../db/schema.js";
import { withCampaignLock } from "./lock.js";

/**
 * Os números do verso do Cartão de Treinador que o jogo guarda em gSaveBlock1Ptr->gameStats (GetCappedGameStat no cartão):
 * - SLIDEDEX_STAT_POKEMON_TRADES: GAME_STAT_POKEMON_TRADES, a troca por cabo terminada (trade_scene.c:2606); a da Union Room
 *   e a com NPC (CB2_InGameTrade) não contam;
 * - SLIDEDEX_STAT_UNION_ROOM: GAME_STAT_NUM_UNION_ROOM_BATTLES, cada troca (union_room.c:1727) e batalha (union_room_battle.c:59)
 *   da Union Room;
 * - SLIDEDEX_STAT_BERRY_CRUSH: GAME_STAT_BERRY_CRUSH_POINTS, cada partida de Berry Crush (ResetGame, berry_crush.c:2428);
 * - SLIDEDEX_STAT_EVOLVED_POKEMON e SLIDEDEX_STAT_CHECKED_POKEDEX: as evoluções e as vezes que o jogador abriu a Pokédex, que
 *   o Storyteller de Mauville conta.
 */
export type GameStat = "SLIDEDEX_STAT_POKEMON_TRADES" | "SLIDEDEX_STAT_UNION_ROOM" | "SLIDEDEX_STAT_BERRY_CRUSH" | "SLIDEDEX_STAT_EVOLVED_POKEMON" | "SLIDEDEX_STAT_CHECKED_POKEDEX";

/** O save com a linha travada (CampaignRepository.lock), para quem já está dentro de atomic. */
export async function lockedCampaign(container: Container, userId: string): Promise<CampaignRow | undefined> {
  const { campaigns } = container;
  // os repositórios de mentira dos testes não têm banco para travar
  return campaigns?.lock ? campaigns.lock(userId) : campaigns?.get(userId);
}

/** IncrementGameStat (overworld.c:366): para em 0xFFFFFF. */
const GAME_STAT_MAX = 0xffffff;

/** +1 no número de quem já está na vez dele e dentro de atomic. */
export async function countInTurn(container: Container, userId: string, stat: GameStat): Promise<void> {
  const row = await lockedCampaign(container, userId);
  if (!row) return;
  const state = row.state;
  state.vars[stat] = Math.min(GAME_STAT_MAX, (Number(state.vars[stat] ?? 0) || 0) + 1);
  await container.campaigns.save(userId, state);
}

/** +1 no número de cada jogador (uma vez por pessoa), na campanha dele; quem ainda não tem campanha fica de fora. */
export async function incrementGameStat(container: Container, userIds: readonly string[], stat: GameStat): Promise<void> {
  for (const userId of new Set(userIds)) {
    await withCampaignLock(userId, () =>
      atomic(container, () => countInTurn(container, userId, stat)),
    ).catch((error: unknown) => container.logger?.warn("Falha ao contar " + stat + " de " + userId, error));
  }
}
