import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { wallyCatchSteps } from "./cutscenes.js";
import { battleField, mapEntry, resumeScript, settle } from "./engine.js";
import { hasFlag, startScript, trainerFlag, type ScriptHost } from "./script.js";
import { newHoennGame } from "./state.js";
import { cellBehavior, loadWorld } from "./world.js";

/** As batalhas que a campanha de Hoenn começa: onde, contra quantos e com quem (battle_setup.c, trainer_see.c e battle_tower.c). */

const world = loadWorld("hoenn");

function hostAt(map: string, x: number, y: number, standing = 2): ScriptHost {
  const state = { ...newHoennGame(), map, player: { x, y, facing: "up" as const, elevation: 3 }, pendingFrameScript: false };
  return {
    world,
    state,
    playerName: "Brendan",
    rivalName: "May",
    female: false,
    itemName: (item: string) => item,
    speciesDex: () => undefined,
    speciesName: () => "?",
    party: async () => [0, 1].map((index) => ({ id: index + 1, dex: 252, level: 20, fainted: index >= standing })),
    hasItem: async () => false,
    pokedex: async () => ({ seen: 0, caught: 0 }),
    localTime: () => ({ days: 0, hours: 12, minutes: 0 }),
  } as unknown as ScriptHost;
}

const pauseOf = (host: ScriptHost) => host.state.script?.pause;

/** O jogador em cima do primeiro bloco do mapa com este comportamento. */
function on(map: string, behavior: string) {
  const data = world.maps[map]!;
  const index = data.cells.findIndex((cell) => cellBehavior(cell) === world.behaviors[behavior]);
  assert.ok(index >= 0, behavior + " em " + map);
  return hostAt(map, index % data.width, Math.floor(index / data.width)).state;
}

test("Hoenn: dois treinadores que veem o jogador vêm juntos, cada um com a sua fala, e os dois ficam derrotados", async () => {
  const host = hostAt("MAP_JAGGED_PASS", 17, 25);
  await settle(host);
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_AUTUMN", trainer2: "TRAINER_JULIO", early: false, single: true });
  const said = host.state.frames.map((frame) => frame.text);
  assert.equal(said.filter((text) => text === "❗").length, 2);
  assert.equal(said.length, 4, "exclamação e fala de cada um");
  await resumeScript(host);
  assert.equal(host.state.script, undefined);
  for (const trainer of ["TRAINER_AUTUMN", "TRAINER_JULIO"]) assert.ok(hasFlag(host.state, trainerFlag(trainer)), trainer);
});

test("Hoenn: com um Pokémon só de pé vem um treinador, e o outro vem depois da primeira batalha", async () => {
  const host = hostAt("MAP_JAGGED_PASS", 17, 25, 1);
  await settle(host);
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_AUTUMN", early: false, single: true });
  await resumeScript(host);
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_JULIO", early: false, single: true });
});

test("Hoenn: depois da batalha fala o primeiro; sem script dele, o segundo (EventScript_TryGetTrainerScript)", async () => {
  // a Melissa não tem script de depois, o Sawyer tem
  const chimney = hostAt("MAP_MT_CHIMNEY", 8, 7);
  await settle(chimney);
  assert.deepEqual(pauseOf(chimney), { kind: "battle", trainer: "TRAINER_MELISSA", trainer2: "TRAINER_SAWYER_1", early: false, single: true, after: "MtChimney_EventScript_SawyerDefeated" });
  // a Valerie tem: o jogador, que olhava para o Cedric, vira para ela (PlayerFaceTrainerAfterBattle)
  const pyre = hostAt("MAP_MT_PYRE_6F", 9, 3);
  await settle(pyre);
  const pause = pauseOf(pyre);
  assert.ok(pause?.kind === "battle" && pause.faces);
  assert.deepEqual([pause.trainer, pause.trainer2, pause.after], ["TRAINER_VALERIE_1", "TRAINER_CEDRIC", "MtPyre_6F_EventScript_RegisterValerie"]);
  assert.notEqual(pyre.state.player.facing, pause.faces);
  const { faces } = pause;
  await resumeScript(pyre);
  assert.equal(pyre.state.player.facing, faces);
  assert.equal(pyre.state.vars.SLIDEDEX_FACE_TRAINER, undefined);
});

test("Hoenn: o Steven no Centro Espacial (DoSpecialTrainerBattle): Maxie e Tabitha contra os escolhidos, e o resultado em VAR_RESULT", async () => {
  const host = hostAt("MAP_MOSSDEEP_CITY_SPACE_CENTER_2F", 13, 6);
  const before = host.state.flags.length;
  await startScript(host, "MossdeepCity_SpaceCenter_2F_EventScript_DoStevenMultiBattle", mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_MAXIE_MOSSDEEP", trainer2: "TRAINER_TABITHA_MOSSDEEP", partner: "steven", early: false });
  assert.equal(host.state.flags.length, before);
  host.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await resumeScript(host);
  assert.ok(hasFlag(host.state, "FLAG_DEFEATED_MAGMA_SPACE_CENTER"), "o script seguiu pela vitória");
  assert.ok(!hasFlag(host.state, trainerFlag("TRAINER_MAXIE_MOSSDEEP")), "HandleSpecialTrainerBattleEnd não marca ninguém como derrotado");
});

test("Hoenn: o terreno e o fundo da batalha (BattleSetup_GetEnvironmentId e DrawMainBattleBackground)", () => {
  assert.deepEqual(battleField(world, on("MAP_ROUTE119", "MB_LONG_GRASS")), { environment: "long-grass", background: "long-grass" });
  assert.equal(battleField(world, on("MAP_ROUTE111", "MB_DEEP_SAND")).environment, "sand");
  // a cinza da Rota 113 é areia; a água rasa, que no FireRed é areia, aqui não é
  assert.equal(battleField(world, on("MAP_ROUTE113", "MB_ASHGRASS")).background, "sand");
  const shallow = Object.values(world.maps).find((map) => map.type === "MAP_TYPE_ROUTE" && map.id !== "MAP_ROUTE113" && map.cells.some((cell) => cellBehavior(cell) === world.behaviors.MB_SHALLOW_WATER))!;
  assert.equal(battleField(world, on(shallow.id, "MB_SHALLOW_WATER")).environment, "plain");
  // surfando embaixo das pontes
  assert.equal(battleField(world, { ...on("MAP_ROUTE110", "MB_BRIDGE_OVER_OCEAN"), surfing: true }).environment, "water");
  assert.equal(battleField(world, { ...on("MAP_ROUTE120", "MB_BRIDGE_OVER_POND_MED"), surfing: true }).environment, "pond");
  assert.equal(battleField(world, on("MAP_ROUTE120", "MB_BRIDGE_OVER_POND_MED")).environment, "plain");
  // o fundo próprio do mapa
  assert.deepEqual(battleField(world, hostAt("MAP_AQUA_HIDEOUT_1F", 5, 5).state), { environment: "building", background: "stadium-aqua" });
  assert.equal(battleField(world, hostAt("MAP_EVER_GRANDE_CITY_DRAKES_ROOM", 6, 5).state).background, "stadium-drake");
  assert.equal(battleField(world, hostAt("MAP_RUSTBORO_CITY_GYM", 5, 5).state).background, "gym");
  // os três lendários do tempo têm fundo só deles, e o resto usa o do lugar
  const cave = hostAt("MAP_TERRA_CAVE_END", 17, 20).state;
  assert.equal(battleField(world, cave, { legendary: 383 }).background, "groudon");
  assert.equal(battleField(world, cave, { legendary: 382 }).background, "kyogre");
  assert.equal(battleField(world, cave, { legendary: 384 }).background, "rayquaza");
  assert.equal(battleField(world, cave, { legendary: 377 }).background, battleField(world, cave).background);
});

test("Hoenn: o clima do mapa vai para a batalha; a névoa e a cinza não", () => {
  const state = hostAt("MAP_ROUTE111", 25, 60).state;
  assert.equal(battleField(world, state).weather, undefined);
  state.session.weather = "WEATHER_SANDSTORM";
  assert.deepEqual(battleField(world, state).weather, "sandstorm");
  for (const [weather, expected] of [["WEATHER_DOWNPOUR", "rain"], ["WEATHER_RAIN_THUNDERSTORM", "rain"], ["WEATHER_DROUGHT", "sun"], ["WEATHER_FOG_HORIZONTAL", undefined], ["WEATHER_VOLCANIC_ASH", undefined]] as const) {
    state.session.weather = weather;
    assert.equal(battleField(world, state).weather, expected, weather);
  }
});

test("Hoenn: a demonstração do Wally para o script, e a cena vai do Zigzagoon ao Ralts capturado (battle_controller_wally.c)", async () => {
  const host = hostAt("MAP_PETALBURG_CITY", 15, 8);
  await startScript(host, "PetalburgCity_EventScript_WallyTutorial", mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "cutscene", scene: "wally-catch" });
  await resumeScript(host);
  assert.equal(host.state.vars.VAR_PETALBURG_CITY_STATE, 3);
  assert.equal(host.state.map, "MAP_PETALBURG_CITY_GYM");

  const steps = wallyCatchSteps({ gameData: await GameData.load(), emojis: new EmojiRegistry() } as unknown as Container);
  assert.deepEqual(steps.flatMap((step) => (step.kind === "move" ? [step.move] : [])), ["tackle", "growl", "tackle", "growl"]);
  assert.deepEqual(steps.flatMap((step) => (step.kind === "general" && step.animation.kind === "special" ? [step.animation.name] : [])), ["SwitchOutPlayerMon", "BallThrowWithTrainer"]);
  const said = steps.flatMap((step) => ("scene" in step && step.scene.textbox?.mode === "message" ? [step.scene.textbox.text] : []));
  for (const line of ["Um Ralts selvagem apareceu!", "Vai! Zigzagoon!", "Zigzagoon, volte!", "O Wally usou Poké Ball!"]) assert.ok(said.includes(line), line);
  assert.equal(said.at(-1), "Peguei! Ralts foi capturado!");
});
