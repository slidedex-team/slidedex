import { getVar, objectPosition, recordMove } from "../script.js";
import type { CampaignState, Facing } from "../state.js";
import type { WorldMap } from "../world.js";
import { DELTA_OF } from "./facing.js";
import type { EmeraldPart } from "./parts.js";

/**
 * src/rotating_tile_puzzle.c: as setas coloridas do Ginásio de Mossdeep e do sétimo quebra-cabeça da Trick House.
 * Cada cor tem giros de 2x2 blocos (o canto de cima à esquerda de cada um): quem está em cima anda um bloco no
 * sentido anti-horário e vira junto. A cor é a posição na lista (amarelo, azul, verde, roxo e vermelho).
 */
const SPINNERS: Record<string, readonly (readonly (readonly [number, number])[])[]> = {
  MAP_MOSSDEEP_CITY_GYM: [[[4, 20], [1, 29], [4, 29]], [[6, 8], [9, 8]], [[11, 33]], [[21, 22], [24, 22], [22, 25]], [[6, 5], [11, 5]]],
  MAP_ROUTE110_TRICK_HOUSE_PUZZLE7: [[[8, 17], [8, 20]], [[3, 17]], [[3, 6]], [[10, 2]], []],
};

/** A seta de cada canto do giro: desce pela esquerda, vai para a direita embaixo, sobe pela direita e volta por cima. */
const ARROWS: Record<string, Facing> = { "0,0": "down", "0,1": "right", "1,1": "up", "1,0": "left" };
const TURNED: Record<Facing, Facing> = { right: "up", down: "right", left: "down", up: "left" };

/** MoveRotatingTileObjects e TurnRotatingTileObjects: todos os objetos em cima das setas dessa cor andam e viram. */
export function rotateTiles(state: CampaignState, map: WorldMap, color: number): void {
  const objects = { ...state.session.objects };
  for (const object of map.objects) {
    const at = objectPosition(state, object);
    const spinner = SPINNERS[map.id]?.[color]?.find(([x, y]) => ARROWS[at.x - x + "," + (at.y - y)]);
    if (!spinner) continue;
    const [dx, dy] = DELTA_OF[ARROWS[at.x - spinner[0] + "," + (at.y - spinner[1])]!];
    const moved = { x: at.x + dx, y: at.y + dy, facing: TURNED[at.facing] };
    objects[object.id] = moved;
    recordMove(state, object.id, [at, moved], moved.facing);
  }
  state.session.objects = objects;
}

export const rotatingTilesPart: EmeraldPart = {
  async command({ host, state }, op, args) {
    if (op === "initrotatingtilepuzzle" || op === "turnrotatingtileobjects" || op === "freerotatingtilepuzzle") return "next";
    if (op !== "moverotatingtileobjects") return undefined;
    rotateTiles(state, host.world.maps[state.map]!, Number(args[0]?.startsWith("VAR_") ? getVar(state, args[0]) : args[0]) || 0);
    return "next";
  },
};
