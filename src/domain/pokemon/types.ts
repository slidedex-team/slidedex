import type { GrowthRate, SpeciesData, VersionLearnset } from "../gamedata.js";
import type { SpriteVersionGroup } from "../games.js";
import type { PokemonCondition } from "./condition.js";
import type { Gender } from "../personality.js";
import type { Nature, StatBlock } from "../stats.js";

export interface MoveSlot {
  move: string;
  pp: number;
  ppUps: number;
}

export type MajorStatus = "sleep" | "freeze" | "paralysis" | "poison" | "toxic" | "burn";

export interface PokemonInstance {
  species: number;
  form: string;
  personality: number;
  otId: number;
  shiny: boolean;
  level: number;
  experience: number;
  ivs: StatBlock;
  evs: StatBlock;
  nature: Nature;
  abilitySlot: 0 | 1;
  gender: Gender;
  moves: MoveSlot[];
  heldItem: string | null;
  friendship: number;
  ball: string;
  metLevel: number;
  metLocation: string;
  versionGroup: SpriteVersionGroup;
  nickname: string | null;
  hp: number | null;
  status: MajorStatus | null;
  /** status1 & STATUS1_SLEEP: os turnos de sono que faltam, só com status "sleep"; ausente em quem dormiu antes de ela ser guardada. */
  sleepTurns?: number | null;
  /** Os EVs do último CalculateMonStats, enquanto os ganhos em batalha não viram atributo; ausente = os próprios evs. */
  statEvs?: StatBlock | null;
  /** Ovo (MON_DATA_IS_EGG): a amizade guarda os ciclos que faltam para chocar, como no jogo. */
  isEgg?: boolean;
  /**
   * Treinador original (MON_DATA_OT_NAME/MON_DATA_OT_GENDER) quando já se sabe: troca com NPC, troca entre jogadores,
   * Mystery Gift e ovo chocado. Sem ele, quem tem o OT ID do dono é dele (originalTrainer).
   */
  otName?: string;
  otGender?: "male" | "female";
  /** O Deoxys que está num save de LeafGreen: usa os atributos e os golpes por nível da Defense (domain/pokemon/deoxys.ts). */
  leafGreen?: true;
  /** O Deoxys que está num save de Hoenn com a versão escolhida: Speed no Emerald, Normal em Ruby e Sapphire. */
  hoennForm?: "speed" | "normal";
  /** As condições de concurso e o brilho que os Pokéblocks deram; ausente: tudo em 0. */
  condition?: PokemonCondition;
  /** As fitas (MON_DATA_*_RIBBON), com os nomes de RIBBONS do PokéNav. */
  ribbons?: string[];
}

export interface PokemonDataSource {
  species(dex: number): SpeciesData | undefined;
  learnset(species: string, versionGroup: SpriteVersionGroup): VersionLearnset | undefined;
  move(name: string): { name: string; pp: number } | undefined;
  experienceForLevel(growthRate: GrowthRate, level: number): number;
}

export interface Rng {
  next32(): number;
  /** Random() do jogo: um passo do LCG, os 16 bits de cima. Quem tem isso é o LCG da Gen 3. */
  next16?(): number;
}

export const MAX_LEVEL = 100;
export const MAX_MON_MOVES = 4;

export const SPECIES_UNOWN = 201;
export const SPECIES_SHEDINJA = 292;
export const SPECIES_DEOXYS = 386;
export const SPECIES_SPINDA = 327;
