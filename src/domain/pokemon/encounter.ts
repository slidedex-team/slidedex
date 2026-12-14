import type { SpriteVersionGroup } from "../games.js";
import { hasFixedGender, type Gender } from "../personality.js";
import { abilityOf } from "./stats.js";
import { natureFromPersonality, type Nature } from "../stats.js";
import { rollPersonality, withPersonality } from "./create.js";
import { random16 } from "./rng.js";
import type { PokemonDataSource, PokemonInstance, Rng } from "./types.js";

/**
 * CreateWildMon + PickWildMonNature (pokeemerald wild_encounter.c): com Cute Charm na frente, 2/3 de chance
 * do selvagem vir do gênero oposto; com Synchronize, 50% de vir com a natureza do líder. FireRed/LeafGreen e
 * Ruby/Sapphire não têm nenhum dos dois no encontro selvagem.
 */
export function applyLeadEncounterAbility(
  data: PokemonDataSource,
  wild: PokemonInstance,
  lead: PokemonInstance | undefined,
  versionGroup: SpriteVersionGroup,
  rng: Rng,
): PokemonInstance {
  if (versionGroup !== "emerald" || !lead) return wild;
  const species = data.species(wild.species);
  const leadSpecies = data.species(lead.species);
  if (!species || !leadSpecies) return wild;
  const ability = abilityOf(lead, leadSpecies);
  let gender: Gender | undefined;
  let nature: Nature | undefined;
  if (ability === "cute-charm" && !hasFixedGender(species.genderRate) && random16(rng) % 3 !== 0) gender = lead.gender === "female" ? "male" : "female";
  if (ability === "synchronize" && random16(rng) % 2 === 0) nature = natureFromPersonality(lead.personality);
  if (gender === undefined && nature === undefined) return wild;
  return withPersonality(wild, species, rollPersonality(species.genderRate, { gender, nature }, rng));
}
