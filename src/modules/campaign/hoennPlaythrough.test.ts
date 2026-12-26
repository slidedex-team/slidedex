import assert from "node:assert/strict";
import { test } from "node:test";
import { withEdition } from "./edition.js";
import { mapEntry, reachable, settle } from "./engine.js";
import { runSilently } from "./script.js";
import { loadWorld } from "./world.js";
import { check, clearObstacles, crossIce, goKey, has, hoennPlayer, loadCheckpoint, openGates, pressTo, pushBoulders, spinTo, through, saveCheckpoint, talk, talkTo, travel, travelTo, type Player } from "./playthroughKit.js";

/*
 * A jogada inteira de Hoenn no motor da campanha, sem Discord: do caminhão da mudança ao Hall of Fame. Roda como a de Kanto
 * (playthrough.test.ts), com as mesmas variáveis:
 *   SLIDEDEX_SLOW=1 node --import tsx --test src/modules/campaign/hoennPlaythrough.test.ts
 * SLIDEDEX_EDITION=ruby (ou sapphire) joga a história dessa versão.
 */

type Edition = "emerald" | "ruby" | "sapphire";
type Phase = [name: string, run: (p: Player) => Promise<void>];

const dive = (p: Player) => goKey(p, (key) => key === "dive", "o mergulho em " + p.state.map);

/** Só se chega a Sootopolis pelo fundo da Route 126. */
async function enterSootopolis(p: Player): Promise<void> {
  await travel(p, "MAP_ROUTE126");
  await dive(p);
  await through(p, "MAP_UNDERWATER_SOOTOPOLIS_CITY");
  await dive(p);
  assert.equal(p.state.map, "MAP_SOOTOPOLIS_CITY");
}

async function leaveSootopolis(p: Player): Promise<void> {
  await travel(p, "MAP_SOOTOPOLIS_CITY");
  await dive(p);
  await through(p, "MAP_UNDERWATER_ROUTE126");
  await dive(p);
  assert.equal(p.state.map, "MAP_ROUTE126");
}

const PHASES: Phase[] = [
  ["o caminhão, a casa nova e o relógio", async (p) => {
    await goKey(p, (key) => key.startsWith("w:MAP_DYNAMIC"), "saída do caminhão");
    assert.equal(p.state.map, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F");
    await travel(p, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_2F");
    await check(p, "LittlerootTown_BrendansHouse_2F_EventScript_WallClock");
    assert.ok(has(p, "FLAG_SET_WALL_CLOCK"), "o relógio");
    await travel(p, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F");
    assert.equal(Number(p.state.vars.VAR_LITTLEROOT_INTRO_STATE), 7, "a reportagem do ginásio de Petalburg");
  }],
  ["a vizinha e o resgate do Prof. Birch", async (p) => {
    await travel(p, "MAP_LITTLEROOT_TOWN_MAYS_HOUSE_2F");
    await talkTo(p, "LittlerootTown_MaysHouse_2F_EventScript_RivalsPokeBall");
    await travel(p, "MAP_ROUTE101");
    assert.equal(Number(p.state.vars.VAR_ROUTE101_STATE), 2, "o Birch pede ajuda");
    await talkTo(p, "Route101_EventScript_BirchsBag");
    assert.equal(p.members[0]?.dex, 258);
    p.members[0]!.level = 70;
    // o Pokémon de apoio, que aprende os HMs
    await p.giveMon(263, 60);
    assert.equal(p.state.map, "MAP_LITTLEROOT_TOWN_PROFESSOR_BIRCHS_LAB");
  }],
  ["o rival na Route 103 e a Pokédex", async (p) => {
    await travel(p, "MAP_ROUTE103");
    await talkTo(p, "Route103_EventScript_Rival");
    assert.ok(has(p, "FLAG_DEFEATED_RIVAL_ROUTE103"), "o rival");
    await travel(p, "MAP_LITTLEROOT_TOWN_PROFESSOR_BIRCHS_LAB");
    assert.ok(has(p, "FLAG_SYS_POKEDEX_GET"), "a Pokédex");
    await travel(p, "MAP_ROUTE101");
    assert.ok(has(p, "FLAG_RECEIVED_RUNNING_SHOES"), "os tênis de corrida da mãe");
  }],
  ["o Norman, o Wally e a floresta de Petalburg", async (p) => {
    await travel(p, "MAP_PETALBURG_CITY_GYM");
    await talkTo(p, "PetalburgCity_Gym_EventScript_Norman");
    assert.equal(p.state.map, "MAP_PETALBURG_CITY_GYM");
    assert.equal(Number(p.state.vars.VAR_PETALBURG_GYM_STATE), 2, "a captura do Wally");
    await travel(p, "MAP_PETALBURG_WOODS");
    await travel(p, "MAP_RUSTBORO_CITY");
    assert.ok(p.bag.has("ITEM_GREAT_BALL"), "o cientista da Devon salvo na floresta");
  }],
  ["Rustboro: o Cut, a Roxanne e a carga da Devon", async (p) => {
    await travel(p, "MAP_RUSTBORO_CITY_CUTTERS_HOUSE");
    await talkTo(p, "RustboroCity_CuttersHouse_EventScript_Cutter");
    assert.ok(p.bag.has("ITEM_HM01"), "o HM do Cut");
    await travel(p, "MAP_RUSTBORO_CITY_GYM");
    await talkTo(p, "RustboroCity_Gym_EventScript_Roxanne");
    assert.ok(has(p, "FLAG_BADGE01_GET"), "a Stone Badge");
    await travel(p, "MAP_ROUTE116");
    assert.ok(Number(p.state.vars.VAR_RUSTBORO_CITY_STATE) >= 3, "o roubo da carga");
    await travel(p, "MAP_RUSTURF_TUNNEL");
    await talkTo(p, "RusturfTunnel_EventScript_Grunt");
    assert.ok(has(p, "FLAG_RECOVERED_DEVON_GOODS"), "a carga de volta");
    await travelTo(p, "MAP_RUSTBORO_CITY", 30, 11, () => Number(p.state.vars.VAR_RUSTBORO_CITY_STATE) >= 5);
    assert.equal(p.state.map, "MAP_RUSTBORO_CITY_DEVON_CORP_3F");
    assert.ok(has(p, "FLAG_SYS_POKENAV_GET"), "o PokéNav");
    assert.ok(p.bag.has("ITEM_LETTER"), "a carta para o Steven");
  }],
  ["o Sr. Briney, o Brawly e a carta para o Steven", async (p) => {
    await travel(p, "MAP_ROUTE104_MR_BRINEYS_HOUSE");
    await talkTo(p, "Route104_MrBrineysHouse_EventScript_Briney");
    assert.equal(p.state.map, "MAP_DEWFORD_TOWN");
    await travel(p, "MAP_GRANITE_CAVE_1F");
    await talkTo(p, "GraniteCave_1F_EventScript_Hiker");
    assert.ok(p.bag.has("ITEM_HM05"), "o HM do Flash");
    await travel(p, "MAP_DEWFORD_TOWN_GYM");
    await talkTo(p, "DewfordTown_Gym_EventScript_Brawly");
    assert.ok(has(p, "FLAG_BADGE02_GET"), "a Knuckle Badge");
    await travel(p, "MAP_GRANITE_CAVE_STEVENS_ROOM");
    await talkTo(p, "GraniteCave_StevensRoom_EventScript_Steven");
    assert.ok(has(p, "FLAG_DELIVERED_STEVEN_LETTER"), "a carta");
    await travel(p, "MAP_DEWFORD_TOWN");
    await talkTo(p, "DewfordTown_EventScript_Briney", { choice: /Slateport/ });
    assert.equal(p.state.map, "MAP_ROUTE109");
  }],
  ["Slateport: a Team Aqua no museu", async (p) => {
    await travel(p, "MAP_SLATEPORT_CITY_STERNS_SHIPYARD_1F");
    await talkTo(p, "SlateportCity_SternsShipyard_1F_EventScript_Dock");
    await travel(p, "MAP_SLATEPORT_CITY_OCEANIC_MUSEUM_2F");
    await talkTo(p, "SlateportCity_OceanicMuseum_2F_EventScript_CaptStern");
    assert.ok(has(p, "FLAG_DELIVERED_DEVON_GOODS"), "a carga entregue");
    await travel(p, "MAP_ROUTE110");
  }],
  ["Mauville: o rival, a bicicleta, o Wally e o Wattson", async (p) => {
    await travel(p, "MAP_MAUVILLE_CITY");
    assert.ok(Number(p.state.vars.VAR_ROUTE110_STATE) >= 1, "o rival na Route 110");
    await travel(p, "MAP_MAUVILLE_CITY_HOUSE1");
    await talkTo(p, "MauvilleCity_House1_EventScript_RockSmashDude");
    assert.ok(p.bag.has("ITEM_HM06"), "o HM do Rock Smash");
    await travel(p, "MAP_MAUVILLE_CITY_BIKE_SHOP");
    await talkTo(p, "MauvilleCity_BikeShop_EventScript_Rydel");
    assert.ok(p.state.bike, "a bicicleta do Rydel");
    await travel(p, "MAP_MAUVILLE_CITY");
    await talkTo(p, "MauvilleCity_EventScript_Wally");
    assert.ok(has(p, "FLAG_DEFEATED_WALLY_MAUVILLE"), "o Wally");
    await travel(p, "MAP_MAUVILLE_CITY_GYM");
    await pressTo(p, "o:obj1");
    assert.ok(has(p, "FLAG_BADGE03_GET"), "a Dynamo Badge");
  }],
  ["Meteor Falls e a Team Magma no Mt. Chimney", async (p) => {
    await travel(p, "MAP_ROUTE112");
    await travel(p, "MAP_FALLARBOR_TOWN");
    await travelTo(p, "MAP_METEOR_FALLS_1F_1R", 14, 18, () => Number(p.state.vars.VAR_METEOR_FALLS_STATE) >= 1);
    await travel(p, "MAP_ROUTE112_CABLE_CAR_STATION");
    await talkTo(p, "Route112_CableCarStation_EventScript_Attendant");
    assert.equal(p.state.map, "MAP_MT_CHIMNEY_CABLE_CAR_STATION", "o bondinho");
    await travel(p, "MAP_MT_CHIMNEY");
    await talkTo(p, "MtChimney_EventScript_Maxie");
    assert.ok(has(p, "FLAG_DEFEATED_EVIL_TEAM_MT_CHIMNEY"), "o Maxie");
  }],
  ["Lavaridge: a Flannery e os óculos", async (p) => {
    await travel(p, "MAP_JAGGED_PASS");
    await travel(p, "MAP_LAVARIDGE_TOWN_GYM_1F");
    await talkTo(p, "LavaridgeTown_Gym_1F_EventScript_Flannery");
    assert.ok(has(p, "FLAG_BADGE04_GET"), "a Heat Badge");
    await travel(p, "MAP_LAVARIDGE_TOWN");
    assert.ok(p.bag.has("ITEM_GO_GOGGLES"), "os óculos do rival");
  }],
  ["o Norman e o Surf", async (p) => {
    await travel(p, "MAP_PETALBURG_CITY_GYM");
    for (const [door, trainer] of [["Speed", "Randall"], ["Confusion", "Parker"], ["LeftStrength", "Jody"]] as const) {
      await check(p, "PetalburgCity_Gym_EventScript_" + door + "RoomDoor");
      await talkTo(p, "PetalburgCity_Gym_EventScript_" + trainer);
    }
    await check(p, "PetalburgCity_Gym_EventScript_LeftGymLeadersRoomDoor");
    await talkTo(p, "PetalburgCity_Gym_EventScript_Norman");
    assert.ok(has(p, "FLAG_BADGE05_GET"), "a Balance Badge");
    assert.ok(p.bag.has("ITEM_HM03"), "o HM do Surf");
  }],
  ["o Weather Institute e o Fly do rival", async (p) => {
    await travel(p, "MAP_ROUTE118");
    await travel(p, "MAP_ROUTE119_WEATHER_INSTITUTE_2F");
    await talkTo(p, "Route119_WeatherInstitute_2F_EventScript_Shelly");
    assert.ok(has(p, "FLAG_HIDE_ROUTE_119_TEAM_AQUA"), "a Shelly");
    await travel(p, "MAP_FORTREE_CITY");
    assert.ok(p.bag.has("ITEM_HM02"), "o HM do Fly");
  }],
  ["o Devon Scope do Steven e a Winona", async (p) => {
    await travel(p, "MAP_ROUTE120");
    await talkTo(p, "Route120_EventScript_Steven");
    assert.ok(p.bag.has("ITEM_DEVON_SCOPE"), "o Devon Scope");
    await travel(p, "MAP_FORTREE_CITY");
    await talkTo(p, "FortreeCity_EventScript_Kecleon");
    await travel(p, "MAP_FORTREE_CITY_GYM");
    await openGates(p, "o:obj1");
    assert.ok(has(p, "FLAG_BADGE06_GET"), "a Feather Badge");
  }],
  ["o Strength no Rusturf Tunnel e os orbes do Mt. Pyre", async (p) => {
    await travel(p, "MAP_RUSTURF_TUNNEL");
    await clearObstacles(p);
    assert.ok(p.bag.has("ITEM_HM04"), "o HM do Strength");
    await travel(p, "MAP_ROUTE121");
    await travelTo(p, "MAP_MT_PYRE_SUMMIT", 23, 7, () => Number(p.state.vars.VAR_MT_PYRE_STATE) >= 1);
    assert.ok(p.bag.has("ITEM_MAGMA_EMBLEM"), "o Magma Emblem");
  }],
  ["o esconderijo da Team Magma", async (p) => {
    await travel(p, "MAP_ROUTE112_CABLE_CAR_STATION");
    await talkTo(p, "Route112_CableCarStation_EventScript_Attendant");
    await travel(p, "MAP_JAGGED_PASS");
    await travelTo(p, "MAP_JAGGED_PASS", 13, 15, () => Number(p.state.vars.VAR_JAGGED_PASS_STATE) >= 2);
    await goKey(p, (key) => key === "w:MAP_MAGMA_HIDEOUT_1F#0", "a entrada do esconderijo");
    assert.ok(await pushBoulders(p, (key) => key.startsWith("w:MAP_MAGMA_HIDEOUT_2F")), "as pedras da entrada");
    await travel(p, "MAP_MAGMA_HIDEOUT_4F");
    await talkTo(p, "MagmaHideout_4F_EventScript_Maxie");
    assert.ok(has(p, "FLAG_GROUDON_AWAKENED_MAGMA_HIDEOUT"), "o Groudon acordou");
  }],
  ["o submarino roubado e o esconderijo da Team Aqua", async (p) => {
    await travel(p, "MAP_MAGMA_HIDEOUT_1F");
    assert.ok(await pushBoulders(p, (key) => key.startsWith("w:MAP_JAGGED_PASS")), "as pedras da saída");
    await travel(p, "MAP_SLATEPORT_CITY");
    await talkTo(p, "SlateportCity_EventScript_CaptStern");
    await travelTo(p, "MAP_SLATEPORT_CITY_HARBOR", 8, 13, () => Number(p.state.vars.VAR_SLATEPORT_HARBOR_STATE) >= 2);
    await travel(p, "MAP_AQUA_HIDEOUT_B2F");
    await talkTo(p, "AquaHideout_B2F_EventScript_Matt");
    assert.ok(has(p, "FLAG_TEAM_AQUA_ESCAPED_IN_SUBMARINE"), "o submarino");
  }],
  ["Mossdeep, a Tate e o Liza", async (p) => {
    if (p.state.edition === "emerald") await travel(p, "MAP_AQUA_HIDEOUT_1F");
    await travel(p, "MAP_MOSSDEEP_CITY");
    await travel(p, "MAP_MOSSDEEP_CITY_GYM");
    await spinTo(p, "o:obj1");
    assert.ok(has(p, "FLAG_BADGE07_GET"), "a Mind Badge");
  }],
  ["o Space Center com o Steven e o Dive", async (p) => {
    await travel(p, "MAP_MOSSDEEP_CITY");
    await travelTo(p, "MAP_MOSSDEEP_CITY", 41, 23, () => Number(p.state.vars.VAR_MOSSDEEP_CITY_STATE) >= 2);
    await travel(p, "MAP_MOSSDEEP_CITY_SPACE_CENTER_1F");
    await talkTo(p, "MossdeepCity_SpaceCenter_1F_EventScript_Grunt2");
    await travel(p, "MAP_MOSSDEEP_CITY_SPACE_CENTER_2F");
    await talkTo(p, "MossdeepCity_SpaceCenter_2F_EventScript_Steven");
    await talkTo(p, "MossdeepCity_SpaceCenter_2F_EventScript_Steven", { yes: true });
    assert.equal(Number(p.state.vars.VAR_MOSSDEEP_CITY_STATE), 3, "o Maxie foi embora");
    await travel(p, "MAP_MOSSDEEP_CITY_STEVENS_HOUSE");
    assert.ok(p.bag.has("ITEM_HM08"), "o HM do Dive");
  }],
  ["a Seafloor Cavern e o Kyogre", async (p) => {
    await travel(p, "MAP_ROUTE128");
    await goKey(p, (key) => key === "dive", "o mergulho na Route 128");
    await through(p, "MAP_UNDERWATER_SEAFLOOR_CAVERN");
    await goKey(p, (key) => key === "dive", "a volta à superfície na caverna");
    assert.equal(p.state.map, "MAP_SEAFLOOR_CAVERN_ENTRANCE", "a entrada da caverna");
    await travel(p, "MAP_SEAFLOOR_CAVERN_ROOM1");
    for (const next of ["ROOM2", "ROOM7", "ROOM3", "ROOM8", "ROOM9"]) await through(p, "MAP_SEAFLOOR_CAVERN_" + next);
    await travelTo(p, "MAP_SEAFLOOR_CAVERN_ROOM9", 17, 42, () => Number(p.state.vars.VAR_SEAFLOOR_CAVERN_STATE) >= 1);
    assert.ok(has(p, "FLAG_KYOGRE_ESCAPED_SEAFLOOR_CAVERN"), "o Kyogre fugiu");
    assert.equal(p.state.map, "MAP_ROUTE128", "a cena na Route 128");
  }],
  ["Sootopolis e o Wallace na Cave of Origin", async (p) => {
    await enterSootopolis(p);
    assert.equal(Number(p.state.vars.VAR_SOOTOPOLIS_CITY_STATE), 2, "o Groudon e o Kyogre brigando");
    await talkTo(p, "SootopolisCity_EventScript_Steven");
    assert.equal(p.state.map, "MAP_CAVE_OF_ORIGIN_ENTRANCE", "o Steven levou até a caverna");
    await travel(p, "MAP_CAVE_OF_ORIGIN_B1F");
    await talkTo(p, "CaveOfOrigin_B1F_EventScript_Wallace", { choice: /Sky Pillar/i });
    assert.ok(has(p, "FLAG_WALLACE_GOES_TO_SKY_PILLAR"), "o Wallace foi para a Sky Pillar");
  }],
  ["a Sky Pillar e o Rayquaza", async (p) => {
    await leaveSootopolis(p);
    await travel(p, "MAP_SKY_PILLAR_OUTSIDE");
    assert.equal(Number(p.state.vars.VAR_SOOTOPOLIS_CITY_STATE), 4, "o Wallace abriu a porta");
    for (const floor of ["1F", "2F", "3F", "4F"]) await through(p, "MAP_SKY_PILLAR_" + floor);
    // o caminho certo cai do 4F para o meio do 3F, que tem a outra escada
    await goKey(p, (key) => key.startsWith("fall:"), "o chão rachado do 4F");
    assert.equal(p.state.map, "MAP_SKY_PILLAR_3F", "caiu no 3F");
    for (const floor of ["4F", "5F", "TOP"]) await through(p, "MAP_SKY_PILLAR_" + floor);
    await travelTo(p, "MAP_SKY_PILLAR_TOP", 14, 9, () => Number(p.state.vars.VAR_SKY_PILLAR_STATE) >= 1);
    // descendo, a saída do meio do 4F é outra queda, para o lado esquerdo do 3F
    for (const floor of ["5F", "4F"]) await through(p, "MAP_SKY_PILLAR_" + floor);
    await goKey(p, (key) => key.startsWith("fall:"), "o chão rachado do 4F");
    for (const floor of ["2F", "1F", "OUTSIDE"]) await through(p, "MAP_SKY_PILLAR_" + floor);
    await enterSootopolis(p);
    assert.ok(!has(p, "FLAG_LEGENDARIES_IN_SOOTOPOLIS"), "o Rayquaza parou a briga");
  }],
  ["o Waterfall do Wallace e o Juan", async (p) => {
    await talkTo(p, "SootopolisCity_EventScript_Maxie");
    await talkTo(p, "SootopolisCity_EventScript_Archie");
    await talkTo(p, "SootopolisCity_EventScript_Wallace");
    assert.ok(p.bag.has("ITEM_HM07"), "o HM do Waterfall");
    await through(p, "MAP_SOOTOPOLIS_CITY_GYM_1F");
    await crossIce(p, "o:obj1");
    assert.ok(has(p, "FLAG_BADGE08_GET"), "a Rain Badge");
  }],
  ["a Victory Road e o Wally", async (p) => {
    await travel(p, "MAP_SOOTOPOLIS_CITY");
    await leaveSootopolis(p);
    await travel(p, "MAP_EVER_GRANDE_CITY");
    await travel(p, "MAP_VICTORY_ROAD_1F");
    for (const door of ["w:MAP_VICTORY_ROAD_B1F#4", "w:MAP_VICTORY_ROAD_B2F#0", "w:MAP_VICTORY_ROAD_B1F#1", "w:MAP_VICTORY_ROAD_1F#2", "w:MAP_EVER_GRANDE_CITY#3"]) await through(p, door);
    assert.ok(has(p, "FLAG_DEFEATED_WALLY_VICTORY_ROAD"), "o Wally");
  }],
  ["a Elite dos Quatro, o Wallace e o Hall of Fame", async (p) => {
    await travel(p, "MAP_EVER_GRANDE_CITY_POKEMON_LEAGUE_1F");
    await talkTo(p, "EverGrandeCity_PokemonLeague_1F_EventScript_DoorGuard");
    assert.ok(has(p, "FLAG_ENTERED_ELITE_FOUR"), "os guardas da Liga");
    for (const [hall, room, name] of [["HALL5", "SIDNEYS_ROOM", "Sidney"], ["HALL1", "PHOEBES_ROOM", "Phoebe"], ["HALL2", "GLACIAS_ROOM", "Glacia"], ["HALL3", "DRAKES_ROOM", "Drake"]] as const) {
      await through(p, "MAP_EVER_GRANDE_CITY_" + hall);
      await through(p, "MAP_EVER_GRANDE_CITY_" + room);
      await talkTo(p, "EverGrandeCity_" + name + "sRoom_EventScript_" + name);
      assert.ok(has(p, "FLAG_DEFEATED_ELITE_4_" + name.toUpperCase()), name);
    }
    await through(p, "MAP_EVER_GRANDE_CITY_HALL4");
    await through(p, "MAP_EVER_GRANDE_CITY_CHAMPIONS_ROOM");
    assert.ok(has(p, "FLAG_SYS_GAME_CLEAR"), "campeão de Hoenn");
    assert.equal(p.state.map, "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_2F", "acorda no quarto");
  }],
];

/** Onde o Ruby e o Sapphire contam a história de outro jeito; o resto é igual ao Emerald. */
const CARTRIDGE: Record<string, Phase[]> = {
  "o Strength no Rusturf Tunnel e os orbes do Mt. Pyre": [["o Strength no Rusturf Tunnel e o orbe do Mt. Pyre", async (p) => {
    await travel(p, "MAP_RUSTURF_TUNNEL");
    await clearObstacles(p);
    assert.ok(p.bag.has("ITEM_HM04"), "o HM do Strength");
    await travel(p, "MAP_ROUTE121");
    await travelTo(p, "MAP_MT_PYRE_SUMMIT", 23, 7, () => Number(p.state.vars.VAR_MT_PYRE_STATE) >= 1);
    assert.ok(p.bag.has("ITEM_RED_ORB") || p.bag.has("ITEM_BLUE_ORB"), "o orbe");
  }]],
  "o esconderijo da Team Magma": [],
  "o submarino roubado e o esconderijo da Team Aqua": [["o submarino roubado e o esconderijo de Lilycove", async (p) => {
    await travel(p, "MAP_SLATEPORT_CITY");
    await talkTo(p, "SlateportCity_EventScript_CaptStern");
    await travelTo(p, "MAP_SLATEPORT_CITY_HARBOR", 8, 13, () => Number(p.state.vars.VAR_SLATEPORT_HARBOR_STATE) >= 2);
    await travel(p, p.world.edition === "ruby" ? "MAP_MAGMA_HIDEOUT_B2F" : "MAP_AQUA_HIDEOUT_B2F");
    await talkTo(p, "AquaHideout_B2F_EventScript_Matt");
    assert.ok(has(p, "FLAG_TEAM_AQUA_ESCAPED_IN_SUBMARINE"), "o submarino");
  }]],
  "o Space Center com o Steven e o Dive": [["o Dive do Steven", async (p) => {
    await travel(p, "MAP_MOSSDEEP_CITY_STEVENS_HOUSE");
    assert.ok(p.bag.has("ITEM_HM08"), "o HM do Dive");
  }]],
  "a Seafloor Cavern e o Kyogre": [["a Seafloor Cavern e o lendário", async (p) => {
    await travel(p, "MAP_ROUTE128");
    await dive(p);
    await through(p, "MAP_UNDERWATER_SEAFLOOR_CAVERN");
    await dive(p);
    await travel(p, "MAP_SEAFLOOR_CAVERN_ROOM1");
    for (const next of ["ROOM2", "ROOM6", "ROOM3", "ROOM8", "ROOM9"]) await through(p, "MAP_SEAFLOOR_CAVERN_" + next);
    await travelTo(p, "MAP_SEAFLOOR_CAVERN_ROOM9", 17, 42, () => Number(p.state.vars.VAR_SEAFLOOR_CAVERN_STATE) >= 1);
    assert.equal(p.state.map, "MAP_ROUTE128", "a cena na Route 128");
  }]],
  "Sootopolis e o Wallace na Cave of Origin": [["Sootopolis e o lendário na Cave of Origin", async (p) => {
    await enterSootopolis(p);
    await travelTo(p, "MAP_SOOTOPOLIS_CITY", 25, 6, () => Number(p.state.vars.VAR_SOOTOPOLIS_CITY_STATE) >= 2);
    for (const floor of ["ENTRANCE", "1F", "B1F", "B2F", "B3F"]) await through(p, "MAP_CAVE_OF_ORIGIN_" + floor);
    await talkTo(p, "CaveOfOrigin_B3F_EventScript_1B1A44");
    assert.ok(p.bag.has("ITEM_HM07"), "o HM do Waterfall");
    await through(p, "MAP_CAVE_OF_ORIGIN_B4F");
    await travelTo(p, "MAP_CAVE_OF_ORIGIN_B4F", 9, 13, () => Number(p.state.vars.VAR_CAVE_OF_ORIGIN_B4F_STATE) >= 1);
  }]],
  "a Sky Pillar e o Rayquaza": [],
  "o Waterfall do Wallace e o Juan": [["o Wallace no ginásio", async (p) => {
    await travel(p, "MAP_SOOTOPOLIS_CITY");
    // o Steven espera na porta do ginásio
    await talkTo(p, "SootopolisCity_EventScript_YoullBeOkay");
    await through(p, "MAP_SOOTOPOLIS_CITY_GYM_1F");
    await crossIce(p, "o:obj1");
    assert.ok(has(p, "FLAG_BADGE08_GET"), "a Rain Badge");
  }]],
};

const storyOf = (edition: Edition): Phase[] => (edition === "emerald" ? PHASES : PHASES.flatMap((phase) => CARTRIDGE[phase[0]] ?? [phase]));

test("jogada completa: de Littleroot ao Hall of Fame", { skip: !process.env.SLIDEDEX_SLOW && "lento: rode com SLIDEDEX_SLOW=1", timeout: 1_800_000 }, async () => {
  const edition = (process.env.SLIDEDEX_EDITION ?? "emerald") as Edition;
  const p = hoennPlayer(withEdition(loadWorld("hoenn"), edition));
  p.state.edition = edition;
  const from = Number(process.env.SLIDEDEX_FROM ?? 0);
  if (from > 0) loadCheckpoint(p, from - 1);
  else {
    await runSilently(p, "EventScript_ResetAllMapFlags", mapEntry);
    await mapEntry.enterMap(p, p.state.map, p.state.player.x, p.state.player.y, "down");
    await settle(p);
  }
  for (const [index, [name, run]] of storyOf(edition).entries()) {
    if (index < from) continue;
    const started = Date.now();
    await run(p);
    saveCheckpoint(p, index);
    console.log("ok " + index + " " + name + " (" + (Date.now() - started) + " ms) em " + p.state.map);
  }
});
