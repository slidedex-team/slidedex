import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../../db/client.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PLAY_GAP_MS, TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { estimateOldPlayTimes, estimatePlayMs } from "./playTime.js";
import { newGame } from "./state.js";

test("tempo de jogo estimado pelo marco mais adiantado: em Cerulean com a 1ª insígnia são 2h10", () => {
  assert.equal(estimatePlayMs({ flags: [] }), 0);
  assert.equal(estimatePlayMs({ flags: ["FLAG_WORLD_MAP_VIRIDIAN_CITY", "FLAG_WORLD_MAP_PEWTER_CITY", "FLAG_BADGE01_GET", "FLAG_WORLD_MAP_CERULEAN_CITY"] }), 130 * 60_000);
  assert.equal(estimatePlayMs({ flags: ["FLAG_SYS_GAME_CLEAR"] }), 18 * 3_600_000);
});

test("relógio: o save antigo ganha a estimativa uma vez (sem baixar quem já tem mais); save novo e pausas longas não contam", async () => {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const campaigns = new CampaignRepository(db);
  for (const [userId, trainerId] of [["old", 1], ["veteran", 2], ["new", 3]] as const) await trainers.create(userId, { trainerId, secretId: trainerId }, { gender: "male", clockOffset: 0 });
  const { playClock: _, ...old } = newGame();
  await campaigns.save("old", { ...old, flags: [...old.flags, "FLAG_WORLD_MAP_CERULEAN_CITY"] });
  await campaigns.save("veteran", { ...old, flags: [...old.flags, "FLAG_WORLD_MAP_VIRIDIAN_CITY"] });
  await trainers.raisePlayMs("veteran", 3 * 3_600_000);
  await campaigns.save("new", { ...newGame(), flags: [...newGame().flags, "FLAG_WORLD_MAP_CERULEAN_CITY"] });
  assert.equal(await estimateOldPlayTimes({ campaigns, trainers }), 2);
  assert.equal((await trainers.find("old"))!.playMs, 130 * 60_000);
  assert.equal((await trainers.find("veteran"))!.playMs, 3 * 3_600_000, "quem já tem mais tempo não perde nada");
  assert.equal((await trainers.find("new"))!.playMs, 0, "save novo: só o relógio");
  assert.equal((await campaigns.get("old"))!.state.playClock, true);
  assert.equal((await campaigns.get("old"))!.state.map, old.map, "o resto do save fica igual");
  assert.equal(await estimateOldPlayTimes({ campaigns, trainers }), 0, "só uma vez");

  await trainers.touch("new", 1_000_000);
  await trainers.touch("new", 1_000_000 + 4 * 60_000);
  assert.equal((await trainers.find("new"))!.playMs, 4 * 60_000, "4 minutos sem clicar (lendo, andando) contam");
  await trainers.touch("new", 1_000_000 + 4 * 60_000 + PLAY_GAP_MS + 1);
  assert.equal((await trainers.find("new"))!.playMs, 4 * 60_000, "passou da pausa: saiu do jogo");
});

test("relógio ao ligar: só os saves sem a estimativa vêm do banco (sem carregar todos)", async () => {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const repo = new CampaignRepository(db);
  const campaigns = Object.assign(Object.create(repo) as CampaignRepository, { all: async () => assert.fail("carregou todos os saves") });
  for (const [userId, trainerId] of [["old", 1], ["new", 2]] as const) await trainers.create(userId, { trainerId, secretId: trainerId }, { gender: "male", clockOffset: 0 });
  const { playClock: _, ...old } = newGame();
  await repo.save("old", { ...old, flags: [...old.flags, "FLAG_WORLD_MAP_CERULEAN_CITY"] });
  await repo.save("new", newGame());
  assert.equal(await estimateOldPlayTimes({ campaigns, trainers }), 1);
  assert.equal((await trainers.find("old"))!.playMs, 130 * 60_000);
  assert.equal(await estimateOldPlayTimes({ campaigns, trainers }), 0, "só uma vez");
});
