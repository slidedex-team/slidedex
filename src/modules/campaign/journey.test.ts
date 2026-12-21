import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceJourney, canJourney, journeyBlocker, journeyClears, journeyOptions, journeyPlaces, journeyPreview, journeyStartBlocker, journeyStepMs, planJourney, predictJourney, routeNames } from "./journey.js";
import { arrive, mapEntry, sightLines } from "./engine.js";
import { scriptTrainer, setFlag, trainerFlag, type FieldParty, type ScriptHost } from "./script.js";
import { newGame, type FieldAbilities, type Journey } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld();

function fakeHost(abilities: FieldAbilities = { moves: {}, rods: [], items: [] }): ScriptHost {
  const state = newGame();
  // a história já passou do Oak em Pallet e do velhinho de Viridian
  state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN = 2;
  state.flags.push("FLAG_SYS_B_DASH");
  return {
    world,
    state,
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    abilities,
    itemName: (constant) => constant,
    speciesDex: (constant) => ({ SPECIES_PIDGEY: 16, SPECIES_RATTATA: 19 })[constant],
    speciesName: () => "?",
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [],
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

function atViridian(host: ScriptHost): void {
  const heal = world.healLocations.find((entry) => entry.id === "HEAL_LOCATION_VIRIDIAN_CITY")!;
  host.state.map = "MAP_VIRIDIAN_CITY";
  host.state.player = { x: heal.x, y: heal.y, facing: "down", elevation: 3 };
  host.state.session = { objects: {}, hidden: [], shown: [] };
}

function party(level = 100): FieldParty {
  return { mons: [{ id: 1, name: "Mew", level, hp: 300, poisoned: false }], friendshipTicks: 0 };
}

function toPallet(clock = 0): Journey {
  return { key: "h:PALLET_TOWN", label: "Pallet Town", map: "MAP_PALLET_TOWN", x: 6, y: 8, channelId: "c", guildId: null, clock, steps: 0, startedAt: clock };
}

test("Viagem: cada passo leva o mesmo que andar pelos botões (metade correndo ou surfando, um quarto de Bicycle)", () => {
  const route = world.maps.MAP_ROUTE1!;
  const state = newGame();
  assert.equal(journeyStepMs(route, state), 400);
  assert.equal(journeyStepMs(world.maps.MAP_PALLET_TOWN!, state), 300);
  state.flags.push("FLAG_SYS_B_DASH");
  assert.equal(journeyStepMs(route, state), 200);
  assert.equal(journeyStepMs(route, state, true), 200);
  state.flags.push("FLAG_GOT_BICYCLE");
  assert.equal(journeyStepMs(route, state), 100);
  // na caverna a Bicycle não anda: o jogador vai correndo
  assert.equal(journeyStepMs(world.maps.MAP_MT_MOON_1F!, state), 150);
});

test("Viagem: o caminho cruza mapas pelas divisas e pelas portarias (Viridian Forest até Pewter)", () => {
  const host = fakeHost();
  atViridian(host);
  const plan = planJourney(host, { map: "MAP_PEWTER_CITY" })!;
  assert.ok(plan, "dá para chegar em Pewter");
  assert.deepEqual(routeNames(plan.maps, world), ["Viridian City", "Route 2", "Viridian Forest", "Route 2", "Pewter City"]);
  assert.ok(plan.maps.includes("MAP_ROUTE2_VIRIDIAN_FOREST_SOUTH_ENTRANCE"), "passa pela portaria");
  // cada trecho começa onde o anterior termina e só o último não troca de mapa
  assert.deepEqual(plan.legs.map((leg) => leg.goal.arrival.kind).slice(-1), ["none"]);
  assert.ok(plan.legs.slice(0, -1).every((leg) => leg.goal.arrival.kind === "warp" || leg.goal.arrival.kind === "connection"));
  // atravessar a divisa é mais um passo
  const crossings = plan.legs.filter((leg) => leg.goal.arrival.kind === "connection").length;
  assert.equal(plan.steps, plan.legs.reduce((total, leg) => total + leg.steps, 0) + crossings);
  assert.ok(plan.ms >= plan.steps * 100 && plan.ms <= plan.steps * 200, "correndo, como andando pelos botões: 0,1 a 0,2 s por passo");
});

test("Viagem: antes de partir, a prévia mostra o que tem no caminho (treinadores, mato, Centros)", () => {
  const host = fakeHost();
  atViridian(host);
  const plan = planJourney(host, { map: "MAP_PEWTER_CITY" })!;
  const preview = journeyPreview(host, plan);
  assert.ok(preview.trainers.length >= 1, "algum Bug Catcher da Viridian Forest vê o caminho");
  assert.ok(preview.trainers.every((trainer) => trainer.map === "MAP_VIRIDIAN_FOREST"));
  assert.ok(preview.wildSteps > 0);
  assert.ok(preview.wildMaps.includes("MAP_VIRIDIAN_FOREST"));
  assert.deepEqual(preview.centers, ["Viridian City", "Pewter City"]);
  assert.deepEqual(preview.caves, []);
});

test("Viagem: trajeto alternativo, o Menos mato pisa menos no mato (um pouco mais longo) e a viagem guardada segue por ele", () => {
  const host = fakeHost();
  atViridian(host);
  const fast = planJourney(host, { map: "MAP_PEWTER_CITY" })!;
  const grassless = planJourney(host, { map: "MAP_PEWTER_CITY", via: "mato" })!;
  assert.ok(journeyPreview(host, grassless).wildSteps < journeyPreview(host, fast).wildSteps, "menos passos no mato");
  assert.ok(grassless.steps >= fast.steps, "o mais rápido continua o mais curto");
  const journey = { key: "MAP_PEWTER_CITY", label: "Pewter City", map: "MAP_PEWTER_CITY", channelId: "1", guildId: null, clock: 0, steps: 0, startedAt: 0, via: "mato" } as Journey;
  assert.equal(planJourney(host, journey)!.steps, grassless.steps, "a viagem guardada com o trajeto anda por ele");
});

test("Viagem: sem caminho, diz o golpe de campo que falta", () => {
  const host = fakeHost();
  host.state.map = "MAP_PALLET_TOWN";
  host.state.player = { x: 6, y: 8, facing: "down", elevation: 3 };
  assert.equal(planJourney(host, { map: "MAP_ROUTE21_NORTH" }), null);
  assert.match(journeyBlocker(host, { map: "MAP_ROUTE21_NORTH" }), /Falta Surf/);
});

test("Viagem: quem acabou de chegar em cima da saída volta por ela (a seta do Mt. Moon, TryArrowWarp; a escada, pisando de novo)", async () => {
  const host = fakeHost();
  const route4 = world.maps.MAP_ROUTE4!.warps.findIndex((warp) => warp.dest === "MAP_MT_MOON_1F");
  host.state.map = "MAP_ROUTE4";
  host.state.session = { objects: {}, hidden: [], shown: [] };
  await arrive(host, { kind: "warp", map: "MAP_MT_MOON_1F", warp: world.maps.MAP_ROUTE4!.warps[route4]!.destWarp });
  const exit = host.state.player;
  assert.equal(world.maps.MAP_MT_MOON_1F!.warps.some((warp) => warp.x === exit.x && warp.y === exit.y && warp.dest === "MAP_ROUTE4"), true);
  const out = planJourney(host, { map: "MAP_ROUTE4" });
  assert.deepEqual(out?.maps, ["MAP_MT_MOON_1F", "MAP_ROUTE4"]);
  assert.deepEqual(out!.legs[0]!.path.map(({ x, y }) => [x, y]), [[exit.x, exit.y]]);
  assert.equal(out!.legs[0]!.goal.facing, "down");
  const journey: Journey = { key: "r4", label: "Route 4", map: "MAP_ROUTE4", channelId: "c", guildId: null, clock: 0, steps: 0, startedAt: 0 };
  assert.deepEqual(await advanceJourney(host, journey, Infinity, party()), { kind: "arrived" });
  assert.equal(host.state.map, "MAP_ROUTE4");

  const ladder = world.maps.MAP_MT_MOON_1F!.warps.find((warp) => warp.dest === "MAP_MT_MOON_B1F")!;
  host.state.map = "MAP_MT_MOON_1F";
  host.state.player = { x: ladder.x, y: ladder.y, facing: "down", elevation: 3 };
  await arrive(host, { kind: "warp", map: "MAP_MT_MOON_B1F", warp: ladder.destWarp });
  const below = { x: host.state.player.x, y: host.state.player.y };
  const up = planJourney(host, { map: "MAP_MT_MOON_1F" });
  assert.deepEqual(up?.maps, ["MAP_MT_MOON_B1F", "MAP_MT_MOON_1F"]);
  const path = up!.legs[0]!.path;
  assert.equal(path.length, 3);
  assert.deepEqual([path[0], path[2]].map((node) => ({ x: node!.x, y: node!.y })), [below, below]);
});

test("Viagem: as salas do fundo do Lost Cave e o gelo do Icefall Cave dizem que ali é só andando", () => {
  const host = fakeHost({ moves: { surf: "Lapras" }, rods: [], items: [] });
  host.state.map = "MAP_FIVE_ISLAND_LOST_CAVE_ENTRANCE";
  const entrance = world.maps.MAP_FIVE_ISLAND_LOST_CAVE_ENTRANCE!.warps.find((warp) => warp.dest === "MAP_FIVE_ISLAND_RESORT_GORGEOUS")!;
  host.state.player = { x: entrance.x, y: entrance.y - 1, facing: "up", elevation: 3 };
  assert.equal(planJourney(host, { map: "MAP_FIVE_ISLAND_LOST_CAVE_ROOM10" }), null);
  assert.match(journeyBlocker(host, { map: "MAP_FIVE_ISLAND_LOST_CAVE_ROOM10" }), /labirinto.*andando/);
  assert.match(journeyBlocker(host, { map: "MAP_FOUR_ISLAND_ICEFALL_CAVE_B1F" }), /gelo fino que racha/);
});

test("Viagem: com Cut a viagem corta a árvore do caminho (o Ginásio de Vermilion), e sem caminho cita todos os golpes que abrem", async () => {
  const heal = world.healLocations.find((entry) => entry.id === "HEAL_LOCATION_VERMILION_CITY")!;
  const at = (host: ScriptHost) => {
    host.state.map = "MAP_VERMILION_CITY";
    host.state.player = { x: heal.x, y: heal.y, facing: "down", elevation: 3 };
    host.state.session = { objects: {}, hidden: [], shown: [] };
    return host;
  };
  const gym = { key: "p:VERMILION_CITY:14:26", label: "Ginásio", map: "MAP_VERMILION_CITY", x: 14, y: 26 };
  const plain = at(fakeHost());
  assert.equal(planJourney(plain, gym), null);
  assert.match(journeyBlocker(plain, gym), /^Falta Cut ou Surf na equipe \(qualquer um abre o caminho/);
  const cutter = at(fakeHost({ moves: { cut: "Bulbasaur" }, rods: [], items: [] }));
  const plan = planJourney(cutter, gym);
  assert.ok(plan, "com Cut dá para chegar");
  const cut = world.maps.MAP_VERMILION_CITY!.objects.find((object) => object.gfx === "OBJ_EVENT_GFX_CUT_TREE")!;
  const clears = journeyClears(cutter, plan);
  assert.equal(clears.length, 1, "o site some com a árvore quando o boneco chega nela");
  assert.equal(clears[0]!.id, cut.id);
  assert.ok(clears[0]!.t > 0 && clears[0]!.until === undefined, "no meio do caminho, e ela não volta (a viagem termina no mesmo mapa)");
  cutter.state.vars.VAR_REPEL_STEP_COUNT = 250;
  const journey = { ...gym, channelId: "c", guildId: null, clock: 0, steps: 0, startedAt: 0 } as Journey;
  assert.deepEqual(await advanceJourney(cutter, journey, Infinity, party()), { kind: "arrived" });
  const tree = world.maps.MAP_VERMILION_CITY!.objects.find((object) => object.gfx === "OBJ_EVENT_GFX_CUT_TREE")!;
  assert.ok(cutter.state.session.hidden.includes(tree.id), "a árvore foi cortada no caminho");
});

test("Viagem: o menu lista os lugares visitados que dá para alcançar, do mais perto ao mais longe", () => {
  const host = fakeHost();
  atViridian(host);
  host.state.flags.push("FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  host.state.visited = ["MAP_ROUTE1", "MAP_ROUTE22", "MAP_VIRIDIAN_CITY"];
  const places = journeyPlaces(host).map((place) => place.key);
  assert.deepEqual(places.sort(), ["h:PALLET_TOWN", "h:VIRIDIAN_CITY", "m:ROUTE1", "m:ROUTE22"]);
  const options = journeyOptions(host);
  // a cidade onde o jogador já está fica de fora
  assert.deepEqual(options.map((option) => option.place.key), ["m:ROUTE1", "m:ROUTE22", "h:PALLET_TOWN"]);
  assert.ok(options.every((option, index) => index === 0 || option.ms >= options[index - 1]!.ms));
});

test("Viagem: anda só os passos que o relógio deixa e chega no destino, marcando os mapas visitados", async () => {
  const host = fakeHost();
  atViridian(host);
  // Repel com o primeiro da equipe no nível 100: nenhum selvagem passa
  host.state.vars.VAR_REPEL_STEP_COUNT = 250;
  const field = party();
  const journey = toPallet();
  const plan = planJourney(host, journey)!;
  assert.equal(await advanceJourney(host, journey, 3000, field), undefined, "ainda andando");
  assert.ok(journey.steps > 5 && journey.steps < plan.steps, "só os passos que couberam em 3 s");
  assert.ok(journey.clock <= 3000 && journey.clock > 2500);
  const stop = await advanceJourney(host, journey, Infinity, field);
  assert.deepEqual(stop, { kind: "arrived" });
  assert.equal(host.state.map, "MAP_PALLET_TOWN");
  assert.deepEqual([host.state.player.x, host.state.player.y], [6, 8]);
  assert.equal(journey.steps, plan.steps);
  assert.equal(journey.clock, plan.ms);
  const walked = plan.legs.reduce((total, leg) => total + leg.steps, 0);
  assert.equal(host.state.vars.VAR_REPEL_STEP_COUNT, 250 - walked, "o Repel gasta um por passo dentro dos mapas");
  assert.ok(host.state.visited?.includes("MAP_ROUTE1"));
});

test("Viagem: sem Repel o mato da Route 1 para a viagem num encontro, e a previsão acerta a hora sem mexer no jogo", async () => {
  const host = fakeHost();
  atViridian(host);
  host.state.rng = { value: 0x1234, frame: 0 };
  const journey = toPallet(1_000_997);
  const before = JSON.stringify(host.state);
  const predicted = await predictJourney(host, journey, party(5), {}, () => undefined);
  assert.equal(JSON.stringify(host.state), before, "a previsão roda numa cópia");
  assert.equal(journey.steps, 0);
  const stop = await advanceJourney(host, journey, Infinity, party(5));
  assert.equal(stop?.kind, "event");
  assert.equal(stop?.kind === "event" && stop.arrival.kind, "encounter");
  assert.equal(host.state.map, "MAP_ROUTE1");
  assert.deepEqual(predicted.stop, stop);
  assert.equal(predicted.at, journey.clock, "a parada de verdade sai na hora prevista");
});

test("Viagem: o Repel que acaba no caminho para a viagem, ou é usado de novo se o jogador pediu", async () => {
  const host = fakeHost();
  atViridian(host);
  host.state.vars.VAR_REPEL_STEP_COUNT = 10;
  const stop = await advanceJourney(host, toPallet(), Infinity, party());
  assert.deepEqual(stop, { kind: "event", arrival: { kind: "repel" } });
  const again = fakeHost();
  atViridian(again);
  again.state.vars.VAR_REPEL_STEP_COUNT = 10;
  let used = 0;
  const journey = { ...toPallet(), repel: "repel" };
  const arrived = await advanceJourney(again, journey, Infinity, party(), { reuseRepel: async () => (++used, 100) });
  assert.deepEqual(arrived, { kind: "arrived" });
  assert.equal(used, 1);
});

test("Repel automático: sem pedir na viagem, o último Repel usado é usado de novo quando acaba (andando e viajando)", async () => {
  const host = fakeHost();
  atViridian(host);
  host.state.vars.VAR_REPEL_STEP_COUNT = 10;
  host.state.lastRepel = { item: "super-repel", steps: 200 };
  host.state.options = { autoRepel: true };
  const used: string[] = [];
  const arrived = await advanceJourney(host, toPallet(), Infinity, party(), { reuseRepel: async (item) => (used.push(item), 200) });
  assert.deepEqual(arrived, { kind: "arrived" });
  assert.deepEqual(used, ["super-repel"]);
  // andando pelos botões: o aviso do fim do Repel já usa outro
  const walking = fakeHost();
  const removed: string[] = [];
  walking.removeItem = async (constant) => (removed.push(constant), true);
  walking.state.lastRepel = { item: "super-repel", steps: 200 };
  walking.state.options = { autoRepel: true };
  await arrive(walking, { kind: "repel" });
  assert.deepEqual(removed, ["ITEM_SUPER_REPEL"]);
  assert.equal(walking.state.vars.VAR_REPEL_STEP_COUNT, 200);
  assert.match(walking.state.frames.at(-1)!.text, /usou outro ITEM_SUPER_REPEL/);
  // acabou o estoque: só avisa
  walking.removeItem = async () => false;
  walking.state.vars.VAR_REPEL_STEP_COUNT = 0;
  await arrive(walking, { kind: "repel" });
  assert.equal(walking.state.vars.VAR_REPEL_STEP_COUNT, 0);
  assert.match(walking.state.frames.at(-1)!.text, /Não há mais/);
  // desligado: nada é gasto
  const off = fakeHost();
  let spent = 0;
  off.removeItem = async () => (++spent, true);
  off.state.lastRepel = { item: "repel", steps: 100 };
  await arrive(off, { kind: "repel" });
  assert.equal(spent, 0);
});

test("Evitar treinadores: o caminho desvia da visão dos treinadores ainda não enfrentados e só passa pelos que não dá para evitar", () => {
  const seen = (host: ScriptHost, plan: NonNullable<ReturnType<typeof planJourney>>) => {
    const trainers = new Set<string>();
    for (const leg of plan.legs) {
      const state = leg.map === host.state.map ? host.state : { ...host.state, map: leg.map, session: { objects: {}, hidden: [], shown: [] } };
      const lines = [...sightLines({ world, state })];
      for (const node of leg.path.slice(1)) for (const tile of lines) if (tile.x === node.x && tile.y === node.y) trainers.add(leg.map + ":" + tile.object);
    }
    return [...trainers].sort();
  };
  const host = fakeHost();
  const pewter = world.healLocations.find((entry) => entry.id === "HEAL_LOCATION_PEWTER_CITY")!;
  host.state.map = "MAP_PEWTER_CITY";
  host.state.player = { x: pewter.x, y: pewter.y, facing: "down", elevation: 3 };
  const fast = planJourney(host, { map: "MAP_ROUTE4" })!;
  host.state.options = { dodgeTrainers: true };
  const dodging = planJourney(host, { map: "MAP_ROUTE4" })!;
  // Route 3: o caminho mais rápido passa na frente de 5 treinadores; desviando, só dos 3 que fecham a passagem
  assert.equal(seen(host, fast).length, 5);
  assert.deepEqual(seen(host, dodging), ["MAP_ROUTE3:obj3", "MAP_ROUTE3:obj5", "MAP_ROUTE3:obj8"]);
  assert.ok(dodging.steps > fast.steps && dodging.ms > fast.ms, "o desvio é mais longo, e o tempo mostrado é o de andar");
  // Viridian Forest: o Sammy vigia o único corredor, então continua no caminho
  const forest = fakeHost();
  atViridian(forest);
  forest.state.options = { dodgeTrainers: true };
  assert.deepEqual(seen(forest, planJourney(forest, { map: "MAP_PEWTER_CITY" })!), ["MAP_VIRIDIAN_FOREST:obj5"]);
});

test("Todos os treinadores: o caminho passa pela visão de cada treinador ainda não enfrentado da Route 3, sem os já vencidos, e termina no destino", async () => {
  const pewter = world.healLocations.find((entry) => entry.id === "HEAL_LOCATION_PEWTER_CITY")!;
  const host = fakeHost();
  host.state.map = "MAP_PEWTER_CITY";
  host.state.player = { x: pewter.x, y: pewter.y, facing: "down", elevation: 3 };
  // o guia do Ginásio de Pewter já falou com o jogador; Repel forte para nenhum selvagem parar a viagem
  host.state.vars.VAR_MAP_SCENE_PEWTER_CITY = 1;
  host.state.vars.VAR_REPEL_STEP_COUNT = 5000;
  const route3 = () => {
    const state = { ...host.state, map: "MAP_ROUTE3", session: { objects: {}, hidden: [], shown: [] } };
    const objects = new Set([...sightLines({ world, state })].map((seen) => seen.object));
    return world.maps.MAP_ROUTE3!.objects.filter((object) => objects.has(object.id)).map((object) => scriptTrainer(world, object.script)!).sort();
  };
  const all = route3();
  assert.equal(all.length, 8, "os 8 treinadores da Route 3 que ainda não lutaram");
  const fast = planJourney(host, { map: "MAP_ROUTE4" })!;
  const plan = planJourney(host, { map: "MAP_ROUTE4", via: "desafiar" })!;
  assert.ok(journeyPreview(host, fast).trainers.length < 8, "o mais rápido não passa por todos");
  assert.equal(journeyPreview(host, plan).trainers.length, 8, "passa na frente de todos");
  assert.ok(plan.steps > fast.steps, "um pouco mais longo que o mais rápido");
  assert.equal(plan.legs.at(-1)!.map, "MAP_ROUTE4", "termina no destino");
  assert.equal(plan.steps, plan.legs.reduce((total, leg) => total + leg.steps, 0) + plan.legs.filter((leg) => leg.goal.arrival.kind === "connection").length);
  // quem já foi vencido sai da lista
  const beaten = host.state.flags.slice();
  setFlag(host.state, trainerFlag(all[0]!));
  setFlag(host.state, trainerFlag(all[1]!));
  assert.equal(journeyPreview(host, planJourney(host, { map: "MAP_ROUTE4", via: "desafiar" })!).trainers.length, 6);
  host.state.flags = beaten;
  // andando: cada treinador para a viagem; vencido (a marca do jogo), o caminho é refeito e segue para o próximo
  const journey = { key: "m:ROUTE4", label: "Route 4", map: "MAP_ROUTE4", channelId: "c", guildId: null, clock: 0, steps: 0, startedAt: 0, via: "desafiar" } as Journey;
  const fought: string[] = [];
  let stop = await advanceJourney(host, journey, Infinity, party());
  while (stop?.kind === "event" && stop.arrival.kind === "trainer" && fought.length < 20) {
    const object = world.maps[host.state.map]!.objects.find((entry) => entry.id === (stop as { arrival: { object: string } }).arrival.object)!;
    const trainer = scriptTrainer(world, object.script)!;
    fought.push(trainer);
    setFlag(host.state, trainerFlag(trainer));
    stop = await advanceJourney(host, journey, Infinity, party());
  }
  assert.deepEqual(stop, { kind: "arrived" });
  assert.equal(host.state.map, "MAP_ROUTE4");
  assert.deepEqual(fought.sort(), all, "lutou com cada um, uma vez");
});

test("Todos os treinadores: sem ninguém para enfrentar no caminho, é o mesmo caminho do mais rápido", () => {
  const host = fakeHost();
  host.state.map = "MAP_PALLET_TOWN";
  host.state.player = { x: 6, y: 8, facing: "down", elevation: 3 };
  const fast = planJourney(host, { map: "MAP_VIRIDIAN_CITY" })!;
  const plan = planJourney(host, { map: "MAP_VIRIDIAN_CITY", via: "desafiar" })!;
  assert.equal(plan.steps, fast.steps);
  assert.equal(journeyPreview(host, plan).trainers.length, 0);
});

test("Viagem: entrar num mapa conta como visitado (rotas e cidades, não os prédios)", async () => {
  const host = fakeHost();
  await mapEntry.enterMap(host, "MAP_ROUTE1", 10, 10, "up");
  await mapEntry.enterMap(host, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", 7, 8, "up");
  assert.deepEqual(host.state.visited, ["MAP_ROUTE1"]);
});

test("viagem: quando não dá para começar, a mensagem diz por quê (casa, cena, Safari Zone, caverna escura)", () => {
  const host = fakeHost();
  atViridian(host);
  assert.equal(canJourney(host), true);
  host.state.map = "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F";
  assert.equal(canJourney(host), false);
  assert.match(journeyStartBlocker(host), /Saia para uma rua, rota ou caverna/);
  atViridian(host);
  host.state.script = { stack: [] };
  assert.match(journeyStartBlocker(host), /Termine a conversa ou a cena/);
  delete host.state.script;
  host.state.map = "MAP_SAFARI_ZONE_CENTER";
  host.state.flags.push("FLAG_SYS_SAFARI_MODE");
  assert.match(journeyStartBlocker(host), /Safari Zone/);
  host.state.flags = host.state.flags.filter((flag) => flag !== "FLAG_SYS_SAFARI_MODE");
  host.state.map = "MAP_ROCK_TUNNEL_1F";
  assert.equal(canJourney(host), false);
  assert.match(journeyStartBlocker(host), /Flash/);
});
