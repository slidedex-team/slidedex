import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, encounterStep, fishBite, grassRoute, mapEntry, reachable, search, sweetScentEncounter, walk } from "./engine.js";
import { fieldActions, flyDestinations, flyMapDestinations, flyTo, useFieldAction } from "./field.js";
import { journeyBlocker, planJourney } from "./journey.js";
import { answerScript, sceneObjects, snapshot, startScript, type ScriptHost } from "./script.js";
import { newGame, type FieldAbilities } from "./state.js";
import { cellAt, cellBehavior, cellCollision, cellEncounter, isSurfable, loadWorld, type World } from "./world.js";

const never: Rng = { next32: () => 0xffffffff - 1 } as Rng;
const zero: Rng = { next32: () => 0 } as Rng;

function fakeHost(abilities: FieldAbilities = { moves: {}, rods: [], items: [] }, world: World = loadWorld()) {
  const bag = new Map<string, number>();
  const host: ScriptHost = {
    world,
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    abilities,
    itemName: (constant) => constant.replace(/^ITEM_/, ""),
    speciesDex: (constant) => ({ SPECIES_MAGIKARP: 129, SPECIES_TENTACOOL: 72, SPECIES_PIDGEY: 16, SPECIES_RATTATA: 19 })[constant],
    speciesName: () => "?",
    async addItem(constant, quantity) {
      bag.set(constant, (bag.get(constant) ?? 0) + quantity);
      return true;
    },
    async removeItem(constant, quantity) {
      const have = bag.get(constant) ?? 0;
      if (have < quantity) return false;
      bag.set(constant, have - quantity);
      return true;
    },
    async hasItem(constant, quantity) {
      return (bag.get(constant) ?? 0) >= quantity;
    },
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [],
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
  return { host, bag };
}

function place(host: ScriptHost, map: string, x: number, y: number, facing: "up" | "down" | "left" | "right" = "down") {
  host.state.map = map;
  host.state.player = { x, y, facing, elevation: 3 };
  host.state.session = { objects: {}, hidden: [], shown: [] };
}

test("Surf: sem o golpe a água bloqueia; com ele o jogador entra na água e encontra Pokémon da água", () => {
  // Vermilion City: a margem em (8, 7) e o mar em (7, 7)
  const { host } = fakeHost();
  place(host, "MAP_VERMILION_CITY", 8, 7, "left");
  assert.equal(search(host).dist.has("7,7"), false, "sem Surf não entra no mar");
  host.abilities = { moves: { surf: "Lapras" }, rods: [], items: [] };
  const found = search(host);
  assert.equal(found.dist.has("7,7"), true, "com Surf entra no mar");
  // surfando, o encontro vem da tabela da água (Tentacool em Vermilion)
  const map = host.world.maps.MAP_VERMILION_CITY!;
  const water = cellAt(map, 7, 7)!;
  host.state.surfing = true;
  assert.equal(encounterStep(map, water, host.state, zero)?.species, "SPECIES_TENTACOOL");
  assert.ok(snapshot(host, "").avatar === "surf", "o jogador aparece na prancha");
});

test("Surf: na correnteza forte (MB_FAST_WATER) não dá para começar a surfar; quem já está na água passa", () => {
  // Two Island: a margem em (8, 5) e a correnteza do porto em (7, 5)
  const { host } = fakeHost({ moves: { surf: "Lapras" }, rods: [], items: [] });
  place(host, "MAP_TWO_ISLAND", 8, 5, "left");
  assert.equal(search(host).dist.has("7,5"), false, "da margem não entra na correnteza");
  place(host, "MAP_TWO_ISLAND", 5, 5, "right");
  host.state.surfing = true;
  assert.equal(search(host).dist.has("6,5"), true, "surfando, segue pela correnteza");
});

test("Tanoby: as câmaras não têm Pokémon selvagem até o enigma da Tanoby Key; depois o Unown vem com a letra da câmara", () => {
  const { host } = fakeHost({ moves: { "sweet-scent": "Oddish" }, rods: [], items: [] });
  // Liptoo Chamber: o primeiro espaço da tabela é o C (sUnownLetterSlots[1][0])
  const map = host.world.maps.MAP_SEVEN_ISLAND_TANOBY_RUINS_LIPTOO_CHAMBER!;
  let floor: { x: number; y: number } | undefined;
  for (let y = 0; y < map.height && !floor; y++) for (let x = 0; x < map.width && !floor; x++) if (cellEncounter(cellAt(map, x, y)!) === 1 && !cellCollision(cellAt(map, x, y)!)) floor = { x, y };
  place(host, map.id, floor!.x, floor!.y);
  const cell = cellAt(map, floor!.x, floor!.y)!;
  assert.equal(encounterStep(map, cell, host.state, zero), null, "trancada, nada aparece");
  assert.equal(grassRoute(host, 4), null, "nem a rodada de procurar");
  host.state.flags.push("FLAG_SYS_UNLOCKED_TANOBY_RUINS");
  assert.ok(grassRoute(host, 4), "aberta, o chão da câmara tem encontro");
  assert.deepEqual(encounterStep(map, cell, host.state, zero), { species: "SPECIES_UNOWN", level: 25, letter: 2 });
  // GenerateWildMon também vale para o Sweet Scent; a Monean Chamber termina no ? (espaço 11)
  assert.equal(sweetScentEncounter(map, host.state, zero)?.letter, 2);
  const monean = host.world.maps.MAP_SEVEN_ISLAND_TANOBY_RUINS_MONEAN_CHAMBER!;
  const last: Rng = { next32: () => 99 } as Rng;
  host.state.encounter = { steps: 10, buff: 0, prevBehavior: cellBehavior(cell) };
  assert.equal(encounterStep(monean, cell, host.state, last)?.letter, 27);
});

test("pesca: metade das vezes nem belisca; a Old Rod tira Magikarp da tabela de Vermilion", () => {
  const map = loadWorld().maps.MAP_VERMILION_CITY!;
  assert.deepEqual(fishBite(map, "old-rod", zero), { species: "SPECIES_MAGIKARP", level: 5 });
  assert.equal(fishBite(map, "old-rod", { next32: () => 1 } as Rng), null);
  const { host } = fakeHost({ moves: {}, rods: ["old-rod"], items: [] });
  place(host, "MAP_VERMILION_CITY", 8, 7, "left");
  const routes = reachable(host);
  const fishing = routes.find((route) => route.destination.key === "fish:old-rod");
  assert.ok(fishing, "pescar aparece no menu com a vara na mochila");
  assert.equal(fishing.steps, 0, "já está na margem");
});

test("Itemfinder: mostra o item escondido por perto e examinar o bloco dá o item uma vez só", async () => {
  const { host, bag } = fakeHost({ moves: {}, rods: [], items: ["itemfinder"] });
  const forest = host.world.maps.MAP_VIRIDIAN_FOREST!;
  const bg = forest.bgs.find((entry) => entry.type === "hidden_item" && entry.item === "ITEM_POTION")!;
  const spot = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([dx, dy]) => ({ x: bg.x + dx!, y: bg.y + dy! })).find(({ x, y }) => {
    const cell = cellAt(forest, x, y);
    return cell !== undefined && !cellCollision(cell);
  })!;
  place(host, "MAP_VIRIDIAN_FOREST", spot.x, spot.y);
  assert.ok(!reachable(host).some((route) => route.destination.key.startsWith("h:")), "escondido antes do Itemfinder");
  await useFieldAction(host, "f:itemfinder", zero);
  assert.match(host.state.frames.at(-1)!.text, /Itemfinder está respondendo/);
  host.state.frames = [];
  const route = reachable(host).find((entry) => entry.destination.key === "h:" + forest.bgs.indexOf(bg));
  assert.ok(route, "o item aparece no menu");
  await arrive(host, walk(host, route, never).arrival);
  assert.equal(bag.get("ITEM_POTION"), 1);
  assert.ok(host.state.flags.includes(bg.flag!));
  assert.ok(!reachable(host).some((entry) => entry.destination.key === "h:" + forest.bgs.indexOf(bg)), "não aparece de novo");
});

test("Escape Rope: entrando no Mt. Moon pela Route 4, a corda leva de volta para a porta", async () => {
  const { host, bag } = fakeHost({ moves: {}, rods: [], items: ["escape-rope"] });
  bag.set("ITEM_ESCAPE_ROPE", 1);
  place(host, "MAP_ROUTE4", 19, 6, "up");
  const route = reachable(host).find((entry) => /^Entrar: Mt\. Moon$/.test(entry.destination.label))!;
  await arrive(host, walk(host, route, never).arrival);
  assert.equal(host.state.map, "MAP_MT_MOON_1F");
  assert.deepEqual(host.state.escapeWarp, { map: "MAP_ROUTE4", x: 19, y: 6 });
  assert.ok(fieldActions(host).some((action) => action.key === "f:escape-rope"));
  await useFieldAction(host, "f:escape-rope", zero);
  assert.equal(host.state.map, "MAP_ROUTE4");
  assert.deepEqual([host.state.player.x, host.state.player.y], [19, 6]);
  assert.equal(bag.get("ITEM_ESCAPE_ROPE"), 0);
});

test("Escape Rope no Pattern Bush (que é rota): setescapewarp leva para a saída do lado por onde entrou", async () => {
  for (const [x, back] of [[45, 45], [64, 64]] as const) {
    const { host, bag } = fakeHost({ moves: {}, rods: [], items: ["escape-rope"] });
    bag.set("ITEM_ESCAPE_ROPE", 1);
    place(host, "MAP_SIX_ISLAND_GREEN_PATH", x, 11, "up");
    host.state.escapeWarp = { map: "MAP_ROUTE4", x: 19, y: 6 };
    const route = reachable(host).find((entry) => /Pattern Bush/.test(entry.destination.label))!;
    assert.ok(route, "entrada do Pattern Bush");
    await arrive(host, walk(host, route, never).arrival);
    assert.equal(host.state.map, "MAP_SIX_ISLAND_PATTERN_BUSH");
    assert.deepEqual(host.state.escapeWarp, { map: "MAP_SIX_ISLAND_GREEN_PATH", x: back, y: 10 });
    await useFieldAction(host, "f:escape-rope", zero);
    assert.equal(host.state.map, "MAP_SIX_ISLAND_GREEN_PATH");
  }
});

test("Dotted Hole: o Cut na frente da porta com braile (Ruin Valley 24,25, olhando para cima) abre a porta, e a viagem passa a entrar", async () => {
  const { host } = fakeHost({ moves: { cut: "Farfetch'd" }, rods: [], items: [] });
  host.state.flags.push("FLAG_HIDE_RUIN_VALLEY_SCIENTIST");
  place(host, "MAP_SIX_ISLAND_RUIN_VALLEY", 24, 26, "up");
  assert.ok(!fieldActions(host).some((action) => action.key === "f:cut"), "longe da porta, nada");
  place(host, "MAP_SIX_ISLAND_RUIN_VALLEY", 24, 25, "up");
  assert.equal(planJourney(host, { map: "MAP_SIX_ISLAND_DOTTED_HOLE_1F" }), null, "porta fechada");
  assert.ok(fieldActions(host).some((action) => action.key === "f:cut"));
  await useFieldAction(host, "f:cut", zero);
  assert.ok(host.state.flags.includes("FLAG_USED_CUT_ON_RUIN_VALLEY_BRAILLE"));
  assert.ok(!fieldActions(host).some((action) => action.key === "f:cut"), "só uma vez");
  assert.ok(planJourney(host, { map: "MAP_SIX_ISLAND_DOTTED_HOLE_1F" }), "a porta aberta leva para dentro");
  // de outro mapa, a viagem enxerga a porta aberta pelo ON_LOAD
  place(host, "MAP_SIX_ISLAND", 11, 12);
  host.state.session = { objects: {}, hidden: [], shown: [] };
  assert.ok(planJourney({ ...host, abilities: { moves: { surf: "Lapras" }, rods: [], items: [] } }, { map: "MAP_SIX_ISLAND_DOTTED_HOLE_1F" }));
});

test("Mt. Ember: depois do Celio pedir a Ruby, o ON_LOAD abre a caverna (setmetatile 42,39) e o jogador entra no Ruby Path", async () => {
  const { host } = fakeHost({ moves: { surf: "Lapras" }, rods: [], items: [] });
  host.state.flags.push("FLAG_HIDE_MT_EMBER_EXTERIOR_ROCKETS");
  place(host, "MAP_ONE_ISLAND_KINDLE_ROAD", 15, 50);
  assert.equal(planJourney(host, { map: "MAP_MT_EMBER_RUBY_PATH_1F" }), null, "antes, a parede");
  host.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F = 4;
  assert.ok(planJourney(host, { map: "MAP_MT_EMBER_RUBY_PATH_1F" }), "a viagem enxerga a entrada aberta");
  await mapEntry.enterMap(host, "MAP_MT_EMBER_EXTERIOR", 42, 40, "up");
  const door = reachable(host).find((route) => route.goal.arrival.kind === "warp" && route.goal.arrival.map === "MAP_MT_EMBER_RUBY_PATH_1F");
  assert.ok(door, "a entrada vira porta de caverna (METATILE_MtEmber_CaveEntrance)");
  await arrive(host, door.goal.arrival);
  assert.equal(host.state.map, "MAP_MT_EMBER_RUBY_PATH_1F");
});

test("Viagem: o Dunsparce Tunnel cavado (setmaplayoutindex do ON_TRANSITION) aparece para a viagem depois da National Dex", () => {
  // ThreeIsland_DunsparceTunnel_OnTransition: IsNationalPokedexEnabled troca para LAYOUT_THREE_ISLAND_DUNSPARCE_TUNNEL_DUG_OUT
  const { host } = fakeHost();
  place(host, "MAP_THREE_ISLAND_PORT", 16, 6);
  const dug = { map: "MAP_THREE_ISLAND_DUNSPARCE_TUNNEL", x: 14, y: 3 };
  assert.equal(planJourney(host, dug), null, "sem a National Dex o túnel ainda não foi cavado");
  host.state.flags.push("FLAG_SYS_NATIONAL_DEX");
  const flags = [...host.state.flags];
  assert.ok(planJourney(host, dug), "a viagem enxerga o túnel cavado");
  assert.deepEqual(host.state.flags, flags, "planejar não mexe no save");
});

test("Viagem: com as duas pedras no B3F e no B4F, as correntezas das Seafoam Islands param (ON_TRANSITION) e a viagem passa", () => {
  const { host } = fakeHost({ moves: { surf: "Lapras", strength: "Machamp" }, rods: [], items: [] });
  const boulders = ["FLAG_HIDE_SEAFOAM_B3F_BOULDER_1", "FLAG_HIDE_SEAFOAM_B3F_BOULDER_2", "FLAG_HIDE_SEAFOAM_B4F_BOULDER_1", "FLAG_HIDE_SEAFOAM_B4F_BOULDER_2"];
  host.state.flags.push(...boulders);
  place(host, "MAP_SEAFOAM_ISLANDS_1F", 32, 20);
  const pool = { map: "MAP_SEAFOAM_ISLANDS_B3F", x: 21, y: 12 };
  const articuno = { map: "MAP_SEAFOAM_ISLANDS_B4F", x: 13, y: 14 };
  assert.equal(planJourney(host, pool), null, "a correnteza do B3F leva o jogador embora");
  assert.equal(planJourney(host, articuno), null, "a do B4F também");
  // as pedras derrubadas do B2F (os FLAG_HIDE_* desligados): a correnteza para já na chegada, com
  // FLAG_STOPPED_SEAFOAM_B3F_CURRENT ligado só na cópia (SeafoamIslands_B3F_EventScript_CheckStoppedCurrent)
  host.state.flags = host.state.flags.filter((flag) => !boulders.includes(flag));
  const flags = [...host.state.flags];
  assert.ok(planJourney(host, pool), "B3F com a correnteza parada");
  assert.ok(planJourney(host, articuno), "B4F com a correnteza parada");
  assert.deepEqual(host.state.flags, flags, "planejar não mexe no save");
  // e o que já ficou guardado (FLAG_STOPPED_*) também vale, com as pedras já fora do mapa de novo
  host.state.flags.push(...boulders, "FLAG_STOPPED_SEAFOAM_B3F_CURRENT", "FLAG_STOPPED_SEAFOAM_B4F_CURRENT");
  assert.ok(planJourney(host, pool) && planJourney(host, articuno), "a correnteza parada fica parada");
});

test("Viagem: depois das pedras do Strength (Ruby Path B2F), o motivo é que a viagem não empurra pedras", () => {
  const { host } = fakeHost({ moves: { surf: "Lapras", strength: "Machamp", "rock-smash": "Geodude" }, rods: [], items: [] });
  host.state.flags.push("FLAG_HIDE_MT_EMBER_EXTERIOR_ROCKETS", "FLAG_BADGE04_GET");
  host.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F = 4;
  place(host, "MAP_ONE_ISLAND_KINDLE_ROAD", 15, 50);
  assert.ok(planJourney(host, { map: "MAP_MT_EMBER_RUBY_PATH_B2F" }));
  assert.equal(planJourney(host, { map: "MAP_MT_EMBER_RUBY_PATH_B3F" }), null);
  assert.match(journeyBlocker(host, { map: "MAP_MT_EMBER_RUBY_PATH_B3F" }), /empurrar pedras grandes com Strength/);
  assert.match(journeyBlocker(host, { map: "MAP_MT_EMBER_SUMMIT" }), /empurrar pedras grandes com Strength/);
});

test("escada de pedra (altura 0): o próximo passo vale para qualquer altura, então a entrada do Sevault Canyon leva ao Canyon e a Tanoby", () => {
  const { host } = fakeHost({ moves: { surf: "Lapras" }, rods: [], items: [] });
  place(host, "MAP_SEVEN_ISLAND", 12, 4);
  assert.ok(planJourney(host, { map: "MAP_SEVEN_ISLAND_SEVAULT_CANYON" }));
  assert.ok(planJourney(host, { map: "MAP_SEVEN_ISLAND_TANOBY_RUINS" }));
  assert.ok(planJourney(host, { map: "MAP_SEVEN_ISLAND_TRAINER_TOWER" }), "os arredores da Trainer Tower são rota");
});

test("Teleport e Fly: voltam para o último Centro e voam para cidades já visitadas", async () => {
  const { host } = fakeHost({ moves: { teleport: "Abra", fly: "Pidgeotto" }, rods: [], items: [] });
  place(host, "MAP_ROUTE3", 10, 10);
  host.state.respawn = "HEAL_LOCATION_PEWTER_CITY";
  host.state.flags.push("FLAG_WORLD_MAP_PEWTER_CITY", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  assert.deepEqual(flyDestinations(host).map((entry) => entry.id), ["HEAL_LOCATION_VIRIDIAN_CITY", "HEAL_LOCATION_PEWTER_CITY"]);
  await useFieldAction(host, "f:teleport", zero);
  assert.deepEqual([host.state.map, host.state.player.x, host.state.player.y], ["MAP_PEWTER_CITY", 17, 26]);
  assert.equal(await flyTo(host, "HEAL_LOCATION_VIRIDIAN_CITY"), undefined);
  assert.deepEqual([host.state.map, host.state.player.x, host.state.player.y], ["MAP_VIRIDIAN_CITY", 26, 27]);
  assert.match(String(await flyTo(host, "HEAL_LOCATION_CERULEAN_CITY")), /Não dá/);
});

test("Fly: o mapa do Fly é só o da região onde o jogador está, então de Kanto para as Sevii (e entre os grupos de ilhas) só de barco", async () => {
  const { host } = fakeHost({ moves: { fly: "Pidgeot" }, rods: [], items: [] });
  host.state.flags.push("FLAG_WORLD_MAP_VERMILION_CITY", "FLAG_WORLD_MAP_ONE_ISLAND", "FLAG_WORLD_MAP_FOUR_ISLAND", "FLAG_WORLD_MAP_FIVE_ISLAND", "FLAG_WORLD_MAP_SIX_ISLAND", "FLAG_WORLD_MAP_SEVEN_ISLAND");
  place(host, "MAP_FOUR_ISLAND", 10, 10);
  // REGIONMAP_TYPE_FLY sem MAPPERM_HAS_SWITCH_BUTTON: Four e Five Island ficam no mapa Sevii 4-5
  assert.deepEqual(flyMapDestinations(host).map((entry) => entry.id), ["HEAL_LOCATION_FOUR_ISLAND", "HEAL_LOCATION_FIVE_ISLAND"]);
  assert.equal(flyDestinations(host).length, 6, "as cidades visitadas continuam todas (viagem e Town Map)");
  assert.match(String(await flyTo(host, "HEAL_LOCATION_SEVEN_ISLAND")), /Não dá/);
  assert.match(String(await flyTo(host, "HEAL_LOCATION_VERMILION_CITY")), /Não dá/);
  assert.equal(await flyTo(host, "HEAL_LOCATION_FIVE_ISLAND"), undefined);
  assert.equal(host.state.map, "MAP_FIVE_ISLAND");
  place(host, "MAP_SEVEN_ISLAND", 10, 10);
  assert.deepEqual(flyMapDestinations(host).map((entry) => entry.id).sort(), ["HEAL_LOCATION_SEVEN_ISLAND", "HEAL_LOCATION_SIX_ISLAND"]);
  place(host, "MAP_ROUTE6", 10, 10);
  assert.deepEqual(flyMapDestinations(host).map((entry) => entry.id), ["HEAL_LOCATION_VERMILION_CITY"]);
});

test("Strength: depois de usar, a pedra grande anda um bloco para onde o jogador empurra", async () => {
  const base = loadWorld();
  const route = base.maps.MAP_ROUTE1!;
  // uma pedra de mentira no meio do caminho da Route 1
  let spot = { x: 0, y: 0 };
  for (let y = 10; y < route.height - 2 && !spot.x; y++) {
    for (let x = 2; x < route.width - 2; x++) {
      const free = [0, 1, 2].every((dx) => {
        const cell = cellAt(route, x + dx, y)!;
        return !cellCollision(cell) && !isSurfable(base, cell) && ((cell >> 14) & 0xf) === 3;
      });
      if (free) {
        spot = { x: x + 1, y };
        break;
      }
    }
  }
  const boulder = { id: "boulder", gfx: "OBJ_EVENT_GFX_PUSHABLE_BOULDER", x: spot.x, y: spot.y, elevation: 3, movement: "MOVEMENT_TYPE_NONE", script: "EventScript_StrengthBoulder", flag: null };
  const world: World = { ...base, maps: { ...base.maps, MAP_ROUTE1: { ...route, objects: [...route.objects, boulder] } } };
  const { host } = fakeHost({ moves: { strength: "Machop" }, rods: [], items: [] }, world);
  host.state.flags.push("FLAG_BADGE04_GET");
  place(host, "MAP_ROUTE1", spot.x - 1, spot.y, "right");
  assert.ok(fieldActions(host).some((action) => action.key === "f:strength"));
  await useFieldAction(host, "f:strength", zero);
  const push = reachable(host).find((entry) => entry.destination.key === "push:boulder:right");
  assert.ok(push, "empurrar para o leste aparece no menu");
  await arrive(host, walk(host, push, never).arrival);
  assert.deepEqual([host.state.session.objects.boulder?.x, host.state.session.objects.boulder?.y], [spot.x + 1, spot.y]);
  await mapEntry.enterMap(host, "MAP_ROUTE1", spot.x - 1, spot.y, "right");
  assert.ok(!host.state.flags.includes("FLAG_SYS_USE_STRENGTH"), "o Strength acaba ao trocar de mapa");
});

test("Strength: a fala diz o nome de quem usou (FldEff_UseStrength)", async () => {
  const { host } = fakeHost({ moves: { strength: "Machop" }, rods: [], items: [] });
  host.speciesName = (dex) => (dex === 66 ? "Machop" : "?");
  host.party = async () => [{ id: 1, dex: 16, level: 9, moves: ["gust"] }, { id: 2, dex: 66, level: 20, moves: ["strength"] }];
  host.state.flags.push("FLAG_BADGE04_GET");
  await startScript(host, "EventScript_StrengthBoulder", mapEntry);
  await answerScript(host, 1, mapEntry);
  assert.match(host.state.frames.map((frame) => frame.text).join("\n"), /Machop\S* usou Strength!/);
});

test("Procurar no mato: vai e volta entre blocos de mato, para no encontro e sem mato do lado não dá", () => {
  const { host } = fakeHost();
  const map = host.world.maps.MAP_ROUTE1!;
  const grass = (x: number, y: number) => {
    const cell = cellAt(map, x, y);
    return cell !== undefined && cellEncounter(cell) === 1 && !cellCollision(cell);
  };
  // um bloco fora do mato com dois blocos de mato em linha do lado
  let edge: { x: number; y: number } | undefined;
  for (let y = 1; y < map.height - 2 && !edge; y++) {
    for (let x = 0; x < map.width && !edge; x++) {
      const cell = cellAt(map, x, y);
      if (cell !== undefined && !cellCollision(cell) && cellEncounter(cell) === 0 && grass(x, y + 1) && grass(x, y + 2)) edge = { x, y };
    }
  }
  assert.ok(edge, "a Route 1 tem beira de mato");
  place(host, "MAP_ROUTE1", edge.x, edge.y);
  const route = grassRoute(host, 10)!;
  assert.ok(route);
  assert.equal(route.path.length, 11);
  assert.ok(route.path.slice(1).every((node) => grass(node.x, node.y)), "depois do primeiro passo só pisa no mato");
  assert.notDeepEqual(route.path[1], route.path[2], "vai e volta entre dois blocos");
  assert.deepEqual(route.path[1], route.path[3]);
  // sem encontro (dado sempre alto): anda tudo e chega sem nada
  const quiet = walk(host, route, never);
  assert.equal(quiet.steps, 10);
  assert.equal(quiet.arrival.kind, "none");
  // com o dado baixo o Pokémon aparece no meio da rodada
  place(host, "MAP_ROUTE1", edge.x, edge.y);
  const found = walk(host, grassRoute(host, 10)!, zero);
  assert.equal(found.arrival.kind, "encounter");
  assert.ok(found.steps < 10);
  // Pallet Town não tem mato
  place(host, "MAP_PALLET_TOWN", 6, 8);
  assert.equal(grassRoute(host, 10), null);
});

test("checkpartymove: o ovo não conta, mesmo que tenha o golpe (ScrCmd_checkpartymove pula MON_DATA_IS_EGG)", async () => {
  const { host } = fakeHost();
  host.state.flags.push("FLAG_BADGE02_GET");
  place(host, "MAP_THREE_ISLAND_BERRY_FOREST", 23, 18, "up");
  host.state.vars.VAR_LAST_TALKED = "obj4";
  host.party = async () => [
    { id: 1, dex: 83, level: 5, egg: true, moves: ["cut"] },
    { id: 2, dex: 16, level: 10, moves: ["tackle"] },
  ];
  await startScript(host, "EventScript_CutTree", mapEntry);
  const said = host.state.frames.map((frame) => frame.text).join("\n");
  assert.doesNotMatch(said, /Quer usar Cut/, "sem ninguém de pé com o Cut, a árvore só é descrita");
  host.party = async () => [
    { id: 1, dex: 83, level: 5, egg: true, moves: ["cut"] },
    { id: 2, dex: 83, level: 20, moves: ["cut"] },
  ];
  host.state.frames = [];
  delete host.state.script;
  await startScript(host, "EventScript_CutTree", mapEntry);
  assert.equal(host.state.vars.VAR_RESULT, 1, "o Farfetch'd da segunda posição é quem corta");
});

test("Strength no menu: só a pé e com a pedra grande logo na frente (SetUpFieldMove_Strength)", () => {
  const { host } = fakeHost({ moves: { strength: "Machamp", surf: "Lapras" }, rods: [], items: [] });
  // Victory Road 1F: a pedra em (7, 18)
  place(host, "MAP_VICTORY_ROAD_1F", 7, 19, "up");
  assert.ok(fieldActions(host).some((action) => action.key === "f:strength"), "olhando para a pedra");
  place(host, "MAP_VICTORY_ROAD_1F", 7, 19, "left");
  assert.ok(!fieldActions(host).some((action) => action.key === "f:strength"), "de lado para a pedra não");
  place(host, "MAP_VICTORY_ROAD_1F", 7, 21, "up");
  assert.ok(!fieldActions(host).some((action) => action.key === "f:strength"), "longe da pedra não");
  place(host, "MAP_VICTORY_ROAD_1F", 7, 19, "up");
  host.state.surfing = true;
  assert.ok(!fieldActions(host).some((action) => action.key === "f:strength"), "surfando não");
});

test("Cut e Rock Smash no menu: com a árvore ou a pedra rachada logo na frente, ela some (SetUpFieldMove_Cut, SetUpFieldMove_RockSmash)", async () => {
  const { host } = fakeHost({ moves: { cut: "Farfetch'd", "rock-smash": "Geodude" }, rods: [], items: [] });
  host.rng = never;
  // Berry Forest: a árvore obj4 em (23, 17)
  place(host, "MAP_THREE_ISLAND_BERRY_FOREST", 23, 19, "up");
  assert.ok(!fieldActions(host).some((action) => action.key === "f:cut"), "longe da árvore não");
  place(host, "MAP_THREE_ISLAND_BERRY_FOREST", 23, 18, "up");
  assert.ok(fieldActions(host).some((action) => action.key === "f:cut"));
  await useFieldAction(host, "f:cut", never);
  assert.ok(!sceneObjects(host.world, host.state).some((object) => object.id === "obj4"), "a árvore foi cortada");
  // Cerulean Cave 1F: a pedra obj7 em (14, 20)
  place(host, "MAP_CERULEAN_CAVE_1F", 14, 21, "up");
  assert.ok(fieldActions(host).some((action) => action.key === "f:rock-smash"));
  await useFieldAction(host, "f:rock-smash", never);
  assert.ok(!sceneObjects(host.world, host.state).some((object) => object.id === "obj7"), "a pedra quebrou");
});

test("Fly e Teleport: valem surfando e na Safari Zone, e tiram o jogador da água e do modo Safari (Overworld_MapTypeAllowsTeleportAndFly)", async () => {
  const { host } = fakeHost({ moves: { teleport: "Abra", fly: "Pidgeot" }, rods: [], items: [] });
  host.state.respawn = "HEAL_LOCATION_VERMILION_CITY";
  host.state.flags.push("FLAG_WORLD_MAP_VERMILION_CITY", "FLAG_WORLD_MAP_FUCHSIA_CITY");
  place(host, "MAP_VERMILION_CITY", 7, 7, "left");
  host.state.surfing = true;
  const keys = fieldActions(host).map((action) => action.key);
  assert.ok(keys.includes("f:fly") && keys.includes("f:teleport"), "surfando aparecem");
  await useFieldAction(host, "f:teleport", zero);
  assert.equal(host.state.map, "MAP_VERMILION_CITY");
  assert.equal(host.state.surfing, undefined, "chega a pé");
  place(host, "MAP_SAFARI_ZONE_CENTER", 26, 30);
  host.state.flags.push("FLAG_SYS_SAFARI_MODE");
  host.state.vars.SLIDEDEX_SAFARI_BALLS = 20;
  assert.ok(fieldActions(host).some((action) => action.key === "f:fly"), "na Safari Zone (rota) aparece");
  assert.equal(await flyTo(host, "HEAL_LOCATION_FUCHSIA_CITY"), undefined);
  assert.equal(host.state.map, "MAP_FUCHSIA_CITY");
  assert.ok(!host.state.flags.includes("FLAG_SYS_SAFARI_MODE"), "o jogo Safari acaba");
});

test("Union Room: nenhum golpe de campo no menu (CursorCB_FieldMove com InUnionRoom)", () => {
  const { host } = fakeHost({ moves: { "sweet-scent": "Oddish" }, rods: [], items: [], shareHp: [{ move: "soft-boiled", user: { id: 1, name: "Chansey" }, targets: [{ id: 2, name: "Pikachu" }] }] });
  place(host, "MAP_ROUTE1", 10, 10);
  assert.deepEqual(fieldActions(host).map((action) => action.key).sort(), ["f:soft-boiled:1:2", "f:sweet-scent"]);
  place(host, "MAP_UNION_ROOM", 7, 10);
  assert.deepEqual(fieldActions(host), []);
});

test("fichas escondidas no Game Corner (ITEM_NONE): sem Coin Case ou com ele cheio ficam no chão, senão vão para o Coin Case (EventScript_TryPickUpHiddenCoins)", async () => {
  const { host, bag } = fakeHost({ moves: {}, rods: [], items: ["itemfinder"] });
  const corner = host.world.maps.MAP_CELADON_CITY_GAME_CORNER!;
  const index = corner.bgs.findIndex((entry) => entry.type === "hidden_item" && entry.item === "ITEM_NONE");
  const bg = corner.bgs[index]!;
  assert.equal(bg.quantity, 10);
  place(host, "MAP_CELADON_CITY_GAME_CORNER", bg.x, bg.y + 1, "up");
  const pick = async () => {
    host.state.frames = [];
    await arrive(host, { kind: "hidden", index });
    return host.state.frames.map((frame) => frame.text).join(" | ");
  };
  assert.match(await pick(), /encontrou 10 fichas!.*Não tem onde guardar/);
  assert.ok(!host.state.flags.includes(bg.flag!));
  host.state.flags.push("FLAG_GOT_COIN_CASE");
  host.state.vars.SLIDEDEX_COINS = 9995;
  assert.match(await pick(), /Coin Case está cheio/);
  assert.equal(host.state.vars.SLIDEDEX_COINS, 9995);
  assert.ok(!host.state.flags.includes(bg.flag!));
  host.state.vars.SLIDEDEX_COINS = 100;
  assert.match(await pick(), /encontrou 10 fichas!.*guardou as fichas no Coin Case/);
  assert.equal(host.state.vars.SLIDEDEX_COINS, 110);
  assert.ok(host.state.flags.includes(bg.flag!));
  assert.equal(bag.size, 0, "nada entra na mochila");
});
