import { createPokemon, initialMoveset, movePp, withPersonality } from "../pokemon/create.js";
import { cryptoRng } from "../pokemon/rng.js";
import { MAX_MON_MOVES, type PokemonDataSource, type PokemonInstance, type Rng } from "../pokemon/types.js";
import type { TrainerData, TrainerSet, TrainerVersionGroup } from "./types.js";

/** include/constants/pokemon.h: MAX_PER_STAT_IVS. */
export const MAX_PER_STAT_IVS = 31;
/** include/constants/pokemon.h: SHINY_ODDS (GET_SHINY_VALUE < 8 é shiny). */
const SHINY_ODDS = 8;
/** PARTY_SIZE / 2: limite de cada treinador numa batalha contra dois treinadores (Emerald, BATTLE_TYPE_TWO_OPPONENTS). */
const TWO_OPPONENTS_PARTY_SIZE = 3;

export interface TrainerPartyOptions {
  /** Emerald: batalha contra dois treinadores (trainerbattle com TRAINER_BATTLE_SET_TRAINER_A/B): cada um leva no máximo 3. */
  twoOpponents?: boolean;
  /** MON_DATA_MET_LOCATION (GetCurrentRegionMapSectionId no jogo). */
  metLocation?: string;
  /** De onde sai o golpe por nível de quem não tem golpe escolhido: o conjunto do treinador, quando não é o da batalha. */
  learnset?: TrainerSet;
}

/** fixedIV = partyData[i].iv * MAX_PER_STAT_IVS / 255 (divisão inteira, CreateNPCTrainerParty). */
export function trainerFixedIv(iv: number): number {
  return Math.trunc((iv * MAX_PER_STAT_IVS) / 255);
}

/**
 * Personalidades da equipe como em CreateNPCTrainerParty (pokefirered e pokeemerald src/battle_main.c):
 * base 0x80 em batalha dupla, 0x78 com F_TRAINER_FEMALE e 0x88 nos demais; nameHash NÃO zera entre os membros
 * (soma o nome do treinador e o nome da espécie a cada iteração) e personality = base + (nameHash << 8) em u32.
 */
export function trainerPersonalities(trainer: Pick<TrainerData, "doubleBattle" | "gender" | "nameHash" | "party">, count = trainer.party.length): number[] {
  let nameHash = 0;
  const personalities: number[] = [];
  for (let i = 0; i < count; i++) {
    const mon = trainer.party[i]!;
    const base = trainer.doubleBattle ? 0x80 : trainer.gender === "female" ? 0x78 : 0x88;
    nameHash = (nameHash + trainer.nameHash + mon.speciesNameHash) >>> 0;
    personalities.push((base + ((nameHash << 8) >>> 0)) >>> 0);
  }
  return personalities;
}

/** CreateBoxMon com OT_ID_RANDOM_NO_SHINY: sorteia Random32 até GET_SHINY_VALUE(otId, personality) >= SHINY_ODDS. */
export function randomNonShinyOtId(personality: number, rng: Rng): number {
  for (;;) {
    const otId = rng.next32() >>> 0;
    const shinyValue = (otId >>> 16) ^ (otId & 0xffff) ^ (personality >>> 16) ^ (personality & 0xffff);
    if (shinyValue >= SHINY_ODDS) return otId;
  }
}

/**
 * CreateNPCTrainerParty (src/battle_main.c dos dois jogos): cria cada membro com CreateMon(species, lvl, fixedIV,
 * personalidade fixa, OT_ID_RANDOM_NO_SHINY) — golpes iniciais do level-up (GiveBoxMonInitialMoveset), amizade
 * base, Poké Ball, habilidade pelo bit 0 da personalidade — e depois aplica heldItem e/ou os 4 golpes
 * customizados (com o PP cheio de gBattleMoves) conforme partyFlags.
 */
export function createTrainerParty(
  data: PokemonDataSource,
  trainer: TrainerData,
  versionGroup: TrainerVersionGroup,
  options: TrainerPartyOptions = {},
  rng: Rng = cryptoRng,
): PokemonInstance[] {
  const count = versionGroup === "emerald" && options.twoOpponents ? Math.min(trainer.party.length, TWO_OPPONENTS_PARTY_SIZE) : trainer.party.length;
  const personalities = trainerPersonalities(trainer, count);
  return personalities.map((personality, i) => {
    const mon = trainer.party[i]!;
    const species = data.species(mon.species);
    if (!species) throw new Error(`${trainer.id}: espécie #${mon.species} não existe nos dados da Gen 3.`);
    const created = createPokemon(
      data,
      {
        species: mon.species,
        level: mon.level,
        versionGroup,
        otId: 0,
        shiny: false,
        ...(options.metLocation ? { metLocation: options.metLocation } : {}),
      },
      rng,
    );
    const fixedIv = trainerFixedIv(mon.iv);
    const instance = withPersonality(created, species, personality);
    const moves = mon.moves
      ? mon.moves.slice(0, MAX_MON_MOVES).map((move) => ({ move, pp: movePp(data, move), ppUps: 0 }))
      : options.learnset
        ? initialMoveset(data, data.learnset(species.name, options.learnset)!.levelUp, mon.level)
        : instance.moves;
    return {
      ...instance,
      otId: randomNonShinyOtId(personality, rng),
      shiny: false,
      ivs: { hp: fixedIv, attack: fixedIv, defense: fixedIv, speed: fixedIv, spAttack: fixedIv, spDefense: fixedIv },
      heldItem: mon.heldItem,
      moves,
    };
  });
}
