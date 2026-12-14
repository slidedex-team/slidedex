import { readFile } from "node:fs/promises";
import type { PokemonType } from "../../domain/types.js";
import { paths } from "../../shared/paths.js";

export interface EmojiManifest {
  generatedAt: string;
  pokemon: Record<number, string>;
  items: Record<string, string>;
  types: Partial<Record<PokemonType, string>>;
  contest: Record<string, string>;
  ui: Record<string, string>;
  missing: { pokemon: number[]; items: string[] };
}

const EMPTY: EmojiManifest = {
  generatedAt: "",
  pokemon: {},
  items: {},
  types: {},
  contest: {},
  ui: {},
  missing: { pokemon: [], items: [] },
};

export function emojiUrl(emoji: string, size = 128): string | undefined {
  const match = /^<(a?):\w+:(\d+)>$/.exec(emoji);
  if (!match) return undefined;
  return `https://cdn.discordapp.com/emojis/${match[2]}.${match[1] ? "gif" : "png"}?size=${size}`;
}

export class EmojiRegistry {
  constructor(private readonly manifest: EmojiManifest = EMPTY) {}

  static async load(file = paths.emojiManifest): Promise<EmojiRegistry> {
    try {
      return new EmojiRegistry(JSON.parse(await readFile(file, "utf8")) as EmojiManifest);
    } catch {
      return new EmojiRegistry();
    }
  }

  get loaded(): boolean {
    return this.manifest !== EMPTY;
  }

  pokemon(dex: number, fallback = ""): string {
    return this.manifest.pokemon[dex] ?? fallback;
  }

  item(name: string, fallback = ""): string {
    return this.manifest.items[name] ?? fallback;
  }

  type(type: PokemonType, fallback = ""): string {
    return this.manifest.types[type] ?? fallback;
  }

  contest(contest: string, fallback = ""): string {
    return this.manifest.contest[contest] ?? fallback;
  }

  ui(name: string, fallback = ""): string {
    return this.manifest.ui[name] ?? fallback;
  }
}
