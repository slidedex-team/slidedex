import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, settle } from "./engine.js";
import { answerScript, startScript, type ScriptHost } from "./script.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";
import { linkStep } from "./service.js";

const world = loadWorld();

function host(partySize = 2): ScriptHost {
  return {
    world,
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => Array.from({ length: partySize }, (_, i) => ({ id: i + 1, dex: 25, level: 20, fainted: false })),
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

const texts = (player: ScriptHost) => player.state.frames.map((frame) => frame.text).join("\n");

async function atCounter(player: ScriptHost): Promise<void> {
  player.state.flags.push("FLAG_SYS_POKEDEX_GET");
  player.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 2;
  await mapEntry.enterMap(player, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F", 10, 3, "up");
  await settle(player);
  player.state.frames = [];
}

test("Cable Club: o 2º andar dos Centros Pokémon está no jogo com as três atendentes", () => {
  const maps = Object.keys(world.maps).filter((id) => id.endsWith("_POKEMON_CENTER_2F"));
  assert.equal(maps.length, 19);
  const scripts = world.maps.MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F!.objects.map((object) => object.script);
  for (const script of ["Common_EventScript_UnionRoomAttendant", "Common_EventScript_WirelessClubAttendant", "Common_EventScript_DirectCornerAttendant"]) assert.ok(scripts.includes(script), script);
});

test("Cable Club: Trade Center pede com quem trocar; cancelar faz a atendente se despedir", async () => {
  const player = host();
  await atCounter(player);
  await startScript(player, "Common_EventScript_DirectCornerAttendant", mapEntry);
  const menu = player.state.script?.pause;
  assert.deepEqual(menu?.kind === "choice" && menu.options, ["Trade Center", "Colosseum", "Sair"]);
  assert.match(texts(player), /Cable Club/);
  await answerScript(player, 0, mapEntry);
  assert.deepEqual(player.state.script?.pause, { kind: "link", mode: "trade" });
  player.state.frames = [];
  await answerScript(player, 5, mapEntry);
  assert.equal(player.state.script, undefined);
  assert.match(texts(player), /Volte sempre/);
});

test("Cable Club: com um Pokémon só não dá para trocar; o Colosseum pede o adversário de cada modo", async () => {
  const alone = host(1);
  await atCounter(alone);
  await startScript(alone, "Common_EventScript_DirectCornerAttendant", mapEntry);
  await answerScript(alone, 0, mapEntry);
  assert.notEqual(alone.state.script?.pause?.kind, "link");
  assert.match(texts(alone), /pelo menos dois Pokémon/);

  const player = host();
  await atCounter(player);
  await startScript(player, "Common_EventScript_DirectCornerAttendant", mapEntry);
  await answerScript(player, 1, mapEntry);
  const modes = player.state.script?.pause;
  assert.deepEqual(modes?.kind === "choice" && modes.options, ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Informações", "Sair"]);
  await answerScript(player, 0, mapEntry);
  assert.deepEqual(player.state.script?.pause, { kind: "link", mode: "battle", format: "single" });
  // B: LINKUP_FAILED e a atendente se despede
  player.state.frames = [];
  await answerScript(player, 5, mapEntry);
  assert.equal(player.state.script, undefined);
  assert.match(texts(player), /Volte sempre/);

  for (const [choice, format] of [[1, "double"], [2, "multi"]] as const) {
    const other = host();
    await atCounter(other);
    await startScript(other, "Common_EventScript_DirectCornerAttendant", mapEntry);
    await answerScript(other, 1, mapEntry);
    await answerScript(other, choice, mapEntry);
    assert.deepEqual(other.state.script?.pause, { kind: "link", mode: "battle", format });
  }

  // CableClub_Text_NeedTwoMonsForDoubleBattle
  const solo = host(1);
  await atCounter(solo);
  await startScript(solo, "Common_EventScript_DirectCornerAttendant", mapEntry);
  await answerScript(solo, 1, mapEntry);
  await answerScript(solo, 1, mapEntry);
  assert.notEqual(solo.state.script?.pause?.kind, "link");
});

test("Cable Club: o select do Colosseum pede o adversário, ou o parceiro e depois os 2 adversários", () => {
  assert.equal(linkStep({ kind: "link", mode: "trade" }).count, 1);
  assert.match(linkStep({ kind: "link", mode: "battle", format: "double" }).prompt, /Batalha Dupla/);
  assert.match(linkStep({ kind: "link", mode: "battle", format: "multi" }).placeholder, /parceiro/);
  const second = linkStep({ kind: "link", mode: "battle", format: "multi", partner: "42" });
  assert.equal(second.count, 2);
  assert.match(second.prompt, /<@42>/);
});

test("Cable Club: depois da Pokédex, a Teala mostra o andar na primeira visita", async () => {
  const player = host();
  player.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 1;
  player.state.flags.push("FLAG_SYS_POKEDEX_GET");
  await mapEntry.enterMap(player, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F", 1, 6, "up");
  await settle(player);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.match(texts(player), /Teala/);
  assert.equal(player.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA, 2);
});
