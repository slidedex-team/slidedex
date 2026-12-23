import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { getTableConfig } from "drizzle-orm/pg-core";
import { MIGRATIONS_FOLDER, closeDatabase, openDatabase, type Database } from "./client.js";
import { PokemonRepository } from "./repositories/PokemonRepository.js";
import * as schema from "./schema.js";
import { exportSnapshot, importSnapshot, type Snapshot } from "./transfer.js";

const NEW_COLUMNS = ["sleep_turns", "stat_evs"];
const EVS = { hp: 9, attack: 4, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

/** Uma linha como a 0006 grava: dormindo e com EVs, sem as colunas novas. */
const OLD_ROW = `INSERT INTO pokemon (owner_id, "index", species, form, personality, ot_id, shiny, level, experience, ivs, evs, nature, ability_slot, gender, moves, friendship, ball, met_level, met_location, version_group, hp, status, caught_at, party_slot)
  VALUES ('1', 1, 25, 'pikachu', 4138886288, 4124109097, false, 12, 1728, '{"hp":31}', '${JSON.stringify(EVS)}', 'hardy', 0, 'female', '[]', 70, 'poke-ball', 5, 'route-1', 'firered-leafgreen', 20, 'sleep', now(), 0)`;

test("migração 0007 sobre os dados de hoje: nenhuma linha muda, e o bot de antes dela continua gravando", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-0007-"));
  const client = new PGlite();
  try {
    const old = path.join(dir, "pg");
    await cp(MIGRATIONS_FOLDER, old, { recursive: true });
    const journalFile = path.join(old, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(journalFile, "utf8")) as { entries: { idx: number }[] };
    await writeFile(journalFile, JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.idx < 7) }));
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: old });
    await client.exec("INSERT INTO trainers (user_id, trainer_id, secret_id, gender, created_at) VALUES ('1', 1, 2, 'male', now())");
    await client.exec(OLD_ROW);
    const before = (await client.query<Record<string, unknown>>("SELECT * FROM pokemon")).rows[0]!;
    assert.ok(NEW_COLUMNS.every((column) => !(column in before)));

    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    const after = (await client.query<Record<string, unknown>>("SELECT * FROM pokemon")).rows[0]!;
    assert.deepEqual(after, { ...before, sleep_turns: null, stat_evs: null, condition: null, ribbons: null });

    const pokemon = new PokemonRepository(db as unknown as Database);
    const { data } = (await pokemon.findById(1))!;
    assert.equal(data.status, "sleep");
    assert.equal(data.sleepTurns, undefined);
    assert.deepEqual(data.evs, EVS);
    assert.equal(data.statEvs, undefined, "os EVs já ganhos continuam valendo nos atributos");

    // o bot anterior não conhece as colunas: grava e lê sem elas
    await client.exec(OLD_ROW.replace("'1', 1, 25", "'1', 2, 25"));
    assert.equal((await pokemon.findById(2))!.data.sleepTurns, undefined);
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("backup: as colunas da 0007 vão e voltam, e um backup de antes dela entra com elas vazias", async () => {
  const db = await openDatabase("memory:");
  const restored = await openDatabase("memory:");
  const fromOld = await openDatabase("memory:");
  try {
    await db.execute("INSERT INTO trainers (user_id, trainer_id, secret_id, gender, created_at) VALUES ('1', 1, 2, 'male', now())");
    await db.execute(OLD_ROW);
    const statEvs = { ...EVS, hp: 2 };
    await new PokemonRepository(db).update(1, { status: "sleep", sleepTurns: 3, evs: EVS, statEvs });
    const snapshot = JSON.parse(JSON.stringify(await exportSnapshot(db))) as Snapshot;
    assert.ok(getTableConfig(schema.pokemon).columns.every((column) => column.name in snapshot.tables.pokemon![0]!));
    await importSnapshot(restored, snapshot);
    const back = (await new PokemonRepository(restored).findById(1))!.data;
    assert.deepEqual([back.sleepTurns, back.statEvs, back.evs], [3, statEvs, EVS]);

    for (const row of snapshot.tables.pokemon!) for (const column of NEW_COLUMNS) delete row[column];
    await importSnapshot(fromOld, snapshot);
    const old = (await new PokemonRepository(fromOld).findById(1))!.data;
    assert.deepEqual([old.status, old.sleepTurns, old.statEvs, old.evs], ["sleep", undefined, undefined, EVS]);
  } finally {
    for (const each of [db, restored, fromOld]) await closeDatabase(each);
  }
});
