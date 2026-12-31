import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { REGIONS, type RegionId } from "../../domain/games.js";
import type { Database } from "../../db/client.js";
import * as schema from "../../db/schema.js";
import { discordId, saveIn } from "../../db/saves.js";

/**
 * Apaga o jogo de uma pessoa nas duas regiões, tudo numa transação: o cadastro, os Pokémon que estão com ela, a mochila,
 * a Pokédex, a história, as missões, as conquistas, os pontos, os torneios vencidos e os Pokémon tirados pelo dono. O que ela já trocou continua com o dono novo, e o acesso,
 * os bans e os presentes não mudam. Devolve quantos Pokémon foram apagados (undefined: não tinha cadastro).
 */
export async function erasePlayer(db: Database, userId: string): Promise<{ pokemon: number } | undefined> {
  const user = discordId(userId);
  // Kanto usa o ID puro e as outras regiões o ID com o nome delas
  const keys = [user, ...(Object.keys(REGIONS) as RegionId[]).map((region) => saveIn(user, region))];
  const { trainers, pokemon, bagItems, battles, campaigns, pokedex, chatPlayers, chatWeeks, missions, achievements, seasonPoints, mysteryGiftClaims, activeSaves, rooms } = schema;
  return db.transaction(async (tx) => {
    const found = await tx.select({ userId: trainers.userId }).from(trainers).where(inArray(trainers.userId, keys)).for("update");
    if (!found.length) return undefined;
    const gone = await tx.delete(pokemon).where(inArray(pokemon.ownerId, keys)).returning({ id: pokemon.id });
    for (const table of [bagItems, battles, campaigns, pokedex, chatPlayers, chatWeeks, missions, achievements, seasonPoints, mysteryGiftClaims, activeSaves, trainers]) await tx.delete(table).where(inArray(table.userId, keys));
    await tx.delete(rooms).where(and(eq(rooms.kind, "raid-exp"), or(...keys.map((key) => like(rooms.id, "%:" + key)))));
    await tx.delete(rooms).where(and(eq(rooms.kind, "pokemon-tirado"), inArray(sql`${rooms.data} ->> 'save'`, keys)));
    await tx.delete(rooms).where(and(eq(rooms.kind, "tournament-win"), inArray(sql`${rooms.data} ->> 'userId'`, keys)));
    for (const row of await tx.select().from(rooms).where(eq(rooms.kind, "tournament-final")).for("update")) {
      const { players } = row.data as { players: string[] };
      if (players.some((id) => keys.includes(id))) await tx.update(rooms).set({ data: { players: players.filter((id) => !keys.includes(id)) } }).where(and(eq(rooms.kind, row.kind), eq(rooms.id, row.id)));
    }
    return { pokemon: gone.length };
  });
}
