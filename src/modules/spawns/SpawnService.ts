import { REGIONS, type RegionId, type SpriteVersionGroup } from "../../domain/games.js";
import type { SpeciesData } from "../../domain/gamedata.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { cryptoRng, randomInt } from "../../domain/pokemon/rng.js";
import type { PokemonInstance, Rng } from "../../domain/pokemon/types.js";
import type { GameData } from "../gamedata/GameData.js";

export interface ActiveSpawn {
  guildId: string;
  channelId: string;
  region: RegionId;
  versionGroup: SpriteVersionGroup;
  species: SpeciesData;
  pokemon: PokemonInstance;
  spawnedAt: number;
  messageId?: string;
}

export interface SpawnOverrides {
  species?: SpeciesData;
  level?: number;
  shiny?: boolean;
}

export interface SpawnOptions {
  minMessages: number;
  maxMessages: number;
  cooldownMs: number;
  shinyOdds: number;
}

const DEFAULT_OPTIONS: SpawnOptions = { minMessages: 15, maxMessages: 30, cooldownMs: 45_000, shinyOdds: 8192 };

interface GuildCounter {
  messages: number;
  threshold: number;
  lastSpawnAt: number;
}

export class SpawnService {
  private readonly counters = new Map<string, GuildCounter>();
  private readonly active = new Map<string, ActiveSpawn>();
  private readonly pools = new Map<RegionId, { species: SpeciesData; weight: number }[]>();
  private readonly options: SpawnOptions;

  constructor(
    private readonly data: GameData,
    options: Partial<SpawnOptions> = {},
    private readonly rng: Rng = cryptoRng,
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  registerMessage(guildId: string, now = Date.now()): boolean {
    const counter = this.counters.get(guildId) ?? { messages: 0, threshold: this.nextThreshold(), lastSpawnAt: 0 };
    counter.messages++;
    this.counters.set(guildId, counter);
    if (counter.messages < counter.threshold || now - counter.lastSpawnAt < this.options.cooldownMs) return false;
    counter.messages = 0;
    counter.threshold = this.nextThreshold();
    counter.lastSpawnAt = now;
    return true;
  }

  spawn(guildId: string, channelId: string, region: RegionId, forced: SpawnOverrides = {}): ActiveSpawn {
    const species = forced.species ?? this.pickSpecies(region);
    const versionGroup = REGIONS[region].spritePriority[0];
    const pokemon = createPokemon(
      this.data,
      {
        species: species.dex,
        level: forced.level ?? this.pickLevel(species),
        versionGroup,
        otId: 0,
        shiny: forced.shiny ?? randomInt(this.rng, this.options.shinyOdds) === 0,
        heldItem: "wild",
        metLocation: REGIONS[region].label,
      },
      this.rng,
    );
    const spawn: ActiveSpawn = { guildId, channelId, region, versionGroup, species, pokemon, spawnedAt: Date.now() };
    this.active.set(channelId, spawn);
    return spawn;
  }

  current(channelId: string): ActiveSpawn | undefined {
    return this.active.get(channelId);
  }

  engage(channelId: string): ActiveSpawn | undefined {
    const spawn = this.active.get(channelId);
    if (spawn) this.active.delete(channelId);
    return spawn;
  }

  private nextThreshold(): number {
    const { minMessages, maxMessages } = this.options;
    return minMessages + randomInt(this.rng, maxMessages - minMessages + 1);
  }

  private pickLevel(species: SpeciesData): number {
    if (species.legendary) return 50;
    if (species.mythical) return 30;
    return 2 + randomInt(this.rng, 34);
  }

  private pickSpecies(region: RegionId): SpeciesData {
    let pool = this.pools.get(region);
    if (!pool) {
      pool = this.data.allSpecies
        .filter((species) => (region === "kanto" ? species.pokedex.kanto !== null : species.pokedex.hoenn !== null))
        .map((species) => ({
          species,
          weight: species.mythical ? 1 : species.legendary ? 2 : Math.max(3, species.catchRate),
        }));
      this.pools.set(region, pool);
    }
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = randomInt(this.rng, total);
    for (const entry of pool) {
      if (roll < entry.weight) return entry.species;
      roll -= entry.weight;
    }
    return pool[pool.length - 1]!.species;
  }
}
