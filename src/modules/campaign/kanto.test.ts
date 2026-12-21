import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, mapEntry, reachable, safariOutOfBallsMidBattle, settle, walk, whiteOut } from "./engine.js";
import { fieldActions, flyTo, useFieldAction } from "./field.js";
import { answerScript, biking, continueScript, DEFAULT_PROFILE, formatText, snapshot, startScript, submitEasyChat, type ScriptHost } from "./script.js";
import { newGame, upgradeState } from "./state.js";
import { cellCollision, liveCell, loadWorld, MAP_LABELS } from "./world.js";

const never: Rng = { next32: () => 0xffffffff - 1 } as Rng;
const world = loadWorld();
const pauseOf = (player: ScriptHost) => player.state.script?.pause;

function host(): ScriptHost {
  return {
    world,
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant,
    speciesDex: (constant) => ({ SPECIES_SNORLAX: 143, SPECIES_MAROWAK: 105 })[constant],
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
  const elevator = pauseOf(player);
  assert.equal(elevator?.kind, "choice");
  assert.equal(elevator?.kind === "choice" && elevator.cursor, 4, "multichoicedefault: o cursor começa no 1º andar");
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

test("fichas do Coin Case: checkcoins, addcoins completa até 9.999 (cheio, falha) e removecoins sem ficar negativo", async () => {
  const player = host();
  const run = async (lines: string[][]) => {
    const label = "Test_EventScript_Coins";
    (world.scripts.scripts as Record<string, string[][]>)[label] = [...lines, ["end"]];
    await startScript(player, label, mapEntry);
  };
  await run([["addcoins", "9990"], ["checkcoins", "VAR_0x8004"]]);
  assert.equal(player.state.vars.VAR_0x8004, 9990);
  assert.equal(player.state.vars.VAR_RESULT, 0);
  // AddCoins (coins.c): passando de 9.999 o Coin Case enche e conta como sucesso; só falha se já estava cheio
  await run([["addcoins", "50"]]);
  assert.equal(player.state.vars.VAR_RESULT, 0);
  assert.equal(player.state.vars.SLIDEDEX_COINS, 9999);
  await run([["addcoins", "1"]]);
  assert.equal(player.state.vars.VAR_RESULT, 1, "cheio");
  assert.equal(player.state.vars.SLIDEDEX_COINS, 9999);
  await run([["removecoins", "10000"]]);
  assert.equal(player.state.vars.VAR_RESULT, 1);
  await run([["removecoins", "999"], ["checkcoins", "VAR_0x8005"]]);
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

const texts = (player: ScriptHost) => {
  const all = player.state.frames.map((frame) => frame.text).join("\n");
  player.state.frames = [];
  return all;
};

test("Snorlax da Route 12: sem a Poké Flute só dorme; com ela acorda, luta e volta para as montanhas se o jogador fugir", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_ROUTE12", 14, 70, "up");
  texts(player);
  await startScript(player, "Route12_EventScript_Snorlax", mapEntry);
  assert.equal(player.state.script, undefined);
  assert.ok(texts(player).includes(world.texts.Route12_Text_MonSprawledOutInSlumber!.slice(0, 12)));
  player.state.flags.push("FLAG_GOT_POKE_FLUTE");
  await startScript(player, "Route12_EventScript_Snorlax", mapEntry);
  assert.equal(pauseOf(player)?.kind, "yesno");
  await answerScript(player, 1, mapEntry);
  const pause = pauseOf(player);
  assert.equal(pause?.kind, "wild");
  assert.equal(pause?.kind === "wild" && pause.level, 30);
  assert.ok(player.state.flags.includes("FLAG_HIDE_ROUTE_12_SNORLAX"));
  assert.ok(player.state.flags.includes("FLAG_WOKE_UP_ROUTE_12_SNORLAX"));
  texts(player);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 4;
  await continueScript(player, mapEntry);
  assert.ok(texts(player).includes(world.texts.Text_SnorlaxReturnedToMountains!.slice(0, 12)));
});

test("Marowak da Pokémon Tower 6F: fugindo, o jogador é empurrado escada acima; vencendo, o espírito descansa", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_POKEMON_TOWER_6F", 10, 16, "up");
  await startScript(player, "PokemonTower_6F_EventScript_MarowakGhost", mapEntry);
  const pause = pauseOf(player);
  assert.deepEqual(pause?.kind === "wild" && [pause.level, pause.marowak], [30, true]);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 4;
  await continueScript(player, mapEntry);
  assert.equal(player.state.player.y, 15, "ForcePlayerUp");
  assert.notEqual(player.state.vars.VAR_MAP_SCENE_POKEMON_TOWER_6F, 1);
  await startScript(player, "PokemonTower_6F_EventScript_MarowakGhost", mapEntry);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  texts(player);
  await continueScript(player, mapEntry);
  assert.equal(player.state.vars.VAR_MAP_SCENE_POKEMON_TOWER_6F, 1);
  assert.ok(texts(player).includes(world.texts.PokemonTower_6F_Text_MothersSpiritWasCalmed!.slice(0, 12)));
});

test("Cycling Road: sem a Bicycle o guarda da portaria barra; com ela a Route 16 vira Cycling Road (FLAG_SYS_ON_CYCLING_ROAD)", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_ROUTE16_NORTH_ENTRANCE_1F", 10, 12, "left");
  texts(player);
  await go(player, (key) => key === "w:MAP_ROUTE16#3");
  assert.equal(player.state.map, "MAP_ROUTE16_NORTH_ENTRANCE_1F", "barrado na portaria");
  assert.ok(texts(player).includes(world.texts.Route16_NorthEntrance_1F_Text_ExcuseMeWaitUp!.slice(0, 12)));
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(player.state.player.x > 6, "volta para o lado leste");

  const rider = host();
  rider.state.flags.push("FLAG_GOT_BICYCLE");
  await mapEntry.enterMap(rider, "MAP_ROUTE16_NORTH_ENTRANCE_1F", 10, 12, "left");
  await go(rider, (key) => key === "w:MAP_ROUTE16#3");
  assert.equal(rider.state.map, "MAP_ROUTE16");
  assert.equal(rider.state.vars.VAR_MAP_SCENE_ROUTE16, 1);
  assert.ok(rider.state.flags.includes("FLAG_SYS_ON_CYCLING_ROAD"));
  assert.equal(snapshot(rider, "").avatar, "bike", "ForcePlayerOntoBike: chega montado");
});

test("Museu de Pewter: OpenMuseumFossilPic mostra o desenho do fóssil e CloseMuseumFossilPic fecha", async () => {
  for (const [label, species, fossil] of [["PewterCity_Museum_1F_EventScript_KabutopsFossil", 141, "kabutops"], ["PewterCity_Museum_1F_EventScript_AerodactylFossil", 142, "aerodactyl"]] as const) {
    const player = host();
    player.speciesDex = (constant) => ({ SPECIES_KABUTOPS: 141, SPECIES_AERODACTYL: 142 })[constant];
    await mapEntry.enterMap(player, "MAP_PEWTER_CITY_MUSEUM_1F", 4, 6, "up");
    await settle(player);
    player.state.frames = [];
    await startScript(player, label, mapEntry);
    assert.deepEqual(player.state.frames.at(-1)?.monPic, { species, x: 10, y: 3, fossil });
    while (player.state.script) await answerScript(player, 0, mapEntry);
    assert.equal(player.state.session.monPic, undefined);
  }
});

test("perfil do Easy Chat: a moça do Centro Pokémon de Pewter pede o perfil, ele fica salvo e ela comenta", async () => {
  const talk = async (player: ScriptHost) => {
    await startScript(player, "MysteryEventClub_EventScript_Woman", mapEntry);
    for (let guard = 0; guard < 10 && player.state.script && pauseOf(player)?.kind !== "easychat"; guard++) await answerScript(player, 0, mapEntry);
  };
  const player = host();
  await mapEntry.enterMap(player, "MAP_PEWTER_CITY_POKEMON_CENTER_1F", 13, 4, "up");
  await settle(player);
  texts(player);
  await talk(player);
  assert.equal(pauseOf(player)?.kind, "easychat");
  texts(player);
  submitEasyChat(player.state, ["  treinador ", "de", "PEDRA", "forte demais aqui"]);
  assert.deepEqual(player.state.profile, ["treinador", "de", "PEDRA", "forte demais"]);
  assert.equal(player.state.vars.VAR_RESULT, 1, "HasECMessageChanged");
  await continueScript(player, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  const said = texts(player);
  assert.ok(said.includes("treinador de") && said.includes("PEDRA forte demais"), said);
  assert.ok(said.includes(world.texts.Text_ProfileSaysSomethingAboutYou!.slice(0, 6)), said);
  assert.ok(player.state.flags.includes("FLAG_SYS_SET_TRAINER_CARD_PROFILE"));
  assert.equal(player.state.vars.VAR_TEMP_1, 1, "só fala de novo depois de sair do mapa");

  const mystery = host();
  await mapEntry.enterMap(mystery, "MAP_PEWTER_CITY_POKEMON_CENTER_1F", 13, 4, "up");
  await settle(mystery);
  await talk(mystery);
  submitEasyChat(mystery.state, ["mystery", "event", "is", "exciting"]);
  assert.equal(mystery.state.vars.VAR_0x8004, 0, "sECPhrase_MysteryEventIsExciting");
  await continueScript(mystery, mapEntry);
  while (mystery.state.script) await answerScript(mystery, 0, mapEntry);
  assert.ok(texts(mystery).includes(world.texts.Text_HeardThatBefore!.slice(0, 6)));

  const quitter = host();
  await mapEntry.enterMap(quitter, "MAP_PEWTER_CITY_POKEMON_CENTER_1F", 13, 4, "up");
  await settle(quitter);
  await talk(quitter);
  texts(quitter);
  submitEasyChat(quitter.state, undefined);
  assert.equal(quitter.state.vars.VAR_RESULT, 0);
  assert.equal(quitter.state.profile, undefined);
  assert.deepEqual(DEFAULT_PROFILE.length, 4);
  await continueScript(quitter, mapEntry);
  while (quitter.state.script) await answerScript(quitter, 0, mapEntry);
  assert.ok(texts(quitter).includes(world.texts.Text_DecidedNotTo!.slice(0, 6)));
});

test("Cycling Road: ForcePlayerOntoBike deixa o jogador de bicicleta nas Routes 16, 17 e 18 e só nelas", () => {
  const rider = host();
  rider.state.flags.push("FLAG_SYS_ON_CYCLING_ROAD");
  for (const id of ["MAP_ROUTE16", "MAP_ROUTE17", "MAP_ROUTE18"]) assert.equal(biking(world.maps[id]!, rider.state), true, id);
  assert.equal(biking(world.maps.MAP_ROUTE1!, rider.state), false, "fora da Cycling Road só com a Bicycle");
  rider.state.surfing = true;
  assert.equal(biking(world.maps.MAP_ROUTE17!, rider.state), false, "surfando não pedala");
});

test("Cycling Road: Fly, Teleport, Dig, Escape Rope e desmaio tiram o jogador dela (Overworld_ResetStateAfter*: FLAG_SYS_ON_CYCLING_ROAD e VAR_MAP_SCENE_ROUTE16)", async () => {
  const onCyclingRoad = async (map = "MAP_ROUTE17", x = 10, y = 30) => {
    const rider = host();
    rider.abilities = { moves: { fly: "Pidgeot", teleport: "Abra", dig: "Sandslash" }, rods: [], items: ["escape-rope"] };
    rider.state.flags.push("FLAG_GOT_BICYCLE", "FLAG_WORLD_MAP_CELADON_CITY");
    rider.state.respawn = "HEAL_LOCATION_CELADON_CITY";
    rider.state.vars.VAR_MAP_SCENE_ROUTE16 = 1;
    await mapEntry.enterMap(rider, map, x, y, "down");
    // a Route 17 não tem script de mapa: a flag vem da Route16_OnTransition ou da Route18_OnTransition
    rider.state.flags.push("FLAG_SYS_ON_CYCLING_ROAD");
    return rider;
  };
  const left = (rider: ScriptHost, how: string) => {
    assert.ok(!rider.state.flags.includes("FLAG_SYS_ON_CYCLING_ROAD"), how + ": FLAG_SYS_ON_CYCLING_ROAD");
    assert.equal(Number(rider.state.vars.VAR_MAP_SCENE_ROUTE16 ?? 0), 0, how + ": VAR_MAP_SCENE_ROUTE16");
  };
  // Overworld_ResetStateAfterFly (overworld.c), chamado pelo field_effect.c ao pousar
  const flier = await onCyclingRoad();
  assert.equal(await flyTo(flier, "HEAL_LOCATION_CELADON_CITY"), undefined);
  assert.equal(flier.state.map, "MAP_CELADON_CITY");
  left(flier, "Fly");
  // voltando a pé pela divisa, a Route16_OnTransition não liga a Cycling Road de novo
  await mapEntry.enterMap(flier, "MAP_ROUTE16", 47, 13, "left", true);
  left(flier, "Route 16 pela divisa depois do Fly");
  // Overworld_ResetStateAfterTeleport (fldeff_teleport.c)
  const teleporter = await onCyclingRoad();
  await useFieldAction(teleporter, "f:teleport", never);
  assert.equal(teleporter.state.map, "MAP_CELADON_CITY");
  left(teleporter, "Teleport");
  // Overworld_ResetStateAfterDigEscRope (fldeff_dig.c e item_use.c)
  for (const key of ["f:dig", "f:escape-rope"]) {
    const digger = await onCyclingRoad("MAP_ROCK_TUNNEL_1F", 17, 3);
    digger.state.escapeWarp = { map: "MAP_ROUTE10", x: 8, y: 20 };
    assert.ok(fieldActions(digger).some((action) => action.key === key), key);
    await useFieldAction(digger, key, never);
    assert.equal(digger.state.map, "MAP_ROUTE10");
    left(digger, key);
  }
  // Overworld_ResetStateAfterWhitingOut
  const loser = await onCyclingRoad();
  await whiteOut(loser);
  left(loser, "desmaio");
});

test("Safari Zone: desmaiar lá dentro (o veneno fora da batalha) encerra o modo Safari (Overworld_ResetStateAfterWhitingOut: FLAG_SYS_SAFARI_MODE)", async () => {
  const hiker = host();
  hiker.state.respawn = "HEAL_LOCATION_FUCHSIA_CITY";
  await mapEntry.enterMap(hiker, "MAP_SAFARI_ZONE_CENTER", 26, 30, "up");
  hiker.state.flags.push("FLAG_SYS_SAFARI_MODE");
  hiker.state.vars.SLIDEDEX_SAFARI_BALLS = 12;
  hiker.state.vars.SLIDEDEX_SAFARI_STEPS = 300;
  hiker.state.vars.VAR_MAP_SCENE_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE = 1;
  await whiteOut(hiker);
  assert.notEqual(hiker.state.map, "MAP_SAFARI_ZONE_CENTER");
  assert.ok(!hiker.state.flags.includes("FLAG_SYS_SAFARI_MODE"));
  assert.equal(hiker.state.vars.SLIDEDEX_SAFARI_BALLS, undefined);
  assert.equal(hiker.state.vars.SLIDEDEX_SAFARI_STEPS, undefined);
  assert.equal(Number(hiker.state.vars.VAR_MAP_SCENE_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE), 0);
});

/** Um jogador com mochila e dinheiro de verdade (additem, removeitem, checkitem, checkmoney e removemoney mexem neles). */
function shopper(money: number) {
  const player = host();
  const bag: Record<string, number> = {};
  const wallet = { money };
  player.money = async () => wallet.money;
  player.spendMoney = async (amount) => {
    if (wallet.money < amount) return false;
    wallet.money -= amount;
    return true;
  };
  player.addItem = async (item, quantity) => {
    bag[item] = (bag[item] ?? 0) + quantity;
    return true;
  };
  player.removeItem = async (item, quantity) => {
    if ((bag[item] ?? 0) < quantity) return false;
    bag[item]! -= quantity;
    return true;
  };
  player.hasItem = async (item, quantity) => (bag[item] ?? 0) >= quantity;
  return { player, bag, wallet };
}

test("terraço da Celadon Dept. Store: a máquina vende a bebida escolhida (additem VAR_TEMP_0) e a garotinha troca a Fresh Water pela TM16 (additem VAR_0x8009)", async () => {
  const { player, bag, wallet } = shopper(1000);
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_DEPARTMENT_STORE_ROOF", 11, 4, "up");
  texts(player);
  await startScript(player, "CeladonCity_DepartmentStore_Roof_EventScript_VendingMachine", mapEntry);
  assert.equal(pauseOf(player)?.kind, "choice");
  await answerScript(player, 0, mapEntry);
  assert.equal(wallet.money, 800, "Fresh Water: ₽200");
  assert.equal(bag.ITEM_FRESH_WATER, 1, "a lata vai para a mochila");
  assert.ok(texts(player).includes("Caiu uma lata de ITEM_FRESH_WATER!"));
  // ChooseNewDrink: a máquina pergunta de novo; Sair (o 4º) fecha
  assert.equal(pauseOf(player)?.kind, "choice");
  await answerScript(player, 3, mapEntry);
  assert.equal(player.state.script, undefined);

  await mapEntry.enterMap(player, "MAP_CELADON_CITY_DEPARTMENT_STORE_ROOF", 5, 5, "up");
  await go(player, (key) => key === "o:obj2");
  assert.equal(pauseOf(player)?.kind, "yesno", "ImThirstyGiveHerDrink");
  await answerScript(player, 1, mapEntry);
  assert.equal(pauseOf(player)?.kind, "choice", "MULTICHOICE_THIRSTY_GIRL_FRESH_WATER");
  await answerScript(player, 0, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(bag.ITEM_FRESH_WATER, 0, "removeitem VAR_0x8008");
  assert.equal(bag.ITEM_TM16, 1, "additem VAR_0x8009");
  assert.ok(player.state.flags.includes("FLAG_GOT_TM16_FROM_THIRSTY_GIRL"));
});

test("Pokémon Mansion: a estátua (só olhando para cima) troca as barreiras de todos os andares e o estado fica salvo em FLAG_POKEMON_MANSION_SWITCH_STATE", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_POKEMON_MANSION_1F", 5, 7, "up");
  const blocked = (map: string, x: number, y: number) => cellCollision(liveCell(world.maps[map]!, player.state.session.tiles, x, y)!) !== 0;
  assert.deepEqual([blocked("MAP_POKEMON_MANSION_1F", 22, 10), blocked("MAP_POKEMON_MANSION_1F", 31, 18)], [true, false]);
  const statue = route(player, (key) => key === "b:0");
  assert.deepEqual(statue.destination.goals.map((goal) => goal.facing), ["up"], "BG_EVENT_PLAYER_FACING_NORTH");
  texts(player);
  await go(player, (key) => key === "b:0");
  assert.equal(pauseOf(player)?.kind, "yesno");
  await answerScript(player, 0, mapEntry);
  assert.ok(texts(player).includes(world.texts.PokemonMansion_Text_NotQuiteYet!.slice(0, 6)));
  assert.ok(!player.state.flags.includes("FLAG_POKEMON_MANSION_SWITCH_STATE"), "Não: nada muda");
  await go(player, (key) => key === "b:0");
  await answerScript(player, 1, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(player.state.flags.includes("FLAG_POKEMON_MANSION_SWITCH_STATE"));
  assert.deepEqual([blocked("MAP_POKEMON_MANSION_1F", 22, 10), blocked("MAP_POKEMON_MANSION_1F", 31, 18)], [false, true], "PokemonMansion_EventScript_PressSwitch_1F");
  assert.equal(player.state.session.tiles?.["5,4"]?.metatile, "METATILE_PokemonMansion_Statue_RedEyes");
  // PokemonMansion_B1F_OnLoad: o outro andar já entra com as barreiras trocadas
  await mapEntry.enterMap(player, "MAP_POKEMON_MANSION_B1F", 24, 30, "up");
  assert.deepEqual([blocked("MAP_POKEMON_MANSION_B1F", 20, 22), blocked("MAP_POKEMON_MANSION_B1F", 33, 20)], [false, true]);
  await startScript(player, "PokemonMansion_B1F_EventScript_Statue", mapEntry);
  await answerScript(player, 1, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(!player.state.flags.includes("FLAG_POKEMON_MANSION_SWITCH_STATE"), "PokemonMansion_EventScript_ResetSwitch");
  assert.deepEqual([blocked("MAP_POKEMON_MANSION_B1F", 20, 22), blocked("MAP_POKEMON_MANSION_B1F", 33, 20)], [true, false]);
  await mapEntry.enterMap(player, "MAP_POKEMON_MANSION_1F", 5, 7, "up");
  assert.deepEqual([blocked("MAP_POKEMON_MANSION_1F", 22, 10), blocked("MAP_POKEMON_MANSION_1F", 31, 18)], [true, false]);
});

test("Cinnabar Gym: trancado até pegar a Secret Key da Pokémon Mansion; o quiz certo abre a porta, o errado chama o treinador e vencer também abre", async () => {
  const player = host();
  player.state.flags = player.state.flags.filter((flag) => flag !== "FLAG_HIDE_POKEMON_MANSION_B1F_SECRET_KEY");
  await mapEntry.enterMap(player, "MAP_CINNABAR_ISLAND", 20, 8, "up");
  texts(player);
  await go(player, (key) => key === "w:MAP_CINNABAR_ISLAND_GYM#1");
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(player.state.map, "MAP_CINNABAR_ISLAND", "CinnabarIsland_EventScript_GymDoorLocked");
  assert.deepEqual([player.state.player.x, player.state.player.y], [20, 6], "ForcePlayerFromDoor");
  assert.ok(texts(player).includes(world.texts.CinnabarIsland_Text_DoorIsLocked!.slice(0, 6)));
  // a Secret Key do porão da Mansion (finditem esconde a bola com FLAG_HIDE_POKEMON_MANSION_B1F_SECRET_KEY)
  await mapEntry.enterMap(player, "MAP_POKEMON_MANSION_B1F", 5, 8, "up");
  const key = world.maps.MAP_POKEMON_MANSION_B1F!.objects.find((object) => object.script === "PokemonMansion_B1F_EventScript_ItemSecretKey")!;
  await go(player, (destination) => destination === "o:" + key.id);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(player.state.flags.includes("FLAG_HIDE_POKEMON_MANSION_B1F_SECRET_KEY"));
  // CinnabarIsland_EventScript_CheckUnlockGym: VAR_TEMP_1 = 1 e o gatilho da porta para de valer
  await mapEntry.enterMap(player, "MAP_CINNABAR_ISLAND", 20, 8, "up");
  await go(player, (key) => key === "w:MAP_CINNABAR_ISLAND_GYM#1");
  assert.equal(player.state.map, "MAP_CINNABAR_ISLAND_GYM");

  const door1 = () => player.state.session.tiles?.["26,8"]?.metatile;
  await go(player, (key) => key === "b:2");
  assert.equal(pauseOf(player)?.kind, "yesno", "CinnabarIsland_Gym_Text_QuizQuestion1");
  await answerScript(player, 1, mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.ok(player.state.flags.includes("FLAG_CINNABAR_GYM_QUIZ_1"), "Caterpie evolui para Metapod: sim");
  assert.ok(door1(), "CinnabarIsland_Gym_EventScript_OpenDoor1");
  await mapEntry.enterMap(player, "MAP_CINNABAR_ISLAND_GYM", 25, 22, "up");
  assert.ok(door1(), "CinnabarIsland_Gym_OnLoad abre de novo as portas do quiz já respondido");

  const wrong = host();
  await mapEntry.enterMap(wrong, "MAP_CINNABAR_ISLAND_GYM", 25, 22, "up");
  await go(wrong, (key) => key === "b:2");
  await answerScript(wrong, 0, mapEntry);
  const battle = pauseOf(wrong);
  assert.equal(battle?.kind === "battle" && battle.trainer, "TRAINER_BURGLAR_QUINN", "resposta errada: o Quinn vem lutar");
  assert.deepEqual(wrong.state.session.objects.LOCALID_QUINN, { x: 23, y: 11, facing: "left" }, "CinnabarIsland_Gym_Movement_QuinnApproachLeft");
  wrong.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await continueScript(wrong, mapEntry);
  while (wrong.state.script) await answerScript(wrong, 0, mapEntry);
  assert.ok(wrong.state.flags.includes("FLAG_CINNABAR_GYM_QUIZ_1"), "vencendo o Quinn a porta abre");
});

test("portarias de Saffron: sem o Tea o guarda empurra de volta; com ele (FLAG_GOT_TEA) fica com o Tea e libera as 4 portarias", async () => {
  const gates = [
    ["MAP_ROUTE5_SOUTH_ENTRANCE", 4, 2, "down", "w:MAP_SAFFRON_CITY#9", [4, 4]],
    ["MAP_ROUTE6_NORTH_ENTRANCE", 4, 8, "up", "w:MAP_SAFFRON_CITY#11", [4, 6]],
    ["MAP_ROUTE7_EAST_ENTRANCE", 2, 5, "right", "w:MAP_SAFFRON_CITY#8", [5, 5]],
    ["MAP_ROUTE8_WEST_ENTRANCE", 10, 5, "left", "w:MAP_SAFFRON_CITY#10", [7, 5]],
  ] as const;
  for (const [map, x, y, facing, exit, pushed] of gates) {
    const { player, bag } = shopper(0);
    bag.ITEM_TEA = 1;
    // as bebidas da máquina não servem: só o Tea da senhora da Celadon Mansion (os GiveSodaPop/GiveLemonade da Route 8 não são usados)
    bag.ITEM_SODA_POP = 1;
    await mapEntry.enterMap(player, map, x, y, facing);
    texts(player);
    await go(player, (key) => key === exit);
    while (player.state.script) await answerScript(player, 0, mapEntry);
    assert.equal(player.state.map, map, map + ": barrado");
    assert.deepEqual([player.state.player.x, player.state.player.y], pushed, map + ": BlockPlayerEntry");
    assert.ok(texts(player).includes("Estou de guarda."), map);
    assert.deepEqual([bag.ITEM_TEA, bag.ITEM_SODA_POP], [1, 1]);
    player.state.flags.push("FLAG_GOT_TEA");
    await go(player, (key) => key === exit);
    while (player.state.script) await answerScript(player, 0, mapEntry);
    assert.equal(bag.ITEM_TEA, 0, map + ": removeitem ITEM_TEA");
    assert.equal(player.state.vars.VAR_MAP_SCENE_ROUTE5_ROUTE6_ROUTE7_ROUTE8_GATES, 1, map);
    assert.ok(texts(player).includes("Vou dividir este Tea com os outros"), map);
    await go(player, (key) => key === exit);
    assert.equal(player.state.map, "MAP_SAFFRON_CITY", map + ": passou");
    // VAR_MAP_SCENE_ROUTE5_ROUTE6_ROUTE7_ROUTE8_GATES vale para as 4 portarias
    for (const [other, ox, oy, ofacing, oexit] of gates) {
      await mapEntry.enterMap(player, other, ox, oy, ofacing);
      await go(player, (key) => key === oexit);
      assert.equal(player.state.map, "MAP_SAFFRON_CITY", map + " -> " + other);
    }
  }
});

async function untilIdle(player: ScriptHost, answer = 1) {
  for (let guard = 0; guard < 20 && player.state.script; guard++) await answerScript(player, pauseOf(player)?.kind === "yesno" ? answer : 0, mapEntry);
}

test("Safari Zone: paga ₽500, ganha 30 Safari Balls e 600 passos; no último passo o tempo acaba e volta para a portaria", async () => {
  const player = host();
  let paid = 0;
  player.spendMoney = async (amount) => {
    paid += amount;
    return true;
  };
  await mapEntry.enterMap(player, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE", 4, 4, "up");
  await startScript(player, "FuchsiaCity_SafariZone_Entrance_EventScript_EntryTriggerMid", mapEntry);
  await untilIdle(player);
  assert.equal(paid, 500);
  assert.equal(player.state.map, "MAP_SAFARI_ZONE_CENTER");
  assert.deepEqual([player.state.player.x, player.state.player.y], [26, 30]);
  assert.ok(player.state.flags.includes("FLAG_SYS_SAFARI_MODE"));
  assert.equal(player.state.vars.SLIDEDEX_SAFARI_BALLS, 30);
  assert.equal(player.state.vars.SLIDEDEX_SAFARI_STEPS, 600);
  assert.ok(fieldActions(player).some((action) => action.key === "f:safari-retire"));
  assert.ok(!fieldActions(player).some((action) => action.key === "f:fly" || action.key === "f:teleport"));

  player.state.vars.SLIDEDEX_SAFARI_STEPS = 1;
  const route = reachable(player).find((entry) => entry.steps > 1)!;
  const walked = walk(player, route, never);
  assert.deepEqual(walked.arrival, { kind: "script", label: "SafariZone_EventScript_TimesUp" });
  texts(player);
  await arrive(player, walked.arrival);
  assert.ok(texts(player).includes(world.texts.SafariZone_Text_TimesUp!.slice(0, 12)));
  await untilIdle(player);
  assert.equal(player.state.map, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE");
  assert.ok(!player.state.flags.includes("FLAG_SYS_SAFARI_MODE"), "ExitSafariMode");
  assert.equal(player.state.vars.SLIDEDEX_SAFARI_BALLS, undefined);
});

test("Safari Zone: desistir pelo menu, e acabar as Safari Balls no meio da batalha ou capturando com a última", async () => {
  const enter = async () => {
    const player = host();
    await mapEntry.enterMap(player, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE", 4, 4, "up");
    await startScript(player, "FuchsiaCity_SafariZone_Entrance_EventScript_EntryTriggerMid", mapEntry);
    await untilIdle(player);
    return player;
  };
  const retire = await enter();
  await useFieldAction(retire, "f:safari-retire", never);
  assert.equal(pauseOf(retire)?.kind, "yesno");
  await untilIdle(retire);
  assert.equal(retire.state.map, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE");
  assert.ok(!retire.state.flags.includes("FLAG_SYS_SAFARI_MODE"));

  const missed = await enter();
  missed.state.vars.SLIDEDEX_SAFARI_BALLS = 0;
  await safariOutOfBallsMidBattle(missed);
  await untilIdle(missed);
  assert.equal(missed.state.map, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE");
  assert.ok(!missed.state.flags.includes("FLAG_SYS_SAFARI_MODE"));
  assert.equal(missed.state.vars.VAR_MAP_SCENE_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE, 0);

  const last = await enter();
  last.state.vars.SLIDEDEX_SAFARI_BALLS = 0;
  texts(last);
  await settle(last);
  assert.ok(texts(last).includes(world.texts.SafariZone_Text_OutOfBalls!.slice(0, 12)));
  await untilIdle(last);
  assert.equal(last.state.map, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE");
  assert.ok(!last.state.flags.includes("FLAG_SYS_SAFARI_MODE"));
});


function gameCorner(coins: number, money = 3000) {
  const player = host();
  const items: string[] = [];
  const mons: [number, number][] = [];
  let wallet = money;
  player.addItem = async (item) => (items.push(item), true);
  player.money = async () => wallet;
  player.spendMoney = async (amount) => ((wallet -= amount), true);
  player.giveMon = async (dex, level) => (mons.push([dex, level]), 7);
  player.speciesDex = (constant) => ({ SPECIES_ABRA: 63, SPECIES_CLEFAIRY: 35, SPECIES_DRATINI: 147, SPECIES_SCYTHER: 123, SPECIES_PORYGON: 137 })[constant];
  player.state.flags.push("FLAG_GOT_COIN_CASE");
  player.state.vars.SLIDEDEX_COINS = coins;
  return { player, items, mons, wallet: () => wallet };
}

test("Game Corner: o balconista vende 50 fichas por ₽1.000 com as caixas de dinheiro e de fichas na tela", async () => {
  const { player, wallet } = gameCorner(0);
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_GAME_CORNER", 2, 6, "up");
  await startScript(player, "CeladonCity_GameCorner_EventScript_CoinsClerk", mapEntry);
  assert.deepEqual(pauseOf(player), { kind: "choice", options: ["50 fichas (₽1.000)", "500 fichas (₽10.000)", "Sair"], x: 13, y: 0 });
  assert.deepEqual(player.state.frames.at(-1)?.boxes, { money: 3000, moneyAt: { x: 0, y: 0 }, coins: 0, coinsAt: { x: 0, y: 5 } });
  player.state.frames = [];
  await answerScript(player, 0, mapEntry);
  assert.equal(player.state.vars.SLIDEDEX_COINS, 50);
  assert.equal(wallet(), 2000);
  // a fala "aqui estão suas fichas" já mostra os valores novos (updatemoneybox / updatecoinsbox)
  assert.deepEqual(player.state.frames.at(-1)?.boxes, { money: 2000, moneyAt: { x: 0, y: 0 }, coins: 50, coinsAt: { x: 0, y: 5 } });
  assert.equal(player.state.script, undefined);
  assert.equal(player.state.session.boxes?.money, undefined, "hidemoneybox");
  assert.equal(player.state.session.boxes?.coins, undefined, "hidecoinsbox");
});

test("Game Corner: sem dinheiro ou com o Coin Case quase cheio o balconista não vende ((MAX_COINS + 1) - 500)", async () => {
  const poor = gameCorner(0, 5000);
  await startScript(poor.player, "CeladonCity_GameCorner_EventScript_CoinsClerk", mapEntry);
  await answerScript(poor.player, 1, mapEntry);
  assert.equal(poor.player.state.vars.SLIDEDEX_COINS, 0);
  assert.equal(poor.wallet(), 5000);
  const full = gameCorner(9500, 50000);
  await startScript(full.player, "CeladonCity_GameCorner_EventScript_CoinsClerk", mapEntry);
  await answerScript(full.player, 1, mapEntry);
  assert.equal(full.player.state.vars.SLIDEDEX_COINS, 9500);
  assert.equal(full.wallet(), 50000);
  await startScript(full.player, "CeladonCity_GameCorner_EventScript_CoinsClerk", mapEntry);
  await answerScript(full.player, 0, mapEntry);
  assert.equal(full.player.state.vars.SLIDEDEX_COINS, 9550, "50 ainda cabem");
});

test("Game Corner: o senhor perto das máquinas dá 20 fichas uma vez", async () => {
  const { player } = gameCorner(100);
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_GAME_CORNER", 2, 6, "up");
  await startScript(player, "CeladonCity_GameCorner_EventScript_Gentleman", mapEntry);
  assert.equal(player.state.vars.SLIDEDEX_COINS, 120);
  assert.ok(player.state.flags.includes("FLAG_GOT_20_COINS_FROM_GAMBLER_2"));
  await startScript(player, "CeladonCity_GameCorner_EventScript_Gentleman", mapEntry);
  assert.equal(player.state.vars.SLIDEDEX_COINS, 120);
});

test("Prize Room: troca 4.000 fichas pela TM13 (giveitem VAR_TEMP_1) e não troca sem fichas", async () => {
  const { player, items } = gameCorner(5000);
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_GAME_CORNER_PRIZE_ROOM", 4, 6, "up");
  await startScript(player, "CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkTMs", mapEntry);
  assert.equal(pauseOf(player)?.kind, "choice");
  assert.equal(player.state.frames.at(-1)?.boxes?.coins, 5000);
  await answerScript(player, 0, mapEntry);
  assert.equal(player.state.vars.VAR_TEMP_1, "ITEM_TM13");
  await answerScript(player, 1, mapEntry);
  assert.equal(player.state.strVars.STR_VAR_1, "ITEM_TM13", "bufferitemname lê a constante guardada em VAR_TEMP_1");
  assert.deepEqual(items, ["ITEM_TM13"]);
  assert.equal(player.state.vars.SLIDEDEX_COINS, 1000);
  assert.equal(player.state.script, undefined);
  await startScript(player, "CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkTMs", mapEntry);
  await answerScript(player, 0, mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.deepEqual(items, ["ITEM_TM13"], "1.000 fichas não pagam a TM13");
  assert.equal(player.state.vars.SLIDEDEX_COINS, 1000);
});

test("Prize Room: o Abra custa 180 fichas e vem no nível 9; o Porygon do FireRed custa 9.999", async () => {
  const { player, mons } = gameCorner(200);
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_GAME_CORNER_PRIZE_ROOM", 4, 6, "up");
  await startScript(player, "CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkMons", mapEntry);
  await answerScript(player, 0, mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.deepEqual(mons, [[63, 9]]);
  assert.equal(player.state.vars.SLIDEDEX_COINS, 20);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  const rich = gameCorner(9999);
  await startScript(rich.player, "CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkMons", mapEntry);
  await answerScript(rich.player, 4, mapEntry);
  await answerScript(rich.player, 1, mapEntry);
  assert.deepEqual(rich.mons, [[137, 26]]);
  assert.equal(rich.player.state.vars.SLIDEDEX_COINS, 0);
});

test("slot machine: com o Coin Case o jogador senta numa das 6 máquinas (GetRandomSlotMachineId) e o script espera ele sair", async () => {
  const { player } = gameCorner(30);
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_GAME_CORNER", 2, 6, "up");
  await startScript(player, "CeladonCity_GameCorner_EventScript_SlotMachine", mapEntry);
  assert.equal(pauseOf(player)?.kind, "yesno");
  await answerScript(player, 1, mapEntry);
  const pause = pauseOf(player);
  assert.equal(pause?.kind, "slots");
  assert.ok(pause?.kind === "slots" && pause.machine.machine >= 0 && pause.machine.machine <= 5 && pause.machine.bet === 0);
  await continueScript(player, mapEntry);
  assert.equal(player.state.script, undefined);
  const none = host();
  await startScript(none, "CeladonCity_GameCorner_EventScript_SlotMachine", mapEntry);
  assert.notEqual(pauseOf(none)?.kind, "slots", "sem o Coin Case não dá para jogar");
});


test("Cerulean Cave B1F: o Mewtwo nível 70 aparece até ser enfrentado, e capturado ou derrotado não volta", async () => {
  // o guarda da entrada some com FLAG_HIDE_CERULEAN_CAVE_GUARD (o Celio liga a máquina da One Island)
  assert.equal(world.maps.MAP_CERULEAN_CITY?.objects.find((object) => object.script === "CeruleanCity_EventScript_CeruleanCaveGuard")?.flag, "FLAG_HIDE_CERULEAN_CAVE_GUARD");
  const player = host();
  player.speciesDex = (constant) => ({ SPECIES_MEWTWO: 150 })[constant];
  player.state.flags.push("FLAG_HIDE_MEWTWO");
  await mapEntry.enterMap(player, "MAP_CERULEAN_CAVE_B1F", 7, 12, "up");
  assert.ok(!player.state.flags.includes("FLAG_HIDE_MEWTWO"), "OnTransition: ShowMewtwo");
  await startScript(player, "CeruleanCave_B1F_EventScript_Mewtwo", mapEntry);
  for (let i = 0; i < 5 && player.state.script && pauseOf(player)?.kind !== "wild"; i++) await continueScript(player, mapEntry);
  const pause = pauseOf(player);
  assert.deepEqual(pause?.kind === "wild" && [pause.species, pause.level, pause.legendary], [150, 70, true]);
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 7;
  await continueScript(player, mapEntry);
  assert.ok(player.state.flags.includes("FLAG_FOUGHT_MEWTWO"));
  player.state.flags.push("FLAG_HIDE_MEWTWO");
  await mapEntry.enterMap(player, "MAP_CERULEAN_CAVE_B1F", 7, 12, "up");
  assert.ok(player.state.flags.includes("FLAG_HIDE_MEWTWO"), "já enfrentado: continua escondido");
});

test("Game Corner: a escada do Rocket Hideout só leva a algum lugar depois do interruptor atrás do pôster (IsWarpMetatileBehavior)", async () => {
  const { player } = gameCorner(0);
  player.state.flags.push("FLAG_TRAINER_TEAM_ROCKET_GRUNT_7");
  await mapEntry.enterMap(player, "MAP_CELADON_CITY_GAME_CORNER", 11, 3, "up");
  await settle(player);
  const hideout = (key: string) => key.startsWith("w:MAP_ROCKET_HIDEOUT_B1F");
  assert.ok(!reachable(player).some((entry) => hideout(entry.destination.key)));
  await startScript(player, "CeladonCity_GameCorner_EventScript_Poster", mapEntry);
  while (player.state.script) await continueScript(player, mapEntry);
  assert.ok(player.state.flags.includes("FLAG_OPENED_ROCKET_HIDEOUT"));
  await go(player, hideout);
  await settle(player);
  assert.equal(player.state.map, "MAP_ROCKET_HIDEOUT_B1F");
});

test("lendários parados: capturado, a volta da batalha roda o ON_RESUME do mapa e ele sai de vez (removeobject VAR_LAST_TALKED)", async () => {
  // MtEmber_Summit_OnResume, PowerPlant_OnResume, SeafoamIslands_B4F_OnResume e CeruleanCave_B1F_OnResume:
  // com FLAG_SYS_SPECIAL_WILD_BATTLE e B_OUTCOME_CAUGHT, removeobject VAR_LAST_TALKED (RunOnResumeMapScript na volta ao campo)
  const legends: [string, string, number, number, string, number][] = [
    ["MAP_MT_EMBER_SUMMIT", "MtEmber_Summit_EventScript_Moltres", 9, 8, "FLAG_HIDE_MOLTRES", 146],
    ["MAP_POWER_PLANT", "PowerPlant_EventScript_Zapdos", 5, 13, "FLAG_HIDE_ZAPDOS", 145],
    ["MAP_SEAFOAM_ISLANDS_B4F", "SeafoamIslands_B4F_EventScript_Articuno", 9, 4, "FLAG_HIDE_ARTICUNO", 144],
    ["MAP_CERULEAN_CAVE_B1F", "CeruleanCave_B1F_EventScript_Mewtwo", 7, 14, "FLAG_HIDE_MEWTWO", 150],
  ];
  for (const [map, script, x, y, hide, dex] of legends) {
    const player = host();
    player.speciesDex = () => dex;
    await mapEntry.enterMap(player, map, x, y, "up");
    const legend = world.maps[map]!.objects.find((object) => object.script === script)!;
    await go(player, (key) => key.startsWith("o:") && key.includes(legend.id));
    for (let i = 0; i < 5 && player.state.script && pauseOf(player)?.kind !== "wild"; i++) await continueScript(player, mapEntry);
    assert.equal(pauseOf(player)?.kind, "wild", map);
    player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 7;
    await continueScript(player, mapEntry);
    assert.ok(player.state.flags.includes(hide), map + ": capturado sai do mapa");
    await mapEntry.enterMap(player, map, x, y, "up");
    assert.ok(player.state.flags.includes(hide), map + ": e não volta");
    assert.ok(!reachable(player).some((entry) => entry.destination.key.includes(legend.id)), map + ": não dá para enfrentar de novo");
  }
});

test("portarias das insígnias (Route 22 e Route 23): sem a insígnia o guarda empurra de volta; com ela deixa passar e lembra (VAR_MAP_SCENE_ROUTE23)", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_ROUTE22_NORTH_ENTRANCE", 7, 4, "up");
  texts(player);
  await go(player, (key) => key.startsWith("w:MAP_ROUTE23"));
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(player.state.map, "MAP_ROUTE22_NORTH_ENTRANCE");
  assert.deepEqual([player.state.player.x, player.state.player.y], [7, 3], "Route23_EventScript_MissingBoulderBadgeTrigger: walk_down");
  assert.ok(texts(player).includes("Boulder Badge"));
  player.state.flags.push("FLAG_BADGE01_GET");
  await go(player, (key) => key.startsWith("w:MAP_ROUTE23"));
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(player.state.vars.VAR_MAP_SCENE_ROUTE23, 1, "copyvar VAR_MAP_SCENE_ROUTE23, VAR_TEMP_1");
  await go(player, (key) => key.startsWith("w:MAP_ROUTE23"));
  assert.equal(player.state.map, "MAP_ROUTE23");

  // Route 23: o guarda da Cascade Badge (VAR_0x8009 guarda quem vira para o jogador)
  await mapEntry.enterMap(player, "MAP_ROUTE23", 13, 149, "up");
  texts(player);
  await startScript(player, "Route23_EventScript_CascadeBadgeGuardTrigger", mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.deepEqual([player.state.player.x, player.state.player.y], [13, 150], "sem a Cascade Badge volta um passo");
  assert.equal(player.state.session.objects.LOCALID_CASCADE_BADGE_GUARD?.facing, "down", "applymovement VAR_0x8009");
  texts(player);
  player.state.flags.push("FLAG_BADGE02_GET");
  await mapEntry.enterMap(player, "MAP_ROUTE23", 13, 149, "up");
  await startScript(player, "Route23_EventScript_CascadeBadgeGuardTrigger", mapEntry);
  while (player.state.script) await answerScript(player, 0, mapEntry);
  assert.equal(player.state.vars.VAR_MAP_SCENE_ROUTE23, 2);
  // Text_OnlyPassWithBadgeOhGoAhead tem {PAUSE 0x60}: a pausa do texto não aparece na fala
  const said = texts(player);
  assert.ok(said.includes("Cascade Badge"), said);
  assert.doesNotMatch(said, /[{}]/, said);
});

test("textos do jogo: nenhum código de controle sobra na fala, nem os com número em hexadecimal ({PAUSE 0x60}, {PAUSE 0xFE})", () => {
  const player = host();
  const leftovers = Object.entries(world.texts).filter(([, text]) => /[{}]/.test(formatText(player, text))).map(([label]) => label);
  assert.deepEqual(leftovers, []);
});

test("Liga Pokémon: perder no meio da Elite dos Quatro recomeça pela Lorelei (DoWhiteOut roda EventScript_ResetEliteFour)", async () => {
  const player = host();
  player.state.respawn = "HEAL_LOCATION_INDIGO_PLATEAU";
  await mapEntry.enterMap(player, "MAP_INDIGO_PLATEAU_POKEMON_CENTER_1F", 4, 5, "up");
  await go(player, (key) => key.startsWith("w:MAP_POKEMON_LEAGUE_LORELEIS_ROOM#"));
  await settle(player);
  assert.equal(player.state.vars.VAR_MAP_SCENE_POKEMON_LEAGUE, 1);
  await go(player, (key) => key.startsWith("o:"));
  assert.equal(pauseOf(player)?.kind, "battle");
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await continueScript(player, mapEntry);
  await untilIdle(player);
  assert.ok(player.state.flags.includes("FLAG_DEFEATED_LORELEI"));
  await go(player, (key) => key.startsWith("w:MAP_POKEMON_LEAGUE_BRUNOS_ROOM#"));
  await settle(player);
  assert.equal(player.state.vars.VAR_MAP_SCENE_POKEMON_LEAGUE, 2);
  await go(player, (key) => key.startsWith("o:"));
  assert.equal(pauseOf(player)?.kind, "battle");
  player.state.flags.push("FLAG_TRAINER_CHAMPION_FIRST_CHARMANDER");
  await whiteOut(player);
  assert.equal(player.state.map, "MAP_INDIGO_PLATEAU_POKEMON_CENTER_1F");
  for (const flag of ["FLAG_DEFEATED_LORELEI", "FLAG_DEFEATED_BRUNO", "FLAG_TRAINER_CHAMPION_FIRST_CHARMANDER"]) assert.ok(!player.state.flags.includes(flag), flag);
  assert.equal(Number(player.state.vars.VAR_MAP_SCENE_POKEMON_LEAGUE), 0);
  // de volta à sala da Lorelei: a porta do Bruno fechada e a Lorelei luta de novo
  await go(player, (key) => key.startsWith("w:MAP_POKEMON_LEAGUE_LORELEIS_ROOM#"));
  await settle(player);
  assert.ok(!reachable(player).some((entry) => entry.destination.key.startsWith("w:MAP_POKEMON_LEAGUE_BRUNOS_ROOM#")));
  await go(player, (key) => key.startsWith("o:"));
  assert.equal(pauseOf(player)?.kind, "battle");
});

test("Pokémon Tower 7F: o Mr. Fuji resgatado leva o jogador para a Pokémon House e lá dá a Poké Flute uma vez", async () => {
  const { player, bag } = shopper(0);
  await mapEntry.enterMap(player, "MAP_POKEMON_TOWER_7F", 11, 5, "up");
  await go(player, (key) => key === "o:obj1");
  await untilIdle(player);
  assert.equal(player.state.map, "MAP_LAVENDER_TOWN_VOLUNTEER_POKEMON_HOUSE");
  assert.deepEqual([player.state.player.x, player.state.player.y], [4, 7]);
  for (const flag of ["FLAG_HIDE_TOWER_FUJI", "FLAG_RESCUED_MR_FUJI"]) assert.ok(player.state.flags.includes(flag), flag);
  assert.ok(!player.state.flags.includes("FLAG_HIDE_POKEHOUSE_FUJI"));
  texts(player);
  await go(player, (key) => key === "o:obj1");
  await untilIdle(player);
  assert.equal(bag.ITEM_POKE_FLUTE, 1);
  assert.ok(player.state.flags.includes("FLAG_GOT_POKE_FLUTE"));
  assert.ok(texts(player).includes(formatText(player, world.texts.LavenderTown_VolunteerPokemonHouse_Text_ExplainPokeFlute!).slice(0, 20)));
  await go(player, (key) => key === "o:obj1");
  await untilIdle(player);
  assert.equal(bag.ITEM_POKE_FLUTE, 1, "AlreadyHavePokeFlute");
});

test("Rocket Hideout B4F: vencer o Giovanni some com ele e com os Rockets de Celadon e deixa o Silph Scope no chão", async () => {
  const player = host();
  player.state.flags = player.state.flags.filter((flag) => flag !== "FLAG_HIDE_HIDEOUT_GIOVANNI");
  assert.ok(player.state.flags.includes("FLAG_HIDE_SILPH_SCOPE"));
  await mapEntry.enterMap(player, "MAP_ROCKET_HIDEOUT_B4F", 19, 7, "up");
  await go(player, (key) => key === "o:LOCALID_HIDEOUT_GIOVANNI");
  assert.equal(pauseOf(player)?.kind, "battle");
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await continueScript(player, mapEntry);
  await untilIdle(player);
  for (const flag of ["FLAG_HIDE_HIDEOUT_GIOVANNI", "FLAG_HIDE_CELADON_ROCKETS"]) assert.ok(player.state.flags.includes(flag), flag);
  assert.ok(!player.state.flags.includes("FLAG_HIDE_SILPH_SCOPE"));
  const scope = world.maps.MAP_ROCKET_HIDEOUT_B4F!.objects.find((object) => object.flag === "FLAG_HIDE_SILPH_SCOPE")!;
  assert.ok(reachable(player).some((entry) => entry.destination.key === "o:" + scope.id), "o Silph Scope aparece");
});

test("Silph Co. 11F: vencer o Giovanni tira os Rockets de Saffron e o Presidente dá a Master Ball", async () => {
  const { player, bag } = shopper(0);
  player.state.flags = player.state.flags.filter((flag) => flag !== "FLAG_HIDE_SILPH_ROCKETS");
  await mapEntry.enterMap(player, "MAP_SILPH_CO_11F", 5, 16, "up");
  await go(player, (key) => key === "o:obj1");
  assert.equal(pauseOf(player)?.kind, "battle");
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await continueScript(player, mapEntry);
  await untilIdle(player);
  assert.equal(player.state.vars.VAR_MAP_SCENE_SILPH_CO_11F, 1);
  for (const flag of ["FLAG_HIDE_SILPH_ROCKETS", "FLAG_HIDE_SAFFRON_ROCKETS"]) assert.ok(player.state.flags.includes(flag), flag);
  assert.ok(!player.state.flags.includes("FLAG_HIDE_SAFFRON_CIVILIANS"));
  await go(player, (key) => key === "o:obj1");
  await untilIdle(player);
  assert.equal(bag.ITEM_MASTER_BALL, 1);
  assert.ok(player.state.flags.includes("FLAG_GOT_MASTER_BALL_FROM_SILPH"));
});

test("Route 2: o assistente do Oak só dá o HM05 com 10 espécies capturadas na Pokédex de Kanto (REQUIRED_SEEN_MONS)", async () => {
  for (const caught of [9, 10]) {
    const { player, bag } = shopper(0);
    player.pokedex = async () => ({ seen: 20, caught });
    await mapEntry.enterMap(player, "MAP_ROUTE2_EAST_BUILDING", 2, 4, "up");
    const aide = world.maps.MAP_ROUTE2_EAST_BUILDING!.objects.find((object) => object.script === "Route2_EastBuilding_EventScript_Aide")!;
    await go(player, (key) => key === "o:" + aide.id);
    await untilIdle(player);
    assert.equal(bag.ITEM_HM05 ?? 0, caught >= 10 ? 1 : 0, caught + " capturados");
    assert.equal(player.state.flags.includes("FLAG_GOT_HM05"), caught >= 10);
    if (caught < 10) assert.match(texts(player), /\b9\b/);
  }
});

test("Pewter City: sem a Boulder Badge, o garoto leva o jogador que tenta sair para a Route 3 até a porta do ginásio", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_PEWTER_CITY", 40, 22, "right");
  const east = walk(player, route(player, (key) => key === "c:MAP_ROUTE3"), never);
  assert.deepEqual(east.arrival, { kind: "script", label: "PewterCity_EventScript_GymGuideTriggerMid" });
  await arrive(player, east.arrival);
  await untilIdle(player);
  assert.deepEqual([player.state.map, player.state.player.x, player.state.player.y], ["MAP_PEWTER_CITY", 15, 18]);
  assert.ok(!reachable(player).some((entry) => entry.destination.key === "o:LOCALID_PEWTER_GYM_GUIDE"), "removeobject");
  assert.ok(!player.state.flags.includes("FLAG_HIDE_PEWTER_CITY_GYM_GUIDE"), "clearflag: volta no lugar na próxima visita");
});

test("RestartWildEncounterImmunitySteps (overworld.c:764 e :799, battle_setup.c:205): entrar num mapa ou começar uma batalha zera o acúmulo e a carência de passos", async () => {
  const player = host();
  player.state.encounter = { steps: 7, buff: 250, prevBehavior: 33 };
  await mapEntry.enterMap(player, "MAP_ROUTE12", 14, 70, "up", true);
  assert.deepEqual(player.state.encounter, { steps: 0, buff: 0, prevBehavior: 33 }, "a divisa (LoadMapFromCameraTransition)");
  player.state.encounter = { steps: 5, buff: 120, prevBehavior: 33 };
  player.state.flags.push("FLAG_GOT_POKE_FLUTE");
  await startScript(player, "Route12_EventScript_Snorlax", mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.equal(pauseOf(player)?.kind, "wild");
  assert.deepEqual(player.state.encounter, { steps: 0, buff: 0, prevBehavior: 33 }, "a batalha do Snorlax (Task_BattleStart)");
});

test("Safari Zone: o passo da Safari (TryStartStepCountScript) vem antes do Repel (UpdateRepelCounter, field_control_avatar.c:626-628)", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE", 4, 4, "up");
  await startScript(player, "FuchsiaCity_SafariZone_Entrance_EventScript_EntryTriggerMid", mapEntry);
  await untilIdle(player);
  player.state.vars.SLIDEDEX_SAFARI_STEPS = 10;
  player.state.vars.VAR_REPEL_STEP_COUNT = 1;
  const route = reachable(player).find((entry) => entry.steps > 1)!;
  const walked = walk(player, route, never);
  assert.deepEqual(walked.arrival, { kind: "repel" });
  assert.equal(player.state.vars.SLIDEDEX_SAFARI_STEPS, 9, "o passo em que o Repel acaba também conta na Safari");
  player.state.vars.SLIDEDEX_SAFARI_STEPS = 1;
  player.state.vars.VAR_REPEL_STEP_COUNT = 5;
  const last = walk(player, reachable(player).find((entry) => entry.steps > 1)!, never);
  assert.deepEqual(last.arrival, { kind: "script", label: "SafariZone_EventScript_TimesUp" });
  assert.equal(player.state.vars.VAR_REPEL_STEP_COUNT, 5, "o fim da Safari para antes do Repel gastar o passo");
});

test("ClearPoisonStepCounter (battle_setup.c:206): começar uma batalha zera a contagem dos 5 passos do veneno", async () => {
  const player = host();
  await mapEntry.enterMap(player, "MAP_ROUTE12", 14, 70, "up");
  player.state.stepCounters = { poison: 3, happiness: 40 };
  player.state.flags.push("FLAG_GOT_POKE_FLUTE");
  await startScript(player, "Route12_EventScript_Snorlax", mapEntry);
  await answerScript(player, 1, mapEntry);
  assert.equal(pauseOf(player)?.kind, "wild");
  assert.deepEqual(player.state.stepCounters, { poison: 0, happiness: 40 }, "a amizade (VAR_HAPPINESS_STEP_COUNTER) continua contando");
});
