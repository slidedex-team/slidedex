import type { ApplicationCommandOptionChoiceData, Guild } from "discord.js";
import type { Container } from "../core/container.js";
import { matchChoices } from "../core/slash/options.js";
import { gameOf } from "../db/saves.js";
import { hasPokedex, inDex, pokedexFlags, shownNumber } from "../modules/pokedex/dex.js";
import { pokemonName } from "../modules/pokemon/presentPokemon.js";
import { places } from "../modules/moderation/places.js";
import { guildNames } from "./trainer/ranking.js";

type Choice = ApplicationCommandOptionChoiceData;

/** A equipe pela posição: "2. Pikachu · Nv. 12", valor 2. */
export async function partyChoices(container: Container, userId: string, typed: string): Promise<Choice[]> {
  const party = await container.game.party(userId);
  const entries = party.map((owned, slot) => ({ slot: slot + 1, name: pokemonName(container, owned.data), level: owned.data.isEgg ? undefined : owned.data.level }));
  return matchChoices(entries, typed, (entry) => [String(entry.slot), entry.name]).map((entry) => ({ name: entry.slot + ". " + entry.name + (entry.level ? " · Nv. " + entry.level : ""), value: entry.slot }));
}

/** Os itens da mochila: "Potion ×3", valor o nome do item. */
export async function bagChoices(container: Container, userId: string, typed: string): Promise<Choice[]> {
  const bag = await container.bag.get(userId);
  const entries = Object.entries(bag)
    .map(([name, quantity]) => ({ name, quantity, label: container.gameData.item(name)?.displayName ?? name }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  return matchChoices(entries, typed, (entry) => [entry.label, entry.name]).map((entry) => ({ name: entry.label + " ×" + entry.quantity, value: entry.name }));
}

/** As espécies que a pessoa já viu na Pokédex: "#025 Pikachu", valor o número. */
export async function seenSpeciesChoices(container: Container, userId: string, typed: string): Promise<Choice[]> {
  if (!(await container.trainers.find(userId)) || !(await hasPokedex(container, userId))) return [];
  const flags = await pokedexFlags(container, userId);
  const game = gameOf(userId);
  const seen = container.gameData.allSpecies.filter((species) => inDex(flags, species, game) && flags.seen.has(species.dex));
  const number = (species: (typeof seen)[number]) => shownNumber(flags, species, game);
  return matchChoices(seen, typed, (species) => [String(number(species)), species.displayName, species.name]).map((species) => ({ name: "#" + String(number(species)).padStart(3, "0") + " " + species.displayName, value: String(number(species)) }));
}

/** Todas as espécies (o /adm pokemon): valor o nome da espécie. */
export function speciesChoices(container: Container, typed: string): Choice[] {
  return matchChoices([...container.gameData.allSpecies], typed, (species) => [String(species.dex), species.displayName, species.name]).map((species) => ({ name: "#" + String(species.dex).padStart(3, "0") + " " + species.displayName, value: species.name }));
}

/** Todos os itens do jogo (o /adm item): valor o nome do item. */
export function itemChoices(container: Container, typed: string): Choice[] {
  return matchChoices([...container.gameData.allItems], typed, (item) => [item.displayName, item.name]).map((item) => ({ name: item.displayName, value: item.name }));
}

/** Os lugares do jogo (a moderação fecha cada um com os andares e as partes juntos): valor o nome. */
export function placeChoices(typed: string): Choice[] {
  return matchChoices([...places().values()], typed, (place) => [place.label]).map((place) => ({ name: place.label, value: place.label }));
}

/** Os treinadores deste servidor pelo nome de usuário do Discord: valor o id. */
export async function playerChoices(container: Container, guild: Guild | null, typed: string): Promise<Choice[]> {
  if (!guild) return [];
  const names = await guildNames(guild, await container.trainers.ids());
  const entries = [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return matchChoices(entries, typed, (entry) => [entry.name]).map((entry) => ({ name: entry.name, value: entry.id }));
}
