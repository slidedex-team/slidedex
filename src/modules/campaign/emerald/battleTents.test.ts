import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../../core/container.js";
import { EmojiRegistry } from "../../emojis/EmojiRegistry.js";
import { SpriteRepository } from "../../sprites/SpriteRepository.js";
import { mapEntry, resumeScript } from "../engine.js";
import { answerScript, startScript, type ScriptHost } from "../script.js";
import "../service.js";
import type { Session } from "../service.js";
import { frontierState } from "./frontier.js";
import { frontierData, frontierSpeech, type TentData } from "./frontierData.js";
import { choose, data, enterLobby, finish, foe, host, mon, pauseOf, texts } from "./frontierKit.js";
import { frontierScreen } from "./frontierScreens.js";

const { tents, monSets } = frontierData();
const sprites = await SpriteRepository.load();

const sessionOf = (player: ScriptHost): Session =>
  ({
    host: player,
    state: player.state,
    userId: "u1",
    playerName: "Ash",
    trainer: { gender: "male" },
    container: { gameData: data, emojis: new EmojiRegistry(), game: { otId: () => 0x12345678 }, sprites, text: { genus: () => "Pokémon Lama" } as unknown as Container["text"] },
  }) as unknown as Session;

const act = (player: ScriptHost, args: string[], values: string[] = []) => frontierScreen.act(sessionOf(player), pauseOf(player) as never, args, values);
const view = (player: ScriptHost) => frontierScreen.view(sessionOf(player), pauseOf(player) as never);

const map = (town: string, room: string) => "MAP_" + town + "_BATTLE_TENT_" + room;
const SLATEPORT = "SLATEPORT_CITY";
const VERDANTURF = "VERDANTURF_TOWN";
const FALLARBOR = "FALLARBOR_TOWN";
const ATTENDANTS: Record<string, string> = { [SLATEPORT]: "SlateportCity", [VERDANTURF]: "VerdanturfTown", [FALLARBOR]: "FallarborTown" };
const attend = (player: ScriptHost, town: string) => startScript(player, ATTENDANTS[town] + "_BattleTentLobby_EventScript_Attendant", mapEntry);

async function start(player: ScriptHost, town: string): Promise<void> {
  await enterLobby(player, map(town, "LOBBY"));
  await attend(player, town);
  await choose(player, "Desafiar");
  if (town !== SLATEPORT) {
    const pause = pauseOf(player);
    assert.ok(pause?.kind === "party" && pause.frontier?.size === 3 && pause.frontier.lvl !== 0, "a escolha dos três, sem limite de nível: " + JSON.stringify(pause));
    player.state.strVars.SLIDEDEX_HALF_PARTY = "1,2,3";
    await answerScript(player, 1, mapEntry);
  }
  await choose(player, "Sim");
  await choose(player, "Sim");
}

async function rent(player: ScriptHost, positions = [0, 1, 2]): Promise<void> {
  for (const position of positions) {
    await act(player, ["sel"], [String(position)]);
    await act(player, ["rent"]);
  }
  await act(player, ["yes"]);
}

const speciesOf = (tent: TentData, trainer: number) => new Set(monSets[tent.trainers[trainer]!.set]!.map((id) => tent.mons[id]!.species));

test("Battle Tents: as tabelas das três tendas estão completas", () => {
  assert.deepEqual(Object.values(tents).map(({ mons, trainers }) => [mons.length, trainers.length]), [[70, 30], [45, 30], [45, 30]]);
  for (const { mons, trainers } of Object.values(tents)) {
    assert.ok(trainers.every((trainer) => monSets[trainer.set]!.every((id) => mons[id])));
    assert.ok(trainers.every((trainer) => trainer.speech.every((line) => frontierSpeech(line) !== "")));
  }
});

test("Battle Tent de Slateport: alugar três no nível 30, trocar, vencer três e receber o Full Heal", async () => {
  const player = host();
  await start(player, SLATEPORT);
  const frontier = frontierState(player.state);
  const { mons } = tents.slateport;
  assert.equal(player.state.map, map(SLATEPORT, "CORRIDOR"));
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "rent", cursor: 0, chosen: [] });
  const offered = frontier.rentals!.map(({ id }) => id);
  assert.equal(offered.length, 6);
  assert.ok((await view(player)).image!.png.length > 1000);
  await rent(player, [5, 1, 3]);
  assert.deepEqual(frontier.team!.map((owned) => [owned.species, owned.level, owned.heldItem, Math.max(...Object.values(owned.ivs))]), [5, 1, 3].map((position) => [mons[offered[position]!]!.species, 30, mons[offered[position]!]!.item, 0]));
  assert.equal(player.state.map, map(SLATEPORT, "BATTLE_ROOM"));

  const met = new Set<number>();
  for (let battle = 0; battle < 3; battle++) {
    const current = foe(player);
    const trainer = tents.slateport.trainers[frontier.opponent]!;
    assert.deepEqual([current.facility, current.level, current.aiFlags, current.foes[0]!.name], ["factory", 30, [], trainer.name]);
    assert.ok(texts(player).includes(frontierSpeech(trainer.speech[0])), "a fala de entrada");
    assert.deepEqual([current.playerWon, current.playerLost], [[frontierSpeech(trainer.speech[2])], [frontierSpeech(trainer.speech[1])]]);
    const { party } = current.foes[0]!;
    assert.ok(party.length === 3 && party.every((entry) => entry.ivs.every((iv) => iv === 0) && speciesOf(tents.slateport, frontier.opponent).has(entry.species)));
    assert.ok(party.every((entry) => !frontier.rentals!.slice(0, 3).some(({ id }) => mons[id]!.species === entry.species)), "nunca o que o jogador alugou");
    met.add(frontier.opponent);
    await finish(player, 1);
    if (battle === 2) break;
    assert.equal(player.state.map, map(SLATEPORT, "CORRIDOR"));
    await choose(player, "Continuar");
    await choose(player, battle ? "Não" : "Sim");
    if (battle) continue;
    await act(player, ["sel"], ["0"]);
    await act(player, ["give"]);
    await act(player, ["sel"], ["2"]);
    assert.ok((await view(player)).image);
    await act(player, ["take"]);
    assert.deepEqual([frontier.team![0]!.species, frontier.team![0]!.level], [party[2]!.species, 30]);
  }
  assert.equal(met.size, 3, "sem repetir adversário");
  assert.equal(player.state.map, map(SLATEPORT, "LOBBY"));
  assert.match(texts(player), /ITEM_FULL_HEAL/);
  assert.deepEqual([frontier.tentPrizes, frontier.lvl, frontier.status, frontier.team, frontier.points], [{}, 0, 0, undefined, 0]);
  assert.deepEqual([frontier.streaks, frontier.records], [{}, {}], "as tendas não contam sequência");
});

test("Battle Tent de Slateport: descansar no corredor devolve os mesmos alugados", async () => {
  const player = host();
  await start(player, SLATEPORT);
  await rent(player);
  await finish(player, 1);
  const frontier = frontierState(player.state);
  const team = frontier.team!.map(({ species, personality }) => [species, personality]);
  await choose(player, "Descansar");
  await choose(player, "Sim");
  assert.deepEqual([pauseOf(player), player.state.map, frontier.team], [{ kind: "frontier", screen: "rest" }, map(SLATEPORT, "LOBBY"), undefined]);
  await resumeScript(player);
  assert.equal(player.state.map, map(SLATEPORT, "CORRIDOR"));
  assert.deepEqual(frontier.team!.map(({ species, personality }) => [species, personality]), team);
  await choose(player, "Continuar");
  await choose(player, "Não");
  assert.equal(foe(player).level, 30);
  await finish(player, 2);
  assert.equal(player.state.map, map(SLATEPORT, "LOBBY"));
  assert.deepEqual([frontier.status, frontier.lvl, frontier.tentPrizes], [0, 0, {}]);
});

test("Battle Tents: o prêmio que não cabe na mochila fica com a atendente", async () => {
  const player = host();
  let room = false;
  const given: string[] = [];
  player.addItem = async (item) => room && given.push(item) > 0;
  await start(player, SLATEPORT);
  await rent(player);
  for (let battle = 0; battle < 3; battle++) {
    await finish(player, 1);
    if (battle === 2) break;
    await choose(player, "Continuar");
    await choose(player, "Não");
  }
  const frontier = frontierState(player.state);
  assert.deepEqual(frontier.tentPrizes, { slateport: "ITEM_FULL_HEAL" });
  await attend(player, SLATEPORT);
  assert.deepEqual([frontier.tentPrizes, pauseOf(player)], [{ slateport: "ITEM_FULL_HEAL" }, undefined]);
  room = true;
  await attend(player, SLATEPORT);
  assert.deepEqual([given, frontier.tentPrizes], [["ITEM_FULL_HEAL"], {}]);
  await attend(player, SLATEPORT);
  assert.equal(pauseOf(player)?.kind, "choice", "sem prêmio guardado, ela oferece o desafio de novo");
});

for (const [town, name, facility, prize] of [[VERDANTURF, "verdanturf", "palace", "ITEM_NEST_BALL"], [FALLARBOR, "fallarbor", "arena", "ITEM_HYPER_POTION"]] as const)
  test("Battle Tent de " + name + ": as regras do prédio, o nível da equipe, a pausa e o prêmio", async () => {
    const player = host();
    await start(player, town);
    const frontier = frontierState(player.state);
    const met = new Set<number>();
    for (let battle = 0; battle < 3; battle++) {
      assert.equal(player.state.map, map(town, "BATTLE_ROOM"));
      const current = foe(player);
      const trainer = tents[name].trainers[frontier.opponent]!;
      assert.deepEqual([current.facility, current.level, current.aiFlags, current.foes[0]!.name], [facility, 50, undefined, trainer.name], "o nível mais alto dos três escolhidos");
      assert.ok(texts(player).includes(frontierSpeech(trainer.speech[0])));
      const { party } = current.foes[0]!;
      assert.ok(party.length === 3 && new Set(party.map((entry) => entry.species)).size === 3);
      assert.ok(party.every((entry) => entry.ivs[0] === 0 && speciesOf(tents[name], frontier.opponent).has(entry.species)));
      met.add(frontier.opponent);
      await finish(player, 1);
      if (battle === 0) {
        await choose(player, "Descansar");
        await choose(player, "Sim");
        assert.deepEqual([pauseOf(player), player.state.map], [{ kind: "frontier", screen: "rest" }, map(town, "LOBBY")]);
        await resumeScript(player);
        assert.deepEqual([player.state.map, frontier.battle, frontier.team!.length], [map(town, "BATTLE_ROOM"), 1, 3]);
      }
      if (battle < 2) await choose(player, "Continuar");
    }
    assert.equal(met.size, 3);
    assert.equal(player.state.map, map(town, "LOBBY"));
    assert.ok(texts(player).includes(prize));
    assert.deepEqual([frontier.tentPrizes, frontier.lvl, frontier.status, frontier.team], [{}, 0, 0, undefined]);
  });

test("Battle Tent de Fallarbor: perder encerra o desafio sem prêmio, e o árbitro diz quem venceu; o nível mínimo é 30", async () => {
  const player = host([mon(263, 8), mon(261, 9), mon(265, 7)]);
  await start(player, FALLARBOR);
  assert.equal(foe(player).level, 30);
  const { name } = foe(player).foes[0]!;
  await finish(player, 2);
  assert.ok(texts(player).includes(name));
  assert.equal(player.state.map, map(FALLARBOR, "LOBBY"));
  assert.deepEqual([frontierState(player.state).tentPrizes, frontierState(player.state).status], [{}, 0]);
});

test("Battle Tent de Verdanturf: sem três Pokémon que possam entrar, a atendente recusa", async () => {
  const player = host([mon(263, 8), mon(261, 9)]);
  await enterLobby(player, map(VERDANTURF, "LOBBY"));
  await attend(player, VERDANTURF);
  await choose(player, "Desafiar");
  assert.equal(pauseOf(player), undefined);
  assert.equal(frontierState(player.state).status, 0);
});
