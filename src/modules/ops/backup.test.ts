import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { createClient } from "@libsql/client";
import { openDatabase } from "../../db/client.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { Backups, nextBackupAt } from "./backup.js";

test("backup diário às 4h de Brasília (7h UTC)", () => {
  assert.equal(nextBackupAt(new Date("2026-12-16T05:00:00Z")).toISOString(), "2026-12-16T07:00:00.000Z");
  assert.equal(nextBackupAt(new Date("2026-12-16T07:00:00Z")).toISOString(), "2026-12-17T07:00:00.000Z");
  assert.equal(nextBackupAt(new Date("2026-12-31T23:00:00Z")).toISOString(), "2027-01-01T07:00:00.000Z");
});

test("backup: o banco inteiro num arquivo (com o que está no WAL), compactado, e só os últimos ficam", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-backup-"));
  try {
    const db = await openDatabase("file:" + path.join(dir, "jogo.db"));
    const trainers = new TrainerRepository(db);
    await trainers.create("123456789012345678", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    let clock = Date.parse("2026-12-16T07:00:00Z");
    const backups = new Backups({ db, dir: path.join(dir, "backups"), keep: 2, now: () => new Date((clock += 60_000)) });
    assert.equal(await backups.lastAt(), undefined);
    const first = await backups.run();
    assert.equal(first.name, "slidedex-2026-12-16_07-01.db.gz");
    const copy = gunzipSync(first.gzip);
    assert.equal(copy.length, first.bytes);
    assert.equal(copy.subarray(0, 15).toString(), "SQLite format 3");
    // a cópia abre sozinha (sem -wal) e tem as tabelas do jogo
    const opened = path.join(dir, "aberto.db");
    await writeFile(opened, copy);
    const client = createClient({ url: "file:" + opened });
    const saved = (await client.execute("SELECT user_id FROM trainers")).rows.map((row) => String(row.user_id));
    client.close();
    assert.deepEqual(saved, ["123456789012345678"]);
    await backups.run();
    await backups.run();
    assert.deepEqual((await readdir(path.join(dir, "backups"))).sort(), ["slidedex-2026-12-16_07-02.db", "slidedex-2026-12-16_07-03.db"]);
    assert.ok(await backups.lastAt());
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
