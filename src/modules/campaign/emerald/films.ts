import { DEOXYS_STEP_CAPS, getVar, hasFlag, moveDeoxysTriangle, pauseScript, setFlag, type ScriptHost } from "../script.js";
import type { ScriptPause } from "../state.js";
import type { EmeraldPart } from "./parts.js";

/** As cenas que o Emerald desenha em código C: quando cada uma passa e o que ela deixa mudado no save (o desenho é de hoenn-render/films.ts). */

export type FilmPause = Extract<ScriptPause, { kind: "film" }>;

export const TIDAL = { departSlateport: 2, halfwaySlateport: 7, exitRight: 9, exitLeft: 10 } as const;
export const SS_TIDAL_MAX_STEPS = 205;
/** Quantos blocos o navio anda enquanto o jogador olha (no jogo, até ele apertar A). */
const PORTHOLE_STEPS = 40;

const count = (host: Pick<ScriptHost, "state">, name: string): number => Number(getVar(host.state, name)) || 0;

/** GetSSTidalLocation: por onde o navio passa, da Route 134 à 132 na ida e o contrário na volta. */
export function tidalPosition(host: Pick<ScriptHost, "state">): { map: string; x: number; y: number; west: boolean } | undefined {
  const steps = count(host, "VAR_CRUISE_STEP_COUNT");
  const state = count(host, "VAR_SS_TIDAL_STATE");
  const at = (route: number, x: number) => ({ map: "MAP_ROUTE" + route, x, y: 20, west: state === TIDAL.halfwaySlateport });
  if (state === TIDAL.departSlateport) return steps < 60 ? at(134, steps + 19) : steps < 140 ? at(133, steps - 60) : at(132, steps - 140);
  if (state === TIDAL.halfwaySlateport) return steps < 66 ? at(132, 65 - steps) : steps < 146 ? at(133, 145 - steps) : at(134, 224 - steps);
  return undefined;
}

/** CountSSTidalStep: olhar pela escotilha também conta os passos, e no último a viagem segue (o ON_FRAME do corredor). */
export function leavePorthole(host: ScriptHost, steps: number): void {
  const { state } = host;
  if (!hasFlag(state, "FLAG_SYS_CRUISE_MODE")) return;
  const total = count(host, "VAR_CRUISE_STEP_COUNT") + steps;
  state.vars.VAR_CRUISE_STEP_COUNT = total;
  if (total >= SS_TIDAL_MAX_STEPS) state.vars.VAR_SS_TIDAL_STATE = count(host, "VAR_SS_TIDAL_STATE") === TIDAL.departSlateport ? TIDAL.exitRight : TIDAL.exitLeft;
}

const FAILED = 0, PROGRESSED = 1, SOLVED = 2, COMPLETE = 3;

/** Task_DeoxysRockInteraction: do segundo toque em diante, chegar à pedra com passos demais faz ela voltar ao começo. */
function touchDeoxysRock(host: ScriptHost): number {
  const { state } = host;
  if (hasFlag(state, "FLAG_DEOXYS_ROCK_COMPLETE")) return COMPLETE;
  const level = count(host, "VAR_DEOXYS_ROCK_LEVEL");
  // o passo é contado em engine.ts, para os dois jogos, com o nome que a variável tem no FireRed
  const walked = count(host, "VAR_DEOXYS_INTERACTION_STEP_COUNTER");
  state.vars.VAR_DEOXYS_INTERACTION_STEP_COUNTER = 0;
  const late = level > 0 && DEOXYS_STEP_CAPS[level - 1]! < walked;
  if (!late && level === DEOXYS_STEP_CAPS.length) {
    setFlag(state, "FLAG_DEOXYS_ROCK_COMPLETE");
    return SOLVED;
  }
  const next = late ? 0 : level + 1;
  moveDeoxysTriangle(host, next);
  state.vars.VAR_DEOXYS_ROCK_LEVEL = next;
  return next ? PROGRESSED : FAILED;
}

export const filmPart: EmeraldPart = {
  async special({ host, state, run, collectText }, name) {
    const film = (pause: FilmPause) => (collectText ? pauseScript(host, run, pause) : ("next" as const));
    switch (name) {
      case "Script_DoRayquazaScene":
        return film({ kind: "film", film: count(host, "VAR_0x8004") ? "rayquaza" : "groudon-kyogre" });
      case "DoOrbEffect":
        return film({ kind: "film", film: "orb", orb: count(host, "VAR_RESULT") });
      case "DoMirageTowerCeilingCrumble":
        return film({ kind: "film", film: "ceiling" });
      case "StartMirageTowerShake": {
        // SetInvisibleMirageTowerMetatiles: o deserto no lugar da torre
        for (const { x, y, metatile, collision } of host.world.maps[state.map]?.layouts?.LAYOUT_ROUTE111_NO_MIRAGE_TOWER ?? []) (state.session.tiles ??= {})[x + "," + y] = { metatile, collision };
        return film({ kind: "film", film: "tower" });
      }
      case "LookThroughPorthole": {
        setFlag(state, "FLAG_SYS_CRUISE_MODE");
        if (!tidalPosition(host)) return "next";
        return film({ kind: "film", film: "porthole", steps: Math.max(1, Math.min(PORTHOLE_STEPS, SS_TIDAL_MAX_STEPS - count(host, "VAR_CRUISE_STEP_COUNT"))) });
      }
      case "DoDeoxysRockInteraction":
        state.vars.VAR_RESULT = touchDeoxysRock(host);
        return "next";
      case "SetDeoxysRockPalette":
      // o resto da Mirage Tower e da orbe já passou na cena
      case "StartPlayerDescendMirageTower":
      case "StartMirageTowerDisintegration":
      case "StartMirageTowerFossilFallAndSink":
      case "FadeOutOrbEffect":
        return "next";
      default:
        return undefined;
    }
  },
};
