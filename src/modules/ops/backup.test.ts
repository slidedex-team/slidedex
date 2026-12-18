import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { closeDatabase, openDatabase } from "../../db/client.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { importSnapshot, type Snapshot } from "../../db/transfer.js";
import { newGame } from "../campaign/state.js";
import { Backups, nextBackupAt } from "./backup.js";

test("backup diário às 4h de Brasília (7h UTC)", () => {
  assert.equal(nextBackupAt(new Date("2026-12-16T05:00:00Z")).toISOString(), "2026-12-16T07:00:00.000Z");
  assert.equal(nextBackupAt(new Date("2026-12-16T07:00:00Z")).toISOString(), "2026-12-17T07:00:00.000Z");
  assert.equal(nextBackupAt(new Date("2026-12-31T23:00:00Z")).toISOString(), "2027-01-01T07:00:00.000Z");
});

test("backup: o banco inteiro num JSON compactado, que volta num banco vazio igual, e só os últimos ficam", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-backup-"));
  const db = await openDatabase("memory:");
  const restored = await openDatabase("memory:");
  try {
    const trainers = new TrainerRepository(db);
    const campaigns = new CampaignRepository(db);
    await trainers.create("123456789012345678", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    const state = { ...newGame(), pcItems: { potion: 1, "x-attack": 2, antidote: 3 } };
    await campaigns.save("123456789012345678", state);
    let clock = Date.parse("2026-12-16T07:00:00Z");
    const backups = new Backups({ db, dir: path.join(dir, "backups"), keep: 2, now: () => new Date((clock += 60_000)) });
    assert.equal(await backups.lastAt(), undefined);
    const first = await backups.run();
    assert.equal(first.name, "slidedex-2026-12-16_07-01.json.gz");
    const json = gunzipSync(first.gzip);
    assert.equal(json.length, first.bytes);
    const snapshot = JSON.parse(json.toString("utf8")) as Snapshot;
    assert.equal(snapshot.format, "slidedex-backup");
    assert.deepEqual(snapshot.tables.trainers?.map((row) => row.user_id), ["123456789012345678"]);
    // restaurar num banco vazio devolve o save igual, com o PC de itens na mesma ordem
    await importSnapshot(restored, snapshot);
    assert.equal((await new TrainerRepository(restored).find("123456789012345678"))?.trainerId, 1);
    const back = (await new CampaignRepository(restored).get("123456789012345678"))?.state;
    assert.deepEqual(Object.keys(back?.pcItems ?? {}), ["potion", "x-attack", "antidote"]);
    await assert.rejects(importSnapshot(restored, snapshot), /--replace/);
    await backups.run();
    await backups.run();
    assert.deepEqual((await readdir(path.join(dir, "backups"))).sort(), ["slidedex-2026-12-16_07-02.json.gz", "slidedex-2026-12-16_07-03.json.gz"]);
    assert.ok(await backups.lastAt());
  } finally {
    await closeDatabase(db);
    await closeDatabase(restored);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
