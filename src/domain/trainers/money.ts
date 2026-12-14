import type { TrainerData, TrainerVersionGroup } from "./types.js";

export interface PrizeMoneyOptions {
  /** BATTLE_TYPE_DOUBLE; o padrão é trainer.doubleBattle (CreateNPCTrainerParty faz gBattleTypeFlags |= doubleBattle). */
  doubleBattle?: boolean;
  /** Emerald BATTLE_TYPE_TWO_OPPONENTS: cada treinador paga sem o x2 de dupla (Cmd_getmoneyreward soma A + B). */
  twoOpponents?: boolean;
  /** gBattleStruct->moneyMultiplier (2 com Amulet Coin; o motor de batalha decide). */
  moneyMultiplier?: number;
}

/** Nível do último Pokémon da party nos dados (party[partySize - 1].lvl), como GetTrainerMoneyToGive/Cmd_getmoneyreward. */
export function trainerLastMonLevel(trainer: Pick<TrainerData, "id" | "party">): number {
  const last = trainer.party.at(-1);
  if (!last) throw new Error(`${trainer.id} não tem Pokémon na equipe.`);
  return last.level;
}

/**
 * Dinheiro por vencer um treinador.
 * FRLG Cmd_getmoneyreward (src/battle_script_commands.c): 4 * lastMonLevel * moneyMultiplier * (DOUBLE ? 2 : 1) * gTrainerMoneyTable[classe].
 * Emerald GetTrainerMoneyToGive: o mesmo, mas em BATTLE_TYPE_TWO_OPPONENTS não dobra (cada treinador paga a sua parte).
 * Classes fora da tabela usam a entrada 0xFF (já resolvida em trainer.baseMoney).
 */
export function prizeMoney(
  trainer: Pick<TrainerData, "baseMoney" | "doubleBattle">,
  lastMonLevel: number,
  versionGroup: TrainerVersionGroup,
  options: PrizeMoneyOptions = {},
): number {
  const multiplier = options.moneyMultiplier ?? 1;
  const double = options.doubleBattle ?? trainer.doubleBattle;
  const level = versionGroup === "firered-leafgreen" ? lastMonLevel & 0xff : lastMonLevel;
  const doubleFactor = double && !(versionGroup === "emerald" && options.twoOpponents) ? 2 : 1;
  return (4 * level * multiplier * doubleFactor * trainer.baseMoney) >>> 0;
}
