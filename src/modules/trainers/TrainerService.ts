import type { BagRepository } from "../../db/repositories/BagRepository.js";
import type { OwnedPokemon, PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { otIdOf, type TrainerProfile, type TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import type { TrainerRow } from "../../db/schema.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { GameData } from "../gamedata/GameData.js";

export const PARTY_SIZE = 6;
export const STARTER_KIT: Record<string, number> = { "poke-ball": 5, potion: 2 };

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

export class TrainerService {
  constructor(
    private readonly data: GameData,
    private readonly trainers: TrainerRepository,
    private readonly pokemon: PokemonRepository,
    private readonly bag: BagRepository,
  ) {}

  async register(userId: string, ids: { trainerId: number; secretId: number }, profile: TrainerProfile): Promise<TrainerRow> {
    const trainer = await this.trainers.create(userId, ids, profile);
    for (const [item, quantity] of Object.entries(STARTER_KIT)) await this.bag.add(userId, item, quantity);
    return trainer;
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

  async makeLead(userId: string, owned: OwnedPokemon): Promise<"moved" | "party-full"> {
    const party = await this.pokemon.party(userId);
    const ids = party.map((member) => member.id).filter((id) => id !== owned.id);
    if (owned.partySlot === null && party.length >= PARTY_SIZE) return "party-full";
    await this.pokemon.setPartyOrder(userId, [owned.id, ...ids]);
    return "moved";
  }

  async withdraw(userId: string, owned: OwnedPokemon): Promise<"added" | "party-full" | "already"> {
    if (owned.partySlot !== null) return "already";
    const party = await this.pokemon.party(userId);
    if (party.length >= PARTY_SIZE) return "party-full";
    await this.pokemon.setPartyOrder(userId, [...party.map((member) => member.id), owned.id]);
    return "added";
  }

  async deposit(userId: string, owned: OwnedPokemon): Promise<"deposited" | "last" | "not-in-party"> {
    if (owned.partySlot === null) return "not-in-party";
    const party = await this.pokemon.party(userId);
    if (party.length <= 1) return "last";
    await this.pokemon.setPartyOrder(userId, party.map((member) => member.id).filter((id) => id !== owned.id));
    return "deposited";
  }
}
