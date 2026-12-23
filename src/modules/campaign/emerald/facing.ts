import type { Facing } from "../state.js";

export const DELTA_OF: Record<Facing, readonly [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export const BACK_OF: Record<Facing, Facing> = { up: "down", down: "up", left: "right", right: "left" };
export const FACINGS_ALL: readonly Facing[] = ["down", "up", "left", "right"];
