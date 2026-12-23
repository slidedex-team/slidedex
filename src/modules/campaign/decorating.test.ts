import assert from "node:assert/strict";
import { test } from "node:test";
import { canPlaceDecoration, decorInput, decorText, type DecorPause } from "./emerald/decorating.js";
import { addDecoration, DECOR_CATEGORIES, decorationsIn, decorationsInUse } from "./emerald/decorations.js";
import { renderDecorating } from "./emerald/decorScreen.js";
import { DECORATIONS, decorationOf } from "./emerald/secretBaseData.js";
import { arrive, behaviorName, destinations, mapEntry, resumeScript, settle } from "./engine.js";
import { answerScript, sceneObjects, startScript, type ScriptHost } from "./script.js";
import { newHoennGame, type CampaignState } from "./state.js";
import { liveCell, loadWorld } from "./world.js";

const world = loadWorld("hoenn");

function makeHost(map: string, female = false) {
  const state: CampaignState = { ...newHoennGame(), map };
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female, trainerId: 12347,
    itemName: (item: string) => item, speciesDex: () => undefined, speciesName: (dex: number) => "#" + dex,
    party: async () => [], heal: async () => undefined, abilities: { moves: {}, rods: [], items: [] },
  } as unknown as ScriptHost;
  return { host, state };
}

const own = (state: CampaignState, ...ids: string[]) => ids.forEach((id) => assert.ok(addDecoration(state, decorationOf(id)), id));
const nameAt = (state: CampaignState, x: number, y: number) => behaviorName(world, liveCell(world.maps[state.map]!, state.session.tiles, x, y)!);
const menuOf = (state: CampaignState): DecorPause => {
  assert.equal(state.script?.pause?.kind, "decor");
  return state.script!.pause as DecorPause;
};
const press = async (host: ScriptHost, ...ops: string[]) => {
  for (const op of ops) {
    const [name, arg] = op.split(":") as [string, string | undefined];
    await decorInput(host, menuOf(host.state), name, arg, mapEntry);
  }
};
const category = (id: string) => "category:" + DECOR_CATEGORIES.findIndex((entry) => entry.id === id);
const said = (host: ScriptHost) => menuOf(host.state).text;
/** Leva o cursor até o bloco, uma seta de cada vez. */
async function moveTo(host: ScriptHost, x: number, y: number) {
  const pause = menuOf(host.state);
  for (let guard = 0; guard < 40 && pause.x !== x; guard++) await press(host, "move:" + (pause.x! < x ? "right" : "left"));
  for (let guard = 0; guard < 40 && pause.y !== y; guard++) await press(host, "move:" + (pause.y! < y ? "down" : "up"));
  assert.deepEqual([pause.x, pause.y], [x, y]);
}

/** Na base do jogador, com o computador aberto no menu DECORAÇÃO, pelo script de verdade. */
async function openBase(...ids: string[]) {
  const { host, state } = makeHost("MAP_ROUTE119");
  state.secretBases = [{ id: "SECRET_BASE_RED_CAVE1_1", trainerId: 12347, name: "Brendan", female: false, entered: 1, decorations: [] }];
  own(state, ...ids);
  await mapEntry.enterMap(host, "MAP_SECRET_BASE_RED_CAVE1", 5, 7, "up");
  await settle(host);
  const pc = destinations(host).find((entry) => entry.key === "m:SecretBase_EventScript_PC");
  assert.ok(pc, "sem o PC da base");
  const goal = pc.goals.find((entry) => entry.facing === "up")!;
  Object.assign(state.player, { x: goal.x, y: goal.y, facing: goal.facing });
  await arrive(host, goal.arrival);
  for (let guard = 0; guard < 10 && state.script?.pause?.kind !== "choice"; guard++) await resumeScript(host);
  assert.deepEqual((state.script!.pause as { options: string[] }).options, ["Decoração", "Desmontar", "Sair"]);
  state.frames = [];
  await answerScript(host, 0, mapEntry);
  return { host, state, pc: goal };
}

test("decorar: sem decorações o PC avisa, e Cancelar volta ao menu do PC, que desliga", async () => {
  const { host, state } = await openBase();
  await press(host, "decorate");
  assert.equal(decorText(host, menuOf(state)), "Não há decorações.");
  await press(host, "putaway");
  assert.equal(said(host), "gText_NoDecorationsInUse");
  await press(host, "back");
  assert.equal(state.script?.pause?.kind, "choice");
  state.frames = [];
  await answerScript(host, 2, mapEntry);
  await settle(host);
  assert.equal(state.script, undefined);
});

test("decorar: mesa no chão, boneco em cima da mesa, pôster na parede, e guardar a mesa leva o boneco junto", async () => {
  const { host, state, pc } = await openBase("DECOR_HEAVY_DESK", "DECOR_PIKACHU_DOLL", "DECOR_SNORLAX_DOLL", "DECOR_BALL_POSTER");
  const map = world.maps[state.map]!;
  const desk = decorationOf("DECOR_HEAVY_DESK")!;
  const doll = decorationOf("DECOR_PIKACHU_DOLL")!;
  const spots = map.cells.map((_, index) => ({ x: index % map.width, y: Math.floor(index / map.width) }));
  const at = spots.find((spot) => canPlaceDecoration(host, desk, spot.x, spot.y) && Math.abs(spot.x - pc.x) > 1);
  assert.ok(at, "nenhum lugar para a mesa");
  assert.ok(!spots.some((spot) => canPlaceDecoration(host, doll, spot.x, spot.y)), "boneco só em cima de tapete ou mesa");

  await press(host, "decorate", category("DESK"), "ok");
  assert.equal(menuOf(state).at, "place");
  assert.deepEqual([menuOf(state).x, menuOf(state).y], [pc.x, pc.y], "o cursor começa no jogador");
  await press(host, "ok");
  assert.equal(said(host), "gText_CantBePlacedHere", "no lugar do jogador não dá");
  await moveTo(host, at.x, at.y);
  await press(host, "ok", "no");
  assert.equal(menuOf(state).at, "place");
  await press(host, "ok", "yes");
  assert.deepEqual(state.secretBases![0]!.decorations, [{ id: "DECOR_HEAVY_DESK", ...at }]);
  assert.equal(nameAt(state, pc.x, pc.y - 1), "MB_SECRET_BASE_PC", "o computador continua lá");
  await press(host, "ok");
  assert.equal(said(host), "gText_InUseAlready");
  assert.deepEqual(decorationsInUse(state, "DESK"), ["base"]);

  const top = spots.filter((spot) => canPlaceDecoration(host, doll, spot.x, spot.y));
  assert.ok(top.length > 0 && top.every((spot) => spot.x >= at.x && spot.x < at.x + 3 && spot.y > at.y - 2 && spot.y <= at.y));
  await press(host, "back", category("DOLL"), "item:0", "ok");
  await moveTo(host, top[0]!.x, top[0]!.y);
  await press(host, "ok", "yes");
  const standing = () => sceneObjects(world, state).filter((object) => object.gfx === "OBJ_EVENT_GFX_PIKACHU_DOLL").map(({ x, y }) => ({ x, y }));
  assert.deepEqual(standing(), [top[0]]);
  assert.ok(!canPlaceDecoration(host, doll, top[0]!.x, top[0]!.y), "um boneco por bloco");

  const poster = decorationOf("DECOR_BALL_POSTER")!;
  const wall = spots.find((spot) => canPlaceDecoration(host, poster, spot.x, spot.y))!;
  assert.equal(nameAt(state, wall.x, wall.y), "MB_SECRET_BASE_NORTH_WALL");
  await press(host, "back", category("POSTER"), "ok");
  await moveTo(host, wall.x, wall.y);
  await press(host, "ok", "yes", "back", "back");
  assert.equal(state.secretBases![0]!.decorations.length, 3);

  await press(host, "toss", category("DESK"), "ok");
  assert.equal(said(host), "gText_CantThrowAwayInUse");
  await press(host, "back", "back");

  // sair e entrar de novo: tudo no mesmo lugar
  const before = JSON.stringify(state.session.tiles);
  const { script } = state;
  // SecretBase_EventScript_Enter
  state.vars.VAR_SECRET_BASE_INITIALIZED = 0;
  await mapEntry.enterMap(host, state.map, state.player.x, state.player.y, "up");
  await settle(host);
  assert.equal(JSON.stringify(state.session.tiles), before);
  assert.deepEqual(standing(), [top[0]]);
  state.script = script;

  await press(host, "putaway", "ok");
  assert.equal(said(host), "gText_NoDecorationHere");
  await moveTo(host, at.x + 2, at.y);
  await press(host, "ok");
  assert.equal(menuOf(state).ask, "return");
  await press(host, "yes");
  assert.equal(said(host), "gText_DecorationReturnedToPC");
  assert.deepEqual(state.secretBases![0]!.decorations.map((spot) => spot?.id), [undefined, undefined, "DECOR_BALL_POSTER"]);
  assert.deepEqual(standing(), []);
  assert.equal(nameAt(state, at.x, at.y), "MB_NORMAL");
  await moveTo(host, pc.x, pc.y - 1);
  await press(host, "ok", "yes");
  assert.equal(menuOf(state).at, "menu", "em cima do computador ele pergunta se quer parar");

  await press(host, "toss", category("DESK"), "ok");
  assert.match(decorText(host, menuOf(state))!, /Heavy Desk/);
  await press(host, "yes");
  assert.deepEqual(decorationsIn(state, "DESK"), []);
  assert.equal(said(host), "gText_DecorationThrownAway");
});

test("decorar: a base aceita 16 decorações", async () => {
  const { host, state } = await openBase(...Array.from({ length: 10 }, () => "DECOR_RED_BRICK"), ...Array.from({ length: 7 }, () => "DECOR_BLUE_BRICK"));
  const map = world.maps[state.map]!;
  const brick = decorationOf("DECOR_RED_BRICK")!;
  const free = () => map.cells.map((_, index) => ({ x: index % map.width, y: Math.floor(index / map.width) })).find((spot) => canPlaceDecoration(host, brick, spot.x, spot.y))!;
  await press(host, "decorate", category("ORNAMENT"));
  for (let index = 0; index < 16; index++) {
    const spot = free();
    await press(host, "item:" + index, "ok");
    Object.assign(menuOf(state), spot);
    await press(host, "ok", "yes");
  }
  assert.equal(state.secretBases![0]!.decorations.filter(Boolean).length, 16);
  await press(host, "item:16", "ok");
  assert.match(decorText(host, menuOf(state))!, /16/);
  assert.equal(menuOf(state).at, "items");
});

for (const [female, house] of [[false, "BRENDANS"], [true, "MAYS"]] as const) {
  test("decorar o quarto (" + house + "): só bonecos e almofadas, no tapete do quarto, até 12", async () => {
    const { host, state } = makeHost("MAP_LITTLEROOT_TOWN", female);
    own(state, "DECOR_SMALL_DESK", "DECOR_SNORLAX_DOLL", "DECOR_BALL_CUSHION");
    const room = "MAP_LITTLEROOT_TOWN_" + house + "_HOUSE_2F";
    await mapEntry.enterMap(host, room, 3, 2, "up");
    state.script = { stack: [], pause: { kind: "decor", room: true, at: "menu" } };
    await press(host, "decorate", category("DESK"), "ok");
    assert.equal(said(host), "gText_CantPlaceInRoom");
    await press(host, "back", category("DOLL"), "ok");
    const map = world.maps[room]!;
    const large = map.cells.map((_, index) => ({ x: index % map.width, y: Math.floor(index / map.width) })).filter((spot) => canPlaceDecoration(host, decorationOf("DECOR_SNORLAX_DOLL")!, spot.x, spot.y));
    assert.ok(large.every((spot) => nameAt(state, spot.x, spot.y) === "MB_HOLDS_LARGE_DECORATION") && large.length > 0);
    await moveTo(host, large[0]!.x, large[0]!.y);
    await press(host, "ok", "yes");
    const dolls = () => sceneObjects(world, state).filter((object) => object.gfx === "OBJ_EVENT_GFX_BIG_SNORLAX_DOLL").length;
    assert.equal(dolls(), 1);
    await press(host, "back", "back", "back");
    assert.deepEqual(state.script!.pause, { kind: "pc", where: "bedroom" });
    state.script = undefined;
    await mapEntry.enterMap(host, room, 3, 2, "up");
    await settle(host);
    assert.equal(dolls(), 1, "o boneco continua lá ao voltar");
  });
}

test("decorações: a Lanette dá o Lotad Doll pelo script dela, e sem espaço ele não vem", async () => {
  const { host, state } = makeHost("MAP_ROUTE114_LANETTES_HOUSE");
  const talk = async () => {
    const read: string[] = [];
    await startScript(host, "Route114_LanettesHouse_EventScript_Lanette", mapEntry);
    for (let guard = 0; guard < 20; guard++) {
      read.push(...state.frames.splice(0).map((frame) => frame.text));
      if (!state.script) break;
      await resumeScript(host);
    }
    return read.join(" | ");
  };
  own(state, ...Array.from({ length: 40 }, () => "DECOR_PICHU_DOLL"));
  await talk();
  assert.ok(!state.decorations!.includes("DECOR_LOTAD_DOLL"));
  assert.ok(!state.flags.includes("FLAG_RECEIVED_DOLL_LANETTE"));
  state.decorations = [];
  assert.match(await talk(), /Lotad Doll/);
  assert.deepEqual(state.decorations, ["DECOR_LOTAD_DOLL"]);
  assert.ok(state.flags.includes("FLAG_RECEIVED_DOLL_LANETTE"));
});

test("decorações: todas têm descrição, categoria e o desenho de quando estão na mão", async () => {
  const { host, state, pc } = await openBase();
  for (const decoration of DECORATIONS) {
    assert.ok(world.texts[decoration.description], decoration.id);
    state.decorations = [decoration.id];
    const pause: DecorPause = { kind: "decor", at: "place", category: DECOR_CATEGORIES.findIndex((entry) => entry.id === decoration.category), index: 0, x: pc.x, y: pc.y };
    assert.ok((await renderDecorating(host, pause, { scale: 1 })).length > 0);
  }
});
