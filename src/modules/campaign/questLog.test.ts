import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { encodeText, measureText } from "../battle-render/font.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { mapEntry } from "./engine.js";
import {
  cutQuestLog,
  fillQuestLogText,
  mapsecName,
  noteQuestLogActivity,
  QUEST_LOG_AWAY_MS,
  questLogDue,
  questLogEventTexts,
  questLogLeaveShop,
  questLogOf,
  questLogScenes,
  questLogShop,
  questLogStoryItem,
  recordQuestLog,
  savedGameText,
  type QuestLogEvent,
  type QuestLogNames,
} from "./questLog.js";
import { grayscale, questLogScreen } from "./questLogService.js";
import type { Session } from "./service.js";
import { startScript, type ScriptHost } from "./script.js";
import { newGame, type CampaignState } from "./state.js";
import { loadWorld } from "./world.js";

const SPECIES: Record<number, string> = { 1: "Bulbasaur", 4: "Charmander", 7: "Squirtle", 16: "Pidgey", 19: "Rattata", 74: "Geodude", 95: "Onix", 143: "Snorlax", 6: "Charizard", 9: "Blastoise" };

const names: QuestLogNames = {
  player: "Ash",
  rival: "Blue",
  species: (dex) => SPECIES[dex] ?? "???",
  item: (constant) => ({ ITEM_OAKS_PARCEL: "Oak's Parcel", potion: "Potion", ITEM_TOWN_MAP: "Town Map" })[constant] ?? constant,
  badges: [false, false, false, false, false, false, false, false],
};

function host(state: CampaignState = newGame()): ScriptHost {
  return {
    world: loadWorld(),
    state,
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant: string) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    speciesHeight: () => undefined,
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
    moveName: (constant: string) => constant,
  } as unknown as ScriptHost;
}

function at(map: string, x = 5, y = 5): CampaignState {
  const state = newGame();
  state.map = map;
  state.player = { x, y, facing: "down", elevation: 3 };
  return state;
}

const texts = (state: CampaignState) => questLogScenes(state, names).map((entry) => entry.texts);

test("Quest Log: chegar a uma cidade nova começa uma cena com o texto do jogo e o lugar", () => {
  const state = at("MAP_VIRIDIAN_CITY");
  recordQuestLog(state, { id: "arrived", mapsec: "MAPSEC_VIRIDIAN_CITY" }, 1000);
  const [scene] = questLogScenes(state, names);
  assert.equal(scene?.place, "Viridian City");
  assert.deepEqual(scene?.texts, ["Chegou em Viridian City."]);
  assert.equal(scene?.scene.x, 5);
  assert.equal(scene?.scene.recording, true);
});

test("Quest Log: o Centro Pokémon e os golpes de campo só entram numa cena que já está gravando (HandlePartyActions)", () => {
  const state = at("MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F");
  recordQuestLog(state, { id: "center" });
  assert.equal(questLogOf(state).scenes.length, 0);
  recordQuestLog(state, { id: "arrived", mapsec: "MAPSEC_VIRIDIAN_CITY" });
  recordQuestLog(state, { id: "center" });
  assert.deepEqual(texts(state), [["Chegou em Viridian City.", "Os Pokémon foram totalmente curados num Centro Pokémon."]]);
  // a troca de mapa corta a gravação: o Centro sozinho não começa outra cena
  cutQuestLog(state);
  recordQuestLog(state, { id: "center" });
  assert.equal(questLogOf(state).scenes.length, 1);
});

test("Quest Log: ficam só as 4 últimas cenas (QUEST_LOG_SCENE_COUNT)", () => {
  const state = at("MAP_ROUTE1");
  for (const mapsec of ["MAPSEC_VIRIDIAN_CITY", "MAPSEC_PEWTER_CITY", "MAPSEC_CERULEAN_CITY", "MAPSEC_VERMILION_CITY", "MAPSEC_LAVENDER_TOWN"]) {
    recordQuestLog(state, { id: "arrived", mapsec });
    cutQuestLog(state);
  }
  assert.deepEqual(texts(state).flat(), ["Chegou em Pewter City.", "Chegou em Cerulean City.", "Chegou em Vermilion City.", "Chegou em Lavender Town."]);
});

test("Quest Log: antes do fim do jogo, treinador comum e selvagem não começam cena; Líder sempre, e a cena acaba nele", () => {
  const state = at("MAP_ROUTE3");
  const youngster: QuestLogEvent = { id: "trainer", trainer: "TRAINER_YOUNGSTER_BEN", cls: "TRAINER_CLASS_YOUNGSTER", name: "Ben", opponent: 19, player: 4, mapsec: "MAPSEC_ROUTE_3", hp: 0 };
  recordQuestLog(state, youngster);
  recordQuestLog(state, { id: "wild", defeated: 16, defeatedCount: 1, caughtCount: 0, mapsec: "MAPSEC_ROUTE_3" });
  assert.equal(questLogOf(state).scenes.length, 0);
  state.map = "MAP_PEWTER_CITY_GYM";
  recordQuestLog(state, { id: "trainer", trainer: "TRAINER_LEADER_BROCK", cls: "TRAINER_CLASS_LEADER", name: "Brock", opponent: 95, player: 7, mapsec: "MAPSEC_PEWTER_CITY", hp: 1 });
  assert.deepEqual(texts(state), [["Enfrentou o Onix de Brock, Líder do Ginásio de Pewter City, com Squirtle e venceu com muita garra!"]]);
  assert.equal(questLogOf(state).scenes[0]!.recording, undefined);
  // depois do fim do jogo (FLAG_SYS_GAME_CLEAR) o treinador comum também conta
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  state.map = "MAP_ROUTE3";
  recordQuestLog(state, youngster);
  assert.deepEqual(texts(state)[1], ["Em Route 3, enfrentou o Rattata de Ben com Charmander e venceu com facilidade!"]);
});

test("Quest Log: os selvagens da mesma cena se somam num registro só (gQuestLogDefeatedWildMonRecord)", () => {
  const state = at("MAP_ROUTE1");
  recordQuestLog(state, { id: "arrived", mapsec: "MAPSEC_ROUTE_1" });
  recordQuestLog(state, { id: "wild", defeated: 19, defeatedCount: 1, caughtCount: 0, mapsec: "MAPSEC_ROUTE_1" });
  recordQuestLog(state, { id: "wild", defeated: 16, defeatedCount: 1, caughtCount: 0, mapsec: "MAPSEC_ROUTE_1" });
  recordQuestLog(state, { id: "wild", caught: 16, defeatedCount: 0, caughtCount: 1, mapsec: "MAPSEC_ROUTE_1" });
  assert.deepEqual(texts(state)[0]!.slice(1), ["Ash derrotou 2 Pokémon, entre eles Pidgey, e capturou um Pidgey em Route 1."]);
  // IsSpeciesFromSpecialEncounter: o Snorlax não entra
  recordQuestLog(state, { id: "wild", defeated: 143, defeatedCount: 1, caughtCount: 0, mapsec: "MAPSEC_ROUTE_1" });
  assert.equal((questLogOf(state).scenes[0]!.events[1] as { defeatedCount: number }).defeatedCount, 2);
});

test("Quest Log: o Campeão são três textos, com o rival e o Pokémon de cada um", () => {
  const event: QuestLogEvent = { id: "trainer", trainer: "TRAINER_CHAMPION_FIRST_SQUIRTLE", cls: "TRAINER_CLASS_CHAMPION", name: "Terry", opponent: 9, player: 6, mapsec: "MAPSEC_POKEMON_LEAGUE", hp: 2 };
  assert.deepEqual(questLogEventTexts(event, names), [
    "Ash teve uma batalha incrível com o Campeão, Blue.",
    "No fim, Blue mandou Blastoise e Ash respondeu com Charizard.",
    "E, lutando com todas as forças, venceu a partida por um triz.",
  ]);
});

test("Quest Log: sair de um prédio grava a saída ao chegar do lado de fora (QuestLog_TryRecordDepartedLocation)", async () => {
  const h = host();
  await mapEntry.enterMap(h, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB", 6, 12, "down");
  assert.equal(questLogOf(h.state).entrance, 1);
  await mapEntry.enterMap(h, "MAP_PALLET_TOWN", 16, 13, "down");
  assert.deepEqual(texts(h.state), [["Ash saiu do Laboratório Pokémon do Prof. Oak."]]);
  assert.equal(questLogOf(h.state).scenes[0]!.map, "MAP_PALLET_TOWN");
  // a mesma saída de novo, sem nada no meio, não vira outra cena (sLastDepartedLocation)
  await mapEntry.enterMap(h, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB", 6, 12, "down");
  await mapEntry.enterMap(h, "MAP_PALLET_TOWN", 16, 13, "down");
  assert.equal(questLogOf(h.state).scenes.length, 1);
});

test("Quest Log: o Ginásio muda de texto depois da insígnia e a saída da caverna diz o lugar", () => {
  const gym: QuestLogEvent = { id: "departed", mapsec: "MAPSEC_PEWTER_CITY", location: 8 };
  assert.deepEqual(questLogEventTexts(gym, names), ["O Ginásio de Pewter City estava cheio de Treinadores fortes… Era preciso se preparar."]);
  assert.deepEqual(questLogEventTexts(gym, { ...names, badges: [true, false, false, false, false, false, false, false] }), ["Saiu do Ginásio de Pewter City."]);
  assert.deepEqual(questLogEventTexts({ id: "departed", mapsec: "MAPSEC_MT_MOON", location: 9 }, names), ["Depois de muito andar, conseguiu sair de Mt. Moon."]);
  assert.deepEqual(questLogEventTexts({ id: "departed", mapsec: "MAPSEC_CERULEAN_CITY", location: 12 }, names), ["Saiu da Loja de bicicletas, em Cerulean City, rumo ao próximo destino."]);
});

test("Quest Log: sair do Game Corner só conta depois de jogar nas máquinas (sPlayedTheSlots)", () => {
  const state = at("MAP_CELADON_CITY");
  recordQuestLog(state, { id: "departed", mapsec: "MAPSEC_CELADON_CITY", location: 32 });
  assert.equal(questLogOf(state).scenes.length, 0);
  questLogOf(state).playedSlots = true;
  recordQuestLog(state, { id: "departed", mapsec: "MAPSEC_CELADON_CITY", location: 32 });
  assert.deepEqual(texts(state), [["Jogou muito no Rocket Game Corner de Celadon City."]]);
});

test("Quest Log: a visita ao Poké Mart vira uma compra e uma venda ao sair (RecordTransactionForQuestLog)", () => {
  const world = loadWorld();
  const state = at("MAP_VIRIDIAN_CITY_MART");
  questLogShop(world, state, "bought", "potion", 3, 900);
  questLogShop(world, state, "bought", "potion", 2, 600);
  questLogShop(world, state, "sold", "potion", 1, 150);
  assert.equal(questLogOf(state).scenes.length, 0);
  questLogLeaveShop(state);
  assert.deepEqual(texts(state), [["Foi ao Poké Mart de Viridian City e gastou ₽1.500 em itens, entre eles Potion.", "Ash foi ao Poké Mart de Viridian City e vendeu só uma unidade de Potion."]]);
});

test("Quest Log: só os itens da história (o Town Map só na casa do rival)", () => {
  const world = loadWorld();
  const state = at("MAP_VIRIDIAN_CITY_MART");
  questLogStoryItem(world, state, "ITEM_POTION");
  questLogStoryItem(world, state, "ITEM_TOWN_MAP");
  assert.equal(questLogOf(state).scenes.length, 0);
  questLogStoryItem(world, state, "ITEM_OAKS_PARCEL");
  assert.deepEqual(texts(state), [["Aqui em Viridian City, Ash conseguiu o item Oak's Parcel."]]);
});

test("Quest Log: nada é gravado na Trainer Tower nem na Union Room (InQuestLogDisabledLocation)", () => {
  for (const map of ["MAP_TRAINER_TOWER_1F", "MAP_UNION_ROOM"]) {
    const state = at(map);
    recordQuestLog(state, { id: "arrived", mapsec: "MAPSEC_TRAINER_TOWER" });
    assert.equal(questLogOf(state).scenes.length, 0);
  }
});

test("Quest Log: os scripts registram a chegada (setworldmapflag), o Centro e não pulam no goto_if_questlog", async () => {
  const h = host(at("MAP_PEWTER_CITY"));
  h.world.scripts.scripts.QuestLogTest_Arrive = [["setworldmapflag", "FLAG_WORLD_MAP_PEWTER_CITY"], ["special", "SetUsedPkmnCenterQuestLogEvent"], ["end"]];
  h.world.scripts.scripts.QuestLogTest_Playback = [["goto_if_questlog", "QuestLogTest_Skipped"], ["setvar", "VAR_RESULT", "1"], ["end"]];
  h.world.scripts.scripts.QuestLogTest_Skipped = [["setvar", "VAR_RESULT", "2"], ["end"]];
  await startScript(h, "QuestLogTest_Arrive", mapEntry);
  assert.deepEqual(texts(h.state), [["Chegou em Pewter City.", "Os Pokémon foram totalmente curados num Centro Pokémon."]]);
  // a segunda vez a flag já está ligada: não é chegada nova
  cutQuestLog(h.state);
  await startScript(h, "QuestLogTest_Arrive", mapEntry);
  assert.equal(questLogOf(h.state).scenes.length, 1);
  await startScript(h, "QuestLogTest_Playback", mapEntry);
  assert.equal(h.state.vars.VAR_RESULT, 1);
});

test("Quest Log: aparece no .jogar depois de 6 horas fora e só se tem cena", () => {
  const state = at("MAP_ROUTE1");
  noteQuestLogActivity(state, 0);
  assert.equal(questLogDue(state, QUEST_LOG_AWAY_MS * 2), false);
  recordQuestLog(state, { id: "arrived", mapsec: "MAPSEC_ROUTE_1" });
  assert.equal(questLogDue(state, QUEST_LOG_AWAY_MS - 1), false);
  assert.equal(questLogDue(state, QUEST_LOG_AWAY_MS), true);
  noteQuestLogActivity(state, QUEST_LOG_AWAY_MS);
  assert.equal(questLogDue(state, QUEST_LOG_AWAY_MS + 1), false);
});

test("Quest Log: os nomes de região (GetMapNameGeneric) e o fim (SavedGameAtLocation)", () => {
  assert.equal(mapsecName("MAPSEC_ROUTE_4_POKECENTER"), "Route 4");
  assert.equal(mapsecName("MAPSEC_POKEMON_TOWER"), "Pokémon Tower");
  assert.equal(mapsecName("MAPSEC_S_S_ANNE"), "S.S. Anne");
  assert.equal(savedGameText(loadWorld(), at("MAP_PEWTER_CITY_POKEMON_CENTER_1F"), "Ash"), "E Ash salvou o jogo neste lugar: Pewter City.");
  assert.equal(fillQuestLogText("Saiu {DE STR_VAR_2}.", { STR_VAR_2: "o Dojo de Luta" }, "Ash"), "Saiu do Dojo de Luta.");
});

test("Quest Log: TintPalette_GrayScale nas cores de 5 bits", () => {
  const image = { width: 2, height: 1, data: new Uint8Array([255, 0, 0, 255, 255, 255, 255, 255]) };
  grayscale(image);
  // vermelho puro: 31 * 76 >> 8 = 9 -> 9 << 3 | 9 >> 2 = 74; branco: (31 * 256) >> 8 = 31 -> 255
  assert.deepEqual([...image.data], [74, 74, 74, 255, 255, 255, 255, 255]);
});

const FONTS = path.join(paths.assets, "battle", "firered-leafgreen", "fonts", "latin_normal.png");

test("Quest Log: todo texto cabe nas 3 linhas da janela (WIN_DESCRIPTION, 240 px) com nomes compridos", { skip: !existsSync(FONTS) }, async () => {
  const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
  const long: QuestLogNames = { player: "Ueslei_Paim", rival: "Blue", species: () => "Crawdaunt", item: () => "Bike Voucher", badges: names.badges };
  const width = (line: string) => measureText(encodeText(line, fonts.charmap), fonts.faces, "normal");
  const events: QuestLogEvent[] = [
    { id: "trainer", trainer: "T", cls: "TRAINER_CLASS_LEADER", name: "Sabrina", opponent: 1, player: 1, mapsec: "MAPSEC_CINNABAR_ISLAND", hp: 1 },
    { id: "trainer", trainer: "T", cls: "TRAINER_CLASS_ELITE_FOUR", name: "Lorelei", opponent: 1, player: 1, mapsec: "MAPSEC_POKEMON_LEAGUE", hp: 1 },
    { id: "trainer", trainer: "T", cls: "TRAINER_CLASS_GENTLEMAN", name: "Thomas", opponent: 1, player: 1, mapsec: "MAPSEC_KANTO_VICTORY_ROAD", hp: 1 },
    { id: "trainer", trainer: "T", cls: "TRAINER_CLASS_CHAMPION", name: "Blue", opponent: 1, player: 1, mapsec: "MAPSEC_POKEMON_LEAGUE", hp: 1 },
    { id: "wild", defeated: 1, defeatedCount: 12, caught: 1, caughtCount: 3, mapsec: "MAPSEC_KANTO_SAFARI_ZONE" },
    { id: "wild", caught: 1, defeatedCount: 0, caughtCount: 12, mapsec: "MAPSEC_KANTO_SAFARI_ZONE" },
    ...Array.from({ length: 51 }, (_, location): QuestLogEvent => ({ id: "departed", mapsec: "MAPSEC_CINNABAR_ISLAND", location })),
    { id: "story-item", item: "x", mapsec: "MAPSEC_VERMILION_CITY" },
    ...(["flash", "cut", "fly", "strength", "surf", "rock-smash", "waterfall", "teleport", "dig", "sweet-scent"] as const).map((move): QuestLogEvent => ({ id: "field-move", species: 1, move, mapsec: "MAPSEC_CINNABAR_ISLAND" })),
    { id: "bought", item: "x", quantity: 20, money: 999999, multiple: true, mapsec: "MAPSEC_CINNABAR_ISLAND" },
    { id: "sold", item: "x", quantity: 20, money: 999999, multiple: false, mapsec: "MAPSEC_CINNABAR_ISLAND" },
    { id: "sold", item: "x", quantity: 20, money: 999999, multiple: true, mapsec: "MAPSEC_CINNABAR_ISLAND" },
  ];
  for (const event of events) {
    for (const line of questLogEventTexts(event, long)) {
      const lines: string[] = [];
      let current = "";
      for (const word of line.split(" ")) {
        const candidate = current ? current + " " + word : word;
        if (!current || width(candidate) <= 236) current = candidate;
        else {
          lines.push(current);
          current = word;
        }
      }
      lines.push(current);
      assert.ok(lines.length <= 3, line + " -> " + lines.length + " linhas");
    }
  }
});

test("Quest Log: o card do Continuar tem as cenas, o lugar onde salvou e o botão que segue para o jogo", async () => {
  const state = at("MAP_PEWTER_CITY");
  recordQuestLog(state, { id: "arrived", mapsec: "MAPSEC_PEWTER_CITY" });
  const container = { gameData: { species: (dex: number) => ({ displayName: SPECIES[dex] ?? "?" }), item: () => undefined }, logger: { warn: () => {} } };
  const session = { container, userId: "123", playerName: "Ash", state, host: { ...host(state), rivalName: "Blue" } } as unknown as Session;
  const payload = await questLogScreen(session, "🧭 A viagem parou.");
  const json = JSON.stringify(payload.components.map((component) => component.toJSON()));
  assert.match(json, /📜 Da última vez…/);
  assert.match(json, /📍 \*\*Pewter City\*\* · Chegou em Pewter City\./);
  assert.match(json, /E Ash salvou o jogo neste lugar: Pewter City\./);
  assert.match(json, /A viagem parou/);
  assert.match(json, /"custom_id":"jg:123:qlgo"/);
  assert.match(json, /"label":"Continuar"/);
  if (existsSync(FONTS)) assert.equal(payload.files.length, 1);
});
