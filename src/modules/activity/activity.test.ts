import assert from "node:assert/strict";
import { test } from "node:test";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { GameData } from "../gamedata/GameData.js";
import { NOTABLE_TRAINER, describeActivity, isRareWild, type Activity } from "./activity.js";

const gameData = await GameData.load();
const deps = { gameData, emojis: { pokemon: (species: number) => "<:p" + species + ":1>", item: (_name: string, fallback = "") => fallback } } as never;
const names = async (userId: string) => ({ "1": "ash", "2": "misty" })[userId] ?? userId;
const mon = (species: number, extra: Partial<PokemonInstance> = {}) => ({ species, level: 12, shiny: false, isEgg: false, metLocation: "Route 1", nickname: null, ...extra }) as unknown as PokemonInstance;
const line = (event: Activity) => describeActivity(deps, event, names);

test("atividade: captura comum, shiny e lendária com emoji e nome em negrito", async () => {
  assert.equal(await line({ kind: "caught", userId: "1", pokemon: mon(16) }), "🔴 **ash** capturou <:p16:1> **Pidgey** Nv. 12 em Route 1.");
  assert.match(await line({ kind: "caught", userId: "1", pokemon: mon(129, { shiny: true }) }), /^✨ \*\*ash\*\* capturou ✨ <:p129:1> \*\*Magikarp\*\* Nv\. 12 em Route 1\. \*\*É shiny!\*\*$/);
  assert.match(await line({ kind: "caught", userId: "1", pokemon: mon(144, { level: 50, metLocation: "Seafoam Islands" }) }), /^🌟 \*\*ash\*\* capturou o lendário <:p144:1> \*\*Articuno\*\* Nv\. 50 em Seafoam Islands\.$/);
  // com o desenho da bola, a linha começa pela bola em que ele foi capturado
  const balls = { gameData, emojis: { pokemon: (species: number) => "<:p" + species + ":1>", item: (name: string) => "<:i_" + name.replace(/-/g, "_") + ":2>" } } as never;
  assert.equal(await describeActivity(balls, { kind: "caught", userId: "1", pokemon: mon(16, { ball: "great-ball" }) }, names), "<:i_great_ball:2> **ash** capturou <:p16:1> **Pidgey** Nv. 12 em Route 1.");
});

test("atividade: evolução, ovo, insígnia, Hall of Fame, troca e minijogo", async () => {
  assert.equal(await line({ kind: "evolved", userId: "2", from: mon(7, { nickname: "Squirt" }), to: mon(8) }), "🎉 O <:p7:1> **Squirtle** (Squirt) de **misty** evoluiu para <:p8:1> **Wartortle**!");
  assert.equal(await line({ kind: "received", userId: "1", pokemon: mon(175, { isEgg: true, metLocation: "" }) }), "🥚 **ash** recebeu um Ovo.");
  assert.equal(await line({ kind: "hatched", userId: "1", pokemon: mon(175) }), "🐣 **ash** chocou um Ovo e nasceu <:p175:1> **Togepi**.");
  assert.equal(await line({ kind: "badge", userId: "1", badge: 2 }), "🏅 **ash** venceu Misty e ganhou a **Cascade Badge** (2ª insígnia).");
  assert.equal(await line({ kind: "hall-of-fame", userId: "1", species: [6, 25], count: 1 }), "🏆 **ash** venceu a Liga e entrou no **Hall of Fame**! Equipe: <:p6:1> **Charizard**, <:p25:1> **Pikachu**.");
  assert.match(await line({ kind: "hall-of-fame", userId: "1", species: [6], count: 3 }), /pela 3ª vez/);
  assert.equal(await line({ kind: "traded", a: { userId: "1", pokemon: mon(64) }, b: { userId: "2", pokemon: mon(75) } }), "🔁 **ash** trocou <:p64:1> **Kadabra** Nv. 12 com **misty** por <:p75:1> **Graveler** Nv. 12.");
  assert.equal(await line({ kind: "minigame", game: "Pokémon Jump", userIds: ["1", "2"], summary: ["**Pontos:** 5200", "-# Com 5000 pontos"] }), "🎮 **Pokémon Jump** com **ash**, **misty**: **Pontos:** 5200 · Com 5000 pontos");
  assert.equal(await line({ kind: "registered", userId: "2", female: true }), "🆕 **misty** começou a jornada em Pallet Town como menina.");
});

test("atividade: o sprite do treinador, do líder, do jogador e do Centro Pokémon como emoji", async () => {
  const ui: Record<string, string> = { badge_2: "<:badge_2:7>", npc_misty: "<:npc_misty:2>", npc_brock: "<:npc_brock:3>", npc_green_normal: "<:npc_green_normal:4>", place_pokecenter: "<:place_pokecenter:5>" };
  const withUi = { gameData, emojis: { pokemon: (species: number) => "<:p" + species + ":1>", item: (name: string) => (name === "bicycle" ? "<:bicycle:6>" : ""), ui: (name: string) => ui[name] ?? "" } } as never;
  const text = (event: Activity) => describeActivity(withUi, event, names);
  assert.equal(await text({ kind: "trainer-battle", userId: "1", trainer: "Líder Brock", victory: false, emoji: "npc_brock" }), "💀 **ash** perdeu para <:npc_brock:3> **Líder Brock**.");
  assert.equal(await text({ kind: "badge", userId: "1", badge: 2 }), "🏅 **ash** venceu <:npc_misty:2> Misty e ganhou a <:badge_2:7> **Cascade Badge** (2ª insígnia).");
  assert.equal(await text({ kind: "registered", userId: "2", female: true }), "🆕 **misty** começou a jornada em Pallet Town como <:npc_green_normal:4> menina.");
  assert.match(await text({ kind: "blackout", userId: "2", foe: mon(74) }), /correu para o <:place_pokecenter:5> Centro Pokémon\.$/);
  assert.equal(await text({ kind: "key-item", userId: "1", item: "bicycle" }), "🔑 **ash** recebeu <:bicycle:6> **Bicycle**.");
});

test("atividade: batalhas contra treinador, derrota no mato, shiny e lendário, batalha entre jogadores e item-chave", async () => {
  assert.equal(await line({ kind: "trainer-battle", userId: "1", trainer: "Elite Four Lorelei", victory: true }), "⚔️ **ash** venceu **Elite Four Lorelei**!");
  assert.equal(await line({ kind: "trainer-battle", userId: "1", trainer: "Líder Brock", victory: false }), "💀 **ash** perdeu para **Líder Brock**.");
  assert.equal(await line({ kind: "trainer-battle", userId: "1", trainer: "Caçador Tom", victory: false, tower: true }), "💀 **ash** perdeu para **Caçador Tom** na Trainer Tower.");
  assert.equal(await line({ kind: "blackout", userId: "2", foe: mon(74, { metLocation: "Mt. Moon" }) }), "💀 **misty** ficou sem Pokémon de pé contra <:p74:1> **Geodude** Nv. 12 selvagem em Mt. Moon e correu para o Centro Pokémon.");
  assert.equal(await line({ kind: "rare-wild", userId: "1", pokemon: mon(16, { shiny: true }) }), "✨ **ash** encontrou um <:p16:1> **Pidgey** Nv. 12 **shiny** em Route 1!");
  assert.equal(await line({ kind: "rare-wild", userId: "1", pokemon: mon(16, { shiny: true }), end: "foe-fled" }), "✨ Um <:p16:1> **Pidgey** Nv. 12 **shiny** fugiu de **ash**.");
  assert.equal(await line({ kind: "rare-wild", userId: "1", pokemon: mon(144, { level: 50 }), end: "fled" }), "🌟 **ash** fugiu do lendário <:p144:1> **Articuno** Nv. 50.");
  assert.equal(await line({ kind: "rare-wild", userId: "1", pokemon: mon(144, { level: 50 }), end: "fainted" }), "🌟 **ash** derrotou o lendário <:p144:1> **Articuno** Nv. 50 sem capturar.");
  assert.equal(await line({ kind: "link-battle", format: "Batalha Simples", winners: ["1"], losers: ["2"], draw: false }), "🏆 **ash** venceu **misty** na Batalha Simples.");
  assert.equal(await line({ kind: "key-item", userId: "1", item: "bicycle" }), "🔑 **ash** recebeu **Bicycle**.");
  assert.ok(isRareWild(mon(16, { shiny: true })) && isRareWild(mon(150)) && !isRareWild(mon(16)));
  assert.ok(NOTABLE_TRAINER.test("TRAINER_RIVAL_ROUTE22_EARLY_SQUIRTLE") && NOTABLE_TRAINER.test("TRAINER_ELITE_FOUR_LANCE") && !NOTABLE_TRAINER.test("TRAINER_LEADER_BROCK") && !NOTABLE_TRAINER.test("TRAINER_YOUNGSTER_BEN"));
});
