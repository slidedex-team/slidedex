import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, reachable, settle } from "./engine.js";
import { runSilently } from "./script.js";
import { loadWorld } from "./world.js";
import { check, goKey, has, hoennPlayer, loadCheckpoint, saveCheckpoint, talk, talkTo, travel, type Player } from "./playthroughKit.js";

/*
 * A jogada inteira de Hoenn no motor da campanha, sem Discord: do caminhão da mudança ao Hall of Fame. Roda como a de Kanto
 * (playthrough.test.ts), com as mesmas variáveis:
 *   SLIDEDEX_SLOW=1 node --import tsx --test src/modules/campaign/hoennPlaythrough.test.ts
 */

type Phase = [name: string, run: (p: Player) => Promise<void>];

const PHASES: Phase[] = [
  ["o caminhão, a casa nova e o relógio", async (p) => {
    await goKey(p, (key) => key.startsWith("w:MAP_DYNAMIC"), "saída do caminhão");
    assert.equal(p.state.map, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F");
    await travel(p, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_2F");
    await check(p, "LittlerootTown_BrendansHouse_2F_EventScript_WallClock");
    assert.ok(has(p, "FLAG_SET_WALL_CLOCK"), "o relógio");
    await travel(p, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F");
    assert.equal(Number(p.state.vars.VAR_LITTLEROOT_INTRO_STATE), 7, "a reportagem do ginásio de Petalburg");
  }],
  ["a vizinha e o resgate do Prof. Birch", async (p) => {
    await travel(p, "MAP_LITTLEROOT_TOWN_MAYS_HOUSE_2F");
    await talkTo(p, "LittlerootTown_MaysHouse_2F_EventScript_RivalsPokeBall");
    await travel(p, "MAP_ROUTE101");
    assert.equal(Number(p.state.vars.VAR_ROUTE101_STATE), 2, "o Birch pede ajuda");
    await talkTo(p, "Route101_EventScript_BirchsBag");
    assert.equal(p.members[0]?.dex, 258);
    p.members[0]!.level = 70;
    // o Pokémon de apoio, que aprende os HMs
    await p.giveMon(263, 60);
    assert.equal(p.state.map, "MAP_LITTLEROOT_TOWN_PROFESSOR_BIRCHS_LAB");
  }],
];

test("jogada completa: de Littleroot ao Hall of Fame", { skip: !process.env.SLIDEDEX_SLOW && "lento: rode com SLIDEDEX_SLOW=1", timeout: 1_800_000 }, async () => {
  const p = hoennPlayer(loadWorld("hoenn"));
  const from = Number(process.env.SLIDEDEX_FROM ?? 0);
  if (from > 0) loadCheckpoint(p, from - 1);
  else {
    await runSilently(p, "EventScript_ResetAllMapFlags", mapEntry);
    await mapEntry.enterMap(p, p.state.map, p.state.player.x, p.state.player.y, "down");
    await settle(p);
  }
  for (const [index, [name, run]] of PHASES.entries()) {
    if (index < from) continue;
    const started = Date.now();
    await run(p);
    saveCheckpoint(p, index);
    console.log("ok " + index + " " + name + " (" + (Date.now() - started) + " ms) em " + p.state.map);
  }
});
