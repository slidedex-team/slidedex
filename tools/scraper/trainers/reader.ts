import { execFile, spawn } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { DecompSource, type SourceRepo } from "../decomp/source.js";

const run = promisify(execFile);

export interface DecompReader {
  readonly repo: SourceRepo;
  readonly commit: string;
  read(file: string): Promise<string>;
  tryRead(file: string): Promise<string | undefined>;
  /** Carrega vários arquivos de uma vez (no clone local usa um único git cat-file --batch). */
  prefetch(files: readonly string[]): Promise<void>;
}

/** Lê do clone local em .cache/decomp-gfx/<repo> (git cat-file no commit fixo). */
class LocalGitReader implements DecompReader {
  private readonly cache = new Map<string, string | undefined>();

  constructor(
    readonly repo: SourceRepo,
    readonly commit: string,
    private readonly dir: string,
  ) {}

  async prefetch(files: readonly string[]): Promise<void> {
    const pending = [...new Set(files)].filter((file) => !this.cache.has(file));
    if (pending.length === 0) return;
    const output = await new Promise<Buffer>((resolve, reject) => {
      const child = spawn("git", ["cat-file", "--batch"], { cwd: this.dir });
      const chunks: Buffer[] = [];
      child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`git cat-file saiu com ${code}`))));
      child.stdin.end(pending.map((file) => `${this.commit}:${file}\n`).join(""));
    });
    let offset = 0;
    for (const file of pending) {
      const headerEnd = output.indexOf(0x0a, offset);
      const header = output.subarray(offset, headerEnd).toString("utf8");
      offset = headerEnd + 1;
      if (header.endsWith(" missing")) {
        this.cache.set(file, undefined);
        continue;
      }
      const size = Number(header.split(" ")[2]);
      this.cache.set(file, output.subarray(offset, offset + size).toString("utf8"));
      offset += size + 1;
    }
  }

  async tryRead(file: string): Promise<string | undefined> {
    if (!this.cache.has(file)) await this.prefetch([file]);
    return this.cache.get(file);
  }

  async read(file: string): Promise<string> {
    const text = await this.tryRead(file);
    if (text === undefined) throw new Error(`${this.repo}@${this.commit.slice(0, 7)}: arquivo ${file} não existe`);
    return text;
  }
}

/** Fallback: baixa os arquivos do GitHub no commit fixo (com cache em .cache/decomp). */
class RemoteReader implements DecompReader {
  constructor(private readonly source: DecompSource<SourceRepo>) {}

  get repo() {
    return this.source.repo;
  }

  get commit() {
    return this.source.commit;
  }

  async prefetch(files: readonly string[]): Promise<void> {
    const queue = [...new Set(files)];
    await Promise.all(
      Array.from({ length: 16 }, async () => {
        for (let file = queue.shift(); file !== undefined; file = queue.shift()) await this.tryRead(file);
      }),
    );
  }

  read(file: string): Promise<string> {
    return this.source.read(file);
  }

  async tryRead(file: string): Promise<string | undefined> {
    try {
      return await this.source.read(file);
    } catch {
      return undefined;
    }
  }
}

export async function openDecompReader(repo: SourceRepo, commit: string, cacheRoot: string): Promise<DecompReader> {
  const local = path.join(cacheRoot, "decomp-gfx", repo);
  try {
    await access(local);
    await run("git", ["cat-file", "-e", `${commit}^{commit}`], { cwd: local });
    return new LocalGitReader(repo, commit, local);
  } catch {
    return new RemoteReader(await DecompSource.open(repo, path.join(cacheRoot, "decomp"), commit));
  }
}
