import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { hpOf } from "../trainers/presentParty.js";
import { fieldActions, useFieldAction } from "./field.js";
import { abilitiesOf, buildScreen, openSession, type Session } from "./service.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const zero: Rng = { next32: () => 0 } as Rng;

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const add = async (species: number, level: number, move?: string) => {
    const mon = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null });
    if (move) mon.moves[0] = { move, pp: 10, ppUps: 0 };
    return (await game.addPokemon("u1", mon, null)).owned;
  };
  const chansey = await add(113, 30, "soft-boiled");
  const pikachu = await add(25, 20);
  const rattata = await add(19, 20);
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  session.state.script = undefined;
  session.state.map = "MAP_ROUTE1";
  return { container, session, chansey, pikachu, rattata };
}

const hp = async (container: Container, id: number) => hpOf(container, (await container.pokemon.findById(id))!.data);

test("Softboiled: o Chansey passa 1/5 do HP máximo dele para quem está ferido (SetUpFieldMove_SoftBoiled, PartyMenuModifyHP)", async () => {
  const { container, session, chansey, pikachu, rattata } = await setup();
  await container.pokemon.update(pikachu.id, { hp: 1 });
  session.host.abilities = await abilitiesOf(container, "u1", session.state);
  const keys = fieldActions(session.host).map((action) => action.key);
  assert.ok(keys.includes("f:soft-boiled:" + chansey.id + ":" + pikachu.id), "o Pikachu ferido recebe");
  assert.ok(!keys.some((key) => key.endsWith(":" + rattata.id)), "o Rattata com HP cheio não");
  const before = await hp(container, chansey.id);
  const share = Math.floor(before.maxHp / 5);
  await useFieldAction(session.host, "f:soft-boiled:" + chansey.id + ":" + pikachu.id, zero);
  assert.equal((await hp(container, chansey.id)).hp, before.hp - share);
  const after = await hp(container, pikachu.id);
  assert.equal(after.hp, Math.min(after.maxHp, 1 + share));
  assert.match(session.state.frames.at(-1)!.text, new RegExp("recuperou " + (after.hp - 1) + " de HP"));
});

test("Softboiled: sem mais de 1/5 do HP, ou com quem recebe desmaiado, não aparece (CantUseSoftboiledOnMon)", async () => {
  const { container, session, chansey, pikachu, rattata } = await setup();
  await container.pokemon.update(pikachu.id, { hp: 0 });
  await container.pokemon.update(rattata.id, { hp: 1 });
  session.host.abilities = await abilitiesOf(container, "u1", session.state);
  const keys = fieldActions(session.host).map((action) => action.key);
  assert.deepEqual(keys.filter((key) => key.startsWith("f:soft-boiled")), ["f:soft-boiled:" + chansey.id + ":" + rattata.id], "o Pikachu desmaiado não recebe");
  const { maxHp } = await hp(container, chansey.id);
  await container.pokemon.update(chansey.id, { hp: Math.floor(maxHp / 5) });
  session.host.abilities = await abilitiesOf(container, "u1", session.state);
  assert.ok(!fieldActions(session.host).some((action) => action.key.startsWith("f:soft-boiled")), "com 1/5 do HP ou menos o Chansey não dá");
  assert.equal(await session.host.shareHp?.(chansey.id, rattata.id), undefined, "e o host também recusa");
});

test("Softboiled na equipe toda: o Menu passa de 25 opções, e o Ver mais mostra as que faltam (Opções e Ajuda)", async () => {
  const { container, session } = await setup();
  for (let slot = 3; slot < 6; slot++) await container.game.addPokemon("u1", createPokemon(data, { species: 113, level: 30, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }), null);
  for (const owned of await container.game.party("u1")) await container.pokemon.update(owned.id, { hp: hpOf(container, owned.data).maxHp - 1, moves: [{ move: "soft-boiled", pp: 10, ppUps: 0 }] });
  const values = async (field: number) => {
    const found: string[] = [];
    const visit = (node: { custom_id?: string; options?: { value: string }[]; components?: unknown[] }) => {
      if (node.custom_id === "jg:u1:field") found.push(...node.options!.map((option) => option.value));
      for (const child of node.components ?? []) visit(child as typeof node);
    };
    for (const component of (await buildScreen(session, { more: { field } })).components) visit((component as unknown as { toJSON(): never }).toJSON());
    return found;
  };
  session.host.abilities = await abilitiesOf(container, "u1", session.state);
  const [first, second] = [await values(0), await values(1)];
  assert.equal(first.length, 25);
  assert.equal(first.at(-1), "mais:1");
  const all = [...first.slice(0, -1), ...second.slice(0, -1)];
  assert.equal(all.filter((key) => key.startsWith("f:soft-boiled")).length, 30, "seis que dão, cinco que recebem de cada um");
  assert.deepEqual(all.slice(-2), ["f:options", "f:help"]);
  assert.equal(new Set(all).size, all.length);
});
