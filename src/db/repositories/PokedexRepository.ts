import { eq, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { pokedex } from "../schema.js";

export interface PokedexFlags {
  seen: Set<number>;
  caught: Set<number>;
}

export class PokedexRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<PokedexFlags> {
    const rows = await this.db.select().from(pokedex).where(eq(pokedex.userId, userId));
    return { seen: new Set(rows.map((row) => row.species)), caught: new Set(rows.filter((row) => row.caught).map((row) => row.species)) };
  }

  /** FLAG_SET_SEEN: a espécie apareceu na batalha. */
  async markSeen(userId: string, species: number[]): Promise<void> {
    const values = [...new Set(species)].filter((dex) => dex > 0).map((dex) => ({ userId, species: dex, caught: false }));
    if (values.length) await this.db.insert(pokedex).values(values).onConflictDoNothing();
  }

  /** FLAG_SET_SEEN + FLAG_SET_CAUGHT: a espécie entrou no time ou no PC (captura, presente, troca, evolução). */
  async markCaught(userId: string, species: number[]): Promise<void> {
    const values = [...new Set(species)].filter((dex) => dex > 0).map((dex) => ({ userId, species: dex, caught: true }));
    if (values.length) await this.db.insert(pokedex).values(values).onConflictDoUpdate({ target: [pokedex.userId, pokedex.species], set: { caught: sql`1` } });
  }
}
