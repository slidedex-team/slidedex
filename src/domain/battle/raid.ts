import type { MajorStatus } from "../pokemon/types.js";

/**
 * Raid do servidor (SlideDex): vários jogadores batalham ao mesmo tempo contra o mesmo chefe, cada um na sua batalha
 * selvagem 1x1 com as regras do FireRed. O HP do chefe são várias barras do HP normal da espécie: esvaziou uma, a
 * próxima entra na hora, e ele só desmaia na última. Quem junta as batalhas é o src/modules/raid.
 */
export interface RaidState {
  id: string;
  /** Barras cheias que ainda vêm depois da que está na tela. */
  bars: number;
  /** HP que este jogador já tirou do chefe nesta raid (somando as batalhas anteriores dele). */
  dealt: number;
}

/** Como o chefe está agora: o que todas as batalhas da raid dividem. */
export interface RaidFoe {
  hp: number;
  bars: number;
  status: MajorStatus | null;
  sleepTurns: number;
}

export const RAID_EXP_MAX = 3;

/** A EXP de derrotar o chefe vale de 1 a 3 vezes, pelo HP que o jogador tirou (2 barras ou mais = 3). Sem tirar HP, nada. */
export function raidExpMultiplier(dealt: number, barHp: number): number {
  if (dealt <= 0) return 0;
  return Math.min(RAID_EXP_MAX, 1 + Math.floor((dealt / barHp) * 10) / 10);
}
