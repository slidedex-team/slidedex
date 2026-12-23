import { isDeepStrictEqual } from "node:util";
import { mapEntry, resetMapData, runMapLoadScripts } from "../modules/campaign/engine.js";
import { mapScript, runSilently, type ScriptHost } from "../modules/campaign/script.js";
import { newGame, newHoennGame, type CampaignState } from "../modules/campaign/state.js";
import type { World } from "../modules/campaign/world.js";

/** Um host só para os scripts de entrada: sem mochila, equipe nem dinheiro (o que pedir isso fica como no começo do jogo). */
function quietHost(world: World, state: CampaignState): ScriptHost {
  const no = async () => false;
  return {
    world,
    state,
    playerName: "",
    rivalName: "",
    female: false,
    itemName: (constant) => constant,
    speciesDex: () => undefined,
    speciesName: () => "",
    addItem: no,
    removeItem: no,
    hasItem: no,
    giveMon: async () => undefined,
    heal: async () => {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
    money: async () => 0,
    spendMoney: no,
    party: async () => [],
    tradeMon: async () => {},
  };
}

/** O save de quem acabou de começar. No Emerald as flags do começo são postas pelo próprio jogo (EventScript_ResetAllMapFlags). */
export async function beginning(world: World): Promise<CampaignState> {
  if (world.region !== "hoenn") return newGame();
  const state = newHoennGame();
  await runSilently(quietHost(world, state), "EventScript_ResetAllMapFlags", mapEntry);
  return state;
}

/** Os scripts que runMapLoadScripts roda ao entrar: sem nenhum deles, o mapa fica como o resetMapData deixou. */
const ENTRY_SCRIPTS = ["MAP_SCRIPT_ON_TRANSITION", "MAP_SCRIPT_ON_LOAD", "MAP_SCRIPT_ON_RESUME", "MAP_SCRIPT_ON_WARP_INTO_MAP_TABLE"];

/** Uma cópia do save para os scripts mexerem. As flags e as vars são listas novas com os mesmos textos (o structuredClone copiaria cada um). */
const copyOf = (state: CampaignState): CampaignState => Object.assign(structuredClone({ ...state, frames: [], flags: [], vars: {} }) as CampaignState, { flags: [...state.flags], vars: { ...state.vars } });

/** O que o mapa não mudou volta a ser o do próprio save: cada pessoa tem uma cópia para cada um dos 400 mapas, e quase nada muda entre elas. */
function sharing(state: CampaignState, there: CampaignState): CampaignState {
  const [from, to] = [state, there] as unknown as [Record<string, unknown>, Record<string, unknown>];
  for (const key of Object.keys(to)) if (typeof to[key] === "object" && isDeepStrictEqual(to[key], from[key])) to[key] = from[key];
  return there;
}

/**
 * Um mapa no momento da história de alguém, como o bot mostraria agora. No mapa em que o jogador está, o próprio save
 * com a cena (o que a tela do bot desenha). Nos outros, como o bot deixaria ao entrar nele agora: o que zera na
 * entrada (resetMapData: a cena de outro mapa não vale aqui) e os scripts de entrada (runMapLoadScripts: as portas
 * trancadas do Silph Co, as da Liga, os interruptores da Mansion, quem muda de lugar ou some por flag ou var). Os
 * scripts rodam numa cópia: o save não muda.
 */
export async function storyState(world: World, state: CampaignState, mapId: string): Promise<CampaignState> {
  if (mapId === state.map) return state;
  const copy = copyOf(state);
  delete copy.script;
  copy.map = mapId;
  const map = world.maps[mapId];
  resetMapData(copy, mapId, map);
  if (!map || !ENTRY_SCRIPTS.some((type) => mapScript(world, map, type))) return sharing(state, copy);
  const entered = copyOf(copy);
  try {
    await runMapLoadScripts(quietHost(world, entered), map);
    return sharing(state, entered);
  } catch {
    return sharing(state, copy);
  }
}

/** storyState de vários mapas de uma vez. */
export async function storyStates(world: World, state: CampaignState, mapIds: Iterable<string>): Promise<Map<string, CampaignState>> {
  const result = new Map<string, CampaignState>();
  for (const mapId of mapIds) if (!result.has(mapId)) result.set(mapId, await storyState(world, state, mapId));
  return result;
}
