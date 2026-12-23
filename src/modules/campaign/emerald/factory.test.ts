import assert from "node:assert/strict";
import { test } from "node:test";
import { lcgRng } from "../../../domain/pokemon/rng.js";
import type { Container } from "../../../core/container.js";
import { EmojiRegistry } from "../../emojis/EmojiRegistry.js";
import { SpriteRepository } from "../../sprites/SpriteRepository.js";
import { mapEntry, resumeScript } from "../engine.js";
import { startScript, type ScriptHost } from "../script.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { battleStyle, commonType, factoryAi, factoryIv, initialRentals, opponentMons, rentalRank, rentalsFor } from "./factory.js";
import { rentAct, swapAct } from "./factoryScreens.js";
import { brainStatus, frontierState, symbolCount, winStreak } from "./frontier.js";
import { frontierData } from "./frontierData.js";
import { choose, data, enterLobby, finish, foe, host, pauseOf, texts } from "./frontierKit.js";
import { frontierScreen, resultsText } from "./frontierScreens.js";

const FACTORY = "MAP_BATTLE_FRONTIER_BATTLE_FACTORY_LOBBY";
const PRE_BATTLE = "MAP_BATTLE_FRONTIER_BATTLE_FACTORY_PRE_BATTLE_ROOM";
const SINGLES = "BattleFrontier_BattleFactoryLobby_EventScript_SinglesAttendant";
const DOUBLES = "BattleFrontier_BattleFactoryLobby_EventScript_DoublesAttendant";
const { mons } = frontierData();

const sessionOf = (player: ScriptHost): Session =>
  ({
    host: player,
    state: player.state,
    userId: "u1",
    playerName: "Ash",
    trainer: { gender: "male" },
    container: {
      gameData: data,
      emojis: new EmojiRegistry(),
      game: { otId: () => 0x12345678 },
      sprites: sprites,
      text: { genus: () => "Pokémon Lama", moveDescription: () => "", abilityDescription: () => "" } as unknown as Container["text"],
    },
  }) as unknown as Session;
const sprites = await SpriteRepository.load();

const paused = <K extends "rent" | "swap">(player: ScriptHost, screen: K) => {
  const pause = pauseOf(player);
  assert.ok(pause?.kind === "frontier" && pause.screen === screen, "esperava " + screen + ": " + JSON.stringify(pause) + " em " + player.state.map);
  return pause as Extract<ScriptPause, { screen: K }>;
};

async function act(player: ScriptHost, args: string[], values: string[] = []): Promise<void> {
  await frontierScreen.act(sessionOf(player), pauseOf(player) as never, args, values);
}

async function rent(player: ScriptHost, positions = [0, 1, 2]): Promise<void> {
  for (const position of positions) {
    await act(player, ["sel"], [String(position)]);
    await act(player, ["rent"]);
  }
  await act(player, ["yes"]);
}

async function start(player: ScriptHost, attendant = SINGLES, level = "Nível 50"): Promise<void> {
  await enterLobby(player, FACTORY);
  await startScript(player, attendant, mapEntry);
  await choose(player, "Desafiar");
  await choose(player, level);
  await choose(player, "Sim");
  await choose(player, "Sim");
}

test("Battle Factory: as faixas, os IVs e a recompensa por trocar muito são as do jogo", () => {
  assert.deepEqual([0, 14, 15, 21, 22, 29, 36, 43, 99].map(rentalRank), [0, 0, 1, 1, 2, 3, 4, 5, 5]);
  assert.deepEqual([factoryIv(0, false), factoryIv(0, true), factoryIv(5, true), factoryIv(8, false), factoryIv(8, true), factoryIv(20, false)], [3, 6, 31, undefined, 0, 31]);
  assert.deepEqual([factoryAi(0, false), factoryAi(14, false).length, factoryAi(28, false).length, factoryAi(0, true).length], [[], 1, 3, 3]);
  for (let seed = 1; seed < 80; seed++) {
    const rng = lcgRng(seed);
    const ids = initialRentals(rng, 0, 0, 22);
    assert.ok(ids.slice(0, 2).every((id) => id >= 162 && id <= 266) && ids.slice(2).every((id) => id >= 110 && id <= 199), "os dois primeiros são da faixa seguinte");
    const items = ids.map((id) => mons[id]!.item).filter(Boolean);
    assert.equal(new Set(items).size, items.length);
    assert.ok(new Set(ids.map((id) => mons[id]!.species)).size >= 5, "no máximo uma espécie repetida");
    const rentals = rentalsFor(rng, ids, 0, 22);
    assert.deepEqual(rentals.map(({ ivs }) => ivs[0]), [6, 6, 3, 3, 3, 3]);
    assert.ok(rentals.every(({ id, personality }) => personality % 25 === mons[id]!.nature));
    const foes = opponentMons(rng, 0, 0, rentals);
    assert.ok(foes.every((id) => !ids.some((other) => mons[other]!.species === mons[id]!.species)));
  }
});

test("Battle Factory: o tipo mais comum e o estilo de batalha que o atendente conta", () => {
  const types: Record<number, string[]> = { [mons[110]!.species]: ["poison"], [mons[199]!.species]: ["normal"] };
  const typesOf = (species: number) => types[species] ?? ["water", "ground"];
  assert.equal(commonType([110, 110, 199], typesOf), 3);
  assert.equal(commonType([110, 199], typesOf), 18, "empate: nenhum favorito");
  assert.equal(commonType([199, 199, 199], typesOf), 0);
  const withMoves = (moves: string[]) => mons.findIndex((mon) => moves.every((move) => mon.moves.includes(move)));
  const setup = withMoves(["acid-armor", "minimize"]);
  assert.equal(battleStyle([setup, setup]), 1, "preparação total");
  assert.equal(battleStyle([]), 0);
});

test("Battle Factory: alugar três, trocar com o adversário vencido, sete vitórias e os Battle Points", async () => {
  const player = host();
  await start(player);
  const frontier = frontierState(player.state);
  assert.equal(player.state.map, PRE_BATTLE);
  assert.match(texts(player), /investigação/);
  paused(player, "rent");
  assert.equal(frontier.rentals!.length, 6);
  const offered = frontier.rentals!.map(({ id }) => id);
  const view = await frontierScreen.view(sessionOf(player), pauseOf(player) as never);
  assert.ok(view.image!.png.length > 1000 && view.rows.length === 2);
  await act(player, ["page", "moves"]);
  assert.match((await frontierScreen.view(sessionOf(player), pauseOf(player) as never)).text!, /Resumo/);
  await act(player, ["back"]);
  await rent(player, [4, 0, 2]);
  assert.deepEqual(frontier.team!.map((mon) => mon.species), [4, 0, 2].map((position) => mons[offered[position]!]!.species));
  assert.ok(frontier.team!.every((mon) => mon.level === 50 && mon.friendship === 0 && mon.otId === 0x12345678));
  assert.equal(player.state.map, "MAP_BATTLE_FRONTIER_BATTLE_FACTORY_BATTLE_ROOM");

  const met = new Set<number>();
  for (let battle = 0; battle < 7; battle++) {
    const current = foe(player);
    assert.deepEqual([current.facility, current.level, current.foes[0]!.party.length, current.aiFlags], ["factory", 50, 3, []]);
    assert.ok(current.foes[0]!.party.every((mon) => mon.ivs[0] === (battle === 6 ? 6 : 3)));
    met.add(frontier.opponent);
    const beaten = current.foes[0]!.party;
    await finish(player, 1);
    if (battle === 6) break;
    assert.equal(player.state.map, PRE_BATTLE);
    assert.equal(winStreak(player.state), battle + 1);
    await choose(player, "Continuar");
    await choose(player, battle === 0 ? "Sim" : "Não");
    if (battle) continue;
    paused(player, "swap");
    await act(player, ["sel"], ["1"]);
    await act(player, ["give"]);
    await act(player, ["sel"], ["2"]);
    assert.ok((await frontierScreen.view(sessionOf(player), pauseOf(player) as never)).image);
    await act(player, ["take"]);
    assert.equal(frontier.team![1]!.species, beaten[2]!.species);
    assert.equal(frontier.team![1]!.personality, beaten[2]!.personality);
  }
  assert.equal(met.size, 7);
  assert.equal(player.state.map, FACTORY);
  assert.equal(frontier.points, frontierData().battlePoints[0]![4]![0]);
  assert.equal(frontier.records["factory-0-0"], 7);
  assert.equal(frontier.swaps!["factory-0-0"], 2, "o aluguel e uma troca");
  assert.equal(frontier.recordSwaps!["factory-0-0"], 2);
  assert.match(resultsText("Ash", frontier, 4, 0), /aluguéis e trocas: \*\*2\*\*/);
  assert.equal(frontier.team, undefined);
});

test("Battle Factory: não aluga nem recebe uma espécie que já está na equipe, e desistir da troca não conta", async () => {
  const player = host();
  await start(player);
  const frontier = frontierState(player.state);
  frontier.rentals![1] = { ...frontier.rentals![0]! };
  await act(player, ["sel"], ["0"]);
  await act(player, ["rent"]);
  await act(player, ["sel"], ["1"]);
  await act(player, ["rent"]);
  assert.deepEqual([paused(player, "rent").chosen, paused(player, "rent").same], [[0], true]);
  await rent(player, [2, 3]);
  await finish(player, 1);
  await choose(player, "Continuar");
  await choose(player, "Sim");
  frontier.rentals![3] = { ...frontier.rentals![0]! };
  await act(player, ["sel"], ["1"]);
  await act(player, ["give"]);
  await act(player, ["sel"], ["0"]);
  await act(player, ["take"]);
  assert.equal(paused(player, "swap").same ?? false, false);
  await act(player, ["quit"]);
  await act(player, ["leave"]);
  foe(player);
  await finish(player, 1);
  assert.equal(frontier.swaps!["factory-0-0"], 1);
});

test("Battle Factory em dupla no Nível Livre: nível 100, e descansar devolve os alugados", async () => {
  const player = host();
  await start(player, DOUBLES, "Nível Livre");
  await rent(player);
  const frontier = frontierState(player.state);
  assert.deepEqual([foe(player).double, foe(player).level, frontier.team![0]!.level], [true, 100, 100]);
  await finish(player, 1);
  const team = frontier.team!.map((mon) => mon.personality);
  await choose(player, "Descansar");
  await choose(player, "Sim");
  assert.deepEqual([pauseOf(player), player.state.map, frontier.team], [{ kind: "frontier", screen: "rest" }, FACTORY, undefined]);
  await resumeScript(player);
  assert.equal(player.state.map, PRE_BATTLE);
  assert.deepEqual(frontier.team!.map((mon) => mon.personality), team);
  await choose(player, "Continuar");
  await choose(player, "Não");
  await finish(player, 2);
  assert.equal(player.state.map, FACTORY);
  assert.deepEqual(frontier.active, []);
});

test("Battle Factory: na 21ª batalha vem o Noland, com uma equipe sorteada na hora", async () => {
  const player = host();
  const frontier = frontierState(player.state);
  frontier.streaks["factory-0-0"] = 14;
  frontier.active = ["factory-0-0"];
  await start(player);
  await rent(player);
  for (let battle = 0; battle < 6; battle++) {
    assert.deepEqual(foe(player).aiFlags, ["AI_SCRIPT_CHECK_BAD_MOVE"]);
    await finish(player, 1);
    if (battle === 5) break;
    await choose(player, "Continuar");
    await choose(player, "Não");
  }
  assert.equal(brainStatus(player.state), 1);
  await choose(player, "Continuar");
  await choose(player, "Não");
  const noland = foe(player);
  assert.equal(noland.foes[0]!.brain, "TRAINER_NOLAND");
  assert.equal(noland.aiFlags!.length, 3);
  assert.ok(noland.foes[0]!.party.length === 3 && noland.foes[0]!.party.every((mon) => mon.ivs[0] === 15), "os IVs de dois desafios à frente");
  await finish(player, 1);
  assert.equal(symbolCount(player.state), 1);
  assert.equal(frontier.records["factory-0-0"], 21);
  assert.equal(player.state.map, FACTORY);
});
