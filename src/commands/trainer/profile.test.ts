import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { newGame } from "../../modules/campaign/state.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { EGG_ICON } from "../../modules/trainers/presentParty.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { trainerCardInput } from "./profile.js";

const data = await GameData.load();
const sprites = await SpriteRepository.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const game = new TrainerService(data, trainers, pokemon, new BagRepository(db));
  const campaigns = new CampaignRepository(db);
  const container = { gameData: data, sprites, trainers, pokemon, game, campaigns } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  return { container, campaigns, trainer: (await trainers.find("u1"))! };
}

test("Cartão de Treinador (FRLG): a 4ª estrela vem dos recordes do Dodrio (200) e do Pokémon Jump (200)", async () => {
  const { container, campaigns, trainer } = await setup();
  const state = newGame();
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  state.minigames = { dodrio: { berriesPicked: 200, bestScore: 0, berriesPickedInRow: 0 }, pokemonJump: { jumpsInRow: 199, bestScore: 0, excellentsInRow: 0 } };
  await campaigns.save("u1", state);
  assert.equal((await trainerCardInput(container, trainer, "Leaf", null, "front")).input.stars, 1, "199 pulos seguidos ainda não contam");
  state.minigames.pokemonJump!.jumpsInRow = 200;
  await campaigns.save("u1", state);
  // TrainerCard_GenerateCardForLinkPlayer (trainer_card.c:886): berriesPicked >= 200 && jumpsInRow >= 200
  assert.equal((await trainerCardInput(container, trainer, "Leaf", null, "front")).input.stars, 2);
});

test("Cartão de Treinador (FRLG): o verso tem os adesivos do Sticker Man e a foto do Game Corner com o tom", async () => {
  const { container, campaigns, trainer } = await setup();
  const state = newGame();
  Object.assign(state.vars, {
    VAR_HOF_BRAG_STATE: 2,
    VAR_EGG_BRAG_STATE: 0,
    VAR_LINK_WIN_BRAG_STATE: 4,
    VAR_TRAINER_CARD_MON_ICON_1: 25,
    VAR_TRAINER_CARD_MON_ICON_2: 412,
    VAR_TRAINER_CARD_MON_ICON_TINT_IDX: 3,
  });
  await campaigns.save("u1", state);
  const { back } = (await trainerCardInput(container, trainer, "Leaf", null, "back")).input;
  assert.deepEqual(back?.stickers, [2, 0, 4]);
  assert.equal(back?.iconTint, "sepia");
  assert.equal(back?.icons?.length, 6);
  assert.equal(back?.icons?.[0], sprites.iconPath(sprites.find("25")!));
  assert.equal(back?.icons?.[1], EGG_ICON);
  assert.deepEqual(back?.icons?.slice(2), [null, null, null, null]);
});

test("Cartão de Treinador (FRLG): a foto do Game Corner mostra o Unown na forma guardada (MailSpeciesToIconSpecies)", async () => {
  const { container, campaigns, trainer } = await setup();
  const state = newGame();
  Object.assign(state.vars, { VAR_TRAINER_CARD_MON_ICON_1: 30001, VAR_TRAINER_CARD_MON_ICON_2: 30000, VAR_TRAINER_CARD_MON_ICON_3: 30027 });
  await campaigns.save("u1", state);
  const { back } = (await trainerCardInput(container, trainer, "Leaf", null, "back")).input;
  assert.notEqual(sprites.find("201", "b"), sprites.find("201"));
  assert.equal(back?.icons?.[0], sprites.iconPath(sprites.find("201", "b")!));
  assert.equal(back?.icons?.[1], sprites.iconPath(sprites.find("201")!));
  assert.equal(back?.icons?.[2], sprites.iconPath(sprites.find("201", "question")!));
});

test("Cartão de Treinador: a estreia no Hall da Fama vem de GAME_STAT_FIRST_HOF_PLAY_TIME, não do time mais velho guardado", async () => {
  const { container, campaigns, trainer } = await setup();
  const state = newGame();
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  state.hallOfFame = [{ at: "2026-01-01T00:00:00.000Z", playMs: 9_000_000, mons: [] }];
  state.vars.SLIDEDEX_STAT_FIRST_HOF_PLAY_MS = 3_723_000;
  await campaigns.save("u1", state);
  const { back } = (await trainerCardInput(container, trainer, "Leaf", null, "back")).input;
  assert.deepEqual(back?.hallOfFameDebut, { hours: 1, minutes: 2, seconds: 3 });
});

test("Cartão de Treinador (FRLG): o verso mostra as trocas, a Union Room e o Berry Crush contados (GetCappedGameStat)", async () => {
  const { container, campaigns, trainer } = await setup();
  const state = newGame();
  Object.assign(state.vars, { SLIDEDEX_STAT_POKEMON_TRADES: 3, SLIDEDEX_STAT_UNION_ROOM: 7, SLIDEDEX_STAT_BERRY_CRUSH: 2 });
  await campaigns.save("u1", state);
  const { back } = (await trainerCardInput(container, trainer, "Leaf", null, "back")).input;
  assert.equal(back?.trades, 3);
  assert.equal(back?.unionRoom, 7);
  assert.equal(back?.berryCrush, 2);
});
