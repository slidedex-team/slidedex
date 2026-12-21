import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { eggHatchStage } from "../../modules/campaign/condition.js";
import { newGame } from "../../modules/campaign/state.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import status from "./status.js";

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);
const ME = "100000000000000001";

type Sent = { content?: string; components: { toJSON(): unknown }[] };
const textOf = (payload: Sent) => (payload.content ?? "") + JSON.stringify(payload.components.map((part) => part.toJSON()));

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const campaigns = new CampaignRepository(db);
  const container = { gameData: data, text, sprites, trainers, pokemon, bag, game, campaigns, emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, logger: { info() {}, warn() {} } } as unknown as Container;
  await game.register(ME, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const run = async () => {
    const replies: string[] = [];
    const message = { author: { id: ME, username: "ash" }, guildId: null, reply: async (payload: Sent) => (replies.push(textOf(payload)), { edit: async () => undefined }) };
    await status.execute({ message, args: [], prefix: ".", container } as never);
    return replies.join("\n");
  };
  return { container, game, pokemon, campaigns, run };
}

test("estado: o texto do ovo segue o resumo do jogo (ciclos que faltam)", () => {
  assert.deepEqual([50, 41, 40, 11, 10, 6, 5, 0].map(eggHatchStage), [0, 0, 1, 1, 2, 2, 3, 3]);
});

test("estado: só o que vale agora (Repel, veneno com o próximo passo, desmaiado, ovo e Safari Zone)", async () => {
  const { game, pokemon, campaigns, run } = await setup();
  assert.match(await run(), /ainda não começou o jogo/);
  for (const [i, dex] of [1, 4, 7].entries()) await game.addPokemon(ME, createPokemon(data, { species: dex, level: 5 + i, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(i + 1)), null);
  const [bulba, charm, squirt] = await game.party(ME);
  await pokemon.update(bulba!.id, { status: "poison", hp: 7 });
  await pokemon.update(charm!.id, { hp: 0 });
  await pokemon.update(squirt!.id, { isEgg: true, friendship: 4 });
  const { owned: boxed } = await game.addPokemon(ME, createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(9)), null);
  await pokemon.setPartySlot(boxed.id, null);
  const state = newGame();
  state.vars.VAR_REPEL_STEP_COUNT = 37;
  state.options = { ...(state.options ?? {}), autoRepel: true };
  state.lastRepel = { item: "super-repel", steps: 200 };
  state.stepCounters = { poison: 3, happiness: 0 };
  state.flags.push("FLAG_SYS_SAFARI_MODE");
  state.vars.SLIDEDEX_SAFARI_BALLS = 21;
  state.vars.SLIDEDEX_SAFARI_STEPS = 120;
  state.daycare = { pokemonId: boxed.id, steps: 512 };
  await campaigns.save(ME, state);
  const shown = await run();
  assert.match(shown, /Repel\*\* ativo: faltam 37 passos · quando acabar, usa outro/);
  assert.match(shown, /Super Repel/);
  assert.match(shown, /envenenado/);
  assert.match(shown, /o próximo em 2 passos/);
  assert.match(shown, /desmaiado/);
  assert.match(shown, /já está quase chocando/);
  assert.match(shown, /21 Safari Balls · faltam 480 passos/);
  assert.ok(!shown.includes("Pikachu") && !shown.includes("Squirtle"), "quem está bem (e quem está na Day-Care) não aparece");
  assert.ok(!shown.includes("—"), "sem travessão longo");
  state.vars.VAR_REPEL_STEP_COUNT = 0;
  state.flags = state.flags.filter((flag) => flag !== "FLAG_SYS_SAFARI_MODE");
  await campaigns.save(ME, state);
  await pokemon.update(bulba!.id, { status: null });
  await pokemon.update(charm!.id, { hp: 20 });
  await pokemon.update(squirt!.id, { isEgg: false });
  assert.match(await run(), /Nada valendo agora/);
});
