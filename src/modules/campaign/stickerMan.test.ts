import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry } from "./engine.js";
import { answerScript, startScript, type ScriptHost } from "./script.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";

function host(linkWins?: number): ScriptHost {
  return {
    world: loadWorld(),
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
    giveMon: async () => undefined,
    heal: async () => {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [],
    tradeMon: async () => {},
    ...(linkWins === undefined ? {} : { linkBattleWins: async () => linkWins }),
  };
}

test("Sticker Man (Four Island): as vitórias em batalhas link vão para VAR_0x8006 e liberam o adesivo de vitórias", async () => {
  const game = host(7);
  await mapEntry.enterMap(game, "MAP_FOUR_ISLAND_HOUSE2", 4, 6, "up");
  game.state.flags.push("FLAG_MET_STICKER_MAN");
  await startScript(game, "FourIsland_House2_EventScript_StickerMan", mapEntry);
  assert.equal(game.state.vars.VAR_0x8008, 4, "só as vitórias link para se gabar");
  assert.equal(game.state.vars.VAR_0x8006, 7);
  for (let step = 0; step < 20 && game.state.script?.pause; step++) await answerScript(game, 0, mapEntry);
  assert.equal(game.state.vars.VAR_LINK_WIN_BRAG_STATE, 1, "até 19 vitórias: o primeiro adesivo");
});

test("Sticker Man: sem placar (ou sem vitórias) nada muda", async () => {
  for (const game of [host(), host(0)]) {
    await mapEntry.enterMap(game, "MAP_FOUR_ISLAND_HOUSE2", 4, 6, "up");
    await startScript(game, "FourIsland_House2_EventScript_StickerMan", mapEntry);
    assert.equal(game.state.vars.VAR_0x8008, 0);
    assert.equal(game.state.vars.VAR_0x8006, 0);
  }
});
