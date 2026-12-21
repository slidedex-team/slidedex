import type { Container } from "../../core/container.js";
import type { CampaignState } from "./state.js";

/**
 * Quanto tempo um jogador do FireRed leva, em média, até cada marco (minutos desde o começo): chegar nas cidades
 * (FLAG_WORLD_MAP_*, que o jogo marca ao entrar), as insígnias, a Pokédex e o Hall of Fame (FLAG_SYS_GAME_CLEAR).
 */
const MILESTONES: [flag: string, minutes: number][] = [
  ["FLAG_WORLD_MAP_VIRIDIAN_CITY", 10],
  ["FLAG_SYS_POKEDEX_GET", 20],
  ["FLAG_WORLD_MAP_PEWTER_CITY", 50],
  ["FLAG_BADGE01_GET", 70],
  ["FLAG_WORLD_MAP_CERULEAN_CITY", 130],
  ["FLAG_BADGE02_GET", 160],
  ["FLAG_WORLD_MAP_VERMILION_CITY", 210],
  ["FLAG_BADGE03_GET", 260],
  ["FLAG_WORLD_MAP_LAVENDER_TOWN", 320],
  ["FLAG_WORLD_MAP_CELADON_CITY", 380],
  ["FLAG_BADGE04_GET", 420],
  ["FLAG_WORLD_MAP_FUCHSIA_CITY", 560],
  ["FLAG_BADGE05_GET", 600],
  ["FLAG_WORLD_MAP_SAFFRON_CITY", 660],
  ["FLAG_BADGE06_GET", 720],
  ["FLAG_WORLD_MAP_CINNABAR_ISLAND", 780],
  ["FLAG_BADGE07_GET", 840],
  ["FLAG_BADGE08_GET", 960],
  ["FLAG_WORLD_MAP_INDIGO_PLATEAU_EXTERIOR", 1000],
  ["FLAG_SYS_GAME_CLEAR", 1080],
];

/** O tempo de jogo estimado pelo ponto da campanha em que o jogador está (o marco mais adiantado que ele já passou). */
export function estimatePlayMs(state: Pick<CampaignState, "flags">): number {
  const flags = new Set(state.flags);
  return Math.max(0, ...MILESTONES.filter(([flag]) => flags.has(flag)).map(([, minutes]) => minutes)) * 60_000;
}

/**
 * Uma vez por save: quem jogou antes do relógio novo ganha o tempo estimado pelo progresso (se o contado for menor);
 * dali em diante só o relógio conta (TrainerRepository.touch).
 */
export async function estimateOldPlayTimes(container: Pick<Container, "campaigns" | "trainers">): Promise<number> {
  let updated = 0;
  for (const row of await container.campaigns.withoutPlayClock()) {
    if (row.state.playClock) continue;
    await container.trainers.raisePlayMs(row.userId, estimatePlayMs(row.state));
    await container.campaigns.markPlayClock(row.userId);
    updated++;
  }
  return updated;
}
