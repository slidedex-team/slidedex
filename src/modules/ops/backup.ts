import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { Database } from "../../db/client.js";
import { exportSnapshot } from "../../db/transfer.js";

export interface BackupResult {
  /** O arquivo .json.gz no disco (storage/backups). */
  file: string;
  /** O nome do anexo (.json.gz). */
  name: string;
  /** Tamanho do JSON (antes de compactar). */
  bytes: number;
  gzip: Buffer;
}

const PATTERN = /^slidedex-[\d-]+_[\d-]+\.json\.gz$/;

/** O próximo horário do backup diário: 4h da manhã de Brasília (7h UTC), quando quase ninguém joga. */
export function nextBackupAt(now: Date, hourUtc = 7): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/**
 * Cópia dos saves: o banco inteiro (PostgreSQL) num JSON lido numa transação só de leitura (consistente mesmo com o
 * bot jogando), sem pg_dump (a Square Cloud não tem). Fica compactado em storage/backups (os últimos `keep`) e é
 * devolvido para mandar para fora da hospedagem. Para restaurar: npm run db:copy -- --from <arquivo> --replace.
 */
export class Backups {
  constructor(private readonly options: { db: Database; dir: string; keep?: number; now?: () => Date }) {}

  async run(): Promise<BackupResult> {
    const { db, dir, keep = 7 } = this.options;
    const now = (this.options.now ?? (() => new Date()))();
    await mkdir(dir, { recursive: true });
    const stamp = now.toISOString().slice(0, 16).replace("T", "_").replace(":", "-");
    const file = path.join(dir, "slidedex-" + stamp + ".json.gz");
    const json = Buffer.from(JSON.stringify(await exportSnapshot(db, now)));
    const gzip = gzipSync(json, { level: 9 });
    await writeFile(file, gzip);
    const old = (await readdir(dir)).filter((name) => PATTERN.test(name)).sort().slice(0, -keep);
    // um antigo preso (aberto por alguém) fica para a próxima vez
    for (const name of old) await rm(path.join(dir, name), { force: true }).catch(() => undefined);
    return { file, name: path.basename(file), bytes: json.length, gzip };
  }

  /** Quando foi o último backup guardado (undefined se nenhum). */
  async lastAt(): Promise<Date | undefined> {
    const names = await readdir(this.options.dir).catch(() => [] as string[]);
    const last = names.filter((name) => PATTERN.test(name)).sort().at(-1);
    return last ? (await stat(path.join(this.options.dir, last))).mtime : undefined;
  }
}
