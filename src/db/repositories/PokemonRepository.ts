import { and, asc, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Gender } from "../../domain/personality.js";
import type { MajorStatus, PokemonInstance } from "../../domain/pokemon/types.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import type { Nature } from "../../domain/stats.js";
import type { Database } from "../client.js";
import { pokemon, type PokemonRow } from "../schema.js";

export interface OwnedPokemon {
  id: number;
  index: number;
  ownerId: string;
  guildId: string | null;
  caughtAt: Date;
  partySlot: number | null;
  data: PokemonInstance;
}

export function toOwned(row: PokemonRow): OwnedPokemon {
  return {
    id: row.id,
    index: row.index,
    ownerId: row.ownerId,
    guildId: row.guildId,
    caughtAt: row.caughtAt,
    data: {
      species: row.species,
      form: row.form,
      personality: row.personality >>> 0,
      otId: row.otId >>> 0,
      shiny: row.shiny,
      level: row.level,
      experience: row.experience,
      ivs: row.ivs,
      evs: row.evs,
      nature: row.nature as Nature,
      abilitySlot: row.abilitySlot === 1 ? 1 : 0,
      gender: row.gender as Gender,
      moves: row.moves,
      heldItem: row.heldItem,
      friendship: row.friendship,
      ball: row.ball,
      metLevel: row.metLevel,
      metLocation: row.metLocation,
      versionGroup: row.versionGroup as SpriteVersionGroup,
      nickname: row.nickname,
      hp: row.hp,
      status: row.status as MajorStatus | null,
    },
    partySlot: row.partySlot,
  };
}

export class PokemonRepository {
  constructor(private readonly db: Database) {}

  async insert(ownerId: string, index: number, data: PokemonInstance, guildId: string | null): Promise<OwnedPokemon> {
    const [row] = await this.db
      .insert(pokemon)
      .values({ ...data, ownerId, index, guildId, caughtAt: new Date() })
      .returning();
    return toOwned(row!);
  }

  async findById(id: number): Promise<OwnedPokemon | undefined> {
    const row = await this.db.query.pokemon.findFirst({ where: eq(pokemon.id, id) });
    return row && toOwned(row);
  }

  async findByIndex(ownerId: string, index: number): Promise<OwnedPokemon | undefined> {
    const row = await this.db.query.pokemon.findFirst({ where: and(eq(pokemon.ownerId, ownerId), eq(pokemon.index, index)) });
    return row && toOwned(row);
  }

  async latest(ownerId: string): Promise<OwnedPokemon | undefined> {
    const row = await this.db.query.pokemon.findFirst({ where: eq(pokemon.ownerId, ownerId), orderBy: desc(pokemon.index) });
    return row && toOwned(row);
  }

  async page(ownerId: string, page: number, pageSize: number): Promise<{ items: OwnedPokemon[]; total: number }> {
    const [rows, [totals]] = await Promise.all([
      this.db.query.pokemon.findMany({
        where: eq(pokemon.ownerId, ownerId),
        orderBy: asc(pokemon.index),
        limit: pageSize,
        offset: page * pageSize,
      }),
      this.db.select({ total: count() }).from(pokemon).where(eq(pokemon.ownerId, ownerId)),
    ]);
    return { items: rows.map(toOwned), total: totals?.total ?? 0 };
  }

  async hasSpecies(ownerId: string, species: number): Promise<boolean> {
    const row = await this.db.query.pokemon.findFirst({
      where: and(eq(pokemon.ownerId, ownerId), eq(pokemon.species, species)),
      columns: { id: true },
    });
    return Boolean(row);
  }

  async update(id: number, data: Partial<PokemonInstance>): Promise<void> {
    await this.db.update(pokemon).set(data).where(eq(pokemon.id, id));
  }

  async party(ownerId: string): Promise<OwnedPokemon[]> {
    const rows = await this.db.query.pokemon.findMany({
      where: and(eq(pokemon.ownerId, ownerId), isNotNull(pokemon.partySlot)),
      orderBy: asc(pokemon.partySlot),
    });
    return rows.map(toOwned);
  }

  async setPartySlot(id: number, slot: number | null): Promise<void> {
    await this.db.update(pokemon).set({ partySlot: slot }).where(eq(pokemon.id, id));
  }

  async setPartyOrder(ownerId: string, ids: number[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.update(pokemon).set({ partySlot: null }).where(eq(pokemon.ownerId, ownerId));
      for (const [slot, id] of ids.entries()) {
        await tx.update(pokemon).set({ partySlot: slot }).where(and(eq(pokemon.id, id), eq(pokemon.ownerId, ownerId)));
      }
    });
  }

  async ownedSpecies(ownerId: string): Promise<Set<number>> {
    const rows = await this.db.selectDistinct({ species: pokemon.species }).from(pokemon).where(eq(pokemon.ownerId, ownerId));
    return new Set(rows.map((row) => row.species));
  }

  async boxCount(ownerId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(pokemon)
      .where(and(eq(pokemon.ownerId, ownerId), isNull(pokemon.partySlot)));
    return row?.total ?? 0;
  }
}
