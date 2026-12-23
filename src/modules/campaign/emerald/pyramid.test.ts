import assert from "node:assert/strict";
import { test } from "node:test";
import { createPokemon } from "../../../domain/pokemon/create.js";
import { lcgRng, seededRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance, Rng } from "../../../domain/pokemon/types.js";
import { arrive, mapEntry, reachable, resumeScript, returnToField, settle, walk } from "../engine.js";
import { EmojiRegistry } from "../../emojis/EmojiRegistry.js";
import { useFieldAction } from "../field.js";
import { hasFlag, inLight, lightReach, startScript, type FieldParty, type ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { cellBehavior } from "../world.js";
import { frontierData } from "./frontierData.js";
import { choose, data, finish, foe, host, pauseOf, startChallenge, texts, world } from "./frontierKit.js";
import "./screens.js";
import { resultsText } from "./frontierScreens.js";
import { frontierState, symbolCount, winStreak } from "./frontier.js";
import { floorTemplate, joinPyramidBattle, PYRAMID_FLOOR, PYRAMID_TOP, pyramidEncounter, pyramidPlace, pyramidRules, pyramidState, pyramidWildMon } from "./pyramid.js";
import { addPyramidItem, movePyramidItem, pyramidBag, pyramidBagItems, removePyramidItem } from "./pyramidBag.js";
import { pyramidBagAct, pyramidBagView } from "./pyramidBagScreens.js";

const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_PYRAMID_LOBBY";
const ATTENDANT = "BattleFrontier_BattlePyramidLobby_EventScript_Attendant";
const ITEM_BALL = "OBJ_EVENT_GFX_ITEM_BALL";

const member = (species: number, level: number, moves: string[], heldItem: string | null = null): PokemonInstance => ({
  ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 99, shiny: false }, seededRng(species)),
  moves: moves.map((move) => ({ move, pp: 1, ppUps: 0 })),
  heldItem,
});
const party = () => [member(254, 50, ["leaf-blade"]), member(257, 48, ["blaze-kick"]), member(260, 47, ["surf"]), member(150, 40, ["psychic"])];
const quiet: Rng = { next32: () => 0xfffffffe };

async function start(seed = 0x1234, level = "Nível 50"): Promise<ScriptHost> {
  const player = host(party());
  player.rng = lcgRng(seed);
  await startChallenge(player, level, LOBBY, ATTENDANT);
  assert.equal(player.state.map, PYRAMID_FLOOR);
  player.state.frames = [];
  return player;
}

const team = (player: ScriptHost) => frontierState(player.state).team!;
const field = (player: ScriptHost): FieldParty => ({ mons: team(player).map((mon, index) => ({ id: -1 - index, name: "#" + mon.species, level: mon.level, ...player.fieldMon!(mon), poisoned: mon.status === "toxic" })), friendly: () => undefined }) as unknown as FieldParty;
const floor = (player: ScriptHost) => player.world.maps[PYRAMID_FLOOR]!;

async function go(player: ScriptHost, key: string, rng = quiet) {
  const route = reachable(player).find((entry) => entry.destination.key === key);
  assert.ok(route, "sem " + key + " em " + player.state.map + ": " + reachable(player).map((entry) => entry.destination.key).join(", "));
  const { arrival } = walk(player, route, rng, field(player));
  return arrive(player, arrival);
}

/** Vence quem aparecer até sair do andar. */
async function climb(player: ScriptHost): Promise<number> {
  const { battle } = frontierState(player.state);
  let won = 0;
  for (let turn = 0; turn < 20 && player.state.map === PYRAMID_FLOOR && frontierState(player.state).battle === battle; turn++) {
    if (pauseOf(player)?.kind === "battle") {
      won++;
      await finish(player, 1);
    } else await go(player, "pyramid:exit");
  }
  assert.ok(player.state.map !== PYRAMID_FLOOR || frontierState(player.state).battle !== battle, "preso no andar");
  return won;
}

test("Battle Pyramid: o desafio inteiro, dos sete andares ao topo e aos Battle Points", async () => {
  const player = await start();
  for (let level = 0; level < 7; level++) {
    assert.equal(frontierState(player.state).battle, level);
    assert.equal(pyramidPlace(player.state, player.state.map), "Battle Pyramid · " + (level + 1) + "º andar");
    assert.equal(pyramidState(player.state).light, 32);
    const { items, trainers } = floorTemplate(player.state);
    const { objects } = floor(player);
    assert.equal(objects.filter((object) => object.gfx === ITEM_BALL).length, items);
    assert.equal(objects.filter((object) => object.gfx !== ITEM_BALL).length, trainers);
    assert.equal(new Set(objects.map((object) => object.x + "," + object.y)).size, items + trainers);
    assert.equal(new Set(frontierState(player.state).trainers.filter((trainer) => trainer !== 0xffff)).size, trainers);
    await climb(player);
  }
  assert.equal(player.state.map, PYRAMID_TOP);
  assert.equal(pyramidPlace(player.state, player.state.map), "Battle Pyramid · Topo");
  await startScript(player, "BattleFrontier_BattlePyramidTop_EventScript_Attendant", mapEntry);
  await settle(player);
  assert.equal(player.state.map, LOBBY);
  assert.equal(winStreak(player.state), 7);
  const frontier = frontierState(player.state);
  assert.equal(frontier.points, frontierData().battlePoints[0]![6]![0]);
  assert.equal(frontier.status, 0);
  assert.equal(frontier.team, undefined);
  assert.match(resultsText("Ash", frontier, 6, 0), /Battle Quest[^]*andares concluídos: \*\*7\*\*/);
});

test("Battle Pyramid: o andar é um labirinto de 32x32 com uma saída só, e o mapa dos outros não muda", async () => {
  for (let seed = 1; seed <= 12; seed++) {
    const player = await start(seed);
    const map = floor(player);
    assert.equal(map.cells.length, 32 * 32);
    const exits = map.cells.flatMap((cell, at) => (cellBehavior(cell) === player.world.behaviors.MB_BATTLE_PYRAMID_WARP ? [at] : []));
    assert.equal(exits.length, 1);
    assert.deepEqual({ x: exits[0]! % 32, y: Math.floor(exits[0]! / 32) }, { x: map.coords[0]!.x, y: map.coords[0]!.y });
    // a entrada fica no bloco de saída de outro pedaço
    assert.notDeepEqual([player.state.player.x >> 3, player.state.player.y >> 3], [map.coords[0]!.x >> 3, map.coords[0]!.y >> 3]);
    assert.equal(world.maps[PYRAMID_FLOOR]!.cells.length, 64);
    assert.equal(floor(player), map);
  }
});

test("Battle Pyramid: vencer um treinador aumenta a luz em 4 e ele diz o que falta no andar", async () => {
  for (let seed = 1; seed < 30; seed++) {
    const player = await start(seed);
    const map = floor(player);
    const trainer = map.objects.find((object) => object.gfx !== ITEM_BALL)!;
    const route = reachable(player).find((entry) => entry.destination.key === "o:" + trainer.id);
    if (!route) continue;
    const { arrival } = walk(player, route, quiet, field(player));
    await arrive(player, arrival);
    const battle = foe(player);
    assert.equal(battle.facility, "pyramid");
    assert.equal(battle.foes[0]!.party.length, 1);
    const reach = lightReach(map, player.state)!;
    await finish(player, 1);
    assert.equal(pyramidState(player.state).light, 36);
    assert.equal(lightReach(map, player.state), reach + 4);
    const beaten = pyramidState(player.state).beaten[0]!;
    player.state.frames = [];
    player.state.vars.VAR_LAST_TALKED = beaten + 1;
    await startScript(player, "BattlePyramid_TrainerBattle", mapEntry);
    assert.equal(pauseOf(player), undefined);
    assert.ok(texts(player).length > 10, "sem a dica");
    return;
  }
  assert.fail("nenhum treinador ao alcance");
});

test("Battle Pyramid: a luz é um círculo em volta do jogador, e Kanto continua com dois blocos", () => {
  const at = { x: 5, y: 5 };
  assert.ok(inLight(36, at, { x: 7, y: 5 }));
  assert.ok(!inLight(36, at, { x: 7, y: 7 }));
  const kanto = 32;
  for (const [x, y] of [[7, 5], [5, 3], [6, 6], [4, 4]]) assert.ok(inLight(kanto, at, { x: x!, y: y! }));
  for (const [x, y] of [[8, 5], [7, 6], [3, 4]]) assert.ok(!inLight(kanto, at, { x: x!, y: y! }));
});

test("Battle Pyramid: a bola some e o item vai para a Battle Bag; com a bolsa cheia ela fica", async () => {
  const player = await start(3);
  const ball = floor(player).objects.find((object) => object.gfx === ITEM_BALL)!;
  const { items } = floorTemplate(player.state);
  const take = async () => {
    player.state.vars.VAR_LAST_TALKED = Number(ball.id.slice(3));
    await startScript(player, ball.script, mapEntry);
  };
  assert.deepEqual(pyramidBagItems(player.state), { "hyper-potion": 1, ether: 1 });
  const bag = pyramidState(player.state).bags;
  bag[0] = ["potion", "antidote", "burn-heal", "ice-heal", "awakening", "x-speed", "oran-berry", "super-potion", "max-potion", "elixir"].map((item) => ({ item, quantity: 99 }));
  await take();
  assert.equal(floor(player).objects.filter((object) => object.gfx === ITEM_BALL).length, items);
  bag[0]![9] = null;
  await take();
  const found = pyramidBag(player.state)[9]!;
  assert.ok(frontierData().pyramid.pickup[0]![0]!.includes(found.item), found.item);
  assert.equal(found.quantity, 1);
  assert.equal(floor(player).objects.filter((object) => object.gfx === ITEM_BALL).length, items - 1);
});

test("Battle Pyramid: a Battle Bag junta até 99, tira do espaço escolhido e muda de lugar", async () => {
  const player = await start();
  const { state } = player;
  assert.ok(addPyramidItem(state, "ether", 100));
  assert.deepEqual(pyramidBag(state).slice(0, 4), [{ item: "hyper-potion", quantity: 1 }, { item: "ether", quantity: 99 }, { item: "ether", quantity: 2 }, null]);
  assert.ok(removePyramidItem(state, "ether", 1, 2));
  assert.equal(pyramidBag(state)[2]!.quantity, 1);
  assert.ok(!removePyramidItem(state, "ether", 101));
  assert.equal(pyramidBagItems(state).ether, 100);
  assert.equal(movePyramidItem(state, 0, 3), 2);
  assert.deepEqual(pyramidBag(state).slice(0, 3).map((slot) => slot!.item), ["ether", "ether", "hyper-potion"]);
  assert.equal(movePyramidItem(state, 2, 0), 0);
  assert.equal(pyramidBag(state)[0]!.item, "hyper-potion");
});

test("Battle Pyramid: os selvagens são os da rodada, no nível da tabela, e a fuga depende do andar", async () => {
  const player = await start();
  const table = frontierData().pyramid.level50[0]!;
  const rng = lcgRng(9);
  for (let turn = 0; turn < 60; turn++) {
    const wild = pyramidEncounter(player, rng)!;
    const entry = table.find((mon) => mon.species === wild.species)!;
    const made = pyramidWildMon(player.state, data, { ...member(wild.species, wild.level, ["tackle"], "oran-berry") }, rng);
    assert.equal(made.heldItem, null);
    assert.ok(Math.abs(made.level - entry.level) <= 5);
    assert.deepEqual(made.moves.map((slot) => slot.move), entry.moves);
  }
  player.state.encounter = { steps: 4, buff: 0, prevBehavior: 0 };
  let found = 0;
  for (let turn = 0; turn < 6000; turn++) {
    player.state.encounter.steps = 4;
    if (pyramidEncounter(player, rng, 0)) found++;
  }
  assert.ok(found > 0 && found < 1500, String(found));
  assert.equal(pyramidRules(player.state).run, floorTemplate(player.state).run);
  assert.equal(pyramidRules(player.state).open, false);
  frontierState(player.state).streaks["pyramid-0-0"] = 140;
  const { ivs } = pyramidWildMon(player.state, data, member(frontierData().pyramid.level50[0]![0]!.species, 50, ["tackle"]), rng);
  assert.ok(new Set(Object.values(ivs)).size === 1 && ivs.hp >= 15);
});

test("Battle Pyramid: vencer o selvagem aumenta a luz, fugir não, e perder leva ao saguão", async () => {
  const player = await start();
  const back = async (outcome: number) => {
    player.state.vars.SLIDEDEX_BATTLE_OUTCOME = outcome;
    await returnToField(player);
  };
  await back(4);
  assert.deepEqual([player.state.map, pyramidState(player.state).light], [PYRAMID_FLOOR, 32]);
  await back(1);
  assert.deepEqual([player.state.map, pyramidState(player.state).light], [PYRAMID_FLOOR, 36]);
  await back(2);
  assert.equal(player.state.map, LOBBY);
  assert.equal(frontierState(player.state).team, undefined);
  assert.deepEqual(frontierState(player.state).active, []);
});

test("Battle Pyramid: perder para um treinador acaba o desafio, e o próximo começa com a bolsa nova", async () => {
  const player = await start(5);
  addPyramidItem(player.state, "sacred-ash", 3);
  while (pauseOf(player)?.kind !== "battle") {
    if (frontierState(player.state).battle > 3) return assert.fail("nenhum treinador viu o jogador");
    await go(player, "pyramid:exit");
  }
  await finish(player, 2);
  assert.equal(player.state.map, LOBBY);
  assert.equal(pauseOf(player), undefined);
  await startChallenge(player, "Nível 50", LOBBY, ATTENDANT);
  assert.equal(winStreak(player.state), 0);
  assert.deepEqual(pyramidBagItems(player.state), { "hyper-potion": 1, ether: 1 });
});

test("Battle Pyramid: descansar salva o andar, e o jogador volta ao mesmo lugar com a mesma equipe", async () => {
  const player = await start();
  team(player)[1]!.hp = 5;
  pyramidState(player.state).light = 60;
  const before = structuredClone({ at: player.state.player, objects: pyramidState(player.state).objects, trainers: frontierState(player.state).trainers });
  await useFieldAction(player, "f:pyramid-rest", quiet);
  await choose(player, "Sim");
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "rest" });
  assert.equal(frontierState(player.state).team, undefined);
  player.state.script = undefined;
  await returnToField(player);
  assert.equal(player.state.map, PYRAMID_FLOOR);
  assert.deepEqual({ at: player.state.player, objects: pyramidState(player.state).objects, trainers: frontierState(player.state).trainers }, before);
  assert.equal(team(player)[1]!.hp, 5);
  assert.equal(pyramidState(player.state).light, 60);
});

test("Battle Pyramid: desistir leva ao saguão", async () => {
  const player = await start();
  await useFieldAction(player, "f:pyramid-retire", quiet);
  await choose(player, "Não");
  assert.equal(player.state.map, PYRAMID_FLOOR);
  await useFieldAction(player, "f:pyramid-retire", quiet);
  await choose(player, "Sim");
  assert.equal(player.state.map, LOBBY);
  assert.deepEqual(frontierState(player.state).active, []);
});

test("Battle Pyramid: no fim, os itens segurados vão para a Battle Bag; se não cabem, o jogador escolhe", async () => {
  const player = await start();
  const { state } = player;
  const top = async () => {
    frontierState(state).battle = 7;
    await mapEntry.enterMap(player, PYRAMID_TOP, 17, 17, "up");
    await returnToField(player);
    await startScript(player, "BattleFrontier_BattlePyramidTop_EventScript_Attendant", mapEntry);
    await settle(player);
  };
  team(player)[0]!.heldItem = "leftovers";
  await top();
  assert.equal(state.map, LOBBY);
  assert.equal(pyramidBagItems(state).leftovers, 1);
  assert.ok(!hasFlag(state, "FLAG_STORING_ITEMS_IN_PYRAMID_BAG"));

  await startChallenge(player, "Nível 50", LOBBY, ATTENDANT);
  pyramidState(state).bags[0] = ["potion", "antidote", "burn-heal", "ice-heal", "awakening", "x-speed", "oran-berry", "super-potion", "max-potion", "elixir"].map((item) => ({ item, quantity: 1 }));
  team(player)[1]!.heldItem = "leftovers";
  await top();
  const menu = pauseOf(player) as Extract<ScriptPause, { kind: "choice" }>;
  assert.equal(menu.kind, "choice");
  const [fromBag, fromParty, leave] = menu.options;
  await choose(player, leave!);
  assert.equal(pauseOf(player)?.kind, "choice");
  await choose(player, fromBag!);
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "bag", cursor: 0, choose: true });
  removePyramidItem(state, "potion", 1);
  await resumeScript(player);
  await choose(player, fromParty!);
  const held = pauseOf(player);
  assert.ok(held?.kind === "frontier" && held.screen === "bag" && held.held);
  for (const mon of team(player)) mon.heldItem = null;
  await resumeScript(player);
  await choose(player, leave!);
  assert.equal(frontierState(state).team, undefined);
  assert.equal(pauseOf(player), undefined);
});

test("Battle Pyramid: o Brandon espera no topo na 21ª e na 70ª vitória e dá os símbolos", async () => {
  for (const [streak, symbols, set] of [[21, 0, 0], [70, 1, 1]] as const) {
    const player = await start();
    const { state } = player;
    const frontier = frontierState(state);
    frontier.streaks["pyramid-0-0"] = streak;
    frontier.battle = 7;
    if (symbols) state.flags.push("FLAG_SYS_PYRAMID_SILVER");
    await mapEntry.enterMap(player, PYRAMID_TOP, 17, 17, "up");
    await returnToField(player);
    await startScript(player, "BattleFrontier_BattlePyramidTop_EventScript_BattleBrandon", mapEntry);
    const battle = foe(player);
    assert.equal(battle.foes[0]!.brain, "TRAINER_BRANDON");
    assert.deepEqual(battle.foes[0]!.party.map((mon) => mon.species), frontierData().brains[6]!.mons[set]!.map((mon) => mon.species));
    await finish(player, 1);
    assert.equal(symbolCount(state, 6), symbols + 1);
    assert.equal(state.map, LOBBY);
  }
});

/** A sessão mínima que as telas da Battle Bag usam. */
function bagSession(player: ScriptHost): Session {
  const container = { gameData: data, text: { itemDescription: () => undefined }, emojis: new EmojiRegistry(), sprites: { find: () => undefined } };
  return { container, userId: "u1", state: player.state, host: player, playerName: "Ash" } as unknown as Session;
}

const bagPause = (player: ScriptHost) => pauseOf(player) as Extract<ScriptPause, { screen: "bag" }>;

test("Battle Pyramid: usar, dar, trocar e jogar fora na tela da Battle Bag muda só a equipe do desafio", async () => {
  const player = await start();
  const { state } = player;
  const session = bagSession(player);
  await useFieldAction(player, "f:battle-bag", quiet);
  const act = (...args: (string | number)[]) => pyramidBagAct(session, bagPause(player), args.map(String), []);
  const rows = async () => JSON.stringify((await pyramidBagView(session, bagPause(player))).rows.map((entry) => entry.toJSON()));
  assert.match(await rows(), /Hyper Potion ×1/);

  team(player)[1]!.hp = 1;
  await act("use");
  assert.match((await act("use-on", 0) as { notice: string }).notice, /nenhum efeito/);
  assert.equal(pyramidBagItems(state)["hyper-potion"], 1);
  await act("use-on", 1);
  assert.notEqual(team(player)[1]!.hp, 1);
  assert.deepEqual(pyramidBagItems(state), { ether: 1 });

  // o Ether pergunta o golpe
  team(player)[0]!.moves[0]!.pp = 0;
  await act("use");
  await act("use-on", 0);
  assert.equal(bagPause(player).step, "slot");
  assert.match(await rows(), /Leaf Blade \(0 PP\)/);
  await act("use-on", 0, 0);
  assert.equal(team(player)[0]!.moves[0]!.pp, 10);
  assert.deepEqual(pyramidBagItems(state), {});
  assert.match((await pyramidBagView(session, bagPause(player))).text!, /vazia/);

  addPyramidItem(state, "leftovers", 1);
  addPyramidItem(state, "focus-band", 3);
  assert.match((await act("use") as { notice: string }).notice, /PAPAI/);
  await act("give");
  await act("give-to", 0);
  assert.equal(team(player)[0]!.heldItem, "leftovers");
  await act("give");
  assert.match(await rows(), /Trocar os itens/);
  await act("give-to", 0);
  assert.equal(team(player)[0]!.heldItem, "focus-band");
  assert.deepEqual(pyramidBagItems(state), { "focus-band": 2, leftovers: 1 });
  await act("toss");
  await act("amount", 2);
  assert.match(await rows(), /Jogar fora 2/);
  await act("toss-yes", 2);
  assert.deepEqual(pyramidBagItems(state), { leftovers: 1 });
  await act("team");
  await act("take", 0);
  assert.equal(team(player)[0]!.heldItem, null);
  await act("lead", 2);
  assert.deepEqual(team(player).map((mon) => mon.species), [260, 257, 254]);
  await act("back");
  await act("close");
  assert.equal(state.script, undefined);
});

test("Battle Pyramid: no saguão a bolsa só deixa jogar fora, e a equipe só tirar ou jogar fora o item", async () => {
  const player = await start();
  const session = bagSession(player);
  team(player)[1]!.heldItem = "leftovers";
  player.state.script = { stack: [], pause: { kind: "frontier", screen: "bag", cursor: 0, choose: true } };
  const labels = async () => (await pyramidBagView(session, bagPause(player))).rows.flatMap((entry) => (entry.toJSON() as { components: { label?: string }[] }).components.flatMap(({ label }) => label ?? []));
  assert.deepEqual(await labels(), ["Jogar fora", "Mudar de lugar", "Fechar a bolsa"]);
  await pyramidBagAct(session, bagPause(player), ["use"], []);
  assert.equal(bagPause(player).step, undefined);
  player.state.script = { stack: [], pause: { kind: "frontier", screen: "bag", cursor: 0, step: "team", mon: 1, held: true } };
  assert.deepEqual(await labels(), ["Tirar o Leftovers", "Jogar fora", "Voltar"]);
  await pyramidBagAct(session, bagPause(player), ["toss-held"], []);
  await pyramidBagAct(session, bagPause(player), ["toss-held-yes", "1"], []);
  assert.equal(team(player)[1]!.heldItem, null);
  assert.equal(pyramidBagItems(player.state).leftovers, undefined);
});

test("Battle Pyramid: dois treinadores que veem o jogador juntos lutam na mesma batalha, com um Pokémon cada", async () => {
  const player = await start();
  const [first, second] = floor(player).objects.filter((object) => object.gfx !== ITEM_BALL);
  player.state.vars.VAR_LAST_TALKED = Number(first!.id.slice(3));
  await startScript(player, first!.script, mapEntry);
  assert.equal(foe(player).foes.length, 1);
  assert.ok(joinPyramidBattle(player, second!));
  assert.deepEqual(foe(player).foes.map((entry) => entry.party.length), [1, 1]);
  await finish(player, 1);
  assert.equal(pyramidState(player.state).beaten.length, 2);
  assert.equal(pyramidState(player.state).light, 36);
});
