import { eq, inArray, or } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { otIdOf } from "../../db/repositories/TrainerRepository.js";
import * as schema from "../../db/schema.js";
import { insertRows, type RawRow, type Snapshot } from "../../db/transfer.js";

const PARTY_SIZE = 6;

/** O save de uma pessoa num backup, para conferir antes de voltar. */
export interface SavedPlayer {
  money: number;
  map: string;
  badges: number;
  pokemon: number;
}

const rowsOf = (snapshot: Snapshot, table: string, key: string, column = "user_id"): RawRow[] => (snapshot.tables[table] ?? []).filter((row) => row[column] === key);

export function savedPlayer(snapshot: Snapshot, key: string): SavedPlayer | undefined {
  const [trainer] = rowsOf(snapshot, "trainers", key);
  const [campaign] = rowsOf(snapshot, "campaigns", key);
  if (!trainer || !campaign) return undefined;
  const state = (typeof campaign.state === "string" ? JSON.parse(campaign.state) : campaign.state) as { map?: string; flags?: string[] };
  return {
    money: Number(trainer.money),
    map: state.map ?? "",
    badges: (state.flags ?? []).filter((flag) => /^FLAG_BADGE0[1-8]_GET$/.test(flag)).length,
    pokemon: rowsOf(snapshot, "pokemon", key, "owner_id").length,
  };
}

/**
 * Volta o save de uma pessoa só para como estava no backup (história, mochila, dinheiro, Pokédex e Pokémon), tudo numa
 * transação, sem mexer em mais ninguém e sem duplicar Pokémon: quem ela trocou depois continua com o dono novo, quem ela
 * recebeu em troca continua com ela, e quem o dono do bot tirou não volta. Missões, conquistas e pontos ficam como estão.
 */
export async function restorePlayer(db: Database, snapshot: Snapshot, key: string): Promise<{ pokemon: number; traded: number; kept: number } | undefined> {
  const [trainer] = rowsOf(snapshot, "trainers", key);
  const [campaign] = rowsOf(snapshot, "campaigns", key);
  if (!trainer || !campaign) return undefined;
  const saved = rowsOf(snapshot, "pokemon", key, "owner_id");
  const ids = saved.map((row) => Number(row.id));
  const { trainers, pokemon, rooms, battles, bagItems, pokedex, campaigns } = schema;
  return db.transaction(async (tx) => {
    const [now] = await tx.select().from(trainers).where(eq(trainers.userId, key)).for("update");
    if (!now) return undefined;
    const mine = eq(pokemon.ownerId, key);
    const current = await tx.select({ id: pokemon.id, ownerId: pokemon.ownerId, otId: pokemon.otId }).from(pokemon).where(ids.length ? or(mine, inArray(pokemon.id, ids)) : mine).orderBy(pokemon.index).for("update");
    const taken = new Set((await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.kind, "pokemon-tirado"))).map((row) => Number(row.id)));
    const elsewhere = new Set(current.filter((row) => row.ownerId !== key).map((row) => row.id));
    const back = saved.filter((row) => !elsewhere.has(Number(row.id)) && !taken.has(Number(row.id)));
    const known = new Set(ids);
    const own = otIdOf(now);
    const kept = current.filter((row) => row.ownerId === key && !known.has(row.id) && row.otId >>> 0 !== own);

    // a equipe do backup sem buracos; se alguém dela foi trocado, quem veio na troca ocupa a vaga
    const partySize = saved.filter((row) => row.party_slot !== null && row.party_slot !== undefined).length;
    const party = back.filter((row) => row.party_slot !== null && row.party_slot !== undefined).sort((a, b) => Number(a.party_slot) - Number(b.party_slot));
    const slots = new Map(party.map((row, slot) => [Number(row.id), slot]));
    const fill = new Map(kept.slice(0, Math.max(0, Math.min(PARTY_SIZE, partySize) - party.length)).map((row, index) => [row.id, party.length + index]));

    const gone = current.filter((row) => row.ownerId === key && !kept.includes(row)).map((row) => row.id);
    if (gone.length) await tx.delete(pokemon).where(inArray(pokemon.id, gone));
    let next = Math.max(now.nextIndex, Number(trainer.next_index), ...saved.map((row) => Number(row.index) + 1));
    await tx.update(pokemon).set({ partySlot: null }).where(mine);
    for (const row of kept) await tx.update(pokemon).set({ index: next++, partySlot: fill.get(row.id) ?? null }).where(eq(pokemon.id, row.id));
    await insertRows(tx as never, pokemon, back.map((row) => ({ ...row, party_slot: slots.get(Number(row.id)) ?? null })));

    const selected = Number(trainer.selected_pokemon_id);
    await tx
      .update(trainers)
      .set({ money: Number(trainer.money), nextIndex: next, selectedPokemonId: back.some((row) => Number(row.id) === selected) ? selected : null })
      .where(eq(trainers.userId, key));
    await tx.delete(battles).where(eq(battles.userId, key));
    await tx.delete(bagItems).where(eq(bagItems.userId, key));
    await insertRows(tx as never, bagItems, rowsOf(snapshot, "bag_items", key));
    await tx.delete(pokedex).where(eq(pokedex.userId, key));
    await insertRows(tx as never, pokedex, rowsOf(snapshot, "pokedex", key));
    await tx.delete(campaigns).where(eq(campaigns.userId, key));
    await insertRows(tx as never, campaigns, [campaign]);
    return { pokemon: back.length, traded: elsewhere.size, kept: kept.length };
  });
}
