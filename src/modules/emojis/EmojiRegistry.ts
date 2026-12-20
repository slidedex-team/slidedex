import { readFile } from "node:fs/promises";
import type { PokemonType } from "../../domain/types.js";
import { paths } from "../../shared/paths.js";
import { pixelEmojiName } from "./pixel.js";

/**
 * Onde cada emoji é usado, só com os nomes (o mesmo em qualquer instalação do bot): o Pokémon pelo número, o item, o
 * tipo, a categoria de concurso, o problema de status e o resto (barra de HP, personagens, prédios, insígnias) pelo nome.
 */
export interface EmojiLayout {
  pokemon: Record<number, string>;
  items: Record<string, string>;
  types: Partial<Record<PokemonType, string>>;
  contest: Record<string, string>;
  status: Record<string, string>;
  ui: string[];
}

/** O manifesto: cada uso com o emoji pronto ("<:nome:id>"), do app emoji do bot. */
export interface EmojiManifest {
  generatedAt: string;
  pokemon: Record<number, string>;
  items: Record<string, string>;
  types: Partial<Record<PokemonType, string>>;
  contest: Record<string, string>;
  status?: Record<string, string>;
  ui: Record<string, string>;
  missing: { pokemon: number[]; items: string[] };
}

/** Os nomes dos app emojis (até 32 letras, números e _). */
export const pokemonEmojiName = (dex: number) => "p_" + dex;
export const itemEmojiName = (item: string) => ("i_" + item.replace(/[^a-z0-9]+/gi, "_")).slice(0, 32);
export const typeEmojiName = (type: string) => "t_" + type;
export const contestEmojiName = (contest: string) => "c_" + contest;
export const statusEmojiName = (status: string) => "s_" + status;
export const CONTEST_EMOJIS = ["cool", "beauty", "cute", "smart", "tough"] as const;

const EMPTY: EmojiManifest = {
  generatedAt: "",
  pokemon: {},
  items: {},
  types: {},
  contest: {},
  status: {},
  ui: {},
  missing: { pokemon: [], items: [] },
};

export function emojiUrl(emoji: string, size = 128): string | undefined {
  const match = /^<(a?):\w+:(\d+)>$/.exec(emoji);
  if (!match) return undefined;
  return `https://cdn.discordapp.com/emojis/${match[2]}.${match[1] ? "gif" : "png"}?size=${size}`;
}

const NAME = /^<a?:(\w+):\d+>$/;

export class EmojiRegistry {
  /** O manifesto como veio do arquivo: os nomes de cada uso (cada atualização parte dele, nada se perde). */
  private readonly base: EmojiManifest;

  constructor(private manifest: EmojiManifest = EMPTY) {
    this.base = manifest;
  }

  static async load(file = paths.emojiManifest): Promise<EmojiRegistry> {
    try {
      return new EmojiRegistry(JSON.parse(await readFile(file, "utf8")) as EmojiManifest);
    } catch {
      return new EmojiRegistry();
    }
  }

  get loaded(): boolean {
    return this.base !== EMPTY;
  }

  /**
   * Os app emojis que o bot tem de verdade (lidos do Discord ao ligar): cada emoji do manifesto passa a usar o id do app
   * com o mesmo nome, e o que o app não tem sai (cai no emoji comum). Assim o bot funciona em outro app depois do
   * npm run emojis:setup, mesmo com os ids do manifesto sendo os deste. Devolve quantos emojis ficaram valendo.
   */
  useApplicationEmojis(emojis: Iterable<{ id: string; name: string | null; animated?: boolean | null }>): number {
    const byName = new Map<string, string>();
    for (const emoji of emojis) if (emoji.name) byName.set(emoji.name, "<" + (emoji.animated ? "a" : "") + ":" + emoji.name + ":" + emoji.id + ">");
    let count = 0;
    const remap = <K extends string | number>(table: Partial<Record<K, string>> | undefined): Partial<Record<K, string>> => {
      const out: Partial<Record<K, string>> = {};
      for (const [key, value] of Object.entries(table ?? {}) as [K, string][]) {
        const name = NAME.exec(value)?.[1];
        const fresh = name ? byName.get(name) : undefined;
        if (fresh) {
          out[key] = fresh;
          count++;
        }
      }
      return out;
    };
    const base = this.base;
    this.manifest = {
      ...base,
      pokemon: remap(base.pokemon) as Record<number, string>,
      items: remap(base.items) as Record<string, string>,
      types: remap(base.types),
      contest: remap(base.contest) as Record<string, string>,
      status: remap(base.status) as Record<string, string>,
      ui: remap(base.ui) as Record<string, string>,
    };
    return count;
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

  /** Problema de status ("psn", "par", "slp", "frz", "brn", "fnt"), com a etiqueta do jogo em português. */
  status(status: string, fallback = ""): string {
    return this.manifest.status?.[status] ?? fallback;
  }

  ui(name: string, fallback = ""): string {
    return this.manifest.ui[name] ?? fallback;
  }

  private names: { from: EmojiManifest; byName: Map<string, string> } | undefined;

  /** Qualquer app emoji pelo nome ("i_town_map", "place_pokecenter", "e_26a0"). */
  named(name: string): string | undefined {
    if (this.names?.from !== this.manifest) {
      const byName = new Map<string, string>();
      const { pokemon, items, types, contest, status, ui } = this.manifest;
      for (const table of [pokemon, items, types, contest, status ?? {}, ui]) for (const value of Object.values(table)) if (value) byName.set(NAME.exec(value)?.[1] ?? "", value);
      this.names = { from: this.manifest, byName };
    }
    return this.names.byName.get(name);
  }

  /** O emoji em pixel no lugar de um emoji do sistema ("⚠️" vira o app emoji e_26a0); sem o desenho, nada. */
  pixel(emoji: string): string | undefined {
    return this.named(pixelEmojiName(emoji));
  }
}
