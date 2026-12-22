/**
 * Copia os dados para o PostgreSQL: de um arquivo SQLite (o banco antigo, storage/slidedex.db) ou de um backup do bot
 * (.json.gz de storage/backups). Tudo numa transação; depois confere as contagens e cada linha, campo a campo.
 *
 *   npm run db:copy -- --from .cache/work/prodbg/slidedex.db              (destino: DATABASE_URL ou SQUARE_DB_URL)
 *   npm run db:copy -- --from storage/backups/slidedex-….json.gz --replace (apaga o que houver no destino antes)
 *   npm run db:copy -- --from … --to pglite:storage/pgdata                 (um Postgres local, sem servidor)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { databaseFromEnv, loadEnvFiles } from "../../src/config/env.js";
import { closeDatabase, openDatabase } from "../../src/db/client.js";
import { compareSnapshots, countRows, exportSnapshot, importSnapshot, keepsTarget, tableName, TABLES, type Snapshot } from "../../src/db/transfer.js";
import { paths } from "../../src/shared/paths.js";

function args(argv: string[]) {
  const options: { from?: string; to?: string; replace: boolean; force: boolean } = { replace: false, force: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--from") options.from = argv[++i];
    else if (arg === "--to") options.to = argv[++i];
    else if (arg === "--replace") options.replace = true;
    else if (arg === "--force") options.force = true;
    else throw new Error("Opção desconhecida: " + arg);
  }
  return options;
}

/** O banco SQLite antigo como snapshot (as colunas cruas: 0/1, ms e JSON em texto; o copy converte). */
export function readSqlite(file: string, options: { force?: boolean } = {}): Snapshot {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const journal = JSON.parse(readFileSync(path.join(paths.root, "drizzle", "meta", "_journal.json"), "utf8")) as { entries: unknown[] };
    const applied = Number((db.prepare("SELECT COUNT(*) AS total FROM __drizzle_migrations").get() as { total: number }).total);
    if (applied < journal.entries.length && !options.force) {
      throw new Error(`O SQLite tem ${applied} de ${journal.entries.length} migrações (drizzle/): ligue o bot antigo nele uma vez antes, ou use --force.`);
    }
    const existing = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name));
    const tables: Snapshot["tables"] = {};
    for (const table of TABLES) {
      const name = tableName(table);
      if (existing.has(name)) tables[name] = db.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[];
    }
    const sequences: Record<string, number> = {};
    if (existing.has("sqlite_sequence")) for (const row of db.prepare("SELECT name, seq FROM sqlite_sequence").all() as { name: string; seq: number }[]) sequences[row.name] = Number(row.seq);
    return { format: "slidedex-backup", version: 1, createdAt: new Date().toISOString(), source: "sqlite", tables, sequences };
  } finally {
    db.close();
  }
}

export function readSource(file: string, options: { force?: boolean } = {}): Snapshot {
  const bytes = readFileSync(file);
  if (bytes.subarray(0, 15).toString() === "SQLite format 3") return readSqlite(file, options);
  const json = file.endsWith(".gz") || (bytes[0] === 0x1f && bytes[1] === 0x8b) ? gunzipSync(bytes) : bytes;
  const snapshot = JSON.parse(json.toString("utf8")) as Snapshot;
  if (snapshot.format !== "slidedex-backup") throw new Error("Não é um backup do SlideDex: " + file);
  return snapshot;
}

async function main() {
  const options = args(process.argv.slice(2));
  if (!options.from) throw new Error("Use --from <arquivo .db do SQLite ou backup .json.gz>.");
  loadEnvFiles();
  const target = options.to ? { url: options.to, tls: options.to.startsWith("postgres") ? databaseFromEnv().tls : undefined } : databaseFromEnv();
  const where = target.url.startsWith("postgres") ? new URL(target.url).host : target.url;
  const source = readSource(path.resolve(options.from), options);
  console.log(`Origem: ${options.from} (${source.source}) → destino: ${where}${options.replace ? " (apagando o que houver)" : ""}`);

  const db = await openDatabase(target.url, { tls: target.tls });
  try {
    const started = Date.now();
    await importSnapshot(db, source, { replace: options.replace });
    console.log(`Cópia gravada em ${Date.now() - started} ms.`);
    const counts = await countRows(db);
    const copy = await exportSnapshot(db);
    const rows = TABLES.map(tableName).map((name) => ({ tabela: name, origem: source.tables[name]?.length ?? 0, destino: counts[name] ?? 0 }));
    console.table(rows.map((row) => ({ ...row, ok: keepsTarget(source, row.tabela) ? "fica a do destino" : row.origem === row.destino ? "sim" : "NÃO" })));
    const problems = compareSnapshots(source, copy);
    const saves = (source.tables.campaigns ?? []).filter((row) => copy.tables.campaigns?.find((other) => other.user_id === row.user_id)?.state === (typeof row.state === "string" ? row.state : JSON.stringify(row.state))).length;
    console.log(`Saves com o JSON idêntico (texto, mesma ordem das chaves): ${saves}/${source.tables.campaigns?.length ?? 0}.`);
    if (problems.length) {
      console.error("Diferenças:\n  " + problems.join("\n  "));
      process.exitCode = 1;
    } else console.log("Todas as linhas conferem campo a campo.");
  } finally {
    await closeDatabase(db);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
