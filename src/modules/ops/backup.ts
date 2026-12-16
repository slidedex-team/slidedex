import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";

export interface BackupResult {
  /** O arquivo .db no disco (storage/backups). */
  file: string;
  /** O nome do anexo (.db.gz). */
  name: string;
  bytes: number;
  gzip: Buffer;
}

const PATTERN = /^slidedex-[\d-]+_[\d-]+\.db$/;

/** O próximo horário do backup diário: 4h da manhã de Brasília (7h UTC), quando quase ninguém joga. */
export function nextBackupAt(now: Date, hourUtc = 7): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/**
 * Cópia dos saves: o banco inteiro num arquivo só (VACUUM INTO: consistente mesmo com o bot jogando, já com o WAL
 * dentro), guardada em storage/backups (as últimas `keep`) e devolvida compactada para mandar para fora da Square Cloud.
 */
export class Backups {
  constructor(private readonly options: { db: Database; dir: string; keep?: number; now?: () => Date }) {}

  async run(): Promise<BackupResult> {
    const { db, dir, keep = 7 } = this.options;
    const now = (this.options.now ?? (() => new Date()))();
    await mkdir(dir, { recursive: true });
    const stamp = now.toISOString().slice(0, 16).replace("T", "_").replace(":", "-");
    const file = path.join(dir, "slidedex-" + stamp + ".db");
    await rm(file, { force: true });
    await db.run(sql`VACUUM INTO ${file}`);
    const data = await readFile(file);
    const old = (await readdir(dir)).filter((name) => PATTERN.test(name)).sort().slice(0, -keep);
    // um antigo preso (aberto por alguém) fica para a próxima vez
    for (const name of old) await rm(path.join(dir, name), { force: true }).catch(() => undefined);
    return { file, name: path.basename(file) + ".gz", bytes: data.length, gzip: gzipSync(data, { level: 9 }) };
  }

  /** Quando foi o último backup guardado (undefined se nenhum). */
  async lastAt(): Promise<Date | undefined> {
    const names = await readdir(this.options.dir).catch(() => [] as string[]);
    const last = names.filter((name) => PATTERN.test(name)).sort().at(-1);
    return last ? (await stat(path.join(this.options.dir, last))).mtime : undefined;
  }
}
