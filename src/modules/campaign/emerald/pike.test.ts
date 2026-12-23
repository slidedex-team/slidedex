import assert from "node:assert/strict";
import { test } from "node:test";
import { createPokemon } from "../../../domain/pokemon/create.js";
import { lcgRng, seededRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance, Rng } from "../../../domain/pokemon/types.js";
import { arrive, mapEntry, reachable, resumeScript, returnToField, settle, walk } from "../engine.js";
import { startScript, type FieldParty, type ScriptHost } from "../script.js";
import { frontierData } from "./frontierData.js";
import { choose, data, finish, foe, host, pauseOf, startChallenge, texts } from "./frontierKit.js";
import "./screens.js";
import { resultsText } from "./frontierScreens.js";
import { frontierState, symbolCount, winStreak } from "./frontier.js";
import { PIKE_ROOMS, PIKE_WILD_ROOM, pikeEncounter, pikeState, pikeWildMon, ROOM } from "./pike.js";

const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_PIKE_LOBBY";
const PATHS = "MAP_BATTLE_FRONTIER_BATTLE_PIKE_THREE_PATH_ROOM";
const NORMAL = "MAP_BATTLE_FRONTIER_BATTLE_PIKE_ROOM_NORMAL";
const ATTENDANT = "BattleFrontier_BattlePikeLobby_EventScript_Attendant";
const HINT_GIVER = "BattleFrontier_BattlePikeThreePathRoom_EventScript_HintGiver";
const ROOM_ATTENDANT = "BattleFrontier_BattlePikeThreePathRoom_EventScript_Attendant";

const member = (species: number, level: number, moves: string[], heldItem: string | null = null): PokemonInstance => ({
  ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 99, shiny: false }, seededRng(species)),
  moves: moves.map((move) => ({ move, pp: 1, ppUps: 0 })),
  heldItem,
});
const party = () => [member(254, 50, ["leaf-blade"], "leftovers"), member(257, 48, ["blaze-kick"]), member(260, 47, ["surf"]), member(150, 40, ["psychic"])];
const quiet: Rng = { next32: () => 0xfffffffe };

async function start(seed = 0x1234, level = "Nível 50"): Promise<ScriptHost> {
  const player = host(party());
  player.rng = lcgRng(seed);
  await startChallenge(player, level, LOBBY, ATTENDANT);
  assert.equal(player.state.map, PATHS);
  player.state.frames = [];
  return player;
}

const team = (player: ScriptHost) => frontierState(player.state).team!;
const field = (player: ScriptHost): FieldParty => ({ mons: team(player).map((mon, index) => ({ id: -1 - index, name: "#" + mon.species, level: mon.level, ...player.fieldMon!(mon), poisoned: mon.status === "toxic" })), friendshipTicks: 0 });

/** Anda até a saída da sala (ou por um dos caminhos) pelos blocos de verdade. */
async function go(player: ScriptHost, path = 0, rng = quiet) {
  const route = reachable(player).find((entry) => entry.destination.key === "pike:" + path);
  assert.ok(route, "sem o caminho " + path + " em " + player.state.map + ": " + reachable(player).map((entry) => entry.destination.label).join(", "));
  const { arrival } = walk(player, route, rng, field(player));
  return arrive(player, arrival);
}

/** Entra na sala pedida pelo caminho da dica. */
async function enter(player: ScriptHost, room: number): Promise<void> {
  pikeState(player.state).hint = { index: 0, room };
  await go(player, 0);
}

test("Battle Pike: o desafio inteiro, das 14 salas até os Battle Points", async () => {
  const player = await start();
  const seen = new Set<number>();
  for (let turn = 0; turn < 60 && player.state.map !== LOBBY; turn++) {
    const pause = pauseOf(player);
    if (pause?.kind === "battle") {
      const battle = foe(player);
      assert.equal(battle.facility, "pike");
      const { room } = pikeState(player.state);
      assert.equal(battle.foes.length, room === ROOM.DOUBLE_BATTLE ? 2 : 1);
      assert.deepEqual(battle.foes.map((entry) => entry.party.length), room === ROOM.DOUBLE_BATTLE ? [1, 1] : [3]);
      await finish(player, 1);
      continue;
    }
    assert.equal(pause, undefined, JSON.stringify(pause) + " em " + player.state.map);
    if (player.state.map === PATHS) assert.equal(frontierState(player.state).battle % 2, 1);
    else seen.add(pikeState(player.state).room);
    await go(player, player.state.map === PATHS ? turn % 3 : 0);
  }
  assert.equal(player.state.map, LOBBY);
  assert.ok(seen.size > 2, [...seen].join());
  assert.equal(winStreak(player.state), PIKE_ROOMS);
  const frontier = frontierState(player.state);
  assert.equal(frontier.points, frontierData().battlePoints[0]![5]![0]);
  assert.equal(frontier.status, 0);
  assert.equal(frontier.team, undefined);
  assert.match(resultsText("Ash", frontier, 5, 0), /Battle Choice[^]*Atual · salas concluídas: \*\*14\*\*\nRecorde · salas concluídas: \*\*14\*\*\nTotal · desafios concluídos: \*\*1\*\*/);
});

test("Battle Pike: perder uma batalha volta ao saguão e zera a sequência no próximo desafio", async () => {
  const player = await start();
  await enter(player, ROOM.SINGLE_BATTLE);
  assert.equal(foe(player).foes.length, 1);
  await finish(player, 2);
  assert.equal(player.state.map, LOBBY);
  assert.equal(winStreak(player.state), 1);
  assert.deepEqual(frontierState(player.state).active, []);
  await startChallenge(player, "Nível 50", LOBBY, ATTENDANT);
  assert.equal(winStreak(player.state), 0);
});

test("Battle Pike: a dica diz o caminho e o que há nele", async () => {
  const player = await start();
  pikeState(player.state).hint = { index: 2, room: ROOM.WILD_MONS };
  await startScript(player, HINT_GIVER, mapEntry);
  await choose(player, "Sim");
  assert.match(texts(player), /caminho da direita/);
  assert.match(texts(player), /aroma de Pokémon/);
});

test("Battle Pike: sem as salas de cura, a dica nunca é da batalha difícil nem da dupla, como no jogo", async () => {
  const player = await start();
  const counts = Array<number>(9).fill(0);
  assert.equal(pikeState(player.state).noHealing, true);
  for (let round = 0; round < 600; round++) {
    await startScript(player, "BattleFrontier_BattlePikeThreePathRoom_EventScript_SetHintRoom", mapEntry);
    counts[pikeState(player.state).hint.room]!++;
  }
  assert.deepEqual([1, 4, 6, 7, 8].map((room) => counts[room]), [0, 0, 0, 0, 0]);
  assert.ok(counts[ROOM.SINGLE_BATTLE]! > 240 && counts[ROOM.SINGLE_BATTLE]! < 360, counts.join());
});

test("Battle Pike: a sala do status atinge só quem está são e respeita tipo e habilidade", async () => {
  for (let seed = 1; seed <= 25; seed++) {
    const player = await start(seed);
    await enter(player, ROOM.STATUS);
    assert.equal(player.state.map, NORMAL);
    const { status, statusMon } = pikeState(player.state);
    const hit = team(player).filter((mon) => mon.status);
    assert.equal(hit.length, 1);
    assert.equal(hit[0]!.status, status);
    if (status === "freeze") assert.equal(statusMon, 1);
    if (status === "burn") assert.ok(!data.species(hit[0]!.species)!.types.includes("fire"));
    if (status === "sleep") assert.equal(hit[0]!.sleepTurns, 7);
    assert.match(texts(player), /Cuidado!/);
    assert.match(texts(player), { freeze: /Ice Beam/, burn: /Will-O-Wisp/, toxic: /Toxic/, paralysis: /Thunder Wave/, sleep: /Hypnosis/ }[status as "freeze"]);
  }
});

test("Battle Pike: a sala que cura em parte cura um ou dois, e a que cura tudo cura todos", async () => {
  const player = await start();
  for (const mon of team(player)) mon.hp = 1;
  await enter(player, ROOM.HEAL_PART);
  await startScript(player, "BattleFrontier_BattlePikeRoomNormal_EventScript_NPC", mapEntry);
  const cured = team(player).filter((mon) => mon.hp === null).length;
  assert.ok(cured === 1 || cured === 2);
  assert.match(texts(player), cured === 2 ? /dois dos seus/ : /um dos seus/);
  const other = await start();
  for (const mon of team(other)) mon.hp = 0;
  team(other)[0]!.hp = 1;
  await enter(other, ROOM.HEAL_FULL);
  assert.ok(team(other).every((mon) => mon.hp === null));
});

test("Battle Pike: os selvagens têm o nível, os golpes e a taxa da tabela, sem item", async () => {
  const player = await start();
  await enter(player, ROOM.WILD_MONS);
  assert.equal(player.state.map, PIKE_WILD_ROOM);
  const levels = new Map([[336, 46], [350, 46], [356, 45]]);
  const rng = lcgRng(7);
  const met = new Set<number>();
  for (let round = 0; round < 60; round++) {
    const wild = pikeEncounter(player, rng)!;
    assert.equal(wild.level, levels.get(wild.species));
    met.add(wild.species);
    const made = pikeWildMon(player.state, data, { ...member(wild.species, wild.level, ["tackle"], "oran-berry") }, rng);
    assert.equal(made.heldItem, null);
    assert.equal(made.moves.length, 4);
    if (wild.species === 336) assert.deepEqual(made.moves.map((slot) => slot.move), ["toxic", "glare", "body-slam", "sludge-bomb"]);
  }
  assert.equal(met.size, 3);
  // 160 em 2880 a cada passo, depois de quatro passos livres
  player.state.encounter = { steps: 4, buff: 0, prevBehavior: 0 };
  let found = 0;
  for (let round = 0; round < 6000; round++) {
    player.state.encounter.steps = 4;
    if (pikeEncounter(player, rng, 0)) found++;
  }
  assert.ok(found > 270 && found < 400, String(found));
});

test("Battle Pike: perder para um selvagem ou para o veneno acaba o desafio sem Centro Pokémon", async () => {
  const player = await start();
  await enter(player, ROOM.WILD_MONS);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 4;
  await returnToField(player);
  assert.equal(player.state.map, PIKE_WILD_ROOM);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 2;
  await returnToField(player);
  assert.equal(player.state.map, LOBBY);
  assert.equal(frontierState(player.state).team, undefined);

  const poisoned = await start();
  await enter(poisoned, ROOM.WILD_MONS);
  team(poisoned).forEach((mon, index) => Object.assign(mon, { hp: index ? 0 : 1, status: index ? null : "toxic" }));
  poisoned.state.frames = [];
  await go(poisoned);
  assert.equal(poisoned.state.map, LOBBY);
  assert.match(texts(poisoned), /apagou/);
});

test("Battle Pike: pausar guarda a equipe machucada e continua na mesma sala", async () => {
  const player = await start();
  team(player)[1]!.hp = 5;
  await startScript(player, ROOM_ATTENDANT, mapEntry);
  await choose(player, "Não");
  await choose(player, "Sim");
  const pause = pauseOf(player);
  assert.ok(pause?.kind === "frontier" && pause.screen === "rest", JSON.stringify(pause));
  assert.equal(frontierState(player.state).team, undefined);
  await resumeScript(player);
  assert.equal(player.state.map, PATHS);
  assert.equal(pauseOf(player), undefined);
  assert.equal(team(player)[1]!.hp, 5);
  assert.equal(frontierState(player.state).status, 99);
});

test("Battle Pike: a Pike Queen vem na 28ª sala, cura pelo caminho e dá o símbolo de prata", async () => {
  const player = await start();
  const frontier = frontierState(player.state);
  frontier.streaks["pike-0-0"] = 26;
  frontier.battle = 13;
  for (const mon of team(player)) mon.hp = 1;
  delete player.state.vars.VAR_TEMP_5;
  await settle(player);
  const { hint } = pikeState(player.state);
  assert.equal(hint.room, ROOM.BRAIN);
  assert.match(texts(player), /aterrorizante/);
  await go(player, 1);
  const healedCount = [[2, 1, 0], [2, 0, 1], [1, 2, 0], [1, 0, 2], [0, 2, 1], [0, 1, 2]][hint.index]![1];
  assert.equal(team(player).filter((mon) => mon.hp === null).length, healedCount);
  const battle = foe(player);
  assert.equal(battle.foes[0]!.brain, "TRAINER_LUCY");
  assert.deepEqual(battle.foes[0]!.party.map((mon) => mon.species), frontierData().brains[5]!.mons[0].map((mon) => mon.species));
  await finish(player, 1);
  assert.equal(symbolCount(player.state, 5), 1);
  assert.equal(player.state.map, LOBBY);
  assert.equal(winStreak(player.state), 28);
});
