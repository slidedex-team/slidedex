import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { paths } from "../../shared/paths.js";
import { newGame, type CampaignState } from "../campaign/state.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import type { V2Payload } from "../ui/v2.js";
import { battleAction, continueIntro, startBattle } from "./BattleService.js";
import { findTrainers, startNpcBattle } from "./npcBattle.js";

const data = await GameData.load();
const hasAssets = existsSync(path.join(paths.assets, "battle"));
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const fileOf = (payload: V2Payload | undefined) => (payload?.files[0] as { name?: string } | undefined)?.name ?? "";

/** O save da campanha com a batalha em andamento (state.battle) e a OPTION da cena de batalha. */
async function setup(campaign: { state: CampaignState }) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, campaigns: { get: async () => campaign, badges: async () => Array.from({ length: 8 }, () => false), noteBattle: async () => {} } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const lead = createPokemon(data, { species: 9, level: 15, versionGroup: "firered-leafgreen", otId: (2 << 16) | 1, shiny: false }, seededRng(7));
  await pokemon.update((await game.addPokemon("u1", lead, null)).owned.id, { moves: [{ move: "tackle", pp: 35, ppUps: 0 }] });
  return container;
}

function wildSpawn(): ActiveSpawn {
  const pokemon = createPokemon(data, { species: 129, level: 60, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(11));
  return { guildId: "g", channelId: "c", region: "kanto", versionGroup: "firered-leafgreen", species: data.species(129)!, pokemon, spawnedAt: Date.now() };
}

const campaignOf = (battle: CampaignState["battle"], off: boolean) => ({ state: { ...newGame(), ...(battle ? { battle } : {}), options: { battleSceneOff: off } } });

test("Cena de batalha DESLIGADA: a batalha selvagem da campanha manda o turno só na imagem parada; LIGADA volta o GIF", { skip: !hasAssets }, async () => {
  const campaign = campaignOf({ kind: "wild", early: false }, true);
  const container = await setup(campaign);
  const started = await startBattle(container, "u1", wildSpawn(), "c");
  assert.ok("payload" in started);
  // a entrada (a bola do jogador e a caixa de PS) continua animada, como no jogo com a cena desligada
  assert.equal(fileOf(started.payload), "batalha.gif");
  const off = await battleAction(container, "u1", { kind: "move", index: 0 });
  assert.equal(fileOf(off), "batalha.png");
  assert.doesNotMatch(textOf(off!), /Rever o turno/);
  campaign.state.options = { battleSceneOff: false };
  const on = await battleAction(container, "u1", { kind: "move", index: 0 });
  assert.equal(fileOf(on), "batalha.gif");
});

test("Cena de batalha DESLIGADA não vale fora da campanha (batalha do chat continua animada)", { skip: !hasAssets }, async () => {
  const container = await setup(campaignOf(undefined, true));
  await startBattle(container, "u1", wildSpawn(), "c");
  assert.equal(fileOf(await battleAction(container, "u1", { kind: "move", index: 0 })), "batalha.gif");
});

test("Cena de batalha DESLIGADA: contra Treinador a abertura anima e os golpes vêm parados", { skip: !hasAssets }, async () => {
  const campaign = campaignOf({ kind: "trainer", early: false }, true);
  const container = await setup(campaign);
  const [brock] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_BROCK");
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: 0x5eed });
  assert.ok("row" in started);
  assert.equal(fileOf(await continueIntro(container, "u1")), "batalha.gif");
  assert.equal(fileOf(await battleAction(container, "u1", { kind: "move", index: 0 })), "batalha.png");
  campaign.state.options = { battleSceneOff: false };
  assert.equal(fileOf(await battleAction(container, "u1", { kind: "move", index: 0 })), "batalha.gif");
});
