import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { paths } from "../shared/paths.js";
import * as schema from "./schema.js";

export type Database = ReturnType<typeof drizzle<typeof schema>>;

export async function openDatabase(url: string): Promise<Database> {
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    mkdirSync(path.dirname(path.resolve(paths.root, url.slice("file:".length))), { recursive: true });
  }
  const client = createClient({ url: url.startsWith("file:") && !url.includes(":memory:") ? `file:${path.resolve(paths.root, url.slice(5))}` : url });
  await client.execute("PRAGMA foreign_keys = ON");
  await client.execute("PRAGMA journal_mode = WAL");
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(paths.root, "drizzle") });
  return db;
}
