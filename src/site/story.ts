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

/**
 * Um mapa no momento da história de alguém, como o bot mostraria agora. No mapa em que o jogador está, o próprio save
 * com a cena (o que a tela do bot desenha). Nos outros, como o bot deixaria ao entrar nele agora: o que zera na
 * entrada (resetMapData: a cena de outro mapa não vale aqui) e os scripts de entrada (runMapLoadScripts: as portas
 * trancadas do Silph Co, as da Liga, os interruptores da Mansion, quem muda de lugar ou some por flag ou var). Os
 * scripts rodam numa cópia: o save não muda.
 */
export async function storyState(world: World, state: CampaignState, mapId: string): Promise<CampaignState> {
  if (mapId === state.map) return state;
  const copy = structuredClone({ ...state, frames: [] }) as CampaignState;
  delete copy.script;
  copy.map = mapId;
  const map = world.maps[mapId];
  resetMapData(copy, mapId, map);
  if (!map || !ENTRY_SCRIPTS.some((type) => mapScript(world, map, type))) return copy;
  const entered = structuredClone(copy);
  try {
    await runMapLoadScripts(quietHost(world, entered), map);
    return entered;
  } catch {
    return copy;
  }
}

/** storyState de vários mapas de uma vez. */
export async function storyStates(world: World, state: CampaignState, mapIds: Iterable<string>): Promise<Map<string, CampaignState>> {
  const result = new Map<string, CampaignState>();
  for (const mapId of mapIds) if (!result.has(mapId)) result.set(mapId, await storyState(world, state, mapId));
  return result;
}
