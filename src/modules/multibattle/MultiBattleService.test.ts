import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import {
  activeTeamBattle,
  allReady,
  battleParty,
  claimWalkover,
  controllerCard,
  createLobby,
  linkBattleHooks,
  lobbyCard,
  needsTarget,
  pickCount,
  restoreTeamBattle,
  setLobbyFormat,
  setPicks,
  startTeamBattle,
  teamAction,
  teamBattleCard,
  teamFormat,
  TURN_IDLE_MS,
  type LinkBattleResult,
} from "./MultiBattleService.js";
import { teamScene } from "./scene.js";

const data = await GameData.load();
const USERS = ["u1", "u2", "u3", "u4"];
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const teamBattles = new TeamBattleRepository(db);
  const container = {
    gameData: data,
    trainers,
    pokemon,
    bag,
    game,
    battles: new BattleRepository(db),
    teamBattles,
    emojis: new EmojiRegistry(),
    config: { discord: { prefix: "." } },
  } as unknown as Container;
  let seed = 1;
  for (const [index, userId] of USERS.entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
    for (const species of [25, 4, 7, 1]) {
      const mon = createPokemon(data, { species, level: 12 + index, versionGroup: "firered-leafgreen", otId: index + 1, shiny: false }, seededRng(seed++));
      await game.addPokemon(userId, mon, null);
    }
  }
  return { container, game, teamBattles, db };
}

/** Troca o gancho do placar por um espião durante o teste. */
function spyRecords(t: { after(fn: () => void): void }): LinkBattleResult[] {
  const calls: LinkBattleResult[] = [];
  const original = linkBattleHooks.record;
  linkBattleHooks.record = async (_container, result) => {
    calls.push(result);
  };
  t.after(() => {
    linkBattleHooks.record = original;
  });
  return calls;
}

async function startDuel(container: Container, players: [string, string], format: "single" | "double" = "single") {
  const created = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: players.map((userId) => ({ userId, name: "T" + userId })), format });
  assert.ok("row" in created, "error" in created ? created.error : "");
  let row = created.row;
  for (const userId of players) {
    const picked = await setPicks(container, row, userId, []);
    assert.ok("row" in picked);
    row = picked.row;
  }
  const started = await startTeamBattle(container, row);
  assert.ok("row" in started);
  return started;
}

/** Escolhe o golpe mais forte que dá para usar (para a batalha andar até alguém desmaiar). */
async function chooseMove(container: Container, row: Awaited<ReturnType<typeof startDuel>>["row"], userId: string) {
  const request = restoreTeamBattle(container, row).requests(userId)[0];
  assert.ok(request && request.kind === "action");
  const power = (move: string) => container.gameData.move(move)?.power ?? 0;
  const option = request.moves.filter((entry) => entry.usable).sort((a, b) => power(b.move) - power(a.move))[0]!;
  const result = await teamAction(container, row, userId, { kind: "move", moveIndex: option.moveIndex });
  assert.equal(result.notice, undefined, result.notice);
  return result;
}

test("batalha multi: sala, escolha de 3 Pokémon, turnos até o fim, equipe intacta", async () => {
  const { container, game } = await setup();
  const before = JSON.stringify((await game.party("u1")).map((owned) => owned.data));
  const created = await createLobby(container, {
    guildId: "g",
    channelId: "c",
    versionGroup: "firered-leafgreen",
    players: USERS.map((userId) => ({ userId, name: "T" + userId })),
  });
  assert.ok("row" in created);
  let row = created.row;
  assert.match(textOf(lobbyCard(container, row)), /Batalha Multi/);
  assert.equal((await activeTeamBattle(container, "u3"))?.id, row.id);
  const again = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: USERS.map((userId) => ({ userId, name: userId })) });
  assert.ok("error" in again);
  for (const userId of USERS) {
    const party = await game.party(userId);
    const picked = await setPicks(container, row, userId, party.slice(0, 3).map((owned) => owned.id));
    assert.ok("row" in picked);
    row = picked.row;
  }
  assert.ok(allReady(row));
  const started = await startTeamBattle(container, row);
  assert.ok("row" in started);
  row = started.row;
  assert.equal(row.status, "active");
  assert.match(row.log.join("\n"), /enviou/);
  const card = await teamBattleCard(container, row, started.battle);
  assert.match(textOf(card), /Esperando/);

  let finished = false;
  for (let step = 0; step < 400 && !finished; step++) {
    const engine = restoreTeamBattle(container, row);
    const request = engine.requests()[0];
    assert.ok(request, "sempre há alguém para escolher até o fim");
    const userId = request.trainer;
    const controller = await controllerCard(container, row, engine, userId, { kind: "fight" });
    assert.ok(textOf(controller).length > 0);
    let result;
    if (request.kind === "switch") result = await teamAction(container, row, userId, { kind: "switch", partyIndex: request.switchTo[0]! });
    else {
      const option = request.moves.find((entry) => entry.usable) ?? request.moves[0]!;
      const target = needsTarget(engine, userId, option.moveIndex) ? option.targets.find((entry) => entry.startsWith("foe") === request.position.startsWith("player")) : undefined;
      result = await teamAction(container, row, userId, { kind: "move", moveIndex: option.moveIndex, ...(target ? { target } : {}) });
    }
    assert.equal(result.notice, undefined, result.notice);
    row = result.row;
    finished = result.finished;
  }
  assert.ok(finished, "a batalha terminou");
  assert.equal(await container.teamBattles.get(row.id), undefined);
  const final = await teamBattleCard(container, row, restoreTeamBattle(container, row));
  assert.match(textOf(final), /venceram|empatada/);
  assert.equal(JSON.stringify((await game.party("u1")).map((owned) => owned.data)), before, "link battle não altera a equipe");
});

test("batalha multi: desistir encerra e o outro time vence", async (t) => {
  const records = spyRecords(t);
  const { container, game } = await setup();
  const created = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "emerald", players: USERS.map((userId) => ({ userId, name: "T" + userId })) });
  assert.ok("row" in created);
  let row = created.row;
  for (const userId of USERS) {
    const party = await game.party(userId);
    const picked = await setPicks(container, row, userId, party.slice(0, 3).map((owned) => owned.id));
    assert.ok("row" in picked);
    row = picked.row;
  }
  const started = await startTeamBattle(container, row);
  assert.ok("row" in started);
  const result = await teamAction(container, started.row, "u3", { kind: "forfeit" });
  assert.ok(result.finished);
  const final = await teamBattleCard(container, result.row, result.battle);
  assert.match(textOf(final), /desistiu/);
  assert.match(textOf(final), /<@u1> e <@u2> venceram a batalha/);
  assert.deepEqual(records, [{ winners: ["u1", "u2"], losers: ["u3", "u4"], draw: false, format: "multi" }]);
});

for (const format of ["single", "double"] as const) {
  test("Colosseum: batalha " + (format === "single" ? "simples" : "dupla") + " com a equipe inteira, curada, até o fim", async (t) => {
    const records = spyRecords(t);
    const { container, game } = await setup();
    const hurt = (await game.party("u1"))[0]!;
    await container.pokemon.update(hurt.id, { hp: 1 });
    const before = JSON.stringify((await game.party("u1")).map((owned) => owned.data));
    const created = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: [{ userId: "u1", name: "Ash" }, { userId: "u2", name: "Gary" }], format });
    assert.ok("row" in created);
    let row = created.row;
    assert.deepEqual(row.players.map((player) => player.side), ["player", "foe"]);
    assert.equal(teamFormat(row), format);
    assert.equal(pickCount(row), 6);
    const lobby = textOf(lobbyCard(container, row));
    assert.match(lobby, format === "single" ? /Batalha Simples/ : /Batalha Dupla/);
    assert.match(lobby, /Estou pronto/);
    assert.match(lobby, /<@u1> desafiou <@u2>/);
    for (const userId of ["u1", "u2"]) {
      const picked = await setPicks(container, row, userId, []);
      assert.ok("row" in picked);
      row = picked.row;
      assert.equal(row.players.find((player) => player.userId === userId)!.picks.length, 4);
    }
    assert.ok(allReady(row));
    const started = await startTeamBattle(container, row);
    assert.ok("row" in started);
    row = started.row;
    const view = started.battle.view();
    assert.equal(view.format, format);
    assert.equal(view.positions.player!.hp, view.positions.player!.maxHp, "entra curado (HealPlayerParty)");
    assert.equal(view.positions.player2 === null, format === "single");
    const scene = teamScene(container, row, view, {});
    assert.equal("mons" in scene, format === "double");
    let finished = false;
    for (let step = 0; step < 600 && !finished; step++) {
      const engine = restoreTeamBattle(container, row);
      const request = engine.requests()[0];
      assert.ok(request, "sempre há alguém para escolher até o fim");
      const userId = request.trainer;
      const controller = await controllerCard(container, row, engine, userId, { kind: "main" });
      assert.ok(textOf(controller).length > 0);
      let result;
      if (request.kind === "switch") result = await teamAction(container, row, userId, { kind: "switch", partyIndex: request.switchTo[0]! });
      else {
        const option = request.moves.find((entry) => entry.usable) ?? request.moves[0]!;
        const target = needsTarget(engine, userId, option.moveIndex) ? option.targets.find((entry) => entry.startsWith("foe") === request.position.startsWith("player")) : undefined;
        result = await teamAction(container, row, userId, { kind: "move", moveIndex: option.moveIndex, ...(target ? { target } : {}) });
      }
      assert.equal(result.notice, undefined, result.notice);
      row = result.row;
      finished = result.finished;
    }
    assert.ok(finished, "a batalha terminou");
    const final = await teamBattleCard(container, row, restoreTeamBattle(container, row));
    assert.match(textOf(final), /venceu a batalha|empatada/);
    const outcome = restoreTeamBattle(container, row).view().outcome!;
    const winner = outcome.type === "won" && outcome.winner === "foe" ? "u2" : "u1";
    assert.deepEqual(records, [{ winners: [winner], losers: [winner === "u1" ? "u2" : "u1"], draw: outcome.type === "draw", format }]);
    assert.equal(JSON.stringify((await game.party("u1")).map((owned) => owned.data)), before, "a equipe volta como estava");
  });
}

test("Colosseum: a dupla precisa de 2 Pokémon e ninguém entra duas vezes", async () => {
  const { container, game } = await setup();
  const party = await game.party("u2");
  for (const owned of party.slice(1)) await container.pokemon.setPartySlot(owned.id, null);
  const double = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: [{ userId: "u1", name: "A" }, { userId: "u2", name: "B" }], format: "double" });
  assert.ok("error" in double && /2 Pokémon/.test(double.error));
  const same = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: [{ userId: "u1", name: "A" }, { userId: "u1", name: "A" }], format: "single" });
  assert.ok("error" in same);
  const single = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: [{ userId: "u1", name: "A" }, { userId: "u2", name: "B" }], format: "single" });
  assert.ok("row" in single);
});

test("Colosseum: na sala só quem desafiou troca simples/dupla, e quem estava pronto confirma de novo", async () => {
  const { container, game } = await setup();
  const created = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: [{ userId: "u1", name: "A" }, { userId: "u2", name: "B" }], format: "single" });
  assert.ok("row" in created);
  let row = created.row;
  const lobby = textOf(lobbyCard(container, row));
  assert.match(lobby, /mb:[0-9a-f]+:format/);
  assert.match(lobby, /<@u1> escolhe o formato/);
  const denied = await setLobbyFormat(container, row, "u2", "double");
  assert.ok("error" in denied && /Só quem fez o desafio/.test(denied.error));
  const ready = await setPicks(container, row, "u2", []);
  assert.ok("row" in ready);
  row = ready.row;
  const changed = await setLobbyFormat(container, row, "u1", "double");
  assert.ok("row" in changed);
  row = changed.row;
  assert.equal(teamFormat(row), "double");
  assert.ok(row.players.every((player) => player.picks.length === 0), "quem estava pronto volta a não confirmado");
  assert.equal(teamFormat((await container.teamBattles.get(row.id))!), "double");
  assert.match(textOf(lobbyCard(container, row)), /### ⚔️ Batalha Dupla/);
  const back = await setLobbyFormat(container, row, "u1", "single");
  assert.ok("row" in back);
  row = back.row;
  for (const owned of (await game.party("u2")).slice(1)) await container.pokemon.setPartySlot(owned.id, null);
  const tooFew = await setLobbyFormat(container, row, "u1", "double");
  assert.ok("error" in tooFew && /<@u2> precisa de pelo menos 2 Pokémon para a Batalha Dupla/.test(tooFew.error));
  assert.equal(teamFormat((await container.teamBattles.get(row.id))!), "single");

  const other = await setup();
  const multi = await createLobby(other.container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: USERS.map((userId) => ({ userId, name: userId })) });
  assert.ok("row" in multi);
  assert.doesNotMatch(textOf(lobbyCard(other.container, multi.row)), /:format/);
  assert.ok("error" in (await setLobbyFormat(other.container, multi.row, "u1", "single")));
});

test("Colosseum: W.O. só para quem já jogou, com o outro parado há 3 min, e sobrevive a um reinício", async (t) => {
  const records = spyRecords(t);
  const { container } = await setup();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  let { row } = await startDuel(container, ["u1", "u2"]);
  assert.match(textOf(await teamBattleCard(container, row, restoreTeamBattle(container, row))), /Cobrar W\.O\./);
  const early = await claimWalkover(container, row, "u1");
  assert.ok(!early.changed && /escolha primeiro/i.test(early.notice!), early.notice);
  // u1 joga 2 min depois: o relógio de u2 continua contando do começo do turno
  t.mock.timers.tick(2 * 60_000);
  row = (await chooseMove(container, row, "u1")).row;
  t.mock.timers.tick(30_000);
  const wait = await claimWalkover(container, row, "u1");
  assert.equal(wait.changed, false);
  assert.match(wait.notice!, /<@u2> ainda tem 30 s para escolher/);
  const stalled = await claimWalkover(container, row, "u2");
  assert.ok(!stalled.changed && /escolha primeiro/i.test(stalled.notice!));
  t.mock.timers.tick(TURN_IDLE_MS - 2.5 * 60_000);
  // como depois de um reinício: só o que está no banco
  const stored = (await container.teamBattles.get(row.id))!;
  const claimed = await claimWalkover(container, stored, "u1");
  assert.ok(claimed.changed && claimed.finished, claimed.notice);
  assert.equal(await container.teamBattles.get(row.id), undefined);
  const outcome = claimed.battle.view().outcome;
  assert.equal(outcome?.type === "won" ? outcome.winner : null, "player");
  const final = textOf(await teamBattleCard(container, claimed.row, claimed.battle));
  assert.match(final, /<@u1> venceu por W\.O\./);
  assert.match(final, /Tu2\*\* não jogou a tempo/);
  assert.doesNotMatch(final, /Cobrar W\.O\./);
  assert.deepEqual(records, [{ winners: ["u1"], losers: ["u2"], draw: false, format: "single" }]);
});

test("Colosseum: W.O. vale enquanto o outro não manda quem entra depois de um desmaio", async (t) => {
  const records = spyRecords(t);
  const { container } = await setup();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  let { row } = await startDuel(container, ["u1", "u2"]);
  for (let step = 0; step < 200; step++) {
    const engine = restoreTeamBattle(container, row);
    if (engine.view().awaiting === "switch") break;
    const request = engine.requests()[0]!;
    assert.equal(request.kind, "action");
    row = (await chooseMove(container, row, request.trainer)).row;
  }
  const engine = restoreTeamBattle(container, row);
  assert.equal(engine.view().awaiting, "switch");
  const loser = engine.requests()[0]!.trainer;
  const winner = loser === "u1" ? "u2" : "u1";
  t.mock.timers.tick(TURN_IDLE_MS - 1000);
  assert.match((await claimWalkover(container, row, winner)).notice!, /ainda tem 1 s/);
  t.mock.timers.tick(1000);
  const claimed = await claimWalkover(container, row, winner);
  assert.ok(claimed.finished, claimed.notice);
  assert.deepEqual(records, [{ winners: [winner], losers: [loser], draw: false, format: "single" }]);
});

test("Colosseum: com um ovo no meio da equipe, a tela de Pokémon usa o Pokémon certo de cada posição", async () => {
  const { container, game } = await setup();
  const egg = createPokemon(data, { species: 175, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(99));
  const added = await game.addPokemon("u1", { ...egg, isEgg: true }, null);
  const second = (await game.party("u1"))[1]!;
  await container.pokemon.setPartySlot(second.id, null);
  await container.pokemon.setPartySlot(added.owned.id, 1);
  await container.pokemon.setPartySlot(second.id, 4);
  const real = await game.party("u1");
  assert.equal(real[1]!.data.isEgg, true);
  const { row, battle } = await startDuel(container, ["u1", "u2"]);
  const own = battle.view("u1").trainers.find((trainer) => trainer.id === "u1")!;
  assert.equal(own.party.length, 4);
  const mons = await battleParty(container, row, "u1");
  assert.deepEqual(
    own.party.map((member) => mons[member.partyIndex]?.data.species),
    own.party.map((member) => member.species),
  );
  assert.notEqual(real[own.party[1]!.partyIndex]!.data.species, own.party[1]!.species, "o índice do motor não é o da equipe com ovo");
  const card = await controllerCard(container, row, battle, "u1", { kind: "party" });
  assert.match(textOf(card), /mb:[0-9a-f]+:switch/);
});

test("Colosseum: dois jogadores se desafiando ao mesmo tempo abrem uma sala só (ninguém fica em duas)", async () => {
  const { container, teamBattles } = await setup();
  const players = (first: string, second: string) => [
    { userId: first, name: first },
    { userId: second, name: second },
  ];
  const results = await Promise.all([
    createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: players("u1", "u2") }),
    createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: players("u2", "u1") }),
  ]);
  assert.equal(results.filter((result) => "row" in result).length, 1, "só uma sala abre");
  assert.match(String(results.map((result) => ("error" in result ? result.error : "")).join("")), /já está em outra batalha no Colosseum/);
  const open = await Promise.all(["u1", "u2"].map((userId) => activeTeamBattle(container, userId)));
  assert.equal(open[0]?.id, open[1]?.id);
  assert.ok(await teamBattles.get(open[0]!.id));
});

test("batalha da Union Room: conta em UNION TRADES & BATTLES quando começa (union_room_battle.c:59); a do Colosseum não", async () => {
  const { CampaignRepository } = await import("../../db/repositories/CampaignRepository.js");
  const { newGame } = await import("../campaign/state.js");
  const { container: base, db } = await setup();
  const campaigns = new CampaignRepository(db);
  const container = { ...base, campaigns } as unknown as Container;
  for (const userId of ["u1", "u2"]) await campaigns.save(userId, newGame());
  const union = async (yes: boolean) => {
    const created = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: ["u1", "u2"].map((userId) => ({ userId, name: "T" + userId })), format: "single", ...(yes ? { union: true } : {}) });
    assert.ok("row" in created, "error" in created ? created.error : "");
    let row = created.row;
    for (const userId of ["u1", "u2"]) {
      const picked = await setPicks(container, row, userId, []);
      assert.ok("row" in picked);
      row = picked.row;
    }
    const started = await startTeamBattle(container, row);
    assert.ok("row" in started);
    await container.teamBattles.delete(started.row.id);
  };
  await union(false);
  assert.equal((await campaigns.get("u1"))!.state.vars.SLIDEDEX_STAT_UNION_ROOM, undefined);
  await union(true);
  assert.equal((await campaigns.get("u1"))!.state.vars.SLIDEDEX_STAT_UNION_ROOM, 1);
  assert.equal((await campaigns.get("u2"))!.state.vars.SLIDEDEX_STAT_UNION_ROOM, 1);
});
