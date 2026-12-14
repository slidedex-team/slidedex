import { pokemonSlug } from "../../../src/domain/sprites.js";
import type { PokeApiClient } from "../pokeapi/client.js";
import {
  idFromUrl,
  type Pokemon,
  type PokemonForm,
  type PokemonSpecies,
  type VersionGroup,
} from "../pokeapi/types.js";

export interface CollectedForm {
  key: string;
  fileKey: string;
  pokemonId: number;
  name: string;
  isDefault: boolean;
  introducedIn: string;
}

export interface CollectedSpecies {
  dex: number;
  species: string;
  displayName: string;
  slug: string;
  genderRate: number;
  forms: CollectedForm[];
}

const MAX_GENERATION = 3;

async function isWithinEra(api: PokeApiClient, versionGroup: string): Promise<boolean> {
  const group = await api.get<VersionGroup>(`version-group/${versionGroup}`);
  return idFromUrl(group.generation.url) <= MAX_GENERATION;
}

function remoteFileKey(pokemon: Pokemon, form: PokemonForm): string {
  if (pokemon.id >= 10000 || form.is_default) return String(pokemon.id);
  return `${pokemon.id}-${form.form_name}`;
}

export async function collectSpecies(api: PokeApiClient, dex: number): Promise<CollectedSpecies> {
  const species = await api.get<PokemonSpecies>(`pokemon-species/${dex}`);
  const displayName = species.names.find((n) => n.language.name === "en")?.name ?? species.name;
  const forms: CollectedForm[] = [];

  for (const variety of species.varieties) {
    const pokemon = await api.get<Pokemon>(`pokemon/${idFromUrl(variety.pokemon.url)}`);
    const pokemonForms = await Promise.all(
      pokemon.forms.map((ref) => api.get<PokemonForm>(`pokemon-form/${idFromUrl(ref.url)}`)),
    );
    for (const form of pokemonForms) {
      if (!(await isWithinEra(api, form.version_group.name))) continue;
      forms.push({
        key: form.form_name || "default",
        fileKey: remoteFileKey(pokemon, form),
        pokemonId: pokemon.id,
        name: form.name,
        isDefault: variety.is_default && form.is_default,
        introducedIn: form.version_group.name,
      });
    }
  }

  forms.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));

  return {
    dex,
    species: species.name,
    displayName,
    slug: pokemonSlug(dex, species.name),
    genderRate: species.gender_rate,
    forms,
  };
}
