import assert from "node:assert/strict";
import { test } from "node:test";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { GameData } from "../gamedata/GameData.js";
import { describeActivity, type Activity } from "./activity.js";

const gameData = await GameData.load();
const deps = { gameData, emojis: { pokemon: (species: number) => "<:p" + species + ":1>", item: () => "" } } as never;
const names = async (userId: string) => ({ "1": "ash", "2": "misty" })[userId] ?? userId;
const mon = (species: number, extra: Partial<PokemonInstance> = {}) => ({ species, level: 12, shiny: false, isEgg: false, metLocation: "Route 1", nickname: null, ...extra }) as unknown as PokemonInstance;
const line = (event: Activity) => describeActivity(deps, event, names);

test("atividade: captura comum, shiny e lendária com emoji e nome em negrito", async () => {
  assert.equal(await line({ kind: "caught", userId: "1", pokemon: mon(16) }), "🔴 **ash** capturou <:p16:1> **Pidgey** Nv. 12 em Route 1.");
  assert.match(await line({ kind: "caught", userId: "1", pokemon: mon(129, { shiny: true }) }), /^✨ \*\*ash\*\* capturou ✨ <:p129:1> \*\*Magikarp\*\* Nv\. 12 em Route 1\. \*\*É shiny!\*\*$/);
  assert.match(await line({ kind: "caught", userId: "1", pokemon: mon(144, { level: 50, metLocation: "Seafoam Islands" }) }), /^🌟 \*\*ash\*\* capturou o lendário <:p144:1> \*\*Articuno\*\* Nv\. 50 em Seafoam Islands\.$/);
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
