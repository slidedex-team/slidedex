import type { Node } from "../engine.js";
import { getVar, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { cellCollision, liveCell, type WorldMap } from "../world.js";
import type { EmeraldPart } from "./parts.js";
import { random16 } from "./random.js";
import { bikeOf } from "./walk.js";

/** O desafio da Cycling Road (field_specials.c): o tempo da portaria norte até o fim da pista e as batidas da Mach Bike. */

const STATE = "VAR_CYCLING_CHALLENGE_STATE";
const RUNNING = 2;
const FINISHED = 3;
const STARTED_AT = "SLIDEDEX_CYCLING_STARTED_AT";
const COLLISIONS = "SLIDEDEX_CYCLING_COLLISIONS";
const NORTH_GATE = "MAP_ROUTE110_SEASIDE_CYCLING_ROAD_NORTH_ENTRANCE";
const MAX_COLLISIONS = 255;
/** Blocos em linha reta até a Mach Bike chegar na velocidade máxima (sMachBikeSpeeds). */
const TOP_SPEED_AFTER = 4;
/** O caminho é escolhido pelo menu, então quem pedala nunca erra: uma em cada quatro curvas fechadas vira batida. */
const CRASH_CHANCE = 4;

const read = (state: CampaignState, name: string): number => Number(getVar(state, name)) || 0;

/** gBikeCollisions: a Mach Bike na velocidade máxima que chega numa parede e só então vira. */
export function cyclingStep(host: ScriptHost, map: WorldMap, path: readonly Node[], index: number): void {
  const { state } = host;
  if (map.id !== "MAP_ROUTE110" || read(state, STATE) !== RUNNING || bikeOf(map, state) !== "mach") return;
  const next = path[index + 1];
  const here = path[index]!;
  const before = path[index - TOP_SPEED_AFTER];
  if (!next || !before) return;
  const dx = Math.sign(here.x - path[index - 1]!.x);
  const dy = Math.sign(here.y - path[index - 1]!.y);
  if (here.x - before.x !== dx * TOP_SPEED_AFTER || here.y - before.y !== dy * TOP_SPEED_AFTER) return;
  if (next.x === here.x + dx && next.y === here.y + dy) return;
  const wall = liveCell(map, state.session.tiles, here.x + dx, here.y + dy);
  if (wall !== undefined && cellCollision(wall) === 0) return;
  if (random16(host) % CRASH_CHANCE === 0) state.vars[COLLISIONS] = Math.min(MAX_COLLISIONS, read(state, COLLISIONS) + 1);
}

/** DetermineCyclingRoadResults: os dois textos e a nota de 0 a 10. */
function describe(state: CampaignState, frames: number, collisions: number): number {
  const seconds = Math.floor(frames / 60);
  state.strVars.STR_VAR_1 = collisions < 100 ? collisions + (collisions === 1 ? " vez" : " vezes") : "Mais de 99 vezes";
  state.strVars.STR_VAR_2 = frames < 3600 ? seconds + "," + String(Math.floor(((frames % 60) * 100) / 60)).padStart(2, "0") + " segundos" : "Mais de 1 minuto";
  const care = collisions === 0 ? 5 : collisions < 4 ? 4 : collisions < 10 ? 3 : collisions < 20 ? 2 : collisions < 100 ? 1 : 0;
  const speed = seconds <= 10 ? 5 : seconds <= 15 ? 4 : seconds <= 20 ? 3 : seconds <= 40 ? 2 : seconds < 60 ? 1 : 0;
  return care + speed;
}

export const CYCLING_PART: EmeraldPart = {
  async special({ host, state }, name, result) {
    const now = host.clock?.() ?? Date.now();
    switch (name) {
      case "Special_BeginCyclingRoadChallenge":
        state.vars[STARTED_AT] = now;
        state.vars[COLLISIONS] = 0;
        return "next";
      case "FinishCyclingRoadChallenge": {
        const frames = Math.max(1, Math.round(((now - read(state, STARTED_AT)) * 60) / 1000));
        const collisions = read(state, COLLISIONS);
        state.vars.VAR_RESULT = describe(state, frames, collisions);
        delete state.vars[STARTED_AT];
        delete state.vars[COLLISIONS];
        const record = read(state, "VAR_CYCLING_ROAD_RECORD_TIME_L") + read(state, "VAR_CYCLING_ROAD_RECORD_TIME_H") * 0x10000;
        if (record === 0 || record > frames) {
          state.vars.VAR_CYCLING_ROAD_RECORD_TIME_L = frames & 0xffff;
          state.vars.VAR_CYCLING_ROAD_RECORD_TIME_H = Math.floor(frames / 0x10000) & 0xffff;
          state.vars.VAR_CYCLING_ROAD_RECORD_COLLISIONS = collisions;
        }
        return "next";
      }
      case "GetRecordedCyclingRoadResults": {
        const record = read(state, "VAR_CYCLING_ROAD_RECORD_TIME_L") + read(state, "VAR_CYCLING_ROAD_RECORD_TIME_H") * 0x10000;
        if (record) describe(state, record, read(state, "VAR_CYCLING_ROAD_RECORD_COLLISIONS"));
        result(record ? 1 : 0);
        return "next";
      }
      case "UpdateCyclingRoadState":
        if (state.lastWarpMap !== NORTH_GATE && (read(state, STATE) === RUNNING || read(state, STATE) === FINISHED)) state.vars[STATE] = 0;
        return "next";
      default:
        return undefined;
    }
  },
};
