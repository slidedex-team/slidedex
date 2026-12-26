import { and, asc, count, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Gender } from "../../domain/personality.js";
import { SPECIES_DEOXYS, type MajorStatus, type PokemonInstance } from "../../domain/pokemon/types.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import type { Nature } from "../../domain/stats.js";
import { cleanNickname } from "../../domain/pokemon/nickname.js";
import { metLocationOf } from "../../modules/pokemon/metLocation.js";
import type { Database } from "../client.js";
import { saveKey, saveOwner } from "../saves.js";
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
    ownerId: saveOwner(row.ownerId),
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
      metLocation: metLocationOf(row.metLocation),
      versionGroup: row.versionGroup as SpriteVersionGroup,
      // apelidos de antes do filtro (com * _ ` e outros que viram formatação no Discord) aparecem já limpos
      nickname: row.nickname === null ? null : cleanNickname(row.nickname) || null,
      hp: row.hp,
      status: row.status as MajorStatus | null,
      ...(row.status === "sleep" && row.sleepTurns ? { sleepTurns: row.sleepTurns } : {}),
      ...(row.statEvs ? { statEvs: row.statEvs } : {}),
      ...(row.isEgg ? { isEgg: true } : {}),
      ...(row.otName ? { otName: row.otName } : {}),
      ...(row.otGender === "male" || row.otGender === "female" ? { otGender: row.otGender } : {}),
      // no banco basta a forma: Defense é de um save de LeafGreen, Speed do Emerald e Normal de Ruby e Sapphire (settledIn)
      ...(row.species === SPECIES_DEOXYS && row.form === "defense" ? { leafGreen: true as const } : {}),
      ...(row.species === SPECIES_DEOXYS && (row.form === "speed" || row.form === "normal") ? { hoennForm: row.form } : {}),
      ...(row.condition ? { condition: row.condition } : {}),
      ...(row.ribbons?.length ? { ribbons: row.ribbons } : {}),
    },
    partySlot: row.partySlot,
  };
}

/**
 * O que vai para o banco. A contagem de sono é parte do status: quem deixa de dormir perde a contagem. EVs gravados sem
 * statEvs são os de quem acabou de passar por CalculateMonStats: os atributos já contam todos.
 */
function columnsOf<T extends Partial<PokemonInstance>>(data: T): T {
  return {
    ...data,
    ...("status" in data && data.status !== "sleep" ? { sleepTurns: null } : {}),
    ...("evs" in data ? { statEvs: data.statEvs ?? null } : {}),
  };
}

export class PokemonRepository {
  constructor(private readonly db: Database) {}

  async insert(ownerId: string, index: number, data: PokemonInstance, guildId: string | null): Promise<OwnedPokemon> {
    const [row] = await this.db
      .insert(pokemon)
      .values({ ...columnsOf(data), ownerId: saveKey(ownerId), index, guildId, caughtAt: new Date() })
      .returning();
    return toOwned(row!);
  }

  async findById(id: number): Promise<OwnedPokemon | undefined> {
    const row = await this.db.query.pokemon.findFirst({ where: eq(pokemon.id, id) });
    return row && toOwned(row);
  }

  async findByIndex(ownerId: string, index: number): Promise<OwnedPokemon | undefined> {
    const row = await this.db.query.pokemon.findFirst({ where: and(eq(pokemon.ownerId, saveKey(ownerId)), eq(pokemon.index, index)) });
    return row && toOwned(row);
  }

  async latest(ownerId: string): Promise<OwnedPokemon | undefined> {
    const row = await this.db.query.pokemon.findFirst({ where: eq(pokemon.ownerId, saveKey(ownerId)), orderBy: desc(pokemon.index) });
    return row && toOwned(row);
  }

  async page(ownerId: string, page: number, pageSize: number): Promise<{ items: OwnedPokemon[]; total: number }> {
    const [rows, [totals]] = await Promise.all([
      this.db.query.pokemon.findMany({
        where: eq(pokemon.ownerId, saveKey(ownerId)),
        orderBy: asc(pokemon.index),
        limit: pageSize,
        offset: page * pageSize,
      }),
      this.db.select({ total: count() }).from(pokemon).where(eq(pokemon.ownerId, saveKey(ownerId))),
    ]);
    return { items: rows.map(toOwned), total: totals?.total ?? 0 };
  }

  async hasSpecies(ownerId: string, species: number): Promise<boolean> {
    const row = await this.db.query.pokemon.findFirst({
      where: and(eq(pokemon.ownerId, saveKey(ownerId)), eq(pokemon.species, species)),
      columns: { id: true },
    });
    return Boolean(row);
  }

  async update(id: number, data: Partial<PokemonInstance>): Promise<void> {
    await this.db.update(pokemon).set(columnsOf(data)).where(eq(pokemon.id, id));
  }

  /** Solto (ReleaseMon): sai do banco, só se ainda é dele. */
  async release(ownerId: string, id: number): Promise<boolean> {
    const rows = await this.db.delete(pokemon).where(and(eq(pokemon.id, id), eq(pokemon.ownerId, saveKey(ownerId)))).returning({ id: pokemon.id });
    return rows.length > 0;
  }

  async party(ownerId: string): Promise<OwnedPokemon[]> {
    const rows = await this.db.query.pokemon.findMany({
      where: and(eq(pokemon.ownerId, saveKey(ownerId)), isNotNull(pokemon.partySlot)),
      orderBy: asc(pokemon.partySlot),
    });
    return rows.map(toOwned);
  }

  /** Os Pokémon do PC, na ordem em que chegaram. */
  async boxed(ownerId: string): Promise<OwnedPokemon[]> {
    const rows = await this.db.query.pokemon.findMany({ where: and(eq(pokemon.ownerId, saveKey(ownerId)), isNull(pokemon.partySlot)), orderBy: asc(pokemon.index) });
    return rows.map(toOwned);
  }

  async setPartySlot(id: number, slot: number | null): Promise<void> {
    await this.db.update(pokemon).set({ partySlot: slot }).where(eq(pokemon.id, id));
  }

  async setPartyOrder(ownerId: string, ids: number[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.update(pokemon).set({ partySlot: null }).where(eq(pokemon.ownerId, saveKey(ownerId)));
      for (const [slot, id] of ids.entries()) {
        await tx.update(pokemon).set({ partySlot: slot }).where(and(eq(pokemon.id, id), eq(pokemon.ownerId, saveKey(ownerId))));
      }
    });
  }

  /**
   * Troca: cada Pokémon vai para o outro dono, na vaga da equipe do que ele mandou (como o SWAP do jogo).
   * Confere dentro da transação que os dois ainda são dos donos e estão na equipe.
   */
  async trade(
    first: { id: number; ownerId: string; newIndex: number; data: PokemonInstance },
    second: { id: number; ownerId: string; newIndex: number; data: PokemonInstance },
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const rows = await tx.select().from(pokemon).where(inArray(pokemon.id, [first.id, second.id])).for("update");
      const a = rows.find((row) => row.id === first.id);
      const b = rows.find((row) => row.id === second.id);
      if (!a || !b || a.ownerId !== saveKey(first.ownerId) || b.ownerId !== saveKey(second.ownerId) || a.partySlot === null || b.partySlot === null) return false;
      await tx.update(pokemon).set({ ...columnsOf(first.data), ownerId: saveKey(second.ownerId), index: first.newIndex, partySlot: b.partySlot }).where(eq(pokemon.id, first.id));
      await tx.update(pokemon).set({ ...columnsOf(second.data), ownerId: saveKey(first.ownerId), index: second.newIndex, partySlot: a.partySlot }).where(eq(pokemon.id, second.id));
      return true;
    });
  }

  /**
   * A Pokémon Box: o Pokémon passa de um save para o outro da mesma pessoa, para o PC de lá. Os dois saves vão com o nome
   * inteiro (123.kanto, 123.hoenn). Com a linha travada, confere que ele ainda está no save e no lugar em que foi visto.
   */
  async changeSave(owned: Pick<OwnedPokemon, "id" | "partySlot">, from: string, to: string, newIndex: number, data: PokemonInstance): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(pokemon).where(eq(pokemon.id, owned.id)).for("update");
      if (!row || row.ownerId !== saveKey(from) || row.partySlot !== owned.partySlot) return false;
      await tx.update(pokemon).set({ ...columnsOf(data), ownerId: saveKey(to), index: newIndex, partySlot: null }).where(eq(pokemon.id, owned.id));
      return true;
    });
  }

  async ownedSpecies(ownerId: string): Promise<Set<number>> {
    const rows = await this.db.selectDistinct({ species: pokemon.species }).from(pokemon).where(and(eq(pokemon.ownerId, saveKey(ownerId)), eq(pokemon.isEgg, false)));
    return new Set(rows.map((row) => row.species));
  }

  async boxCount(ownerId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(pokemon)
      .where(and(eq(pokemon.ownerId, saveKey(ownerId)), isNull(pokemon.partySlot)));
    return row?.total ?? 0;
  }
}
