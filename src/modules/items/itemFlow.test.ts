import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { canUseFromBag } from "../trainers/presentBag.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { askStopLearning, decideEvolution, decideMove, machineCheck, pickerMon, resumeMoveFlow, useItemFromBag, usePokeFluteOnField } from "./itemFlow.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const pokedex = new PokedexRepository(db);
  const container = { gameData: data, trainers, pokemon, bag, game, pokedex, battles: new BattleRepository(db), emojis: new EmojiRegistry() } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  return { container, game, bag, pokemon, pokedex };
}

const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

test("pedra evolui na hora e gasta o item", async () => {
  const { container, game, bag, pokemon } = await setup();
  const eevee = createPokemon(data, { species: 133, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(3));
  const { owned } = await game.addPokemon("u1", eevee, null);
  await bag.add("u1", "water-stone", 1);
  const payload = await useItemFromBag(container, "u1", "water-stone", 0);
  assert.match(textOf(payload), /evoluiu para/);
  assert.equal((await pokemon.findById(owned.id))!.data.species, 134);
  assert.equal((await bag.get("u1"))["water-stone"], undefined);
});

test("Rare Candy sem a National Dex: o Golbat amigo começa a evoluir e para sozinho com \"……?\" (Task_EvolutionScene, evolution_scene.c:641)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const golbat = { ...createPokemon(data, { species: 42, level: 30, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(42)), friendship: 220 };
  const { owned } = await game.addPokemon("u1", golbat, null);
  await bag.add("u1", "rare-candy", 1);
  const text = textOf(await useItemFromBag(container, "u1", "rare-candy", 0));
  assert.match(text, /subiu para o nível 31/);
  assert.match(text, /está evoluindo!/);
  assert.match(text, /……\?/);
  assert.doesNotMatch(text, /Parar a evolução|evoluiu para/);
  assert.deepEqual([(await pokemon.findById(owned.id))!.data.species, (await pokemon.findById(owned.id))!.data.level], [42, 31]);
});

test("Potion em Pokémon com HP cheio não tem efeito e não gasta", async () => {
  const { container, game, bag } = await setup();
  await game.addPokemon("u1", createPokemon(data, { species: 1, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(4)), null);
  await bag.add("u1", "potion", 2);
  const before = (await bag.get("u1")).potion;
  const payload = await useItemFromBag(container, "u1", "potion", 0);
  assert.match(textOf(payload), /Não teria nenhum efeito/);
  assert.equal((await bag.get("u1")).potion, before);
});

test("Rare Candy: sobe de nível e a evolução pode ser cancelada", async () => {
  const { container, game, bag, pokemon } = await setup();
  const rattata = createPokemon(data, { species: 19, level: 19, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(5));
  const { owned } = await game.addPokemon("u1", rattata, null);
  await bag.add("u1", "rare-candy", 2);
  let payload = await useItemFromBag(container, "u1", "rare-candy", 0);
  let text = textOf(payload);
  for (let guard = 0; text.includes('"learn:'); guard++) {
    assert.ok(guard < 5);
    payload = await decideMove(container, "u1", owned.id, -1);
    text = textOf(payload);
  }
  assert.match(text, /está evoluindo/);
  payload = await decideEvolution(container, "u1", owned.id, false);
  assert.match(textOf(payload), /parou de evoluir/);
  const after = (await pokemon.findById(owned.id))!.data;
  assert.equal(after.level, 20);
  assert.equal(after.species, 19);
  assert.equal((await bag.get("u1"))["rare-candy"], 1);
});

test("evolução registra a espécie nova na Pokédex na hora (EVOSTATE_SET_MON_EVOLVED: FLAG_SET_SEEN e FLAG_SET_CAUGHT)", async () => {
  const { container, game, bag, pokedex } = await setup();
  const eevee = createPokemon(data, { species: 133, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(3));
  await game.addPokemon("u1", eevee, null);
  await bag.add("u1", "fire-stone", 1);
  await useItemFromBag(container, "u1", "fire-stone", 0);
  assert.ok((await pokedex.get("u1")).caught.has(136));
});

test("Nincada que vira Ninjask com vaga na equipe registra o Shedinja na Pokédex (CreateShedinja)", async () => {
  const { container, game, bag, pokemon, pokedex } = await setup();
  (container as { campaigns?: unknown }).campaigns = { get: async () => ({ state: { flags: ["FLAG_SYS_NATIONAL_DEX"] } }) };
  const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 290, level: 19, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(9)), null);
  await bag.add("u1", "rare-candy", 1);
  let text = textOf(await useItemFromBag(container, "u1", "rare-candy", 0));
  for (let guard = 0; text.includes('"learn:'); guard++) {
    assert.ok(guard < 5);
    text = textOf(await decideMove(container, "u1", owned.id, -1));
  }
  assert.match(text, /está evoluindo/);
  text = textOf(await decideEvolution(container, "u1", owned.id, true));
  for (let guard = 0; text.includes('"learn:'); guard++) {
    assert.ok(guard < 5);
    text = textOf(await decideMove(container, "u1", owned.id, -1));
  }
  assert.equal((await pokemon.findById(owned.id))!.data.species, 291);
  assert.equal((await game.party("u1")).length, 2);
  const dex = await pokedex.get("u1");
  assert.ok(dex.caught.has(291) && dex.caught.has(292));
});

test("Poké Flute fora da batalha: acorda quem dorme na equipe e não sai da mochila (FieldUseFunc_PokeFlute)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const { owned } = await game.addPokemon("u1", { ...createPokemon(data, { species: 143, level: 30, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(6)), status: "sleep" }, null);
  await bag.add("u1", "poke-flute", 1);
  assert.match(await usePokeFluteOnField(container, "u1"), /acordou os Pokémon/);
  assert.equal((await pokemon.findById(owned.id))!.data.status, null);
  assert.equal((await bag.get("u1"))["poke-flute"], 1);
  assert.match(await usePokeFluteOnField(container, "u1"), /Que música animada/);
  assert.equal(canUseFromBag("poke-flute", [owned]), true);
});

test("Sacred Ash revive todos os desmaiados com HP cheio e só gasta se alguém voltou (ItemUseCB_SacredAsh)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const mon = (species: number, seed: number) => createPokemon(data, { species, level: 30, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(seed));
  const { owned: fainted1 } = await game.addPokemon("u1", { ...mon(25, 1), hp: 0 }, null);
  const { owned: healthy } = await game.addPokemon("u1", { ...mon(19, 2), hp: 5 }, null);
  const { owned: fainted2 } = await game.addPokemon("u1", { ...mon(16, 3), hp: 0 }, null);
  await bag.add("u1", "sacred-ash", 2);
  const text = textOf(await useItemFromBag(container, "u1", "sacred-ash", 1));
  assert.match(text, /Sacred Ash/);
  assert.equal((await pokemon.findById(fainted1.id))!.data.hp, null);
  assert.equal((await pokemon.findById(fainted2.id))!.data.hp, null);
  assert.equal((await pokemon.findById(healthy.id))!.data.hp, 5);
  assert.equal((await bag.get("u1"))["sacred-ash"], 1);

  assert.match(textOf(await useItemFromBag(container, "u1", "sacred-ash", 0)), /Não teria nenhum efeito/);
  assert.equal((await bag.get("u1"))["sacred-ash"], 1);
});

test("TM some da mochila ao ensinar, HM fica, incompatível e golpe repetido não gastam (party_menu.c, CanMonLearnTMHM)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 7, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(8)), null);
  await bag.add("u1", "tm03", 2);
  await bag.add("u1", "hm03", 1);
  await bag.add("u1", "tm38", 1);
  assert.ok(owned.data.moves.length < 4);
  assert.match(textOf(await useItemFromBag(container, "u1", "tm03", 0)), /aprendeu/);
  assert.equal((await bag.get("u1"))["tm03"], 1);
  assert.match(textOf(await useItemFromBag(container, "u1", "tm03", 0)), /já conhece/);
  assert.equal((await bag.get("u1"))["tm03"], 1);
  assert.match(textOf(await useItemFromBag(container, "u1", "tm38", 0)), /não é compatível/);
  assert.equal((await bag.get("u1"))["tm38"], 1);
  assert.ok((await pokemon.findById(owned.id))!.data.moves.length < 4);
  assert.match(textOf(await useItemFromBag(container, "u1", "hm03", 0)), /aprendeu/);
  assert.equal((await bag.get("u1"))["hm03"], 1);
  assert.ok((await pokemon.findById(owned.id))!.data.moves.some((slot) => slot.move === "surf"));
});

test("aprender golpe de TM ou HM dá FRIENDSHIP_EVENT_LEARN_TMHM, também esquecendo um golpe (party_menu.c:4287, 4306 e 4811)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 7, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false, metLocation: "Route 1" }, seededRng(8)), null);
  await bag.add("u1", "tm03", 1);
  await bag.add("u1", "hm03", 1);
  await bag.add("u1", "tm13", 1);
  assert.equal(owned.data.friendship, 70);
  await useItemFromBag(container, "u1", "tm03", 0);
  assert.equal((await pokemon.findById(owned.id))!.data.friendship, 71);
  // no lugar onde foi encontrado: +1 a mais (GetCurrentRegionMapSectionId)
  (container as { campaigns?: unknown }).campaigns = { get: async () => ({ state: { map: "MAP_ROUTE1", flags: [] } }) };
  await useItemFromBag(container, "u1", "hm03", 0);
  assert.equal((await pokemon.findById(owned.id))!.data.friendship, 73);
  await pokemon.update(owned.id, { moves: ["tackle", "tail-whip", "bubble", "withdraw"].map((move) => ({ move, pp: 10, ppUps: 0 })) });
  await useItemFromBag(container, "u1", "tm13", 0);
  assert.equal((await pokemon.findById(owned.id))!.data.friendship, 73, "ainda falta escolher o golpe a esquecer");
  await decideMove(container, "u1", owned.id, 0);
  const after = (await pokemon.findById(owned.id))!.data;
  assert.ok(after.moves.some((slot) => slot.move === "ice-beam"));
  assert.equal(after.friendship, 75);
});

test("vitamina usada no lugar onde o Pokémon foi encontrado soma +1 de amizade (UPDATE_FRIENDSHIP_FROM_ITEM, pokemon.c:3990)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 7, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false, metLocation: "Route 1" }, seededRng(8)), null);
  (container as { campaigns?: unknown }).campaigns = { get: async () => ({ state: { map: "MAP_ROUTE1", flags: [] } }) };
  await bag.add("u1", "protein", 1);
  await useItemFromBag(container, "u1", "protein", 0);
  assert.equal((await pokemon.findById(owned.id))!.data.friendship, 76);
});

test("TM/HM: a compatibilidade vem antes de APRENDIDO, então quem sabe um golpe que a espécie não aprende por TM é NÃO APTO (CanMonLearnTMTutor)", async () => {
  const { container, game, bag, pokemon } = await setup();
  const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 129, level: 15, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(9)), null);
  await pokemon.update(owned.id, { moves: [{ move: "splash", pp: 40, ppUps: 0 }, { move: "surf", pp: 15, ppUps: 0 }] });
  const magikarp = (await pokemon.findById(owned.id))!.data;
  assert.equal(machineCheck(container, magikarp, "surf"), "cannot");
  await bag.add("u1", "hm03", 1);
  assert.match(textOf(await useItemFromBag(container, "u1", "hm03", 0)), /não é compatível/);
});

test("pedra de evolução: quem segura a Everstone aparece normal na escolha (EVO_MODE_ITEM_CHECK), mas usar não tem efeito", async () => {
  const { container, game, bag, pokemon } = await setup();
  const pikachu = createPokemon(data, { species: 25, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: "everstone" }, seededRng(10));
  const { owned } = await game.addPokemon("u1", pikachu, null);
  (container as { sprites?: unknown }).sprites = await SpriteRepository.load();
  const plain = pickerMon(container, { ...pikachu, heldItem: null }, "thunder-stone");
  assert.equal(pickerMon(container, pikachu, "thunder-stone").description, plain.description, "não aparece como Sem uso");
  assert.notEqual(pickerMon(container, pikachu, "fire-stone").description, plain.description, "a pedra errada continua Sem uso");
  await bag.add("u1", "thunder-stone", 1);
  await useItemFromBag(container, "u1", "thunder-stone", 0);
  assert.equal((await pokemon.findById(owned.id))!.data.species, 25);
  assert.equal((await bag.get("u1"))["thunder-stone"], 1);
});

test("desistir do golpe pergunta antes: \"Parar de tentar ensinar X?\" no menu de equipe (StopLearningMovePrompt) e \"Parar de aprender X?\" na cena de evolução (MVSTATE_ASK_CANCEL)", async () => {
  const { container, game, bag, pokemon } = await setup();
  (container as { campaigns?: unknown }).campaigns = { get: async () => ({ state: { flags: ["FLAG_SYS_NATIONAL_DEX"] } }) };
  const { owned: rattata } = await game.addPokemon("u1", createPokemon(data, { species: 19, level: 19, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(5)), null);
  await bag.add("u1", "rare-candy", 1);
  let text = textOf(await useItemFromBag(container, "u1", "rare-candy", 0));
  assert.match(text, new RegExp(`"custom_id":"learn:u1:${rattata.id}:stop"`));
  assert.doesNotMatch(text, new RegExp(`"learn:u1:${rattata.id}:-1"`), "o Não aprender não desiste direto");
  text = textOf(await askStopLearning(container, "u1", rattata.id));
  assert.match(text, /Parar de tentar ensinar \*\*Focus Energy\*\*\?/);
  assert.match(text, new RegExp(`"learn:u1:${rattata.id}:-1"`));
  assert.match(text, new RegExp(`"learn:u1:${rattata.id}:back"`));
  assert.equal((await pokemon.findById(rattata.id))!.data.moves.length, 4);
  text = textOf(await resumeMoveFlow(container, "u1", rattata.id));
  assert.match(text, /está tentando aprender \*\*Focus Energy\*\*/);
  text = textOf(await decideMove(container, "u1", rattata.id, -1));
  assert.match(text, /não aprendeu o golpe \*\*Focus Energy\*\*/);
  assert.match(text, /está evoluindo/);

  const { owned: nincada } = await game.addPokemon("u1", createPokemon(data, { species: 290, level: 19, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(9)), null);
  await bag.add("u1", "rare-candy", 1);
  await useItemFromBag(container, "u1", "rare-candy", 1);
  text = textOf(await decideEvolution(container, "u1", nincada.id, true));
  assert.match(text, /está tentando aprender \*\*Double Team\*\*/);
  text = textOf(await askStopLearning(container, "u1", nincada.id));
  assert.match(text, /Parar de aprender \*\*Double Team\*\*\?/);
  text = textOf(await decideMove(container, "u1", nincada.id, -1));
  assert.match(text, /não aprendeu \*\*Double Team\*\*\./);
  assert.doesNotMatch(text, /não aprendeu o golpe/);
});
