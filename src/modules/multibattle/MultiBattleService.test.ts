import assert from "node:assert/strict";
import { test } from "node:test";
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
import { activeTeamBattle, allReady, controllerCard, createLobby, lobbyCard, needsTarget, pickCount, restoreTeamBattle, setPicks, startTeamBattle, teamAction, teamBattleCard, teamFormat } from "./MultiBattleService.js";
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
  return { container, game, teamBattles };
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

test("batalha multi: desistir encerra e o outro time vence", async () => {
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
  assert.match(textOf(final), /<@u1> e <@u2> venceram/);
});

for (const format of ["single", "double"] as const) {
  test("Colosseum: batalha " + (format === "single" ? "simples" : "dupla") + " com a equipe inteira, curada, até o fim", async () => {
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
