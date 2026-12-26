import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import type { BattleState } from "../../domain/battle/state.js";
import type { Pokeblock } from "../../domain/battle/types.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { highlightNames } from "../presentation/highlightNames.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, battleMenu, outcomeCode, startBattle } from "./BattleService.js";
import { findTrainers, npcAction, npcBattleView, restoreNpc, startNpcBattle, stevenPartner, trainerCatalog, trainerSpeech, type NpcCommand } from "./npcBattle.js";

/** As telas e o fim das batalhas do Emerald (docs/hoenn-batalha.md). */

const data = await GameData.load();
const RED: Pokeblock = { color: "red", spicy: 12, dry: 0, sweet: 3, bitter: 0, sour: 0, feel: 20 };

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  return { ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species + level)), ...overrides };
}

async function setup(lead: PokemonInstance) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const notes: Record<string, unknown>[] = [];
  const campaigns = { get: async () => undefined, badges: async () => [], noteBattle: async (_user: string, result: Record<string, unknown>) => void notes.push(result) };
  const container = { gameData: data, trainers, pokemon, bag, battles, game, campaigns, emojis: new EmojiRegistry(), logger: { warn: (message: string, error: unknown) => assert.fail(message + ": " + String(error)) } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  await game.addPokemon("u1", lead, null);
  return { container, battles, trainers, notes };
}

function spawnOf(pokemon: PokemonInstance): ActiveSpawn {
  return { guildId: "g", channelId: "c", region: "hoenn", versionGroup: "emerald", species: data.species(pokemon.species)!, pokemon, spawnedAt: Date.now() };
}

const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const tackle = [{ move: "tackle", pp: 35, ppUps: 0 }];

test("Safari de Hoenn: Safari Ball, Pokéblock, Chegar perto e Fugir; o Pokéblock escolhido sai do estojo e o que sobra volta com o fim da batalha", async () => {
  for (let seed = 1; ; seed++) {
    assert.ok(seed < 60);
    const { container, battles, notes } = await setup(mon(25, 30));
    const started = await startBattle(container, "u1", spawnOf(mon(111, 25, { nature: "adamant" })), "c", { safari: { balls: 30, pokeblocks: [{ ...RED, color: "blue" }, RED] }, seed });
    assert.ok("payload" in started);
    const opening = textOf(started.payload);
    for (const label of ["Safari Ball (30)", "Pokéblock (2)", "Chegar perto", "Fugir"]) assert.ok(opening.includes(label), label);
    assert.ok(!opening.includes("Isca") && !opening.includes("Pedra"));
    const menu = textOf((await battleMenu(container, "u1", { kind: "pokeblock" }))!);
    assert.match(menu, /Pokéblock vermelho · Nv\. 12/);
    assert.match(menu, /Ardido 12 · Doce 3/);
    const thrown = textOf((await battleAction(container, "u1", { kind: "pokeblock", index: 1 }))!);
    assert.match(thrown, /Você jogou um Pokéblock em Rhyhorn selvagem!/);
    assert.match(thrown, /Rhyhorn selvagem adorou o Pokéblock vermelho!/);
    const row = await battles.get("u1");
    // com a fuga em 3 ele foge em 15% dos turnos: outra semente
    if (!row) continue;
    assert.deepEqual((JSON.parse(row.state) as BattleState).safari!.pokeblocks, [{ ...RED, color: "blue" }]);
    const near = textOf((await battleAction(container, "u1", { kind: "safari", action: "near" }))!);
    assert.match(near, /Você se aproximou de Rhyhorn selvagem!/);
    if (await battles.get("u1")) await battleAction(container, "u1", { kind: "run" });
    assert.deepEqual(notes[0]!.pokeblocks, [{ ...RED, color: "blue" }]);
    assert.equal(notes[0]!.safariBalls, 30);
    return;
  }
});

test("Batalha do Prof. Birch: ele não deixa fugir, e perder não tira dinheiro nem leva ao Centro Pokémon (CB2_EndFirstBattle, battle_setup.c:950)", async () => {
  const { container, trainers, notes } = await setup(mon(258, 5, { hp: 1, moves: tackle }));
  const money = (await trainers.find("u1"))!.money;
  await startBattle(container, "u1", spawnOf(mon(263, 2, { moves: tackle })), "c", { firstBattle: true, seed: 5 });
  const run = textOf((await battleAction(container, "u1", { kind: "run" }))!);
  assert.match(run, /Prof\. Birch: Não me deixe aqui desse jeito!/);
  assert.match(textOf((await battleAction(container, "u1", { kind: "move", index: 0 }))!), /Zigzagoon selvagem fugiu!/);
  assert.equal(notes[0]!.outcome, 6);
  assert.equal(notes[0]!.blackout, false);
  assert.equal((await trainers.find("u1"))!.money, money);

  const other = await setup(mon(258, 5, { moves: tackle }));
  await startBattle(other.container, "u1", spawnOf(mon(264, 60, { moves: tackle })), "c", { firstBattle: true, seed: 5 });
  assert.match(textOf((await battleAction(other.container, "u1", { kind: "move", index: 0 }))!), /Você não tem mais Pokémon em condição de lutar! Você apagou!/);
  assert.equal(other.notes[0]!.outcome, 2);
  assert.equal(other.notes[0]!.blackout, false);
  assert.equal((await other.trainers.find("u1"))!.money, money);
});

test("Derrota para o selvagem no Emerald: as duas frases do jogo e metade do dinheiro (battle_scripts_1.s:2951)", async () => {
  const { container, trainers, notes } = await setup(mon(263, 5, { hp: 1, moves: tackle }));
  const money = (await trainers.find("u1"))!.money;
  await startBattle(container, "u1", spawnOf(mon(264, 60, { moves: [{ move: "swift", pp: 20, ppUps: 0 }] })), "c", { seed: 5 });
  const lost = textOf((await battleAction(container, "u1", { kind: "move", index: 0 }))!);
  assert.match(lost, /Você não tem mais Pokémon em condição de lutar! Você apagou!/);
  assert.ok(!lost.includes("pânico"));
  assert.equal((await trainers.find("u1"))!.money, money - Math.floor(money / 2));
  assert.equal(notes[0]!.blackout, true);
});

test("B_OUTCOME_PLAYER_TELEPORTED (5) e B_OUTCOME_MON_TELEPORTED (10) só existem com quem usou guardado (battle_script_commands.c:6487)", () => {
  assert.equal(outcomeCode({ type: "fled" }, "{}"), 4);
  assert.equal(outcomeCode({ type: "foe-fled" }, "{}"), 6);
  assert.equal(outcomeCode({ type: "foe-fled" }, JSON.stringify({ teleportedBy: "player" })), 5);
  assert.equal(outcomeCode({ type: "foe-fled" }, JSON.stringify({ teleportedBy: "foe" })), 10);
});

/** register("u1", { trainerId: 1, secretId: 2 }) */
const PLAYER_OT = (2 << 16) | 1;

/** Joga até o fim com o primeiro golpe no primeiro alvo de pé, devolvendo os registros. */
async function playOut(container: Container, battles: BattleRepository): Promise<string[]> {
  const logs: string[] = [];
  for (let step = 0; step < 120; step++) {
    const saved = await battles.get("u1");
    if (!saved) return logs;
    const { view, info } = npcBattleView(restoreNpc(container, saved.state), saved.state);
    const request = info.double?.view.requests[0];
    const command: NpcCommand =
      view.awaiting === "move-learn"
        ? { kind: "learn", slot: null }
        : request?.kind === "switch"
          ? { kind: "send", partyIndex: request.switchTo[0]! }
          : { kind: "move", index: 0, ...(request?.moves[0]!.targets[0] ? { target: request.moves[0]!.targets[0] } : {}) };
    const result = await npcAction(container, saved, command);
    assert.ok(result.row, "ação recusada: " + JSON.stringify(command));
    logs.push(...result.log);
  }
  return assert.fail("a batalha não acabou");
}

test("Dois treinadores em Hoenn: os dois desafiam, cada um manda e perde com a sua fala, e o prêmio é a soma sem o dobro da dupla", async () => {
  const { container, battles, trainers } = await setup(mon(260, 90, { otId: PLAYER_OT, moves: [{ move: "surf", pp: 15, ppUps: 3 }] }));
  await container.game.addPokemon("u1", mon(257, 90, { otId: PLAYER_OT, moves: [{ move: "slash", pp: 20, ppUps: 3 }] }), null);
  const [maxie] = await findTrainers("emerald", "TRAINER_MAXIE_MOSSDEEP");
  const [tabitha] = await findTrainers("emerald", "TRAINER_TABITHA_MOSSDEEP");
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ana", guildId: "g", channelId: "c", versionGroup: "emerald", trainer: maxie!, trainer2: tabitha!, seed: 9 });
  assert.ok("row" in started);
  const opening = started.row.log.join("\n");
  assert.match(opening, /\*\*.*Maxie\*\* e \*\*.*Tabitha\*\* querem batalhar!/);
  assert.match(opening, /Maxie enviou \*\*[^*]+\*\*!\n.*Tabitha enviou \*\*[^*]+\*\*!\nVai! \*\*[^*]+\*\* e \*\*[^*]+\*\*!/);
  const money = (await trainers.find("u1"))!.money;
  const logs = await playOut(container, battles);
  const won = logs.findIndex((line) => line.startsWith("Você derrotou"));
  assert.match(logs[won]!, /Maxie\*\* e \*\*.*Tabitha/);
  assert.ok(logs[won + 1]!.startsWith("*“") && logs[won + 2]!.startsWith("*“"), logs.slice(won).join("\n"));
  const prize = [maxie!, tabitha!].reduce((sum, trainer) => sum + 4 * trainer.party.at(-1)!.level * trainer.baseMoney, 0);
  assert.equal((await trainers.find("u1"))!.money - money, prize);
});

test("Dois treinadores num save de Sapphire: o time e a fala de cada um vêm do conjunto dele, do cartucho ou do Emerald", async () => {
  const { container, battles } = await setup(mon(260, 90, { otId: PLAYER_OT, moves: [{ move: "surf", pp: 15, ppUps: 3 }] }));
  await container.game.addPokemon("u1", mon(257, 90, { otId: PLAYER_OT, moves: [{ move: "slash", pp: 20, ppUps: 3 }] }), null);
  const cat = await trainerCatalog();
  // o Andrew é dos dois jogos; o Dawson só do Emerald; o recruta tem outro nome em cada um
  const pairs = [["TRAINER_GRUNT_PETALBURG_WOODS", "TRAINER_ANDREW"], ["TRAINER_DAWSON", "TRAINER_GRUNT_PETALBURG_WOODS"]] as const;
  for (const [first, second] of pairs) {
    const [trainer, trainer2] = [cat.trainerIn("sapphire", first)!, cat.trainerIn("sapphire", second)!];
    const started = await startNpcBattle(container, { userId: "u1", playerName: "Ana", guildId: "g", channelId: "c", versionGroup: "emerald", trainer, trainer2, seed: 9 });
    assert.ok("row" in started);
    const logs = (await playOut(container, battles)).join("\n");
    for (const entry of [trainer, trainer2]) assert.ok(logs.includes(highlightNames(container, trainerSpeech(cat.text("emerald", entry, "defeat"), "Ana")!)), entry.id + "\n" + logs);
  }
});

test("Batalha com o Steven: ele é anunciado primeiro, o jogador leva os escolhidos e só os dele voltam salvos", async () => {
  const { container, battles } = await setup(mon(252, 5));
  for (const species of [260, 257]) await container.game.addPokemon("u1", mon(species, 90, { otId: PLAYER_OT, moves: [{ move: "strength", pp: 15, ppUps: 3 }] }), null);
  const party = await container.game.party("u1");
  const steven = stevenPartner(container);
  assert.deepEqual(steven.party.map((member) => [member.species, member.level, member.nature]), [[375, 42, "hardy"], [227, 43, "lonely"], [306, 44, "brave"]]);
  const [maxie] = await findTrainers("emerald", "TRAINER_MAXIE_MOSSDEEP");
  const [tabitha] = await findTrainers("emerald", "TRAINER_TABITHA_MOSSDEEP");
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ana", guildId: "g", channelId: "c", versionGroup: "emerald", trainer: maxie!, trainer2: tabitha!, partner: steven, members: [party[2]!.id, party[1]!.id], seed: 9 });
  assert.ok("row" in started);
  assert.deepEqual(started.row.partyIds, [party[2]!.id, party[1]!.id]);
  assert.match(started.row.log.join("\n"), /Steven enviou \*\*Metang\*\*!\nVai! \*\*Blaziken\*\*!/);
  const { info } = npcBattleView(restoreNpc(container, started.row.state), started.row.state);
  assert.equal(info.playerBalls.length, 6);
  assert.deepEqual(info.playerBalls.map(Boolean), [true, true, false, true, true, true]);
  const logs = await playOut(container, battles);
  assert.ok(logs.some((line) => /\*\*Metang\*\* ganhou/.test(line)), logs.join("\n"));
  const after = await container.game.party("u1");
  assert.deepEqual(after.map((member) => member.data.species), [252, 260, 257]);
  assert.ok(after[2]!.data.experience > party[2]!.data.experience);
  assert.equal(after[0]!.data.experience, party[0]!.data.experience);
});

test("Batalha com o Steven: quando os Pokémon do jogador caem, a batalha está perdida com os dele de pé", async () => {
  const { container, battles } = await setup(mon(129, 2, { otId: PLAYER_OT, moves: [{ move: "splash", pp: 40, ppUps: 0 }] }));
  const party = await container.game.party("u1");
  const [maxie] = await findTrainers("emerald", "TRAINER_MAXIE_MOSSDEEP");
  const [tabitha] = await findTrainers("emerald", "TRAINER_TABITHA_MOSSDEEP");
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ana", guildId: "g", channelId: "c", versionGroup: "emerald", trainer: maxie!, trainer2: tabitha!, partner: stevenPartner(container), members: [party[0]!.id], seed: 9 });
  assert.ok("row" in started);
  for (let step = 0; step < 40; step++) {
    const saved = (await battles.get("u1"))!;
    const result = await npcAction(container, saved, { kind: "move", index: 0 });
    if (!result.finished) continue;
    assert.equal(result.battle.npcResult!.victory, false);
    assert.ok(result.battle.view().trainers.find((trainer) => trainer.name === "Steven")!.party.some((member) => !member.fainted));
    return;
  }
  assert.fail("a batalha não acabou");
});
