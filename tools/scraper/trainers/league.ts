import type { TrainerSet } from "../../../src/domain/trainers/types.js";

/**
 * Ordem dos ginásios e da Liga de cada jogo. A ordem, o líder e o mapa vêm dos scripts dos ginásios
 * (data/maps/<Cidade>_Gym/scripts.inc: setflag FLAG_BADGE0N_GET no script de vitória); o nome da insígnia é o
 * nome oficial em inglês (no jogo: "BOULDERBADGE", "STONE BADGE"...). TM e flags são extraídos do script pelo scraper.
 */
export interface GymDefinition {
  order: number;
  leader: string;
  badge: string;
  /** Prefixo da pasta do(s) mapa(s) do ginásio em data/maps (LavaridgeTown_Gym -> _1F e _B1F). */
  mapPrefix: string;
  type: string;
}

export interface LeagueDefinition {
  role: "elite-four" | "champion";
  name: string;
  /** Batalhas possíveis na sala (primeira luta, revanche, variantes pelo inicial). */
  trainers: string[];
  rematches: string[];
  mapName: string;
}

export const GYMS: Record<TrainerSet, GymDefinition[]> = {
  "firered-leafgreen": [
    { order: 1, leader: "TRAINER_LEADER_BROCK", badge: "Boulder Badge", mapPrefix: "PewterCity_Gym", type: "rock" },
    { order: 2, leader: "TRAINER_LEADER_MISTY", badge: "Cascade Badge", mapPrefix: "CeruleanCity_Gym", type: "water" },
    { order: 3, leader: "TRAINER_LEADER_LT_SURGE", badge: "Thunder Badge", mapPrefix: "VermilionCity_Gym", type: "electric" },
    { order: 4, leader: "TRAINER_LEADER_ERIKA", badge: "Rainbow Badge", mapPrefix: "CeladonCity_Gym", type: "grass" },
    { order: 5, leader: "TRAINER_LEADER_KOGA", badge: "Soul Badge", mapPrefix: "FuchsiaCity_Gym", type: "poison" },
    { order: 6, leader: "TRAINER_LEADER_SABRINA", badge: "Marsh Badge", mapPrefix: "SaffronCity_Gym", type: "psychic" },
    { order: 7, leader: "TRAINER_LEADER_BLAINE", badge: "Volcano Badge", mapPrefix: "CinnabarIsland_Gym", type: "fire" },
    { order: 8, leader: "TRAINER_LEADER_GIOVANNI", badge: "Earth Badge", mapPrefix: "ViridianCity_Gym", type: "ground" },
  ],
  emerald: [
    { order: 1, leader: "TRAINER_ROXANNE_1", badge: "Stone Badge", mapPrefix: "RustboroCity_Gym", type: "rock" },
    { order: 2, leader: "TRAINER_BRAWLY_1", badge: "Knuckle Badge", mapPrefix: "DewfordTown_Gym", type: "fighting" },
    { order: 3, leader: "TRAINER_WATTSON_1", badge: "Dynamo Badge", mapPrefix: "MauvilleCity_Gym", type: "electric" },
    { order: 4, leader: "TRAINER_FLANNERY_1", badge: "Heat Badge", mapPrefix: "LavaridgeTown_Gym", type: "fire" },
    { order: 5, leader: "TRAINER_NORMAN_1", badge: "Balance Badge", mapPrefix: "PetalburgCity_Gym", type: "normal" },
    { order: 6, leader: "TRAINER_WINONA_1", badge: "Feather Badge", mapPrefix: "FortreeCity_Gym", type: "flying" },
    { order: 7, leader: "TRAINER_TATE_AND_LIZA_1", badge: "Mind Badge", mapPrefix: "MossdeepCity_Gym", type: "psychic" },
    { order: 8, leader: "TRAINER_JUAN_1", badge: "Rain Badge", mapPrefix: "SootopolisCity_Gym", type: "water" },
  ],
  "ruby-sapphire": [
    { order: 1, leader: "TRAINER_ROXANNE", badge: "Stone Badge", mapPrefix: "RustboroCity_Gym", type: "rock" },
    { order: 2, leader: "TRAINER_BRAWLY", badge: "Knuckle Badge", mapPrefix: "DewfordTown_Gym", type: "fighting" },
    { order: 3, leader: "TRAINER_WATTSON", badge: "Dynamo Badge", mapPrefix: "MauvilleCity_Gym", type: "electric" },
    { order: 4, leader: "TRAINER_FLANNERY", badge: "Heat Badge", mapPrefix: "LavaridgeTown_Gym", type: "fire" },
    { order: 5, leader: "TRAINER_NORMAN", badge: "Balance Badge", mapPrefix: "PetalburgCity_Gym", type: "normal" },
    { order: 6, leader: "TRAINER_WINONA", badge: "Feather Badge", mapPrefix: "FortreeCity_Gym", type: "flying" },
    { order: 7, leader: "TRAINER_TATE_AND_LIZA", badge: "Mind Badge", mapPrefix: "MossdeepCity_Gym", type: "psychic" },
    { order: 8, leader: "TRAINER_WALLACE", badge: "Rain Badge", mapPrefix: "SootopolisCity_Gym", type: "water" },
  ],
};

/**
 * FRLG: PokemonLeague_*Room/scripts.inc (revanche após FLAG_SYS_CAN_LINK_WITH_RS; o Campeão é o rival e a variante
 * sai de VAR_STARTER_MON em PokemonLeague_ChampionsRoom_EventScript_Battle/Rematch).
 * Emerald, Ruby e Sapphire: EverGrandeCity_*Room/scripts.inc (sem revanche da Elite Four).
 */
export const LEAGUE: Record<TrainerSet, LeagueDefinition[]> = {
  "firered-leafgreen": [
    { role: "elite-four", name: "Lorelei", trainers: ["TRAINER_ELITE_FOUR_LORELEI"], rematches: ["TRAINER_ELITE_FOUR_LORELEI_2"], mapName: "PokemonLeague_LoreleisRoom" },
    { role: "elite-four", name: "Bruno", trainers: ["TRAINER_ELITE_FOUR_BRUNO"], rematches: ["TRAINER_ELITE_FOUR_BRUNO_2"], mapName: "PokemonLeague_BrunosRoom" },
    { role: "elite-four", name: "Agatha", trainers: ["TRAINER_ELITE_FOUR_AGATHA"], rematches: ["TRAINER_ELITE_FOUR_AGATHA_2"], mapName: "PokemonLeague_AgathasRoom" },
    { role: "elite-four", name: "Lance", trainers: ["TRAINER_ELITE_FOUR_LANCE"], rematches: ["TRAINER_ELITE_FOUR_LANCE_2"], mapName: "PokemonLeague_LancesRoom" },
    {
      role: "champion",
      name: "{RIVAL}",
      trainers: ["TRAINER_CHAMPION_FIRST_SQUIRTLE", "TRAINER_CHAMPION_FIRST_BULBASAUR", "TRAINER_CHAMPION_FIRST_CHARMANDER"],
      rematches: ["TRAINER_CHAMPION_REMATCH_SQUIRTLE", "TRAINER_CHAMPION_REMATCH_BULBASAUR", "TRAINER_CHAMPION_REMATCH_CHARMANDER"],
      mapName: "PokemonLeague_ChampionsRoom",
    },
  ],
  emerald: [
    { role: "elite-four", name: "Sidney", trainers: ["TRAINER_SIDNEY"], rematches: [], mapName: "EverGrandeCity_SidneysRoom" },
    { role: "elite-four", name: "Phoebe", trainers: ["TRAINER_PHOEBE"], rematches: [], mapName: "EverGrandeCity_PhoebesRoom" },
    { role: "elite-four", name: "Glacia", trainers: ["TRAINER_GLACIA"], rematches: [], mapName: "EverGrandeCity_GlaciasRoom" },
    { role: "elite-four", name: "Drake", trainers: ["TRAINER_DRAKE"], rematches: [], mapName: "EverGrandeCity_DrakesRoom" },
    { role: "champion", name: "Wallace", trainers: ["TRAINER_WALLACE"], rematches: [], mapName: "EverGrandeCity_ChampionsRoom" },
  ],
  "ruby-sapphire": [
    { role: "elite-four", name: "Sidney", trainers: ["TRAINER_SIDNEY"], rematches: [], mapName: "EverGrandeCity_SidneysRoom" },
    { role: "elite-four", name: "Phoebe", trainers: ["TRAINER_PHOEBE"], rematches: [], mapName: "EverGrandeCity_PhoebesRoom" },
    { role: "elite-four", name: "Glacia", trainers: ["TRAINER_GLACIA"], rematches: [], mapName: "EverGrandeCity_GlaciasRoom" },
    { role: "elite-four", name: "Drake", trainers: ["TRAINER_DRAKE"], rematches: [], mapName: "EverGrandeCity_DrakesRoom" },
    { role: "champion", name: "Steven", trainers: ["TRAINER_STEVEN"], rematches: [], mapName: "EverGrandeCity_ChampionsRoom" },
  ],
};
