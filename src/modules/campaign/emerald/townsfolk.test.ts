import assert from "node:assert/strict";
import { test } from "node:test";
import { seededRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { player, travel, type Player } from "../playthroughKit.js";
import { answerScript, runSilently, startScript, type PartyMember } from "../script.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { pokedexRating, trainerStars } from "./townsfolk.js";

function trainer(map: string, ...members: Partial<PartyMember>[]): Player {
  const p = player(loadWorld("hoenn"));
  Object.assign(p, { state: { ...newHoennGame(), map }, playerName: "Brendan", trainerId: 4, rng: seededRng(1), localTime: () => ({ days: 1, hours: 10, minutes: 0 }), speciesHeight: () => 5 });
  members.forEach((member, index) => p.members.push({ id: index + 1, dex: 263, level: 20, moves: ["tackle"], friendship: 70, ...member }));
  return p;
}
const paused = (p: Player) => p.state.script?.pause;
/** Fala com alguém: cada resposta é o número escolhido; numa escolha de Pokémon ou de golpe, a posição. */
async function talk(p: Player, label: string, ...answers: number[]): Promise<string> {
  p.state.frames = [];
  p.state.script = undefined;
  await startScript(p, label, mapEntry);
  await settle(p);
  while (p.state.script && answers.length) {
    const kind = paused(p)!.kind;
    const value = answers.shift()!;
    if (kind === "party" || kind === "forget-move") {
      p.state.vars[kind === "party" ? "VAR_0x8004" : "VAR_0x8005"] = value;
      await resumeScript(p);
    } else await answerScript(p, value, mapEntry);
    await settle(p);
  }
  return p.state.frames.map((frame) => frame.text).join(" ");
}

test("Cycling Road: o relógio começa na saída da portaria norte, para no fim da pista e o recorde fica na placa", async () => {
  const p = trainer("MAP_ROUTE110_SEASIDE_CYCLING_ROAD_NORTH_ENTRANCE");
  let now = 1_000_000;
  p.clock = () => now;
  p.state.bike = "mach";
  assert.doesNotMatch(await talk(p, "Route110_EventScript_CyclingRoadResultsSign"), /segundos/);
  p.state.vars.VAR_CYCLING_CHALLENGE_STATE = 1;
  await mapEntry.enterMap(p, "MAP_ROUTE110", 18, 17, "down");
  await settle(p);
  assert.equal(Number(p.state.vars.VAR_CYCLING_CHALLENGE_STATE), 2, "a corrida começou");
  now += 14_500;
  const said = await talk(p, "Route110_EventScript_CyclingChallengeEnd");
  assert.match(said, /0 vezes/);
  assert.match(said, /14,50 segundos/);
  assert.equal(Number(p.state.vars.VAR_CYCLING_CHALLENGE_STATE), 3);
  assert.match(await talk(p, "Route110_EventScript_CyclingRoadResultsSign"), /14,50 segundos/);
  // um tempo pior não troca o recorde
  p.state.vars.SLIDEDEX_CYCLING_STARTED_AT = now;
  now += 61_000;
  assert.match(await talk(p, "Route110_EventScript_CyclingChallengeEnd"), /Mais de 1 minuto/);
  assert.match(await talk(p, "Route110_EventScript_CyclingRoadResultsSign"), /14,50 segundos/);
  // quem entra na rota por outro lugar sai do desafio
  p.state.map = "MAP_ROUTE110_SEASIDE_CYCLING_ROAD_SOUTH_ENTRANCE";
  await mapEntry.enterMap(p, "MAP_ROUTE110", 16, 89, "down");
  assert.equal(Number(p.state.vars.VAR_CYCLING_CHALLENGE_STATE), 0);
});

test("Cycling Road: pedalando pelo menu da portaria norte à sul, a chegada para o relógio", async () => {
  const p = trainer("MAP_ROUTE110_SEASIDE_CYCLING_ROAD_NORTH_ENTRANCE");
  p.clock = () => 5_000;
  p.state.bike = "mach";
  p.state.vars.VAR_CYCLING_CHALLENGE_STATE = 1;
  await mapEntry.enterMap(p, "MAP_ROUTE110", 18, 17, "down");
  await settle(p);
  await travel(p, "MAP_ROUTE110_SEASIDE_CYCLING_ROAD_SOUTH_ENTRANCE");
  assert.equal(p.state.vars.SLIDEDEX_CYCLING_STARTED_AT, undefined, "passou pela chegada");
  assert.ok(Number(p.state.vars.VAR_CYCLING_ROAD_RECORD_TIME_L) > 0);
});

test("Abandoned Ship: o brilho põe a chave escondida no menu, e a que já foi achada não brilha", async () => {
  const p = trainer("MAP_ABANDONED_SHIP_HIDDEN_FLOOR_ROOMS");
  const room = p.world.maps[p.state.map]!;
  await runSilently(p, "AbandonedShip_HiddenFloorRooms_EventScript_EnterRm1", mapEntry);
  assert.deepEqual((p.state.session.revealed ?? []).map((index) => room.bgs[index]!.item), ["ITEM_ROOM_4_KEY"]);
  p.state.session.revealed = [];
  p.state.flags.push("FLAG_HIDDEN_ITEM_ABANDONED_SHIP_RM_4_KEY");
  await runSilently(p, "AbandonedShip_HiddenFloorRooms_EventScript_EnterRm1", mapEntry);
  assert.deepEqual(p.state.session.revealed, []);
});

test("Sootopolis: o recorde do Lotad é do Marco até o jogador trazer um maior", async () => {
  const p = trainer("MAP_SOOTOPOLIS_CITY_LOTAD_AND_SEEDOT_HOUSE", { dex: 270, sizeHash: 100 }, { dex: 270, sizeHash: 65000 }, {});
  assert.match(await talk(p, "SootopolisCity_LotadAndSeedotHouse_EventScript_LotadSizeRecord"), /Marco/);
  await talk(p, "SootopolisCity_LotadAndSeedotHouse_EventScript_LotadBrother", 0);
  assert.equal(p.state.vars.VAR_LOTAD_SIZE_RECORD, undefined, "menor que o do Marco");
  await talk(p, "SootopolisCity_LotadAndSeedotHouse_EventScript_LotadBrother", 2);
  assert.equal(p.state.vars.VAR_LOTAD_SIZE_RECORD, undefined, "não é um Lotad");
  await talk(p, "SootopolisCity_LotadAndSeedotHouse_EventScript_LotadBrother", 1);
  assert.equal(p.state.vars.VAR_LOTAD_SIZE_RECORD, 65000);
  assert.match(await talk(p, "SootopolisCity_LotadAndSeedotHouse_EventScript_LotadSizeRecord"), /Brendan/);
});

test("Lilycove: o esquecedor de golpes apaga o golpe, menos o Surf do último que sabe", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_MOVE_DELETERS_HOUSE", { moves: ["tackle", "surf"] });
  const forgotten: number[] = [];
  p.forgetMove = async (_id, index) => void forgotten.push(index);
  const forget = (index: number) => talk(p, "LilycoveCity_MoveDeletersHouse_EventScript_ChooseMonAndMoveToForget", 0, index, 1);
  await forget(1);
  assert.deepEqual(forgotten, []);
  p.storageKnows = async (move) => move === "surf";
  await forget(1);
  await forget(0);
  assert.deepEqual(forgotten, [1, 0]);
});

test("Lilycove: o elevador mostra o andar e leva ao que o jogador escolhe", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_DEPARTMENT_STORE_ELEVATOR");
  p.state.dynamicWarp = { map: "MAP_LILYCOVE_CITY_DEPARTMENT_STORE_2F", x: 2, y: 1 };
  await talk(p, "LilycoveCity_DepartmentStoreElevator_EventScript_Attendant");
  assert.equal(p.state.session.boxes?.floor, "2º andar");
  await answerScript(p, 0, mapEntry);
  await settle(p);
  assert.equal(p.state.dynamicWarp?.map, "MAP_LILYCOVE_CITY_DEPARTMENT_STORE_5F");
  assert.equal(p.state.session.boxes?.floor, undefined);
});

test("Slateport: o Berry Powder vira remédio e sai da jarra", async () => {
  const p = trainer("MAP_SLATEPORT_CITY");
  p.state.vars.SLIDEDEX_BERRY_POWDER = 90;
  await talk(p, "SlateportCity_EventScript_ChooseBerryPowderItem", 0, 1, 0);
  assert.equal(p.bag.get("ITEM_ENERGY_POWDER"), 1);
  assert.equal(p.state.vars.SLIDEDEX_BERRY_POWDER, 40);
});

test("Route 117: a Day-Care cobra 100 mais 100 por nível ganho", async () => {
  const p = trainer("MAP_ROUTE117_POKEMON_DAY_CARE", {});
  p.state.eggDaycare = { mons: [{ pokemonId: 9, steps: 5000 }], compatibility: 0, offspring: 0, counter: 0 };
  p.daycare = { deposit: async () => undefined, growth: async () => ({ dex: 263, name: "ZIGGY", levels: 3 }), withdraw: async () => 263 };
  p.state.vars.VAR_0x8004 = 0;
  assert.match(await talk(p, "Route117_PokemonDayCare_EventScript_CostPrompt"), /400/);
  assert.equal(p.state.vars.VAR_0x8005, 400);
});

test("Pokédex do Birch: a frase muda a cada 10, e o Jirachi e o Deoxys não completam", () => {
  const none = new Set<number>();
  assert.match(pokedexRating(0, none), /LessThan10$/);
  assert.match(pokedexRating(10, none), /LessThan20$/);
  assert.match(pokedexRating(199, none), /LessThan200$/);
  assert.match(pokedexRating(200, none), /DexCompleted$/);
  assert.match(pokedexRating(200, new Set([385])), /LessThan200$/);
  assert.match(pokedexRating(201, new Set([385])), /DexCompleted$/);
  assert.match(pokedexRating(201, new Set([385, 386])), /LessThan200$/);
  assert.match(pokedexRating(202, new Set([385, 386])), /DexCompleted$/);
});

test("Centro Pokémon: só com as quatro estrelas a enfermeira repara no cartão dourado", async () => {
  const p = trainer("MAP_OLDALE_TOWN_POKEMON_CENTER_1F", {});
  await talk(p, "Common_EventScript_PkmnCenterNurse");
  assert.ok(!p.state.flags.includes("FLAG_NURSE_MENTIONS_GOLD_CARD"));
  p.state.flags.push("FLAG_SYS_GAME_CLEAR", ...["TOWER", "DOME", "PALACE", "ARENA", "FACTORY", "PIKE", "PYRAMID"].flatMap((name) => ["SILVER", "GOLD"].map((symbol) => "FLAG_SYS_" + name + "_" + symbol)));
  p.pokedex = async () => ({ seen: 200, caught: 200, hoenn: true });
  assert.equal(await trainerStars(p), 3);
  const winner = { species: 263, name: "ZIGGY", trainer: "Brendan", category: 0, rank: 3 };
  p.state.contestWinners = { ...p.state.contestWinners, museum: { 0: winner, 1: winner, 2: winner, 3: winner, 4: winner } } as typeof p.state.contestWinners;
  assert.equal(await trainerStars(p), 4);
  await talk(p, "Common_EventScript_PkmnCenterNurse");
  assert.ok(p.state.flags.includes("FLAG_NURSE_MENTIONS_GOLD_CARD"));
});

test("Mossdeep e Slateport: o Pokéblock preferido e a condição do primeiro Pokémon", async () => {
  const p = trainer("MAP_MOSSDEEP_CITY_HOUSE1", { condition: { cool: 0, beauty: 0, cute: 0, smart: 0, tough: 200, sheen: 0 } });
  const nature = (name: string) => {
    p.partyPokemon = async () => [{ id: 1, data: { nature: name } as unknown as PokemonInstance }];
  };
  nature("adamant");
  assert.match(await talk(p, "MossdeepCity_House1_EventScript_BlackBelt"), /Pokéblock/i);
  nature("hardy");
  assert.doesNotMatch(await talk(p, "MossdeepCity_House1_EventScript_BlackBelt"), /Pokéblock (vermelho|azul|rosa|verde|amarelo)/i);
  await runSilently(p, "SlateportCity_PokemonFanClub_EventScript_CheckMonTough", mapEntry);
  assert.equal(Number(p.state.vars.VAR_TEMP_1), 5);
});
