import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { mapEntry, settle } from "./engine.js";
import { GBA_FPS } from "./gameRng.js";
import { answerScript, continueScript, startScript, type ScriptHost } from "./script.js";
import { newGame } from "./state.js";
import { currentRecord, formatTowerTime, TRAINER_TOWER_MAX_TIME, towerBattle, towerData, towerSpeech, towerState } from "./trainerTower.js";
import { loadWorld } from "./world.js";

const world = loadWorld();
const T0 = 1_800_000_000_000;

function host(items: string[] = []): ScriptHost & { now: number } {
  const player = {
    now: T0,
    world,
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant: string) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    addItem: async (constant: string) => {
      items.push(constant);
      return true;
    },
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [
      { id: 1, dex: 25, level: 42, fainted: false },
      { id: 2, dex: 6, level: 50, fainted: false },
    ],
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
    clock: () => player.now,
  };
  return player as ScriptHost & { now: number };
}

const texts = (player: ScriptHost) => player.state.frames.map((frame) => frame.text ?? "").join("\n");

/** Fala com a recepcionista (o gatilho em 9,7) e escolhe o desafio. */
async function startChallenge(player: ScriptHost, challenge: number): Promise<void> {
  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_LOBBY", 9, 7, "up");
  player.state.frames = [];
  await startScript(player, "TrainerTower_Lobby_EventScript_EntryTrigger", mapEntry);
  assert.equal(player.state.script?.pause?.kind, "choice", "Sim / Não / Informações");
  await answerScript(player, 0, mapEntry);
  const modes = player.state.script?.pause;
  assert.deepEqual(modes?.kind === "choice" && modes.options, ["Simples", "Dupla", "Eliminatória", "Mista", "Sair"]);
  await answerScript(player, challenge, mapEntry);
  assert.equal(player.state.script, undefined);
}

test("Trainer Tower: os 32 andares do trainer_tower_sets.c, com prêmio, treinadores e falas traduzidas", () => {
  const data = towerData();
  assert.equal(data.challenges.length, 4);
  assert.ok(data.challenges.every((floors) => floors.length === 8));
  assert.deepEqual(data.challenges.map((floors) => data.floors[floors[0]!]!.prize), ["up-grade", "dragon-scale", "metal-coat", "kings-rock"]);
  const translations = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "trainer-tower.json"), "utf8")) as Record<string, string>;
  const first = data.floors[data.challenges[0]![0]!]!;
  assert.equal(first.trainers[0]!.name, "ALBERTO");
  assert.equal(first.trainers[0]!.mons.length, 6);
  assert.notEqual(towerSpeech(first.trainers[0]!.speech.before), first.trainers[0]!.speech.before, "a fala tem tradução");
  for (const floor of Object.values(data.floors)) {
    for (const trainer of floor.trainers) {
      for (const text of Object.values(trainer.speech)) if (text) assert.ok(text in translations, "sem tradução: " + text);
    }
  }
});

test("Trainer Tower simples: recepção, o relógio, a batalha do 1F no nível mais alto da equipe e o andar vencido", async () => {
  const player = host();
  await startChallenge(player, 0);
  assert.match(texts(player), /TRAINER TOWER|Trainer Tower/);
  assert.equal(player.state.vars.VAR_MAP_SCENE_TRAINER_TOWER, 1);
  assert.equal(towerState(player.state).challenge, 0);
  assert.equal(currentRecord(player.state).floorsCleared, 0);
  assert.notEqual(currentRecord(player.state).startFrame, undefined, "o relógio começou");

  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_1F", 9, 15, "up");
  await settle(player);
  // InitTrainerTowerFloor + SetObjectsSingles: só o treinador da simples fica, com a roupa da classe dele
  for (const flag of ["FLAG_TEMP_2", "FLAG_TEMP_4", "FLAG_TEMP_5", "FLAG_TEMP_6"]) assert.ok(player.state.flags.includes(flag), flag);
  assert.ok(!player.state.flags.includes("FLAG_TEMP_3"), "o treinador da simples aparece");
  assert.equal(player.state.vars.VAR_OBJ_GFX_ID_1, towerData().singles.FACILITY_CLASS_SAILOR?.gfx);
  assert.equal(player.state.vars.VAR_TEMP_E, undefined, "o gatilho da batalha está armado");

  player.state.frames = [];
  await startScript(player, "TrainerTower_EventScript_SingleBattleTrigger", mapEntry);
  assert.match(texts(player), /VAMOS|AGORA|JÁ/i);
  const pause = player.state.script?.pause;
  assert.equal(pause?.kind === "battle" && pause.tower, true);
  const battle = towerBattle(player.state, 50)!;
  assert.equal(battle.double, false);
  assert.equal(battle.trainer.name, "ALBERTO");
  assert.deepEqual(battle.mons.map((mon) => mon.species), [160, 115], "sSingleBattleChallengeMonIdxs[0] = {0, 2}");
  assert.equal(battle.level, 50);
  assert.ok(battle.playerWon[0] && battle.playerLost[0]);

  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await continueScript(player, mapEntry);
  assert.equal(player.state.script, undefined);
  assert.equal(currentRecord(player.state).floorsCleared, 1);
  // voltando ao 1F, o andar já vencido deixa passar
  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_1F", 9, 15, "up");
  await settle(player);
  assert.equal(player.state.vars.VAR_TEMP_E, 1);
});

test("Trainer Tower: perder cura a equipe, volta para a recepção e a recepcionista lamenta", async () => {
  const player = host();
  await startChallenge(player, 0);
  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_1F", 9, 15, "up");
  await settle(player);
  await startScript(player, "TrainerTower_EventScript_SingleBattleTrigger", mapEntry);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 2;
  player.state.frames = [];
  await continueScript(player, mapEntry);
  assert.equal(player.state.map, "MAP_TRAINER_TOWER_LOBBY");
  await settle(player);
  assert.match(texts(player), /tremend|pena|Que pena|again|novo/i);
  while (player.state.script) await continueScript(player, mapEntry);
  assert.equal(player.state.vars.VAR_MAP_SCENE_TRAINER_TOWER, 0, "o desafio acabou");
  assert.equal(currentRecord(player.state).hasLost, false, "o aviso só aparece uma vez");
});

test("Trainer Tower dupla e eliminatória: o layout do andar muda e os treinadores trocam de lugar", async () => {
  const doubles = host();
  await startChallenge(doubles, 1);
  await mapEntry.enterMap(doubles, "MAP_TRAINER_TOWER_1F", 9, 15, "up");
  assert.ok(Object.keys(doubles.state.session.tiles ?? {}).length > 0, "LAYOUT_TRAINER_TOWER_1F_DOUBLES");
  assert.ok(!doubles.state.flags.includes("FLAG_TEMP_2") && !doubles.state.flags.includes("FLAG_TEMP_5"), "os dois da dupla aparecem");
  assert.ok(doubles.state.vars.VAR_OBJ_GFX_ID_0 && doubles.state.vars.VAR_OBJ_GFX_ID_3);
  await startScript(doubles, "TrainerTower_EventScript_DoubleBattleTriggerTop", mapEntry);
  for (let i = 0; i < 5 && doubles.state.script?.pause?.kind !== "battle"; i++) await continueScript(doubles, mapEntry);
  const battle = towerBattle(doubles.state, 50)!;
  assert.equal(battle.double, true);
  assert.equal(battle.mons.length, 2);
  assert.equal(battle.playerWon.length, 2);

  const knockout = host();
  await startChallenge(knockout, 2);
  await mapEntry.enterMap(knockout, "MAP_TRAINER_TOWER_1F", 9, 15, "up");
  assert.ok(Object.keys(knockout.state.session.tiles ?? {}).length > 0, "LAYOUT_TRAINER_TOWER_1F_KNOCKOUT");
  assert.ok(!["FLAG_TEMP_2", "FLAG_TEMP_3", "FLAG_TEMP_4"].some((flag) => knockout.state.flags.includes(flag)), "os três da eliminatória aparecem");
  knockout.state.vars.VAR_TEMP_1 = 1;
  const second = towerBattle(knockout.state, 50)!;
  assert.equal(second.mons.length, 1, "um Pokémon de cada treinador");
});

test("Trainer Tower: o dono no terraço dá o prêmio uma vez, para o relógio e grava o recorde", async () => {
  const items: string[] = [];
  const player = host(items);
  await startChallenge(player, 0);
  currentRecord(player.state).floorsCleared = 8;
  player.now = T0 + 95_000;
  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_ROOF", 9, 9, "up");
  player.state.frames = [];
  await startScript(player, "TrainerTower_Roof_EventScript_Owner", mapEntry);
  while (player.state.script) await continueScript(player, mapEntry);
  assert.deepEqual(items, ["ITEM_UP_GRADE"]);
  const record = currentRecord(player.state);
  assert.ok(record.receivedPrize && record.spokeToOwner && record.checkedFinalTime);
  assert.equal(record.startFrame, undefined, "o relógio parou no dono");
  const expected = Math.floor(95 * GBA_FPS);
  assert.ok(Math.abs(record.bestTime - expected) <= 1, record.bestTime + " ~ " + expected);
  assert.match(texts(player), /Tempo da subida: 1 min 3[45],/);

  // de novo: sem prêmio nem tempo novo
  player.now += 60_000;
  player.state.frames = [];
  await startScript(player, "TrainerTower_Roof_EventScript_Owner", mapEntry);
  while (player.state.script) await continueScript(player, mapEntry);
  assert.deepEqual(items, ["ITEM_UP_GRADE"]);
  assert.equal(record.bestTime, Math.min(record.bestTime, TRAINER_TOWER_MAX_TIME));

  // o quadro de tempos da recepção (ShowBattleRecords com VAR_0x8004 = 1)
  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_LOBBY", 8, 11, "up");
  player.state.frames = [];
  await startScript(player, "TrainerTower_Lobby_EventScript_ShowRecords", mapEntry);
  assert.match(texts(player), new RegExp("Simples: " + formatTowerTime(record.bestTime).replace(/[.*+?^$()|[\]\\]/g, "\\$&")));
  assert.match(texts(player), /Dupla: 59 min 59,/);
});

test("Trainer Tower: o prêmio do terraço vai para o bolso de Itens (bufferstdstring STDSTRING_ITEMS_POCKET, script_menu.c:599)", async () => {
  const player = host([]);
  await startChallenge(player, 0);
  currentRecord(player.state).floorsCleared = 8;
  player.now = T0 + 95_000;
  await mapEntry.enterMap(player, "MAP_TRAINER_TOWER_ROOF", 9, 9, "up");
  player.state.frames = [];
  await startScript(player, "TrainerTower_Roof_EventScript_Owner", mapEntry);
  while (player.state.script) await continueScript(player, mapEntry);
  assert.match(texts(player), /guardou o ITEM_UP_GRADE\s+no bolso de Itens\./);
});
