import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { evolutionTarget } from "../../domain/evolution/index.js";
import type { PendingEvolution } from "../../domain/items/index.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { nationalDexEnabled } from "../pokedex/dex.js";

/**
 * TryEvolvePokemon (pokefirered src/battle_main.c): só quando a batalha termina em vitória
 * (FreeResetData_ReturnToOvOrDoEvolutions checa B_OUTCOME_WON, então captura e fuga não contam), cada Pokémon que
 * subiu de nível na batalha (gLeveledUpInBattle) tenta evoluir por nível, um de cada vez, podendo parar com B.
 */
const TTL_MS = 30 * 60_000;
const pending = new Map<string, { ids: number[]; expiresAt: number }>();

/** Índices da equipe que subiram de nível (nível depois maior que o de antes). */
export function leveledUp(before: readonly (number | undefined)[], after: readonly (PokemonInstance | undefined)[]): number[] {
  const indices: number[] = [];
  after.forEach((data, index) => {
    const old = before[index];
    if (data && old !== undefined && data.level > old) indices.push(index);
  });
  return indices;
}

/** Guarda quem subiu de nível numa batalha vencida (ids na ordem da equipe, como o laço do jogo). */
export function rememberLevelUps(userId: string, pokemonIds: number[]): void {
  if (!pokemonIds.length) pending.delete(userId);
  else pending.set(userId, { ids: [...pokemonIds], expiresAt: Date.now() + TTL_MS });
}

/** Próxima evolução depois da batalha (tira da fila quem não evolui), ou undefined quando acabou. */
export async function nextBattleEvolution(container: Container, userId: string, hour: number): Promise<{ owned: OwnedPokemon; evolution: PendingEvolution } | undefined> {
  const entry = pending.get(userId);
  if (!entry) return undefined;
  if (entry.expiresAt < Date.now()) {
    pending.delete(userId);
    return undefined;
  }
  // a cena de evolução cancela sozinha o que passa do Mew sem a National Dex (Golbat -> Crobat, Chansey -> Blissey…)
  const nationalDex = await nationalDexEnabled(container, userId);
  while (entry.ids.length) {
    const id = entry.ids.shift()!;
    const owned = await container.pokemon.findById(id);
    if (!owned || owned.ownerId !== userId) continue;
    const check = evolutionTarget(container.gameData, owned.data, { kind: "level-up", hour, nationalDex });
    if (!check.evolves && check.reason !== "national-dex-required") continue;
    if (!entry.ids.length) pending.delete(userId);
    return { owned, evolution: { species: check.species, method: check.method, cancelable: true, ...(check.evolves ? {} : { nationalDexStop: true }) } };
  }
  pending.delete(userId);
  return undefined;
}
