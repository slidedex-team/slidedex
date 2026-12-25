import assert from "node:assert/strict";
import { test } from "node:test";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { GameData } from "../gamedata/GameData.js";
import type { Activity } from "./activity.js";
import { activityLink, spotOf } from "./links.js";

const gameData = await GameData.load();
const names = async (userId: string) => ({ "1": "ash ketchum", "2": "misty" })[userId] ?? userId;
const mon = (species: number, extra: Partial<PokemonInstance> = {}) => ({ species, level: 12, shiny: false, isEgg: false, ...extra }) as unknown as PokemonInstance;
const spot = { map: "MAP_ROUTE24", x: 12, y: 10 };
const link = async (event: Activity, at: typeof spot | undefined = spot) => {
  const found = await activityLink({ gameData }, event, at, names);
  return found && found.label + " " + found.path;
};

test("botão do aviso: cada acontecimento abre a página dele no site", async () => {
  const onMap = "Ver no mapa /mapa?local=MAP_ROUTE24&x=12&y=10";
  assert.equal(await link({ kind: "caught", userId: "1", pokemon: mon(16) }), onMap);
  assert.equal(await link({ kind: "rare-wild", userId: "1", pokemon: mon(16) }), onMap);
  assert.equal(await link({ kind: "received", userId: "1", pokemon: mon(133) }), onMap);
  assert.equal(await link({ kind: "blackout", userId: "1", foe: mon(74) }), onMap);
  assert.equal(await activityLink({ gameData }, { kind: "caught", userId: "1", pokemon: mon(16) }, undefined, names).then((found) => found?.path), "/pokedex/pidgey", "sem o lugar, a Pokédex");
  assert.equal(await link({ kind: "evolved", userId: "1", from: mon(7), to: mon(8) }), "Ver Wartortle /pokedex/wartortle");
  assert.equal(await link({ kind: "badge", userId: "1", badge: 3 }), "Ver Lt. Surge /npcs/TRAINER_LEADER_LT_SURGE");
  assert.equal(await link({ kind: "badge", userId: "1.hoenn", badge: 3 }, undefined), "Ver perfil /perfil/1.hoenn", "o site só tem os líderes de Kanto");
  assert.equal(await link({ kind: "trainer-battle", userId: "1", trainer: "Lorelei", trainerId: "TRAINER_ELITE_FOUR_LORELEI", victory: true }), "Ver treinador /npcs/TRAINER_ELITE_FOUR_LORELEI");
  assert.equal(await link({ kind: "trainer-battle", userId: "1", trainer: "Tom", trainerId: "TRAINER_X", victory: false, tower: true }), onMap, "na Trainer Tower, o lugar");
  assert.equal(await link({ kind: "key-item", userId: "1", item: "bicycle" }), "Ver item /itens/bicycle");
  assert.equal(await link({ kind: "hall-of-fame", userId: "1", species: [6], count: 1 }), "Ver perfil /perfil/ash%20ketchum");
  assert.equal(await link({ kind: "link-battle", format: "Batalha Simples", winners: ["1"], losers: ["2"], draw: false }), "Ver ranking /ranking");
});

test("botão do aviso: o lugar é o do jogador na hora; em Hoenn e nas trocas, nenhum", async () => {
  const campaigns = { get: async () => ({ state: { map: "MAP_ROUTE24", player: { x: 12, y: 10 } } }) } as never;
  assert.deepEqual(await spotOf({ campaigns }, { kind: "caught", userId: "1", pokemon: mon(16) }), spot);
  assert.equal(await spotOf({ campaigns }, { kind: "caught", userId: "1.hoenn", pokemon: mon(16) }), undefined);
  assert.equal(await spotOf({ campaigns }, { kind: "traded", a: { userId: "1", pokemon: mon(64) }, b: { userId: "2", pokemon: mon(75) } }), undefined);
});
