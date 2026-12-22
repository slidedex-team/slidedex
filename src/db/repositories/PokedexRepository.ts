import { eq, sql } from "drizzle-orm";
import { SPECIES_SPINDA, SPECIES_UNOWN } from "../../domain/pokemon/types.js";
import type { Database } from "../client.js";
import { saveKey } from "../saves.js";
import { pokedex } from "../schema.js";

export interface PokedexFlags {
  seen: Set<number>;
  caught: Set<number>;
  /** pokedex.unownPersonality e spindaPersonality: a personalidade guardada do Unown e do Spinda (a Pokédex mostra esse). */
  personalities?: Map<number, number>;
}

/** Um Pokémon que entrou na Pokédex: o número e, quando o jogo passa, a personalidade (HandleSetPokedexFlag). */
export type DexEntry = number | { species: number; personality: number };

/** HandleSetPokedexFlag (pokemon.c:6233) só guarda a personalidade do Unown e do Spinda. */
const KEEPS_PERSONALITY = new Set([SPECIES_UNOWN, SPECIES_SPINDA]);

function rows(userId: string, entries: DexEntry[], caught: boolean) {
  const bySpecies = new Map<number, number | null>();
  for (const entry of entries) {
    const species = typeof entry === "number" ? entry : entry.species;
    if (species <= 0 || bySpecies.has(species)) continue;
    // personalidade u32 numa coluna integer (com sinal), como a do Pokémon; quem lê desfaz com >>> 0
    bySpecies.set(species, typeof entry === "number" || !KEEPS_PERSONALITY.has(species) ? null : entry.personality | 0);
  }
  return [...bySpecies].map(([species, personality]) => ({ userId: saveKey(userId), species, caught, personality }));
}

export class PokedexRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<PokedexFlags> {
    const all = await this.db.select().from(pokedex).where(eq(pokedex.userId, saveKey(userId)));
    return {
      seen: new Set(all.map((row) => row.species)),
      caught: new Set(all.filter((row) => row.caught).map((row) => row.species)),
      personalities: new Map(all.flatMap((row) => (row.personality === null ? [] : [[row.species, row.personality >>> 0] as const]))),
    };
  }

  /** FLAG_SET_SEEN: a espécie apareceu na batalha; a personalidade do Unown e do Spinda fica a do primeiro visto. */
  async markSeen(userId: string, entries: DexEntry[]): Promise<void> {
    const values = rows(userId, entries, false);
    if (values.length) await this.db.insert(pokedex).values(values).onConflictDoNothing();
  }

  /**
   * FLAG_SET_SEEN + FLAG_SET_CAUGHT: a espécie entrou no time ou no PC (captura, presente, troca, evolução). Como o
   * HandleSetPokedexFlag(FLAG_SET_CAUGHT), a primeira captura troca a personalidade guardada pela do capturado; quem não
   * passa personalidade (o GetSetPokedexFlag do ovo, da evolução e do presente) deixa a que estava.
   */
  async markCaught(userId: string, entries: DexEntry[]): Promise<void> {
    const values = rows(userId, entries, true);
    if (!values.length) return;
    await this.db
      .insert(pokedex)
      .values(values)
      .onConflictDoUpdate({ target: [pokedex.userId, pokedex.species], set: { caught: true, personality: sql`coalesce(excluded.personality, ${pokedex.personality})` }, setWhere: eq(pokedex.caught, false) });
  }
}
