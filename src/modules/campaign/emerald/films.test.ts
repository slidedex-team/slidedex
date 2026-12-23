import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { paths } from "../../../shared/paths.js";
import { gifContainer } from "../../battle-anim/gif.js";
import { decodeRgba } from "../../battle-render/image.js";
import { gifEnding } from "../../battle/turnAnimation.js";
import { renderFilmBody } from "../../hoenn-render/films.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { player, speciesDexes, type Player } from "../playthroughKit.js";
import { sprite } from "../render.js";
import { snapshot, startScript } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame, type Facing } from "../state.js";
import { liveCell, loadWorld } from "../world.js";
import type { FilmPause } from "./films.js";
import { filmClip, filmScene } from "./filmScreen.js";
import { emeraldAct } from "./screens.js";

const world = loadWorld("hoenn");
const drawn = existsSync(paths.resolve("assets/hoenn/films/tower.png")) ? false : "rode npx tsx tools/scraper/cli.ts hoenn-screens films";
const scenes = existsSync(paths.resolve("src/modules/battle-anim/generated/emerald-scenes.ts")) && existsSync(paths.resolve("assets/hoenn/scenes/graphics.bin")) ? false : "rode npx tsx tools/scraper/cli.ts hoenn-screens scenes";

function visitor(map: string, x: number, y: number, facing: Facing, vars: Record<string, number> = {}): Player {
  const p = player(world);
  Object.assign(p, { state: { ...newHoennGame(), map }, localTime: () => ({ days: 1, hours: 12, minutes: 0 }), speciesDex: (constant: string) => speciesDexes().get(constant) });
  p.state.player = { ...p.state.player, x, y, facing };
  Object.assign(p.state.vars, vars);
  return p;
}
const next = (p: Player) => emeraldAct({ host: p, state: p.state, userId: "u1", container: {} } as unknown as Session, ["next"], []);
const said = (p: Player) => p.state.frames.splice(0).map((frame) => frame.text);
function film(p: Player): FilmPause {
  const pause = p.state.script?.pause;
  assert.equal(pause?.kind, "film", JSON.stringify(pause));
  return pause as FilmPause;
}

test("cenas: em Sootopolis passam a luta e a chegada do Rayquaza, e a história anda depois de cada uma", async () => {
  const p = visitor("MAP_SOOTOPOLIS_CITY", 29, 53, "down");
  await startScript(p, "SootopolisCity_EventScript_LegendariesSceneFromDive", mapEntry);
  assert.equal(film(p).film, "groudon-kyogre");
  await next(p);
  assert.deepEqual([p.state.vars.VAR_SOOTOPOLIS_CITY_STATE, p.state.script], [2, undefined]);
  await startScript(p, "SootopolisCity_EventScript_RayquazaSceneFromDive", mapEntry);
  assert.equal(film(p).film, "rayquaza");
  await next(p);
  assert.equal(p.state.vars.VAR_SKY_PILLAR_STATE, 2);
  assert.ok(!p.state.flags.includes("FLAG_LEGENDARIES_IN_SOOTOPOLIS"));
});

test("cenas: a luta em Sootopolis vira um GIF que para numa imagem acesa", { skip: scenes }, async () => {
  const gif = gifContainer([await renderFilmBody({ film: "groudon-kyogre" }, 1)], 1, 1);
  assert.ok(gif.length > 100_000);
  const { data } = await decodeRgba((await gifEnding(gif)).png);
  assert.ok(data.some((value, index) => index % 4 < 3 && value > 0));
});

test("cenas: as de Sootopolis já vêm prontas do importador, iguais às desenhadas na hora", { skip: scenes || drawn || (existsSync(paths.resolve("assets/hoenn/films/rayquaza.gif")) ? false : "rode npx tsx tools/scraper/cli.ts hoenn-screens films") }, async () => {
  const p = visitor("MAP_SOOTOPOLIS_CITY", 29, 53, "down");
  for (const name of ["groudon-kyogre", "rayquaza"] as const) {
    const { gif, png, durationMs } = await filmClip(p, { kind: "film", film: name });
    const fresh = gifContainer([await renderFilmBody({ film: name }, 2)], 2, 1);
    assert.ok(gif.equals(fresh), name + ": rode hoenn-screens films de novo");
    assert.deepEqual({ png, durationMs }, await gifEnding(fresh));
  }
});

test("cenas: a orbe azul acorda o Groudon e a vermelha o Kyogre, uma vez cada", { skip: drawn }, async () => {
  const maxie = visitor("MAP_MAGMA_HIDEOUT_4F", 16, 22, "up");
  await startScript(maxie, "MagmaHideout_4F_EventScript_Maxie", mapEntry);
  said(maxie);
  const blue = film(maxie);
  assert.deepEqual(blue, { kind: "film", film: "orb", orb: 1 });
  const lit = await filmScene(maxie, blue);
  assert.ok(lit.film === "orb" && lit.blue);
  await next(maxie);
  assert.equal(maxie.state.script?.pause?.kind, "battle", "depois da luz vem a batalha");

  const archie = visitor("MAP_SEAFLOOR_CAVERN_ROOM9", 17, 42, "up");
  await startScript(archie, "SeafloorCavern_Room9_EventScript_ArchieAwakenKyogre", mapEntry);
  assert.equal(archie.state.script?.pause?.kind, "battle");
  said(archie);
  archie.state.script!.pause = undefined;
  await resumeScript(archie);
  said(archie);
  const red = film(archie);
  const scene = await filmScene(archie, red);
  assert.ok(scene.film === "orb" && !scene.blue);
  assert.notDeepEqual(scene.asleep.data, scene.awake.data, "o Kyogre acorda no meio da luz");
  await next(archie);
  assert.equal(archie.state.map, "MAP_ROUTE128");
});

test("cenas: a Mirage Tower desaba, some do mapa na hora e não volta", { skip: drawn }, async () => {
  const p = visitor("MAP_MIRAGE_TOWER_4F", 6, 4, "up");
  p.state.flags.push("FLAG_MIRAGE_TOWER_VISIBLE");
  const door = () => liveCell(world.maps.MAP_ROUTE111!, p.state.session.tiles, 19, 57);
  const standing = door();
  await startScript(p, "MirageTower_4F_EventScript_CollapseMirageTower", mapEntry);
  await settle(p);
  assert.equal(film(p).film, "ceiling");
  assert.ok((await renderFilmBody(await filmScene(p, film(p)), 1)).length > 10_000);
  await next(p);
  assert.deepEqual([p.state.map, film(p).film], ["MAP_ROUTE111", "tower"]);
  const sand = door();
  assert.notEqual(sand, standing);
  assert.ok((await renderFilmBody(await filmScene(p, film(p)), 1)).length > 10_000);
  await next(p);
  assert.equal(p.state.script, undefined);
  assert.equal(said(p).length, 1, "o jogo conta qual fóssil sumiu");
  assert.equal(door(), sand);
  await mapEntry.enterMap(p, "MAP_ROUTE111", 19, 70, "up");
  await settle(p);
  assert.equal(door(), sand);
});

test("cenas: a escotilha mostra o navio onde ele está, conta os passos e deixa a viagem chegar", { skip: drawn }, async () => {
  const look = async (tidal: number, steps: number) => {
    const p = visitor("MAP_SS_TIDAL_CORRIDOR", 5, 2, "up", { VAR_SS_TIDAL_STATE: tidal, VAR_CRUISE_STEP_COUNT: steps });
    await startScript(p, "SSTidalCorridor_EventScript_LookThroughPorthole", mapEntry);
    return p;
  };
  const going = await look(2, 40);
  const pause = film(going);
  assert.deepEqual(pause, { kind: "film", film: "porthole", steps: 40 });
  const scene = await filmScene(going, pause);
  assert.ok(scene.film === "porthole" && !scene.west && scene.sea.width === 240 + 40 * 16);
  await next(going);
  assert.deepEqual([going.state.vars.VAR_CRUISE_STEP_COUNT, going.state.vars.VAR_SS_TIDAL_STATE], [80, 2]);
  const arriving = await look(7, 200);
  assert.deepEqual(film(arriving), { kind: "film", film: "porthole", steps: 5 });
  await next(arriving);
  assert.ok(!arriving.state.flags.includes("FLAG_SYS_CRUISE_MODE"));
  assert.ok(said(arriving).some((text) => text.includes("Slateport")));
  // atracado, a escotilha não tem o que mostrar
  assert.equal((await look(1, 0)).state.script, undefined);
});

test("cenas: a pedra do Deoxys anda e muda de cor a cada toque, volta com passos demais até no último, e no fim ele aparece", { skip: drawn }, async () => {
  const p = visitor("MAP_BIRTH_ISLAND_EXTERIOR", 15, 24, "up");
  await mapEntry.enterMap(p, "MAP_BIRTH_ISLAND_EXTERIOR", 15, 24, "up");
  await settle(p);
  const rock = () => snapshot(p, "").objects.find((object) => object.gfx.startsWith("OBJ_EVENT_GFX_DEOXYS_TRIANGLE"))!;
  const touch = async (steps: number) => {
    p.state.vars.VAR_DEOXYS_INTERACTION_STEP_COUNTER = steps;
    await startScript(p, "BirthIsland_Exterior_EventScript_Triangle", mapEntry);
    for (let guard = 0; guard < 20 && p.state.script && p.state.script.pause?.kind !== "wild"; guard++) await resumeScript(p);
    return Number(p.state.vars.VAR_DEOXYS_ROCK_LEVEL);
  };
  const caps = [4, 8, 8, 8, 4, 4, 4, 6, 3, 3];
  const colors = new Set<string>();
  const climb = async () => {
    assert.equal(await touch(99), 1, "o primeiro toque não tem limite");
    for (let level = 1; level < 10; level++) assert.equal(await touch(caps[level - 1]!), level + 1);
  };
  const color = async () => colors.add(Buffer.from((await sprite(world, rock().gfx, "down"))!.data).toString("base64"));
  await color();
  assert.deepEqual([rock().x, rock().y, rock().gfx], [15, 12, "OBJ_EVENT_GFX_DEOXYS_TRIANGLE@0"]);
  assert.equal(await touch(0), 1);
  assert.deepEqual([rock().x, rock().y, rock().gfx], [11, 14, "OBJ_EVENT_GFX_DEOXYS_TRIANGLE@1"]);
  assert.equal(await touch(5), 0, "5 passos passam do limite de 4");
  assert.deepEqual([rock().x, rock().y], [15, 12]);
  await climb();
  assert.deepEqual([rock().x, rock().y], [15, 10]);
  await color();
  assert.equal(colors.size, 2);
  assert.equal(await touch(4), 0, "o limite vale também no último toque");
  await climb();
  await touch(3);
  assert.ok(p.state.flags.includes("FLAG_DEOXYS_ROCK_COMPLETE"));
  const pause = p.state.script?.pause;
  assert.ok(pause?.kind === "wild" && pause.species === 386, JSON.stringify(pause));
});
