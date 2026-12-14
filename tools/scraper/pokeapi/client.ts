import path from "node:path";
import pLimit from "p-limit";
import { fetchWithRetry, HttpError } from "../lib/http.js";
import { readJson, writeFileAtomic } from "../lib/fs.js";

export interface PokeApiClientOptions {
  baseUrl?: string;
  cacheDir: string;
  concurrency?: number;
}

export class PokeApiClient {
  private readonly baseUrl: string;
  private readonly cacheDir: string;
  private readonly limit: ReturnType<typeof pLimit>;
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(options: PokeApiClientOptions) {
    this.baseUrl = (options.baseUrl ?? "https://pokeapi.co/api/v2").replace(/\/$/, "");
    this.cacheDir = options.cacheDir;
    this.limit = pLimit(options.concurrency ?? 8);
  }

  get<T>(resource: string): Promise<T> {
    const key = resource.replace(this.baseUrl, "").replace(/^\/|\/$/g, "");
    let pending = this.inflight.get(key) as Promise<T> | undefined;
    if (!pending) {
      pending = this.load<T>(key);
      pending.catch(() => this.inflight.delete(key));
      this.inflight.set(key, pending);
    }
    return pending;
  }

  async tryGet<T>(resource: string): Promise<T | undefined> {
    try {
      return await this.get<T>(resource);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return undefined;
      throw error;
    }
  }

  private async load<T>(key: string): Promise<T> {
    const cacheFile = path.join(this.cacheDir, `${key}.json`);
    const cached = await readJson<T>(cacheFile);
    if (cached !== undefined) return cached;
    return this.limit(async () => {
      const response = await fetchWithRetry(`${this.baseUrl}/${key}/`);
      const body = (await response.json()) as T;
      await writeFileAtomic(cacheFile, JSON.stringify(body));
      return body;
    });
  }
}
