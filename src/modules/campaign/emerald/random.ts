import { cryptoRng, random16 as draw16 } from "../../../domain/pokemon/rng.js";
import type { ScriptHost } from "../script.js";

type Roller = Pick<ScriptHost, "rng">;

/** Random() */
export const random16 = (host: Roller): number => draw16(host.rng ?? cryptoRng);
/** !rbernoulli(1, den): Random() <= 0xFFFF / den */
export const chance = (host: Roller, den: number): boolean => random16(host) <= Math.floor(0xffff / den);
