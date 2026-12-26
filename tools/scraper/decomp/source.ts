import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { writeFileAtomic } from "../lib/fs.js";
import { fetchWithRetry } from "../lib/http.js";

const run = promisify(execFile);

export type DecompRepo = "pokeemerald" | "pokefirered";
/** O pokeruby entra só pelas diferenças das versões (overworld/editions.ts). */
export type SourceRepo = DecompRepo | "pokeruby";

async function resolveCommit(repo: SourceRepo, ref: string): Promise<string> {
  if (/^[0-9a-f]{40}$/.test(ref)) return ref;
  try {
    const { stdout } = await run("git", ["ls-remote", `https://github.com/pret/${repo}.git`, ref], { timeout: 30_000 });
    const sha = stdout.split(/\s+/)[0];
    if (sha && /^[0-9a-f]{40}$/.test(sha)) return sha;
  } catch {
    // sem git/rede: usa o ref como veio
  }
  return ref;
}

export class DecompSource<R extends SourceRepo = DecompRepo> {
  private constructor(
    readonly repo: R,
    readonly commit: string,
    private readonly cacheDir: string,
  ) {}

  static async open<R extends SourceRepo>(repo: R, cacheRoot: string, ref = "master"): Promise<DecompSource<R>> {
    const commit = await resolveCommit(repo, ref);
    return new DecompSource(repo, commit, path.join(cacheRoot, repo, commit));
  }

  async readBinary(file: string): Promise<Uint8Array> {
    const cached = path.join(this.cacheDir, file);
    try {
      return new Uint8Array(await readFile(cached));
    } catch {
      const response = await fetchWithRetry(`https://raw.githubusercontent.com/pret/${this.repo}/${this.commit}/${file}`);
      const data = new Uint8Array(await response.arrayBuffer());
      await writeFileAtomic(cached, data);
      return data;
    }
  }

  async read(file: string): Promise<string> {
    const cached = path.join(this.cacheDir, file);
    try {
      return await readFile(cached, "utf8");
    } catch {
      const response = await fetchWithRetry(`https://raw.githubusercontent.com/pret/${this.repo}/${this.commit}/${file}`);
      const text = await response.text();
      await writeFileAtomic(cached, text);
      return text;
    }
  }
}
