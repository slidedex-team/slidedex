import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ExtractTablesWithRelations, SQLWrapper } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import { paths } from "../shared/paths.js";
import { atomicDatabase } from "./atomic.js";
import * as schema from "./schema.js";

export type Database = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

export const MIGRATIONS_FOLDER = path.join(paths.root, "drizzle", "pg");

/** Certificados do PostgreSQL gerenciado (a Square Cloud pede o certificado do cliente além da CA). */
export interface DatabaseTls {
  ca?: string;
  cert?: string;
  key?: string;
}

export interface OpenOptions {
  tls?: DatabaseTls;
  /** Conexões abertas ao mesmo tempo (o bot é um processo só; poucas bastam). */
  poolSize?: number;
  /** Erros de conexão que caem fora de uma consulta (rede, reinício do servidor): o pool reconecta sozinho na próxima. */
  onError?: (error: Error) => void;
}

const closers = new WeakMap<object, () => Promise<void>>();

/**
 * Abre o banco e roda as migrações de drizzle/pg:
 * - `postgres://` ou `postgresql://`: o PostgreSQL (produção na Square Cloud);
 * - `pglite:<pasta>`: um PostgreSQL embutido (WASM) guardado numa pasta, para rodar o bot localmente sem servidor;
 * - `memory:`: o mesmo, só na memória (os testes; `file::memory:` vale também).
 */
export async function openDatabase(url: string, options: OpenOptions = {}): Promise<Database> {
  if (url === "memory:" || url === "pglite:memory" || url === "file::memory:") return openPglite();
  if (url.startsWith("pglite:")) return openPglite(path.resolve(paths.root, url.slice("pglite:".length)));
  if (/^postgres(ql)?:\/\//.test(url)) return openPostgres(url, options);
  if (url.startsWith("file:")) throw new Error("O banco agora é PostgreSQL: DATABASE_URL precisa ser postgresql://… (ou pglite:storage/pgdata para rodar localmente). Para trazer os dados de um arquivo SQLite, use npm run db:copy.");
  throw new Error("DATABASE_URL não reconhecida (use postgresql://… ou pglite:<pasta>).");
}

/** Fecha as conexões (scripts e testes; o bot fica aberto até sair). */
export async function closeDatabase(db: Database): Promise<void> {
  await closers.get(db)?.();
  closers.delete(db);
}

/** As linhas de uma consulta crua (o node-postgres e o PGlite devolvem as duas em `rows`). */
export async function selectRows<T extends Record<string, unknown>>(db: Pick<Database, "execute">, query: SQLWrapper): Promise<T[]> {
  const result = (await db.execute(query)) as unknown as { rows: T[] };
  return result.rows;
}

/** A URL sem sslmode (o pg trocaria o objeto ssl pelo que a URL diz). */
export function withoutSslMode(url: string): string {
  const parsed = new URL(url);
  for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) parsed.searchParams.delete(key);
  return parsed.toString();
}

/** Um certificado da variável de ambiente: o PEM inteiro, o PEM com \n escrito, base64 do PEM ou o caminho de um arquivo. */
export function readPem(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  if (raw.includes("-----BEGIN")) return raw.replace(/\\n/g, "\n");
  if (existsSync(raw)) return readFileSync(raw, "utf8");
  const decoded = Buffer.from(raw, "base64").toString("utf8");
  if (decoded.includes("-----BEGIN")) return decoded;
  throw new Error("Certificado do banco inválido (esperava um PEM, base64 de um PEM ou o caminho de um arquivo).");
}

async function openPostgres(url: string, options: OpenOptions): Promise<Database> {
  const tls = options.tls;
  const ssl = tls && (tls.ca || tls.cert || tls.key) ? { ca: tls.ca, cert: tls.cert, key: tls.key, rejectUnauthorized: true } : undefined;
  const pool = new pg.Pool({
    connectionString: ssl ? withoutSslMode(url) : url,
    ...(ssl ? { ssl } : {}),
    max: options.poolSize ?? 5,
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    query_timeout: 30_000,
    statement_timeout: 30_000,
    application_name: "slidedex",
  });
  // um cliente parado que perde a conexão não derruba o processo: o pool tira ele e abre outro na próxima consulta
  pool.on("error", (error) => options.onError?.(error));
  const db = drizzle(pool, { schema });
  try {
    await retry(() => migrate(db, { migrationsFolder: MIGRATIONS_FOLDER }));
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
  const shared = atomicDatabase(db as unknown as Database);
  closers.set(shared, () => pool.end());
  return shared;
}

/** O banco na memória já migrado, guardado pelo primeiro banco do processo: os seguintes partem dele. */
let memorySeed: Promise<Blob> | undefined;

async function openPglite(dataDir?: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const { migrate: migratePglite } = await import("drizzle-orm/pglite/migrator");
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  // Cada banco continua sendo um PGlite novo e só dele, mas na memória só o primeiro do processo sobe do zero (o initdb,
  // 2 a 5 s com a máquina carregada) e guarda uma cópia de si já migrado; os seguintes partem da cópia (loadDataDir) e
  // sobem em ~0,3 s. A cópia vai com log_startup_progress_interval = 0: sem isso, o PGlite carregado deixa ligado o
  // relógio de 10 s do progresso da partida e o processo do teste não termina. O WASM compilado não é dividido entre
  // instâncias (derrubou o V8 com UnregisterWasmAllocation). Soltar instâncias também derruba o Node 24 de vez em quando
  // (V8 13.6, nodejs/node#66366: o GC de código WASM libera duas vezes um wrapper de import); por isso o npm test roda
  // com --no-wasm-code-gc.
  const seed = dataDir ? undefined : memorySeed;
  const client = dataDir ? new PGlite(dataDir) : seed ? new PGlite({ loadDataDir: await seed }) : new PGlite();
  const db = drizzlePglite(client, { schema });
  if (dataDir || seed) {
    await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } else {
    memorySeed = (async () => {
      await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await client.exec("ALTER SYSTEM SET log_startup_progress_interval = 0");
      return client.dumpDataDir("none");
    })().catch((error: unknown) => {
      memorySeed = undefined;
      throw error;
    });
    await memorySeed;
  }
  const shared = atomicDatabase(db as unknown as Database);
  closers.set(shared, () => client.close());
  return shared;
}

async function retry<T>(run: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: string }).code;
      const transient = code === "ECONNREFUSED" || code === "ECONNRESET" || code === "ETIMEDOUT" || code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "57P03" || /timeout|terminated/i.test(String((error as Error).message));
      if (!transient || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
    }
  }
}
