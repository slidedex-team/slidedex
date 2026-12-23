import { cryptoRng, lcgRng, randomCall } from "../../../domain/pokemon/rng.js";
import type { PyramidRules } from "../../../domain/battle/state.js";
import type { PokemonDataSource, PokemonInstance, Rng } from "../../../domain/pokemon/types.js";
import { facingBetween, fixTrainerFacing, getVar, objectPosition, pauseScript, pushScriptText, scriptText, scriptValue, type Outcome, type ScriptHost } from "../script.js";
import { battleStartCounters, type CampaignState } from "../state.js";
import type { Destination, Walker } from "../engine.js";
import { cellBehavior, type World, type WorldMap, type WorldObject } from "../world.js";
import { frontierData, frontierSpeech } from "./frontierData.js";
import { FRONTIER_LVL, FRONTIER_STAGES_PER_CHALLENGE, frontierLevel, scaledTrainerId } from "./frontierParty.js";
import { CHALLENGE_STATUS, frontierBattle, frontierState, resetSketch, trainerGfx, winStreak } from "./frontier.js";
import { leadScares, wildLevelRolls, wildSlot, wildStep } from "./frontierWild.js";
import { addPyramidItem, compactPyramidBag, hasPyramidSpace, newPyramidBag, storeHeldItems, type PyramidBag } from "./pyramidBag.js";
import type { EmeraldContext, EmeraldPart } from "./parts.js";

/** A Battle Pyramid (battle_pyramid.c), na ordem dos Random() do jogo. */

export const PYRAMID_FLOOR = "MAP_BATTLE_FRONTIER_BATTLE_PYRAMID_FLOOR";
export const PYRAMID_TOP = "MAP_BATTLE_FRONTIER_BATTLE_PYRAMID_TOP";
const SQUARE = "MAP_BATTLE_PYRAMID_SQUARE";
export const PYRAMID_RETIRE = "BattlePyramid_Retire";
const NEXT_FLOOR = "BattlePyramid_WarpToNextFloor";
/** Quatro pedaços de lado, cada um de 8x8 blocos. */
const SQUARES = 16;
const WIDE = 4;
const SIDE = 8;
const SIZE = WIDE * SIDE;
const ROUNDS = 20;
const MAX_LIGHT = 120;
const NO_TRAINER = 0xffff;
const ITEM_BALL = "OBJ_EVENT_GFX_ITEM_BALL";
/** O nível dos espaços de gBattlePyramidWildMonHeaders, que é o que o Keen Eye e o Intimidate comparam. */
const HEADER_LEVEL = 5;
const PERFECT_STREAK = 140;
/** HINT_* */
const HINT = { EXIT: 0, ITEMS: 1, TRAINERS: 2 } as const;
/** Os tipos de dica 3 a 8: a saída, se ela está a essa distância, ou o que falta no andar. */
const MIXED_HINTS: Record<number, [distance: number, otherwise: number]> = { 3: [8, HINT.TRAINERS], 4: [8, HINT.ITEMS], 5: [16, HINT.TRAINERS], 6: [16, HINT.ITEMS], 7: [24, HINT.TRAINERS], 8: [24, HINT.ITEMS] };

/** Quem está no andar: o número dele (localId - 1, o mesmo de trainerIds), a posição e de que pedaço (e lugar da lista dele) saiu. */
export interface PyramidObject {
  slot: number;
  square: number;
  index: number;
  x: number;
  y: number;
  /** HidePyramidItem */
  taken?: true;
}

export interface PyramidState {
  /** pyramidRandoms */
  randoms: number[];
  /** pyramidTrainerFlags, pela posição em trainerIds. */
  beaten: number[];
  /** pyramidLightRadius */
  light: number;
  objects: PyramidObject[];
  /** pyramidBag, uma por nível. */
  bags: PyramidBag[];
}

export function pyramidState(state: CampaignState): PyramidState {
  return (frontierState(state).pyramid ??= { randoms: [0, 0, 0, 0], beaten: [], light: 0, objects: [], bags: [newPyramidBag(), newPyramidBag()] });
}

/** InBattlePyramid_ */
export const inBattlePyramid = (map: string): boolean => map === PYRAMID_FLOOR || map === PYRAMID_TOP;

const rngOf = (host: ScriptHost): Rng => host.rng ?? cryptoRng;
const floorOf = (state: CampaignState): number => Math.min(frontierState(state).battle, FRONTIER_STAGES_PER_CHALLENGE - 1);
export const pyramidRound = (state: CampaignState): number => Math.floor(winStreak(state) / FRONTIER_STAGES_PER_CHALLENGE);
const has = (bits: number, square: number): boolean => ((bits >> square) & 1) !== 0;

/** GetPyramidFloorTemplateId */
export function floorTemplate(state: CampaignState) {
  const { options, optionOffsets, templates } = frontierData().pyramid;
  const roll = pyramidState(state).randoms[3]! % 100;
  const option = options.slice(optionOffsets[floorOf(state)]!).find(([limit]) => roll < limit!);
  return templates[option?.[1] ?? 0]!;
}

/** GetPyramidFloorLayoutOffsets: qual dos 16 mapas pequenos está em cada pedaço do andar. */
function floorSquares(state: CampaignState): number[] {
  const { randoms } = pyramidState(state);
  const { squares } = floorTemplate(state);
  const pick = (bits: number) => Array.from({ length: SIDE }, (_, index) => squares[(bits >> (3 * index)) & 7]!);
  return [...pick(randoms[0]! | (randoms[1]! << 16)), ...pick((randoms[2]! | (randoms[3]! << 16)) >> 8)];
}

/** GetPyramidEntranceAndExitSquareIds */
function doorSquares(state: CampaignState): { entrance: number; exit: number } {
  const { randoms } = pyramidState(state);
  const [entrance, exit] = [randoms[3]! % SQUARES, randoms[0]! % SQUARES];
  return entrance === exit ? { entrance: (randoms[3]! + 1) % SQUARES, exit: (randoms[0]! + SQUARES - 1) % SQUARES } : { entrance, exit };
}

const squareMap = (world: World, square: number): WorldMap => world.maps[SQUARE + String(square + 1).padStart(2, "0")]!;
const cornerOf = (square: number) => ({ x: (square % WIDE) * SIDE, y: Math.floor(square / WIDE) * SIDE });

/** O bloco da saída (METATILE_BattlePyramid_Exit) de um pedaço, em coordenadas do andar. */
function exitTile(world: World, squares: readonly number[], square: number): { x: number; y: number } {
  const map = squareMap(world, squares[square]!);
  const at = map.cells.findIndex((cell) => cellBehavior(cell) === world.behaviors.MB_BATTLE_PYRAMID_WARP);
  const corner = cornerOf(square);
  return { x: corner.x + (at % SIDE), y: corner.y + Math.floor(at / SIDE) };
}

/** GenerateBattlePyramidFloorLayout: o andar de 32x32, com a saída só no pedaço dela. */
function floorMap(world: World, state: CampaignState): WorldMap {
  const base = world.maps[PYRAMID_FLOOR]!;
  const squares = floorSquares(state);
  const { exit } = doorSquares(state);
  const { objects } = pyramidState(state);
  const { trainers } = frontierState(state);
  const cells = Array<number>(SIZE * SIZE).fill(0);
  const covered: string[] = [];
  squares.forEach((offset, square) => {
    const corner = cornerOf(square);
    squareMap(world, offset).cells.forEach((cell, index) => {
      const [x, y] = [corner.x + (index % SIDE), corner.y + Math.floor(index / SIDE)];
      const plain = square !== exit && cellBehavior(cell) === world.behaviors.MB_BATTLE_PYRAMID_WARP;
      cells[y * SIZE + x] = plain ? cell & ~0x1ff : cell;
      if (plain) covered.push(x + "," + y);
    });
  });
  const door = exitTile(world, squares, exit);
  const image = (layer: string) => "assets/hoenn/frontier/pyramid-floor-" + floorOf(state) + "-" + layer + ".png#" + squares.join(",") + ":" + covered.join(";");
  return {
    ...base,
    width: SIZE,
    height: SIZE,
    below: image("below"),
    above: image("above"),
    cells,
    coords: [{ ...door, elevation: 0, script: NEXT_FLOOR, var: "SLIDEDEX_PYRAMID_EXIT", value: "0" }],
    objects: objects.flatMap(({ slot, square, index, x, y, taken }): WorldObject[] => {
      if (taken) return [];
      const template = squareMap(world, square).objects[index]!;
      return [{ ...template, id: "obj" + (slot + 1), x, y, gfx: template.gfx === ITEM_BALL ? ITEM_BALL : trainerGfx(trainers[slot]!) }];
    }),
  };
}

/** O mundo de Hoenn com o andar da Pyramid deste jogador no lugar do mapa vazio dele. */
export function withPyramid(world: World, state: CampaignState): World {
  if (world.region !== "hoenn") return world;
  let built: { map: WorldMap; randoms: number[]; objects: PyramidObject[]; floor: number } | undefined;
  const maps = { ...world.maps };
  const empty = maps[PYRAMID_FLOOR]!;
  Object.defineProperty(maps, PYRAMID_FLOOR, {
    enumerable: true,
    get: () => {
      const pyramid = state.frontier?.pyramid;
      if (!pyramid?.objects.length) return empty;
      const { randoms, objects } = pyramid;
      const floor = floorOf(state);
      if (built?.randoms !== randoms || built.objects !== objects || built.floor !== floor) built = { map: floorMap(world, state), randoms, objects, floor };
      return built.map;
    },
  });
  return { ...world, maps };
}

/** GetUniqueTrainerId */
function uniqueTrainer(host: ScriptHost, slot: number): number {
  const { battle, trainers } = frontierState(host.state);
  let id: number;
  do id = scaledTrainerId(rngOf(host), pyramidRound(host.state), battle);
  while (trainers.slice(0, slot).includes(id));
  return id;
}

/** LoadBattlePyramidObjectEventTemplates: os treinadores e os itens do andar, no lugar que o modelo dele manda. */
function placeObjects(host: ScriptHost): void {
  const { state, world } = host;
  const frontier = frontierState(state);
  const pyramid = pyramidState(state);
  const { randoms } = pyramid;
  const { bordered } = frontierData().pyramid;
  const template = floorTemplate(state);
  const squares = floorSquares(state);
  const { entrance, exit } = doorSquares(state);
  const placed: PyramidObject[] = [];
  frontier.trainers = Array<number>(8).fill(NO_TRAINER);

  /** TrySetPyramidObjectEventPositionInSquare: o primeiro lugar livre do pedaço, de cima para baixo ou ao contrário. */
  const fill = (trainers: boolean, square: number, slot: number): boolean => {
    const offset = squares[square]!;
    const corner = cornerOf(square);
    const { objects } = squareMap(world, offset);
    const tiles = Array.from({ length: SIDE * SIDE }, (_, at) => (randoms[0]! & 1 ? SIDE * SIDE - 1 - at : at));
    for (const at of tiles) {
      const [x, y] = [at % SIDE, Math.floor(at / SIDE)];
      const spot = { x: corner.x + x, y: corner.y + y };
      const index = objects.findIndex((object) => object.x === x && object.y === y && (object.gfx !== ITEM_BALL) === trainers);
      if (index < 0 || placed.slice(0, slot).some((other) => other.x === spot.x && other.y === spot.y)) continue;
      placed[slot] = { slot, square: offset, index, ...spot };
      if (trainers) frontier.trainers[slot] = uniqueTrainer(host, slot);
      return true;
    }
    return false;
  };

  /** SetPyramidObjectPositionsUniformly: um por pedaço, primeiro os marcados no quarto sorteio e depois os outros. */
  const uniformly = (trainers: boolean, count: number, first: number) => {
    const start = randoms[2]! % SQUARES;
    let square = start;
    let bits = 0;
    for (let slot = first; slot < first + count; slot++) {
      do {
        do {
          if (has(randoms[3]!, square) !== Boolean(bits & 1)) bits |= 2;
          square = (square + 1) % SQUARES;
          if (square === start) bits |= bits & 1 ? 6 : 1;
        } while (!(bits & 2));
      } while (!(bits & 4) && !fill(trainers, square, slot));
      bits &= 1;
    }
  };

  /** SetPyramidObjectPositionsInAndNearSquare e SetPyramidObjectPositionsNearSquare: devolvem se faltou lugar para a metade. */
  const near = (trainers: boolean, count: number, first: number, center: number, inside: boolean): boolean => {
    const around = bordered[center]!;
    let border = 0;
    let full = !inside;
    let misses = 0;
    let set = 0;
    for (let slot = first; slot < first + count; slot++) {
      if (!full) {
        if (fill(trainers, center, slot)) set++;
        else full = true;
      }
      if (full) {
        if (inside) misses = 0;
        let done = fill(trainers, around[border]!, slot);
        border = (border + 1) % around.length;
        while (!done && ++misses !== 4) {
          done = fill(trainers, around[border]!, slot);
          if (!done) border = (border + 1) % around.length;
        }
        set++;
      }
      if (misses === 4) break;
    }
    return Math.floor(count / 2) > set;
  };

  for (const trainers of [true, false]) {
    const [count, first, positions] = trainers ? [template.trainers, 0, template.trainerPositions] : [template.items, template.trainers, template.itemPositions];
    // OBJ_POSITIONS_*: 0 espalhados, 1 e 2 na entrada ou na saída e em volta, 3 e 4 só em volta
    if (!positions || near(trainers, count, first, positions % 2 ? entrance : exit, positions <= 2)) uniformly(trainers, count, first);
  }
  pyramid.objects = placed.filter(Boolean);
}

/** A chegada a um andar: quem está nele e o bloco onde o jogador começa (o warp do script sempre diz 1, 1). */
export function enterPyramidFloor(host: ScriptHost): { x: number; y: number } {
  placeObjects(host);
  return exitTile(host.world, floorSquares(host.state), doorSquares(host.state).entrance);
}

const slotOf = (id: string | number): number => Number(String(id).replace(/^obj/, "")) - 1;

/** GetBattlePyramidTrainerFlag: undefined quando não é um treinador do andar. */
export function pyramidTrainerBeaten(state: CampaignState, object: Pick<WorldObject, "id" | "gfx">): boolean | undefined {
  if (state.map !== PYRAMID_FLOOR || object.gfx === ITEM_BALL) return undefined;
  return pyramidState(state).beaten.includes(slotOf(object.id));
}

/** BATTLE_TYPE_TWO_OPPONENTS: o segundo treinador que viu o jogador entra na mesma batalha. */
export function joinPyramidBattle(host: ScriptHost, object: WorldObject): string | undefined {
  const { state } = host;
  const pause = state.script?.pause;
  if (state.map !== PYRAMID_FLOOR || pause?.kind !== "battle" || !pause.frontier) return undefined;
  const slot = slotOf(object.id);
  const frontier = frontierState(state);
  frontier.opponentB = frontier.trainers[slot]!;
  pyramidState(state).beaten.push(slot);
  pause.frontier = frontierBattle(host, "pyramid", 1, true);
  return frontierSpeech(frontierData().trainers[frontier.opponentB]!.speech[0]);
}

/** SetPickupItem: o item da bola, sorteado com o Random2 a partir dos números do andar. */
function floorItem(state: CampaignState, slot: number): string {
  const { pickup, pickupOffsets, pickupSlots } = frontierData().pyramid;
  const position = slot - floorTemplate(state).trainers;
  const rng = lcgRng(pyramidState(state).randoms[Math.trunc(position / 2)]!);
  let roll = 0;
  for (let count = 0; count <= position; count++) roll = rng.next16() % 100;
  const entry = pickupSlots.slice(pickupOffsets[floorOf(state)]!).find(([limit]) => roll < limit!)!;
  return pickup[frontierState(state).lvl]![pyramidRound(state) % ROUNDS]![entry[1]!]!;
}

/** O que a batalha precisa saber do andar. */
export function pyramidRules(state: CampaignState): PyramidRules {
  const { pickup, pickupChances } = frontierData().pyramid;
  const { lvl } = frontierState(state);
  return { run: floorTemplate(state).run, pickup: { items: pickup[lvl]![Math.min(ROUNDS - 1, pyramidRound(state))]!, chances: pickupChances }, open: lvl === FRONTIER_LVL.OPEN };
}

/** GetPostBattleDirectionHintTextIndex: 0 em cima, 1 à esquerda, 2 à direita e 3 embaixo; undefined se a saída está perto demais. */
function exitDirection(host: ScriptHost, from: { x: number; y: number }, distance: number): number | undefined {
  const door = exitTile(host.world, floorSquares(host.state), doorSquares(host.state).exit);
  const [x, y] = [door.x - from.x, door.y - from.y];
  if (Math.abs(x) < distance && Math.abs(y) < distance) return undefined;
  if (x > 0 && y > 0) return x >= y ? 2 : 3;
  if (x < 0 && y < 0) return x > y ? 0 : 1;
  if (x === 0) return y > 0 ? 3 : 0;
  if (y === 0) return x > 0 ? 2 : 1;
  if (x < 0) return x + y > 0 ? 3 : 1;
  return x + y >= 0 ? 2 : 0;
}

/** ShowPostBattleHintText: o treinador vencido diz para que lado fica a saída, ou o que ainda falta no andar. */
function hintText(host: ScriptHost): string {
  const { state } = host;
  const { hints, hintTexts, textGroups } = frontierData().pyramid;
  const slot = slotOf(getVar(state, "VAR_LAST_TALKED"));
  const { beaten, objects } = pyramidState(state);
  const object = host.world.maps[state.map]!.objects.find((entry) => slotOf(entry.id) === slot)!;
  const trainer = frontierData().trainers[frontierState(state).trainers[slot]!]!;
  const texts = hintTexts[textGroups[trainer.facilityClass] ?? 0]!;
  const kind = hints[slot]!;
  const [distance, otherwise] = MIXED_HINTS[kind] ?? [0, kind];
  const direction = kind === HINT.ITEMS || kind === HINT.TRAINERS ? undefined : exitDirection(host, objectPosition(state, object), distance);
  if (direction !== undefined) return texts[HINT.EXIT]![direction]!;
  const { trainers } = floorTemplate(state);
  const left = otherwise === HINT.ITEMS ? objects.filter((object) => object.slot >= trainers && !object.taken).length : trainers - beaten.length;
  return texts[otherwise]![left]!;
}

/** TRAINER_BATTLE_PYRAMID (BattleSetup_ConfigureTrainerBattle e BattleSetup_StartTrainerBattle). */
function trainerBattle({ host, state, run }: EmeraldContext): Outcome {
  const slot = slotOf(getVar(state, "VAR_LAST_TALKED"));
  const pyramid = pyramidState(state);
  const object = host.world.maps[state.map]!.objects.find((entry) => slotOf(entry.id) === slot)!;
  const position = objectPosition(state, object);
  state.session.objects[object.id] = { ...position, facing: facingBetween(position, state.player) };
  if (pyramid.beaten.includes(slot)) return "next";
  const frontier = frontierState(state);
  frontier.opponent = frontier.trainers[slot]!;
  delete frontier.opponentB;
  // MarkApproachingPyramidTrainersAsBattled: já conta quando a batalha começa
  pyramid.beaten.push(slot);
  fixTrainerFacing(state, object.id);
  pushScriptText(host, frontierSpeech(frontierData().trainers[frontier.opponent]!.speech[0]));
  return pauseScript(host, run, { kind: "battle", trainer: "FRONTIER", early: false, tower: true, frontier: frontierBattle(host, "pyramid", 1) });
}

/** Std_FindItem no andar: a bola some e o item vai para a Battle Bag, ou fica no chão se ela está cheia. */
function findItem({ host, state }: EmeraldContext): void {
  const constant = String(getVar(state, "VAR_0x8000"));
  const item = pyramidItemName(constant);
  state.strVars.STR_VAR_2 = host.itemName(constant);
  const room = hasPyramidSpace(state, item, 1);
  state.vars.VAR_0x8007 = Number(room);
  state.vars.VAR_RESULT = Number(room);
  if (room) {
    const pyramid = pyramidState(state);
    const slot = slotOf(getVar(state, "VAR_LAST_TALKED"));
    pyramid.objects = pyramid.objects.map((object) => (object.slot === slot ? { ...object, taken: true } : object));
    addPyramidItem(state, item, 1);
  }
  for (const text of room ? ["gText_PlayerFoundOneItem", "gText_PlayerPutItemInBag"] : ["gText_ObtainedTheItem", "gText_TooBadBagIsFull"]) pushScriptText(host, scriptText(host, text));
}

const itemConstant = (item: string): string => "ITEM_" + item.toUpperCase().replace(/-/g, "_");
export const pyramidItemName = (constant: string): string => constant.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-");

const wildTable = (state: CampaignState) => {
  const { level50, open } = frontierData().pyramid;
  return (frontierState(state).lvl === FRONTIER_LVL.LEVEL_50 ? level50 : open)[pyramidRound(state) % ROUNDS]!;
};

/** StandardWildEncounter no andar; sem o bloco (o Sweet Scent), o selvagem vem sempre. O nível de verdade sai no pyramidWildMon. */
export function pyramidEncounter(host: Pick<ScriptHost, "state" | "speciesTypes" | "fieldMon">, rng: Rng, behavior?: number): { species: number; level: number } | null {
  const { state } = host;
  const { wildRates, wildSlots } = frontierData().pyramid;
  const [first] = frontierState(state).team ?? [];
  const lead = first && { ability: host.fieldMon?.(first).ability, heldItem: first.heldItem, level: first.level };
  const floor = floorOf(state);
  if (behavior !== undefined && !wildStep(state, behavior, wildRates[floor]!, lead, rng, true)) return null;
  const slots = wildSlots[floor]!;
  // TryGetAbilityInfluencedWildMonIndex olha os tipos da espécie que está no espaço (do Bulbasaur em diante), não os de quem vai aparecer
  const slot = slots[wildSlot(rng, slots.map((index) => host.speciesTypes?.(index + 1) ?? []), lead)]!;
  wildLevelRolls(rng, lead);
  if (behavior !== undefined && leadScares(rng, lead, HEADER_LEVEL)) return null;
  battleStartCounters(state);
  const mon = wildTable(state)[slot]!;
  return { species: mon.species, level: wildLevel(state, mon.level) };
}

/** O meio da faixa de nível: a tabela no Nível 50, e no Livre o nível do desafio menos o da tabela. */
const wildLevel = (state: CampaignState, level: number): number => {
  const { lvl, team } = frontierState(state);
  return lvl === FRONTIER_LVL.LEVEL_50 ? level : frontierLevel(lvl, (team ?? []).map((mon) => mon.level)) - level;
};

/** GenerateBattlePyramidWildMon: o nível, a habilidade e os golpes da tabela da rodada, e depois de 20 rodadas os IVs altos. */
export function pyramidWildMon(state: CampaignState, data: Pick<PokemonDataSource, "species" | "move" | "experienceForLevel">, pokemon: PokemonInstance, rng: Rng): PokemonInstance {
  const mon = wildTable(state).find(({ species }) => species === pokemon.species)!;
  const species = data.species(pokemon.species)!;
  const level = wildLevel(state, mon.level) - 5 + (randomCall(rng) % 11);
  const iv = winStreak(state) >= PERFECT_STREAK ? (randomCall(rng) % 17) + 15 : undefined;
  return {
    ...pokemon,
    level,
    experience: data.experienceForLevel(species.growthRate, level),
    ...(iv === undefined ? {} : { ivs: { hp: iv, attack: iv, defense: iv, spAttack: iv, spDefense: iv, speed: iv } }),
    heldItem: null,
    abilitySlot: mon.ability === null ? (species.abilities[1] ? ((pokemon.personality & 1) as 0 | 1) : 0) : (mon.ability as 0 | 1),
    moves: mon.moves.map((move) => ({ move, pp: data.move(move)?.pp ?? 1, ppUps: 0 })),
  };
}

/** A saída do andar, que no mapa é só um bloco no chão. */
export function pyramidDestinations({ world, state }: Pick<Walker, "world" | "state">): Destination[] {
  if (state.map !== PYRAMID_FLOOR) return [];
  return world.maps[PYRAMID_FLOOR]!.coords.map(({ x, y }) => ({
    key: "pyramid:exit",
    label: floorOf(state) === FRONTIER_STAGES_PER_CHALLENGE - 1 ? "Subir para o topo" : "Subir para o próximo andar",
    emoji: "🪜",
    goals: [{ x, y, facing: "up", arrival: { kind: "script", label: NEXT_FLOOR } }],
    targets: [{ x, y }],
  }));
}

/** PausePyramidChallenge e SoftResetInBattlePyramid: o jogador volta depois ao mesmo lugar do andar. */
function rest({ host, state, run }: EmeraldContext): Outcome {
  const frontier = frontierState(state);
  frontier.status = CHALLENGE_STATUS.PAUSED;
  if (frontier.team) frontier.resting = frontier.team;
  delete frontier.team;
  state.vars.VAR_TEMP_PLAYING_PYRAMID_MUSIC = 0;
  return pauseScript(host, run, { kind: "frontier", screen: "rest" });
}

/** ShowPyramidFloorWindow e sBattlePyramid_MapHeaderStrings: em que andar o jogador está. */
export const pyramidPlace = (state: CampaignState, map: string): string | undefined =>
  map === PYRAMID_FLOOR ? "Battle Pyramid · " + (floorOf(state) + 1) + "º andar" : map === PYRAMID_TOP ? "Battle Pyramid · Topo" : undefined;

/** O raio da luz no andar, em pixels; no topo e nos outros mapas não há escuro. */
export const pyramidLight = (state: CampaignState): number | undefined => (state.map === PYRAMID_FLOOR ? pyramidState(state).light : undefined);

export const pyramidPart: EmeraldPart = {
  async command(context, op, args) {
    const { host, state } = context;
    const { vars } = state;
    if (op === "trainerbattle" && args[0] === "TRAINER_BATTLE_PYRAMID") return trainerBattle(context);
    if (op === "callstd" && args[0] === "STD_FIND_ITEM" && state.map === PYRAMID_FLOOR) {
      findItem(context);
      return "next";
    }
    if (!op.startsWith("pyramid_")) return undefined;
    const pyramid = pyramidState(state);
    switch (op) {
      case "pyramid_seedfloor":
        pyramid.randoms = pyramid.randoms.map(() => randomCall(rngOf(host)) & 0xffff);
        pyramid.beaten = [];
        return "next";
      case "pyramid_setitem":
        vars.VAR_0x8000 = itemConstant(floorItem(state, slotOf(getVar(state, "VAR_LAST_TALKED"))));
        vars.VAR_0x8001 = 1;
        return "next";
      case "pyramid_showhint":
        pushScriptText(host, scriptText(host, hintText(host)));
        return "next";
      case "pyramid_resetparty":
        // RestorePyramidPlayerParty
        await resetSketch(context);
        return "next";
      case "pyramid_getlocation":
        vars.VAR_RESULT = state.map === PYRAMID_FLOOR ? 1 : state.map === PYRAMID_TOP ? 2 : 0;
        return "next";
      case "pyramid_updatelight":
        pyramid.light = Number(scriptValue(host, args[0]));
        return "next";
      // o item já saiu do andar no Std_FindItem; as cores do andar estão na imagem; o prêmio em item ficou no código, mas
      // no Battle Frontier só há Battle Points; e a equipe de verdade não muda durante o desafio
      case "pyramid_hideitem":
      case "pyramid_settrainers":
      case "pyramid_setfloorpal":
      case "pyramid_setprize":
      case "pyramid_clearhelditems":
        return "next";
      default:
        return undefined;
    }
  },

  async special(context, name) {
    const { host, state, run } = context;
    const { vars } = state;
    switch (name) {
      case "SlideDexRestInPyramid":
        return rest(context);
      case "CallBattlePyramidFunction": {
        // UpdatePyramidLightRadius: o laço do script vira uma vez só, com todos os pixels
        const pyramid = pyramidState(state);
        pyramid.light = Math.min(MAX_LIGHT, pyramid.light + Number(getVar(state, "VAR_0x8005")));
        vars.VAR_0x8005 = 0;
        vars.VAR_RESULT = 2;
        return "next";
      }
      case "GetBattlePyramidHint":
        vars.VAR_RESULT = Math.floor(Number(getVar(state, "VAR_0x8004")) / FRONTIER_STAGES_PER_CHALLENGE) % ROUNDS;
        return "next";
      case "DoBattlePyramidMonsHaveHeldItem":
        vars.VAR_RESULT = Number((frontierState(state).team ?? []).some((mon) => mon.heldItem));
        return "next";
      case "TryStoreHeldItemsInPyramidBag":
        vars.VAR_RESULT = Number(!storeHeldItems(state));
        return "next";
      case "ChooseItemsToTossFromPyramidBag":
        compactPyramidBag(state);
        return pauseScript(host, run, { kind: "frontier", screen: "bag", cursor: 0, choose: true });
      case "BattlePyramidChooseMonHeldItems":
        return pauseScript(host, run, { kind: "frontier", screen: "bag", cursor: 0, step: "team", mon: 0, held: true });
      default:
        return undefined;
    }
  },
};
