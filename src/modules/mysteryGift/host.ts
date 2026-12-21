import type { Container } from "../../core/container.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import type { PokemonDataSource, PokemonInstance, Rng } from "../../domain/pokemon/types.js";
import type { MysteryGiftHost } from "./script.js";
import type { PokemonReward } from "./types.js";

/** metLocation "Presente": o resumo mostra "Obtido num encontro fatídico" (METLOC_FATEFUL_ENCOUNTER). */
export const EVENT_MET_LOCATION = "Presente";

/** O Pokémon da distribuição: CreateMon com o OT ID do evento, o nível e, se o dono escolheu, os golpes fixos. */
export function eventPokemon(data: PokemonDataSource, reward: PokemonReward, rng?: Rng): PokemonInstance {
  const pokemon = createPokemon(data, {
    species: reward.species,
    level: reward.level,
    versionGroup: "firered-leafgreen",
    otId: reward.otId >>> 0,
    shiny: reward.shiny ?? "personality",
    ball: "poke-ball",
    metLocation: EVENT_MET_LOCATION,
    heldItem: reward.heldItem ?? null,
  }, rng);
  const moves = reward.moves.map((name) => data.move(name)).filter((move): move is NonNullable<typeof move> => Boolean(move));
  // o OT do presente vem do Wonder Card (o nome; sem o bit de gênero, MON_DATA_OT_GENDER fica 0, MALE)
  if (reward.otName) pokemon.otName = reward.otName;
  if (moves.length) pokemon.moves = moves.slice(0, 4).map((move) => ({ move: move.name, pp: move.pp, ppUps: 0 }));
  return pokemon;
}

export function mysteryGiftHost(container: Container, userId: string, guildId: string | null, rng?: Rng): MysteryGiftHost | undefined {
  const repo = container.mysteryGifts;
  if (!repo) return undefined;
  return {
    gift: (id) => repo.find(id),
    delivered: (id) => repo.delivered(userId, id),
    markDelivered: (id) => repo.markDelivered(userId, id),
    async giveEventMon(reward) {
      const pokemon = eventPokemon(container.gameData, reward, rng);
      const { owned } = await container.game.addPokemon(userId, pokemon, guildId);
      container.activity?.({ kind: "received", userId, pokemon });
      const trainer = await container.trainers.find(userId);
      if (trainer && !trainer.selectedPokemonId) await container.trainers.select(userId, owned.id);
      return owned.id;
    },
  };
}
