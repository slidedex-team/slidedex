import assert from "node:assert/strict";
import { test } from "node:test";
import { useItem } from "../../../commands/bag/use.js";
import type { Container } from "../../../core/container.js";
import { openDatabase } from "../../../db/client.js";
import { BagRepository } from "../../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../../db/saves.js";
import type { Pokeblock } from "../../../domain/battle/types.js";
import { evolutionTarget } from "../../../domain/evolution/evolution.js";
import { conditionOf, feedPokeblock } from "../../../domain/pokemon/condition.js";
import { createPokemon } from "../../../domain/pokemon/create.js";
import { EmojiRegistry } from "../../emojis/EmojiRegistry.js";
import { GameData } from "../../gamedata/GameData.js";
import { Translations } from "../../i18n/Translations.js";
import { SpriteRepository } from "../../sprites/SpriteRepository.js";
import { TrainerService } from "../../trainers/TrainerService.js";
import { openSession, saveSession, type Session } from "../service.js";
import { emeraldAct, emeraldScreen } from "./screens.js";
import { movePokeblock } from "./pokeblockData.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const block = (over: Partial<Pokeblock> = {}): Pokeblock => ({ color: "red", spicy: 10, dry: 0, sweet: 0, bitter: 0, sour: 0, feel: 20, ...over });
const mon = (species: number, over = {}) => ({ ...createPokemon(data, { species, level: 10, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }), ...over });

async function setup(blocks: Pokeblock[]) {
  const db = await openDatabase("file::memory:");
  const [trainers, pokemon, bag] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  await bag.add("u1", "pokeblock-case", 1);
  await game.addPokemon("u1", mon(252, { isEgg: true }), null);
  await game.addPokemon("u1", mon(349, { nature: "adamant" }), null);
  const session = (await openSession(container, "u1", "May", null)) as Session;
  Object.assign(session.state, { script: undefined, frames: [], pokeblocks: blocks });
  await saveSession(session);
  const open = async () => (await openSession(container, "u1", "May", null)) as Session;
  /** Um clique: age, guarda o save e abre de novo, como o play.ts. */
  const click = async (args: (string | number)[], values: string[] = []) => {
    const now = await open();
    const answer = await emeraldAct(now, args.map(String), values);
    await saveSession(now);
    return { answer, state: now.state, screen: JSON.stringify((await emeraldScreen(await open(), "")) ?? null) };
  };
  return { container, open, click };
}

test("Pokéblock Case: abre pela mochila, troca de ordem, joga fora e dá um Pokéblock que sobe a condição", () =>
  inRegion("hoenn", async () => {
    const { container, open, click } = await setup([block(), block({ color: "blue", spicy: 0, dry: 25 }), block({ color: "pink", spicy: 0, sweet: 12 })]);
    assert.match(JSON.stringify(await useItem(container, "u1", "May", null, "pokeblock-case")), /Veja na tela do jogo/);
    assert.deepEqual((await open()).state.script?.pause, { kind: "pokeblocks", where: "field" });

    await click(["swap"]);
    assert.match((await click(["go", 0])).screen, /No fim da lista/);
    const moved = await click(["sel"], ["3"]);
    assert.deepEqual(moved.state.pokeblocks!.map((entry) => entry.color), ["blue", "pink", "red"]);

    await click(["sel"], ["1"]);
    assert.match((await click(["toss"])).screen, /Jogar fora este/);
    assert.match((await click(["toss-yes"])).answer.notice!, /rosa foi jogado fora/);

    await click(["sel"], ["0"]);
    const choose = await click(["use"]);
    assert.match(choose.screen, /Quem vai comer/);
    assert.doesNotMatch(choose.screen, /Treecko/i, "o ovo não come");
    const feebas = (await container.pokemon.party("u1"))[1]!;
    await click(["ask", feebas.id]);
    const fed = await click(["feed", feebas.id]);
    assert.deepEqual(fed.state.pokeblocks!.map((entry) => entry.color), ["red"]);
    // Adamant não gosta de seco: 25 - 3 (25 / 10 arredondado)
    assert.deepEqual((await container.pokemon.findById(feebas.id))!.data.condition, { cool: 0, beauty: 22, cute: 0, smart: 0, tough: 0, sheen: 20 });
    assert.match(fed.screen, /de má vontade.*A BELEZA aumentou!/);

    await click(["back"]);
    assert.equal((await click(["no"])).state.script, undefined);
  }));

test("Pokéblock Case: com o SHEEN cheio ele não come, e sem Pokéblocks o estojo avisa", () =>
  inRegion("hoenn", async () => {
    const { container, click } = await setup([block()]);
    const feebas = (await container.pokemon.party("u1"))[1]!;
    await container.pokemon.update(feebas.id, { condition: { ...conditionOf(feebas.data), sheen: 255 } });
    await useItem(container, "u1", "May", null, "pokeblock-case");
    await click(["use"]);
    await click(["ask", feebas.id]);
    const full = await click(["feed", feebas.id]);
    assert.match(full.screen, /não quer comer mais/);
    assert.equal(full.state.pokeblocks!.length, 1);
    await click(["back"]);
    await click(["toss"]);
    assert.match((await click(["toss-yes"])).screen, /está vazio/);
  }));

test("dar um Pokéblock: a natureza, os limites e o Feebas que evolui com 170 de beleza", () => {
  const eat = (nature: string, before = {}, over = {}) => feedPokeblock({ nature: nature as "hardy", condition: { cool: 0, beauty: 0, cute: 0, smart: 0, tough: 0, sheen: 0, ...before } }, block(over));
  assert.equal(eat("hardy", {}, { spicy: 25 }).cool, 25);
  assert.equal(eat("adamant", {}, { spicy: 25 }).cool, 28);
  // o ardido que ela gosta pesa mais que o seco que não gosta: só o ardido muda
  const mixed = eat("adamant", {}, { spicy: 20, dry: 10 });
  assert.deepEqual([mixed.cool, mixed.beauty], [22, 10]);
  assert.deepEqual([eat("hardy", { cool: 250, sheen: 250 }).cool, eat("hardy", { cool: 250, sheen: 250 }).sheen], [255, 255]);
  const evolves = (beauty: number) => evolutionTarget(data, mon(349, { condition: { cool: 0, beauty, cute: 0, smart: 0, tough: 0, sheen: 99 } }), { kind: "level-up" });
  assert.notDeepEqual(evolves(169), evolves(170));
  assert.match(JSON.stringify(evolves(170)), /350/);
});

test("SwapPokeblockMenuItems: o escolhido entra na frente do outro", () => {
  const order = (from: number, to: number) => {
    const state = { pokeblocks: (["red", "blue", "pink", "green"] as const).map((color) => block({ color })) } as Parameters<typeof movePokeblock>[0];
    const at = movePokeblock(state, from, to);
    return [at, ...state.pokeblocks!.map((entry) => entry.color)];
  };
  assert.deepEqual(order(0, 2), [1, "blue", "red", "pink", "green"]);
  assert.deepEqual(order(3, 0), [0, "green", "red", "blue", "pink"]);
  assert.deepEqual(order(1, 2), [1, "red", "blue", "pink", "green"]);
});
