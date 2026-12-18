import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { closeDatabase, openDatabase } from "../../src/db/client.js";
import { CampaignRepository } from "../../src/db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../src/db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../src/db/repositories/TrainerRepository.js";
import { compareSnapshots, exportSnapshot, importSnapshot } from "../../src/db/transfer.js";
import { paths } from "../../src/shared/paths.js";
import { readSqlite } from "./copy.js";

/** Um SQLite como o de produção: as migrações antigas de drizzle/ e uma linha de cada tipo. */
async function legacyDatabase(file: string) {
  const db = new DatabaseSync(file);
  const journal = JSON.parse(await readFile(path.join(paths.root, "drizzle", "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  db.exec("CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)");
  for (const entry of journal.entries) {
    for (const statement of (await readFile(path.join(paths.root, "drizzle", entry.tag + ".sql"), "utf8")).split("--> statement-breakpoint")) if (statement.trim()) db.exec(statement);
    db.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)").run(entry.tag, entry.when);
  }
  const user = "616386370063302686";
  db.prepare("INSERT INTO trainers (user_id, trainer_id, secret_id, money, gender, play_ms, last_active_at, created_at) VALUES (?, 1, 2, 76052, 'female', 22968945, 1797565099557, 1797273458018)").run(user);
  const save = JSON.stringify({ map: "MAP_CERULEAN_CITY", pcItems: { potion: 1, "x-attack": 2, antidote: 3 }, flags: ["FLAG_BADGE01_GET"], vars: { SLIDEDEX_STAT_STEPS: 1234 } });
  db.prepare("INSERT INTO campaigns (user_id, state, updated_at) VALUES (?, ?, 1797565099557)").run(user, save);
  const mon = "INSERT INTO pokemon (id, owner_id, \"index\", species, form, personality, ot_id, shiny, level, experience, ivs, evs, nature, ability_slot, gender, moves, friendship, ball, met_level, met_location, version_group, caught_at, is_egg, party_slot) VALUES (?, ?, ?, 25, 'pikachu', 4138886288, 4124109097, 1, 12, 1728, '{\"hp\":31}', '{\"hp\":0}', 'hardy', 0, 'female', '[]', 70, 'poke-ball', 5, 'route-1', 'firered-leafgreen', 1797273458018, 0, ?)";
  db.prepare(mon).run(3, user, 1, 0);
  db.prepare(mon).run(7, user, 2, null);
  // o Pokémon 9 foi solto: o próximo id continua no 10
  db.prepare("UPDATE sqlite_sequence SET seq = 9 WHERE name = 'pokemon'").run();
  db.prepare("INSERT INTO pokedex (user_id, species, caught) VALUES (?, 25, 1), (?, 16, 0)").run(user, user);
  db.prepare("INSERT INTO bag_items (user_id, item, quantity) VALUES (?, 'potion', 3)").run(user);
  db.close();
  return { user, save };
}

test("copia do SQLite antigo para o Postgres: tipos convertidos, save idêntico e o próximo id depois do último usado", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-copy-"));
  const db = await openDatabase("memory:");
  try {
    const file = path.join(dir, "slidedex.db");
    const { user, save } = await legacyDatabase(file);
    const source = readSqlite(file);
    const inserted = await importSnapshot(db, source);
    assert.equal(inserted.pokemon, 2);
    const copy = await exportSnapshot(db);
    assert.deepEqual(compareSnapshots(source, copy), []);
    assert.equal(copy.tables.campaigns?.[0]?.state, save);

    const trainer = await new TrainerRepository(db).find(user);
    assert.equal(trainer?.playMs, 22968945);
    assert.equal(trainer?.lastActiveAt, 1797565099557);
    assert.equal(trainer?.createdAt.getTime(), 1797273458018);
    const pokemon = new PokemonRepository(db);
    const pikachu = await pokemon.findById(3);
    assert.equal(pikachu?.data.personality, 4138886288);
    assert.equal(pikachu?.data.shiny, true);
    assert.equal(pikachu?.partySlot, 0);
    assert.equal((await pokemon.insert(user, 3, pikachu!.data, null)).id, 10);
    assert.deepEqual(Object.keys((await new CampaignRepository(db).get(user))?.state.pcItems ?? {}), ["potion", "x-attack", "antidote"]);
    const [stats] = await new TrainerRepository(db).rankingStats(user);
    assert.equal(stats?.caught, 1);
    assert.equal(stats?.seen, 2);
    assert.equal(stats?.shinies, 3, "os 2 copiados e o novo");
    assert.equal(stats?.badges, 1);
    assert.equal(stats?.steps, 1234);

    // de novo: recusa um banco com dados, a não ser com --replace (apaga e copia de novo)
    await assert.rejects(importSnapshot(db, source), /--replace/);
    await importSnapshot(db, source, { replace: true });
    assert.deepEqual(compareSnapshots(source, await exportSnapshot(db)), []);
  } finally {
    await closeDatabase(db);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("copia: recusa um SQLite com migrações faltando", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-copy-"));
  try {
    const file = path.join(dir, "velho.db");
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)");
    db.close();
    assert.throws(() => readSqlite(file), /migrações/);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
