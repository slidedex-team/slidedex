import assert from "node:assert/strict";
import { test } from "node:test";
import { behaviorName, mapEntry, reachable, settle } from "../engine.js";
import { goKey, hoennPlayer } from "../playthroughKit.js";
import { loadWorld } from "../world.js";

const world = loadWorld("hoenn");
const DOOR = "m:Route110_TrickHousePuzzle_EventScript_Door";
const END = "w:MAP_ROUTE110_TRICK_HOUSE_END#0";

test("Trick House: nos oito desafios a porta só abre com o código do rolo, e a escada leva ao Trick Master", async () => {
  for (let puzzle = 1; puzzle <= 8; puzzle++) {
    const state = "VAR_TRICK_HOUSE_PUZZLE_" + puzzle + "_STATE";
    const p = hoennPlayer(world);
    p.state.vars.VAR_TRICK_HOUSE_LEVEL = puzzle - 1;
    const open = () => reachable(p).some(({ destination }) => destination.key === END);
    const enter = async () => {
      await mapEntry.enterMap(p, "MAP_ROUTE110_TRICK_HOUSE_PUZZLE" + puzzle, 13, 2, "up");
      await settle(p);
    };
    await enter();
    await goKey(p, (key) => key === DOOR, "a porta");
    assert.equal(p.state.vars[state] ?? 0, 0, "sem o rolo, a porta fica trancada no desafio " + puzzle);
    assert.equal(open(), false);
    p.state.vars[state] = 1;
    await goKey(p, (key) => key === DOOR, "a porta");
    assert.equal(p.state.vars[state], 2);
    assert.ok(open(), "a porta do desafio " + puzzle + " abre");
    await goKey(p, (key) => key === END, "a escada");
    assert.equal(p.state.map, "MAP_ROUTE110_TRICK_HOUSE_END", "desafio " + puzzle);
  }
});

test("Hoenn: todo bloco que o script de uma porta troca tem desenho no mapa da porta", () => {
  const { scripts } = world.scripts;
  const swaps = (label: string, seen = new Set<string>()): string[] => {
    if (seen.has(label)) return [];
    seen.add(label);
    return (scripts[label] ?? []).flatMap(([op, ...args]) => (op === "setmetatile" ? [args[2]!] : args.flatMap((arg) => (arg && arg in scripts ? swaps(arg, seen) : []))));
  };
  const needed = new Set(swaps("Route110_TrickHousePuzzle_EventScript_Door"));
  assert.ok(needed.size > 0);
  const doors = Object.values(world.maps).filter((map) => map.cells.some((cell) => behaviorName(world, cell) === "MB_TRICK_HOUSE_PUZZLE_DOOR"));
  assert.equal(doors.length, 8);
  for (const map of doors) for (const metatile of needed) assert.ok(map.metatiles?.[metatile], map.id + " " + metatile);
});
