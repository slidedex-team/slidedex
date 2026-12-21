import type { BagRepository } from "../../db/repositories/BagRepository.js";
import type { OwnedPokemon, PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { otIdOf, type TrainerProfile, type TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import type { TrainerRow } from "../../db/schema.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { GameData } from "../gamedata/GameData.js";

export const PARTY_SIZE = 6;

export function maxPp(data: GameData, move: string, ppUps: number): number {
  const base = data.move(move)?.pp ?? 0;
  return Math.floor((base * (5 + ppUps)) / 5);
}

export function healed(data: GameData, pokemon: PokemonInstance): PokemonInstance {
  return {
    ...pokemon,
    hp: null,
    status: null,
    moves: pokemon.moves.map((slot) => ({ ...slot, pp: maxPp(data, slot.move, slot.ppUps) })),
  };
}

/**
 * BoxMonToMon (pokemon.c:2172): na caixa do PC e na Day-Care o Pokémon é uma BoxPokemon, sem HP nem status; ao voltar
 * para a equipe o CalculateMonStats dá HP cheio, sem status, e os PP ficam como estavam.
 */
export function boxMonToMon(pokemon: PokemonInstance): PokemonInstance {
  return { ...pokemon, hp: null, status: null };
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

  async addPokemon(userId: string, data: PokemonInstance, guildId: string | null): Promise<{ owned: OwnedPokemon; location: "party" | "pc" }> {
    const party = await this.pokemon.party(userId);
    const index = await this.trainers.reserveIndex(userId);
    const owned = await this.pokemon.insert(userId, index, data, guildId);
    if (party.length < PARTY_SIZE) {
      await this.pokemon.setPartySlot(owned.id, party.length);
      return { owned: { ...owned, partySlot: party.length }, location: "party" };
    }
    return { owned, location: "pc" };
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
    if (owned.data.hp !== null || owned.data.status !== null) await this.pokemon.update(owned.id, { hp: null, status: null });
  }

  async deposit(userId: string, owned: OwnedPokemon): Promise<"deposited" | "last" | "not-in-party"> {
    if (owned.partySlot === null) return "not-in-party";
    const party = await this.pokemon.party(userId);
    // CountPartyAliveNonEggMonsExcept (pokemon_storage_system_menu.c:155): precisa sobrar outro que não seja ovo nem esteja desmaiado
    if (!party.some((member) => member.id !== owned.id && !member.data.isEgg && member.data.hp !== 0)) return "last";
    await this.resetBoxMon(owned);
    await this.pokemon.setPartyOrder(userId, party.map((member) => member.id).filter((id) => id !== owned.id));
    return "deposited";
  }
}
