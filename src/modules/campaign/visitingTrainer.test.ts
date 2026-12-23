import assert from "node:assert/strict";
import { test } from "node:test";
import type { Guild } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../db/saves.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { npcMeta, startEReaderBattle } from "../battle/npcBattle.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { frontierData } from "./emerald/frontierData.js";
import { MEMBER_NAMES_MAX, memberName, memberNamesSize, visitingTrainer } from "./service.js";
import { newGame, newHoennGame } from "./state.js";

test("Seven Island: o visitante do dia sai de quem tem save sem carregar todos os saves, e é o mesmo de antes", async () => {
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const repo = new CampaignRepository(db);
  const ids = ["105", "210", "333", "471", "520", "699"];
  for (const [index, userId] of ["me", ...ids].entries()) {
    await trainers.create(userId, { trainerId: index + 1, secretId: 1 }, { gender: userId === "333" ? "female" : "male", clockOffset: 0 });
    await repo.save(userId, { ...newGame(), profile: ["OLÁ", "AMIGO", "", ""] } as never);
  }
  const strong = new Set(["333", "520"]);
  const members = new Set(["me", "333", "520", "699"]);
  const party = async (userId: string) => Array.from({ length: strong.has(userId) ? 3 : 1 }, () => ({ data: { isEgg: false } }));
  const guild = { id: "g", members: { cache: new Map(), fetch: async ({ user }: { user: string }) => (members.has(user) ? { user: { username: "n" + user } } : undefined) } } as unknown as Guild;
  const noAll = Object.assign(Object.create(repo) as CampaignRepository, { all: async () => assert.fail("carregou todos os saves") });
  const container = { campaigns: noAll, pokemon: { party }, trainers } as unknown as Container;
  const now = Date.UTC(2026, 11, 21, 15);
  // o mesmo sorteio de antes: a lista em ordem de id, começando pelo do dia e indo até o primeiro com 3 Pokémon e no servidor
  const seed = [..."me"].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, Math.floor(now / 86_400_000));
  const start = seed % ids.length;
  const expected = Array.from({ length: ids.length }, (_, step) => ids[(start + step) % ids.length]!).find((id) => strong.has(id) && members.has(id));
  const visitor = await visitingTrainer(container, "me", guild, now);
  assert.equal(visitor?.userId, expected);
  assert.equal(visitor?.name, "n" + expected);
  assert.equal(visitor?.female, expected === "333");
});

test("nome no servidor: o cache de quem é membro tem limite (o bot ligado por semanas não junta todo mundo de todos os servidores)", async () => {
  const guild = { id: "g-cache", members: { cache: new Map(), fetch: async ({ user }: { user: string }) => ({ user: { username: "n" + user } }) } } as unknown as Guild;
  for (let index = 0; index < MEMBER_NAMES_MAX + 50; index++) await memberName(guild, "u" + index);
  assert.ok(memberNamesSize() <= MEMBER_NAMES_MAX);
  assert.equal(await memberName(guild, "u" + (MEMBER_NAMES_MAX + 49)), "nu" + (MEMBER_NAMES_MAX + 49), "o recente continua certo");
});

test("o visitante traz a equipe do save da região de quem o recebe: Red ou Leaf em Seven Island, a classe da Battle Tower em Sootopolis", async () => {
  const data = await GameData.load();
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const campaigns = new CampaignRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, battles, game, campaigns, emojis: new EmojiRegistry() } as unknown as Container;
  const guild = { id: "g-visita", members: { cache: new Map(), fetch: async ({ user }: { user: string }) => ({ user: { username: "n" + user } }) } } as unknown as Guild;
  const teams = { kanto: [1, 4, 7], hoenn: [252, 255, 258] } as const;
  for (const region of ["kanto", "hoenn"] as const) {
    await inRegion(region, async () => {
      for (const [index, userId] of ["eu", "ana"].entries()) {
        await game.register(userId, { trainerId: index + 1, secretId: 2 }, { gender: userId === "ana" ? "female" : "male", clockOffset: 0 });
        await campaigns.save(userId, region === "hoenn" ? newHoennGame() : newGame());
        for (const species of teams[region]) await game.addPokemon(userId, createPokemon(data, { species, level: 20, versionGroup: region === "hoenn" ? "emerald" : "firered-leafgreen", otId: 1 }, seededRng(species)), null);
      }
    });
  }
  // só em Kanto: em Hoenn ele não é visitante de ninguém
  await trainers.create("bia", { trainerId: 9, secretId: 2 }, { gender: "male", clockOffset: 0 });
  await campaigns.save("bia", newGame());
  for (const region of ["kanto", "hoenn"] as const) {
    await inRegion(region, async () => {
      const visitor = (await visitingTrainer(container, "eu", guild))!;
      assert.equal(visitor.userId, "ana");
      const partyIds = (await game.party("eu")).map((owned) => owned.id);
      const started = await startEReaderBattle(container, { userId: "eu", playerName: "Eu", guildId: "g", channelId: "c", visitor, partyIds, seed: 3 });
      assert.ok("row" in started);
      const meta = npcMeta(started.row.state);
      const saved = JSON.parse(started.row.state) as { trainers: { party: { species: number }[] }[] };
      const parties = Object.values(saved.trainers).map((trainer) => trainer.party.map((mon) => mon.species));
      assert.ok(parties.every((party) => party.every((species) => (teams[region] as readonly number[]).includes(species))), JSON.stringify(parties));
      const own = frontierData().classes[visitor.facilityClass ?? ""];
      if (region === "kanto") assert.deepEqual([visitor.facilityClass, meta.versionGroup, meta.name, meta.pic, meta.background], [undefined, "firered-leafgreen", "nana", "leaf", "link"]);
      else {
        assert.equal(visitor.facilityClass, frontierData().towerClasses.female[4]);
        assert.deepEqual([meta.versionGroup, meta.pic, meta.background], ["emerald", own!.pic, "stadium-battle-frontier"]);
        assert.match(meta.name, /^\S.* nana$/);
      }
    });
  }
});
