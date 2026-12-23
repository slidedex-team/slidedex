import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import { getVar, hasFlag, pauseScript, setFlag, type ScriptHost } from "../script.js";
import { mapLabel } from "../world.js";
import { bikeOf } from "./walk.js";
import { hoennMenu, hoennScrollMenu } from "./menus.js";
import type { EmeraldPart } from "./parts.js";

/** O que a história do Emerald pede ao código C: os ginásios, o bondinho, o S.S. Tidal, o elevador e os menus. */

const put = (host: ScriptHost, x: number, y: number, metatile: string, collision: number) => {
  (host.state.session.tiles ??= {})[x + "," + y] = { metatile, collision };
};

/** PetalburgGymSetDoorMetatiles: as portas de cada sala (o x de cada uma e o y da linha de cima). */
const PETALBURG_DOORS: Record<number, readonly [xs: readonly number[], y: number]> = {
  1: [[1, 7], 104],
  2: [[1, 7], 78],
  3: [[1, 7], 91],
  4: [[7], 39],
  5: [[1, 7], 52],
  6: [[1], 65],
  7: [[7], 13],
  8: [[1], 26],
};

const MAUVILLE_SWITCHES = [[0, 15], [4, 12], [3, 9], [8, 9]] as const;
/** Os blocos do outro estado das barreiras (os do primeiro são os do mapa). */
const mauvilleBarriers = (host: ScriptHost) =>
  (host.world.scripts.scripts.MauvilleCity_Gym_EventScript_SetAltBarriers ?? []).flatMap(([op, x, y, metatile, collision]) => (op === "setmetatile" ? [{ x: Number(x), y: Number(y), metatile: metatile!, collision: collision === "TRUE" ? 1 : 0 }] : []));

const SS_TIDAL = ["Slateport City", "Battle Frontier", "Southern Island", "Navel Rock", "Birth Island", "Faraway Island", "Sair"];
const SS_TIDAL_EXIT = 6;
/** A passagem de cada ilha de evento, a flag que libera o destino e a de quem já mostrou a passagem. */
const TICKETS = [
  { selection: 2, item: "ITEM_EON_TICKET", enabled: "FLAG_ENABLE_SHIP_SOUTHERN_ISLAND", shown: "FLAG_SHOWN_EON_TICKET" },
  { selection: 3, item: "ITEM_MYSTIC_TICKET", enabled: "FLAG_ENABLE_SHIP_NAVEL_ROCK", shown: "FLAG_SHOWN_MYSTIC_TICKET" },
  { selection: 4, item: "ITEM_AURORA_TICKET", enabled: "FLAG_ENABLE_SHIP_BIRTH_ISLAND", shown: "FLAG_SHOWN_AURORA_TICKET" },
  { selection: 5, item: "ITEM_OLD_SEA_MAP", enabled: "FLAG_ENABLE_SHIP_FARAWAY_ISLAND", shown: "FLAG_SHOWN_OLD_SEA_MAP" },
];

/** CreateLilycoveSSTidalMultichoice: os destinos que aparecem (VAR_0x8004 = 1: só as passagens ainda não mostradas). */
async function tidalSelections(host: ScriptHost, first: boolean): Promise<number[]> {
  const { state } = host;
  const result = first ? [] : [0, ...(hasFlag(state, "FLAG_MET_SCOTT_ON_SS_TIDAL") ? [1] : [])];
  for (const { selection, item, enabled, shown } of TICKETS) {
    if (!hasFlag(state, enabled) || !(await host.hasItem(item, 1)) || (first && hasFlag(state, shown))) continue;
    result.push(selection);
    if (first) setFlag(state, shown);
  }
  return [...result, SS_TIDAL_EXIT];
}

const ABNORMAL_MAPS = ["ROUTE114", "ROUTE114", "ROUTE115", "ROUTE115", "ROUTE116", "ROUTE116", "ROUTE118", "ROUTE118", "ROUTE105", "ROUTE105", "ROUTE125", "ROUTE125", "ROUTE127", "ROUTE127", "ROUTE129", "ROUTE129"];
const TERRA_CAVES = 8;
const FLOORS = ["5F", "4F", "3F", "2F", "1F"];

export const storyPart: EmeraldPart = {
  async command({ host, run }, op, args) {
    if (op !== "multichoice" && op !== "multichoicedefault" && op !== "multichoicegrid") return undefined;
    const options = hoennMenu(host.world, args[2]!);
    if (!options) return undefined;
    const number = (arg: string | undefined) => Number(arg?.startsWith("VAR_") ? getVar(host.state, arg) : arg) || 0;
    const extra = op === "multichoicedefault" ? { cursor: number(args[3]) } : op === "multichoicegrid" ? { columns: Math.max(1, number(args[3])) } : {};
    return pauseScript(host, run, { kind: "choice", options, x: number(args[0]), y: number(args[1]), ...extra });
  },
  async special({ host, state, run, entry }, name, result) {
    const var8004 = Number(getVar(state, "VAR_0x8004")) || 0;
    switch (name) {
      case "ShowScrollableMultichoice":
        return pauseScript(host, run, { kind: "choice", options: hoennScrollMenu(var8004) });
      case "PetalburgGymSlideOpenRoomDoors":
      case "PetalburgGymUnlockRoomDoors": {
        const [xs, y] = PETALBURG_DOORS[var8004] ?? [[], 0];
        for (const x of xs) {
          put(host, x, y, "METATILE_PetalburgGym_SlidingDoor_Frame4", 1);
          put(host, x, y + 1, "METATILE_PetalburgGym_SlidingDoor_Frame4+8", 1);
        }
        return "next";
      }
      case "MauvilleGymPressSwitch":
        MAUVILLE_SWITCHES.forEach(([x, y], index) => put(host, x, y, index === var8004 ? "METATILE_MauvilleGym_PressedSwitch" : "METATILE_MauvilleGym_RaisedSwitch", 0));
        return "next";
      case "MauvilleGymSetDefaultBarriers":
        // cada barreira ligada desliga e cada desligada liga: o ginásio só tem dois estados, e a flag muda depois do special
        for (const { x, y, metatile, collision } of mauvilleBarriers(host)) {
          if (hasFlag(state, "FLAG_MAUVILLE_GYM_BARRIERS_STATE")) delete state.session.tiles?.[x + "," + y];
          else put(host, x, y, metatile, collision);
        }
        return "next";
      case "MauvilleGymDeactivatePuzzle":
        for (const [x, y] of MAUVILLE_SWITCHES) put(host, x, y, "METATILE_MauvilleGym_PressedSwitch", 0);
        // tudo desligado: os feixes verdes como no segundo estado e os vermelhos como no mapa
        for (const { x, y, metatile, collision } of mauvilleBarriers(host)) {
          if (/_On$/.test(metatile) && metatile !== "METATILE_MauvilleGym_PoleBottom_On") delete state.session.tiles?.[x + "," + y];
          else put(host, x, y, metatile, collision);
        }
        return "next";
      case "CableCarWarp":
        state.setWarp = { map: var8004 ? "MAP_ROUTE112_CABLE_CAR_STATION" : "MAP_MT_CHIMNEY_CABLE_CAR_STATION", x: 6, y: 4 };
        return "next";
      case "CableCar": {
        const target = state.setWarp;
        state.setWarp = undefined;
        if (target) await entry.enterMap(host, target.map, target.x, target.y, "down");
        return "end";
      }
      case "ScriptMenu_CreateLilycoveSSTidalMultichoice": {
        const selections = await tidalSelections(host, var8004 === 1);
        state.strVars.SLIDEDEX_TIDAL = selections.join(",");
        return pauseScript(host, run, { kind: "choice", options: selections.map((selection) => SS_TIDAL[selection]!) });
      }
      case "GetLilycoveSSTidalSelection":
        state.vars.VAR_RESULT = Number(state.strVars.SLIDEDEX_TIDAL?.split(",")[Number(getVar(state, "VAR_RESULT"))] ?? SS_TIDAL_EXIT);
        delete state.strVars.SLIDEDEX_TIDAL;
        return "next";
      case "GetDeptStoreDefaultFloorChoice":
        result(Math.max(0, FLOORS.findIndex((floor) => state.dynamicWarp?.map === "MAP_LILYCOVE_CITY_DEPARTMENT_STORE_" + floor)));
        return "next";
      case "SetDeptStoreFloor": {
        const floor = /_DEPARTMENT_STORE_(?:(\d)F|(ROOFTOP))$/.exec(state.dynamicWarp?.map ?? "");
        state.vars.VAR_DEPT_STORE_FLOOR = floor?.[2] ? 15 : 3 + Number(floor?.[1] ?? 1);
        return "next";
      }
      case "ScriptMenu_CreateStartMenuForPokenavTutorial":
        return pauseScript(host, run, { kind: "choice", options: ["Pokédex", "Pokémon", "Mochila", "PokéNav", host.playerName, "Salvar", "Opções", "Sair"] });
      case "GetPlayerAvatarBike": {
        const bike = bikeOf(host.world.maps[state.map], state);
        result(bike === "acro" ? 1 : bike === "mach" ? 2 : 0);
        return "next";
      }
      case "CreateAbnormalWeatherEvent": {
        // depois de um dos dois vencido, só o clima do outro aparece
        const rng = host.rng ?? cryptoRng;
        state.vars.VAR_ABNORMAL_WEATHER_STEP_COUNTER = 0;
        const roll = randomCall(rng);
        const terra = hasFlag(state, "FLAG_DEFEATED_KYOGRE") || (!hasFlag(state, "FLAG_DEFEATED_GROUDON") && roll % 2 === 0);
        const decided = hasFlag(state, "FLAG_DEFEATED_KYOGRE") || hasFlag(state, "FLAG_DEFEATED_GROUDON") ? roll : randomCall(rng);
        state.vars.VAR_ABNORMAL_WEATHER_LOCATION = (decided % TERRA_CAVES) + 1 + (terra ? 0 : TERRA_CAVES);
        return "next";
      }
      case "GetAbnormalWeatherMapNameAndType": {
        const location = Number(getVar(state, "VAR_ABNORMAL_WEATHER_LOCATION"));
        state.strVars.STR_VAR_1 = mapLabel("MAP_" + ABNORMAL_MAPS[location - 1]);
        result(location <= TERRA_CAVES ? 0 : 1);
        return "next";
      }
      case "ShouldTryGetTrainerScript":
        // só com dois treinadores que viram o jogador ao mesmo tempo
        state.vars.VAR_RESULT = 0;
        return "next";
      default:
        return undefined;
    }
  },
};
