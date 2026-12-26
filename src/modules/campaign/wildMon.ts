import type { SpeciesData } from "../../domain/gamedata.js";
import type { EditionId, SpriteVersionGroup } from "../../domain/games.js";
import { createPokemon, movePp, wildHeldItem } from "../../domain/pokemon/create.js";
import { random16 } from "../../domain/pokemon/rng.js";
import { SPECIES_UNOWN, type PokemonDataSource, type PokemonInstance, type Rng } from "../../domain/pokemon/types.js";
import { NATURES, type Nature } from "../../domain/stats.js";

/** De onde vem o selvagem do campo: a tabela do mapa, o script (setwildbattle) ou o cão lendário. */
export interface WildMonSource {
  species: SpeciesData;
  level: number;
  /** O jogo do save (padrão: o FireRed). */
  versionGroup?: SpriteVersionGroup;
  /** A versão do save, quando não é a de base. */
  edition?: EditionId | undefined;
  /** CreateMon com OT_ID_PLAYER_ID: o ID/SID do jogador decide se ele é shiny. */
  otId: number;
  metLocation: string;
  /** StartMarowakBattle */
  marowak?: boolean;
  /** StartMarowakBattle com a Silph Scope: CreateMonWithGenderNatureLetter(SPECIES_MAROWAK, 30, 31, MON_FEMALE, NATURE_SERIOUS). */
  mother?: boolean;
  /** StartLegendaryBattle (BATTLE_TYPE_LEGENDARY). */
  legendary?: boolean;
  /** setwildbattle + dowildbattle (BATTLE_TYPE_WILD_SCRIPTED). */
  scripted?: boolean;
  /** CreateRoamerMonInstance: o cão lendário guardado no save. */
  roamer?: PokemonInstance;
  /** A letra do Unown nas câmaras de Tanoby (sUnownLetterSlots). */
  letter?: number;
  /** PickWildMonNature: a natureza que o comedouro de Pokéblock da Safari Zone atraiu. */
  nature?: Nature;
  /** SetUpMassOutbreakEncounter: os golpes do surto da TV, no lugar dos do nível. */
  moves?: readonly string[];
  /** Chuva de Brilho (evento): quantas vezes a personalidade pode ser sorteada até dar shiny. */
  rolls?: number;
}

/**
 * O selvagem como o jogo cria: GenerateWildMon (encontro da tabela), CreateScriptedWildMon (setwildbattle),
 * CreateRoamerMonInstance (o cão lendário) e o SetWildMonHeldItem do começo da batalha.
 */
export function createWildMon(data: PokemonDataSource, source: WildMonSource, rng: Rng): PokemonInstance {
  const { species, versionGroup = "firered-leafgreen" } = source;
  // CreateRoamerMonInstance (StartRoamerBattle): o cão lendário volta do save com a personalidade, o HP e o status de quando fugiu,
  // sem passar pelo GenerateWildMon (nem pelo sorteio de natureza); SetWildMonHeldItem vale para ele também
  if (source.roamer) return { ...source.roamer, metLocation: source.metLocation, heldItem: wildHeldItem(species, versionGroup, rng) };
  // GenerateWildMon: o encontro aleatório sorteia a natureza (Random() % 25) e chama CreateMonWithNature; setwildbattle e lendários são um CreateMon direto
  const wildNature = !source.marowak && !source.legendary && !source.scripted && species.dex !== SPECIES_UNOWN ? { nature: source.nature ?? NATURES[random16(rng) % NATURES.length]! } : {};
  const mother = source.marowak && source.mother ? { gender: "female" as const, nature: "serious" as const, fixedIv: 31 } : {};
  // GenerateWildMon: nas câmaras de Tanoby o Unown vem com a letra do espaço da tabela (GenerateUnownPersonalityByLetter)
  const letter = species.dex === SPECIES_UNOWN && source.letter !== undefined ? { unownLetter: source.letter } : {};
  // SetWildMonHeldItem (pokemon.c:6034) não vale na BATTLE_TYPE_LEGENDARY: o lendário fica sem item e sem o Random() % 100
  const wild = () => createPokemon(data, { species: species.dex, level: source.level, versionGroup, edition: source.edition, otId: source.otId, shiny: "personality", heldItem: source.legendary ? null : "wild", metLocation: source.metLocation, ...wildNature, ...mother, ...letter }, rng);
  // Chuva de Brilho (evento): a personalidade é sorteada de novo até dar shiny, até o limite de vezes
  let created = wild();
  for (let roll = 1; roll < (source.rolls ?? 1) && !created.shiny; roll++) created = wild();
  return source.moves ? { ...created, moves: source.moves.map((move) => ({ move, pp: movePp(data, move), ppUps: 0 })) } : created;
}
