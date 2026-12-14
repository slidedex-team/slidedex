import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { DecompSource, type DecompRepo } from "../decomp/source.js";
import { HttpError } from "../lib/http.js";

/**
 * Leitura de arquivos do decomp no commit fixo (DECOMP_COMMITS). Usa o clone local em .cache/decomp-gfx/<repo>
 * (git cat-file --batch, rápido) quando existir; senão baixa cada arquivo com DecompSource (clone novo do projeto).
 */
export class DecompReader {
  private git: ChildProcessWithoutNullStreams | null = null;
  private buffer = Buffer.alloc(0);
  private waiting: ((chunk: Buffer | null) => void)[] = [];
  private chain: Promise<unknown> = Promise.resolve();
  private source: DecompSource | null = null;
  private readonly cache = new Map<string, Promise<Uint8Array | undefined>>();

  private constructor(readonly repo: DecompRepo, readonly commit: string) {
    const dir = path.join(paths.cache, "decomp-gfx", repo);
    if (existsSync(path.join(dir, ".git")) || existsSync(path.join(dir, "HEAD"))) {
      try {
        this.git = spawn("git", ["-C", dir, "cat-file", "--batch"], { stdio: ["pipe", "pipe", "pipe"] });
        this.git.stdout.on("data", (chunk: Buffer) => {
          this.buffer = Buffer.concat([this.buffer, chunk]);
          this.pump();
        });
        this.git.on("error", () => (this.git = null));
      } catch {
        this.git = null;
      }
    }
  }

  static open(repo: DecompRepo): DecompReader {
    return new DecompReader(repo, DECOMP_COMMITS[repo]);
  }

  close(): void {
    this.git?.stdin.end();
    this.git = null;
  }

  private pump(): void {
    // resposta: "<sha> blob <size>\n<conteúdo>\n" ou "<nome> missing\n"
    while (this.waiting.length) {
      const newline = this.buffer.indexOf(10);
      if (newline < 0) return;
      const header = this.buffer.subarray(0, newline).toString("utf8");
      if (header.endsWith(" missing") || header.endsWith(" ambiguous")) {
        this.buffer = this.buffer.subarray(newline + 1);
        this.waiting.shift()!(null);
        continue;
      }
      const size = Number(header.split(" ")[2]);
      if (this.buffer.length < newline + 1 + size + 1) return;
      const content = Buffer.from(this.buffer.subarray(newline + 1, newline + 1 + size));
      this.buffer = this.buffer.subarray(newline + 1 + size + 1);
      this.waiting.shift()!(content);
    }
  }

  private viaGit(file: string): Promise<Buffer | null> {
    const run = () =>
      new Promise<Buffer | null>((resolve) => {
        this.waiting.push(resolve);
        this.git!.stdin.write(this.commit + ":" + file + "\n");
      });
    const result = this.chain.then(run, run);
    this.chain = result;
    return result;
  }

  async readBinary(file: string): Promise<Uint8Array | undefined> {
    let cached = this.cache.get(file);
    if (!cached) {
      cached = this.load(file);
      this.cache.set(file, cached);
    }
    return cached;
  }

  private async load(file: string): Promise<Uint8Array | undefined> {
    if (this.git) {
      const data = await this.viaGit(file);
      return data ? new Uint8Array(data) : undefined;
    }
    this.source ??= await DecompSource.open(this.repo, path.join(paths.cache, "decomp"), this.commit);
    try {
      return await this.source.readBinary(file);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return undefined;
      throw error;
    }
  }

  async read(file: string): Promise<string | undefined> {
    const data = await this.readBinary(file);
    return data ? Buffer.from(data).toString("utf8") : undefined;
  }

  async require(file: string): Promise<Uint8Array> {
    const data = await this.readBinary(file);
    if (!data) throw new Error(this.repo + ": arquivo ausente " + file);
    return data;
  }

  async requireText(file: string): Promise<string> {
    return Buffer.from(await this.require(file)).toString("utf8");
  }
}
