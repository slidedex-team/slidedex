import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { WildBattle } from "../../domain/battle/engine.js";
import { currentHpOf, maxHpOf } from "../../domain/evolution/stats.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { GameData } from "../gamedata/GameData.js";
import { sitePcEntry, type SitePcMon } from "../site/pc.js";
import { hpOf } from "../trainers/presentParty.js";
import { summaryMon } from "./summary.js";

const data = await GameData.load();
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

test("com EVs à espera do CalculateMonStats, batalha, equipe, resumo, perfil do site e Pokémon Box mostram o mesmo número", () => {
  // Meowth (HP 40, Attack 45, IV 31), nível 50, sem os EVs: 111 * 50 / 100 + 60 = 115 e 121 * 50 / 100 + 5 = 65 (com eles: 147 e 96)
  const meowth = {
    ...createPokemon(data, { species: 52, level: 50, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(1)),
    ivs: { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 },
    nature: "hardy" as const,
    evs: { ...ZERO, hp: 252, attack: 252 },
    statEvs: { ...ZERO },
  };
  const container = { gameData: data, emojis: { pokemon: () => "", type: () => "" }, sprites: { find: () => undefined } } as unknown as Container;
  const owned: OwnedPokemon = { id: 1, index: 1, ownerId: "1", guildId: null, caughtAt: new Date(0), partySlot: 0, data: meowth };
  const owner = { name: "Ana", gender: "female", otId: 1 } as const;

  const { result } = WildBattle.start(data, { party: [meowth], wild: createPokemon(data, { species: 10, level: 2, versionGroup: "firered-leafgreen", otId: 1 }, seededRng(2)), bag: {}, versionGroup: "firered-leafgreen", environment: "grass", alreadyCaught: () => false, seed: 1 });
  const summary = summaryMon(container, owned, "firered-leafgreen", owner);
  const box = sitePcEntry(container, owned, owner) as SitePcMon;
  assert.deepEqual([result.view.player.maxHp, hpOf(container, meowth).maxHp, summary.maxHp, maxHpOf(data, meowth), currentHpOf(data, meowth)], [115, 115, 115, 115, 115]);
  assert.equal(summary.stats.attack, 65);
  assert.deepEqual([box.ps.max, box.atributos.ataque], [115, 65]);
});
