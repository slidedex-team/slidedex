import { cryptoRng, LCG_INCREMENT, LCG_MULTIPLIER, lcgAdvance, type GameRng } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";
import type { CampaignState } from "./state.js";

/** Quadros por segundo do GBA: 16,78 MHz divididos pelos 280.896 ciclos de cada quadro (~59,73). */
export const GBA_FPS = 16777216 / 280896;

export function frameAt(now: number): number {
  return Math.floor((now * GBA_FPS) / 1000);
}

/**
 * O gRngValue do jogador. Começa como no SeedRngAndSetTrainerId (16 bits do timer) e, como o VBlankIntr
 * chama Random() uma vez por quadro, anda sozinho um passo a cada quadro de tempo real. Os quadros que
 * passaram entram na primeira vez que a ação usa o gerador; abrir o jogo sem sortear nada não muda o save.
 */
export function syncGameRng(state: CampaignState, clock: () => number = Date.now): GameRng {
  if (!state.rng) state.rng = { value: cryptoRng.next32() & 0xffff, frame: frameAt(clock()) };
  const holder = state.rng;
  let synced = false;
  const sync = () => {
    if (synced) return;
    synced = true;
    const frame = frameAt(clock());
    if (frame <= holder.frame) return;
    holder.value = lcgAdvance(holder.value, frame - holder.frame);
    holder.frame = frame;
  };
  const next16 = (): number => {
    sync();
    holder.value = (Math.imul(holder.value, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    return holder.value >>> 16;
  };
  return {
    next16,
    next32: () => {
      const low = next16();
      return (low | (next16() << 16)) >>> 0;
    },
    get state() {
      sync();
      return holder.value;
    },
  };
}

/** O gRngValue atual (com os quadros que passaram), para a batalha continuar dele. */
export function gameRngState(rng: Rng | undefined): number | undefined {
  return rng && "state" in rng ? (rng as GameRng).state : undefined;
}
