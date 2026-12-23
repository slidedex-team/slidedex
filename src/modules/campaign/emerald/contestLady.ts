import { cryptoRng, random16 } from "../../../domain/pokemon/rng.js";
import type { Pokeblock } from "../../../domain/battle/types.js";
import { pauseScript, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { ladyOf as lilycoveLadyOf } from "./lilycoveLady.js";
import type { EmeraldPart } from "./parts.js";

/** lilycove_lady.c: a Contest Lady do Centro Pokémon de Lilycove, que pede um Pokéblock para o Pokémon dela. */

/** Na ordem de CONTEST_CATEGORY_*: o Pokémon dela, o nome dele e o que ele mostra. */
const MONS = [
  { gfx: "OBJ_EVENT_GFX_ZIGZAGOON_1", species: 263, name: "HANDSOME", quality: "estilo", flavor: "spicy" },
  { gfx: "OBJ_EVENT_GFX_SKITTY", species: 300, name: "VINNY", quality: "beleza", flavor: "dry" },
  { gfx: "OBJ_EVENT_GFX_POOCHYENA", species: 261, name: "MOREME", quality: "fofura", flavor: "sweet" },
  { gfx: "OBJ_EVENT_GFX_KECLEON", species: 352, name: "IRONHARD", quality: "inteligência", flavor: "bitter" },
  { gfx: "OBJ_EVENT_GFX_PIKACHU", species: 25, name: "MUSCLE", quality: "força", flavor: "sour" },
] as const;
/** sLilycoveLadyGfxId: a do quiz, a dos favores e a dos Contests. */
const LADIES = ["OBJ_EVENT_GFX_WOMAN_4", "OBJ_EVENT_GFX_WOMAN_2", "OBJ_EVENT_GFX_GIRL_2"] as const;
const CONTEST_LADY = 2;
/** LILYCOVE_LADY_GIFT_THRESHOLD */
const ENOUGH = 5;

/** Qual das três está no Centro Pokémon (lilycoveLady.ts). */
const lilycoveLady = (host: ScriptHost): number => lilycoveLadyOf(host).id;

const ladyOf = (host: ScriptHost) => (host.state.contestLady ??= { category: random16(host.rng ?? cryptoRng) % MONS.length, good: 0, other: 0 });

/** GivePokeblockToContestLady: verdadeiro se ele tem o sabor da categoria do Pokémon dela. */
export function feedContestLady(state: CampaignState, block: Pokeblock): boolean {
  const lady = state.contestLady;
  if (!lady) return false;
  const liked = block[MONS[lady.category]!.flavor] > 0;
  if (liked) lady.good++;
  else lady.other++;
  return liked;
}

export const contestLadyPart: EmeraldPart = {
  async special({ host, state, run }, name, result) {
    switch (name) {
      case "SetLilycoveLadyGfx": {
        const id = lilycoveLady(host);
        state.vars.VAR_OBJ_GFX_ID_0 = LADIES[id]!;
        if (id === CONTEST_LADY) state.vars.VAR_OBJ_GFX_ID_1 = MONS[ladyOf(host).category]!.gfx;
        state.vars.VAR_RESULT = id === CONTEST_LADY ? 1 : 0;
        return "next";
      }
      case "Script_GetLilycoveLadyId":
        state.vars.VAR_RESULT = lilycoveLady(host);
        return "next";
      case "HasPlayerGivenContestLadyPokeblock":
        result(ladyOf(host).given ? 1 : 0);
        return "next";
      case "ShouldContestLadyShowGoOnAir":
        result(ladyOf(host).good >= ENOUGH || ladyOf(host).other >= ENOUGH ? 1 : 0);
        return "next";
      case "Script_BufferContestLadyCategoryAndMonName": {
        const mon = MONS[ladyOf(host).category]!;
        state.strVars.STR_VAR_1 = mon.name;
        state.strVars.STR_VAR_2 = mon.quality;
        return "next";
      }
      case "OpenPokeblockCaseForContestLady":
        return pauseScript(host, run, { kind: "pokeblocks", where: "lady" });
      case "SetContestLadyGivenPokeblock":
        ladyOf(host).given = true;
        return "next";
      case "GetContestLadyMonSpecies":
        state.vars.VAR_0x8005 = MONS[ladyOf(host).category]!.species;
        return "next";
      case "GetContestLadyCategory":
        result(ladyOf(host).category);
        return "next";
      default:
        return undefined;
    }
  },
};
