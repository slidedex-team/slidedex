import assert from "node:assert/strict";
import test from "node:test";
import type { Container } from "../../core/container.js";
import { EmojiRegistry, type EmojiManifest } from "../emojis/EmojiRegistry.js";
import { gfxLabel, RIVAL_EMOJI, speakerOf } from "./engine.js";
import { NPC_EMOJI_GFX, npcEmoji, npcEmojiName, PLACE_EMOJIS, placeEmoji, placeEmojiName, placeOf } from "./overworldEmojis.js";
import { renderDialogue, resolveEmoji } from "./service.js";

const manifest = (ui: Record<string, string>): EmojiManifest => ({ generatedAt: "x", pokemon: {}, items: {}, types: {}, contest: {}, ui, missing: { pokemon: [], items: [] } });

test("personagens do mapa usam o próprio sprite como app emoji, com o emoji comum de reserva", () => {
  assert.equal(npcEmojiName("OBJ_EVENT_GFX_PROF_OAK"), "npc_prof_oak");
  assert.equal(npcEmoji("OBJ_EVENT_GFX_PROF_OAK", "👴"), "npc:prof_oak:👴");
  assert.equal(speakerOf("OBJ_EVENT_GFX_PROF_OAK", "Blue")?.emoji, "npc:prof_oak:👴");
  assert.deepEqual(gfxLabel("OBJ_EVENT_GFX_NURSE"), ["Enfermeira", "npc:nurse:👩‍⚕️"]);
  assert.equal(speakerOf("OBJ_EVENT_GFX_BLUE", "Gary")?.emoji, RIVAL_EMOJI);
  // Pokémon do mapa continuam com o emoji do Pokémon
  assert.deepEqual(gfxLabel("OBJ_EVENT_GFX_SNORLAX"), ["Snorlax", "pokemon:143"]);
  // gráficos sem sprite de emoji ficam como estão
  assert.equal(npcEmoji("OBJ_EVENT_GFX_VAR_0", "🧑"), "🧑");
  for (const gfx of NPC_EMOJI_GFX) assert.ok(npcEmojiName(gfx).length <= 32, gfx);
});

test("emoji de lugar: Centro Pokémon, Mart, Ginásio, casas e cavernas", () => {
  assert.equal(placeOf("MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F"), "pokecenter");
  assert.equal(placeOf("MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F"), "pokecenter");
  assert.equal(placeOf("MAP_VIRIDIAN_CITY_MART"), "mart");
  assert.equal(placeOf("MAP_CELADON_CITY_DEPARTMENT_STORE_1F"), "deptstore");
  assert.equal(placeOf("MAP_PEWTER_CITY_GYM"), "gym");
  assert.equal(placeOf("MAP_PALLET_TOWN_PLAYERS_HOUSE_2F"), "house");
  assert.equal(placeOf("MAP_CERULEAN_CITY_HOUSE3"), "house");
  assert.equal(placeOf("MAP_THREE_ISLAND_ROCKET_WAREHOUSE"), undefined);
  assert.equal(placeOf("MAP_MT_MOON_1F", "MAP_TYPE_UNDERGROUND"), "cave");
  assert.equal(placeOf("MAP_ROUTE1"), undefined);
  assert.equal(placeEmoji("pokecenter"), "place:pokecenter:🏥");
  assert.equal(placeEmojiName("pokecenter"), "place_pokecenter");
  for (const place of Object.keys(PLACE_EMOJIS)) assert.ok(placeEmojiName(place).length <= 32, place);
});

test("resolveEmoji troca npc:/place: pelo app emoji e cai no emoji comum sem ele", () => {
  const withApp = { emojis: new EmojiRegistry(manifest({ npc_prof_oak: "<:npc_prof_oak:1>", place_pokecenter: "<:place_pokecenter:2>" })) } as unknown as Container;
  const without = { emojis: new EmojiRegistry() } as unknown as Container;
  assert.equal(resolveEmoji(withApp, "npc:prof_oak:👴"), "<:npc_prof_oak:1>");
  assert.equal(resolveEmoji(withApp, "place:pokecenter:🏥"), "<:place_pokecenter:2>");
  assert.equal(resolveEmoji(without, "npc:prof_oak:👴"), "👴");
  assert.equal(resolveEmoji(without, "place:mart:🏪"), "🏪");
  assert.equal(resolveEmoji(withApp, "🪧"), "🪧");
  const scene = { map: "MAP_PALLET_TOWN", player: { x: 0, y: 0, facing: "down" as const }, objects: [] };
  const text = renderDialogue(withApp, [{ ...scene, text: "Oak: Ei! Espere!" }], { player: "Ash", rival: "Blue" });
  assert.equal(text, "<:npc_prof_oak:1> **Prof. Oak**\n> Ei! Espere!");
});
