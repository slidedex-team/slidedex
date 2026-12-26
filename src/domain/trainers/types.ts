/**
 * Formato de data/generated/gen3/trainers.json (gerado por `tsx tools/scraper/cli.ts trainers`).
 * Tudo vem de gTrainers (src/data/trainers.h + src/data/trainer_parties.h), gTrainerClassNames,
 * gTrainerMoneyTable (src/battle_main.c) e dos scripts de mapa (data/maps/*) de pokefirered e pokeemerald.
 */

export const TRAINER_VERSION_GROUPS = ["firered-leafgreen", "emerald"] as const;
export type TrainerVersionGroup = (typeof TRAINER_VERSION_GROUPS)[number];

/** Os conjuntos de treinadores: os dos jogos de base e o de Ruby e Sapphire, que são batalhas do Emerald com outra gente. */
export const TRAINER_SETS = [...TRAINER_VERSION_GROUPS, "ruby-sapphire"] as const;
export type TrainerSet = (typeof TRAINER_SETS)[number];

/** union TrainerMonPtr / partyFlags (include/data.h no Emerald, include/battle.h no FRLG). */
export type TrainerPartyType = "NoItemDefaultMoves" | "NoItemCustomMoves" | "ItemDefaultMoves" | "ItemCustomMoves";

export interface TrainerMonData {
  /** Número da Pokédex nacional. */
  species: number;
  /** Constante SPECIES_* do decomp. */
  speciesConstant: string;
  /** Nome da espécie em species.json (slug). */
  speciesName: string;
  /** Soma dos bytes (charmap.txt) de gSpeciesNames[species], usada no hash de CreateNPCTrainerParty. */
  speciesNameHash: number;
  level: number;
  /** .iv da struct (0-255); CreateNPCTrainerParty usa fixedIV = iv * MAX_PER_STAT_IVS / 255. */
  iv: number;
  heldItem: string | null;
  /** Golpes customizados (só nos tipos *CustomMoves); MOVE_NONE vira slot vazio e é omitido. */
  moves: string[] | null;
}

export type TrainerGender = "male" | "female";

export type TrainerLocationVia = "sight" | "talk" | "script" | "rematch";

export interface TrainerLocation {
  /** MAP_* do map.json. */
  map: string;
  /** Nome da pasta do mapa (data/maps/<mapName>). */
  mapName: string;
  /** Nome legível derivado da pasta do mapa ("PewterCity_Gym" -> "Pewter City Gym"). */
  name: string;
  /** MAPSEC_* (region_map_section do map.json). */
  section: string;
  /** Nome da seção no mapa da região (region_map_sections.json), em caixa normal. */
  sectionName: string;
  /** sight: object event com trainer_type; talk: object event sem visão; script: chamado por script do mapa; rematch: tabela de revanche. */
  via: TrainerLocationVia;
  /** Label do script que dispara a batalha. */
  script: string | null;
  x?: number;
  y?: number;
  /** trainer_sight_or_berry_tree_id do object event. */
  sight?: number;
}

export interface TrainerTextRefs {
  intro?: string;
  defeat?: string;
  postBattle?: string;
  notEnoughMons?: string;
  /** trainerbattle_earlyrival: texto quando o rival vence. */
  victory?: string;
}

export interface TrainerData {
  /** Constante TRAINER_* (índice em gTrainers). */
  id: string;
  index: number;
  trainerClass: string;
  /** Nome da classe como no jogo (gTrainerClassNames, {PKMN} -> "PKMN"). */
  className: string;
  /** Nome como no jogo (trainerName, caixa alta). */
  name: string;
  displayName: string;
  gender: TrainerGender;
  encounterMusic: string;
  /** TRAINER_PIC_*. */
  pic: string;
  /** Id do arquivo em assets/battle/<vg>/trainers/front/<picFile>.png (battle-assets.json trainerFronts). */
  picFile: string | null;
  /** Itens de batalha (até MAX_TRAINER_ITEMS = 4), sem ITEM_NONE. */
  items: string[];
  aiFlags: string[];
  doubleBattle: boolean;
  partyType: TrainerPartyType;
  party: TrainerMonData[];
  /** Soma dos bytes (charmap.txt) de trainerName, usada no hash de CreateNPCTrainerParty. */
  nameHash: number;
  /** Valor da classe em gTrainerMoneyTable (ou o padrão da entrada 0xFF). */
  baseMoney: number;
  locations: TrainerLocation[];
  /** Labels de texto (chaves em VersionTrainers.texts). */
  texts: TrainerTextRefs;
  /** Variante de revanche: Emerald gRematchTable (battle_setup.c) / FRLG sRematches (vs_seeker.c). */
  rematch?: { base: string; tier: number };
  /** Batalha escolhida pelo script conforme VAR_STARTER_MON (rival). */
  playerStarter?: string;
}

export interface TrainerClassData {
  id: number;
  name: string;
  displayName: string;
  money: number;
}

export interface GymData {
  order: number;
  leader: string;
  /** Revanches do líder (Emerald gRematchTable). */
  rematches: string[];
  badge: string;
  badgeFlag: string | null;
  defeatedFlag: string | null;
  tm: { item: string; move: string } | null;
  tmFlag: string | null;
  map: string;
  maps: string[];
  city: string;
  type: string;
  doubleBattle: boolean;
  trainers: string[];
}

export interface LeagueVariant {
  trainer: string;
  /** Inicial escolhido pelo jogador que leva a esta variante (VAR_STARTER_MON). */
  playerStarter?: string;
  rematch: boolean;
}

export interface LeagueMemberData {
  order: number;
  role: "elite-four" | "champion";
  name: string;
  trainer: string;
  variants: LeagueVariant[];
  map: string;
  defeatedFlag: string | null;
}

export interface VersionTrainers {
  repo: "pokefirered" | "pokeemerald" | "pokeruby";
  commit: string;
  classes: Record<string, TrainerClassData>;
  /** gTrainerMoneyTable na ordem do jogo; classe 0xFF = padrão. */
  moneyTable: { trainerClass: string; value: number }[];
  defaultMoney: number;
  trainers: TrainerData[];
  gyms: GymData[];
  league: LeagueMemberData[];
  /** Textos em inglês por label do script (data/maps/*, data/text/*). */
  texts: Record<string, string>;
  /** pokeruby constants/version.inc: o mesmo nome no script é um treinador em cada versão (TRAINER_MUSEUM_2F_GRUNT_1). */
  symbols?: Record<"ruby" | "sapphire", Record<string, string>>;
}

export interface TrainersFile {
  schemaVersion: 1;
  generatedAt: string;
  versionGroups: Record<TrainerSet, VersionTrainers>;
}
