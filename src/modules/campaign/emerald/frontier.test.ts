import assert from "node:assert/strict";
import { test } from "node:test";
import { lcgRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { answerScript, startScript, type ScriptHost } from "../script.js";
import { newGame } from "../state.js";
import { loadWorld } from "../world.js";
import { brainStatus, entryProblem, frontierState, symbolCount, winStreak } from "./frontier.js";
import { frontierData } from "./frontierData.js";
import { fillTrainerParty, scaledTrainerId, spreadEvs, trainerIvs } from "./frontierParty.js";

const world = loadWorld("hoenn");
const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_LOBBY";
const ATTENDANT = "BattleFrontier_BattleTowerLobby_EventScript_SinglesAttendant";

const mon = (species: number, level: number, heldItem: string | null = null) => ({ species, level, heldItem, hp: 1, status: null, moves: [{ move: "tackle", pp: 1, ppUps: 0 }] }) as unknown as PokemonInstance;

function host(party = [mon(254, 50, "leftovers"), mon(257, 48), mon(260, 47), mon(150, 40)]): ScriptHost & { heals: number } {
  const player = {
    heals: 0,
    world,
    state: { ...newGame(), region: "hoenn" as const },
    playerName: "Ash",
    rivalName: "May",
    female: false,
    rng: lcgRng(0x1234),
    itemName: (constant: string) => constant,
    speciesDex: () => undefined,
    speciesName: (dex: number) => (dex === 150 ? "Mewtwo" : "#" + dex),
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => party.map((data, index) => ({ id: index + 1, dex: data.species, level: data.level, fainted: false, heldItem: data.heldItem })),
    partyPokemon: async () => party.map((data, index) => ({ id: index + 1, data })),
    healedPokemon: (data: PokemonInstance) => ({ ...data, hp: null, status: null }),
    caughtSpecies: async () => new Set([150]),
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {
      player.heals++;
    },
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
  return player as unknown as ScriptHost & { heals: number };
}

const texts = (player: ScriptHost) => player.state.frames.map((frame) => frame.text ?? "").join("\n");
const pauseOf = (player: ScriptHost) => player.state.script?.pause;

/** Responde a opção pelo nome; falha se ela não está no menu. */
async function choose(player: ScriptHost, option: string): Promise<void> {
  const pause = pauseOf(player);
  const options = pause?.kind === "choice" ? pause.options : pause?.kind === "yesno" ? (pause.multichoice ? ["Sim", "Não"] : ["Não", "Sim"]) : [];
  assert.ok(options.includes(option), option + " em " + JSON.stringify(pause));
  await answerScript(player, options.indexOf(option), mapEntry);
  await settle(player);
}

async function enterLobby(player: ScriptHost, lobby = LOBBY): Promise<void> {
  await mapEntry.enterMap(player, lobby, 6, 6, "up");
  await settle(player);
  player.state.frames = [];
}

/** Da atendente até a sala de batalha. */
async function startChallenge(player: ScriptHost, level = "Nível 50", lobby = LOBBY, attendant = ATTENDANT): Promise<void> {
  await enterLobby(player, lobby);
  await startScript(player, attendant, mapEntry);
  await choose(player, "Desafiar");
  await choose(player, level);
  const pause = pauseOf(player);
  assert.deepEqual(pause, { kind: "party", purpose: "half", frontier: { size: 3, lvl: level === "Nível 50" ? 0 : 1 } });
  player.state.strVars.SLIDEDEX_HALF_PARTY = "1,2,3";
  await answerScript(player, 1, mapEntry);
  await choose(player, "Sim");
  await choose(player, "Sim");
}

const foe = (player: ScriptHost) => {
  const pause = pauseOf(player);
  assert.ok(pause?.kind === "battle" && pause.frontier, "esperava a batalha: " + JSON.stringify(pause) + " em " + player.state.map);
  return pause.frontier;
};

async function finish(player: ScriptHost, outcome: number): Promise<void> {
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = outcome;
  await resumeScript(player);
}

test("Battle Frontier: as faixas dos treinadores, os IVs fixos e os EVs do jogo", () => {
  const rng = lcgRng(7);
  for (let i = 0; i < 200; i++) {
    const easy = scaledTrainerId(rng, 0, 0);
    assert.ok(easy >= 0 && easy <= 99);
    const last = scaledTrainerId(rng, 0, 6);
    assert.ok(last >= 100 && last <= 119, "a sétima batalha é da faixa difícil");
    const late = scaledTrainerId(rng, 30, 6);
    assert.ok(late >= 200 && late <= 299);
  }
  assert.deepEqual([0, 99, 100, 119, 120, 159, 199, 219, 220, 299].map(trainerIvs), [3, 3, 6, 6, 9, 12, 18, 21, 31, 31]);
  assert.deepEqual(spreadEvs(0b10001), [255, 0, 0, 0, 255, 0]);
  assert.deepEqual(spreadEvs(0b1), [254, 0, 0, 0, 0, 0], "510 não cabe em um byte");
});

test("Battle Frontier: a equipe sorteada sai do conjunto do treinador, sem repetir espécie nem item e com a natureza certa", () => {
  const { mons, monSets, trainers } = frontierData();
  for (let trainerId = 0; trainerId < 300; trainerId += 7) {
    const party = fillTrainerParty(lcgRng(trainerId + 1), { trainerId, count: 3, level: 50 });
    const set = monSets[trainers[trainerId]!.set]!.map((id) => ({ id, ...mons[id]! }));
    assert.equal(new Set(party.map((member) => member.species)).size, 3);
    const items = party.map((member) => member.heldItem).filter(Boolean);
    assert.equal(new Set(items).size, items.length);
    for (const member of party) {
      const source = set.find((entry) => entry.species === member.species && entry.item === member.heldItem && entry.nature === member.personality % 25 && entry.moves.join() === member.moves.join());
      assert.ok(source && source.id <= 849, "treinador " + trainerId);
    }
  }
});

test("Battle Tower: a equipe repetida, com item repetido ou com espécie proibida não entra", async () => {
  assert.match(entryProblem([mon(1, 5), mon(1, 5), mon(2, 5)], 3)!, /iguais/);
  assert.match(entryProblem([mon(1, 5, "leftovers"), mon(3, 5, "leftovers"), mon(2, 5)], 3)!, /itens/);
  assert.equal(entryProblem([mon(1, 5), mon(3, 5), mon(2, 5)], 3), undefined);

  const player = host([mon(254, 50), mon(254, 50), mon(150, 50), mon(257, 51)]);
  await enterLobby(player);
  await startScript(player, ATTENDANT, mapEntry);
  await choose(player, "Desafiar");
  player.state.frames = [];
  await choose(player, "Nível 50");
  assert.equal(player.state.script, undefined);
  assert.match(texts(player), /Ovos e Mewtwo não podem participar/);
});

test("Battle Tower simples: da atendente à sala, sete vitórias, os Battle Points e a equipe de verdade intacta", async () => {
  const player = host();
  await startChallenge(player);
  const frontier = frontierState(player.state);
  assert.equal(player.state.map, "MAP_BATTLE_FRONTIER_BATTLE_TOWER_BATTLE_ROOM");
  assert.equal(frontier.status, 1);
  const met = new Set<number>();
  for (let battle = 0; battle < 7; battle++) {
    const current = foe(player);
    assert.equal(current.facility, "tower");
    assert.equal(current.level, 50);
    assert.equal(current.foes[0]!.party.length, 3);
    met.add(frontier.opponent);
    assert.equal(frontier.team!.length, 3);
    // a batalha gastou o item e feriu a cópia
    frontier.team![0]!.heldItem = null;
    frontier.team![0]!.hp = 1;
    player.state.frames = [];
    await finish(player, 1);
    if (battle === 6) break;
    assert.equal(frontier.team![0]!.heldItem, "leftovers", "frontier_restorehelditems");
    assert.equal(frontier.team![0]!.hp, null, "HealPlayerParty cura a cópia");
    assert.equal(winStreak(player.state), battle + 1);
    const menu = pauseOf(player);
    assert.deepEqual(menu?.kind === "choice" && menu.options, ["Continuar", "Descansar", "Desistir"]);
    await choose(player, "Continuar");
  }
  assert.equal(met.size, 7, "ninguém se repete no desafio");
  assert.equal(player.state.map, LOBBY);
  assert.equal(player.state.script, undefined);
  assert.match(texts(player), /1 Battle/);
  assert.equal(frontier.points, frontierData().battlePoints[0]![0]![0]);
  assert.equal(frontier.team, undefined, "LoadPlayerParty");
  assert.equal(player.heals, 1, "só a cura do fim chega à equipe de verdade");
  assert.equal(frontier.records["tower-0-0"], 7);
  assert.deepEqual(frontier.active, ["tower-0-0"], "a sequência continua no próximo desafio");
  assert.equal(frontier.status, 0);
});

test("Battle Tower em dupla: quatro Pokémon de cada lado, com a sequência separada", async () => {
  const player = host([mon(254, 50), mon(257, 48), mon(260, 47), mon(143, 40)]);
  await enterLobby(player);
  await startScript(player, "BattleFrontier_BattleTowerLobby_EventScript_DoublesAttendant", mapEntry);
  await choose(player, "Desafiar");
  await choose(player, "Nível 50");
  assert.deepEqual(pauseOf(player), { kind: "party", purpose: "half", frontier: { size: 4, lvl: 0 } });
  player.state.strVars.SLIDEDEX_HALF_PARTY = "1,2,3,4";
  await answerScript(player, 1, mapEntry);
  await choose(player, "Sim");
  await choose(player, "Sim");
  const battle = foe(player);
  assert.equal(battle.double, true);
  assert.equal(battle.foes[0]!.party.length, 4);
  await finish(player, 1);
  assert.equal(frontierState(player.state).streaks["tower-1-0"], 1);
  assert.equal(frontierState(player.state).streaks["tower-0-0"], undefined);
});

test("Battle Tower: perder zera a sequência no próximo desafio, e o recorde fica", async () => {
  const player = host();
  await startChallenge(player);
  await finish(player, 1);
  await choose(player, "Continuar");
  await finish(player, 2);
  const frontier = frontierState(player.state);
  assert.equal(player.state.map, LOBBY);
  assert.deepEqual(frontier.active, []);
  assert.equal(frontier.records["tower-0-0"], 1);
  assert.equal(frontier.points, 0);
  await startChallenge(player);
  assert.equal(winStreak(player.state), 0);
});

test("Battle Tower: descansar salva o desafio, e continuar volta à batalha certa", async () => {
  const player = host();
  await startChallenge(player, "Nível Livre");
  assert.equal(foe(player).level, 60, "no Nível Livre, no mínimo 60");
  await finish(player, 1);
  await choose(player, "Descansar");
  await choose(player, "Sim");
  assert.deepEqual(pauseOf(player), { kind: "frontier", screen: "rest" });
  assert.equal(player.state.map, LOBBY);
  await resumeScript(player);
  assert.equal(player.state.map, "MAP_BATTLE_FRONTIER_BATTLE_TOWER_BATTLE_ROOM");
  const frontier = frontierState(player.state);
  assert.equal(frontier.battle, 1);
  assert.equal(frontier.team!.length, 3);
  await choose(player, "Continuar");
  foe(player);
});

test("Battle Tower: na 35ª batalha vem a Anabel, com a equipe de prata e o símbolo", async () => {
  const player = host();
  const frontier = frontierState(player.state);
  frontier.streaks["tower-0-0"] = 28;
  frontier.active = ["tower-0-0"];
  await startChallenge(player);
  for (let battle = 0; battle < 6; battle++) {
    await finish(player, 1);
    if (battle < 5) await choose(player, "Continuar");
  }
  assert.equal(winStreak(player.state), 34);
  assert.equal(brainStatus(player.state), 1);
  await choose(player, "Continuar");
  const anabel = foe(player);
  assert.equal(anabel.foes[0]!.brain, "TRAINER_ANABEL");
  assert.deepEqual(anabel.foes[0]!.party.map((member) => member.species), frontierData().brains[0]!.mons[0].map((member) => member.species));
  assert.equal(anabel.playerWon[0], world.texts.gText_AnabelDefeatSilver);
  await finish(player, 1);
  assert.equal(symbolCount(player.state), 1);
  assert.equal(frontier.points, frontierData().battlePoints[4]![0]![0]! + 10);
  assert.equal(player.state.map, LOBBY);
});

const PALACE = "MAP_BATTLE_FRONTIER_BATTLE_PALACE_LOBBY";
const PALACE_SINGLES = "BattleFrontier_BattlePalaceLobby_EventScript_SinglesAttendant";

test("Battle Palace: da atendente à sala, sete vitórias e os Battle Points do prédio", async () => {
  const player = host();
  await startChallenge(player, "Nível 50", PALACE, PALACE_SINGLES);
  const frontier = frontierState(player.state);
  assert.equal(player.state.map, "MAP_BATTLE_FRONTIER_BATTLE_PALACE_BATTLE_ROOM");
  assert.match(texts(player), /natureza|coração|Pokémon/i, "a fala do corredor");
  for (let battle = 0; battle < 7; battle++) {
    const current = foe(player);
    assert.equal(current.facility, "palace");
    assert.equal(current.foes[0]!.party.length, 3);
    await finish(player, 1);
    if (battle < 6) await choose(player, "Continuar");
  }
  assert.equal(player.state.map, PALACE);
  assert.equal(player.state.script, undefined);
  assert.equal(frontier.points, frontierData().battlePoints[0]![2]![0]);
  assert.equal(frontier.records["palace-0-0"], 7);
  assert.equal(frontier.team, undefined);
  assert.equal(frontier.status, 0);
});

test("Battle Palace em dupla: três Pokémon de cada lado, e perder encerra a sequência", async () => {
  const player = host();
  await startChallenge(player, "Nível Livre", PALACE, "BattleFrontier_BattlePalaceLobby_EventScript_DoublesAttendant");
  const battle = foe(player);
  assert.deepEqual([battle.facility, battle.double, battle.level, battle.foes[0]!.party.length], ["palace", true, 60, 3]);
  await finish(player, 1);
  assert.equal(frontierState(player.state).streaks["palace-1-1"], 1);
  await choose(player, "Continuar");
  await finish(player, 2);
  assert.equal(player.state.map, PALACE);
  assert.deepEqual(frontierState(player.state).active, []);
});

test("Battle Palace: descansar e continuar, e na 21ª batalha vem o Spenser com o símbolo de prata", async () => {
  const player = host();
  const frontier = frontierState(player.state);
  frontier.streaks["palace-0-0"] = 14;
  frontier.active = ["palace-0-0"];
  await startChallenge(player, "Nível 50", PALACE, PALACE_SINGLES);
  for (let battle = 0; battle < 6; battle++) {
    await finish(player, 1);
    if (battle === 2) {
      await choose(player, "Descansar");
      await choose(player, "Sim");
      assert.deepEqual([pauseOf(player), player.state.map], [{ kind: "frontier", screen: "rest" }, PALACE]);
      await resumeScript(player);
    }
    if (battle < 5) await choose(player, "Continuar");
  }
  assert.equal(brainStatus(player.state), 1);
  await choose(player, "Continuar");
  const spenser = foe(player);
  assert.equal(spenser.foes[0]!.brain, "TRAINER_SPENSER");
  assert.equal(spenser.playerWon[0], world.texts.gText_SpenserDefeatSilver);
  await finish(player, 1);
  assert.equal(symbolCount(player.state), 1);
  assert.equal(frontier.records["palace-0-0"], 21);
  assert.equal(player.state.map, PALACE);
});

const ARENA = "MAP_BATTLE_FRONTIER_BATTLE_ARENA_LOBBY";
const ARENA_ATTENDANT = "BattleFrontier_BattleArenaLobby_EventScript_Attendant";

test("Battle Arena: da atendente à sala, o árbitro anuncia cada vitória e sete dão os Battle Points do prédio", async () => {
  const player = host();
  await startChallenge(player, "Nível 50", ARENA, ARENA_ATTENDANT);
  const frontier = frontierState(player.state);
  assert.equal(player.state.map, "MAP_BATTLE_FRONTIER_BATTLE_ARENA_BATTLE_ROOM");
  for (let battle = 0; battle < 7; battle++) {
    const current = foe(player);
    assert.deepEqual([current.facility, current.double, current.foes[0]!.party.length], ["arena", undefined, 3]);
    await finish(player, 1);
    assert.match(texts(player), /A vitória é de/);
    if (battle < 6) await choose(player, "Continuar");
  }
  assert.equal(player.state.map, ARENA);
  assert.equal(player.state.script, undefined);
  assert.equal(frontier.points, frontierData().battlePoints[0]![3]![0]);
  assert.equal(frontier.records["arena-0-0"], 7);
  assert.equal(frontier.team, undefined);
});

test("Battle Arena: o empate conta como derrota, e o árbitro diz o nome de quem venceu", async () => {
  const player = host();
  await startChallenge(player, "Nível Livre", ARENA, ARENA_ATTENDANT);
  const { name } = foe(player).foes[0]!;
  await finish(player, 3);
  assert.match(texts(player), new RegExp("A vitória é de " + name));
  assert.equal(player.state.map, ARENA);
  assert.deepEqual(frontierState(player.state).active, []);
});

test("Battle Arena: na 28ª batalha vem a Greta, com o símbolo de prata", async () => {
  const player = host();
  const frontier = frontierState(player.state);
  frontier.streaks["arena-0-0"] = 21;
  frontier.active = ["arena-0-0"];
  await startChallenge(player, "Nível 50", ARENA, ARENA_ATTENDANT);
  for (let battle = 0; battle < 6; battle++) {
    await finish(player, 1);
    if (battle === 1) {
      await choose(player, "Descansar");
      await choose(player, "Sim");
      assert.deepEqual([pauseOf(player), player.state.map], [{ kind: "frontier", screen: "rest" }, ARENA]);
      await resumeScript(player);
    }
    if (battle < 5) await choose(player, "Continuar");
  }
  assert.equal(brainStatus(player.state), 1);
  await choose(player, "Continuar");
  assert.equal(foe(player).foes[0]!.brain, "TRAINER_GRETA");
  await finish(player, 1);
  assert.equal(symbolCount(player.state), 1);
  assert.equal(frontier.records["arena-0-0"], 28);
  assert.equal(player.state.map, ARENA);
});
