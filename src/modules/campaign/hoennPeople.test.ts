import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { gfxLabel, signOf, speakerOf } from "./engine.js";
import { hoennNamed, hoennNpcEmojis, hoennTag, hoennTrainerEmojiName } from "./hoennPeople.js";
import { formatText } from "./script.js";
import { renderDialogue } from "./service.js";
import { newHoennGame } from "./state.js";
import { loadWorld } from "./world.js";
import { paths } from "../../shared/paths.js";
import { npcTrainerEmojis } from "../battle/npcBattle.js";

const world = loadWorld("hoenn");

test("Hoenn: todo mundo e toda coisa do mapa tem nome, e não o de Kanto", () => {
  const unnamed = new Set<string>();
  for (const map of Object.values(world.maps)) for (const { gfx } of map.objects) if (!/_VAR_/.test(gfx) && gfxLabel(gfx, "hoenn")[0] === "Pessoa") unnamed.add(gfx);
  // e o que entra por variável (as Secret Bases, o Battle Frontier); o próprio jogador, o clima e o mato não falam
  for (const gfx of Object.keys(world.graphics)) if (!/(BRENDAN|MAY|_(RED|GREEN)_(NORMAL|BIKE|SURF)$|SURF_BLOB|_RED$|_LEAF$|QUINTY|LITTLE_BOY_3|WEATHER|FOG|GRASS$|HOT_SPRINGS_WATER)/.test(gfx) && gfxLabel(gfx, "hoenn")[0] === "Pessoa") unnamed.add(gfx);
  assert.deepEqual([...unnamed], []);
  assert.deepEqual(gfxLabel("OBJ_EVENT_GFX_NORMAN", "hoenn"), ["Norman", "npc:hoenn_norman:🧑"]);
  assert.deepEqual([gfxLabel("OBJ_EVENT_GFX_WOMAN_2", "hoenn")[0], gfxLabel("OBJ_EVENT_GFX_WOMAN_2")[0]], ["Moça", "Professora"]);
  assert.equal(speakerOf("OBJ_EVENT_GFX_BREAKABLE_ROCK", "May", "hoenn"), undefined);
});

test("Hoenn: toda placa e todo objeto do cenário com script tem nome", () => {
  const unnamed = new Set<string>();
  for (const map of Object.values(world.maps)) for (const { script } of map.bgs) if (script && script !== "0x0" && signOf(script, "hoenn").name === "Examinar") unnamed.add(script);
  assert.deepEqual([...unnamed], []);
  assert.equal(signOf("SlateportCity_OceanicMuseum_1F_EventScript_OceanSoilDisplay", "hoenn").name, "Exposição do museu");
});

test("Hoenn: o emoji de cada pessoa sai do desenho dela no Emerald e cabe no nome de emoji do Discord", () => {
  for (const { name, gfx } of hoennNpcEmojis()) {
    assert.ok(name.length <= 32, name);
    assert.ok(world.graphics[gfx], gfx);
  }
});

test("Hoenn: a fala que começa com o nome mostra a pessoa certa, e o rival não é o Blue", () => {
  const scene = { map: "MAP_ROUTE103", player: { x: 0, y: 0, facing: "down" as const }, objects: [] };
  const render = (text: string, region?: string) => renderDialogue({} as Container, [{ ...scene, text }], { player: "Brendan", rival: "May", region });
  assert.equal(render("May: Vamos ver quem é melhor!", "hoenn"), "🧑 **May**\n> Vamos ver quem é melhor!");
  assert.equal(render("Pai: Hã?", "hoenn"), "🧑 **Papai**\n> Hã?");
  assert.equal(hoennTag("May")?.emoji, "npc:hoenn_rival_may_normal:🧑");
  assert.equal(hoennTag("Oak"), undefined);
  assert.equal(hoennTag("constructor"), undefined);
});

test("Hoenn: cada treinador do registro da batalha usa o desenho dele do Emerald", () => {
  const people = new Set(hoennNpcEmojis().map(({ name }) => name));
  // os da campanha de outros jogos, que não aparecem em Hoenn
  const without = readdirSync(paths.resolve("assets/battle/emerald/trainers/front")).map((file) => file.replace(/\.png$/, "")).filter((pic) => !people.has(hoennTrainerEmojiName(pic) ?? ""));
  assert.deepEqual(without.sort(), ["brendan-rs", "leaf", "may-rs", "red"]);
  assert.deepEqual(npcTrainerEmojis({ name: "Líder Roxanne", pic: "leader-roxanne", versionGroup: "emerald" }), { "Líder Roxanne": "npc_hoenn_roxanne" });
  assert.deepEqual(npcTrainerEmojis({ name: "Líder Brock", pic: "leader-brock" }), { "Líder Brock": "npc_brock" });
});

test("pessoas de Hoenn: quem tem nome no jogo aparece com ele, e a carta do Steven não é uma pessoa", () => {
  assert.deepEqual(hoennNamed("OBJ_EVENT_GFX_MAN_2", "MauvilleCity_BikeShop_EventScript_Rydel"), ["Rydel", "npc:hoenn_man_2:🧑"]);
  assert.equal(hoennNamed("OBJ_EVENT_GFX_EXPERT_M", "Route104_MrBrineysHouse_EventScript_Briney")?.[0], "Mr. Briney");
  assert.equal(hoennNamed("OBJ_EVENT_GFX_WOMAN_2", "FallarborTown_CozmosHouse_EventScript_CozmosWife"), undefined);
  assert.equal(hoennNamed("OBJ_EVENT_GFX_BLACK_BELT", "Route116_EventScript_WandasBoyfriend"), undefined);
  assert.equal(hoennNamed("OBJ_EVENT_GFX_NINJA_BOY", "MossdeepCity_StevensHouse_EventScript_Letter")?.[0], "Carta");
});

test("placas de Hoenn: os caça-níqueis de Mauville começam no 1, e as falas têm o Pokéblock e as setas", () => {
  assert.equal(signOf("MauvilleCity_GameCorner_EventScript_SlotMachine0", "hoenn").name, "Caça-níquel 1");
  assert.equal(signOf("CeladonCity_GameCorner_EventScript_SlotMachine1").name, "Caça-níquel 1");
  const host = { playerName: "Brendan", rivalName: "May", state: newHoennGame() };
  assert.equal(formatText(host, "Rota 110\\n{LEFT_ARROW} Rota 103\\p{POKEBLOCK}s"), "Rota 110 ← Rota 103\nPokéblocks");
});
