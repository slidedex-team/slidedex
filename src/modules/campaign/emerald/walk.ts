import { behaviorName, isWarp, type Destination, type Node, type Walker } from "../engine.js";
import { isSlippery, isSpinMat, PUSHES, sideBlocked } from "../hoennTiles.js";
import { getVar, loadTiles, mapScript, sceneObjects, setFlag, tableScript, type ScriptHost } from "../script.js";
import type { CampaignState, Facing } from "../state.js";
import { cellAt, cellCollision, cellElevation, isSurfable, liveCell, type World, type WorldMap } from "../world.js";
import { BACK_OF, FACINGS_ALL } from "./facing.js";
import { SS_TIDAL_MAX_STEPS } from "./films.js";
import { beyond, GATE_PUZZLES, pushGate } from "./gates.js";
import { furnitureDestinations, secretBaseStep } from "./decorEffects.js";
import { pikeDestinations } from "./pike.js";
import { pyramidDestinations } from "./pyramid.js";
import { recordCornerDestinations } from "./recordCorner.js";
import { secretBaseDestinations } from "./secretBase.js";
import { countStat } from "./tv.js";

/** Andar em Hoenn: as colisões do field_player_avatar.c e do bike.c do Emerald e o que cada passo faz (field_tasks.c). */

/** TRIGGER_RUN_IMMEDIATELY: o gatilho roda no próprio passo, sem parar o jogador (o clima do deserto, o do Mt. Pyre). */
export const RUN_NOW = "TRIGGER_RUN_IMMEDIATELY";

const JUMPS: Record<string, Facing> = { MB_JUMP_SOUTH: "down", MB_JUMP_NORTH: "up", MB_JUMP_WEST: "left", MB_JUMP_EAST: "right" };
/** MetatileBehavior_IsSurfableFishableWater: onde o Surf começa. */
const SURF_FROM = new Set(["MB_POND_WATER", "MB_OCEAN_WATER", "MB_INTERIOR_DEEP_WATER", "MB_DEEP_WATER", "MB_SOOTOPOLIS_DEEP_WATER", "MB_EASTWARD_CURRENT", "MB_WESTWARD_CURRENT", "MB_NORTHWARD_CURRENT", "MB_SOUTHWARD_CURRENT"]);
/** Onde só a Acro Bike passa (aos pulinhos) e os trilhos em que a Mach Bike também entra. */
const HOPS = new Set(["MB_BUMPY_SLOPE", "MB_ISOLATED_VERTICAL_RAIL", "MB_ISOLATED_HORIZONTAL_RAIL"]);
const RAILS: Record<string, readonly Facing[]> = { MB_VERTICAL_RAIL: ["up", "down"], MB_HORIZONTAL_RAIL: ["left", "right"] };
const DEFAULT_ELEVATION = 3;
const TRANSITION = 0;
const MULTI_LEVEL = 15;

const tilesOf = (host: Pick<Walker, "state">, map: WorldMap) => (host.state.map === map.id ? host.state.session.tiles : undefined);
const nameAt = (host: Walker, map: WorldMap, x: number, y: number) => {
  const cell = liveCell(map, tilesOf(host, map), x, y);
  return cell === undefined ? undefined : behaviorName(host.world, cell);
};

/** A bicicleta em que o jogador está agora: em Hoenn ele tem uma das duas, e pode descer dela. */
export function bikeOf(map: Pick<WorldMap, "allowCycling" | "type"> | undefined, state: Pick<CampaignState, "bike" | "bikeOff" | "surfing">): "mach" | "acro" | undefined {
  if (!map?.allowCycling || map.type === "MAP_TYPE_UNDERWATER" || state.surfing || state.bikeOff) return undefined;
  return state.bike;
}

/** IsElevationMismatchAt */
const mismatch = (from: number, to: number) => from !== TRANSITION && to !== TRANSITION && to !== MULTI_LEVEL && to !== from;

/** ObjectEventUpdateElevation: na ponte (15), entrando ou saindo dela, a altura não muda. */
const elevationAfter = (from: number, left: number | undefined, entered: number) => (entered === MULTI_LEVEL || left === MULTI_LEVEL ? from : entered);

/** DoesObjectCollideWithObjectAt: quem está em outra altura (em cima ou embaixo da ponte) não fica no caminho. */
function someoneAt(host: Walker, map: WorldMap, x: number, y: number, z: number): boolean {
  return (host.objects ?? sceneObjects(host.world, host.state)).some((object) => {
    if (object.x !== x || object.y !== y) return false;
    const ground = cellAt(map, x, y);
    const tile = ground === undefined ? TRANSITION : cellElevation(ground);
    const own = tile !== TRANSITION && tile !== MULTI_LEVEL ? tile : (map.objects.find((entry) => entry.id === object.id)?.elevation ?? TRANSITION);
    return own === TRANSITION || z === TRANSITION || own === z;
  });
}

/** Um passo (CheckForPlayerAvatarCollision, com o Surf, a Waterfall, os degraus, as portas, os trilhos e as rampas). */
export function emeraldStepOnce(host: Walker, map: WorldMap, from: Node, facing: Facing): { node: Node; cost: number } | null {
  const { world, state } = host;
  const target = beyond(from, facing);
  const tiles = tilesOf(host, map);
  const cell = liveCell(map, tiles, target.x, target.y);
  if (cell === undefined) return null;
  const name = behaviorName(world, cell) ?? "";
  const fromCell = liveCell(map, tiles, from.x, from.y);
  const fromName = fromCell === undefined ? undefined : behaviorName(world, fromCell);
  const left = fromCell === undefined ? undefined : cellElevation(fromCell);
  const height = cellElevation(cell);
  const z = elevationAfter(from.z, left, height);
  const under = map.type === "MAP_TYPE_UNDERWATER";
  // TryDoorWarp: a porta que abre só se entra andando para cima
  if (name === "MB_ANIMATED_DOOR" && isWarp(map, target.x, target.y, host)) return facing === "up" ? { node: { ...target, z: from.z }, cost: 1 } : null;
  if (JUMPS[name] === facing && !from.water) {
    const land = beyond(target, facing);
    const landCell = liveCell(map, tiles, land.x, land.y);
    if (landCell === undefined || cellCollision(landCell)) return null;
    const landed = elevationAfter(from.z, height, cellElevation(landCell));
    return someoneAt(host, map, land.x, land.y, landed) ? null : { node: { ...land, z: landed }, cost: 2 };
  }
  if (cellCollision(cell) || sideBlocked(fromName, name, facing)) return null;
  if (someoneAt(host, map, target.x, target.y, from.z)) return null;
  if (under) return mismatch(from.z, height) ? null : { node: { ...target, z, water: true }, cost: 1 };
  if (from.water) {
    // CanStopSurfing: a margem é a altura 3; sem mudar de altura (embaixo da ponte) o jogador segue na água
    if (mismatch(from.z, height)) return height === DEFAULT_ELEVATION ? { node: { ...target, z: DEFAULT_ELEVATION }, cost: 1 } : null;
    if (name !== "MB_WATERFALL") return { node: { ...target, z, water: true }, cost: 1 };
    // a cachoeira: para cima com Waterfall, para baixo a água leva
    if (facing === "up" && !host.abilities?.moves.waterfall) return null;
    if (facing !== "up" && facing !== "down") return null;
    let spot = target;
    let cost = 1;
    while (nameAt(host, map, spot.x, spot.y) === "MB_WATERFALL") {
      spot = beyond(spot, facing);
      cost++;
    }
    const end = liveCell(map, tiles, spot.x, spot.y);
    if (end === undefined || cellCollision(end) || !isSurfable(world, end)) return null;
    return { node: { ...spot, z: cellElevation(end) || from.z, water: true }, cost };
  }
  if (mismatch(from.z, height) || (isSurfable(world, cell) && from.z === TRANSITION)) {
    // IsPlayerFacingSurfableFishableWater
    const surfs = SURF_FROM.has(name) && Boolean(host.abilities?.moves.surf) && (from.z === DEFAULT_ELEVATION || from.z === TRANSITION);
    return surfs ? { node: { ...target, z: height, water: true }, cost: 1 } : null;
  }
  // o portão giratório não entra no caminho: empurrar é uma escolha do menu (emeraldDestinations)
  if (GATE_PUZZLES[map.id] && pushGate(state, map, target.x, target.y, facing)) return null;
  const bike = bikeOf(map, state);
  if (HOPS.has(name) && bike !== "acro") return null;
  if (RAILS[name] && !bike) return null;
  if (bike === "mach" && fromName && RAILS[fromName] && !RAILS[fromName]!.includes(facing)) return null;
  if (name === "MB_MUDDY_SLOPE" && facing === "up" && bike !== "mach") return null;
  // sem a Mach Bike o chão rachado cede na hora; o gelo rachado quebra: o caminho só passa por eles se não houver outro
  const falls = name === "MB_CRACKED_ICE" || name === "MB_CRACKED_FLOOR_HOLE" || (name === "MB_CRACKED_FLOOR" && bike !== "mach");
  return { node: { ...target, z }, cost: falls ? 101 : 1 };
}

/** O tapete giratório da Trainer Hill e das Secret Bases neste bloco. */
export const spinMatAt = (host: Walker, map: WorldMap, x: number, y: number): boolean => Boolean(host.state.region) && isSpinMat(nameAt(host, map, x, y));

/** ForcedMovement_*: o gelo, o chão liso, o que empurra para um lado e a rampa de lama levam o jogador até parar. */
export function emeraldGlide(host: Walker, map: WorldMap, start: { node: Node; cost: number }, facing: Facing): { node: Node; cost: number } {
  let { node, cost } = start;
  let direction = facing;
  const via: Node[] = [];
  for (let guard = 0; guard < map.width * map.height; guard++) {
    if (isWarp(map, node.x, node.y, host)) break;
    const name = nameAt(host, map, node.x, node.y);
    const push = name ? PUSHES[name] : undefined;
    // na lama, de Mach Bike em velocidade máxima, o jogador segue subindo
    const climbs = name === "MB_MUDDY_SLOPE" && direction === "up" && bikeOf(map, host.state) === "mach";
    if (push && !climbs) direction = push;
    else if (!push && !isSlippery(name)) break;
    const next = emeraldStepOnce(host, map, node, direction);
    if (!next || next.node.water || via.some((seen) => seen.x === next.node.x && seen.y === next.node.y)) break;
    via.push(node);
    node = next.node;
    cost += next.cost;
  }
  return via.length ? { node: { ...node, via: via.map(({ via: _, ...rest }) => rest) }, cost } : start;
}

const CRACKED_FLOOR_STEPS = 3;

/** Os scripts de TRIGGER_RUN_IMMEDIATELY só mexem em clima e variáveis (e olham para que lado o jogador está). */
function runNow(host: ScriptHost, label: string, facing: Facing): void {
  const { state, world } = host;
  for (const [op, ...args] of world.scripts.scripts[label] ?? []) {
    if (op === "setweather") state.session.weather = args[0]!;
    else if (op === "setvar") state.vars[args[0]!] = Number(args[1]);
    else if (op === "setflag" || op === "clearflag") setFlag(state, args[0]!, op === "setflag");
    else if (op === "incrementgamestat") {
      countStat(state, args[0]!.replace(/^GAME_STAT_/, ""));
    } else if (op === "goto_if_eq" && args[1] === "DIR_SOUTH" && facing === "down") return runNow(host, args[2]!, facing);
    else if (op === "end" || op === "return") return;
  }
}

const count = (state: CampaignState, name: string) => Number(state.vars[name] ?? 0) || 0;

/** O que o passo muda no chão: a cinza, o gelo do Ginásio de Sootopolis, o chão rachado e as decorações da Secret Base. */
export function emeraldTile(host: ScriptHost, map: WorldMap, at: { x: number; y: number }, facing: Facing): void {
  const { state } = host;
  secretBaseStep(host, at);
  for (const coord of map.coords) {
    if (coord.var === RUN_NOW && coord.x === at.x && coord.y === at.y && (coord.elevation === 0 || coord.elevation === state.player.elevation)) runNow(host, coord.script, facing);
  }
  const tiles = (state.session.tiles ??= {});
  const key = at.x + "," + at.y;
  const cracks = state.session.cracks;
  if (cracks) {
    for (const crack of cracks) if (--crack.left === 0) tiles[crack.x + "," + crack.y] = { metatile: hole(map), collision: 0 };
    state.session.cracks = cracks.filter((crack) => crack.left > 0);
  }
  switch (nameAt(host, map, at.x, at.y)) {
    case "MB_ASHGRASS":
      // AshGrassPerStepCallback: a cinza sai do mato e vai para a Soot Sack
      tiles[key] = { metatile: map.metatiles?.METATILE_Fallarbor_NormalGrass ? "METATILE_Fallarbor_NormalGrass" : "METATILE_Lavaridge_NormalGrass", collision: 0 };
      if (count(state, "VAR_GLASS_WORKSHOP_STATE") > 0) state.vars.VAR_ASH_GATHER_COUNT = Math.min(9999, count(state, "VAR_ASH_GATHER_COUNT") + 1);
      break;
    case "MB_THIN_ICE":
      state.vars.VAR_ICE_STEP_COUNT = count(state, "VAR_ICE_STEP_COUNT") + 1;
      tiles[key] = { metatile: "METATILE_SootopolisGym_Ice_Cracked", collision: 0 };
      break;
    case "MB_CRACKED_ICE":
      state.vars.VAR_ICE_STEP_COUNT = 0;
      tiles[key] = { metatile: "METATILE_SootopolisGym_Ice_Broken", collision: 0 };
      break;
    case "MB_CRACKED_FLOOR_HOLE":
      state.vars.VAR_ICE_STEP_COUNT = 0;
      break;
    case "MB_CRACKED_FLOOR":
      if (bikeOf(map, state) !== "mach") state.vars.VAR_ICE_STEP_COUNT = 0;
      (state.session.cracks ??= []).push({ x: at.x, y: at.y, left: CRACKED_FLOOR_STEPS });
      break;
  }
}

const hole = (map: WorldMap) => (map.metatiles?.METATILE_Cave_CrackedFloor_Hole ? "METATILE_Cave_CrackedFloor_Hole" : "METATILE_Pacifidlog_SkyPillar_CrackedFloor_Hole");

/** No Emerald o ON_FRAME roda a cada quadro: um passo que muda a variável dele já começa a cena. */
export function frameScript(host: ScriptHost, map: WorldMap): string | undefined {
  return tableScript(host, mapScript(host.world, map, "MAP_SCRIPT_ON_FRAME_TABLE"));
}

const OUTSIDE = new Set(["MAP_TYPE_TOWN", "MAP_TYPE_CITY", "MAP_TYPE_ROUTE", "MAP_TYPE_OCEAN_ROUTE"]);
/** ShouldDo*Call: a ligação que chega depois de tantos passos ao ar livre com a flag ligada. */
const CALLS: readonly [flag: string, counter: string, steps: number, script: string][] = [
  ["FLAG_ENABLE_FIRST_WALLY_POKENAV_CALL", "VAR_WALLY_CALL_STEP_COUNTER", 250, "MauvilleCity_EventScript_RegisterWallyCall"],
  ["FLAG_SCOTT_CALL_FORTREE_GYM", "VAR_SCOTT_FORTREE_CALL_STEP_COUNTER", 10, "Route119_EventScript_ScottWonAtFortreeGymCall"],
  ["FLAG_SCOTT_CALL_BATTLE_FRONTIER", "VAR_SCOTT_BF_CALL_STEP_COUNTER", 10, "LittlerootTown_ProfessorBirchsLab_EventScript_ScottAboardSSTidalCall"],
  ["FLAG_ENABLE_ROXANNE_FIRST_CALL", "VAR_ROXANNE_CALL_STEP_COUNTER", 250, "RustboroCity_Gym_EventScript_RegisterRoxanne"],
  ["FLAG_DEFEATED_MAGMA_SPACE_CENTER", "VAR_RIVAL_RAYQUAZA_CALL_STEP_COUNTER", 250, "MossdeepCity_SpaceCenter_2F_EventScript_RivalRayquazaCall"],
];

/** sRegicePathCoords (braille_puzzles.c): a volta que o jogador dá encostado na parede da Island Cave. */
const REGICE_PATH: readonly (readonly [number, number])[] = [
  [4, 21], [5, 21], [6, 21], [7, 21], [8, 21], [9, 21], [10, 21], [11, 21], [12, 21], [12, 22], [12, 23], [13, 23], [13, 24], [13, 25], [13, 26], [13, 27], [12, 27], [12, 28],
  [4, 29], [5, 29], [6, 29], [7, 29], [8, 29], [9, 29], [10, 29], [11, 29], [12, 29], [4, 28], [4, 27], [3, 27], [3, 26], [3, 25], [3, 24], [3, 23], [4, 23], [4, 22],
];
const REGICE_VARS = ["VAR_REGICE_STEPS_1", "VAR_REGICE_STEPS_2", "VAR_REGICE_STEPS_3"] as const;

/** ShouldDoBrailleRegicePuzzle: a volta inteira sem sair da parede abre a porta. */
function regiceLap(state: CampaignState): boolean {
  const on = (flag: string) => state.flags.includes(flag);
  if (state.map !== "MAP_ISLAND_CAVE" || on("FLAG_SYS_BRAILLE_REGICE_COMPLETED") || !on("FLAG_TEMP_REGICE_PUZZLE_STARTED") || on("FLAG_TEMP_REGICE_PUZZLE_FAILED")) return false;
  const at = REGICE_PATH.findIndex(([x, y]) => x === state.player.x && y === state.player.y);
  if (at < 0) {
    setFlag(state, "FLAG_TEMP_REGICE_PUZZLE_FAILED");
    setFlag(state, "FLAG_TEMP_REGICE_PUZZLE_STARTED", false);
    return false;
  }
  const slot = REGICE_VARS[at >> 4]!;
  state.vars[slot] = count(state, slot) | (1 << (at & 15));
  return count(state, REGICE_VARS[0]) === 0xffff && count(state, REGICE_VARS[1]) === 0xffff && count(state, REGICE_VARS[2]) === 0xf && state.player.x === 8 && state.player.y === 21;
}

/** TryStartStepCountScript: o que os passos contam e o script que começa quando a conta fecha. */
export function emeraldStepScript(state: CampaignState, map: WorldMap): string | undefined {
  if (map.id === "MAP_FARAWAY_ISLAND_INTERIOR") {
    const steps = count(state, "VAR_FARAWAY_ISLAND_STEP_COUNTER") + 1;
    state.vars.VAR_FARAWAY_ISLAND_STEP_COUNTER = steps >= 9999 ? 0 : steps;
  }
  if (regiceLap(state)) return "IslandCave_EventScript_OpenRegiEntrance";
  if (OUTSIDE.has(map.type)) {
    for (const [flag, counter, steps, script] of CALLS) {
      if (!state.flags.includes(flag)) continue;
      state.vars[counter] = count(state, counter) + 1;
      if (count(state, counter) >= steps) return script;
    }
  }
  if (state.flags.includes("FLAG_SYS_CRUISE_MODE")) {
    state.vars.VAR_CRUISE_STEP_COUNT = count(state, "VAR_CRUISE_STEP_COUNT") + 1;
    if (count(state, "VAR_CRUISE_STEP_COUNT") >= SS_TIDAL_MAX_STEPS) return "SSTidalCorridor_EventScript_ReachedStepCount";
  }
  return undefined;
}

/** MetatileBehavior_IsDiveable e IsUnableToEmerge */
const DIVES = new Set(["MB_INTERIOR_DEEP_WATER", "MB_DEEP_WATER", "MB_SOOTOPOLIS_DEEP_WATER"]);
const STAYS_UNDER = new Set(["MB_NO_SURFACING", "MB_SEAWEED_NO_SURFACING"]);

/** GetInteractedMetatileScript: o que o próprio bloco faz quando o jogador fala com ele. */
const TILE_SCRIPTS: Record<string, [script: string, label: string, emoji: string, north?: true]> = {
  MB_TELEVISION: ["EventScript_TV", "Televisão", "📺", true],
  MB_CLOSED_SOOTOPOLIS_DOOR: ["EventScript_ClosedSootopolisDoor", "Porta fechada", "🚪"],
  MB_SKY_PILLAR_CLOSED_DOOR: ["SkyPillar_Outside_EventScript_ClosedDoor", "Porta da Sky Pillar", "🚪"],
  MB_CABLE_BOX_RESULTS_1: ["EventScript_CableBoxResults", "Resultados das batalhas", "📋"],
  MB_CABLE_BOX_RESULTS_2: ["EventScript_CableBoxResults", "Resultados das batalhas", "📋", true],
  MB_WIRELESS_BOX_RESULTS: ["EventScript_WirelessBoxResults", "Monitor da comunicação sem fio", "📡", true],
  MB_POKEBLOCK_FEEDER: ["EventScript_PokeBlockFeeder", "Comedouro de Pokéblock", "🍬"],
  MB_TRICK_HOUSE_PUZZLE_DOOR: ["Route110_TrickHousePuzzle_EventScript_Door", "Porta trancada", "🚪"],
  MB_REGION_MAP: ["EventScript_RegionMap", "Mapa de Hoenn", "🗺️"],
  MB_RUNNING_SHOES_INSTRUCTION: ["EventScript_RunningShoesManual", "Manual dos Running Shoes", "👟"],
  MB_PICTURE_BOOK_SHELF: ["EventScript_PictureBookShelf", "Estante de livros ilustrados", "📚"],
  MB_BOOKSHELF: ["EventScript_BookShelf", "Estante", "📚"],
  MB_POKEMON_CENTER_BOOKSHELF: ["EventScript_PokemonCenterBookShelf", "Estante", "📚"],
  MB_VASE: ["EventScript_Vase", "Vaso", "🏺"],
  MB_TRASH_CAN: ["EventScript_EmptyTrashCan", "Lixeira", "🗑️"],
  MB_SHOP_SHELF: ["EventScript_ShopShelf", "Prateleira", "🛒"],
  MB_BLUEPRINT: ["EventScript_Blueprint", "Planta de um projeto", "📐"],
  MB_QUESTIONNAIRE: ["EventScript_Questionnaire", "Questionário", "📝"],
  MB_TRAINER_HILL_TIMER: ["EventScript_TrainerHillTimer", "Cronômetro", "⏱️"],
  MB_SECRET_BASE_SAND_ORNAMENT: ["SecretBase_EventScript_SandOrnament", "Tocar no enfeite de areia", "🏖️"],
  MB_SECRET_BASE_TV_SHIELD: ["SecretBase_EventScript_ShieldOrToyTV", "Examinar a decoração", "🔍"],
  MB_SECRET_BASE_PC: ["SecretBase_EventScript_PC", "PC da Secret Base", "💻"],
  MB_SECRET_BASE_REGISTER_PC: ["SecretBase_EventScript_RecordMixingPC", "PC da Secret Base", "💻"],
};

const SIDES: Record<Facing, string> = { up: "norte", down: "sul", left: "oeste", right: "leste" };

/** O que só existe em Hoenn no menu do mapa: os blocos com script, mergulhar e subir, e os portões giratórios. */
export function emeraldDestinations(host: Walker): Destination[] {
  const { world, state } = host;
  const map = world.maps[state.map]!;
  const result: Destination[] = [];
  const groups = new Map<string, Destination>();
  const dive: Destination["goals"] = [];
  const under = map.type === "MAP_TYPE_UNDERWATER";
  const beyondDive = world.maps[(under ? map.emerge : map.dive) ?? ""];
  const divable = under || (Boolean(host.abilities?.moves.dive) && Boolean(map.dive ?? state.diveWarp));
  for (let index = 0; index < map.cells.length; index++) {
    const x = index % map.width;
    const y = Math.floor(index / map.width);
    const cell = liveCell(map, state.session.tiles, x, y)!;
    const name = behaviorName(world, cell) ?? "";
    if (divable && !cellCollision(cell) && (under ? !STAYS_UNDER.has(name) : DIVES.has(name))) {
      const there = beyondDive ? cellAt(beyondDive, x, y) : undefined;
      if (!beyondDive || (there !== undefined && !cellCollision(there))) dive.push({ x, y, facing: state.player.facing, arrival: { kind: "dive" } });
    }
    const tile = TILE_SCRIPTS[name];
    if (!tile || map.bgs.some((bg) => bg.x === x && bg.y === y && bg.script)) continue;
    const [script, label, emoji, north] = tile;
    if (!world.scripts.scripts[script]) continue;
    const goals: Destination["goals"] = FACINGS_ALL.filter((facing) => !north || facing === "up").map((facing) => ({ ...beyond({ x, y }, BACK_OF[facing]), facing, arrival: { kind: "script", label: script } }));
    const known = groups.get(script);
    if (known) {
      known.goals.push(...goals);
      known.targets.push({ x, y });
      continue;
    }
    const destination: Destination = { key: "m:" + script, label, emoji, goals, targets: [{ x, y }] };
    groups.set(script, destination);
    result.push(destination);
  }
  if (dive.length) result.push({ key: "dive", label: under ? "Voltar à superfície" : "Mergulhar", emoji: under ? "🌊" : "🤿", goals: dive, targets: dive.map(({ x, y }) => ({ x, y })) });
  if (GATE_PUZZLES[map.id]) result.push(...gateDestinations(host, map));
  result.push(...switchDestinations(host, map), ...sceneDestinations(host, map), ...fallDestinations(host, map));
  result.push(...secretBaseDestinations(host), ...furnitureDestinations(host), ...recordCornerDestinations(host), ...pikeDestinations(host), ...pyramidDestinations(host));
  return result;
}

const SWITCH_COLORS: Record<string, string> = { Yellow: "amarelo", Blue: "azul", Green: "verde", Purple: "roxo", Red: "vermelho" };

const SWITCH_SCRIPT = /_(Yellow|Blue|Green|Purple|Red)?(?:FloorSwitch|Switch|Button)(\d)?$/;
const looseSwitch = (state: CampaignState, trigger: WorldMap["coords"][number]) => SWITCH_SCRIPT.test(trigger.script) && String(state.vars[trigger.var] ?? 0) === trigger.value;

/** Um interruptor ainda solto: o caminho para outro lugar não passa por cima dele. */
export const switchAt = (host: Walker, map: WorldMap, x: number, y: number): boolean => Boolean(host.state.region) && map.coords.some((trigger) => trigger.x === x && trigger.y === y && looseSwitch(host.state, trigger));

/** Quem fecha o caminho e só sai quando o jogador pisa no gatilho (os Aqua da Route 121): o gatilho vira destino, porque atrás deles nada está ao alcance. */
function sceneDestinations(host: Walker, map: WorldMap): Destination[] {
  const { world, state } = host;
  const standing = new Set(sceneObjects(world, state).map((object) => object.id));
  const scenes = new Map<string, Destination>();
  for (const { x, y, script, var: name, value } of map.coords) {
    if (name === "0" || name === RUN_NOW || SWITCH_SCRIPT.test(script) || String(getVar(state, name)) !== String(Number(value))) continue;
    if (!world.scripts.scripts[script]?.some(([command, target]) => command === "removeobject" && standing.has(String(target)))) continue;
    const scene = scenes.get(script) ?? { key: "t:" + script, label: "Seguir em frente", emoji: "👣", goals: [], targets: [] };
    scene.goals.push({ x, y, facing: state.player.facing, arrival: { kind: "script", label: script } });
    scene.targets.push({ x, y });
    scenes.set(script, scene);
  }
  return [...scenes.values()];
}

/** O chão rachado: a pé, ou parando a Mach Bike em cima dele, cai no andar de baixo no mesmo lugar. Um destino por pedaço do andar de baixo, que é o que muda para o jogador. */
function fallDestinations(host: Walker, map: WorldMap): Destination[] {
  const { world, state } = host;
  const below = state.holeWarp ? world.maps[state.holeWarp.map] : undefined;
  if (!below) return [];
  const tiles = loadTiles(world, state, below);
  const open = (x: number, y: number) => {
    const cell = liveCell(below, tiles, x, y);
    return cell !== undefined && !cellCollision(cell);
  };
  const areas = new Map<string, Destination>();
  const areaOf = new Map<string, Destination>();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const name = nameAt(host, map, x, y);
      if ((name !== "MB_CRACKED_FLOOR" && name !== "MB_CRACKED_FLOOR_HOLE") || !open(x, y)) continue;
      let area = areaOf.get(x + "," + y);
      if (!area) {
        area = { key: "fall:" + x + "," + y, label: "Cair pelo chão rachado", emoji: "🕳️", goals: [], targets: [] };
        areas.set(area.key, area);
        const queue = [{ x, y }];
        areaOf.set(x + "," + y, area);
        for (let at = queue.pop(); at; at = queue.pop()) {
          for (const facing of FACINGS_ALL) {
            const next = beyond(at, facing);
            if (!open(next.x, next.y) || areaOf.has(next.x + "," + next.y)) continue;
            areaOf.set(next.x + "," + next.y, area);
            queue.push(next);
          }
        }
      }
      area.goals.push({ x, y, facing: state.player.facing, arrival: { kind: "script", label: "EventScript_FallDownHole" } });
      area.targets.push({ x, y });
    }
  }
  return [...areas.values()];
}

/** Os interruptores do chão (Mauville, Mossdeep, New Mauville e a Trick House): um coord_event que só vale ainda solto. */
function switchDestinations(host: Walker, map: WorldMap): Destination[] {
  const { state } = host;
  return map.coords.flatMap((trigger): Destination[] => {
    const name = SWITCH_SCRIPT.exec(trigger.script);
    if (!name || !looseSwitch(state, trigger)) return [];
    const label = "Pisar no interruptor" + (name[1] ? " " + SWITCH_COLORS[name[1]] : name[2] ? " " + name[2] : "");
    const { x, y } = trigger;
    // já em cima dele: sai para o lado e pisa de novo
    const goals: Destination["goals"] =
      x === state.player.x && y === state.player.y
        ? FACINGS_ALL.map((facing) => ({ ...beyond({ x, y }, BACK_OF[facing]), facing, arrival: { kind: "script" as const, label: trigger.script, onto: true as const } })).filter((goal) => emeraldStepOnce(host, map, { x: goal.x, y: goal.y, z: DEFAULT_ELEVATION }, goal.facing))
        : [{ x, y, facing: state.player.facing, arrival: { kind: "script", label: trigger.script } }];
    return goals.length ? [{ key: "t:" + x + "," + y, label, emoji: "🔘", goals, targets: [{ x, y }] }] : [];
  });
}

/** Empurrar um braço do portão: o jogador entra no bloco dele e o portão gira. */
function gateDestinations(host: Walker, map: WorldMap): Destination[] {
  const result: Destination[] = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      for (const facing of FACINGS_ALL) {
        const target = beyond({ x, y }, facing);
        const turned = pushGate(host.state, map, target.x, target.y, facing);
        if (!turned || turned === "stuck") continue;
        const cell = cellAt(map, target.x, target.y);
        if (cell === undefined || cellCollision(cell) || someoneAt(host, map, target.x, target.y, DEFAULT_ELEVATION)) continue;
        result.push({ key: "gate:" + x + "," + y + ":" + facing, label: "Empurrar o portão para o " + SIDES[facing], emoji: "🚧", goals: [{ x, y, facing, arrival: { kind: "gate" } }], x, targets: [target] });
      }
    }
  }
  return result;
}

/** Empurra o portão à frente e entra no lugar do braço. Devolve falso se ele não gira. */
export function turnGate(host: ScriptHost, map: WorldMap): boolean {
  const { state } = host;
  const target = beyond(state.player, state.player.facing);
  const turned = pushGate(state, map, target.x, target.y, state.player.facing);
  if (!turned || turned === "stuck") return false;
  state.session.gates = [...turned];
  state.player = { ...state.player, ...target };
  return true;
}

/** Quebra-cabeças em que cada passo conta: as setas do menu andam um bloco por vez. */
export function stepByStep(world: World, map: WorldMap): boolean {
  if (GATE_PUZZLES[map.id]) return true;
  return world.region === "hoenn" && (map.id === "MAP_ISLAND_CAVE" || map.id === "MAP_SOOTOPOLIS_CITY_GYM_1F");
}

/** SetDiveWarp: o mapa de baixo (ou de cima) no mesmo bloco, ou o do setdivewarp. */
export function diveTarget(host: Pick<ScriptHost, "state">, map: WorldMap): { map: string; x: number; y: number } | undefined {
  const { state } = host;
  const linked = map.type === "MAP_TYPE_UNDERWATER" ? map.emerge : map.dive;
  return linked ? { map: linked, x: state.player.x, y: state.player.y } : state.diveWarp;
}
