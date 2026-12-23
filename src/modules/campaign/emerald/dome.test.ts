import assert from "node:assert/strict";
import { test } from "node:test";
import { createPokemon } from "../../../domain/pokemon/create.js";
import { lcgRng, seededRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { answerScript, startScript, type ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import { choose, data, enterLobby, finish, foe, host, pauseOf, startChallenge, texts, world } from "./frontierKit.js";
import "./screens.js";
import { battleStyleOf, domeMatch, matchOf, opponentIn, statsTextOf, TRAINER_PLAYER, TREE_ORDER, TREE_ROW, type DomeState } from "./dome.js";
import { domeAct, domeView, type DomePause } from "./domeScreens.js";
import { resultsText } from "./frontierScreens.js";
import { frontierState, symbolCount, winStreak } from "./frontier.js";
import { frontierData } from "./frontierData.js";
import { TRAINER_FRONTIER_BRAIN } from "./frontierParty.js";

const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_DOME_LOBBY";
const WAITING = "MAP_BATTLE_FRONTIER_BATTLE_DOME_PRE_BATTLE_ROOM";
const SINGLES = "BattleFrontier_BattleDomeLobby_EventScript_SinglesAttendant";
const DOUBLES = "BattleFrontier_BattleDomeLobby_EventScript_DoublesAttendant";

const member = (species: number, level: number, moves: string[], heldItem: string | null = null): PokemonInstance => ({
  ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 99, shiny: false }, seededRng(species)),
  moves: moves.map((move) => ({ move, pp: 1, ppUps: 0 })),
  heldItem,
});

async function start(attendant = SINGLES, player: ScriptHost = host([member(254, 50, ["leaf-blade"], "leftovers"), member(257, 48, ["blaze-kick"]), member(260, 47, ["surf"]), member(150, 40, ["psychic"])])): Promise<ScriptHost> {
  player.speciesName = (dex) => data.species(dex)!.displayName;
  await startChallenge(player, "Nível 50", LOBBY, attendant);
  assert.equal(player.state.map, WAITING);
  return player;
}

const domeOf = (player: ScriptHost): DomeState => frontierState(player.state).dome!;
const mine = (dome: DomeState): number => dome.trainers.findIndex((trainer) => trainer.id === TRAINER_PLAYER);
const alive = (dome: DomeState): number => dome.trainers.filter((trainer) => trainer.out === undefined).length;

/** Escolhe dois dos três inscritos e entra na arena. */
async function enterArena(player: ScriptHost, pair = "3,1"): Promise<void> {
  await choose(player, "Começar");
  assert.deepEqual(pauseOf(player), { kind: "party", purpose: "half", frontier: { size: 2, lvl: 0, only: [1, 2, 3] } });
  player.state.frames = [];
  player.state.strVars.SLIDEDEX_HALF_PARTY = pair;
  await answerScript(player, 1, mapEntry);
  await settle(player);
}

async function fight(player: ScriptHost, outcome: number, lastMoves = { player: "surf", foe: "tackle" }): Promise<void> {
  domeOf(player).lastMoves = lastMoves;
  await finish(player, outcome);
  await settle(player);
}

/** Vence a partida e fecha a chave que mostra a rodada. */
async function win(player: ScriptHost): Promise<void> {
  await enterArena(player);
  await fight(player, 1);
  if (pauseOf(player)?.kind !== "frontier") return;
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "dome", cursor: 0, still: true });
  await resumeScript(player);
  await settle(player);
}

const sessionOf = (player: ScriptHost) => ({ host: player, state: player.state, userId: "u1", playerName: "Ash", container: { gameData: data } }) as unknown as Session;
const domePause = (player: ScriptHost): DomePause => {
  const pause = pauseOf(player);
  assert.ok(pause?.kind === "frontier" && pause.screen === "dome", JSON.stringify(pause));
  return pause;
};

test("Battle Dome simples: 16 inscritos, quatro rodadas pelos scripts de verdade e os Battle Points do título", async () => {
  const player = await start();
  const dome = domeOf(player);
  assert.equal(new Set(dome.trainers.map((trainer) => trainer.id)).size, 16);
  assert.ok(mine(dome) >= 0);
  assert.deepEqual(frontierState(player.state).team!.map((mon) => mon.species), [254, 257, 260]);
  for (const left of [8, 4, 2]) {
    const round = frontierState(player.state).battle;
    const rival = opponentIn(dome, round, mine(dome))!;
    await enterArena(player);
    const battle = foe(player);
    assert.equal(battle.facility, "dome");
    assert.equal(battle.foes[0]!.name, frontierData().trainers[dome.trainers[rival]!.id]!.name);
    const known = dome.mons[rival]!.map((mon) => frontierData().mons[mon]!.species);
    assert.equal(battle.foes[0]!.party.length, 2);
    assert.ok(battle.foes[0]!.party.every((mon) => known.includes(mon.species) && mon.ivs.every((iv) => iv === 3)));
    // a ordem da escolha, já sem o terceiro
    assert.deepEqual(frontierState(player.state).team!.map((mon) => mon.species), [260, 254]);
    await fight(player, 1);
    assert.equal(alive(dome), left);
    assert.deepEqual([dome.trainers[rival]!.out, dome.moves[rival]], [round, "surf"]);
    await resumeScript(player);
    await settle(player);
    // de volta à sala, os três inteiros
    assert.deepEqual(frontierState(player.state).team!.map((mon) => [mon.species, mon.hp, mon.heldItem]), [[254, null, "leftovers"], [257, null, null], [260, null, null]]);
  }
  assert.match(texts(player), /A seguir, a sua luta da final/);
  await win(player);
  assert.equal(player.state.map, LOBBY);
  const frontier = frontierState(player.state);
  assert.equal(alive(dome), 1);
  assert.equal(dome.trainers[mine(dome)]!.out, undefined);
  assert.equal(winStreak(player.state), 1);
  assert.equal(frontier.points, frontierData().battlePoints[0]![1]![0]);
  assert.equal(frontier.status, 0);
  assert.equal(frontier.team, undefined);
  assert.deepEqual([frontier.domeAttempted, frontier.domeWon], [["dome-0-0"], ["dome-0-0"]]);
  assert.match(resultsText("Ash", frontier, 1, 0), /Torneio de Batalha Simples[^]*Atual · torneios vencidos seguidos: \*\*1\*\*\nRecorde · torneios vencidos seguidos: \*\*1\*\*\nTotal · títulos: \*\*1\*\*/);
  assert.deepEqual(domeMatch(dome, 14).winner, mine(dome));

  // o saguão conta quem venceu, e o computador mostra a chave inteira
  player.state.frames = [];
  await startScript(player, "BattleFrontier_BattleDomeLobby_EventScript_Maniac", mapEntry);
  await settle(player);
  assert.match(texts(player), /Ash/);
  await startScript(player, "BattleFrontier_BattleDomeLobby_EventScript_ShowPrevTourneyTree", mapEntry);
  await settle(player);
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "dome", cursor: 0, previous: true });
  await resumeScript(player);

  // quem venceu volta como campeão
  await start(SINGLES, player);
  await enterArena(player);
  assert.ok(texts(player).includes(world.texts.BattleFrontier_BattleDomeBattleRoom_Text_TheInvincibleChampion!.replace(/\\[nlp]/g, "\n").split("\n")[0]!), texts(player));
});

test("Battle Dome: a chave do jogo junta os pares certos em cada rodada", async () => {
  const dome = domeOf(await start());
  const pairs = (round: number) => TREE_ORDER.map((id) => [id, opponentIn(dome, round, id)!].sort((a, b) => a - b).join("-"));
  assert.deepEqual([...new Set(pairs(0))], ["0-8", "4-12", "7-15", "3-11", "2-10", "6-14", "5-13", "1-9"]);
  for (const id of TREE_ORDER) {
    assert.equal(TREE_ORDER[TREE_ROW[id]!], id);
    const other = opponentIn(dome, 0, id)!;
    assert.equal(opponentIn(dome, 0, other), id);
    assert.equal(matchOf(id, 0), matchOf(other, 0));
    assert.deepEqual(domeMatch(dome, matchOf(id, 0)).ids.toSorted(), [id, other].toSorted());
    assert.equal(matchOf(id, 3), 14);
  }
  assert.equal(domeMatch(dome, 0).text, 0);
});

test("Battle Dome: perder volta ao saguão, encerra a sequência e o torneio continua sem o jogador", async () => {
  const player = await start();
  const frontier = frontierState(player.state);
  await enterArena(player);
  await fight(player, 2);
  const dome = domeOf(player);
  assert.equal(player.state.map, LOBBY);
  assert.deepEqual([dome.trainers[mine(dome)]!.out, dome.moves[mine(dome)]], [0, "tackle"]);
  assert.equal(alive(dome), 1);
  assert.deepEqual([frontier.active, frontier.points, frontier.domeWon], [[], 0, undefined]);
  const match = domeMatch(dome, matchOf(mine(dome), 0));
  assert.deepEqual([match.text, match.move], [1, "tackle"]);
  await start(SINGLES, player);
  await enterArena(player);
  assert.match(texts(player), /entrar no Battle Dome/);
  assert.deepEqual(frontier.domeAttempted, ["dome-0-0"]);
});

test("Battle Dome: no empate decide a colocação, e desistir da batalha vira W.O.", async () => {
  const draw = await start();
  await enterArena(draw);
  const ahead = mine(domeOf(draw)) < domeOf(draw).trainers.findIndex((trainer) => trainer.id === frontierState(draw.state).opponent);
  await fight(draw, 3);
  assert.equal(draw.state.map, ahead ? WAITING : LOBBY);
  assert.equal(domeOf(draw).trainers[mine(domeOf(draw))]!.out, ahead ? undefined : 0);

  const quitter = await start();
  await enterArena(quitter);
  await fight(quitter, 9);
  const dome = domeOf(quitter);
  assert.deepEqual([quitter.state.map, dome.trainers[mine(dome)]!.forfeited, domeMatch(dome, matchOf(mine(dome), 0)).text], [LOBBY, true, 3]);
});

test("Battle Dome: descansar guarda o torneio, e Desistir na sala de espera sai por W.O.", async () => {
  const player = await start();
  await win(player);
  const before = structuredClone(domeOf(player).trainers);
  await choose(player, "Descansar");
  await choose(player, "Sim");
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "rest" });
  await resumeScript(player);
  await settle(player);
  assert.equal(player.state.map, WAITING);
  assert.deepEqual(domeOf(player).trainers, before);
  assert.equal(frontierState(player.state).battle, 1);
  await choose(player, "Desistir");
  await choose(player, "Sim");
  const dome = domeOf(player);
  assert.equal(player.state.map, LOBBY);
  assert.deepEqual(dome.trainers[mine(dome)], { id: TRAINER_PLAYER, out: 1, forfeited: true });
  assert.equal(alive(dome), 1);
});

test("Battle Dome: no quinto título seguido o Tucker está do outro lado da chave, e vencê-lo dá o símbolo", async () => {
  const player = host([member(254, 50, ["leaf-blade"], "leftovers"), member(257, 48, ["blaze-kick"]), member(260, 47, ["surf"])]);
  const frontier = frontierState(player.state);
  frontier.streaks["dome-0-0"] = 4;
  frontier.active = ["dome-0-0"];
  await start(SINGLES, player);
  const dome = domeOf(player);
  const seat = dome.trainers.findIndex((trainer) => trainer.id === TRAINER_FRONTIER_BRAIN);
  assert.ok(seat === 0 || seat === 1);
  assert.notEqual(TREE_ROW[seat]! < 8, TREE_ROW[mine(dome)]! < 8);
  for (let round = 0; round < 3; round++) await win(player);
  assert.equal(alive(dome), 2);
  await choose(player, "Chave do torneio");
  await domeAct(sessionOf(player), domePause(player), ["sel"], [String(TREE_ROW[seat])]);
  assert.match((await domeView(sessionOf(player), domePause(player))).image!.description, /Tucker/);
  await domeAct(sessionOf(player), domePause(player), ["close"], []);
  await settle(player);
  await enterArena(player);
  const tucker = foe(player);
  assert.equal(tucker.foes[0]!.brain, "TRAINER_TUCKER");
  const silver = frontierData().brains[1]!.mons[0].map((mon) => mon.species);
  assert.equal(tucker.foes[0]!.party.length, 2);
  assert.ok(tucker.foes[0]!.party.every((mon) => silver.includes(mon.species)));
  assert.equal(tucker.playerWon[0], world.texts.gText_TuckerDefeatSilver);
  await fight(player, 1);
  assert.equal(symbolCount(player.state), 1);
  assert.equal(frontier.points, frontierData().battlePoints[4]![1]![0]! + 10);
  assert.equal(player.state.map, LOBBY);
});

test("Battle Dome em dupla: dois contra dois, com a sequência separada", async () => {
  const player = await start(DOUBLES);
  await enterArena(player, "2,3");
  const battle = foe(player);
  assert.deepEqual([battle.double, battle.foes[0]!.party.length], [true, 2]);
  await fight(player, 1);
  await resumeScript(player);
  await settle(player);
  for (let round = 1; round < 4; round++) await win(player);
  assert.deepEqual([frontierState(player.state).streaks["dome-1-0"], frontierState(player.state).streaks["dome-0-0"]], [1, undefined]);
});

test("Battle Dome: antes do primeiro torneio do jogador o saguão já tem um, decidido até o campeão", async () => {
  const player = host();
  await enterLobby(player, LOBBY);
  const dome = domeOf(player);
  assert.equal(dome.trainers.length, 16);
  assert.equal(alive(dome), 1);
  assert.deepEqual([0, 1, 2, 3].map((round) => dome.trainers.filter((trainer) => trainer.out === round).length), [8, 4, 2, 1]);
  await enterLobby(player, LOBBY);
  assert.equal(domeOf(player), dome);
});

test("Battle Dome: a chave abre as fichas dos treinadores e das partidas, com as setas do jogo", async () => {
  const player = await start();
  await win(player);
  const session = sessionOf(player);
  await choose(player, "Adversário");
  assert.equal(domePause(player).card, "opponent");
  const card = await domeView(session, domePause(player));
  assert.equal(card.rows.length, 1);
  await domeAct(session, domePause(player), ["close"], []);
  await settle(player);

  await choose(player, "Chave do torneio");
  const dome = domeOf(player);
  const act = (...args: string[]) => domeAct(session, domePause(player), args, []);
  const at = () => [domePause(player).card, domePause(player).cursor, domePause(player).pos];
  const images = [(await domeView(session, domePause(player))).image!.png, card.image!.png];
  await domeAct(session, domePause(player), ["sel"], [String(TREE_ROW[mine(dome)])]);
  assert.deepEqual(at(), ["trainer", TREE_ROW[mine(dome)], 0]);
  images.push((await domeView(session, domePause(player))).image!.png);
  await act("left");
  assert.deepEqual(at(), ["trainer", TREE_ROW[mine(dome)], 0]);
  // à direita ficam as partidas dele: a vencida e a próxima
  await act("right");
  images.push((await domeView(session, domePause(player))).image!.png);
  await act("right");
  await act("right");
  assert.deepEqual(at(), ["trainer", TREE_ROW[mine(dome)], 2]);
  await act("tree");
  assert.deepEqual(at(), [undefined, 16 + matchOf(mine(dome), 1), undefined]);

  // das partidas, à esquerda e à direita estão os dois treinadores; a última liberada é a 12ª
  await domeAct(session, domePause(player), ["sel"], ["27"]);
  await act("down");
  assert.deepEqual(at(), ["match", 16, 1]);
  await act("up");
  assert.deepEqual(at(), ["match", 27, 1]);
  await act("left");
  assert.deepEqual(at(), ["match", 27, 0]);
  await act("tree");
  assert.equal(domePause(player).cursor, TREE_ROW[domeMatch(dome, 11).ids[0]!]);
  await domeAct(session, domePause(player), ["sel"], ["28"]);
  assert.equal(domePause(player).card, undefined, "a semifinal ainda não existe");
  assert.equal(new Set(images.map((png) => png.toString("base64"))).size, images.length);
});

test("Battle Dome: o estilo e os atributos da ficha saem dos golpes e dos EVs", () => {
  const none = { evs: [0, 0, 0, 0, 0, 0], nature: 0 };
  assert.equal(statsTextOf([{ ...none, evs: [255, 255, 0, 0, 0, 0] }]), 0);
  assert.equal(statsTextOf([{ ...none, evs: [0, 0, 0, 0, 255, 255] }]), 14);
  assert.equal(statsTextOf([{ ...none, evs: [0, 510, 0, 0, 0, 0] }]), 16);
  assert.equal(statsTextOf([{ ...none, evs: [85, 85, 85, 85, 85, 85] }]), 42);
  assert.equal(battleStyleOf(["self-destruct", "explosion", "destiny-bond"]), 0);
  assert.ok(battleStyleOf(["tackle"]) >= 0);
});
