import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, mapEntry, reachable, walk } from "./engine.js";
import { answerScript, startScript, type ScriptHost } from "./script.js";
import { newGame, upgradeState } from "./state.js";
import { cellCollision, liveCell, loadWorld, MAP_LABELS } from "./world.js";

const never: Rng = { next32: () => 0xffffffff - 1 } as Rng;
const world = loadWorld();

function host(): ScriptHost {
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
    party: async () => [{ id: 1, dex: 25, level: 30, fainted: false }],
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

function route(player: ScriptHost, match: (key: string) => boolean) {
  const found = reachable(player).find((entry) => match(entry.destination.key));
  assert.ok(found, "destinos: " + reachable(player).map((entry) => entry.destination.key).join(", "));
  return found;
}

const go = (player: ScriptHost, match: (key: string) => boolean) => arrive(player, walk(player, route(player, match), never).arrival);

test("elevador da Celadon Dept. Store: entra pelo 1º andar, escolhe o 5º e sai lá (SetupWarp, GetElevatorFloor, setdynamicwarp)", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_DEPARTMENT_STORE_1F", 6, 3, "up");
  await go(player, (key) => key === "w:MAP_CELADON_CITY_DEPARTMENT_STORE_ELEVATOR#0");
  assert.equal(player.state.map, "MAP_CELADON_CITY_DEPARTMENT_STORE_ELEVATOR");
  assert.deepEqual(player.state.dynamicWarp, { map: "MAP_CELADON_CITY_DEPARTMENT_STORE_1F", warp: 6 });
  const exit = route(player, (key) => key.startsWith("w:MAP_DYNAMIC#"));
  assert.equal(exit.destination.label, "Sair do elevador para " + MAP_LABELS.MAP_CELADON_CITY_DEPARTMENT_STORE_1F);
  assert.ok(!exit.destination.soon);

  await go(player, (key) => key.startsWith("b:"));
  assert.equal(player.state.vars.VAR_ELEVATOR_FLOOR, 4, "GetElevatorFloor: 1º andar");
  assert.equal(player.state.script?.pause?.kind, "choice");
  await answerScript(player, 0, mapEntry);
  assert.equal(player.state.script, undefined);
  assert.deepEqual(player.state.dynamicWarp, { map: "MAP_CELADON_CITY_DEPARTMENT_STORE_5F", x: 6, y: 1 });
  assert.equal(player.state.vars.VAR_ELEVATOR_FLOOR, 8);
  assert.ok(player.state.flags.includes("FLAG_TEMP_2"), "o elevador andou");

  await go(player, (key) => key.startsWith("w:MAP_DYNAMIC#"));
  assert.equal(player.state.map, "MAP_CELADON_CITY_DEPARTMENT_STORE_5F");
  // a porta do elevador fica em 6,1: saindo por ela o jogador dá um passo para baixo
  assert.deepEqual([player.state.player.x, player.state.player.y], [6, 2]);
});

test("elevador: o cursor começa no andar atual e escolher o mesmo andar não move o elevador", async () => {
  const player = host();
  player.state.map = "MAP_CELADON_CITY_DEPARTMENT_STORE_ELEVATOR";
  player.state.player = { x: 2, y: 4, facing: "up", elevation: 3 };
  player.state.dynamicWarp = { map: "MAP_CELADON_CITY_DEPARTMENT_STORE_3F", warp: 2 };
  await startScript(player, "CeladonCity_DepartmentStore_Elevator_EventScript_FloorSelect", mapEntry);
  assert.equal(player.state.vars.VAR_ELEVATOR_FLOOR, 6);
  await answerScript(player, 2, mapEntry);
  assert.ok(!player.state.flags.includes("FLAG_TEMP_2"), "mesmo andar: sem AnimateElevator");
  assert.deepEqual(player.state.dynamicWarp, { map: "MAP_CELADON_CITY_DEPARTMENT_STORE_3F", x: 6, y: 1 });
});

test("portas da Card Key na Silph Co.: sem o cartão não abre; com ele a barreira some e a flag da porta fica marcada", async () => {
  const player = host();
  player.state.flags = player.state.flags.filter((flag) => flag !== "FLAG_HIDE_SILPH_CO_5F_CARD_KEY");
  await mapEntry.enterMap(player, "MAP_SILPH_CO_2F", 6, 11, "up");
  const silph = world.maps.MAP_SILPH_CO_2F!;
  const blocked = () => cellCollision(liveCell(silph, player.state.session.tiles, 5, 9)!);
  assert.ok(blocked(), "porta fechada ao entrar");
  await startScript(player, "SilphCo_2F_EventScript_Door1", mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(!player.state.flags.includes("FLAG_SILPH_2F_DOOR_1"));
  assert.ok(blocked());

  player.state.flags.push("FLAG_HIDE_SILPH_CO_5F_CARD_KEY");
  await startScript(player, "SilphCo_2F_EventScript_Door1", mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(player.state.flags.includes("FLAG_SILPH_2F_DOOR_1"), "SetHiddenItemFlag marca a flag de VAR_0x8004");
  assert.ok(!blocked(), "porta aberta");
  await mapEntry.enterMap(player, "MAP_SILPH_CO_2F", 6, 11, "up");
  assert.ok(!blocked(), "continua aberta ao voltar ao andar");
});

test("fichas do Coin Case: checkcoins, addcoins até 9.999 e removecoins sem ficar negativo", async () => {
  const player = host();
  const run = async (lines: string[][]) => {
    const label = "Test_EventScript_Coins";
    (world.scripts.scripts as Record<string, string[][]>)[label] = [...lines, ["end"]];
    await startScript(player, label, mapEntry);
  };
  await run([["addcoins", "9990"], ["checkcoins", "VAR_0x8004"]]);
  assert.equal(player.state.vars.VAR_0x8004, 9990);
  assert.equal(player.state.vars.VAR_RESULT, 0);
  await run([["addcoins", "50"]]);
  assert.equal(player.state.vars.VAR_RESULT, 1, "não cabe");
  assert.equal(player.state.vars.SLIDEDEX_COINS, 9990);
  await run([["removecoins", "10000"]]);
  assert.equal(player.state.vars.VAR_RESULT, 1);
  await run([["removecoins", "990"], ["checkcoins", "VAR_0x8005"]]);
  assert.equal(player.state.vars.VAR_0x8005, 9000);
  delete (world.scripts.scripts as Record<string, unknown>).Test_EventScript_Coins;
});

test("saves de antes de Kanto inteiro ganham as flags do resto de Kanto uma vez só", () => {
  const state = newGame();
  state.flags = ["FLAG_DEFEATED_LT_SURGE"];
  delete state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER;
  upgradeState(state);
  assert.ok(state.flags.includes("FLAG_HIDE_SILPH_SCOPE"));
  assert.ok(state.flags.includes("FLAG_HIDE_LIFT_KEY"));
  assert.ok(!state.flags.includes("FLAG_HIDE_VERMILION_CITY_OAKS_AIDE"), "depois do Surge o ajudante já aparece");
  assert.equal(state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER, 500);
  // um script limpou uma flag: a migração não roda de novo
  state.flags = state.flags.filter((flag) => flag !== "FLAG_HIDE_LIFT_KEY");
  upgradeState(state);
  assert.ok(!state.flags.includes("FLAG_HIDE_LIFT_KEY"));
});
