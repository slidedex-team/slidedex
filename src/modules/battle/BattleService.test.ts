import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, battleMenu, expireIfIdle, inBattle, startBattle } from "./BattleService.js";
import { maxHpOf } from "../../domain/evolution/stats.js";
import { putSighting, resetSightings, sightingIn } from "../sighting/service.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, battles, game, emojis: new EmojiRegistry() } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const lead = createPokemon(data, { species: 4, level: 40, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(7));
  const { owned } = await game.addPokemon("u1", lead, null);
  return { container, game, bag, pokemon, battles, trainers, leadId: owned.id };
}

function spawnOf(species: number, level: number): ActiveSpawn {
  const pokemon = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(11));
  return { guildId: "g", channelId: "c", region: "kanto", versionGroup: "firered-leafgreen", species: data.species(species)!, pokemon, spawnedAt: Date.now() };
}

const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

test("Master Ball captura, gasta a bola e manda o Pokémon para a equipe", async () => {
  const { container, bag, battles, pokemon } = await setup();
  await bag.add("u1", "master-ball", 1);
  const started = await startBattle(container, "u1", spawnOf(16, 3), "c");
  assert.ok("payload" in started);
  assert.ok(await inBattle(container, "u1"));
  const payload = await battleAction(container, "u1", { kind: "item", item: "master-ball" });
  assert.match(textOf(payload!), /foi capturado/);
  assert.equal(await battles.get("u1"), undefined);
  assert.equal((await bag.get("u1"))["master-ball"], undefined);
  assert.ok((await pokemon.ownedSpecies("u1")).has(16));
});

test("vencer a batalha grava EXP e PP gasto na equipe", async () => {
  const { container, battles, pokemon, leadId } = await setup();
  await startBattle(container, "u1", spawnOf(16, 2), "c");
  const before = (await pokemon.findById(leadId))!.data;
  const attack = before.moves.findIndex((slot) => (data.move(slot.move)?.power ?? 0) > 1);
  for (let turn = 0; turn < 20 && (await battles.get("u1")); turn++) {
    const row = (await battles.get("u1"))!;
    const state = JSON.parse(row.state) as { awaiting: string };
    await battleAction(container, "u1", state.awaiting === "move-learn" ? { kind: "learn", slot: null } : { kind: "move", index: attack });
  }
  assert.equal(await battles.get("u1"), undefined);
  const after = (await pokemon.findById(leadId))!.data;
  assert.ok(after.experience > before.experience);
  assert.ok(after.moves[attack]!.pp < before.moves[attack]!.pp);
});

test("batalha parada por muito tempo conta como fuga", async () => {
  const { container, battles } = await setup();
  await startBattle(container, "u1", spawnOf(16, 3), "c");
  assert.equal(await expireIfIdle(container, "u1", Date.now() + 31 * 60_000), true);
  assert.equal(await battles.get("u1"), undefined);
});

test("golpe de dois turnos (Fly) avança sozinho para o turno do ataque", async () => {
  const { container, pokemon, leadId } = await setup();
  await pokemon.update(leadId, { moves: [{ move: "fly", pp: 15, ppUps: 0 }] });
  await startBattle(container, "u1", spawnOf(19, 2), "c");
  const payload = await battleAction(container, "u1", { kind: "move", index: 0 });
  const json = textOf(payload!);
  assert.match(json, /voou bem alto/);
  assert.match(json, /usou \*\*Fly\*\*/);
});

test("aparição do servidor: a batalha devolve o HP que sobrou e, capturado, ele some para todo mundo", async () => {
  const { container, bag, pokemon, leadId } = await setup();
  resetSightings();
  const spawn = spawnOf(143, 20);
  const maxHp = maxHpOf(data, spawn.pokemon);
  putSighting({ id: "s1", guildId: "g", pokemon: { ...spawn.pokemon, hp: maxHp }, maxHp, map: "MAP_ROUTE12", place: "Route 12", start: Date.now(), end: Date.now() + 3_600_000, state: "active", damage: {} });
  const attack = (await pokemon.findById(leadId))!.data.moves.findIndex((slot) => (data.move(slot.move)?.power ?? 0) > 1);
  assert.ok("payload" in (await startBattle(container, "u1", { ...spawn, pokemon: sightingIn("g")!.pokemon }, "c", { sighting: "s1" })));
  await battleAction(container, "u1", { kind: "move", index: attack });
  for (let turn = 0; turn < 5 && (await inBattle(container, "u1")); turn++) await battleAction(container, "u1", { kind: "run" });
  const left = sightingIn("g")!;
  assert.ok(left.pokemon.hp! < maxHp && left.pokemon.hp! > 0, "o golpe tirou HP e ele ficou");
  assert.ok((left.damage.u1 ?? 0) > 0);
  assert.equal(left.battler, undefined, "a vez ficou livre");
  await bag.add("u1", "master-ball", 1);
  await startBattle(container, "u1", { ...spawn, pokemon: left.pokemon }, "c", { sighting: "s1" });
  await battleAction(container, "u1", { kind: "item", item: "master-ball" });
  assert.equal(sightingIn("g"), undefined, "capturado, acabou");
  const caught = (await pokemon.party("u1")).find((owned) => owned.data.species === 143)!;
  assert.equal(caught.data.hp, left.pokemon.hp, "vem com o HP que sobrou");
});

test("BattleIntroRecordMonsToDex (battle_main.c:2784) e Cmd_switchinanim: o lendário (BATTLE_TYPE_LEGENDARY) não entra como visto só por aparecer", async () => {
  for (const legendary of [false, true]) {
    const { container, pokemon, leadId } = await setup();
    const seen: number[] = [];
    (container as { pokedex?: unknown }).pokedex = { get: async () => ({ seen: new Set(), caught: new Set() }), markSeen: async (_user: string, entries: (number | { species: number })[]) => void seen.push(...entries.map((entry) => (typeof entry === "number" ? entry : entry.species))) };
    await pokemon.update(leadId, { moves: [{ move: "growl", pp: 40, ppUps: 0 }] });
    assert.ok("payload" in (await startBattle(container, "u1", spawnOf(150, 5), "c", legendary ? { legendary: true } : {})));
    await battleAction(container, "u1", { kind: "move", index: 0 });
    assert.equal(seen.includes(150), !legendary, legendary ? "Mewtwo do StartLegendaryBattle" : "selvagem comum");
  }
});

test("golpe novo na batalha: desistir pergunta \"Parar de aprender X?\" antes (Cmd_yesnoboxstoplearningmove) e o Não volta para a escolha", async () => {
  const { container, battles, pokemon, leadId } = await setup();
  const growth = data.species(258)!.growthRate;
  const known = ["tackle", "growl", "mud-slap", "protect"];
  const mudkip = { ...createPokemon(data, { species: 258, level: 9, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(3)), experience: data.experienceForLevel(growth, 10) - 1, moves: known.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })) };
  await pokemon.update(leadId, mudkip);
  const spawn = spawnOf(263, 5);
  await startBattle(container, "u1", { ...spawn, pokemon: { ...spawn.pokemon, hp: 1 } }, "c");
  let payload;
  for (let turn = 0; turn < 10 && JSON.parse((await battles.get("u1"))!.state).awaiting === "action"; turn++) payload = await battleAction(container, "u1", { kind: "move", index: 0 });
  assert.equal(JSON.parse((await battles.get("u1"))!.state).awaiting, "move-learn");
  assert.match(textOf(payload!), /"custom_id":"bt:u1:menu:stop-learn"/);
  assert.doesNotMatch(textOf(payload!), /"bt:u1:learn:-1"/, "não desiste direto");
  const ask = textOf((await battleMenu(container, "u1", { kind: "stop-learn" }))!);
  assert.match(ask, /Parar de aprender \*\*Water Gun\*\*\?/);
  assert.match(ask, /"bt:u1:learn:-1"/);
  assert.match(ask, /"bt:u1:menu:main"/);
  assert.match(textOf((await battleMenu(container, "u1", { kind: "main" }))!), /"bt:u1:menu:stop-learn"/);
  assert.match(textOf((await battleAction(container, "u1", { kind: "learn", slot: null }))!), /não aprendeu Water Gun/);
  assert.deepEqual((await pokemon.findById(leadId))!.data.moves.map((slot) => slot.move), known);
});

test("Repeat Ball e a bolinha da healthbox olham a Pokédex (FLAG_GET_CAUGHT, battle_script_commands.c:9529 e battle_interface.c:1566), não só quem o jogador tem agora", async () => {
  const { container, battles } = await setup();
  (container as { pokedex?: unknown }).pokedex = { get: async () => ({ seen: new Set([16]), caught: new Set([16]) }), markSeen: async () => {}, markCaught: async () => {} };
  const started = await startBattle(container, "u1", spawnOf(16, 3), "c");
  assert.ok("payload" in started);
  const state = JSON.parse((await battles.get("u1"))!.state) as { wildAlreadyCaught: boolean };
  assert.equal(state.wildAlreadyCaught, true, "o Pidgey já capturado e depois solto continua na Pokédex");
});

test("captura: só a primeira de cada espécie registra os dados na Pokédex (trysetcaughtmondexflags, STRINGID_PKMNDATAADDEDTODEX)", async () => {
  for (const before of [false, true]) {
    const { container, bag } = await setup();
    (container as { pokedex?: unknown }).pokedex = { get: async () => ({ seen: new Set([16]), caught: new Set(before ? [16] : []) }), markSeen: async () => {}, markCaught: async () => {} };
    await bag.add("u1", "master-ball", 1);
    await startBattle(container, "u1", spawnOf(16, 3), "c");
    const json = textOf((await battleAction(container, "u1", { kind: "item", item: "master-ball" }))!);
    assert.match(json, /foi capturado/);
    assert.equal(/registrados na Pokédex/.test(json), !before, before ? "já capturado antes" : "primeiro Pidgey");
  }
});
