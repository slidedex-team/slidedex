import assert from "node:assert/strict";
import { test } from "node:test";
import { arrive, destinations, mapEntry, settle } from "./engine.js";
import { answerScript, sceneObjects, startScript, type ScriptHost } from "./script.js";
import { newGame, type ScriptPause } from "./state.js";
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

/** A pausa de agora sem o estreitamento de tipo de um assert anterior. */
const pauseOf = (player: ScriptHost): ScriptPause | undefined => player.state.script?.pause;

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
  // EventScript_AskSaveGame: salvar antes de ligar o cabo
  assert.deepEqual(player.state.script?.pause, { kind: "yesno", multichoice: false, save: true });
  await answerScript(player, 1, mapEntry);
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
  await answerScript(player, 1, mapEntry);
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
    await answerScript(other, 1, mapEntry);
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

test("Union Room: a atendente leva para a sala, as vagas do GBA ficam vazias e a saída volta para o 2º andar", async () => {
  const player = host();
  player.state.flags.push("FLAG_SYS_POKEDEX_GET");
  player.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 2;
  await mapEntry.enterMap(player, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F", 6, 3, "up");
  await settle(player);
  player.state.frames = [];
  await startScript(player, "Common_EventScript_UnionRoomAttendant", mapEntry);
  const ask = player.state.script?.pause;
  assert.deepEqual(ask?.kind === "choice" && ask.options, ["Sim", "Não", "Informações"]);
  await answerScript(player, 0, mapEntry);
  assert.equal(pauseOf(player)?.kind, "yesno", "salvar antes de entrar");
  await answerScript(player, 1, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  await settle(player);
  assert.equal(player.state.map, "MAP_UNION_ROOM");
  assert.deepEqual([player.state.player.x, player.state.player.y], [7, 11]);
  assert.equal(player.state.dynamicWarp?.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F");
  assert.deepEqual(sceneObjects(world, player.state).map((object) => object.gfx), ["OBJ_EVENT_GFX_UNION_ROOM_RECEPTIONIST"]);
  const exit = destinations(player).find((destination) => destination.label === "Sair da Union Room");
  assert.ok(exit && !exit.soon);
  await arrive(player, exit.goals[0]!.arrival);
  await settle(player);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(player.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F");
  assert.equal(player.state.vars.VAR_CABLE_CLUB_STATE, 0);
  assert.deepEqual([player.state.player.x, player.state.player.y], [5, 2]);
});

test("Union Room: com um Pokémon só a atendente não deixa entrar", async () => {
  const alone = host(1);
  alone.state.flags.push("FLAG_SYS_POKEDEX_GET");
  alone.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 2;
  await mapEntry.enterMap(alone, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F", 6, 3, "up");
  await settle(alone);
  await startScript(alone, "Common_EventScript_UnionRoomAttendant", mapEntry);
  for (let i = 0; i < 6 && alone.state.script; i++) await answerScript(alone, 0, mapEntry);
  assert.equal(alone.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F");
});

test("Berry Crush: com o Powder Jar o Direct Corner vira sem fio e oferece o Berry Crush; sem Berry a atendente avisa", async () => {
  const player = host();
  player.state.flags.push("FLAG_GOT_POWDER_JAR");
  player.bagItems = async () => ({ "oran-berry": 1 });
  await atCounter(player);
  await startScript(player, "Common_EventScript_DirectCornerAttendant", mapEntry);
  const menu = player.state.script?.pause;
  assert.deepEqual(menu?.kind === "choice" && menu.options, ["Trade Center", "Colosseum", "Berry Crush", "Sair"]);
  await answerScript(player, 2, mapEntry);
  assert.equal(player.state.script?.pause?.kind, "yesno");
  await answerScript(player, 1, mapEntry);
  assert.deepEqual(pauseOf(player), { kind: "yesno", multichoice: false, save: true });
  await answerScript(player, 1, mapEntry);
  const role = pauseOf(player);
  assert.deepEqual(role?.kind === "choice" && role.options, ["Entrar no grupo", "Ser o líder", "Sair"]);
  await answerScript(player, 1, mapEntry);
  assert.deepEqual(player.state.script?.pause, { kind: "minigame", game: "berry-crush" });
  // B: LINKUP_FAILED volta para a escolha de líder, como no GBA
  await answerScript(player, 5, mapEntry);
  assert.equal(player.state.script?.pause?.kind, "choice");

  const broke = host();
  broke.state.flags.push("FLAG_GOT_POWDER_JAR");
  broke.bagItems = async () => ({ potion: 3 });
  await atCounter(broke);
  await startScript(broke, "Common_EventScript_DirectCornerAttendant", mapEntry);
  await answerScript(broke, 2, mapEntry);
  await answerScript(broke, 1, mapEntry);
  assert.match(texts(broke), /pelo menos uma Berry/);
});

test("Joyful Game Corner: o pai da Lostelle leva ao Pokémon Jump com um Pokémon que pula e ao Dodrio Berry Picking com um Dodrio", async () => {
  const player = host();
  player.speciesDex = (constant) => ({ SPECIES_PIKACHU: 25, SPECIES_DODRIO: 85 })[constant];
  player.state.vars.VAR_MAP_SCENE_TWO_ISLAND_JOYFUL_GAME_CORNER = 4;
  await mapEntry.enterMap(player, "MAP_TWO_ISLAND_JOYFUL_GAME_CORNER", 5, 7, "up");
  await settle(player);
  await startScript(player, "TwoIsland_JoyfulGameCorner_EventScript_LostellesDaddy", mapEntry);
  const games = player.state.script?.pause;
  assert.deepEqual(games?.kind === "choice" && games.options, ["Pokémon Jump", "Dodrio Berry Picking", "Sair"]);
  await answerScript(player, 0, mapEntry);
  // EventScript_AskSaveGame antes de escolher líder
  await answerScript(player, 1, mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.deepEqual(player.state.script?.pause, { kind: "minigame", game: "pokemon-jump" });

  const noDodrio = host();
  noDodrio.speciesDex = (constant) => ({ SPECIES_PIKACHU: 25, SPECIES_DODRIO: 85 })[constant];
  noDodrio.state.vars.VAR_MAP_SCENE_TWO_ISLAND_JOYFUL_GAME_CORNER = 4;
  await mapEntry.enterMap(noDodrio, "MAP_TWO_ISLAND_JOYFUL_GAME_CORNER", 5, 7, "up");
  await settle(noDodrio);
  await startScript(noDodrio, "TwoIsland_JoyfulGameCorner_EventScript_LostellesDaddy", mapEntry);
  await answerScript(noDodrio, 1, mapEntry);
  assert.notEqual(noDodrio.state.script?.pause?.kind, "minigame", "só Pikachu na equipe");
});

test("Berry Powder: o homem de Cerulean dá o Powder Jar e troca o pó por itens, mostrando a janela do pó", async () => {
  const player = host();
  const given: string[] = [];
  player.addItem = async (constant) => {
    given.push(constant);
    return true;
  };
  player.state.flags.push("FLAG_SYS_GOT_BERRY_POUCH");
  await mapEntry.enterMap(player, "MAP_CERULEAN_CITY_HOUSE5", 3, 5, "up");
  await settle(player);
  await startScript(player, "CeruleanCity_House5_EventScript_BerryPowderMan", mapEntry);
  await answerScript(player, 1, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.deepEqual(given, ["ITEM_POWDER_JAR"]);
  assert.ok(player.state.flags.includes("FLAG_GOT_POWDER_JAR"));

  player.state.vars.SLIDEDEX_BERRY_POWDER = 120;
  player.state.frames = [];
  await startScript(player, "CeruleanCity_House5_EventScript_BerryPowderMan", mapEntry);
  assert.equal(player.state.session.boxes?.powder, 120);
  const list = pauseOf(player);
  assert.equal(list?.kind === "choice" && list.options[3], "Revival Herb 300");
  await answerScript(player, 3, mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.match(texts(player), /Berry Powder suficiente/);
  assert.equal(player.state.vars.SLIDEDEX_BERRY_POWDER, 120);
  await answerScript(player, 1, mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.equal(player.state.vars.SLIDEDEX_BERRY_POWDER, 40, "Energy Root custa 80");
  assert.equal(given.at(-1), "ITEM_ENERGY_ROOT");
  assert.equal(player.state.session.boxes?.powder, 40, "PrintPlayerBerryPowderAmount");
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(player.state.session.boxes?.powder, undefined);
});

test("recordes: o quadro do Berry Crush e os do Joyful Game Corner mostram o que ficou salvo", async () => {
  const player = host();
  player.state.minigames = { berryCrush: [0x0c80, 0, 0, 0], pokemonJump: { jumpsInRow: 42, bestScore: 5300, excellentsInRow: 0 }, dodrio: { berriesPicked: 31, bestScore: 1200, berriesPickedInRow: 9 } };
  await mapEntry.enterMap(player, "MAP_CERULEAN_CITY_HOUSE5", 3, 5, "up");
  await settle(player);
  player.state.frames = [];
  await startScript(player, "CeruleanCity_House5_EventScript_BerryCrushRankings", mapEntry);
  assert.match(texts(player), /2 jogadores: 12\.50 vezes\/s/);
  player.state.frames = [];
  await startScript(player, "TwoIsland_JoyfulGameCorner_EventScript_ShowPokemonJumpRecords", mapEntry);
  assert.match(texts(player), /Pulos seguidos: 42/);
  assert.match(texts(player), /5300/);
  player.state.frames = [];
  await startScript(player, "TwoIsland_JoyfulGameCorner_EventScript_ShowDodrioBerryPickingRecords", mapEntry);
  assert.match(texts(player), /Berries seguidas: 9/);
});
