import type { MinigameKind } from "../campaign/state.js";
import * as crush from "./berryCrush.js";
import * as jump from "./pokemonJump.js";
import * as dodrio from "./dodrio.js";
import * as blender from "./berryBlender.js";
import { CONTESTANTS } from "../campaign/emerald/contestRules.js";

export const TITLES: Record<MinigameKind, string> = { "berry-crush": "Berry Crush", "pokemon-jump": "Pokémon Jump", dodrio: "Dodrio Berry Picking", "berry-blender": "Berry Blender", contest: "Concurso em grupo" };

export const LIMITS: Record<MinigameKind, { min: number; max: number }> = {
  "berry-crush": { min: crush.MIN_PLAYERS, max: crush.MAX_PLAYERS },
  "pokemon-jump": { min: jump.MIN_PLAYERS, max: jump.MAX_PLAYERS },
  dodrio: { min: dodrio.MIN_PLAYERS, max: dodrio.MAX_PLAYERS },
  "berry-blender": { min: blender.MIN_PLAYERS, max: blender.MAX_PLAYERS },
  contest: { min: 2, max: CONTESTANTS },
};
