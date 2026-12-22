import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Collection } from "discord.js";
import sharp from "sharp";
import type { Container } from "../../core/container.js";
import { trackBusy } from "../../core/interactions/busy.js";
import type { ComponentInteraction } from "../../core/interactions/types.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { startBattle } from "../../modules/battle/BattleService.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { battleButton } from "./battle.js";
import { until } from "../../testing/until.js";

const data = await GameData.load();

test("botão do golpe: o turno começa junto com a ampulheta, e a tela nova chega depois dela", async () => {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const events: string[] = [];
  const watched = Object.assign(Object.create(battles) as BattleRepository, {
    get: (userId: string) => (events.push("turno"), battles.get(userId)),
  });
  const container = { gameData: data, trainers, pokemon, bag, battles: watched, game, emojis: new EmojiRegistry() } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  await game.addPokemon("u1", createPokemon(data, { species: 4, level: 40, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(7)), null);
  const foe = createPokemon(data, { species: 16, level: 30, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(11));
  await startBattle(container, "u1", { guildId: "g", channelId: "c", region: "kanto", versionGroup: "firered-leafgreen", species: data.species(16)!, pokemon: foe, spawnedAt: Date.now() }, "c");
  events.length = 0;

  const card = { type: 17, components: [{ type: 12, items: [{ media: { url: "https://cdn.test/attachments/9/1/batalha.png" } }] }, { type: 1, components: [{ type: 2, custom_id: "bt:u1:move:0" }] }] };
  const interaction = {
    user: { id: "u1" },
    deferred: false,
    replied: false,
    message: { id: "m1", attachments: new Collection(), components: [{ toJSON: () => card }] },
    isStringSelectMenu: () => false,
    async deferUpdate() {
      await sleep(5);
      interaction.deferred = true;
    },
    async editReply(payload: { files?: { name?: string }[] }) {
      await sleep(5);
      events.push("edição " + (payload.files?.map((file) => file.name).join(",") ?? ""));
    },
    update: async () => undefined,
    reply: async () => undefined,
    followUp: async () => undefined,
    showModal: async () => undefined,
    webhook: { editMessage: async () => undefined },
  };
  const png = await sharp({ create: { width: 60, height: 40, channels: 4, background: "#3a7" } }).png().toBuffer();
  // o download da imagem atual só termina quando o turno já começou (antes, o turno esperava a ampulheta inteira)
  const download = async () => {
    await until(() => events.includes("turno"));
    events.push("baixou");
    return png;
  };
  const busy = trackBusy(interaction as unknown as ComponentInteraction, undefined, download);
  await battleButton.execute(interaction as unknown as ComponentInteraction, ["u1", "move", "0"], container);
  await busy.finish();
  const edits = events.filter((event) => event.startsWith("edição"));
  assert.equal(events[0], "turno");
  assert.match(edits[0]!, /^edição carregando-batalha\.png$/);
  assert.match(edits[1]!, /^edição batalha\.(gif|png)$/);
  assert.equal(edits.length, 2);
});
