import { isDeepStrictEqual } from "node:util";
import { sql, type SQL } from "drizzle-orm";
import { getTableConfig, type PgColumn, type PgTable } from "drizzle-orm/pg-core";
import { selectRows, type Database } from "./client.js";
import * as schema from "./schema.js";

/** As tabelas na ordem em que dá para gravar (trainers antes das que apontam para ela). */
export const TABLES: PgTable[] = [
  schema.trainers,
  schema.pokemon,
  schema.guildSettings,
  schema.bagItems,
  schema.battles,
  schema.teamBattles,
  schema.rooms,
  schema.campaigns,
  schema.pokedex,
  schema.chatPlayers,
  schema.chatWeeks,
  schema.chatAwards,
  schema.missions,
  schema.achievements,
  schema.seasonPoints,
  schema.seasonAwards,
  schema.usageCounts,
  schema.usageUsers,
  schema.mysteryGifts,
  schema.mysteryGiftClaims,
  schema.accessList,
  schema.activeSaves,
];

/** As tabelas com id automático (o próximo id continua de onde parou, sem reaproveitar o de um Pokémon solto). */
const IDENTITY: Record<string, string> = { pokemon: "id", mystery_gifts: "id" };

const ACCESS = tableName(schema.accessList);

/**
 * A lista de acesso já nasce com os ids da migração 0006. Uma cópia de antes dela não tem a tabela: a do destino fica
 * como está (apagar deixaria todo mundo de fora).
 */
export const keepsTarget = (snapshot: Snapshot, name: string): boolean => name === ACCESS && !snapshot.tables[name];

/** Uma linha com os nomes das colunas do banco (user_id, state...): o JSON fica como texto, as datas em ms ou ISO. */
export type RawRow = Record<string, unknown>;

/** O banco inteiro: o formato do backup em JSON e o que o tools/db/copy.ts lê de um arquivo SQLite. */
export interface Snapshot {
  format: "slidedex-backup";
  version: 1;
  createdAt: string;
  /** De onde veio: "postgres" (backup do bot) ou "sqlite" (o banco antigo). */
  source: string;
  tables: Record<string, RawRow[]>;
  /** O último id usado em cada tabela com id automático. */
  sequences: Record<string, number>;
}

export function tableName(table: PgTable): string {
  return getTableConfig(table).name;
}

function columnsOf(table: PgTable): PgColumn[] {
  return getTableConfig(table).columns;
}

/** Converte um valor da origem (SQLite: 0/1, ms, JSON em texto; backup: ISO, texto) para o tipo da coluna no Postgres. */
export function toColumnValue(column: PgColumn, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (column.columnType) {
    case "PgBoolean":
      return typeof value === "string" ? value === "true" || value === "1" : Boolean(value);
    case "PgTimestamp": {
      const date = value instanceof Date ? value : new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : (value as string | number));
      if (Number.isNaN(date.getTime())) throw new Error(`Data inválida em ${column.name}: ${String(value)}`);
      return date.toISOString();
    }
    case "PgJson":
    case "PgJsonb": {
      const text = typeof value === "string" ? value : JSON.stringify(value);
      JSON.parse(text);
      return text;
    }
    case "PgInteger":
    case "PgBigInt53":
    case "PgSerial": {
      const number = typeof value === "bigint" ? Number(value) : Number(value);
      if (!Number.isSafeInteger(number)) throw new Error(`Número inválido em ${column.name}: ${String(value)}`);
      if (column.columnType === "PgInteger" && (number > 2147483647 || number < -2147483648)) throw new Error(`Número grande demais para ${column.name}: ${number}`);
      return number;
    }
    default:
      return String(value);
  }
}

const CASTS: Record<string, string> = { PgBoolean: "boolean", PgTimestamp: "timestamptz", PgJson: "json", PgJsonb: "jsonb", PgInteger: "integer", PgBigInt53: "bigint" };

function cast(column: PgColumn, value: unknown): SQL {
  const type = CASTS[column.columnType];
  return type ? sql`${value}::${sql.raw(type)}` : sql`${value}`;
}

/**
 * O banco inteiro numa leitura consistente (repeatable read, só leitura): o JSON vem como o texto guardado,
 * as datas em ISO e os números grandes como texto.
 */
export async function exportSnapshot(db: Database, now = new Date()): Promise<Snapshot> {
  return db.transaction(
    async (tx) => {
      const tables: Record<string, RawRow[]> = {};
      for (const table of TABLES) {
        const name = tableName(table);
        const columns = columnsOf(table);
        const list = sql.join(
          columns.map((column) => (isJson(column) ? sql`${sql.identifier(column.name)}::text AS ${sql.identifier(column.name)}` : sql.identifier(column.name))),
          sql`, `,
        );
        const order = sql.join(keyColumnsOf(table).map((column) => sql.identifier(column)), sql`, `);
        const rows = await selectRows<RawRow>(tx, sql`SELECT ${list} FROM ${sql.identifier(name)} ORDER BY ${order}`);
        tables[name] = rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])));
      }
      const sequences: Record<string, number> = {};
      for (const [name, column] of Object.entries(IDENTITY)) {
        const [row] = await selectRows<{ last: string | number | null }>(tx, sql`SELECT pg_sequence_last_value(pg_get_serial_sequence(${name}, ${column})::regclass) AS last`);
        sequences[name] = Number(row?.last ?? 0);
      }
      return { format: "slidedex-backup", version: 1, createdAt: now.toISOString(), source: "postgres", tables, sequences } satisfies Snapshot;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** Grava linhas de um backup numa tabela, com os ids que elas tinham. */
export async function insertRows(tx: Pick<Database, "execute">, table: PgTable, rows: readonly RawRow[]): Promise<void> {
  if (!rows.length) return;
  const present = new Set(rows.flatMap((row) => Object.keys(row)));
  const columns = columnsOf(table).filter((column) => present.has(column.name));
  // até ~60 mil parâmetros por INSERT (o limite do Postgres é 65535)
  const batch = Math.max(1, Math.floor(60_000 / columns.length));
  for (let start = 0; start < rows.length; start += batch) {
    const values = rows.slice(start, start + batch).map((row) => sql`(${sql.join(columns.map((column) => (column.name in row ? cast(column, toColumnValue(column, row[column.name])) : sql`DEFAULT`)), sql`, `)})`);
    await tx.execute(sql`INSERT INTO ${sql.identifier(tableName(table))} (${sql.join(columns.map((column) => sql.identifier(column.name)), sql`, `)}) VALUES ${sql.join(values, sql`, `)}`);
  }
}

/**
 * Grava um snapshot num banco vazio, tudo numa transação (ou entra tudo ou nada). Com `replace`, apaga antes o que
 * houver; sem ele, recusa um banco que já tem dados. Devolve quantas linhas entraram em cada tabela.
 */
export async function importSnapshot(db: Database, snapshot: Snapshot, options: { replace?: boolean } = {}): Promise<Record<string, number>> {
  const known = new Set(TABLES.map(tableName));
  const unknown = Object.keys(snapshot.tables).filter((name) => !known.has(name));
  if (unknown.length) throw new Error("Tabelas que o banco novo não conhece: " + unknown.join(", "));
  return db.transaction(async (tx) => {
    const existing = await countRows(tx);
    // os ids que a migração põe na lista de acesso não contam como dados de alguém
    const [seeded] = await selectRows<{ total: string | number }>(tx, sql`SELECT COUNT(*) AS total FROM ${schema.accessList} WHERE ${schema.accessList.decidedBy} = 'lista inicial'`);
    existing[ACCESS] = (existing[ACCESS] ?? 0) - Number(seeded?.total ?? 0);
    const filled = Object.entries(existing).filter(([, total]) => total > 0);
    if (filled.length && !options.replace) throw new Error("O banco de destino já tem dados (" + filled.map(([name, total]) => name + ": " + total).join(", ") + "). Rode com --replace para apagar e copiar de novo.");
    if (!keepsTarget(snapshot, ACCESS)) await tx.execute(sql`DELETE FROM ${schema.accessList}`);
    if (options.replace) await tx.execute(sql`TRUNCATE ${sql.join(TABLES.filter((table) => tableName(table) !== ACCESS).map((table) => sql.identifier(tableName(table))), sql`, `)} RESTART IDENTITY CASCADE`);
    const inserted: Record<string, number> = {};
    for (const table of TABLES) {
      const name = tableName(table);
      const rows = snapshot.tables[name] ?? [];
      inserted[name] = rows.length;
      await insertRows(tx, table, rows);
    }
    for (const [name, column] of Object.entries(IDENTITY)) {
      const last = Math.max(snapshot.sequences[name] ?? 0, ...(snapshot.tables[name] ?? []).map((row) => Number(row[column] ?? 0)));
      if (last > 0) await tx.execute(sql`SELECT setval(pg_get_serial_sequence(${name}, ${column}), ${last}::bigint, true)`);
      else await tx.execute(sql`SELECT setval(pg_get_serial_sequence(${name}, ${column}), 1, false)`);
    }
    return inserted;
  });
}

/** Quantas linhas tem cada tabela. */
export async function countRows(db: Pick<Database, "execute">): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of TABLES) {
    const [row] = await selectRows<{ total: string | number }>(db, sql`SELECT COUNT(*) AS total FROM ${sql.identifier(tableName(table))}`);
    counts[tableName(table)] = Number(row?.total ?? 0);
  }
  return counts;
}

/** Compara duas cópias linha a linha, campo a campo (já no tipo do Postgres; JSON pelo conteúdo). Devolve as diferenças. */
export function compareSnapshots(source: Snapshot, target: Snapshot, limit = 20): string[] {
  const problems: string[] = [];
  for (const table of TABLES) {
    const name = tableName(table);
    if (keepsTarget(source, name)) continue;
    const columns = columnsOf(table);
    const keyColumns = keyColumnsOf(table);
    const normalize = (row: RawRow) =>
      Object.fromEntries(
        columns.map((column) => {
          const value = toColumnValue(column, row[column.name]);
          return [column.name, typeof value === "string" && isJson(column) ? JSON.parse(value) : value];
        }),
      );
    const keyOf = (row: RawRow) => JSON.stringify(keyColumns.map((column) => String(row[column])));
    const a = new Map((source.tables[name] ?? []).map((row) => [keyOf(row), normalize(row)]));
    const b = new Map((target.tables[name] ?? []).map((row) => [keyOf(row), normalize(row)]));
    if (a.size !== b.size) problems.push(`${name}: ${a.size} na origem, ${b.size} no destino`);
    for (const [key, row] of a) {
      const other = b.get(key);
      if (!other) problems.push(`${name} ${key}: falta no destino`);
      else for (const column of columns) if (!isDeepStrictEqual(row[column.name], other[column.name])) problems.push(`${name} ${key}: ${column.name} diferente`);
      if (problems.length >= limit) return problems;
    }
  }
  return problems;
}

function isJson(column: PgColumn): boolean {
  return column.columnType === "PgJson" || column.columnType === "PgJsonb";
}

function keyColumnsOf(table: PgTable): string[] {
  const config = getTableConfig(table);
  return config.primaryKeys[0]?.columns.map((column) => column.name) ?? config.columns.filter((column) => column.primary).map((column) => column.name);
}

