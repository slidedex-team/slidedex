import { BELIAL_GFX } from "../../domain/belial.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { cryptoRng, random16, randomCall } from "../../domain/pokemon/rng.js";
import { rollOffspringPersonality } from "../../domain/pokemon/egg.js";
import {
  biking,
  BLACK_FLUTE_FLAG,
  continueScript,
  fluteMod,
  WHITE_FLUTE_FLAG,
  wildEncounterRate,
  dynamicWarp,
  SAFARI_FLAG,
  currentMap,
  facingBetween,
  formatText,
  getVar,
  hasFlag,
  ICEFALL_CAVE_ICE_COORDS,
  ICEFALL_CAVE_ICE_MAP,
  mapScript,
  objectPosition,
  objectVisible,
  opposite,
  pushScriptText,
  runSilently,
  sceneObjects,
  setFlag,
  scriptTrainer,
  isDoubleTrainerScript,
  joinTrainerBattle,
  snapshot,
  startScript,
  recordMove,
  respawnInView,
  step,
  tableScript,
  trainerFlag,
  fixTrainerFacing,
  flashFlag,
  type MapEntry,
  type ScriptHost,
} from "./script.js";
import { battleStartCounters, DIR_VALUES, restartWildEncounterImmunitySteps, type Arrival, type CampaignState, type Facing, type Speaker } from "./state.js";
import type { FieldMon, FieldParty } from "./script.js";
import type { BattleEnvironment, BattleField } from "../../domain/battle/types.js";
import { vsSeekerStep } from "./vsSeeker.js";
import { addCoins, MAX_COINS } from "./slots.js";
import { hoennGfxLabel, HOENN_LOOK, HOENN_SIGNS, hoennNamed } from "./hoennPeople.js";
import { npcEmoji, placeEmoji, placeOf } from "./overworldEmojis.js";
import { roamerOnMapChange, tryRoamerEncounter } from "./roamer.js";
import { questLogEnterMap } from "./questLog.js";
import { renewableItemStep, tryRegenerateRenewableHiddenItems } from "./renewableItems.js";
import { CARD_COLORS, isLinkRoom, seatFacing, seatLabel, seatOfScript } from "./cableClub.js";
import { battleWeather, bridgeTerrain, doorExit, HOENN_WARP_TILES, hoennBackground, hoennTerrain, isSlippery, isSpinMat, PUSHES, sideBlocked } from "./hoennTiles.js";
import { cyclingStep } from "./emerald/cycling.js";
import { diveTarget, emeraldDestinations, emeraldGlide, emeraldStepOnce, emeraldStepScript, emeraldTile, frameScript, RUN_NOW, spinMatAt, stepByStep, switchAt, turnGate } from "./emerald/walk.js";
import { incomingCall, receiveCall } from "./emerald/matchCall.js";
import { countRematchStep, updateRematchesOnMap } from "./emerald/rematches.js";
import { BERRY_TREE_GFX, berryTreeLabel, seeTrees } from "./emerald/berryTrees.js";
import { hoennWhiteOut } from "./emerald/moves.js";
import { feebasBite } from "./emerald/feebas.js";
import { inBattlePike, PIKE_WILD_ROOM, pikeEncounter } from "./emerald/pike.js";
import { enterPyramidFloor, inBattlePyramid, joinPyramidBattle, PYRAMID_FLOOR, PYRAMID_RETIRE, pyramidEncounter, pyramidTrainerBeaten } from "./emerald/pyramid.js";
import { hillTrainerBeaten, inHillChallenge, joinHillBattle } from "./emerald/trainerHill.js";
import { stepFeeders } from "./emerald/safari.js";
import { loadSecretBases } from "./emerald/secretBase.js";
import { countStat, loadTelevisions } from "./emerald/tv.js";
import { televiseFishing } from "./emerald/tvEvents.js";
import { mixRecords } from "./emerald/tvMix.js";
import { savedWeather, stepWeather } from "./weather.js";
import { caveLadder, cellAt, cellBehavior, cellCollision, cellElevation, cellEncounter, isOutdoors, isSurfable, liveCell, mapLabel, type EncounterTable, type World, type WorldMap, type WorldObject } from "./world.js";
import type { FieldAbilities, Rod } from "./state.js";
import { numbered } from "./labels.js";
import { OUTBREAK_PERCENT, type Outbreak } from "../events/rules.js";

const FACINGS: Facing[] = ["down", "up", "left", "right"];
const JUMPS: Record<string, Facing> = { MB_JUMP_SOUTH: "down", MB_JUMP_NORTH: "up", MB_JUMP_WEST: "left", MB_JUMP_EAST: "right" };

/** Tempo de cada passo: rota a pé leva mais que andar dentro de casa (com os Running Shoes, metade fora de casa). */
export function stepMs(map: WorldMap, state?: CampaignState): number {
  if (map.type === "MAP_TYPE_INDOOR") return 200;
  const base = map.type === "MAP_TYPE_ROUTE" ? 400 : 300;
  // de Bicycle ao ar livre é mais rápido que correndo (em cavernas e túneis o jogador segue a pé)
  if (state && biking(map, state)) return base / 4;
  // surfando o Pokémon nada na velocidade de quem corre
  if (state?.surfing) return base / 2;
  return state && hasFlag(state, "FLAG_SYS_B_DASH") && map.allowRunning !== false ? base / 2 : base;
}

/** Nenhuma caminhada passa disso, por mais longa que seja a rota. */
export const MAX_TRAVEL_MS = 15_000;

/** Quanto tempo a caminhada leva até o destino. */
export function travelMs(steps: number, map: WorldMap, state?: CampaignState): number {
  return Math.min(steps * stepMs(map, state), MAX_TRAVEL_MS);
}

/** Para onde o treinador olha (os que giram olham para todo lado). */
function sightDirections(movement: string, facing: Facing): Facing[] {
  if (/LOOK_AROUND|ROTATE|WANDER/.test(movement)) return FACINGS;
  if (/DOWN_AND_UP/.test(movement)) return ["down", "up"];
  if (/LEFT_AND_RIGHT/.test(movement)) return ["left", "right"];
  return [facing];
}

/** trainer_see.c: um treinador ainda não derrotado que vê o jogador em linha reta, sem nada no meio. */
export function spottedBy(host: { world: World; state: CampaignState }, usable = 6): string | undefined {
  for (const seen of spotters(host, usable)) return seen;
  return undefined;
}

/** Os treinadores que veem o jogador, na ordem dos objetos do mapa. */
function* spotters(host: { world: World; state: CampaignState }, usable: number): Generator<string> {
  const { player } = host.state;
  for (const seen of sightLines(host, usable)) if (seen.x === player.x && seen.y === player.y) yield seen.object;
}

/** Os blocos que cada treinador ainda não enfrentado enxerga (até a parede ou alguém no meio), na ordem do CheckTrainer. */
export function* sightLines(host: { world: World; state: CampaignState }, usable = 6): Generator<{ object: string; x: number; y: number }> {
  const { world, state } = host;
  const map = currentMap(host);
  const others = sceneObjects(world, state);
  for (const object of map.objects) {
    const range = Number(object.sight ?? 0);
    // GetTrainerApproachDistance: o enterrado na cinza da Rota 113 vê para os quatro lados
    const buried = object.trainerType === "TRAINER_TYPE_BURIED";
    if ((object.trainerType !== "TRAINER_TYPE_NORMAL" && !buried) || range <= 0 || !objectVisible(state, object)) continue;
    const trainer = scriptTrainer(world, object.script);
    if (pyramidTrainerBeaten(state, object) ?? hillTrainerBeaten(state, object) ?? (!trainer || hasFlag(state, trainerFlag(trainer)))) continue;
    // CheckTrainer: o treinador de dupla não vem atrás de quem tem menos de dois Pokémon de pé
    if (usable < 2 && isDoubleTrainerScript(world, object.script)) continue;
    const position = objectPosition(state, object);
    for (const facing of buried ? FACINGS : sightDirections(object.movement, position.facing)) {
      for (let distance = 1; distance <= range; distance++) {
        const tile = step(position, facing, distance);
        yield { object: object.id, x: tile.x, y: tile.y };
        const cell = cellAt(map, tile.x, tile.y);
        if (cell === undefined || cellCollision(cell) || others.some((other) => other.x === tile.x && other.y === tile.y)) break;
      }
    }
  }
}

export const mapEntry: MapEntry = {
  async enterMap(host, mapId, x, y, facing, connection) {
    const { state, world } = host;
    if (mapId === PYRAMID_FLOOR) ({ x, y } = enterPyramidFloor(host));
    const map = world.maps[mapId];
    if (!map) return;
    // ApplyCurrentWarp: gLastUsedWarp é o mapa de onde saiu; o Dive e o buraco marcados pelo mapa anterior não valem mais
    if (state.region) {
      state.lastWarpMap = state.map;
      delete state.diveWarp;
      delete state.holeWarp;
    }
    state.map = mapId;
    restartWildEncounterImmunitySteps(state);
    if (map.type !== "MAP_TYPE_INDOOR" && map.type !== "MAP_TYPE_SECRET_BASE" && !(state.visited ??= []).includes(mapId)) state.visited.push(mapId);
    roamerOnMapChange(state, connection === true, host.rng ?? cryptoRng);
    resetMapData(state, mapId, map);
    tryRegenerateRenewableHiddenItems(state, mapId, host.rng ?? cryptoRng);
    if (state.region) updateRematchesOnMap(host, mapId);
    let position = { x, y, facing };
    const cell = cellAt(map, x, y);
    // saindo por uma porta o jogador dá um passo para baixo, como no jogo
    const exit = cell === undefined ? undefined : doorExit(behaviorName(world, cell));
    if (exit) position = { ...step({ x, y }, exit), facing: exit };
    // GetAdjustedInitialDirection: em cima de uma seta o jogador fica de costas para ela
    const arrow = state.region && !connection && cell !== undefined ? ARROW_WARPS[behaviorName(world, cell) ?? ""] : undefined;
    if (arrow) position.facing = opposite(arrow);
    const landed = cellAt(map, position.x, position.y);
    const elevation = landed === undefined ? 3 : cellElevation(landed);
    // atravessando para outra rota pela água o jogador continua surfando
    // no Emerald quem chega em cima da água chega surfando (GetAdjustedInitialTransitionFlags), e embaixo dela mergulhando
    const swims = landed !== undefined && isSurfable(world, landed);
    if (state.region ? map.type === "MAP_TYPE_UNDERWATER" || (swims && !hasFlag(state, "FLAG_SYS_CRUISE_MODE")) : state.surfing && swims) state.surfing = true;
    else delete state.surfing;
    // ObjectEventUpdateElevation: num bloco de altura 0 o primeiro passo vale para qualquer altura
    state.player = { ...position, elevation: (elevation === 0 && !state.region) || elevation === 15 ? 3 : elevation };
    questLogEnterMap(world, state, x, y);
    state.pendingFrameScript = true;
    await runMapLoadScripts(host, map);
  },
};

export { BLACK_FLUTE_FLAG, WHITE_FLUTE_FLAG };

/**
 * O que zera ao entrar num mapa: VAR_TEMP_*, ClearTempFieldEventData (FLAG_TEMP_*; o Strength vale só no mapa em que
 * foi usado), a sessão do mapa (setmetatile, removeobject, setobjectxy) e, como o LoadObjEventTemplatesFromHeader, o
 * setobjectxyperm do mapa. O Flash (LoadMapFromWarp) só apaga ao sair para fora: de um andar escuro para o outro da
 * mesma caverna (Rock Tunnel 1F e B1F) a luz continua.
 */
export function resetMapData(state: CampaignState, mapId: string, map?: Pick<WorldMap, "type">): void {
  for (const name of Object.keys(state.vars)) if (/^VAR_TEMP_/.test(name)) delete state.vars[name];
  const outside = !map || isOutdoors(map);
  // ClearTempFieldEventData também desliga a White Flute e a Black Flute
  const cleared = new Set(["FLAG_SYS_USE_STRENGTH", WHITE_FLUTE_FLAG, BLACK_FLUTE_FLAG]);
  state.flags = state.flags.filter((flag) => !/^FLAG_TEMP_/.test(flag) && !cleared.has(flag) && (flag !== flashFlag(state) || !outside));
  state.session = { objects: {}, hidden: [], shown: [], ...(state.session?.moves?.length ? { moves: state.session.moves } : {}) };
  delete state.objectPerm[mapId];
}

/** UpdateRainCounter: a chuva que começa conta uma vez; a tempestade do Kyogre (downpour), não. */
function countRain(host: ScriptHost): void {
  const { state } = host;
  const weather = savedWeather(host.world, state, host.localTime?.().days ?? 0) ?? "";
  if (weather !== (state.vars.SLIDEDEX_WEATHER ?? "") && (weather === "rain" || weather === "rain-thunderstorm")) countStat(state, "GOT_RAINED_ON");
  state.vars.SLIDEDEX_WEATHER = weather;
}

/** Os scripts de entrada do mapa, na ordem do jogo: ON_TRANSITION, ON_LOAD (os setmetatile), ON_RESUME e ON_WARP_INTO_MAP. */
export async function runMapLoadScripts(host: ScriptHost, map: WorldMap): Promise<void> {
  const { world } = host;
  const transition = mapScript(world, map, "MAP_SCRIPT_ON_TRANSITION");
  if (transition) await runSilently(host, transition, mapEntry);
  if (host.state.region) {
    countRain(host);
    await loadSecretBases(host, map);
  }
  const load = mapScript(world, map, "MAP_SCRIPT_ON_LOAD");
  if (load) await runSilently(host, load, mapEntry);
  if (host.state.region) {
    if (map.type === "MAP_TYPE_INDOOR") await mixRecords(host);
    loadTelevisions(host, map);
  }
  // UnionRoom_OnResume: esconde as 8 vagas de jogador do GBA (os jogadores do bot são desenhados à parte)
  // no Emerald ele marca para onde o Dive e o buraco levam, esconde o lendário vencido e abre as passagens
  const resume = map.id === "MAP_UNION_ROOM" || host.state.region ? mapScript(world, map, "MAP_SCRIPT_ON_RESUME") : undefined;
  if (resume) await runSilently(host, resume, mapEntry);
  const onWarp = tableScript(host, mapScript(world, map, "MAP_SCRIPT_ON_WARP_INTO_MAP_TABLE"));
  if (onWarp) await runSilently(host, onWarp, mapEntry);
}

/** MarkIcePuzzleCoordVisited + o METATILE_SeafoamIslands_CrackedIce no lugar do gelo fino. */
function crackIce(state: CampaignState, x: number, y: number): void {
  const index = ICEFALL_CAVE_ICE_COORDS.findIndex(([iceX, iceY]) => iceX === x && iceY === y);
  if (index >= 0) setFlag(state, "FLAG_TEMP_" + (index + 1).toString(16).toUpperCase());
  (state.session.tiles ??= {})[x + "," + y] = { metatile: "METATILE_SeafoamIslands_CrackedIce", collision: 0 };
}

const SEAFOAM_CURRENT_MAPS = new Set(["MAP_SEAFOAM_ISLANDS_B3F", "MAP_SEAFOAM_ISLANDS_B4F"]);

/** Scripts ON_FRAME do mapa (cenas que começam sozinhas ao entrar), depois que nada mais está rodando. */
export async function settle(host: ScriptHost): Promise<void> {
  // a volta a um desafio da Battle Tower atravessa cinco cenas seguidas: a recepção, a atendente, o elevador, o corredor e a sala
  const scenes = host.state.region ? 16 : 4;
  for (let guard = 0; guard < scenes && !host.state.script; guard++) {
    // ProcessPlayerFieldInput: o CheckForTrainersWantingBattle vem antes do ON_FRAME a cada quadro, sem precisar de passo.
    // Um script que vira o treinador para o jogador (o Admin2Trigger do Rocket Warehouse) já começa a batalha ali
    const trainer = await trainerWantingBattle(host);
    if (trainer) {
      await trainerApproach(host, trainer);
      continue;
    }
    // no Emerald muitas cenas começam quando um script acaba de mudar a variável do ON_FRAME, que o jogo olha a cada quadro
    if (!host.state.pendingFrameScript && !host.state.region) break;
    host.state.pendingFrameScript = false;
    const label = tableScript(host, mapScript(host.world, currentMap(host), "MAP_SCRIPT_ON_FRAME_TABLE"));
    if (label) await startScript(host, label, mapEntry);
    else if (host.state.region) break;
  }
  drift(host);
  // CB2_EndSafariBattle: capturou com a última Safari Ball (depois do apelido) e o jogo Safari acaba
  if (!host.state.script && hasFlag(host.state, SAFARI_FLAG) && Number(host.state.vars.SLIDEDEX_SAFARI_BALLS ?? 0) <= 0) await startScript(host, "SafariZone_EventScript_OutOfBalls", mapEntry);
}

/** CheckForTrainersWantingBattle: o treinador que vê o jogador parado (o de dupla só com dois Pokémon de pé). */
async function trainerWantingBattle(host: ScriptHost): Promise<string | undefined> {
  const seen = spottedBy(host);
  if (!seen) return undefined;
  const object = currentMap(host).objects.find((entry) => entry.id === seen);
  if (!object || !isDoubleTrainerScript(host.world, object.script)) return seen;
  return spottedBy(host, (await host.party()).filter((member) => !member.fainted && !member.egg).length);
}

/** O treinador que viu o jogador vem até ele e a batalha começa; no Emerald, um segundo que também viu vem junto. */
async function trainerApproach(host: ScriptHost, objectId: string): Promise<void> {
  const object = currentMap(host).objects.find((entry) => entry.id === objectId);
  if (!object) return;
  const second = await secondTrainer(host, object);
  const speaker = trainerWalksUp(host, object);
  const facesFirst = host.state.player.facing;
  await startScript(host, object.script, mapEntry, speaker);
  if (!second) return;
  const other = trainerWalksUp(host, second);
  const speech = joinPyramidBattle(host, second) ?? joinHillBattle(host, second);
  if (speech === undefined) joinTrainerBattle(host, second.script, facesFirst, other);
  else pushScriptText(host, speech, other);
}

/**
 * CheckForTrainersWantingBattle (Emerald): com dois Pokémon de pé, o próximo treinador que também vê o jogador entra na
 * mesma batalha. Um treinador de dupla nunca é o segundo: no jogo ele tomaria o lugar do primeiro (sDoubleBattleParams).
 */
async function secondTrainer(host: ScriptHost, first: WorldObject): Promise<WorldObject | undefined> {
  if (!host.state.region || isDoubleTrainerScript(host.world, first.script)) return undefined;
  const usable = (await host.party()).filter((member) => !member.fainted && !member.egg).length;
  if (usable < 2) return undefined;
  const id = [...spotters(host, usable)].find((seen) => seen !== first.id);
  const second = currentMap(host).objects.find((entry) => entry.id === id);
  return second && !isDoubleTrainerScript(host.world, second.script) ? second : undefined;
}

/** O treinador mostra a exclamação e anda até ficar do lado do jogador, que vira para ele. */
function trainerWalksUp(host: ScriptHost, object: WorldObject): Speaker | undefined {
  const { state } = host;
  const from = objectPosition(state, object);
  const facing = facingBetween(from, state.player);
  const distance = Math.abs(state.player.x - from.x) + Math.abs(state.player.y - from.y);
  const speaker = speakerOf(object.gfx, host.rivalName, state.region);
  state.frames.push({ ...snapshot(host, "❗"), ...(speaker ? { speaker } : {}) });
  state.session.objects[object.id] = { ...step(from, facing, Math.max(0, distance - 1)), facing };
  // trainer_see.c: SetTrainerMovementType e OverrideMovementTypeForObjectEvent, o treinador fica encarando
  fixTrainerFacing(state, object.id);
  recordMove(state, object.id, Array.from({ length: Math.max(0, distance - 1) + 1 }, (_, index) => step(from, facing, index)), facing);
  state.player.facing = opposite(facing);
  state.vars.VAR_LAST_TALKED = object.id;
  return speaker;
}

/** CB2_ReturnToField depois de um selvagem no Battle Frontier: o ON_RESUME do mapa vê como a batalha acabou. */
export async function returnToField(host: ScriptHost): Promise<void> {
  const resume = mapScript(host.world, currentMap(host), "MAP_SCRIPT_ON_RESUME");
  if (resume) await runSilently(host, resume, mapEntry);
  await settle(host);
}

export async function resumeScript(host: ScriptHost): Promise<void> {
  await continueScript(host, mapEntry);
  await settle(host);
}

export interface Node {
  x: number;
  y: number;
  z: number;
  /** Em cima da água (surfando) neste bloco. */
  water?: boolean;
  /** Blocos por onde a correnteza levou o jogador antes de parar aqui. */
  via?: Node[];
}

/**
 * O que o caminho precisa saber além do mapa: o que o jogador pode usar (Surf, Waterfall). objects guarda as pessoas
 * do mapa já calculadas (a viagem olha muitos mapas de uma vez e não pode recalcular a cada passo).
 */
export type Walker = { world: World; state: CampaignState; abilities?: FieldAbilities; objects?: ReturnType<typeof sceneObjects>; closed?: ReadonlyMap<string, string>; female?: boolean };

interface Goal {
  x: number;
  y: number;
  facing: Facing;
  arrival: Arrival;
  /** Passagem para outro mapa: quantos blocos dá para alcançar chegando por aqui (entre as entradas, vale a que leva mais longe). */
  reach?: number;
}

export interface Destination {
  key: string;
  label: string;
  emoji: string;
  goals: Goal[];
  /** Área que ainda não existe no bot. */
  soon?: boolean;
  /** Coluna no mapa (para diferenciar nomes repetidos). */
  x?: number;
  /** Onde a coisa está no mapa: só entra no menu se aparecer na tela. */
  targets: { x: number; y: number }[];
  /** O número dela quando há outras com o mesmo nome na tela (Arvorezinha 1, 2, 3), igual no menu e na etiqueta do mapa. */
  index?: number;
}

export interface Route {
  destination: Destination;
  goal: Goal;
  path: Node[];
  steps: number;
}

function blockedByObject(host: Walker, x: number, y: number): boolean {
  return (host.objects ?? sceneObjects(host.world, host.state)).some((object) => {
    if (object.x === x && object.y === y) return true;
    // o velhinho deitado ocupa dois blocos
    return object.gfx === "OBJ_EVENT_GFX_OLD_MAN_LYING_DOWN" && object.x + 1 === x && object.y === y;
  });
}

function elevationOk(from: number, to: number): boolean {
  return from === 0 || to === 0 || to === 15 || from === to;
}

/** IsWarpMetatileBehavior, TryArrowWarp e as escadas: os blocos onde um warp leva a algum lugar. */
const WARP_BEHAVIOR = /^MB_(WARP_DOOR|CAVE_DOOR|LADDER|UP_ESCALATOR|DOWN_ESCALATOR|\w+_WARP)$/;
const warpBehaviorSets = new WeakMap<World["behaviors"], Set<number>>();

/**
 * Um warp só funciona com o bloco certo embaixo: a escada escondida da Game Corner (o chão por cima até apertar o
 * interruptor) e a porta fechada das salas da Elite dos Quatro não levam a lugar nenhum. Sem o mundo (só o mapa), vale o warp.
 */
function warpActive(host: { world: Pick<World, "behaviors">; state: Pick<CampaignState, "map" | "session"> }, map: WorldMap, x: number, y: number): boolean {
  let set = warpBehaviorSets.get(host.world.behaviors);
  if (!set) {
    set = new Set(Object.entries(host.world.behaviors).filter(([name]) => WARP_BEHAVIOR.test(name) || HOENN_WARP_TILES.includes(name)).map(([, value]) => value));
    warpBehaviorSets.set(host.world.behaviors, set);
  }
  if (!set.size) return true;
  const cell = liveCell(map, host.state.map === map.id ? host.state.session.tiles : undefined, x, y);
  return cell === undefined || set.has(cellBehavior(cell));
}

export function isWarp(map: WorldMap, x: number, y: number, host?: { world: Pick<World, "behaviors">; state: Pick<CampaignState, "map" | "session"> }): boolean {
  return map.warps.some((warp) => warp.x === x && warp.y === y && !warp.landing) && (!host || warpActive(host, map, x, y));
}

/**
 * Próximo bloco andando nessa direção (pula o degrau na direção certa), ou null se não dá. Na água só com Surf
 * (CheckForPlayerAvatarCollision): da margem para a água o Pokémon entra surfando, da água para a terra o jogador desce,
 * e a cachoeira só se sobe com Waterfall.
 */
export function move(host: Walker, map: WorldMap, from: Node, facing: Facing): { node: Node; cost: number } | null {
  const moved = stepOnce(host, map, from, facing);
  if (!moved) return null;
  if (moved.node.water) return ride(host, map, moved);
  if (host.world.region === "hoenn") return emeraldGlide(host, map, moved, facing);
  // o gelo rachado da Icefall Cave vira buraco: o caminho só passa por ele se não houver outro
  const cracked = behaviorNameAt(host, map, moved.node.x, moved.node.y) === "MB_CRACKED_ICE";
  return glide(host, map, cracked ? { ...moved, cost: moved.cost + 100 } : moved, facing);
}

const SPINS: Record<string, Facing> = { MB_SPIN_RIGHT: "right", MB_SPIN_LEFT: "left", MB_SPIN_UP: "up", MB_SPIN_DOWN: "down" };

const SINGLE_WARPS = new Set(["MB_FALL_WARP", "MB_MT_PYRE_HOLE", "MB_LAVARIDGE_GYM_1F_WARP", "MB_LAVARIDGE_GYM_B1F_WARP", "MB_MOSSDEEP_GYM_WARP", "MB_AQUA_HIDEOUT_WARP"]);

const behaviorNames = new WeakMap<World["behaviors"], Map<number, string>>();

/** MB_* do valor do bloco (a tabela invertida fica guardada: o caminho pergunta isso a cada passo). */
export function behaviorName(world: Pick<World, "behaviors">, cell: number): string | undefined {
  let names = behaviorNames.get(world.behaviors);
  if (!names) {
    names = new Map();
    for (const [name, value] of Object.entries(world.behaviors)) if (!names.has(value)) names.set(value, name);
    behaviorNames.set(world.behaviors, names);
  }
  return names.get(cellBehavior(cell));
}

/**
 * BattleSetup_GetTerrainId (src/battle_setup.c): o terreno da batalha pelo bloco em que o jogador está e pelo tipo do
 * mapa. Ele decide os efeitos (Nature Power, Secret Power, Camouflage) e, sem um fundo próprio do mapa, o fundo da cena.
 */
export function battleTerrain(world: Pick<World, "maps" | "behaviors" | "region">, state: Pick<CampaignState, "map" | "player" | "session" | "surfing">): BattleEnvironment {
  const map = world.maps[state.map];
  if (!map) return "grass";
  const cell = liveCell(map, state.session?.tiles, state.player.x, state.player.y);
  const behavior = cell === undefined ? undefined : cellBehavior(cell);
  const is = (...names: string[]) => behavior !== undefined && names.some((name) => world.behaviors[name] === behavior);
  const surfable = cell !== undefined && isSurfable(world, cell);
  if (is("MB_TALL_GRASS", "MB_CYCLING_ROAD_PULL_DOWN_GRASS")) return "grass";
  // IsSandOrShallowFlowingWater: a água rasa só conta como areia no FireRed (no Emerald é IsSandOrDeepSand)
  if (is("MB_SAND") || (world.region !== "hoenn" && is("MB_SHALLOW_WATER"))) return "sand";
  const name = cell === undefined ? undefined : behaviorName(world, cell);
  const hoenn = hoennTerrain(name);
  if (hoenn) return hoenn;
  if (map.type === "MAP_TYPE_UNDERGROUND") return is("MB_INDOOR_ENCOUNTER") ? "building" : surfable ? "pond" : "cave";
  if (map.type === "MAP_TYPE_INDOOR" || map.type === "MAP_TYPE_SECRET_BASE") return "building";
  if (map.type === "MAP_TYPE_UNDERWATER") return "underwater";
  if (map.type === "MAP_TYPE_OCEAN_ROUTE") return surfable ? "water" : "plain";
  if (is("MB_FAST_WATER", "MB_DEEP_WATER", "MB_OCEAN_WATER", "MB_INTERIOR_DEEP_WATER")) return "water";
  if (surfable) return "pond";
  if (is("MB_MOUNTAIN_TOP")) return "mountain";
  const bridge = state.surfing ? bridgeTerrain(name) : undefined;
  if (bridge) return bridge;
  // a Rota 113 (a cinza) e a tempestade de areia do deserto
  if (map.id === "MAP_ROUTE113" || state.session?.weather === "sandstorm" || state.session?.weather === "WEATHER_SANDSTORM") return "sand";
  return "plain";
}

/**
 * O campo da batalha que começa aqui: o terreno (os efeitos), o fundo da cena (o do mapa, como Ginásio ou Pokémon
 * Mansion, ou o do terreno) e, em Hoenn, o clima do mapa. days é o dia do relógio (o clima das Rotas 119 e 123) e
 * legendary o Pokémon do StartLegendaryBattle.
 */
export function battleField(world: Pick<World, "maps" | "behaviors" | "region">, state: Pick<CampaignState, "map" | "player" | "session" | "surfing">, { days = 0, legendary }: { days?: number; legendary?: number } = {}): BattleField {
  const environment = battleTerrain(world, state);
  const scene = world.maps[state.map]?.battleScene;
  if (world.region !== "hoenn") return { environment, background: scene ?? environment };
  const weather = battleWeather(savedWeather(world, state, days));
  return { environment, background: hoennBackground(scene, environment, legendary), ...(weather ? { weather } : {}) };
}

function behaviorNameAt(host: Walker, map: WorldMap, x: number, y: number): string | undefined {
  const cell = liveCell(map, host.state.map === map.id ? host.state.session.tiles : undefined, x, y);
  return cell === undefined ? undefined : behaviorName(host.world, cell);
}

/**
 * MetatileBehavior_IsForcedMovementTile: em cima destes blocos o jogador não está dando passo (GetPlayerFieldInput
 * não marca tookStep), então não há encontro, treinador, gatilho nem contagem de passos.
 */
export function isForcedMovementTile(world: World, cell: number): boolean {
  const name = behaviorName(world, cell);
  return name !== undefined && (name === "MB_ICE" || name === "MB_WATERFALL" || name in SPINS || name in CURRENTS || name in PUSHES || isSlippery(name) || isSpinMat(name) || name === "MB_SECRET_BASE_JUMP_MAT" || name === "MB_CRACKED_FLOOR");
}

/**
 * ForcedMovement_Slip e ForcedMovement_Spin*: no gelo (MB_ICE) o jogador escorrega na direção em que vinha até sair
 * dele ou bater em algo; pisando numa seta (MB_SPIN_*) ele sai girando para aquele lado, passa por cima do chão
 * comum e só para num MB_STOP_SPINNING ou batendo em algo (TryUpdatePlayerSpinDirection). Outra seta muda a direção.
 */
function glide(host: Walker, map: WorldMap, start: { node: Node; cost: number }, facing: Facing): { node: Node; cost: number } {
  let { node, cost } = start;
  let direction = facing;
  let spinning = false;
  const via: Node[] = [];
  for (let guard = 0; guard < map.width * map.height; guard++) {
    if (isWarp(map, node.x, node.y, host)) break;
    const name = behaviorNameAt(host, map, node.x, node.y);
    const spin = name ? SPINS[name] : undefined;
    if (spin) {
      direction = spin;
      spinning = true;
    } else if (name === "MB_STOP_SPINNING" || (!spinning && name !== "MB_ICE")) break;
    const next = stepOnce(host, map, node, direction);
    if (!next || next.node.water || via.some((seen) => seen.x === next.node.x && seen.y === next.node.y)) break;
    via.push(node);
    node = next.node;
    cost += next.cost;
  }
  return via.length ? { node: { ...node, via: [...(start.node.via ?? []), ...via.map(({ via: _, ...rest }) => rest)] }, cost } : start;
}

const CURRENTS: Record<string, Facing> = { MB_NORTHWARD_CURRENT: "up", MB_SOUTHWARD_CURRENT: "down", MB_EASTWARD_CURRENT: "right", MB_WESTWARD_CURRENT: "left" };

function currentAt(host: Walker, map: WorldMap, x: number, y: number): Facing | undefined {
  const cell = liveCell(map, host.state.map === map.id ? host.state.session.tiles : undefined, x, y);
  if (cell === undefined) return undefined;
  const name = behaviorName(host.world, cell);
  return name ? CURRENTS[name] : undefined;
}

/**
 * ForcedMovement_Pushed*ByCurrent: na correnteza o jogador é levado bloco a bloco até sair dela, bater em algo
 * (aí volta a se mexer sozinho) ou ser jogado na margem (CanStopSurfing).
 */
function ride(host: Walker, map: WorldMap, start: { node: Node; cost: number }): { node: Node; cost: number } {
  let { node, cost } = start;
  const via: Node[] = [];
  for (let guard = 0; guard < map.width * map.height && node.water; guard++) {
    const push = currentAt(host, map, node.x, node.y);
    if (!push) break;
    const next = stepOnce(host, map, node, push);
    if (!next || via.some((seen) => seen.x === next.node.x && seen.y === next.node.y)) break;
    via.push(node);
    node = next.node;
    cost += next.cost;
  }
  return via.length ? { node: { ...node, via: [...(start.node.via ?? []), ...via.map(({ via: _, ...rest }) => rest)] }, cost } : start;
}

/** Correnteza debaixo do jogador parado (depois de um script ou de uma luta no meio dela): ele continua sendo levado. */
export function drift(host: ScriptHost): void {
  const { state } = host;
  if (!state.surfing || state.script) return;
  const map = currentMap(host);
  const here: Node = { x: state.player.x, y: state.player.y, z: state.player.elevation, water: true };
  const { node } = ride(host, map, { node: here, cost: 0 });
  if (node === here) return;
  state.player = { ...state.player, x: node.x, y: node.y, elevation: node.z };
  if (!node.water) delete state.surfing;
}

function stepOnce(host: Walker, map: WorldMap, from: Node, facing: Facing): { node: Node; cost: number } | null {
  if (host.world.region === "hoenn") return emeraldStepOnce(host, map, from, facing);
  const target = step(from, facing);
  const tiles = host.state.map === map.id ? host.state.session.tiles : undefined;
  const cell = liveCell(map, tiles, target.x, target.y);
  if (cell === undefined) return null;
  const water = isSurfable(host.world, cell);
  if (water || from.water) {
    if (blockedByObject(host, target.x, target.y)) return null;
    if (water) {
      if (!from.water && !host.abilities?.moves.surf) return null;
      if (!from.water && (cellCollision(cell) || isWarp(map, target.x, target.y, host))) return null;
      // GetInteractedWaterScript: na correnteza forte (MB_FAST_WATER) não dá para começar a surfar ("a correnteza é forte demais"); já surfando, passa
      if (!from.water && cellBehavior(cell) === host.world.behaviors.MB_FAST_WATER) return null;
      // MB_WATERFALL: só subindo, com Waterfall, e o jogador vai até o topo
      if (cellBehavior(cell) === host.world.behaviors.MB_WATERFALL) {
        if (facing !== "up" || !host.abilities?.moves.waterfall) return null;
        let top = target;
        let climbed = 1;
        for (;;) {
          const above = step(top, "up");
          const next = cellAt(map, above.x, above.y);
          if (next === undefined || cellBehavior(next) !== host.world.behaviors.MB_WATERFALL) break;
          top = above;
          climbed++;
        }
        const land = step(top, "up");
        const landCell = cellAt(map, land.x, land.y);
        if (landCell === undefined || !isSurfable(host.world, landCell)) return null;
        return { node: { ...land, z: from.z, water: true }, cost: climbed + 1 };
      }
      if (from.water && cellCollision(cell) && !isSurfable(host.world, cell)) return null;
      return { node: { ...target, z: from.z, water: true }, cost: 1 };
    }
    // descendo da água: a margem não pode ter colisão nem gente
    if (cellCollision(cell) && !isWarp(map, target.x, target.y, host)) return null;
    const z = cellElevation(cell);
    return { node: { ...target, z: z === 0 || z === 15 ? 3 : z }, cost: 1 };
  }
  const jump = JUMPS[behaviorName(host.world, cell) ?? ""];
  if (jump) {
    if (jump !== facing) return null;
    const land = step(target, facing);
    const landCell = cellAt(map, land.x, land.y);
    if (landCell === undefined || cellCollision(landCell) || blockedByObject(host, land.x, land.y)) return null;
    return { node: { ...land, z: from.z }, cost: 2 };
  }
  if (isWarp(map, target.x, target.y, host)) return { node: { ...target, z: from.z }, cost: 1 };
  if (cellCollision(cell)) return null;
  const z = cellElevation(cell);
  if (!elevationOk(from.z, z)) return null;
  if (blockedByObject(host, target.x, target.y)) return null;
  // ObjectEventUpdateElevation: no bloco de altura 0 (a escada de pedra) a altura vira 0 e o próximo passo vale para qualquer altura; 15 (ou saindo de um 15) não muda
  const fromCell = liveCell(map, tiles, from.x, from.y);
  return { node: { ...target, z: z === 15 || (fromCell !== undefined && cellElevation(fromCell) === 15) ? from.z : z }, cost: 1 };
}

const reachCache = new Map<string, Map<string, number>>();

/**
 * Quantos blocos do mapa vizinho dá para alcançar entrando por (x, y): na Route 5, a faixa do meio (com o Day-Care)
 * só é alcançada vindo de Cerulean por cima, porque os degraus só descem.
 */
function connectionReach(host: Walker, target: WorldMap, x: number, y: number): number {
  let cache = reachCache.get(target.id);
  if (!cache) reachCache.set(target.id, (cache = new Map()));
  const key = x + "," + y + (host.abilities?.moves.surf ? ":s" : "") + (host.abilities?.moves.waterfall ? "w" : "");
  const known = cache.get(key);
  if (known !== undefined) return known;
  const cell = cellAt(target, x, y);
  const there = { world: host.world, state: { ...host.state, map: target.id, player: { ...host.state.player, x, y } }, ...(host.abilities ? { abilities: host.abilities } : {}) };
  const start: Node = { x, y, z: cell === undefined ? 0 : cellElevation(cell), ...(cell !== undefined && isSurfable(host.world, cell) ? { water: true } : {}) };
  const seen = new Set([keyOf(start)]);
  const queue = [start];
  while (queue.length) {
    const current = queue.pop()!;
    if (current !== start && isWarp(target, current.x, current.y, there)) continue;
    for (const facing of FACINGS) {
      const next = move(there, target, current, facing);
      if (!next || seen.has(keyOf(next.node))) continue;
      seen.add(keyOf(next.node));
      queue.push(next.node);
    }
  }
  cache.set(key, seen.size);
  return seen.size;
}

interface Search {
  dist: Map<string, number>;
  prev: Map<string, string>;
  nodes: Map<string, Node>;
}

const keyOf = (node: { x: number; y: number }) => node.x + "," + node.y;

export function search(host: Walker): Search {
  const map = currentMap(host);
  const start: Node = { x: host.state.player.x, y: host.state.player.y, z: host.state.player.elevation, ...(host.state.surfing ? { water: true } : {}) };
  const dist = new Map<string, number>([[keyOf(start), 0]]);
  const prev = new Map<string, string>();
  const nodes = new Map<string, Node>([[keyOf(start), start]]);
  const queue: Node[] = [start];
  const keys = new Map<Node, string>([[start, keyOf(start)]]);
  // na altura 15 (as pontes de Hoenn) quem passa por cima e quem passa por baixo pisam no mesmo bloco: são dois caminhos
  const levelKey = (node: Node) => {
    const key = keyOf(node);
    const known = nodes.get(key);
    if (host.world.region !== "hoenn" || !known || known.z === node.z) return key;
    const cell = cellAt(map, node.x, node.y);
    return cell !== undefined && cellElevation(cell) === 15 ? key + "@" + node.z : key;
  };
  while (queue.length) {
    queue.sort((a, b) => dist.get(keys.get(a)!)! - dist.get(keys.get(b)!)!);
    const current = queue.shift()!;
    const base = dist.get(keys.get(current)!)!;
    if (current !== start && (isWarp(map, current.x, current.y, host) || switchAt(host, map, current.x, current.y) || spinMatAt(host, map, current.x, current.y))) continue;
    for (const facing of FACINGS) {
      const next = move(host, map, current, facing);
      if (!next) continue;
      const key = levelKey(next.node);
      const cost = base + next.cost;
      if (cost >= (dist.get(key) ?? Infinity)) continue;
      dist.set(key, cost);
      prev.set(key, keys.get(current)!);
      nodes.set(key, next.node);
      keys.set(next.node, key);
      queue.push(next.node);
    }
  }
  return { dist, prev, nodes };
}

const GFX_LABELS: Record<string, [string, string]> = {
  OBJ_EVENT_GFX_PROF_OAK: ["Prof. Oak", "👴"],
  OBJ_EVENT_GFX_MOM: ["Mamãe", "👩"],
  OBJ_EVENT_GFX_DAISY: ["Daisy", "👩"],
  OBJ_EVENT_GFX_NURSE: ["Enfermeira", "👩‍⚕️"],
  OBJ_EVENT_GFX_CLERK: ["Atendente", "🧑‍💼"],
  OBJ_EVENT_GFX_OLD_MAN_1: ["Velhinho", "👴"],
  OBJ_EVENT_GFX_OLD_MAN_LYING_DOWN: ["Velhinho deitado", "👴"],
  OBJ_EVENT_GFX_WOMAN_1: ["Moça", "👩"],
  OBJ_EVENT_GFX_WOMAN_2: ["Professora", "👩‍🏫"],
  OBJ_EVENT_GFX_WOMAN_3: ["Moça", "👩"],
  OBJ_EVENT_GFX_FAT_MAN: ["Homem", "🧔"],
  OBJ_EVENT_GFX_SCIENTIST: ["Cientista", "🧑‍🔬"],
  OBJ_EVENT_GFX_WORKER_F: ["Assistente", "👩‍🔬"],
  OBJ_EVENT_GFX_BOY: ["Garoto", "👦"],
  OBJ_EVENT_GFX_YOUNGSTER: ["Garoto", "👦"],
  OBJ_EVENT_GFX_LASS: ["Garota", "👧"],
  OBJ_EVENT_GFX_LITTLE_GIRL: ["Menina", "👧"],
  OBJ_EVENT_GFX_BALDING_MAN: ["Senhor", "👨‍🦲"],
  OBJ_EVENT_GFX_GENTLEMAN: ["Cavalheiro", "🎩"],
  OBJ_EVENT_GFX_SPEAROW: ["Spearow", "pokemon:21"],
  OBJ_EVENT_GFX_TOWN_MAP: ["Town Map", "item:town-map"],
  OBJ_EVENT_GFX_ITEM_BALL: ["Item no chão", "item:poke-ball"],
  OBJ_EVENT_GFX_POKEDEX: ["Pokédex", "📕"],
  OBJ_EVENT_GFX_CUT_TREE: ["Arvorezinha", "🌳"],
  OBJ_EVENT_GFX_PUSHABLE_BOULDER: ["Pedra grande", "🪨"],
  OBJ_EVENT_GFX_ROCK_SMASH_ROCK: ["Pedra rachada", "🪨"],
  OBJ_EVENT_GFX_BUG_CATCHER: ["Caçador de Insetos", "🐛"],
  OBJ_EVENT_GFX_CAMPER: ["Campista", "🏕️"],
  OBJ_EVENT_GFX_BROCK: ["Brock", "🪨"],
  OBJ_EVENT_GFX_GYM_GUY: ["Guia do Ginásio", "🧑‍🏫"],
  OBJ_EVENT_GFX_COOLTRAINER_F: ["Treinadora", "👩"],
  OBJ_EVENT_GFX_GBA_KID: ["Garoto com videogame", "👦"],
  OBJ_EVENT_GFX_ROCKER: ["Roqueiro", "🎸"],
  OBJ_EVENT_GFX_MAN: ["Homem", "👨"],
  OBJ_EVENT_GFX_WORKER_M: ["Funcionário", "🧑‍🔬"],
  OBJ_EVENT_GFX_OLD_AMBER: ["Old Amber", "item:old-amber"],
  OBJ_EVENT_GFX_OLD_MAN_2: ["Velhinho", "👴"],
  OBJ_EVENT_GFX_LITTLE_BOY: ["Menino", "👦"],
  OBJ_EVENT_GFX_NIDORAN_M: ["Nidoran♂", "pokemon:32"],
  OBJ_EVENT_GFX_JIGGLYPUFF: ["Jigglypuff", "pokemon:39"],
  OBJ_EVENT_GFX_HIKER: ["Montanhista", "⛰️"],
  OBJ_EVENT_GFX_BLACK_BELT: ["Lutador", "🥋"],
  OBJ_EVENT_GFX_ROCKET_M: ["Recruta da Equipe Rocket", "🚀"],
  OBJ_EVENT_GFX_CLIPBOARD: ["Jornal", "📰"],
  OBJ_EVENT_GFX_FOSSIL: ["Fóssil", "🦴"],
  OBJ_EVENT_GFX_POLICEMAN: ["Policial", "👮"],
  OBJ_EVENT_GFX_SLOWBRO: ["Slowbro", "pokemon:80"],
  OBJ_EVENT_GFX_COOLTRAINER_M: ["Treinador", "👨"],
  OBJ_EVENT_GFX_SWIMMER_M_WATER: ["Nadador", "🏊"],
  OBJ_EVENT_GFX_PICNICKER: ["Garota do piquenique", "🧺"],
  OBJ_EVENT_GFX_MISTY: ["Misty", "💧"],
  OBJ_EVENT_GFX_OLD_WOMAN: ["Senhora", "👵"],
  OBJ_EVENT_GFX_BEAUTY: ["Moça elegante", "💃"],
  OBJ_EVENT_GFX_BILL: ["Bill", "🧑‍💻"],
  OBJ_EVENT_GFX_CLEFAIRY: ["Clefairy", "pokemon:35"],
  OBJ_EVENT_GFX_MACHOP: ["Machop", "pokemon:66"],
  OBJ_EVENT_GFX_SAILOR: ["Marinheiro", "⚓"],
  OBJ_EVENT_GFX_PIKACHU: ["Pikachu", "pokemon:25"],
  OBJ_EVENT_GFX_SEEL: ["Seel", "pokemon:86"],
  OBJ_EVENT_GFX_FISHER: ["Pescador", "🎣"],
  OBJ_EVENT_GFX_PIDGEY: ["Pidgey", "pokemon:16"],
  OBJ_EVENT_GFX_LT_SURGE: ["Lt. Surge", "⚡"],
  OBJ_EVENT_GFX_WIGGLYTUFF: ["Wigglytuff", "pokemon:40"],
  OBJ_EVENT_GFX_MACHOKE: ["Machoke", "pokemon:67"],
  OBJ_EVENT_GFX_CHEF: ["Cozinheiro", "👨‍🍳"],
  OBJ_EVENT_GFX_CAPTAIN: ["Capitão", "🧑‍✈️"],
  OBJ_EVENT_GFX_POKE_MANIAC: ["Maníaco Pokémon", "🧑"],
  OBJ_EVENT_GFX_GIOVANNI: ["Giovanni", "🕴️"],
  OBJ_EVENT_GFX_LORELEI: ["Lorelei", "❄️"],
  OBJ_EVENT_GFX_BRUNO: ["Bruno", "🥋"],
  OBJ_EVENT_GFX_AGATHA: ["Agatha", "👵"],
  OBJ_EVENT_GFX_LANCE: ["Lance", "🐉"],
  OBJ_EVENT_GFX_ERIKA: ["Erika", "🌸"],
  OBJ_EVENT_GFX_KOGA: ["Koga", "🥷"],
  OBJ_EVENT_GFX_SABRINA: ["Sabrina", "🔮"],
  OBJ_EVENT_GFX_BLAINE: ["Blaine", "🔥"],
  OBJ_EVENT_GFX_CHANNELER: ["Médium", "🔮"],
  OBJ_EVENT_GFX_MR_FUJI: ["Mr. Fuji", "👴"],
  OBJ_EVENT_GFX_CRUSH_GIRL: ["Lutadora", "🥋"],
  OBJ_EVENT_GFX_ROCKET_F: ["Recruta da Equipe Rocket", "🚀"],
  OBJ_EVENT_GFX_BIKER: ["Motoqueiro", "🏍️"],
  OBJ_EVENT_GFX_SWIMMER_M_LAND: ["Nadador", "🏊"],
  OBJ_EVENT_GFX_SWIMMER_F_LAND: ["Nadadora", "🏊‍♀️"],
  OBJ_EVENT_GFX_SWIMMER_F_WATER: ["Nadadora", "🏊‍♀️"],
  OBJ_EVENT_GFX_TUBER_M_WATER: ["Menino de boia", "🛟"],
  OBJ_EVENT_GFX_TUBER_F: ["Menina de boia", "🛟"],
  OBJ_EVENT_GFX_CABLE_CLUB_RECEPTIONIST: ["Atendente", "🧑‍💼"],
  OBJ_EVENT_GFX_UNION_ROOM_RECEPTIONIST: ["Atendente", "🧑‍💼"],
  OBJ_EVENT_GFX_LINK_RECEPTIONIST: ["Atendente", "🧑‍💼"],
  OBJ_EVENT_GFX_TEALA: ["Atendente", "🧑‍💼"],
  OBJ_EVENT_GFX_TRAINER_TOWER_DUDE: ["Atendente", "🧑‍💼"],
  [BELIAL_GFX]: ["Belial", npcEmoji("OBJ_EVENT_GFX_TRAINER_TOWER_DUDE", "💀")],
  OBJ_EVENT_GFX_MG_DELIVERYMAN: ["Entregador", "📦"],
  OBJ_EVENT_GFX_CELIO: ["Celio", "🧑‍💻"],
  OBJ_EVENT_GFX_RUBY: ["Ruby", "item:ruby"],
  OBJ_EVENT_GFX_SAPPHIRE: ["Sapphire", "item:sapphire"],
  OBJ_EVENT_GFX_LAPRAS_DOLL: ["Boneco de Lapras", "🧸"],
  OBJ_EVENT_GFX_SS_ANNE: ["S.S. Anne", "🚢"],
  OBJ_EVENT_GFX_SEAGALLOP: ["Seagallop", "⛴️"],
  OBJ_EVENT_GFX_MEWTWO: ["Mewtwo", "pokemon:150"],
  OBJ_EVENT_GFX_ARTICUNO: ["Articuno", "pokemon:144"],
  OBJ_EVENT_GFX_ZAPDOS: ["Zapdos", "pokemon:145"],
  OBJ_EVENT_GFX_MOLTRES: ["Moltres", "pokemon:146"],
  OBJ_EVENT_GFX_POLIWRATH: ["Poliwrath", "pokemon:62"],
  OBJ_EVENT_GFX_SLOWPOKE: ["Slowpoke", "pokemon:79"],
  OBJ_EVENT_GFX_VOLTORB: ["Voltorb", "pokemon:100"],
  OBJ_EVENT_GFX_CHANSEY: ["Chansey", "pokemon:113"],
  OBJ_EVENT_GFX_LAPRAS: ["Lapras", "pokemon:131"],
  OBJ_EVENT_GFX_KANGASKHAN: ["Kangaskhan", "pokemon:115"],
  OBJ_EVENT_GFX_PIDGEOT: ["Pidgeot", "pokemon:18"],
  OBJ_EVENT_GFX_DODUO: ["Doduo", "pokemon:84"],
  OBJ_EVENT_GFX_NIDORAN_F: ["Nidoran♀", "pokemon:29"],
  OBJ_EVENT_GFX_NIDORINO: ["Nidorino", "pokemon:33"],
  OBJ_EVENT_GFX_PSYDUCK: ["Psyduck", "pokemon:54"],
  OBJ_EVENT_GFX_SNORLAX: ["Snorlax", "pokemon:143"],
  OBJ_EVENT_GFX_CUBONE: ["Cubone", "pokemon:104"],
  OBJ_EVENT_GFX_MEOWTH: ["Meowth", "pokemon:52"],
  OBJ_EVENT_GFX_FEAROW: ["Fearow", "pokemon:22"],
};

/** Nome e emoji de um personagem do mapa: o sprite dele como app emoji quando existe. */
export function gfxLabel(gfx: string, region?: string): [string, string] {
  if (region === "hoenn") return hoennGfxLabel(gfx);
  const [name, emoji] = GFX_LABELS[gfx] ?? ["Pessoa", "🧑"];
  return [name, npcEmoji(gfx, emoji)];
}

/** O rival (o sprite do Blue). */
export const RIVAL_EMOJI = npcEmoji("OBJ_EVENT_GFX_BLUE", "🧑");

/** Objetos com o mesmo gráfico que o jogador precisa distinguir (os dois fósseis do Mt. Moon). */
const OBJECT_LABELS: Record<string, [string, string]> = {
  LOCALID_DOME_FOSSIL: ["Dome Fossil", "item:dome-fossil"],
  LOCALID_HELIX_FOSSIL: ["Helix Fossil", "item:helix-fossil"],
};

/** Nome de uma placa ou coisa do cenário pelo script ("$1" vira o número do script, como nas lixeiras do Ginásio de Vermilion). */
function bgLabel(script: string, region?: string): [RegExp | null, string, string] {
  for (const [pattern, label, emoji] of region === "hoenn" ? [...HOENN_SIGNS, ...BG_LABELS] : BG_LABELS) {
    const match = pattern.exec(script);
    if (match) return [pattern, label.replace("$1+1", String(Number(match[1]) + 1)).replace("$1", match[1] ?? ""), emoji];
  }
  return [null, "Examinar", "🔍"];
}

const BG_LABELS: [RegExp, string, string][] = [
  [/PalletTown_EventScript_OaksLabSign/, "Placa do laboratório", "🪧"],
  [/PlayersHouseSign/, "Placa da sua casa", "🪧"],
  [/RivalsHouseSign/, "Placa da casa do rival", "🪧"],
  [/PalletTown_EventScript_TownSign/, "Placa de Pallet Town", "🪧"],
  [/ViridianCity_EventScript_CitySign/, "Placa de Viridian City", "🪧"],
  [/Route1_EventScript_RouteSign/, "Placa da Route 1", "🪧"],
  [/LeagueGateSign/, "Placa da Liga Pokémon", "🪧"],
  [/PewterCity_EventScript_CitySign/, "Placa de Pewter City", "🪧"],
  [/PewterCity_EventScript_MuseumSign/, "Placa do Museu", "🪧"],
  [/PewterCity_EventScript_PoliceNotice/, "Aviso da polícia", "🪧"],
  [/CeruleanCity_EventScript_CitySign/, "Placa de Cerulean City", "🪧"],
  [/BikeShopSign/, "Placa da loja de bicicletas", "🪧"],
  [/BikeShop_EventScript_Bicycle/, "Bicicleta", "item:bicycle"],
  [/WallHole/, "Buraco na parede", "🕳️"],
  [/BerryCrushRankings/, "Ranking do Berry Crush", "📋"],
  [/SeaCottageSign/, "Placa da Sea Cottage", "🪧"],
  [/Route2_EventScript_RouteSign/, "Placa da Route 2", "🪧"],
  [/Route3_EventScript_RouteSign/, "Placa da Route 3", "🪧"],
  [/Route4_EventScript_RouteSign/, "Placa da Route 4", "🪧"],
  [/Route4_EventScript_MtMoonSign/, "Placa do Mt. Moon", "🪧"],
  [/MtMoon_1F_EventScript_ZubatSign/, "Placa sobre Zubat", "🪧"],
  [/DiglettsCaveSign/, "Placa da Diglett's Cave", "🪧"],
  [/UndergroundPathSign/, "Placa do Underground Path", "🪧"],
  [/VermilionCity_EventScript_CitySign/, "Placa de Vermilion City", "🪧"],
  [/PokemonFanClubSign/, "Placa do Fã-Clube", "🪧"],
  [/HarborSign/, "Placa do porto", "🪧"],
  [/SnorlaxNotice/, "Aviso da polícia", "🪧"],
  [/RulesSign1/, "Regras do Fã-Clube", "📜"],
  [/RulesSign2/, "Regras do Fã-Clube (2)", "📜"],
  [/House3_EventScript_Letter/, "Carta", "✉️"],
  [/TrashCan(\d+)/, "Lixeira $1", "🗑️"],
  [/TrashCan$/, "Lixeira", "🗑️"],
  [/CaptainsOffice_EventScript_Book/, "Livro", "📕"],
  [/LeftBinoculars/, "Binóculo da esquerda", "🔭"],
  [/RightBinoculars/, "Binóculo da direita", "🔭"],
  [/ViridianForest_EventScript_ExitSign/, "Placa da saída", "🪧"],
  [/GymStatue/, "Estátua do Ginásio", "🗿"],
  [/AerodactylFossil/, "Fóssil de Aerodactyl", "item:old-amber"],
  [/KabutopsFossil/, "Fóssil de Kabutops", "item:dome-fossil"],
  [/MoonStone/, "Moon Stone", "item:moon-stone"],
  [/SpaceShuttle/, "Ônibus espacial", "🚀"],
  [/PokemonJournalBrock/, "Pokémon Journal", "📰"],
  [/PlayersHouse_2F_EventScript_Sign/, "Cartaz do quarto", "🪧"],
  [/ProfessorOaksLab_EventScript_LeftSign/, "Cartaz da esquerda", "🪧"],
  [/ProfessorOaksLab_EventScript_RightSign/, "Cartaz da direita", "🪧"],
  [/NicknameSign/, "Cartaz", "🪧"],
  [/PokemonJournal/, "Pokémon Journal", "📰"],
  [/Television|_TV\d*$/, "Televisão", "📺"],
  [/_PC$|Computer/, "Computador", "💻"],
  [/NES/, "Videogame", "🎮"],
  [/Bookshelf|Bookcase/, "Estante", "📚"],
  [/Picture/, "Quadro", "🖼️"],
  [/TownMap/, "Mapa da cidade", "🗺️"],
  [/Notebook/, "Caderno", "📓"],
  [/Blackboard/, "Quadro-negro", "📝"],
  [/GymDoor/, "Porta do Ginásio", "🚪"],
  [/GymSign/, "Placa do Ginásio", "🪧"],
  [/TrainerTips|Tips/, "Dicas de Treinador", "🪧"],
  [/UnusableSlotMachine/, "Caça-níquel quebrado", "🎰"],
  [/SlotMachine(\d+)/, "Caça-níquel $1", "🎰"],
  [/Quiz(\d)Left/, "Máquina do quiz $1 (esquerda)", "❓"],
  [/Quiz(\d)Right/, "Máquina do quiz $1 (direita)", "❓"],
  [/BraillePeriod/, "Braile (ponto)", "🪧"],
  [/BrailleComma/, "Braile (vírgula)", "🪧"],
  [/Braille([A-Z]+)$/, "Braile $1", "🪧"],
  [/Braille/, "Inscrição em braile", "🪧"],
  [/Door\d*$/, "Porta", "🚪"],
  [/Cage$/, "Jaula", "🔒"],
  [/NetworkMachine/, "Máquina de rede", "🖥️"],
  [/Statue$/, "Estátua", "🗿"],
  [/FloorSelect/, "Painel do elevador", "🛗"],
  [/Poster/, "Cartaz", "🪧"],
  [/VendingMachine/, "Máquina de bebidas", "item:fresh-water"],
  [/TMsPamphlet/, "Folheto de TMs", "📄"],
  [/PhotoPrinter/, "Impressora de fotos", "🖼️"],
  [/Photo$/, "Foto", "🖼️"],
  [/Memorial/, "Memorial", "🗿"],
  [/Notice$/, "Aviso", "🪧"],
  [/FanMagazine/, "Revista do Fã-Clube", "📰"],
  [/Diary/, "Diário", "📕"],
  [/_Game$/, "Videogame", "🎮"],
  [/LeftScroll/, "Pergaminho da esquerda", "📜"],
  [/RightScroll/, "Pergaminho da direita", "📜"],
  [/Letter$/, "Carta", "✉️"],
  [/Sign/, "Placa", "🪧"],
];

/** Quem fala quando o jogador conversa com esse personagem (as falas sem "Nome:" no texto). */
export function speakerOf(gfx: string, rivalName: string, region?: string): Speaker | undefined {
  if (gfx === "OBJ_EVENT_GFX_BLUE") return { name: rivalName, emoji: RIVAL_EMOJI };
  if (region === "hoenn" ? HOENN_LOOK.test(gfx) : /ITEM_BALL|POKEDEX|TOWN_MAP|CUT_TREE/.test(gfx)) return undefined;
  const [name, emoji] = gfxLabel(gfx, region);
  return { name, emoji };
}

export function signOf(script: string, region?: string): Speaker {
  const [, name, emoji] = bgLabel(script, region);
  return { name, emoji, sign: true };
}

const tileScripts = new WeakMap<World, Map<string, boolean>>();

/** O script troca blocos do mapa (setmetatile), direto ou pelo que ele chama. */
function changesTiles(world: World, label: string): boolean {
  let known = tileScripts.get(world);
  if (!known) tileScripts.set(world, (known = new Map()));
  const cached = known.get(label);
  if (cached !== undefined) return cached;
  const seen = new Set<string>();
  const visit = (name: string): boolean => {
    if (seen.has(name)) return false;
    seen.add(name);
    return (world.scripts.scripts[name] ?? []).some(([op, ...args]) => op === "setmetatile" || args.some((arg) => arg !== undefined && arg in world.scripts.scripts && visit(arg)));
  };
  const result = visit(label);
  known.set(label, result);
  return result;
}

const DIRECTION_LABELS: Record<string, string> = { up: "norte", down: "sul", left: "oeste", right: "leste" };

/** Tudo o que dá para fazer no mapa atual: falar, examinar, entrar e sair. */
export function destinations(host: Walker & { rivalName: string }): Destination[] {
  const { world, state } = host;
  const map = currentMap(host);
  const result: Destination[] = [];
  const counter = world.behaviors.MB_COUNTER;
  const objects = sceneObjects(world, state);
  const scripted = new Map<string, Destination>();
  for (const object of objects) {
    const template = map.objects.find((entry) => entry.id === object.id);
    // a atendente de dentro da Union Room só serve ao RunUnionRoom do GBA; aqui a saída é a porta
    if (!template || template.script === "0x0" || template.script === "UnionRoom_EventScript_Attendant") continue;
    const tree = template.gfx === BERRY_TREE_GFX ? berryTreeLabel(state, template) : undefined;
    const same = tree ? undefined : scripted.get(template.script);
    const goals: Goal[] = same?.goals ?? [];
    for (const facing of FACINGS) {
      const back = opposite(facing);
      const near = step(object, back);
      goals.push({ ...near, facing, arrival: { kind: "talk", object: object.id } });
      const between = cellAt(map, near.x, near.y);
      if (between !== undefined && cellBehavior(between) === counter) goals.push({ ...step(object, back, 2), facing, arrival: { kind: "talk", object: object.id } });
    }
    if (same) {
      same.targets.push({ x: object.x, y: object.y });
      continue;
    }
    const [label, emoji] = object.gfx === "OBJ_EVENT_GFX_BLUE" ? [host.rivalName, RIVAL_EMOJI] : /_BALL$/.test(object.id) && map.id === "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB" ? ["Poké Ball na mesa", "item:poke-ball"] : (OBJECT_LABELS[object.id] ?? (state.region && hoennNamed(object.gfx, template.script)) ?? gfxLabel(object.gfx, state.region));
    if (tree) {
      result.push({ key: "o:" + object.id, label: "Ver: " + tree[0], emoji: tree[1], goals, x: object.x, targets: [{ x: object.x, y: object.y }] });
      continue;
    }
    const verb = (state.region ? HOENN_LOOK : /ITEM_BALL|POKEDEX|TOWN_MAP|CUT_TREE|FOSSIL|CLIPBOARD|BOULDER|ROCK_SMASH/).test(object.gfx) || emoji === "✉️" ? "Ver: " : "Falar com ";
    const rematch = state.session.rematches?.[object.id] ? " ‼️" : "";
    const destination: Destination = { key: "o:" + object.id, label: verb + label + rematch, emoji, goals, x: object.x, targets: [{ x: object.x, y: object.y }] };
    scripted.set(template.script, destination);
    result.push(destination);
  }
  const signs = new Map<string, Destination>();
  map.bgs.forEach((bg, index) => {
    if (bg.type !== "sign" || !bg.script) return;
    const only = /FACING_(NORTH|SOUTH|EAST|WEST)$/.exec(bg.facing ?? "")?.[1];
    // placas iguais viram um lugar só, menos as que trocam blocos e ficam longe uma da outra: as duas estátuas do
    // PokemonMansion_B1F (map.json, bg_events 24,29 e 27,5) ligam a mesma chave (pokemon_mansion.inc:154), mas cada uma
    // fica de um lado das paredes e só a de baixo devolve o caminho até a escada
    const group = signs.get(bg.script);
    const same = group && (!changesTiles(world, bg.script) || group.targets.some((target) => Math.abs(target.x - bg.x) + Math.abs(target.y - bg.y) <= 1)) ? group : undefined;
    const goals: Goal[] = same?.goals ?? [];
    for (const facing of FACINGS) {
      if (only && { NORTH: "up", SOUTH: "down", EAST: "right", WEST: "left" }[only] !== facing) continue;
      goals.push({ ...step(bg, opposite(facing)), facing, arrival: { kind: "bg", index } });
    }
    if (same) {
      same.targets.push({ x: bg.x, y: bg.y });
      return;
    }
    const [, label, emoji] = bgLabel(bg.script!, state.region);
    const destination: Destination = { key: "b:" + index, label, emoji, goals, x: bg.x, targets: [{ x: bg.x, y: bg.y }] };
    signs.set(bg.script, destination);
    result.push(destination);
  });
  // PC do Centro Pokémon: bloco com MB_PC sem script próprio (EventScript_PC no jogo)
  const pcGoals: Goal[] = [];
  map.cells.forEach((cell, index) => {
    if (cellBehavior(cell) !== world.behaviors.MB_PC) return;
    const x = index % map.width;
    const y = Math.floor(index / map.width);
    if (map.bgs.some((bg) => bg.x === x && bg.y === y)) return;
    pcGoals.push({ x, y: y + 1, facing: "up", arrival: { kind: "pc" } });
  });
  if (pcGoals.length) result.push({ key: "pc", label: "Usar o PC", emoji: "💻", goals: pcGoals, targets: pcGoals.map((goal) => ({ x: goal.x, y: goal.y - 1 })) });
  // o monitor do Cable Club (MetatileBehavior_IsPlayerFacingCableClubWirelessMonitor: só olhando para cima)
  const monitorGoals: Goal[] = [];
  map.cells.forEach((cell, index) => {
    if (cellBehavior(cell) !== world.behaviors.MB_CABLE_CLUB_WIRELESS_MONITOR) return;
    monitorGoals.push({ x: index % map.width, y: Math.floor(index / map.width) + 1, facing: "up", arrival: { kind: "wireless" } });
  });
  if (monitorGoals.length) result.push({ key: "wireless", label: "Ver: Monitor da comunicação sem fio", emoji: "📡", goals: monitorGoals, targets: monitorGoals.map((goal) => ({ x: goal.x, y: goal.y - 1 })) });
  result.push(...hiddenItemDestinations(host, map), ...fishingDestinations(host, map), ...boulderDestinations(host, map, objects));
  if (world.region === "hoenn") result.push(...emeraldDestinations(host));
  // as cadeiras das salas de link (os gatilhos EnterTradeSeat / EnterColosseumPlayerSpot); a de quem já sentou não entra
  if (isLinkRoom(map.id)) {
    for (const coord of map.coords) {
      const seat = seatOfScript(coord.script);
      if (seat === undefined || state.link?.taken?.some((spot) => spot.x === coord.x && spot.y === coord.y)) continue;
      const goal: Goal = { x: coord.x, y: coord.y, facing: seatFacing(seat), arrival: { kind: "script", label: coord.script } };
      result.push({ key: "seat:" + seat, label: seatLabel(map.id, seat), emoji: map.id === "MAP_TRADE_CENTER" ? "🪑" : "⚔️", goals: [goal], targets: [{ x: coord.x, y: coord.y }] });
    }
    // TryInteractWithPlayer: os outros da conexão, de frente para eles
    for (const peer of state.link?.taken ?? []) {
      if (!peer.userId) continue;
      const goals: Goal[] = FACINGS.map((facing) => ({ ...step(peer, opposite(facing)), facing, arrival: { kind: "linkcard", userId: peer.userId! } }));
      result.push({ key: "lp:" + peer.userId, label: "Falar com " + (peer.name ?? "Treinador"), emoji: "🧑", goals, targets: [{ x: peer.x, y: peer.y }] });
    }
  }
  const warpGroups = new Map<string, Goal[]>();
  map.warps.forEach((warp) => {
    if (warp.landing || !warpActive(host, map, warp.x, warp.y)) return;
    // passagens lado a lado para o mesmo mapa (a prancha do S.S. Anne) viram um destino só
    // cada buraco, jato e teleporte de Hoenn é um caminho diferente, mesmo a dois passos um do outro
    const alone = state.region && SINGLE_WARPS.has(behaviorName(world, cellAt(map, warp.x, warp.y) ?? 0) ?? "");
    const near = alone ? undefined : [...warpGroups.entries()].find(([other, goals]) => other.split("#")[0] === warp.dest && goals.some((goal) => Math.abs(goal.x - warp.x) + Math.abs(goal.y - warp.y) <= 2));
    const key = near?.[0] ?? warp.dest + "#" + warp.destWarp;
    const goals = warpGroups.get(key) ?? [];
    goals.push({ x: warp.x, y: warp.y, facing: state.player.facing, arrival: { kind: "warp", map: warp.dest, warp: warp.destWarp } });
    warpGroups.set(key, goals);
  });
  for (const [key, goals] of warpGroups) {
    if (key.startsWith("MAP_DYNAMIC#")) {
      const floor = state.dynamicWarp?.map;
      if (isLinkRoom(map.id)) {
        // CreateConfirmLeaveTradeRoomPrompt: na porta da sala de link, olhando para baixo, a atendente pergunta se encerra
        const doors = map.warps.filter((warp) => warp.dest === "MAP_DYNAMIC").map((warp) => ({ x: warp.x, y: warp.y, facing: "down" as Facing, arrival: { kind: "script", label: "TradeCenter_ConfirmLeaveRoom" } as Arrival }));
        result.push({ key: "w:" + key, label: "Sair da sala", emoji: "🚪", goals: doors, targets: doors.map(({ x, y }) => ({ x, y })) });
        continue;
      }
      if (map.id === "MAP_UNION_ROOM") {
        result.push({ key: "w:" + key, label: "Sair da Union Room", emoji: "🚪", goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(floor && world.maps[floor] ? {} : { soon: true }) });
        continue;
      }
      if (map.type === "MAP_TYPE_SECRET_BASE") {
        result.push({ key: "w:" + key, label: "Sair da Secret Base", emoji: "🚪", goals, targets: goals.map(({ x, y }) => ({ x, y })) });
          continue;
        }
      if (state.region && !map.id.endsWith("_ELEVATOR")) {
        // o caminhão (o destino sai do gatilho na porta) e as cavernas que mudam de lugar (Terra Cave, Marine Cave)
        const known = map.id === "MAP_INSIDE_OF_TRUCK" || (floor !== undefined && floor in world.maps);
        result.push({ key: "w:" + key, label: map.id === "MAP_INSIDE_OF_TRUCK" ? "Sair do caminhão" : "Sair", emoji: "🚪", goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(known ? {} : { soon: true }) });
        continue;
      }
      result.push({ key: "w:" + key, label: floor ? "Sair do elevador para " + mapLabel(floor) : "Sair do elevador", emoji: "🛗", goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(floor && world.maps[floor] ? {} : { soon: true }) });
      continue;
    }
    const dest = key.split("#")[0]!;
    const target = world.maps[dest];
    const indoor = map.type === "MAP_TYPE_INDOOR";
    // a casa de dois andares (1F e 2F) só tem "a escada"; num prédio maior a escada diz o andar
    const building = dest.replace(/_B?\d+F$/, "");
    const tall = Boolean(world.maps[building + "_3F"] || world.maps[building + "_B1F"]);
    const stairs = !tall && /_1F$|_2F$/.test(dest) && indoor && (target?.type ?? "MAP_TYPE_INDOOR") === "MAP_TYPE_INDOOR";
    // escadas de caverna entre andares (Mt. Moon 1F, B1F, B2F)
    const ladder = caveLadder(world, map, dest);
    // entre andares de um prédio ou esconderijo (Pokémon Tower, Rocket Hideout, Silph Co.): sobe ou desce para o andar
    const levels = [floorOf(map.id), floorOf(dest)];
    const flight = !stairs && !ladder && target?.type !== undefined && !isOutdoors(target) && levels[0] !== undefined && levels[1] !== undefined && levels[0] !== levels[1] ? (levels[1] > levels[0] ? "up" : "down") : undefined;
    const back = !ladder && !stairs && !flight && isBackWay(world, map, key, [...warpGroups.keys()]);
    const ship = shipWarp(map.id, dest);
    // MB_FALL_WARP: o buraco no chão leva para o andar de baixo
    const allOn = (...names: string[]) => goals.every((goal) => names.includes(behaviorName(world, cellAt(map, goal.x, goal.y) ?? 0) ?? ""));
    const hole = allOn("MB_FALL_WARP", "MB_MT_PYRE_HOLE", "MB_LAVARIDGE_GYM_1F_WARP");
    // MB_REGULAR_WARP: os teletransportes do Ginásio de Saffron e da Silph Co.
    const pad = allOn("MB_REGULAR_WARP", "MB_MOSSDEEP_GYM_WARP", "MB_AQUA_HIDEOUT_WARP");
    if (pad) {
      result.push({ key: "w:" + key, label: dest === map.id ? "Teleporte" : "Teleporte para " + mapLabel(dest), emoji: "✨", goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(target ? {} : { soon: true }) });
      continue;
    }
    if (allOn("MB_LAVARIDGE_GYM_B1F_WARP")) {
      result.push({ key: "w:" + key, label: "Subir no jato de vapor", emoji: "♨️", goals, targets: goals.map(({ x, y }) => ({ x, y })) });
      continue;
    }
    if (hole) {
      result.push({ key: "w:" + key, label: "Pular no buraco", emoji: "🕳️", goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(target ? {} : { soon: true }) });
      continue;
    }
    const label = ship ? ship.label : flight ? (flight === "up" ? "Subir para " : "Descer para ") + mapLabel(dest) : ladder ? (ladder === "up" ? "Subir a escada" : "Descer a escada") : stairs ? (/_2F$/.test(dest) ? "Subir a escada" : "Descer a escada") : indoor || map.type === "MAP_TYPE_UNDERGROUND" ? (back ? "Sair pelos fundos para " : "Sair para ") + mapLabel(dest) : (back ? "Entrar pelos fundos: " : "Entrar: ") + mapLabel(dest, host.female);
    const place = !indoor && !back && !ship && !stairs && !ladder ? placeOf(dest, target?.type) : undefined;
    result.push({ key: "w:" + key, label, emoji: ship?.emoji ?? (stairs || ladder || flight ? "🪜" : place ? placeEmoji(place) : "🚪"), goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(target ? {} : { soon: true }) });
  }
  for (const connection of map.connections) {
    const target = world.maps[connection.map];
    // SaffronCity_Connection: a cidade murada só aparece na divisa; entra-se pelos portões
    if (!target && world.scenery[connection.map]) continue;
    const goals: Goal[] = [];
    const facing = connection.direction;
    const edge = (x: number, y: number) => {
      const next = step({ x, y }, facing);
      const nx = facing === "up" || facing === "down" ? next.x - connection.offset : facing === "left" ? (target?.width ?? 1) - 1 : 0;
      const ny = facing === "left" || facing === "right" ? next.y - connection.offset : facing === "up" ? (target?.height ?? 1) - 1 : 0;
      if (target) {
        const cell = cellAt(target, nx, ny);
        if (cell === undefined || cellCollision(cell)) return;
      }
      goals.push({ x, y, facing, arrival: { kind: "connection", map: connection.map, x: nx, y: ny, facing }, ...(target ? { reach: connectionReach(host, target, nx, ny) } : {}) });
    };
    if (facing === "up" || facing === "down") for (let x = 0; x < map.width; x++) edge(x, facing === "up" ? 0 : map.height - 1);
    else for (let y = 0; y < map.height; y++) edge(facing === "left" ? 0 : map.width - 1, y);
    result.push({ key: "c:" + connection.map, label: "Ir para " + mapLabel(connection.map).replace(" (" + DIRECTION_LABELS[facing] + ")", "") + " (" + DIRECTION_LABELS[facing] + ")", emoji: "🧭", goals, targets: goals.map(({ x, y }) => ({ x, y })), ...(target ? {} : { soon: true }) });
  }
  return result;
}

/** Itens escondidos que o Itemfinder mostrou: examinar o bloco (ou ficar em cima, os "underfoot"). */
function hiddenItemDestinations(host: Walker, map: WorldMap): Destination[] {
  const revealed = host.state.session.revealed ?? [];
  const result: Destination[] = [];
  map.bgs.forEach((bg, index) => {
    if (bg.type !== "hidden_item" || !revealed.includes(index) || (bg.flag && hasFlag(host.state, bg.flag))) return;
    const arrival: Arrival = { kind: "hidden", index };
    const goals: Goal[] = bg.underfoot ? [{ x: bg.x, y: bg.y, facing: host.state.player.facing, arrival }] : FACINGS.map((facing) => ({ ...step(bg, opposite(facing)), facing, arrival }));
    result.push({ key: "h:" + index, label: "Ver: Item escondido", emoji: "item:dowsing-machine", goals, x: bg.x, targets: [{ x: bg.x, y: bg.y }] });
  });
  return result;
}

const RODS: Rod[] = ["old-rod", "good-rod", "super-rod"];
const ROD_LABELS: Record<Rod, string> = { "old-rod": "Old Rod", "good-rod": "Good Rod", "super-rod": "Super Rod" };

/** Pescar: na margem virado para a água (ou surfando, para a água à frente), com cada vara da mochila. */
function fishingDestinations(host: Walker, map: WorldMap): Destination[] {
  const rods = RODS.filter((rod) => host.abilities?.rods.includes(rod));
  if (!rods.length) return [];
  const goals: Omit<Goal, "arrival">[] = [];
  const targets: { x: number; y: number }[] = [];
  const water = (x: number, y: number) => {
    const cell = cellAt(map, x, y);
    return cell !== undefined && isSurfable(host.world, cell) && cellBehavior(cell) !== host.world.behaviors.MB_WATERFALL;
  };
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!water(x, y)) continue;
      for (const facing of FACINGS) {
        const stand = step({ x, y }, opposite(facing));
        const here = stand.x === host.state.player.x && stand.y === host.state.player.y;
        // da margem; surfando, só dali mesmo de onde o jogador está
        if (water(stand.x, stand.y) ? !(here && host.state.surfing) : false) continue;
        goals.push({ ...stand, facing });
        targets.push({ x, y });
      }
    }
  }
  if (!goals.length) return [];
  return rods.map((rod) => ({ key: "fish:" + rod, label: "Pescar com a " + ROD_LABELS[rod], emoji: "item:" + rod, goals: goals.map((goal) => ({ ...goal, arrival: { kind: "fish", rod } })), targets }));
}

/** Strength ativo: empurrar cada pedra grande da tela para um dos lados, ficando atrás dela. */
function boulderDestinations(host: Walker, map: WorldMap, objects: ReturnType<typeof sceneObjects>): Destination[] {
  if (!hasFlag(host.state, "FLAG_SYS_USE_STRENGTH")) return [];
  const result: Destination[] = [];
  for (const object of objects) {
    if (object.gfx !== "OBJ_EVENT_GFX_PUSHABLE_BOULDER") continue;
    for (const facing of FACINGS) {
      if (!boulderTarget(host, map, object, facing)) continue;
      result.push({ key: "push:" + object.id + ":" + facing, label: "Empurrar a pedra para o " + DIRECTION_LABELS[facing], emoji: "🪨", goals: [{ ...step(object, opposite(facing)), facing, arrival: { kind: "push", object: object.id } }], x: object.x, targets: [{ x: object.x, y: object.y }] });
    }
  }
  return result;
}

/** Onde a pedra para empurrada nessa direção (o bloco à frente precisa estar livre), ou null. */
function boulderTarget(host: Walker, map: WorldMap, boulder: { x: number; y: number }, facing: Facing): { x: number; y: number } | null {
  const target = step(boulder, facing);
  const cell = liveCell(map, host.state.map === map.id ? host.state.session.tiles : undefined, target.x, target.y);
  if (cell === undefined) return null;
  // TryPushBoulder: o buraco (MB_FALL_WARP) aceita a pedra mesmo sendo um warp
  const hole = cellBehavior(cell) === host.world.behaviors.MB_FALL_WARP;
  if (!hole && (cellCollision(cell) || isSurfable(host.world, cell) || isWarp(map, target.x, target.y, host))) return null;
  if (blockedByObject(host, target.x, target.y) || (target.x === host.state.player.x && target.y === host.state.player.y)) return null;
  return target;
}

const SHIP_FLOORS: Record<string, number> = { EXTERIOR: 1, KITCHEN: 1, CAPTAINS_OFFICE: 2, DECK: 3 };
const SHIP_ROOMS: Record<string, string> = { KITCHEN: "Cozinha", CAPTAINS_OFFICE: "Cabine do Capitão", DECK: "Convés" };

/** Dentro do S.S. Anne: escadas entre os andares, cabines a partir do corredor e a saída pela prancha. */
function shipWarp(from: string, dest: string): { label: string; emoji: string } | undefined {
  const part = (id: string) => (id.startsWith("MAP_SSANNE_") ? id.slice("MAP_SSANNE_".length) : undefined);
  const here = part(from);
  const there = part(dest);
  if (!here) return undefined;
  if (!there) return { label: "Sair para " + mapLabel(dest), emoji: "🚪" };
  const floor = (name: string) => SHIP_FLOORS[name] ?? (/^(B?)(\d)F_/.exec(name) ? (/^B/.test(name) ? -1 : 1) * Number(/^(B?)(\d)F_/.exec(name)![2]) : 1);
  if (there === "EXTERIOR") return { label: "Sair do navio", emoji: "🚪" };
  if (here === "EXTERIOR") return { label: "Entrar no navio", emoji: "🚢" };
  if (here === "DECK") return { label: "Voltar para dentro do navio", emoji: "🚪" };
  if (there === "DECK") return { label: "Sair para o convés", emoji: "🌊" };
  if (floor(here) !== floor(there) && here.endsWith("CORRIDOR") && there.endsWith("CORRIDOR")) return { label: floor(there) > floor(here) ? "Subir a escada" : "Descer a escada", emoji: "🪜" };
  if (there.endsWith("CORRIDOR")) return { label: "Sair para o corredor", emoji: "🚪" };
  const room = /ROOM(\d)$/.exec(there);
  return { label: "Entrar: " + (room ? "Cabine " + room[1] : SHIP_ROOMS[there] ?? mapLabel(dest)), emoji: "🚪" };
}

/** O andar pelo nome do mapa: _1F, _7F e, no subsolo, _B1F = -1. */
function floorOf(id: string): number | undefined {
  const match = /_(B?)(\d+)F$/.exec(id);
  return match ? (match[1] ? -1 : 1) * Number(match[2]) : undefined;
}

/**
 * Duas passagens entre os mesmos mapas (a casa assaltada de Cerulean, com o buraco na parede): a que fica mais
 * ao norte dentro da casa é a dos fundos.
 */
function isBackWay(world: World, map: WorldMap, key: string, keys: string[]): boolean {
  const dest = key.split("#")[0]!;
  const others = keys.filter((other) => other !== key && other.split("#")[0] === dest);
  if (!others.length) return false;
  const indoorY = (groupKey: string) => {
    const [, destWarp] = groupKey.split("#");
    if (map.type === "MAP_TYPE_INDOOR") return Math.min(...map.warps.filter((warp) => warp.dest + "#" + warp.destWarp === groupKey).map((warp) => warp.y));
    return world.maps[dest]?.warps[Number(destWarp)]?.y ?? Infinity;
  };
  const y = indoorY(key);
  return others.every((other) => indoorY(other) > y);
}

/** Onde o destino está no mapa: a pessoa ou placa, ou a porta, escada ou saída (que não têm x próprio). */
function spotOf(destination: Destination): { x: number; y: number } {
  const points = destination.targets.length ? destination.targets : destination.goals;
  const middle = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return { x: destination.x ?? middle(points.map((point) => point.x)), y: middle(points.map((point) => point.y)) };
}

/**
 * Nomes repetidos ganham um número, na ordem em que estão no mapa: da esquerda para a direita ou, quando estão um em
 * cima do outro, de cima para baixo (como as Lixeiras do Ginásio de Vermilion). O mesmo número aparece na etiqueta do
 * mapa. Só conta o que entra na lista: no menu, o que está na tela; no Mt. Moon B1F cada trecho isolado tem uma escada
 * de subir e uma de descer.
 */
function labelDuplicates(routes: Route[]): Route[] {
  const byLabel = new Map<string, Destination[]>();
  for (const { destination } of routes) byLabel.set(destination.label, [...(byLabel.get(destination.label) ?? []), destination]);
  for (const group of byLabel.values()) {
    if (group.length < 2) continue;
    const spots = new Map(group.map((destination) => [destination, spotOf(destination)]));
    const xs = group.map((destination) => spots.get(destination)!.x);
    const ys = group.map((destination) => spots.get(destination)!.y);
    const vertical = Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs);
    group.sort((a, b) => {
      const [first, second] = [spots.get(a)!, spots.get(b)!];
      return vertical ? first.y - second.y || first.x - second.x : first.x - second.x || first.y - second.y;
    });
    group.forEach((destination, index) => {
      destination.index = index + 1;
      destination.label = numbered(destination.label, index + 1);
    });
  }
  return routes;
}

/** Caminho mais curto até algum dos objetivos do destino. */
export function routeTo(host: { world: World; state: CampaignState }, destination: Destination, found = search(host)): Route | null {
  const map = currentMap(host);
  let best: { goal: Goal; dist: number } | null = null;
  for (const goal of destination.goals) {
    const dist = found.dist.get(keyOf(goal));
    // no tapete giratório o jogador não para: só a seta leva até ele
    if (dist === undefined || (dist > 0 && !destination.key.startsWith("e:") && spinMatAt(host, map, goal.x, goal.y))) continue;
    if (!best || (goal.reach ?? 0) > (best.goal.reach ?? 0) || ((goal.reach ?? 0) === (best.goal.reach ?? 0) && dist < best.dist)) best = { goal, dist };
  }
  if (!best) return null;
  const path: Node[] = [];
  let key: string | undefined = keyOf(best.goal);
  while (key) {
    const node = found.nodes.get(key)!;
    path.unshift(node);
    if (node.via) path.unshift(...node.via);
    key = found.prev.get(key);
  }
  return { destination, goal: best.goal, path, steps: best.dist };
}

const ARROW_WARPS: Record<string, Facing> = { MB_SOUTH_ARROW_WARP: "down", MB_NORTH_ARROW_WARP: "up", MB_EAST_ARROW_WARP: "right", MB_WEST_ARROW_WARP: "left", MB_WATER_SOUTH_ARROW_WARP: "down", MB_SHOAL_CAVE_ENTRANCE: "down", MB_STAIRS_OUTSIDE_ABANDONED_SHIP: "up" };

/** O lado da seta de um bloco de warp com seta (MB_*_ARROW_WARP): o jogo só leva quando o jogador anda para esse lado. */
export function arrowWarp(world: World, map: WorldMap, x: number, y: number): Facing | undefined {
  const cell = cellAt(map, x, y);
  return cell === undefined ? undefined : ARROW_WARPS[behaviorName(world, cell) ?? ""];
}

const EXPLORE: { facing: Facing; label: string; emoji: string; reach: number }[] = [
  { facing: "up", label: "Andar para o norte", emoji: "⬆️", reach: 5 },
  { facing: "down", label: "Andar para o sul", emoji: "⬇️", reach: 5 },
  { facing: "left", label: "Andar para o oeste", emoji: "⬅️", reach: 7 },
  { facing: "right", label: "Andar para o leste", emoji: "➡️", reach: 7 },
];

/**
 * Andar meia tela numa direção (para ver o resto do mapa), pelo caminho que der. Seguindo em frente até uma porta,
 * escada ou saída do mapa, o jogador para na frente dela e a tela pergunta se é para passar (ele pode só querer
 * pegar um item ou falar com alguém daquele lado).
 */
function exploreDestinations(host: { world: World; state: CampaignState }, found: Search, passages: Destination[] = []): Destination[] {
  const map = currentMap(host);
  const { x: px, y: py } = host.state.player;
  const result: Destination[] = [];
  const single = stepByStep(host.world, map);
  // dentro da parede de Lavender a seta só segue em linha reta: o caminho quem acha é o jogador
  const lost = (x: number) => map.maze !== undefined && x >= map.maze.x;
  for (const { reach, ...way } of EXPLORE) {
    const option = { ...way, reach: single ? 1 : reach };
    const progressOf = (node: { x: number; y: number }) => (option.facing === "up" ? py - node.y : option.facing === "down" ? node.y - py : option.facing === "left" ? px - node.x : node.x - px);
    const sideOf = (node: { x: number; y: number }) => (option.facing === "up" || option.facing === "down" ? Math.abs(node.x - px) : Math.abs(node.y - py));
    let best: { node: Node; progress: number; dist: number } | null = null;
    for (const [key, node] of found.nodes) {
      if (isWarp(map, node.x, node.y, host)) continue;
      const progress = progressOf(node);
      const straight = single || lost(px) || lost(node.x);
      const mat = spinMatAt(host, map, node.x, node.y);
      if (progress < (straight || mat ? 1 : 2) || progress > option.reach || sideOf(node) > (straight ? 0 : 3)) continue;
      const dist = found.dist.get(key)!;
      if (straight && !single && dist !== progress) continue;
      if (dist > option.reach * 3 || (mat && dist > 1)) continue;
      if (!best || progress > best.progress || (progress === best.progress && dist < best.dist)) best = { node, progress, dist };
    }
    const through = forwardPassage(found, passages, option, progressOf, sideOf, best ? { progress: best.progress, side: sideOf(best.node) } : null, (x, y) => arrowWarp(host.world, map, x, y));
    if (through) {
      const name = through.destination.label.replace(/^Ir para /, "").replace(/ \((norte|sul|leste|oeste)\)$/i, "");
      const ask: Arrival = { kind: "ask", key: through.destination.key, label: through.destination.label };
      // na porta o jogador fica no bloco de antes; na divisa, no último bloco do mapa
      const stop = through.goal.arrival.kind === "warp" ? step(through.goal, opposite(option.facing)) : through.goal;
      result.push({ key: "e:" + option.facing, label: option.label + " → " + name, emoji: option.emoji, goals: [{ x: stop.x, y: stop.y, facing: option.facing, arrival: ask }], targets: [] });
    } else if (best) result.push({ key: "e:" + option.facing, label: option.label, emoji: option.emoji, goals: [{ x: best.node.x, y: best.node.y, facing: option.facing, arrival: { kind: "none" } }], targets: [] });
  }
  return result;
}

/**
 * A passagem (porta, escada, tapete de saída ou divisa com o mapa vizinho) em que o jogador entra andando nessa
 * direção (o último passo até ela é nessa direção): a que está bem à frente em linha reta, ou a que fica mais longe
 * (ou mais no caminho) do que dá para chegar só andando.
 */
function forwardPassage(
  found: Search,
  passages: Destination[],
  option: { facing: Facing; reach: number },
  progressOf: (node: { x: number; y: number }) => number,
  sideOf: (node: { x: number; y: number }) => number,
  walk: { progress: number; side: number } | null,
  arrowOf: (x: number, y: number) => Facing | undefined = () => undefined,
): { destination: Destination; goal: Goal } | null {
  let best: { destination: Destination; goal: Goal; side: number; dist: number } | null = null;
  for (const destination of passages) {
    if (destination.soon) continue;
    for (const goal of destination.goals) {
      const dist = found.dist.get(keyOf(goal));
      if (dist === undefined || dist > option.reach * 3) continue;
      if (goal.arrival.kind === "connection") {
        if (goal.arrival.facing !== option.facing) continue;
      } else if (goal.arrival.kind === "warp") {
        const from = step(goal, opposite(option.facing));
        if (found.prev.get(keyOf(goal)) !== keyOf(from)) continue;
        // as portas das cabines do S.S. Anne (MB_SOUTH_ARROW_WARP): só levam andando para o lado da seta; passando de
        // lado pelo corredor o jogador segue em frente, sem a pergunta a cada porta
        const arrow = arrowOf(goal.x, goal.y);
        if (arrow && arrow !== option.facing) continue;
      } else continue;
      // na divisa o passo que atravessa conta como mais um bloco à frente
      const progress = progressOf(goal) + (goal.arrival.kind === "connection" ? 1 : 0);
      const side = sideOf(goal);
      if (progress < 1 || progress > option.reach + 1 || side > 3) continue;
      const straight = side === 0 && dist === progress - (goal.arrival.kind === "connection" ? 1 : 0);
      if (walk && !straight && progress < walk.progress) continue;
      if (walk && !straight && progress === walk.progress && side >= walk.side) continue;
      const reach = goal.reach ?? 0;
      const bestReach = best?.goal.reach ?? 0;
      if (!best || reach > bestReach || (reach === bestReach && (side < best.side || (side === best.side && dist < best.dist)))) best = { destination, goal, side, dist };
    }
  }
  return best;
}

/** A quantos passos a porta escondida entra no menu. */
const MAZE_SIGHT = 6;

/**
 * O menu do mapa: só o que aparece na tela (pessoas, placas, portas, saídas) e, para ver o resto,
 * andar meia tela em cada direção. Vem tudo: quem monta o select é que parte a lista (ui/picker.ts foldOptions).
 */
export function menuRoutes(host: { world: World; state: CampaignState; rivalName: string }, visible: (x: number, y: number) => boolean): Route[] {
  const found = search(host);
  const { maze } = currentMap(host);
  // a porta escondida de Lavender só aparece para quem chegou perto dela
  const places = destinations(host).filter((place) => !maze || !place.key.startsWith("w:" + maze.dest + "#") || place.goals.some((goal) => (found.dist.get(keyOf(goal)) ?? Infinity) <= MAZE_SIGHT));
  const all = places.map((destination) => routeTo(host, destination, found)).filter((route): route is Route => route !== null);
  const isSeen = (route: Route) => route.destination.targets.some((target) => visible(target.x, target.y));
  // "da esquerda"/"da direita" entre os que estão na tela (os de fora não contam para a posição)
  const seen = labelDuplicates(all.filter(isSeen)).sort((a, b) => a.steps - b.steps);
  // as portas, escadas e saídas: andando para o lado delas o jogador passa direto (buraco no chão só pelo menu)
  const passages = places.filter((destination) => (destination.key.startsWith("w:") || destination.key.startsWith("c:")) && destination.emoji !== "🕳️");
  const explore = exploreDestinations(host, found, passages)
    .map((destination) => routeTo(host, destination, found))
    .filter((route): route is Route => route !== null);
  return [...seen, ...explore];
}

export function reachable(host: { world: World; state: CampaignState; rivalName: string }): Route[] {
  const found = search(host);
  return labelDuplicates(
    destinations(host)
      .map((destination) => routeTo(host, destination, found))
      .filter((route): route is Route => route !== null),
  ).sort((a, b) => a.steps - b.steps);
}

const LAND_SLOTS = [20, 40, 50, 60, 70, 80, 85, 90, 94, 98, 99, 100];
/** ChooseWildMonIndex_WaterRock: 60/30/5/4/1. */
const WATER_SLOTS = [60, 90, 95, 99, 100];
/** ChooseWildMonIndex_Fishing: Old Rod 70/30, Good Rod 60/20/20, Super Rod 40/40/15/4/1 (espaços 0-1, 2-4, 5-9). */
const ROD_SLOTS: Record<Rod, { first: number; limits: number[] }> = {
  "old-rod": { first: 0, limits: [70, 100] },
  "good-rod": { first: 2, limits: [60, 80, 100] },
  "super-rod": { first: 5, limits: [40, 80, 95, 99, 100] },
};

function rollSlot(table: EncounterTable, limits: number[], first: number, rng: Rng): { species: string; level: number; slot: number } {
  const random = (n: number) => randomCall(rng) % n;
  const roll = random(100);
  const index = first + Math.max(0, limits.findIndex((limit) => roll < limit));
  const slot = table.mons[index] ?? table.mons[first] ?? table.mons[0]!;
  return { species: slot.species, level: slot.min + random(slot.max - slot.min + 1), slot: index };
}

/** As câmaras das Tanoby Ruins na ordem do mapNum (a câmara de GenerateWildMon é mapNum - MONEAN_CHAMBER). */
const TANOBY_CHAMBERS = ["MONEAN", "LIPTOO", "WEEPTH", "DILFORD", "SCUFIB", "RIXY", "VIAPOIS"].map((name) => "MAP_SEVEN_ISLAND_TANOBY_RUINS_" + name + "_CHAMBER");
/** sUnownLetterSlots (wild_encounter.c): a letra do Unown de cada espaço da tabela do mato, câmara por câmara. */
const UNOWN_LETTER_SLOTS = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 27],
  [2, 2, 2, 3, 3, 3, 7, 7, 7, 20, 20, 14],
  [13, 13, 13, 13, 18, 18, 18, 18, 8, 8, 4, 4],
  [15, 15, 11, 11, 9, 9, 17, 17, 17, 16, 16, 16],
  [24, 24, 19, 19, 6, 6, 6, 5, 5, 5, 10, 10],
  [21, 21, 21, 22, 22, 22, 23, 23, 12, 12, 1, 1],
  [25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 26],
];

/**
 * GetCurrentMapWildMonHeaderId + UnlockedTanobyOrAreNotInTanoby: as câmaras de Tanoby não têm Pokémon selvagem até o
 * enigma da Tanoby Key (FLAG_SYS_UNLOCKED_TANOBY_RUINS). Nos outros mapas, as tabelas do mapa.
 */
export function wildEncounters(map: WorldMap, state: Pick<CampaignState, "flags">): WorldMap["encounters"] {
  if (TANOBY_CHAMBERS.includes(map.id) && !state.flags.includes("FLAG_SYS_UNLOCKED_TANOBY_RUINS")) return null;
  return map.encounters;
}

/** GenerateWildMon: o Unown do mato de uma câmara de Tanoby vem com a letra do espaço sorteado. */
function withLetter(map: WorldMap, roll: { species: string; level: number; slot: number }): WildRoll {
  const chamber = TANOBY_CHAMBERS.indexOf(map.id);
  const letter = roll.species === "SPECIES_UNOWN" && chamber >= 0 ? UNOWN_LETTER_SLOTS[chamber]![roll.slot] : undefined;
  return { species: roll.species, level: roll.level, ...(letter !== undefined ? { letter } : {}) };
}

/** Pescar (Task_Fishing): metade das vezes nem belisca; senão o Pokémon da tabela da vara. */
export function fishBite(map: WorldMap, rod: Rod, rng: Rng): { species: string; level: number } | null {
  const table = map.encounters?.fishing;
  if (!table || randomCall(rng) & 1) return null;
  const { first, limits } = ROD_SLOTS[rod];
  const { species, level } = rollSlot(table, limits, first, rng);
  return { species, level };
}

/**
 * DoMassOutbreakEncounterTest/SetUpMassOutbreakEncounter do Emerald: no mato do mapa do Surto, metade dos encontros vira a
 * espécie dele, com o nível sorteado na faixa.
 */
function outbreakRoll(map: WorldMap, outbreak: Outbreak | undefined, rng: Rng): WildRoll | null {
  if (!outbreak || outbreak.map !== map.id) return null;
  const random = (n: number) => randomCall(rng) % n;
  if (random(100) >= OUTBREAK_PERCENT) return null;
  // o surto da TV do Emerald (SetUpMassOutbreakEncounter) tem um nível só e golpes próprios
  return { species: outbreak.species, level: outbreak.min === outbreak.max ? outbreak.min : outbreak.min + random(outbreak.max - outbreak.min + 1), ...(outbreak.moves ? { moves: outbreak.moves } : {}) };
}

/** SweetScentWildEncounter: no mato (ou na água, surfando) o encontro vem na hora, sem a chance do passo. */
export function sweetScentEncounter(map: WorldMap, state: CampaignState, rng: Rng, outbreak?: Outbreak): WildRoll | null {
  const cell = cellAt(map, state.player.x, state.player.y);
  if (cell === undefined) return null;
  // SweetScentWildEncounter: no mato ou na água o cão lendário vem antes da tabela
  const kind = cellEncounter(cell);
  if ((kind === 1 || kind === 2) && tryRoamerEncounter(state, rng)) return { species: "", level: state.roamer!.pokemon.level, roamer: true };
  const tables = wildEncounters(map, state);
  if (state.surfing && cellEncounter(cell) === 2 && tables?.water) {
    const { species, level } = rollSlot(tables.water, WATER_SLOTS, 0, rng);
    return { species, level };
  }
  if (!state.surfing && cellEncounter(cell) === 1 && tables?.land) return outbreakRoll(map, outbreak, rng) ?? withLetter(map, rollSlot(tables.land, LAND_SLOTS, 0, rng));
  return null;
}

/** O que a equipe muda nos encontros: o primeiro da equipe (habilidade e item) e o nível que o Repel usa. */
export interface EncounterMods {
  /** gPlayerParty[0]: Stench/Illuminate e Cleanse Tag. */
  lead?: { ability?: string; heldItem?: string | null };
  /** IsWildLevelAllowedByRepel: o nível do primeiro Pokémon da equipe que ainda tem HP. */
  repelLevel?: number;
  /** Andando de Bicycle (PLAYER_AVATAR_FLAG_MACH_BIKE): a chance cai para 80%. */
  biking?: boolean;
  /** O Surto do evento (vale só no mato do mapa dele). */
  outbreak?: Outbreak;
}

/** GetAbilityEncounterRateModType: Stench corta pela metade, Illuminate dobra. */
function abilityMod(mods?: EncounterMods): 0 | 1 | 2 {
  if (mods?.lead?.ability === "stench") return 1;
  if (mods?.lead?.ability === "illuminate") return 2;
  return 0;
}

/**
 * wild_encounter.c: cooldown de passos (HandleWildEncounterCooldown), dado global de 60% ao trocar de bloco
 * e chance da rota (DoWildEncounterRateTest, ×16 de 1600), com Bicycle, Cleanse Tag, Stench/Illuminate e Repel.
 */
/** Um encontro sorteado: a espécie da tabela, ou o cão lendário (roamer). */
export interface WildRoll {
  species: string;
  level: number;
  roamer?: boolean;
  /** A letra do Unown (0 = A ... 27 = ?) nas câmaras de Tanoby. */
  letter?: number;
  /** Os golpes do surto da TV. */
  moves?: readonly string[];
}

export function encounterStep(map: WorldMap, cell: number, state: CampaignState, rng: Rng, mods?: EncounterMods): WildRoll | null {
  const behavior = cellBehavior(cell);
  const random = (n: number) => randomCall(rng) % n;
  // surfando valem os encontros da água (blocos com tipo de encontro 2), andando os do mato
  const surfing = Boolean(state.surfing);
  const tables = wildEncounters(map, state);
  const land = surfing ? tables?.water : tables?.land;
  const counters = state.encounter;
  if (cellEncounter(cell) !== (surfing ? 2 : 1) || !land) {
    counters.prevBehavior = behavior;
    return null;
  }
  const cleanseTag = mods?.lead?.heldItem === "cleanse-tag";
  const ability = abilityMod(mods);
  let minSteps = (land.rate >= 80 ? 0 : land.rate < 10 ? 8 : 8 - Math.floor(land.rate / 10)) * 256;
  let stepChance = 5 * 256;
  // HandleWildEncounterCooldown: a White Flute encurta a espera, a Black Flute dobra
  const flute = fluteMod(state);
  if (flute === 1) {
    minSteps -= Math.floor(minSteps / 2);
    stepChance += Math.floor(stepChance / 2);
  } else if (flute === 2) {
    minSteps *= 2;
    stepChance = Math.floor(stepChance / 2);
  }
  if (cleanseTag) {
    minSteps += Math.floor(minSteps / 3);
    stepChance -= Math.floor(stepChance / 3);
  }
  if (ability === 1) {
    minSteps *= 2;
    stepChance = Math.floor(stepChance / 2);
  } else if (ability === 2) {
    minSteps = Math.floor(minSteps / 2);
    stepChance *= 2;
  }
  if (counters.steps < Math.floor(minSteps / 256)) {
    counters.steps++;
    if (random(100) >= Math.floor(stepChance / 256)) {
      counters.prevBehavior = behavior;
      return null;
    }
  }
  if (counters.prevBehavior !== behavior && random(100) >= 60) {
    counters.prevBehavior = behavior;
    return null;
  }
  counters.prevBehavior = behavior;
  const repel = Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0) > 0;
  // AddToWildEncounterRateBuff: com Repel ativo o acúmulo zera em vez de crescer
  const missed = () => {
    counters.buff = repel ? 0 : counters.buff + land.rate;
    return null;
  };
  const rate = wildEncounterRate(land.rate, state, { buff: counters.buff, ...(mods?.biking ? { biking: true } : {}), cleanseTag, ability });
  if (random(1600) >= rate) return missed();
  // StandardWildEncounter: passou na taxa, o cão lendário tem 1 em 4 se estiver neste mapa (e o Repel também vale para ele)
  if (tryRoamerEncounter(state, rng)) {
    const level = state.roamer!.pokemon.level;
    if (repel && mods?.repelLevel !== undefined && level < mods.repelLevel) return null;
    battleStartCounters(state);
    return { species: "", level, roamer: true };
  }
  const swarm = surfing ? null : outbreakRoll(map, mods?.outbreak, rng);
  if (swarm) {
    if (repel && mods?.repelLevel !== undefined && swarm.level < mods.repelLevel) return missed();
    battleStartCounters(state);
    return swarm;
  }
  const roll = random(100);
  const slots = surfing ? WATER_SLOTS : LAND_SLOTS;
  const index = Math.max(0, slots.findIndex((limit) => roll < limit));
  const slot = land.mons[index] ?? land.mons[0]!;
  const level = slot.min + random(slot.max - slot.min + 1);
  // IsWildLevelAllowedByRepel: o Repel só deixa passar quem tem nível igual ou maior que o primeiro da equipe
  if (repel && mods?.repelLevel !== undefined && level < mods.repelLevel) return missed();
  battleStartCounters(state);
  return surfing ? { species: slot.species, level } : withLetter(map, { species: slot.species, level, slot: index });
}

/** O selvagem que começa a batalha: a espécie (número da Pokédex), o nível, o cão lendário e a letra do Unown. */
export interface WildEncounter {
  species: number;
  level: number;
  roamer?: boolean;
  letter?: number;
  moves?: readonly string[];
}

export interface WalkResult {
  steps: number;
  arrival: Arrival;
  label: string;
}

const QUIET_OPS = new Set(["lockall", "releaseall", "lock", "release", "end", "setvar", "setflag", "clearflag"]);

/** O gatilho só mexe em variáveis (o de sair da fila do bilhete em Vermilion): não para o jogador. */
export function isQuietTrigger(world: World, label: string): boolean {
  const lines = world.scripts.scripts[label];
  return Boolean(lines?.length) && lines!.every((line) => QUIET_OPS.has(line[0] ?? "") && (line[0] !== "setvar" || /^\d+$/.test(line[2] ?? "")));
}

/** Gatilho que só mexe em variáveis: roda na hora e o jogador segue andando. */
function quietTrigger(host: ScriptHost, label: string): boolean {
  if (!isQuietTrigger(host.world, label)) return false;
  const lines = host.world.scripts.scripts[label]!;
  for (const [op, name, amount] of lines) {
    if (op === "setvar" && name) host.state.vars[name] = Number(amount);
    if (op === "setflag" && name && !hasFlag(host.state, name)) host.state.flags.push(name);
    if (op === "clearflag" && name) host.state.flags = host.state.flags.filter((flag) => flag !== name);
  }
  return true;
}

/** SafariZoneTakeStep: no jogo Safari cada passo gasta um dos 600 (500 em Hoenn, com os comedouros); no último o tempo acaba. */
function safariStep(state: CampaignState, steps: number): boolean {
  if (!hasFlag(state, SAFARI_FLAG)) return false;
  stepFeeders(state, steps);
  const left = Math.max(0, Number(state.vars.SLIDEDEX_SAFARI_STEPS ?? 0) - steps);
  state.vars.SLIDEDEX_SAFARI_STEPS = left;
  return left === 0;
}

/**
 * CB2_EndSafariBattle: a última Safari Ball errou no meio da batalha (B_OUTCOME_NO_SAFARI_BALLS). O script acaba o jogo
 * Safari e o WarpIntoMap leva para a portaria, onde o atendente se despede (ON_FRAME).
 */
export async function safariOutOfBallsMidBattle(host: ScriptHost): Promise<void> {
  await runSilently(host, "SafariZone_EventScript_OutOfBallsMidBattle", mapEntry);
  const target = host.state.setWarp;
  host.state.setWarp = undefined;
  if (target) await mapEntry.enterMap(host, target.map, target.x, target.y, "up");
  await settle(host);
}

/** UpdateRepelCounter: cada passo gasta um do Repel; avisa quando acaba. */
function repelStep(state: CampaignState, steps: number): boolean {
  const left = Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0);
  if (left <= 0) return false;
  state.vars.VAR_REPEL_STEP_COUNT = Math.max(0, left - steps);
  return state.vars.VAR_REPEL_STEP_COUNT === 0;
}

/**
 * TryStartStepCountScript: a cada passo, a amizade conta até 128 e o veneno até 5.
 * Devolve quem desmaiou com o veneno neste passo (DoPoisonFieldEffect).
 */
function fieldStep(state: CampaignState, field: FieldParty): FieldMon[] | null {
  const counters = (state.stepCounters ??= { poison: 0, happiness: 0 });
  counters.happiness = (counters.happiness + 1) % 128;
  if (counters.happiness === 0) field.friendshipTicks++;
  // UpdateVsSeekerStepCounter vem antes do veneno: o passo em que as revanches acabam roda o EventScript_VsSeekerChargingDone
  // e não chega no veneno, no ovo, na Safari, no Repel nem no encontro (null)
  if (vsSeekerStep(state, Boolean(field.hasVsSeeker))) return null;
  // UpdatePoisonStepCounter: a cada 5 passos no FireRed e a cada 4 no Emerald
  counters.poison = (counters.poison + 1) % (state.region ? 4 : 5);
  if (counters.poison !== 0) return [];
  const fainted: FieldMon[] = [];
  for (const mon of field.mons) {
    if (!mon.poisoned) continue;
    if (mon.hp === 0 || --mon.hp === 0) {
      mon.fainted = true;
      fainted.push(mon);
    }
  }
  return fainted;
}

/**
 * ShouldEggHatch / TryProduceOrHatchEgg: os Pokémon da Day-Care de Four Island andam junto; com os dois lá, a cada
 * 256 passos do segundo a compatibilidade (em %) decide se aparece um ovo. O stepCounter de 8 bits chega a 255 a cada
 * 256 passos e tira um ciclo de cada ovo da equipe; o ovo que já estava em 0 choca (devolve a posição dele).
 */
export function eggStep(state: CampaignState, field: FieldParty | undefined, rng: Rng): number | undefined {
  const daycare = (state.eggDaycare ??= { mons: [], compatibility: 0, offspring: 0, counter: 0 });
  for (const mon of daycare.mons) mon.steps++;
  if (daycare.offspring === 0 && daycare.mons.length === 2 && (daycare.mons[1]!.steps & 0xff) === 0xff) {
    if (daycare.compatibility > Math.floor((random16(rng) * 100) / 0xffff)) {
      daycare.offspring = rollOffspringPersonality(rng);
      setFlag(state, "FLAG_PENDING_DAYCARE_EGG");
    }
  }
  daycare.counter = (daycare.counter + 1) & 0xff;
  if (daycare.counter !== 255 || !field?.eggs) return undefined;
  for (const egg of field.eggs) {
    if (egg.cycles !== 0) egg.cycles--;
    else return egg.index;
  }
  return undefined;
}

/**
 * Anda pelo caminho bloco a bloco: um gatilho do mapa (coord_event), um treinador, o veneno
 * derrubando alguém ou um encontro selvagem param o jogador no meio. Atualiza a posição e devolve
 * o que acontece ao chegar.
 */
export function walk(host: ScriptHost, route: Route, rng: Rng, field?: FieldParty): WalkResult {
  const { state } = host;
  const map = currentMap(host);
  let steps = 0;
  for (let index = 1; index < route.path.length; index++) {
    const node = route.path[index]!;
    const before = route.path[index - 1]!;
    const delta = Math.abs(node.x - before.x) + Math.abs(node.y - before.y);
    steps += delta;
    // GAME_STAT_STEPS: os passos de toda a aventura (o ranking de passos)
    state.vars.SLIDEDEX_STAT_STEPS = Number(state.vars.SLIDEDEX_STAT_STEPS ?? 0) + delta;
    // RunMassageCooldownStepCounter: a Daisy volta a fazer massagem depois de 500 passos
    // IncrementResortGorgeousStepCounter: depois de 250 passos a Selphy cansa de esperar (0xFFFF)
    if (Number(state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON ?? 0) !== 0) {
      const waited = Number(state.vars.VAR_RESORT_GOREGEOUS_STEP_COUNTER ?? 0) + delta;
      if (waited >= 250) {
        state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON = 0xffff;
        state.vars.VAR_RESORT_GOREGEOUS_STEP_COUNTER = 0;
      } else state.vars.VAR_RESORT_GOREGEOUS_STEP_COUNTER = waited;
    }
    // IncrementBirthIslandRockStepCount: os passos desde o último toque no triângulo (volta a 0 depois de 99)
    if (map.id === "MAP_BIRTH_ISLAND_EXTERIOR") {
      const counted = Number(state.vars.VAR_DEOXYS_INTERACTION_STEP_COUNTER ?? 0) + delta;
      state.vars.VAR_DEOXYS_INTERACTION_STEP_COUNTER = counted > 99 ? 0 : counted;
    }
    // IncrementRenewableHiddenItemStepCounter: os itens escondidos que voltam contam os passos
    renewableItemStep(state, delta);
    const massage = Number(state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER ?? 500);
    if (massage < 500) state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER = Math.min(500, massage + delta);
    const facing: Facing = node.x > before.x ? "right" : node.x < before.x ? "left" : node.y > before.y ? "down" : "up";
    state.player = { x: node.x, y: node.y, facing, elevation: node.z };
    if (state.region) {
      stepWeather(map, state);
      countRain(host);
      // um degrau é o único passo de dois blocos
      if (delta === 2) countStat(state, "JUMPED_DOWN_LEDGES");
      seeTrees(host);
      countRematchStep(state, delta);
      cyclingStep(host, map, route.path, index);
    }
    respawnInView(host);
    // entrou na água: o Pokémon do Surf leva o jogador; pisou na margem: desce
    if (node.water) state.surfing = true;
    else delete state.surfing;
    const here = liveCell(map, state.session.tiles, node.x, node.y);
    if (state.region) {
      emeraldTile(host, map, node, facing);
      const spun = spinMatAt(host, map, node.x, node.y);
      if (spun) state.player = { x: before.x, y: before.y, facing: opposite(facing), elevation: before.z };
      if (frameScript(host, map) || spun) return { steps, arrival: { kind: "none" }, label: route.destination.label };
    }
    if (here !== undefined && isForcedMovementTile(host.world, here) && index < route.path.length - 1) continue;
    // IcefallCaveIcePerStepCallback: o gelo fino racha; pisar no gelo rachado abre o buraco (VAR_TEMP_1 e o ON_FRAME do mapa)
    if (here !== undefined && map.id === ICEFALL_CAVE_ICE_MAP && cellBehavior(here) === host.world.behaviors.MB_THIN_ICE) crackIce(state, node.x, node.y);
    else if (here !== undefined && map.id === ICEFALL_CAVE_ICE_MAP && cellBehavior(here) === host.world.behaviors.MB_CRACKED_ICE) {
      (state.session.tiles ??= {})[node.x + "," + node.y] = { metatile: "METATILE_SeafoamIslands_IceHole", collision: 0 };
      state.vars.VAR_TEMP_1 = 1;
      state.pendingFrameScript = true;
      return { steps, arrival: { kind: "none" }, label: route.destination.label };
    }
    const trigger = triggerAt(state, map, node);
    if (trigger && !quietTrigger(host, trigger.script)) return { steps, arrival: { kind: "script", label: trigger.script }, label: route.destination.label };
    const trainer = spottedBy(host, field ? field.mons.filter((mon) => mon.hp > 0).length : 6);
    if (trainer) return { steps, arrival: { kind: "trainer", object: trainer }, label: route.destination.label };
    if (field) {
      const fainted: FieldMon[] = [];
      let hatch: number | undefined;
      let charged = false;
      for (let count = 0; count < delta; count++) {
        const stepped = fieldStep(state, field);
        if (!stepped) {
          charged = true;
          continue;
        }
        fainted.push(...stepped);
        // TryStartStepCountScript: o passo do veneno não chega no ShouldEggHatch (nem na Day-Care da Route 5)
        if (!stepped.length) {
          if (state.daycare) state.daycare.steps++;
          hatch ??= eggStep(state, field, rng);
        }
      }
      if (fainted.length) {
        const blackout = field.mons.every((mon) => mon.hp === 0);
        return { steps, arrival: { kind: "poison", fainted: fainted.map((mon) => mon.name), blackout }, label: route.destination.label };
      }
      if (hatch !== undefined) {
        state.vars.VAR_0x8004 = hatch;
        return { steps, arrival: { kind: "script", label: "EventScript_EggHatch" }, label: route.destination.label };
      }
      if (charged) continue;
    } else
      for (let count = 0; count < delta; count++) {
        if (state.daycare) state.daycare.steps++;
        eggStep(state, undefined, rng);
      }
    const called = state.region && emeraldStepScript(state, map);
    if (called) return { steps, arrival: { kind: "script", label: called }, label: route.destination.label };
    // TryStartStepBasedScript: o SafariZoneTakeStep (no TryStartStepCountScript) vem antes do UpdateRepelCounter
    if (safariStep(state, delta)) return { steps, arrival: { kind: "script", label: "SafariZone_EventScript_TimesUp" }, label: route.destination.label };
    const caller = state.region && incomingCall(host, map, delta, field?.lead);
    if (caller) return { steps, arrival: { kind: "call", trainer: caller }, label: route.destination.label };
    if (repelStep(state, delta)) return { steps, arrival: { kind: "repel" }, label: route.destination.label };
    const cell = liveCell(map, state.session.tiles, node.x, node.y);
    if (cell !== undefined && (map.id === PIKE_WILD_ROOM || map.id === PYRAMID_FLOOR)) {
      const wild = (map.id === PYRAMID_FLOOR ? pyramidEncounter : pikeEncounter)(host, rng, cellBehavior(cell));
      if (wild) return { steps, arrival: { kind: "encounter", ...wild }, label: route.destination.label };
    } else if (cell !== undefined && index < route.path.length) {
      const repelLevel = field?.mons.find((mon) => mon.hp > 0)?.level;
      const wild = encounterStep(map, cell, state, rng, { ...(field?.lead ? { lead: field.lead } : {}), ...(repelLevel !== undefined ? { repelLevel } : {}), biking: biking(map, state), ...(host.outbreak ? { outbreak: host.outbreak } : {}) });
      if (wild) {
        const species = wild.roamer ? state.roamer?.pokemon.species : host.speciesDex(wild.species);
        if (species) return { steps, arrival: { kind: "encounter", species, level: wild.level, ...(wild.roamer ? { roamer: true } : {}), ...(wild.letter !== undefined ? { letter: wild.letter } : {}), ...(wild.moves ? { moves: wild.moves } : {}) }, label: route.destination.label };
      }
    }
  }
  state.player.facing = route.goal.facing;
  return { steps, arrival: route.goal.arrival, label: route.destination.label };
}

/** A rodada no mato procura por até 30 segundos de caminhada. */
export const GRASS_SEARCH_MS = 30_000;

/** O bloco tem encontro do jeito que o jogador está: mato (ou chão de caverna) andando, água surfando. */
function encounterCell(host: Walker, map: WorldMap, node: Node): boolean {
  const cell = liveCell(map, host.state.session.tiles, node.x, node.y);
  const tables = wildEncounters(map, host.state);
  const table = host.state.surfing ? tables?.water : tables?.land;
  return cell !== undefined && Boolean(table) && cellEncounter(cell) === (host.state.surfing ? 2 : 1) && !isForcedMovementTile(host.world, cell);
}

/**
 * A rodada clássica para achar Pokémon: andar para lá e para cá entre o bloco do jogador e um vizinho com encontro
 * (girar parado não conta no jogo; só o passo para um bloco novo chama o encontro). Prefere o vizinho em que os dois
 * blocos têm encontro (sem a troca de tipo de bloco, que corta 40% no dado de 60%). null se não há mato do lado.
 */
export function grassRoute(host: Walker, maxSteps: number): Route | null {
  if (host.state.script) return null;
  const map = currentMap(host);
  const here: Node = { x: host.state.player.x, y: host.state.player.y, z: host.state.player.elevation, ...(host.state.surfing ? { water: true } : {}) };
  const candidates: { node: Node; facing: Facing }[] = [];
  for (const facing of FACINGS) {
    const moved = stepOnce(host, map, here, facing);
    if (!moved || moved.cost !== 1 || isWarp(map, moved.node.x, moved.node.y, host) || Boolean(moved.node.water) !== Boolean(here.water)) continue;
    const back = stepOnce(host, map, moved.node, opposite(facing));
    if (!back || back.node.x !== here.x || back.node.y !== here.y) continue;
    if (encounterCell(host, map, moved.node)) candidates.push({ node: moved.node, facing });
  }
  if (!candidates.length || maxSteps < 1) return null;
  // na beira do mato: entra e vai e volta entre dois blocos de mato
  let first = candidates[0]!;
  let second: { node: Node; facing: Facing } = { node: here, facing: opposite(first.facing) };
  if (!encounterCell(host, map, here)) {
    for (const candidate of candidates) {
      const inner = FACINGS.map((facing) => ({ moved: stepOnce(host, map, candidate.node, facing), facing })).find(
        ({ moved, facing }) => moved && moved.cost === 1 && !isWarp(map, moved.node.x, moved.node.y, host) && (moved.node.x !== here.x || moved.node.y !== here.y) && encounterCell(host, map, moved.node) && stepOnce(host, map, moved.node, opposite(facing))?.node.x === candidate.node.x,
      );
      if (inner?.moved) {
        first = candidate;
        second = { node: inner.moved.node, facing: inner.facing };
        break;
      }
    }
  }
  const path: Node[] = [here];
  const facings: Facing[] = [];
  for (let index = 1; index <= maxSteps; index++) {
    const toFirst = index % 2 === 1;
    path.push(toFirst ? first.node : second.node);
    facings.push(index === 1 ? first.facing : toFirst ? opposite(second.facing) : second.facing);
  }
  const last = path[path.length - 1]!;
  const goal: Goal = { x: last.x, y: last.y, facing: facings[facings.length - 1]!, arrival: { kind: "none" } };
  return { destination: { key: "grass", label: "Procurando Pokémon", emoji: "🌿", goals: [goal], targets: [] }, goal, path, steps: maxSteps };
}

/**
 * EventScript_PC (data/scripts/pc.inc): do encontro com o Celio até o porto de Three Island
 * (FLAG_SYS_PC_STORAGE_DISABLED) o PC só avisa que está fora do ar (EventScript_PCDisabled).
 */
function bootPC(host: ScriptHost): void {
  const { state, world } = host;
  if (hasFlag(state, "FLAG_SYS_PC_STORAGE_DISABLED")) {
    state.frames.push(snapshot(host, "Os serviços de sempre do PC não estão disponíveis…"));
    return;
  }
  state.script = { stack: [], pause: { kind: "pc" } };
  state.frames.push(snapshot(host, formatText(host, world.texts.Text_PlayerBootedUpPC ?? "{PLAYER} ligou o PC.")));
}

/** GetCoordEventScriptAtPosition: o gatilho do bloco, se a variável dele está no valor da cena (em Hoenn, na mesma altura). */
function triggerAt(state: CampaignState, map: WorldMap, at: Node) {
  return map.coords.find((coord) => coord.x === at.x && coord.y === at.y && coord.var !== "0" && coord.var !== RUN_NOW && (!state.region || coord.elevation === 0 || at.z === 0 || coord.elevation === at.z) && String(getVar(state, coord.var)) === String(Number(coord.value)));
}

/** Chegou: fala com quem estava indo, entra na porta, troca de mapa ou começa a cena do gatilho. */
export async function arrive(host: ScriptHost, arrival: Arrival): Promise<{ encounter?: WildEncounter; soon?: string; closed?: string }> {
  const { state, world } = host;
  // o lugar fechado pela moderação: o jogador fica na porta (ou na divisa), como numa passagem bloqueada
  if ((arrival.kind === "warp" || arrival.kind === "connection") && arrival.map !== state.map && host.closed?.has(arrival.map)) return { closed: host.closed.get(arrival.map)! };
  const map = currentMap(host);
  state.vars.VAR_FACING = DIR_VALUES[state.player.facing];
  switch (arrival.kind) {
    case "none":
      break;
    case "encounter":
      return { encounter: { species: arrival.species, level: arrival.level, ...(arrival.roamer ? { roamer: true } : {}), ...(arrival.letter !== undefined ? { letter: arrival.letter } : {}), ...(arrival.moves ? { moves: arrival.moves } : {}) } };
    case "script":
      if (arrival.onto) state.player = { ...state.player, ...step(state.player, state.player.facing) };
      await startScript(host, arrival.label, mapEntry);
      break;
    case "linkcard": {
      // TryInteractWithPlayer + GetSeeingLinkPlayerCardMsg: o nome (e a cor do cartão pelas estrelas) em STR_VAR_1/2
      const peer = state.link?.taken?.find((entry) => entry.userId === arrival.userId);
      if (!peer) break;
      state.strVars.STR_VAR_1 = peer.name ?? "Treinador";
      state.strVars.SLIDEDEX_LINK_CARD = arrival.userId;
      const stars = Math.min(peer.stars ?? 0, CARD_COLORS.length);
      if (stars) state.strVars.STR_VAR_2 = CARD_COLORS[stars - 1]!;
      await startScript(host, peer.busy ? "CableClub_EventScript_TooBusyToNotice" : stars ? "CableClub_EventScript_ReadTrainerCardColored" : "CableClub_EventScript_ReadTrainerCard", mapEntry);
      break;
    }
    case "talk": {
      const object = map.objects.find((entry) => entry.id === arrival.object);
      if (!object) break;
      state.vars.VAR_LAST_TALKED = object.id;
      const gfx = sceneObjects(world, state).find((entry) => entry.id === object.id)?.gfx ?? object.gfx;
      const named = state.region && hoennNamed(gfx, object.script);
      await startScript(host, object.script, mapEntry, named ? { name: named[0], emoji: named[1] } : speakerOf(gfx, host.rivalName, state.region));
      break;
    }
    case "trainer":
      await trainerApproach(host, arrival.object);
      break;
    case "call":
      await receiveCall(host, arrival.trainer);
      return {};
    case "bg": {
      const bg = map.bgs[arrival.index];
      if (!bg?.script) break;
      if (!world.scripts.scripts[bg.script]) {
        if (/_PC$/.test(bg.script)) bootPC(host);
        break;
      }
      await startScript(host, bg.script, mapEntry, signOf(bg.script, state.region));
      break;
    }
    case "pc":
      bootPC(host);
      return {};
    case "gate":
      turnGate(host, map);
      break;
    case "dive": {
      // TrySetDiveWarp: o mesmo bloco no mapa de baixo (ou de cima); sem ligação, o ON_DIVE_WARP e o setdivewarp do mapa
      const under = map.type === "MAP_TYPE_UNDERWATER";
      const onDive = !(under ? map.emerge : map.dive) && mapScript(world, map, "MAP_SCRIPT_ON_DIVE_WARP");
      if (onDive) await runSilently(host, onDive, mapEntry);
      const target = diveTarget(host, map);
      if (!target || !world.maps[target.map]) return {};
      const diver = host.abilities?.moves.dive;
      if (!under && diver) state.frames.push(snapshot(host, diver + " usou Dive!"));
      await mapEntry.enterMap(host, target.map, target.x, target.y, state.player.facing);
      break;
    }
    case "wireless":
      // CableClub_EventScript_ShowWirelessCommunicationScreen: antes da Pokédex (CableClub_EventScript_NotReadyYet) está em ajustes
      if (!hasFlag(state, "FLAG_SYS_POKEDEX_GET")) {
        state.frames.push(snapshot(host, "Parece que está passando por ajustes…"));
        return {};
      }
      state.script = { stack: [], pause: { kind: "wireless" } };
      return {};
    case "repel": {
      // Repel automático (Opções): usa outro igual ao último, se ainda tiver
      const again = state.options?.autoRepel ? state.lastRepel : undefined;
      const constant = again ? "ITEM_" + again.item.toUpperCase().replace(/-/g, "_") : undefined;
      if (again && constant && (await host.removeItem(constant, 1))) {
        state.vars.VAR_REPEL_STEP_COUNT = again.steps;
        state.frames.push(snapshot(host, "O efeito do Repel acabou… " + host.playerName + " usou outro " + host.itemName(constant) + "!"));
        return {};
      }
      state.frames.push(snapshot(host, "O efeito do Repel acabou…" + (again && constant ? " Não há mais " + host.itemName(constant) + " na mochila." : "")));
      return {};
    }
    case "hidden": {
      // EventScript_HiddenItemScript: pega o item e a flag faz ele sumir para sempre
      const bg = map.bgs[arrival.index];
      if (!bg?.item || (bg.flag && hasFlag(state, bg.flag))) return {};
      const quantity = bg.quantity ?? 1;
      // ITEM_NONE são fichas (EventScript_TryPickUpHiddenCoins): sem o Coin Case ou com ele cheio (CheckAddCoins, mais de 9.999)
      // as fichas ficam no chão; senão vão para o Coin Case
      if (bg.item === "ITEM_NONE") {
        const found = host.playerName + " encontrou " + quantity + " fichas!";
        const have = Number(state.vars.SLIDEDEX_COINS ?? 0);
        if (!hasFlag(state, "FLAG_GOT_COIN_CASE")) state.frames.push(snapshot(host, found), snapshot(host, "Que pena! Não tem onde guardar as fichas…"));
        else if (have + quantity > MAX_COINS) state.frames.push(snapshot(host, found), snapshot(host, "Que pena! O Coin Case está cheio…"));
        else {
          state.vars.SLIDEDEX_COINS = addCoins(have, quantity);
          if (bg.flag) setFlag(state, bg.flag);
          if (state.session.revealed) state.session.revealed = state.session.revealed.filter((index) => index !== arrival.index);
          state.frames.push(snapshot(host, found), snapshot(host, host.playerName + " guardou as fichas no Coin Case."));
        }
        return {};
      }
      if (!(await host.addItem(bg.item, quantity))) {
        state.frames.push(snapshot(host, "Não há espaço na mochila para " + host.itemName(bg.item) + "."));
        return {};
      }
      if (bg.flag && !hasFlag(state, bg.flag)) state.flags.push(bg.flag);
      if (state.session.revealed) state.session.revealed = state.session.revealed.filter((index) => index !== arrival.index);
      state.frames.push(snapshot(host, host.playerName + " encontrou " + (quantity > 1 ? quantity + "× " : "") + host.itemName(bg.item) + "!"));
      return {};
    }
    case "fish": {
      const rod = { "old-rod": "Old Rod", "good-rod": "Good Rod", "super-rod": "Super Rod" }[arrival.rod];
      const fished = fishBite(map, arrival.rod, host.rng ?? cryptoRng);
      const bite = (state.region && fished && feebasBite(host, map)) || fished;
      const species = bite ? host.speciesDex(bite.species) : undefined;
      if (state.region) televiseFishing(host, species);
      if (!bite || !species) {
        state.frames.push(snapshot(host, host.playerName + " usou a " + rod + "! … … … Nem uma beliscada…"));
        return {};
      }
      state.frames.push(snapshot(host, host.playerName + " usou a " + rod + "! … … … Opa! Fisgou um Pokémon!"));
      countStat(state, "FISHING_ENCOUNTERS");
      battleStartCounters(state);
      return { encounter: { species, level: bite.level } };
    }
    case "push": {
      // Strength: a pedra anda um bloco para onde o jogador está virado (some ao sair do mapa, como no jogo)
      const object = map.objects.find((entry) => entry.id === arrival.object);
      if (!object) return {};
      const position = objectPosition(state, object);
      const target = boulderTarget(host, map, position, state.player.facing);
      if (!target) {
        state.frames.push(snapshot(host, "A pedra não se mexe."));
        return {};
      }
      state.session.objects[object.id] = { ...target, facing: position.facing };
      recordMove(state, object.id, [position, target], position.facing);
      const behavior = cellBehavior(liveCell(map, state.session.tiles, target.x, target.y) ?? 0);
      // HandleBoulderFallThroughHole: a pedra cai pelo buraco e aparece no andar de baixo (a flag dela no trainerType)
      if (behavior === world.behaviors.MB_FALL_WARP) {
        if (object.flag) setFlag(state, object.flag);
        if (object.trainerType?.startsWith("FLAG_")) setFlag(state, object.trainerType, false);
        delete state.session.objects[object.id];
        state.frames.push(snapshot(host, "A pedra caiu pelo buraco!"));
        return {};
      }
      // HandleBoulderActivateVictoryRoadSwitch: pedra no botão roda o script do coord event dali
      if (behavior === world.behaviors.MB_STRENGTH_BUTTON) {
        const trigger = map.coords.find((coord) => coord.x === target.x && coord.y === target.y);
        if (trigger) {
          await startScript(host, trigger.script, mapEntry);
          break;
        }
      }
      return {};
    }
    case "poison": {
      for (const name of arrival.fainted) state.frames.push(snapshot(host, name + " desmaiou!"));
      if (!arrival.blackout) return {};
      // EventScript_FrontierFieldWhiteOut: na Battle Pike, na Battle Pyramid e no Trainer Hill o desafio acaba, sem perder dinheiro
      if (inBattlePike(map.id) || inBattlePyramid(map.id) || inHillChallenge(state)) {
        state.frames.push(snapshot(host, formatText(host, world.texts.gText_PlayerWhitedOut ?? "{PLAYER} apagou!")));
        await startScript(host, inBattlePike(map.id) ? "BattleFrontier_BattlePike_EventScript_Retire" : inBattlePyramid(map.id) ? PYRAMID_RETIRE : "TrainerHill_1F_EventScript_Lost", mapEntry);
        break;
      }
      // EventScript_FieldWhiteOut: perde o dinheiro e volta para o último Centro Pokémon
      const loss = (await host.fieldWhiteOut?.()) ?? 0;
      state.frames.push(snapshot(host, host.playerName + " não tem mais Pokémon em condição de lutar!" + (loss > 0 ? " " + host.playerName + " entrou em pânico e perdeu ₽" + loss.toLocaleString("pt-BR") + "…" : "") + " … … … " + host.playerName + " apagou!"));
      await whiteOut(host);
      return {};
    }
    case "warp": {
      // saída do elevador: vai para o andar escolhido (gSaveBlock1Ptr->dynamicWarp)
      if (arrival.map === "MAP_DYNAMIC") {
        if (!(await dynamicWarp(host, mapEntry))) return { soon: "Elevador" };
        break;
      }
      const target = world.maps[arrival.map];
      const warp = target?.warps[arrival.warp];
      if (!target || !warp) return { soon: mapLabel(arrival.map) };
      // SetupWarp: entrando num mapa cuja saída é MAP_DYNAMIC (o elevador), ela leva de volta para esta porta
      if (warp.dest === "MAP_DYNAMIC") {
        const from = map.warps.findIndex((entry) => entry.dest === arrival.map && entry.destWarp === arrival.warp && entry.x === state.player.x && entry.y === state.player.y);
        const index = from >= 0 ? from : map.warps.findIndex((entry) => entry.dest === arrival.map && entry.destWarp === arrival.warp);
        if (index >= 0) state.dynamicWarp = { map: map.id, warp: index };
      }
      // UpdateEscapeWarp: saindo de fora (menos da Viridian Forest) para dentro, o Escape Rope volta para cá
      if (isOutdoors(map) && !isOutdoors(target) && map.id !== "MAP_VIRIDIAN_FOREST" && map.id !== "MAP_PETALBURG_WOODS") state.escapeWarp = { map: map.id, x: state.player.x, y: state.player.y + (state.player.facing === "down" ? 0 : 1) };
      const fell = cellBehavior(liveCell(map, state.session.tiles, state.player.x, state.player.y) ?? 0) === world.behaviors.MB_FALL_WARP;
      // DoMossdeepGymWarp (SKIP_OBJECT_EVENT_LOAD): de um teleporte para o outro, quem as setas mexeram fica onde está
      const kept = state.region && arrival.map === map.id && behaviorName(world, liveCell(map, state.session.tiles, state.player.x, state.player.y) ?? 0) === "MB_MOSSDEEP_GYM_WARP" ? state.session.objects : undefined;
      await mapEntry.enterMap(host, arrival.map, warp.x, warp.y, state.player.facing);
      if (kept) state.session.objects = { ...kept, ...state.session.objects };
      // FallWarpEffect_7: caindo na água das Seafoam Islands B3F/B4F o jogador já sai surfando e a correnteza o leva
      const landed = liveCell(target, state.session.tiles, state.player.x, state.player.y);
      if (fell && SEAFOAM_CURRENT_MAPS.has(arrival.map) && landed !== undefined && isSurfable(world, landed)) {
        state.surfing = true;
        state.player.elevation = cellElevation(landed) || state.player.elevation;
        state.vars.VAR_TEMP_1 = 1;
      }
      break;
    }
    case "ask":
      state.session.passage = { key: arrival.key, label: arrival.label, x: state.player.x, y: state.player.y };
      break;
    case "connection":
      if (!world.maps[arrival.map]) return { soon: mapLabel(arrival.map) };
      await mapEntry.enterMap(host, arrival.map, arrival.x, arrival.y, arrival.facing, true);
      if (state.region) {
        // o passo que atravessa a divisa também é um passo: a cena do primeiro bloco do mapa novo começa ali (Route 101)
        await settle(host);
        const trigger = !state.script && state.map === arrival.map && triggerAt(state, world.maps[arrival.map]!, { x: state.player.x, y: state.player.y, z: state.player.elevation });
        if (trigger && !quietTrigger(host, trigger.script)) await startScript(host, trigger.script, mapEntry);
      }
      break;
  }
  await settle(host);
  return {};
}

/**
 * Fim do Hall da Fama (SetWarpsToRollCredits): VAR_MAP_SCENE_INDIGO_PLATEAU_EXTERIOR = 1 e o jogador na porta da Liga,
 * onde o ON_FRAME roda a cena dos créditos até DoCredits.
 */
export async function finishHallOfFame(host: ScriptHost): Promise<void> {
  const { state } = host;
  if (state.script?.pause?.kind !== "hall-of-fame") return;
  state.frames = [];
  if (state.region) {
    // hall_of_fame.c Task_Hof_HandleExit: no Emerald os créditos começam direto (CB2_StartCreditsSequence)
    state.script.pause = { kind: "credits" };
    return;
  }
  await resumeScript(host);
  state.script = undefined;
  state.vars.VAR_MAP_SCENE_INDIGO_PLATEAU_EXTERIOR = 1;
  await mapEntry.enterMap(host, "MAP_INDIGO_PLATEAU_EXTERIOR", 11, 6, "down");
  await settle(host);
}

/**
 * Fim dos créditos: o jogo volta para a tela de título e o "Continuar" começa em Pallet Town
 * (SetContinueGameWarpToHealLocation(HEAL_LOCATION_PALLET_TOWN), na frente da casa do jogador). No Emerald, no quarto
 * do jogador, que o script do Hall da Fama já marcou com setrespawn (post_battle_event_funcs.c GameClear).
 */
export async function finishCredits(host: ScriptHost): Promise<void> {
  const { state } = host;
  if (state.script?.pause?.kind !== "credits") return;
  state.frames = [];
  await resumeScript(host);
  state.script = undefined;
  const heal = host.world.healLocations.find((entry) => entry.id === (state.region ? state.respawn : "HEAL_LOCATION_PALLET_TOWN"));
  await mapEntry.enterMap(host, heal?.map ?? "MAP_PALLET_TOWN", heal?.x ?? 6, heal?.y ?? 8, "down");
  await settle(host);
}

/** setrespawn -> o Centro Pokémon da heal_locations.json, na frente da Enfermeira (dois blocos abaixo dela). */
export function respawnPoint(world: World, id: string): { map: string; x: number; y: number } | undefined {
  const heal = world.healLocations.find((entry) => entry.id === id);
  if (!heal || heal.respawnMap === "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F") return undefined;
  if (!heal.respawnMap) return { map: heal.map, x: heal.x, y: heal.y };
  const map = world.maps[heal.respawnMap];
  if (!map) return undefined;
  const nurse = map.objects.find((object) => object.id === heal.respawnNpc);
  return { map: map.id, x: nurse?.x ?? 7, y: nurse ? nurse.y + 2 : 4 };
}

/**
 * Overworld_ResetStateAfterFly, AfterTeleport, AfterDigEscRope e AfterWhitingOut (overworld.c): saindo voando, com
 * Teleport, Dig, Escape Rope ou desmaiando, o jogador deixa a Cycling Road (FLAG_SYS_ON_CYCLING_ROAD e
 * VAR_MAP_SCENE_ROUTE16), sai do modo Safari (FLAG_SYS_SAFARI_MODE e VAR_MAP_SCENE_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE) e o
 * Flash apaga. O Strength já zera a cada mapa (resetMapData).
 */
export function resetStateAfterWarpOut(state: CampaignState): void {
  if (state.region) {
    const cleared = new Set(["FLAG_SYS_CYCLING_ROAD", "FLAG_SYS_CRUISE_MODE", SAFARI_FLAG, "FLAG_SYS_USE_STRENGTH", "FLAG_SYS_USE_FLASH"]);
    state.flags = state.flags.filter((flag) => !cleared.has(flag));
    delete state.vars.SLIDEDEX_SAFARI_BALLS;
    delete state.vars.SLIDEDEX_SAFARI_STEPS;
    return;
  }
  state.flags = state.flags.filter((flag) => flag !== "FLAG_SYS_ON_CYCLING_ROAD" && flag !== "FLAG_SYS_FLASH_ACTIVE" && flag !== SAFARI_FLAG);
  state.vars.VAR_MAP_SCENE_ROUTE16 = 0;
  state.vars.VAR_MAP_SCENE_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE = 0;
  delete state.vars.SLIDEDEX_SAFARI_BALLS;
  delete state.vars.SLIDEDEX_SAFARI_STEPS;
}

/** Desmaiou todo mundo: volta para a casa (Mamãe) ou para o último Centro Pokémon. */
export async function whiteOut(host: ScriptHost): Promise<void> {
  const { state } = host;
  state.script = undefined;
  if (state.region) {
    resetStateAfterWarpOut(state);
    await hoennWhiteOut(host);
    state.pendingFrameScript = false;
    return;
  }
  // DoWhiteOut (overworld.c): RunScriptImmediately(EventScript_ResetEliteFourEnd), a Elite dos Quatro recomeça
  await runSilently(host, "EventScript_ResetEliteFour", mapEntry);
  resetStateAfterWarpOut(state);
  const center = respawnPoint(host.world, state.respawn);
  // FieldCB_RushInjuredPokemonToCenter (field_screen_effect.c:387): o texto de quem correu para o Centro (ou para casa) e,
  // depois, EventScript_AfterWhiteOutHeal (a enfermeira) ou EventScript_AfterWhiteOutMomHeal (white_out.inc)
  const rushed = " protegendo os Pokémon exaustos e desmaiados de mais danos…";
  if (center) {
    await mapEntry.enterMap(host, center.map, center.x, center.y, "up");
    state.frames.push(snapshot(host, host.playerName + " correu para um Centro Pokémon," + rushed));
    const nurse = { name: "Enfermeira", emoji: npcEmoji("OBJ_EVENT_GFX_NURSE", "👩‍⚕️") };
    state.frames.push({ ...snapshot(host, "Primeiro, você deve restaurar a saúde dos seus Pokémon."), speaker: nurse });
    const healed = "Seus Pokémon foram curados e estão em plena forma.";
    // EventScript_AfterWhiteOutHealMsgPreBrock: antes da insígnia do Brock a enfermeira lembra das Potions
    const advice = hasFlag(state, "FLAG_DEFEATED_BROCK")
      ? healed + " Esperamos que você se saia bem!"
      : healed + " Se a energia dos seus Pokémon, o HP, estiver baixa, venha nos ver. Se você pretende ir longe, é bom comprar algumas Potions no Poké Mart. Esperamos que você se saia bem!";
    state.frames.push({ ...snapshot(host, advice), speaker: nurse });
  } else {
    await mapEntry.enterMap(host, "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F", 8, 5, "up");
    state.frames.push(snapshot(host, host.playerName + " correu de volta para casa," + rushed));
    const mom = { name: "Mamãe", emoji: npcEmoji("OBJ_EVENT_GFX_MOM", "👩") };
    state.frames.push({ ...snapshot(host, host.playerName + "! " + (host.female ? "Bem-vinda" : "Bem-vindo") + " de volta. Parece que você passou por uma bela experiência. Talvez seja bom descansar um pouco."), speaker: mom });
    state.frames.push({
      ...snapshot(host, "Ah, que bom! Você e seus Pokémon estão ótimos. Acabei de falar com o Prof. Oak. Ele disse que a energia dos Pokémon é medida em HP. Se seus Pokémon perderem HP, dá para recuperar em qualquer Centro Pokémon. Se você vai viajar para longe, o Treinador esperto leva Potions do Poké Mart. Me deixe orgulhosa, " + (host.female ? "querida" : "querido") + "! Cuide-se!"),
      speaker: mom,
    });
  }
  state.pendingFrameScript = false;
}
