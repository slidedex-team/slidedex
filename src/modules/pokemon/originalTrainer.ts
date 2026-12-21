import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { inGameTradeOf } from "../campaign/ingameTrades.js";

/** gText_FiveMarks: o nome que o jogo mostra quando não sabe. */
export const UNKNOWN_OT_NAME = "?????";

export interface OriginalTrainer {
  name: string;
  gender: "male" | "female";
}

/**
 * O treinador original (OT) de um Pokémon para o resumo e a Day-Care. O guardado vale; sem ele (Pokémon de antes do campo),
 * quem tem o OT ID do dono é dele, o de uma troca com NPC é do NPC (OT ID e personalidade fixos do ingame_trades.h) e o
 * resto, que veio de outro jogador antes de o OT viajar junto, fica "?????". Sem o bit de gênero, MON_DATA_OT_GENDER é 0
 * (MALE).
 */
export function originalTrainer(mon: Pick<PokemonInstance, "otId" | "personality" | "otName" | "otGender">, owner: OriginalTrainer & { otId?: number }): OriginalTrainer {
  if (mon.otName) return { name: mon.otName, gender: mon.otGender ?? "male" };
  if (owner.otId === undefined || mon.otId >>> 0 === owner.otId >>> 0) return { name: owner.name, gender: owner.gender };
  const npc = inGameTradeOf(mon);
  if (npc) return { name: npc.ot, gender: npc.otGender };
  return { name: UNKNOWN_OT_NAME, gender: "male" };
}

/**
 * O OT que viaja com o Pokémon numa troca entre jogadores: se ainda não estava guardado, é o de quem manda (como o
 * MON_DATA_OT_NAME, que nunca muda de dono). Quem não é do remetente nem de NPC continua sem nome.
 */
export function stampOriginalTrainer(mon: PokemonInstance, sender: OriginalTrainer & { otId: number }): PokemonInstance {
  if (mon.otName) return mon;
  const known = originalTrainer(mon, sender);
  if (known.name === UNKNOWN_OT_NAME) return mon;
  return { ...mon, otName: known.name, otGender: known.gender };
}
