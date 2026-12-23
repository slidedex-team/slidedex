import { BELIAL_CAVE, BELIAL_GFX, BELIAL_TRAINER, belialData, belialTexts } from "../../domain/belial.js";
import { dayKey } from "../chat/rules.js";
import type { CampaignState } from "./state.js";
import type { ScriptBundle, WorldGraphics, WorldMap } from "./world.js";

/**
 * O Collector Belial (ROM hack "Satanic Lavender Town", 7G06, 2012): depois da Elite dos Quatro, a parede de pedra ao
 * lado do Poké Mart de Lavender dá passagem, uma vez por dia. Perder não custa nada: só o susto e a volta ao Centro.
 */
const LAVENDER = "MAP_LAVENDER_TOWN";
const CENTER = "MAP_LAVENDER_TOWN_POKEMON_CENTER_1F";
/** O dia (de Brasília) em que o jogador enfrentou o Belial pela última vez. */
const DAY_VAR = "SLIDEDEX_BELIAL_DAY";
const WALL = "SLIDEDEX_BELIAL_WALL";
const ROCKS = "SLIDEDEX_BELIAL_ROCKS";
const FLAG = "FLAG_" + BELIAL_TRAINER;

const PASSAGE = { shut: 0, open: 1, rocks: 2 } as const;

/** Fechada antes do Hall da Fama; aberta uma vez por dia; com as pedras na frente depois da batalha do dia. */
export function belialPassage(state: Pick<CampaignState, "flags" | "vars">, now = Date.now()): number {
  if (!state.flags.includes("FLAG_SYS_GAME_CLEAR")) return PASSAGE.shut;
  return state.vars[DAY_VAR] === dayKey(now) ? PASSAGE.rocks : PASSAGE.open;
}

/** Outro dia: o Belial espera de novo. */
export function belialReturns(state: CampaignState): void {
  state.flags = state.flags.filter((flag) => flag !== FLAG);
}

export function belialFought(state: CampaignState, now = Date.now()): void {
  state.vars[DAY_VAR] = dayKey(now);
}

export const BELIAL_WAKE = { map: CENTER, x: 7, y: 4 };

function scripts(passage: { x: number; y: number }): Record<string, string[][]> {
  const at = [String(passage.x), String(passage.y)];
  return {
    SlideDex_LavenderTown_OnLoad: [
      ["specialvar", "VAR_RESULT", "SlideDexBelialPassage"],
      ["goto_if_eq", "VAR_RESULT", String(PASSAGE.open), "SlideDex_LavenderTown_Open"],
      ["goto_if_eq", "VAR_RESULT", String(PASSAGE.rocks), "SlideDex_LavenderTown_Rocks"],
      ["end"],
    ],
    SlideDex_LavenderTown_Open: [["special", "SlideDexBelialReturns"], ["setmetatile", ...at, WALL, "0"], ["end"]],
    SlideDex_LavenderTown_Rocks: [["setmetatile", ...at, ROCKS, "1"], ["end"]],
    SlideDex_EventScript_BelialSign: [["msgbox", "SlideDex_Text_BelialSign", "MSGBOX_SIGN"], ["end"]],
    SlideDex_EventScript_Belial: [
      ["goto_if_defeated", BELIAL_TRAINER, "SlideDex_EventScript_BelialPostBattle"],
      ["trainerbattle_double", BELIAL_TRAINER, "SlideDex_Text_BelialIntro", "SlideDex_Text_BelialDefeat", "SlideDex_Text_BelialNotEnoughMons", "FALSE", "SLIDEDEX_KEEP_GOING"],
      ["special", "SlideDexBelialFought"],
      ["specialvar", "VAR_RESULT", "GetBattleOutcome"],
      ["goto_if_ne", "VAR_RESULT", "B_OUTCOME_WON", "SlideDex_EventScript_BelialLost"],
      ["settrainerflag", BELIAL_TRAINER],
      ["end"],
    ],
    SlideDex_EventScript_BelialPostBattle: [["msgbox", "SlideDex_Text_BelialPostBattle", "MSGBOX_AUTOCLOSE"], ["end"]],
    SlideDex_EventScript_BelialLost: [["special", "SlideDexBelialScene"], ["special", "SlideDexBelialWakeUp"], ["end"]],
  };
}

/** Põe o Belial no mundo de Kanto. A caverna não entra nas listas de mapas (site, viagem): só a passagem leva até ela. */
export function addBelial(maps: Record<string, WorldMap>, bundle: ScriptBundle, texts: Record<string, string>, graphics: Record<string, WorldGraphics>): void {
  const lavender = maps[LAVENDER];
  if (!lavender) return;
  const { lavender: town, cave } = belialData();
  const { warp, passage, wall, rocks, ...drawn } = town;
  const { entrance, exit, belial, sign, ...cavern } = cave;
  const cells = [...drawn.cells];
  cells[passage.y * drawn.width + passage.x]! |= 1 << 12;
  maps[LAVENDER] = {
    ...lavender,
    ...drawn,
    cells,
    warps: [...lavender.warps, { ...warp, dest: BELIAL_CAVE, destWarp: 0 }],
    metatiles: { ...lavender.metatiles, [WALL]: wall, [ROCKS]: rocks },
    maze: { x: passage.x, dest: BELIAL_CAVE },
  };
  Object.defineProperty(maps, BELIAL_CAVE, {
    enumerable: false,
    configurable: true,
    writable: true,
    value: {
      id: BELIAL_CAVE,
      name: "SlideDex_BelialCave",
      type: "MAP_TYPE_UNDERGROUND",
      mapsec: "MAPSEC_LAVENDER_TOWN",
      ...cavern,
      connections: [],
      // por onde se entra não há volta; a saída da ROM (Route 10, porta 5) não existe, e aqui dá na do Rock Tunnel, em cima de Lavender
      warps: [{ ...entrance, dest: LAVENDER, destWarp: lavender.warps.length, landing: true }, { ...exit, dest: "MAP_ROUTE10", destWarp: 1 }],
      objects: [{ id: "LOCALID_SLIDEDEX_BELIAL", gfx: BELIAL_GFX, x: belial.x, y: belial.y, elevation: belial.elevation, movement: "MOVEMENT_TYPE_FACE_DOWN", script: "SlideDex_EventScript_Belial", flag: null, trainerType: "TRAINER_TYPE_NORMAL", sight: String(belial.sight) }],
      coords: [],
      bgs: [{ type: "sign", x: sign.x, y: sign.y, script: "SlideDex_EventScript_BelialSign", facing: "BG_EVENT_PLAYER_FACING_ANY" }],
      encounters: null,
      weather: "fog",
    } satisfies WorldMap,
  });
  graphics[BELIAL_GFX] = graphics.OBJ_EVENT_GFX_TRAINER_TOWER_DUDE!;
  Object.assign(bundle.scripts, scripts(passage));
  const entry = (bundle.scripts[lavender.name + "_MapScripts"] ??= []);
  if (!entry.some(([, which]) => which === "MAP_SCRIPT_ON_LOAD")) entry.unshift(["map_script", "MAP_SCRIPT_ON_LOAD", "SlideDex_LavenderTown_OnLoad"]);
  for (const [label, { en, pt }] of Object.entries(belialTexts())) texts[label] = pt || en;
}
