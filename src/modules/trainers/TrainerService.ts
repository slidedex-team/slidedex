import { atomic } from "../../db/atomic.js";
import type { BagRepository } from "../../db/repositories/BagRepository.js";
import type { OwnedPokemon, PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { otIdOf, type TrainerProfile, type TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import type { TrainerRow } from "../../db/schema.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { GameData } from "../gamedata/GameData.js";
import { PC_CAPACITY } from "./storage.js";

export const PARTY_SIZE = 6;

/** Equipe e PC cheios (MON_CANT_GIVE). */
export class StorageFullError extends Error {
  constructor() {
    super("Não há mais espaço para Pokémon! As CAIXAS de Pokémon estão cheias e não podem receber mais nenhum!");
  }
}

export function maxPp(data: GameData, move: string, ppUps: number): number {
  const base = data.move(move)?.pp ?? 0;
  return Math.floor((base * (5 + ppUps)) / 5);
}

export function healed(data: GameData, pokemon: PokemonInstance): PokemonInstance {
  return {
    ...pokemon,
    hp: null,
    status: null,
    sleepTurns: null,
    moves: pokemon.moves.map((slot) => ({ ...slot, pp: maxPp(data, slot.move, slot.ppUps) })),
  };
}

/**
 * BoxMonToMon (pokemon.c:2172): na caixa do PC e na Day-Care o Pokémon é uma BoxPokemon, sem HP nem status; ao voltar
 * para a equipe o CalculateMonStats dá HP cheio, sem status (nem a contagem de sono), os atributos com os EVs de agora, e
 * os PP ficam como estavam.
 */
export const BOX_MON = { hp: null, status: null, sleepTurns: null, statEvs: null } as const;

/** Tem algo que a BoxPokemon não guarda. */
export function keepsPartyData(pokemon: PokemonInstance): boolean {
  return pokemon.hp !== null || pokemon.status !== null || Boolean(pokemon.statEvs);
}

export function boxMonToMon(pokemon: PokemonInstance): PokemonInstance {
  return { ...pokemon, ...BOX_MON };
}

export class TrainerService {
  /** Pokémon que estão nas Day-Cares da campanha (não podem voltar para a equipe pelo PC nem pelo .equipe). */
  daycare: (userId: string) => Promise<number[]> = async () => [];
  /** Avisado quando a ordem da equipe muda fora do jogo (o bot usa para mandar a equipe nova ao site). */
  onPartyOrder: ((userId: string) => void) | undefined;

  constructor(
    private readonly data: GameData,
    private readonly trainers: TrainerRepository,
    private readonly pokemon: PokemonRepository,
    private readonly bag: BagRepository,
  ) {}

  /** Como no FireRed, começa sem nada na mochila (a Potion fica guardada no PC do quarto). */
  async register(userId: string, ids: { trainerId: number; secretId: number }, profile: TrainerProfile): Promise<TrainerRow> {
    return this.trainers.create(userId, ids, profile);
  }

  otId(trainer: TrainerRow): number {
    return otIdOf(trainer);
  }

  /** Pokémon nas caixas do PC (fora da equipe e das Day-Cares). */
  async boxedCount(userId: string): Promise<number> {
    return (await this.pokemon.boxCount(userId)) - (await this.daycare(userId)).length;
  }

  /** IsPokemonStorageFull (pokemon.c:3867): as 14 caixas de 30 ocupadas. */
  async storageFull(userId: string): Promise<boolean> {
    return (await this.boxedCount(userId)) >= PC_CAPACITY;
  }

  /** GiveMonToPlayer / SendMonToPC (pokemon.c:3686): onde o próximo Pokémon entra; null é o MON_CANT_GIVE. */
  async roomFor(userId: string): Promise<"party" | "pc" | null> {
    if ((await this.pokemon.party(userId)).length < PARTY_SIZE) return "party";
    return (await this.storageFull(userId)) ? null : "pc";
  }

  /** IsPlayerPartyAndPokemonStorageFull (pokemon.c:3856): equipe e PC cheios, nenhuma bola pode ser lançada. */
  async partyAndStorageFull(userId: string): Promise<boolean> {
    return (await this.roomFor(userId)) === null;
  }

  /** Quem chama confere roomFor antes (MON_CANT_GIVE tem a fala de cada lugar); aqui é a última barreira. */
  async addPokemon(userId: string, data: PokemonInstance, guildId: string | null): Promise<{ owned: OwnedPokemon; location: "party" | "pc" }> {
    return atomic({ trainers: this.trainers }, async () => {
      // o reserveIndex trava a linha do treinador: outro Pokémon chegando ao mesmo tempo espera e já vê esta vaga ocupada
      const index = await this.trainers.reserveIndex(userId);
      const party = await this.pokemon.party(userId);
      if (party.length >= PARTY_SIZE && (await this.storageFull(userId))) throw new StorageFullError();
      // SendMonToPC (pokemon.c:3723): PP cheios e só a BoxPokemon vai para a caixa
      const owned = await this.pokemon.insert(userId, index, party.length < PARTY_SIZE ? data : boxMonToMon(healed(this.data, data)), guildId);
      if (party.length < PARTY_SIZE) {
        await this.pokemon.setPartySlot(owned.id, party.length);
        return { owned: { ...owned, partySlot: party.length }, location: "party" as const };
      }
      return { owned, location: "pc" as const };
    });
  }

  async party(userId: string): Promise<OwnedPokemon[]> {
    return this.pokemon.party(userId);
  }

  async saveParty(party: OwnedPokemon[], updated: PokemonInstance[]): Promise<void> {
    for (const [i, owned] of party.entries()) {
      const next = updated[i];
      if (next) await this.pokemon.update(owned.id, next);
    }
  }

  async healParty(userId: string): Promise<number> {
    const party = await this.pokemon.party(userId);
    for (const owned of party) await this.pokemon.update(owned.id, healed(this.data, owned.data));
    return party.length;
  }

  async makeLead(userId: string, owned: OwnedPokemon): Promise<"moved" | "party-full" | "daycare"> {
    if (owned.partySlot === null && (await this.daycare(userId)).includes(owned.id)) return "daycare";
    const party = await this.pokemon.party(userId);
    const ids = party.map((member) => member.id).filter((id) => id !== owned.id);
    if (owned.partySlot === null && party.length >= PARTY_SIZE) return "party-full";
    if (owned.partySlot === null) await this.resetBoxMon(owned);
    await this.pokemon.setPartyOrder(userId, [owned.id, ...ids]);
    return "moved";
  }

  /**
   * O TROCAR da tela de Pokémon: os das posições `a` e `b` (0 a 5) trocam de lugar. `lead` põe o de `b` na posição `a` e
   * os do meio descem uma posição. Devolve a equipe na ordem nova, ou undefined se alguma posição estiver vazia.
   */
  async arrangeParty(userId: string, a: number, b: number, mode: "swap" | "lead" = "swap"): Promise<OwnedPokemon[] | undefined> {
    const party = await this.pokemon.party(userId);
    const first = party[a];
    const second = party[b];
    if (!first || !second) return undefined;
    const next = mode === "swap" ? party.map((member, slot) => (slot === a ? second : slot === b ? first : member)) : party.filter((member) => member !== second);
    if (mode === "lead") next.splice(a, 0, second);
    if (a !== b) {
      await this.pokemon.setPartyOrder(userId, next.map((member) => member.id));
      this.onPartyOrder?.(userId);
    }
    return next.map((member, slot) => ({ ...member, partySlot: slot }));
  }

  async withdraw(userId: string, owned: OwnedPokemon): Promise<"added" | "party-full" | "already" | "daycare"> {
    if (owned.partySlot !== null) return "already";
    if ((await this.daycare(userId)).includes(owned.id)) return "daycare";
    const party = await this.pokemon.party(userId);
    if (party.length >= PARTY_SIZE) return "party-full";
    await this.resetBoxMon(owned);
    await this.pokemon.setPartyOrder(userId, [...party.map((member) => member.id), owned.id]);
    return "added";
  }

  /** Na caixa (MonToBoxMon) ou saindo dela (BoxMonToMon) não há HP nem status: volta com HP cheio e sem status. */
  private async resetBoxMon(owned: OwnedPokemon): Promise<void> {
    if (keepsPartyData(owned.data)) await this.pokemon.update(owned.id, BOX_MON);
  }

  async deposit(userId: string, owned: OwnedPokemon): Promise<"deposited" | "last" | "not-in-party" | "box-full"> {
    if (owned.partySlot === null) return "not-in-party";
    const party = await this.pokemon.party(userId);
    // as 14 caixas cheias: não há onde pôr (gText_BoxIsFull2)
    if (await this.storageFull(userId)) return "box-full";
    // CountPartyAliveNonEggMonsExcept (pokemon_storage_system_menu.c:155): precisa sobrar outro que não seja ovo nem esteja desmaiado
    if (!party.some((member) => member.id !== owned.id && !member.data.isEgg && member.data.hp !== 0)) return "last";
    await this.resetBoxMon(owned);
    await this.pokemon.setPartyOrder(userId, party.map((member) => member.id).filter((id) => id !== owned.id));
    return "deposited";
  }
}
