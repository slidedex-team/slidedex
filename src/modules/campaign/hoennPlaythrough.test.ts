import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, reachable, settle } from "./engine.js";
import { runSilently } from "./script.js";
import { loadWorld } from "./world.js";
import { check, goKey, has, hoennPlayer, loadCheckpoint, saveCheckpoint, talk, talkTo, travel, travelTo, type Player } from "./playthroughKit.js";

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
  ["o rival na Route 103 e a Pokédex", async (p) => {
    await travel(p, "MAP_ROUTE103");
    await talkTo(p, "Route103_EventScript_Rival");
    assert.ok(has(p, "FLAG_DEFEATED_RIVAL_ROUTE103"), "o rival");
    await travel(p, "MAP_LITTLEROOT_TOWN_PROFESSOR_BIRCHS_LAB");
    assert.ok(has(p, "FLAG_SYS_POKEDEX_GET"), "a Pokédex");
    await travel(p, "MAP_ROUTE101");
    assert.ok(has(p, "FLAG_RECEIVED_RUNNING_SHOES"), "os tênis de corrida da mãe");
  }],
  ["o Norman, o Wally e a floresta de Petalburg", async (p) => {
    await travel(p, "MAP_PETALBURG_CITY_GYM");
    await talkTo(p, "PetalburgCity_Gym_EventScript_Norman");
    assert.equal(p.state.map, "MAP_PETALBURG_CITY_GYM");
    assert.equal(Number(p.state.vars.VAR_PETALBURG_GYM_STATE), 2, "a captura do Wally");
    await travel(p, "MAP_PETALBURG_WOODS");
    await travel(p, "MAP_RUSTBORO_CITY");
    assert.ok(p.bag.has("ITEM_GREAT_BALL"), "o cientista da Devon salvo na floresta");
  }],
  ["Rustboro: o Cut, a Roxanne e a carga da Devon", async (p) => {
    await travel(p, "MAP_RUSTBORO_CITY_CUTTERS_HOUSE");
    await talkTo(p, "RustboroCity_CuttersHouse_EventScript_Cutter");
    assert.ok(p.bag.has("ITEM_HM_CUT"), "o HM do Cut");
    await travel(p, "MAP_RUSTBORO_CITY_GYM");
    await talkTo(p, "RustboroCity_Gym_EventScript_Roxanne");
    assert.ok(has(p, "FLAG_BADGE01_GET"), "a Stone Badge");
    await travel(p, "MAP_ROUTE116");
    assert.ok(Number(p.state.vars.VAR_RUSTBORO_CITY_STATE) >= 3, "o roubo da carga");
    await travel(p, "MAP_RUSTURF_TUNNEL");
    await talkTo(p, "RusturfTunnel_EventScript_Grunt");
    assert.ok(has(p, "FLAG_RECOVERED_DEVON_GOODS"), "a carga de volta");
    await travelTo(p, "MAP_RUSTBORO_CITY", 30, 11, () => Number(p.state.vars.VAR_RUSTBORO_CITY_STATE) >= 5);
    assert.equal(p.state.map, "MAP_RUSTBORO_CITY_DEVON_CORP_3F");
    assert.ok(has(p, "FLAG_SYS_POKENAV_GET"), "o PokéNav");
    assert.ok(p.bag.has("ITEM_LETTER"), "a carta para o Steven");
  }],
  ["o Sr. Briney, o Brawly e a carta para o Steven", async (p) => {
    await travel(p, "MAP_ROUTE104_MR_BRINEYS_HOUSE");
    await talkTo(p, "Route104_MrBrineysHouse_EventScript_Briney");
    assert.equal(p.state.map, "MAP_DEWFORD_TOWN");
    await travel(p, "MAP_GRANITE_CAVE_1F");
    await talkTo(p, "GraniteCave_1F_EventScript_Hiker");
    assert.ok(p.bag.has("ITEM_HM_FLASH"), "o HM do Flash");
    await travel(p, "MAP_DEWFORD_TOWN_GYM");
    await talkTo(p, "DewfordTown_Gym_EventScript_Brawly");
    assert.ok(has(p, "FLAG_BADGE02_GET"), "a Knuckle Badge");
    await travel(p, "MAP_GRANITE_CAVE_STEVENS_ROOM");
    await talkTo(p, "GraniteCave_StevensRoom_EventScript_Steven");
    assert.ok(has(p, "FLAG_DELIVERED_STEVEN_LETTER"), "a carta");
    await travel(p, "MAP_DEWFORD_TOWN");
    await talkTo(p, "DewfordTown_EventScript_Briney", { choice: /Slateport/ });
    assert.equal(p.state.map, "MAP_ROUTE109");
  }],
  ["Slateport: a Team Aqua no museu", async (p) => {
    await travel(p, "MAP_SLATEPORT_CITY_STERNS_SHIPYARD_1F");
    await talkTo(p, "SlateportCity_SternsShipyard_1F_EventScript_Dock");
    await travel(p, "MAP_SLATEPORT_CITY_OCEANIC_MUSEUM_2F");
    await talkTo(p, "SlateportCity_OceanicMuseum_2F_EventScript_CaptStern");
    assert.ok(has(p, "FLAG_DELIVERED_DEVON_GOODS"), "a carga entregue");
    await travel(p, "MAP_ROUTE110");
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
