import assert from "node:assert/strict";
import { test } from "node:test";
import { newGame } from "../../modules/campaign/state.js";
import { closeDatabase, openDatabase, readPem, withoutSslMode } from "../client.js";
import { BagRepository } from "./BagRepository.js";
import { CampaignRepository } from "./CampaignRepository.js";
import { MissionRepository } from "./MissionRepository.js";
import { PokedexRepository } from "./PokedexRepository.js";
import { TeamBattleRepository } from "./TeamBattleRepository.js";
import { LINK_BATTLE_STAT_MAX, TrainerRepository } from "./TrainerRepository.js";

const A = "111111111111111111";
const B = "222222222222222222";

test("Postgres: as consultas no save (json) acham quem está no mapa, viajando e esperando no Cable Club", async () => {
  const db = await openDatabase("memory:");
  try {
    const trainers = new TrainerRepository(db);
    const campaigns = new CampaignRepository(db);
    for (const id of [A, B]) await trainers.create(id, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    const a = { ...newGame(), map: "MAP_CERULEAN_CITY", pcItems: { potion: 1, "x-attack": 2, antidote: 3 } };
    const b = { ...newGame(), map: "MAP_ROUTE4", travel: { scene: { map: "MAP_CERULEAN_CITY" } }, journey: { key: "k" }, script: { pause: { kind: "link", waiting: [A] } } };
    delete (a as { playClock?: boolean }).playClock;
    await campaigns.save(A, a);
    await campaigns.save(B, b as unknown as typeof a);
    assert.deepEqual((await campaigns.onMap("MAP_CERULEAN_CITY")).map((row) => row.userId).sort(), [A, B]);
    assert.deepEqual((await campaigns.onMap("MAP_ROUTE4")).map((row) => row.userId), [B]);
    assert.deepEqual((await campaigns.traveling()).map((row) => row.userId), [B]);
    assert.deepEqual((await campaigns.linkInvites(A)).map((row) => row.userId), [B]);
    assert.deepEqual(await campaigns.linkInvites(B), []);
    // só esse campo muda, e as chaves continuam na ordem do save (o PC de itens mostra nessa ordem)
    await campaigns.markPlayClock(A);
    const saved = (await campaigns.get(A))!.state;
    assert.equal(saved.playClock, true);
    assert.deepEqual(Object.keys(saved.pcItems ?? {}), ["potion", "x-attack", "antidote"]);
    assert.deepEqual({ ...saved, playClock: undefined }, { ...a, playClock: undefined });
    await campaigns.noteBattle(A, { victory: true, blackout: false });
    assert.deepEqual((await campaigns.get(A))!.state.battleResult, { victory: true, blackout: false });
  } finally {
    await closeDatabase(db);
  }
});

test("Postgres: tempo de jogo, dinheiro e placar link com LEAST/GREATEST (números de ms cabem)", async () => {
  const db = await openDatabase("memory:");
  try {
    const trainers = new TrainerRepository(db);
    await trainers.create(A, { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
    const t0 = 1_797_565_099_557;
    await trainers.touch(A, t0);
    await trainers.touch(A, t0 + 60_000);
    assert.equal((await trainers.find(A))?.playMs, 60_000);
    await trainers.creditTravel(A, t0, t0 + 90_000);
    assert.equal((await trainers.find(A))?.playMs, 90_000);
    assert.equal((await trainers.find(A))?.lastActiveAt, t0 + 90_000);
    await trainers.raisePlayMs(A, 3_000_000_000);
    assert.equal((await trainers.find(A))?.playMs, 3_000_000_000);
    await trainers.earn(A, 5_000_000);
    assert.equal((await trainers.find(A))?.money, 999_999);
    assert.equal(await trainers.spend(A, 1_000_000), false);
    assert.equal(await trainers.spend(A, 999), true);
    await db.execute(`UPDATE trainers SET link_wins = ${LINK_BATTLE_STAT_MAX}`);
    await trainers.addLinkBattle([A], "win");
    assert.equal((await trainers.find(A))?.linkWins, LINK_BATTLE_STAT_MAX);
    await new PokedexRepository(db).markSeen(A, [16, 25]);
    await new PokedexRepository(db).markCaught(A, [25]);
    const [stats] = await trainers.rankingStats(A);
    assert.equal(stats?.seen, 2);
    assert.equal(stats?.caught, 1);
    assert.equal(stats?.playMs, 3_000_000_000);
    assert.equal(stats?.female, true);
  } finally {
    await closeDatabase(db);
  }
});

test("Postgres: mochila, missões e salas de batalha entre jogadores", async () => {
  const db = await openDatabase("memory:");
  try {
    await new TrainerRepository(db).create(A, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    const bag = new BagRepository(db);
    await bag.add(A, "potion", 990);
    await bag.add(A, "potion", 20);
    assert.equal((await bag.get(A)).potion, 999);
    await bag.add(A, "antidote", 2);
    await bag.consume(A, { potion: 1000, antidote: 1 });
    assert.deepEqual(await bag.get(A), { antidote: 1 });
    assert.equal(await bag.take(A, "antidote", 2), false);
    assert.equal(await bag.take(A, "antidote", 1), true);
    assert.deepEqual(await bag.get(A), {});

    const missions = new MissionRepository(db);
    await missions.save(A, "d:2026-12-17", { progress: { walk: 3 }, done: ["a", "b"] });
    await missions.save(A, "w:2026-12-14", { progress: {}, done: ["c"] });
    assert.equal(await missions.completed(A), 3);
    assert.equal(await missions.completed(B), 0);

    const rooms = new TeamBattleRepository(db);
    await rooms.save({ id: "x", guildId: "g", channelId: "c", messageId: null, status: "lobby", versionGroup: "firered-leafgreen", players: [{ userId: A, name: "A", side: "player", picks: [] }], state: null, log: [], updatedAt: new Date() });
    assert.equal((await rooms.findByUser(A))?.id, "x");
    assert.equal(await rooms.findByUser(B), undefined);
  } finally {
    await closeDatabase(db);
  }
});

test("conexão: a URL perde o sslmode (o ssl vai como objeto) e os certificados aceitam PEM, \\n escrito ou base64", () => {
  assert.equal(withoutSslMode("postgresql://u:p@host:5432/db?sslmode=require&x=1"), "postgresql://u:p@host:5432/db?x=1");
  const pem = "-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----";
  assert.equal(readPem(pem), pem);
  assert.equal(readPem(pem.replace(/\n/g, "\\n")), pem);
  assert.equal(readPem(Buffer.from(pem).toString("base64")), pem);
  assert.equal(readPem(""), undefined);
});
