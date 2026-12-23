import { arrive, arrowWarp, behaviorName, gfxLabel, isForcedMovementTile, isQuietTrigger, isWarp, move, sightLines, stepMs, walk, wildEncounters, type Node, type Route, type Walker } from "./engine.js";
import { flyDestinations } from "./field.js";
import { doorExit } from "./hoennTiles.js";
import { RUN_NOW } from "./emerald/walk.js";
import { syncGameRng } from "./gameRng.js";
import { placeEmoji, placeOf } from "./overworldEmojis.js";
import { biking, currentMap, flashFlag, getVar, isCutTree, isSmashRock, hasFlag, isDark, loadTiles, opposite, sceneObjects, scriptTrainer, setFlag, step, trainerFlag, type FieldParty, type ScriptHost } from "./script.js";
import type { Arrival, CampaignState, Facing, FieldAbilities, FieldMove, Journey } from "./state.js";
import { cellAt, cellCollision, cellElevation, cellEncounter, isSurfable, liveCell, mapLabel, type World, type WorldMap } from "./world.js";

function dry(state: CampaignState): CampaignState {
  const { surfing: _surfing, ...rest } = state;
  return rest;
}

/**
 * Quanto leva cada passo da viagem nesse mapa: o mesmo que andar pelos botões (a viagem nunca é mais lenta que ir
 * clicando; ela só anda sozinha). Na água, nadando com o Pokémon do Surf.
 */
export function journeyStepMs(map: WorldMap, state: CampaignState, water = Boolean(state.surfing)): number {
  return water ? stepMs(map) / 2 : stepMs(map, dry(state));
}

/** Portarias das rotas e a Underground Path: são prédios, mas ficam no caminho entre dois lugares. */
const GATE = /^MAP_ROUTE\d+_[A-Z0-9_]*(ENTRANCE|BUILDING)(_1F)?$|^MAP_UNDERGROUND_PATH_/;
/** Onde a viagem não entra: a Safari Zone (passos contados), o prédio da Trainer Tower e as ilhas do navio (os arredores da torre são rota). */
const CLOSED = /SAFARI_ZONE|^MAP_TRAINER_TOWER|NAVEL_ROCK|BIRTH_ISLAND|SLIDEDEX_BELIAL_CAVE/;

/** Casa com porta na frente e nos fundos (a casa assaltada de Cerulean): atalho entre dois pontos da cidade. */
function throughHouse(world: World, map: WorldMap): boolean {
  if (!/_HOUSE\d*$/.test(map.id)) return false;
  const doors = map.warps.flatMap((warp) => {
    const target = world.maps[warp.dest]?.warps[warp.destWarp];
    return target && world.maps[warp.dest]!.type !== "MAP_TYPE_INDOOR" ? [{ map: warp.dest, ...target }] : [];
  });
  return doors.some((a) => doors.some((b) => a.map === b.map && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 2));
}

/** A viagem passa por esse mapa: rotas, cidades, cavernas (as escuras só com Flash) e as portarias entre elas. */
export function journeyMap(world: World, state: CampaignState, abilities: FieldAbilities | undefined, id: string): boolean {
  const map = world.maps[id];
  if (!map || CLOSED.test(id)) return false;
  const dark = map.requiresFlash && !(id === state.map && hasFlag(state, flashFlag(state)));
  if (dark && !abilities?.moves.flash) return false;
  if (map.type === "MAP_TYPE_INDOOR") return GATE.test(id) || throughHouse(world, map);
  return true;
}

export interface JourneyTarget {
  map: string;
  x?: number;
  y?: number;
}

/** Um lugar do menu Viajar. */
export interface JourneyPlace extends JourneyTarget {
  key: string;
  label: string;
  emoji: string;
}

/** Caverna com saída para fora (a entrada do Mt. Moon, não os andares de baixo). */
function caveEntrance(world: World, map: WorldMap): boolean {
  return map.type === "MAP_TYPE_UNDERGROUND" && map.warps.some((warp) => {
    const type = world.maps[warp.dest]?.type;
    return type === "MAP_TYPE_ROUTE" || type === "MAP_TYPE_TOWN";
  });
}

/** As partes de caverna que no jogo são o próprio desafio (o labirinto do Lost Cave, o gelo do Icefall Cave): só andando. */
const WALK_ONLY: readonly [RegExp, string][] = [
  [/^MAP_FIVE_ISLAND_LOST_CAVE_ROOM\d+$/, "Essa parte do Lost Cave é um labirinto, e no jogo ele só se atravessa andando. A viagem leva até a entrada; dali em diante, vá andando."],
  [/^MAP_FOUR_ISLAND_ICEFALL_CAVE_(1F|B1F)$/, "Essa parte do Icefall Cave tem gelo que escorrega e gelo fino que racha, e no jogo ela só se atravessa andando. A viagem leva até a entrada; dali em diante, vá andando."],
];

/** Para onde dá para viajar: as cidades (e Centros de rota) já visitadas, as rotas e as entradas de caverna onde o jogador já pisou. */
export function journeyPlaces(host: { world: World; state: CampaignState; abilities?: FieldAbilities; female?: boolean }): JourneyPlace[] {
  const { world, state } = host;
  const places: JourneyPlace[] = [];
  const towns = new Set<string>();
  for (const { id, label } of flyDestinations(host)) {
    const location = world.healLocations.find((entry) => entry.id === id)!;
    const map = world.maps[location.map]!;
    if (map.type === "MAP_TYPE_TOWN") towns.add(map.id);
    const place = placeOf(map.id, map.type);
    places.push({ key: "h:" + id.replace(/^HEAL_LOCATION_/, ""), label, map: location.map, x: location.x, y: location.y, emoji: place ? placeEmoji(place) : "🏙️" });
  }
  for (const id of state.visited ?? []) {
    const map = world.maps[id];
    if (!map || towns.has(id) || CLOSED.test(id)) continue;
    if (map.type !== "MAP_TYPE_ROUTE" && map.type !== "MAP_TYPE_TOWN" && !caveEntrance(world, map)) continue;
    const place = placeOf(map.id, map.type);
    places.push({ key: "m:" + id.replace(/^MAP_/, ""), label: mapLabel(id), map: id, emoji: place ? placeEmoji(place) : map.type === "MAP_TYPE_UNDERGROUND" ? "🕳️" : "🛤️" });
  }
  return places;
}

/**
 * Saves de antes da lista de lugares visitados: as cidades que o jogador já conhece (FLAG_WORLD_MAP_*, a mesma marca do
 * Fly e do Town Map), o mapa onde ele está e as rotas curtas (até 2 seguidas) que ligam duas dessas cidades, por onde
 * ele com certeza passou. Não tira nada; rodar de novo não muda nada.
 */
export function seedVisited(world: World, state: CampaignState): void {
  const visited = new Set(state.visited ?? []);
  const before = visited.size;
  const known = (id: string) => world.maps[id]?.type === "MAP_TYPE_TOWN" && hasFlag(state, "FLAG_WORLD_MAP_" + id.replace(/^MAP_/, ""));
  for (const id of Object.keys(world.maps)) if (known(id)) visited.add(id);
  const here = world.maps[state.map];
  if (here && here.type !== "MAP_TYPE_INDOOR") visited.add(here.id);
  const seen = new Set<string>();
  for (const start of Object.values(world.maps)) {
    if (start.type !== "MAP_TYPE_ROUTE" || seen.has(start.id)) continue;
    // as rotas grudadas umas nas outras (sem passar por cidade) e as cidades nas pontas
    const routes: string[] = [];
    const towns = new Set<string>();
    const queue = [start.id];
    seen.add(start.id);
    while (queue.length) {
      const id = queue.shift()!;
      routes.push(id);
      for (const { map } of world.maps[id]!.connections) {
        const next = world.maps[map];
        if (!next) continue;
        if (next.type === "MAP_TYPE_TOWN") towns.add(map);
        else if (next.type === "MAP_TYPE_ROUTE" && !seen.has(map)) {
          seen.add(map);
          queue.push(map);
        }
      }
    }
    if (routes.length <= 2 && [...towns].filter(known).length >= 2) for (const id of routes) visited.add(id);
  }
  if (visited.size !== before) state.visited = [...visited];
}

/** Quantos destinos cabem na fila da viagem. */
export const JOURNEY_QUEUE = 3;

/** A chave de um bloco exato do mapa (o ponto marcado no mapa do site): "p:ROUTE2:12:30". */
export function pointKey(map: string, x: number, y: number): string {
  return "p:" + map.replace(/^MAP_/, "") + ":" + x + ":" + y;
}

/**
 * O ponto marcado vira um lugar da viagem em qualquer rota, cidade ou caverna aonde a viagem vai, mesmo nunca visitada:
 * o caminho só passa por onde o jogador já pode passar (golpes de campo, obstáculos e guardas da história).
 */
function pointPlace(host: { world: World; state: CampaignState; abilities?: FieldAbilities }, key: string): JourneyPlace | undefined {
  const match = /^p:([A-Z0-9_]+):(\d{1,3}):(\d{1,3})$/.exec(key);
  if (!match) return undefined;
  const { world, state } = host;
  const id = "MAP_" + match[1];
  const map = world.maps[id];
  const x = Number(match[2]);
  const y = Number(match[3]);
  if (!map || x >= map.width || y >= map.height || (map.maze && x >= map.maze.x)) return undefined;
  if (!journeyMap(world, state, host.abilities, id)) return undefined;
  return { key, label: mapLabel(id) + " (ponto marcado)", map: id, x, y, emoji: "📍" };
}

export function placeByKey(host: { world: World; state: CampaignState; abilities?: FieldAbilities }, key: string): JourneyPlace | undefined {
  if (key.startsWith("p:")) return pointPlace(host, key);
  return journeyPlaces(host).find((place) => place.key === key);
}

const FACINGS: Facing[] = ["down", "up", "left", "right"];
/** Gatilho do roteiro no caminho (o guarda com sede, o rival): só se não houver outro jeito. */
const TRIGGER_COST = 10_000_000;
/** Evitar treinadores (Opções): cada bloco na visão de um treinador ainda não enfrentado vale ~16 min de desvio. */
const SIGHT_COST = 1_000_000;
/** Trajeto com menos mato: cada passo no mato, no chão de caverna ou na água com Pokémon selvagem pesa como 6 passos. */
const WILD_COST = 6;

/**
 * O jeito de ir (como as alternativas de um trajeto): sem nada, o mais rápido. "treinadores" desvia da visão dos
 * treinadores ainda não enfrentados; "desafiar" faz o contrário e passa na frente de todos eles.
 */
export type JourneyVia = "mato" | "treinadores" | "desafiar";
export const JOURNEY_VIAS: readonly JourneyVia[] = ["mato", "treinadores", "desafiar"];
/** O nome de cada trajeto (no site e no resumo da viagem no Discord). */
export const JOURNEY_VIA_NAMES: Record<JourneyVia, string> = { mato: "Menos mato", treinadores: "Sem treinadores", desafiar: "Todos os treinadores" };

export function isJourneyVia(value: unknown): value is JourneyVia {
  return typeof value === "string" && (JOURNEY_VIAS as readonly string[]).includes(value);
}

interface MapContext {
  index: number;
  map: WorldMap;
  walker: Walker;
  land: number;
  water: number;
  triggers: Set<number>;
  /** Os blocos que os treinadores ainda não enfrentados enxergam (só com Evitar treinadores). */
  watched: Set<number>;
  /** Com o trajeto de menos mato: o peso a mais de um passo com Pokémon selvagem nesse bloco (0 sem). */
  wild: (x: number, y: number, water: boolean) => number;
}

interface Edge {
  from: number;
  kind: "move" | "warp" | "connection";
  arrival?: Arrival;
  facing?: Facing;
  /** Os passos antes do warp (sair do bloco da porta e pisar de novo). */
  via?: Node[];
}

interface Explored {
  contexts: MapContext[];
  nodes: Map<number, Node>;
  prev: Map<number, Edge>;
  steps: Map<number, number>;
  ms: Map<number, number>;
  /** O primeiro bloco alcançado em cada mapa (a chegada de quem vai só até o mapa). */
  first: Map<string, number>;
  goal?: number;
}

/** Até onde a busca vai (só esses mapas) e os blocos que valem como chegada (a visão dos treinadores a enfrentar). */
interface Hunt {
  maps: ReadonlySet<string>;
  tiles: ReadonlyMap<string, ReadonlySet<number>>;
}

const keyOf = (context: number, x: number, y: number) => context * 65536 + y * 256 + x;
/** Na altura 15 (as pontes de Hoenn) quem passa por cima e quem passa por baixo pisam no mesmo bloco: são dois caminhos. */
const LEVEL = 2 ** 40;
const contextOf = (key: number) => Math.floor((key % LEVEL) / 65536);

/** Fila de prioridade (heap binário) por custo. */
class Queue {
  private readonly items: [number, number][] = [];
  get size(): number {
    return this.items.length;
  }
  push(cost: number, key: number): void {
    const items = this.items;
    items.push([cost, key]);
    let index = items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent]![0] <= cost) break;
      items[index] = items[parent]!;
      index = parent;
    }
    items[index] = [cost, key];
  }
  pop(): [number, number] {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length) {
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        if (left >= items.length) break;
        const right = left + 1;
        const child = right < items.length && items[right]![0] < items[left]![0] ? right : left;
        if (items[child]![0] >= last[0]) break;
        items[index] = items[child]!;
        index = child;
      }
      items[index] = last;
    }
    return top;
  }
}

/**
 * Dijkstra por Kanto inteiro, bloco a bloco: os mesmos passos do caminho do mapa (degraus, água com Surf, gelo,
 * pessoas no caminho) e, entre mapas, as portas e as divisas. O custo é o tempo da viagem; gatilhos do roteiro ativos
 * custam muito (o caminho só passa por eles se não houver outro).
 */
/** Arvorezinha (com Cut na equipe) e pedra rachada (com Rock Smash): a viagem corta ou quebra no caminho, como o jogador faria. */
function clearable(host: { abilities?: FieldAbilities }, gfx: string): boolean {
  if (isCutTree(gfx)) return Boolean(host.abilities?.moves.cut);
  if (isSmashRock(gfx)) return Boolean(host.abilities?.moves["rock-smash"]);
  return false;
}

function explore(host: Walker, target?: JourneyTarget & { boulders?: boolean }, avoid?: ReadonlySet<string>, via?: JourneyVia, hunt?: Hunt): Explored {
  const { world, state } = host;
  const contexts: MapContext[] = [];
  const byId = new Map<string, MapContext | null>();
  const temp = Object.fromEntries(Object.entries(state.vars).filter(([name]) => !/^VAR_TEMP_/.test(name)));
  const contextFor = (id: string, force = false): MapContext | null => {
    const known = byId.get(id);
    if (known !== undefined) return known;
    if ((host.closed?.has(id) && id !== state.map) || (!force && (!journeyMap(world, state, host.abilities, id) || (hunt && !hunt.maps.has(id))))) {
      byId.set(id, null);
      return null;
    }
    const map = world.maps[id]!;
    const here = id === state.map;
    const tiles = here ? undefined : loadTiles(world, { ...state, map: id, vars: temp }, map);
    const mapState: CampaignState = here ? state : { ...state, map: id, vars: temp, session: { objects: {}, hidden: [], shown: [], ...(tiles ? { tiles } : {}) } };
    const pushed = (gfx: string) => Boolean(target?.boulders) && gfx === "OBJ_EVENT_GFX_PUSHABLE_BOULDER";
    const walker: Walker = { world, state: mapState, objects: sceneObjects(world, mapState).filter((object) => !clearable(host, object.gfx) && !pushed(object.gfx)), ...(host.abilities ? { abilities: host.abilities } : {}) };
    const triggers = new Set<number>();
    for (const coord of map.coords) {
      if (coord.var === "0" || coord.var === RUN_NOW || String(getVar(mapState, coord.var)) !== String(Number(coord.value)) || isQuietTrigger(world, coord.script)) continue;
      triggers.add(coord.y * 256 + coord.x);
    }
    const watched = new Set<number>();
    if (via !== "desafiar" && (state.options?.dodgeTrainers || via === "treinadores")) for (const seen of sightLines({ world, state: mapState })) watched.add(seen.y * 256 + seen.x);
    const land = journeyStepMs(map, mapState, false);
    const water = journeyStepMs(map, mapState, true);
    const tables = wildEncounters(map, state);
    const wild = (x: number, y: number, onWater: boolean): number => {
      if (via !== "mato") return 0;
      const cell = liveCell(map, here ? state.session.tiles : undefined, x, y);
      if (cell === undefined) return 0;
      const encounter = onWater ? tables?.water && cellEncounter(cell) === 2 : tables?.land && cellEncounter(cell) === 1;
      return encounter ? (onWater ? water : land) * WILD_COST : 0;
    };
    const context: MapContext = { index: contexts.length, map, walker, land, water, triggers, watched, wild };
    contexts.push(context);
    byId.set(id, context);
    return context;
  };
  const start = contextFor(state.map, true)!;
  const startNode: Node = { x: state.player.x, y: state.player.y, z: state.player.elevation, ...(state.surfing ? { water: true } : {}) };
  const startKey = keyOf(start.index, startNode.x, startNode.y);
  const nodes = new Map<number, Node>([[startKey, startNode]]);
  const prev = new Map<number, Edge>();
  const cost = new Map<number, number>([[startKey, 0]]);
  const steps = new Map<number, number>([[startKey, 0]]);
  const ms = new Map<number, number>([[startKey, 0]]);
  const first = new Map<string, number>();
  const entered = new Set<number>([startKey]);
  const done = new Set<number>();
  const queue = new Queue();
  queue.push(0, startKey);
  const relax = (key: number, total: number, walked: number, time: number, node: Node, edge: Edge, landed = false) => {
    if (total >= (cost.get(key) ?? Infinity)) return;
    cost.set(key, total);
    steps.set(key, walked);
    ms.set(key, time);
    nodes.set(key, node);
    prev.set(key, edge);
    if (landed) entered.add(key);
    else entered.delete(key);
    queue.push(total, key);
  };
  while (queue.size) {
    const [total, key] = queue.pop();
    if (done.has(key) || total > (cost.get(key) ?? Infinity)) continue;
    done.add(key);
    const context = contexts[contextOf(key)]!;
    const { map, walker } = context;
    const node = nodes.get(key)!;
    if (!first.has(map.id)) first.set(map.id, key);
    if (target && map.id === target.map && (target.x === undefined || (node.x === target.x && node.y === target.y))) return { contexts, nodes, prev, steps, ms, first, goal: key };
    if (key !== startKey && hunt?.tiles.get(map.id)?.has(node.y * 256 + node.x)) return { contexts, nodes, prev, steps, ms, first, goal: key };
    const walked = steps.get(key)!;
    const time = ms.get(key)!;
    const warpOut = (extra: number, extraSteps: number, via?: Node[], facing?: Facing) => {
      for (const warp of map.warps) {
        if (warp.x !== node.x || warp.y !== node.y || warp.landing || warp.dest === "MAP_DYNAMIC") continue;
        const next = contextFor(warp.dest);
        const landing = next?.map.warps[warp.destWarp];
        if (!next || !landing) continue;
        const door = cellAt(next.map, landing.x, landing.y);
        const exit = door === undefined ? undefined : doorExit(behaviorName(world, door));
        const y = landing.y + (exit === "down" ? 1 : exit === "up" ? -1 : 0);
        const cell = cellAt(next.map, landing.x, y);
        const z = cell === undefined ? 3 : cellElevation(cell);
        relax(keyOf(next.index, landing.x, y), total + extra, walked + extraSteps, time + extra, { x: landing.x, y, z: z === 0 || z === 15 ? 3 : z }, { from: key, kind: "warp", arrival: { kind: "warp", map: warp.dest, warp: warp.destWarp }, ...(via ? { via } : {}), ...(facing ? { facing } : {}) }, true);
      }
    };
    if (key !== startKey && !entered.has(key) && isWarp(map, node.x, node.y)) {
      warpOut(0, 0);
      continue;
    }
    // quem acabou de chegar está em cima do warp: na seta basta andar para o lado dela (TryArrowWarp); na escada, no
    // buraco da caverna e nas portas sem seta o jogo só leva ao pisar de novo (TryStartWarpEventScript)
    if (key === startKey && !node.water && isWarp(map, node.x, node.y)) {
      const arrow = arrowWarp(world, map, node.x, node.y);
      if (arrow) warpOut(0, 0, undefined, arrow);
      else
        for (const facing of FACINGS) {
          const off = move(walker, map, node, facing);
          const back = off && !off.node.via ? move(walker, map, off.node, opposite(facing)) : null;
          if (!off || !back || back.node.x !== node.x || back.node.y !== node.y) continue;
          warpOut((off.cost + back.cost) * context.land, off.cost + back.cost, [off.node, back.node]);
          break;
        }
    }
    const levelOf = (map: WorldMap, node: Node) => (world.region === "hoenn" && node.z !== 3 && cellElevation(cellAt(map, node.x, node.y) ?? 0) === 15 ? node.z * LEVEL : 0);
    for (const facing of FACINGS) {
      const moved = move(walker, map, node, facing);
      if (moved) {
        if (avoid?.has(map.id + ":" + moved.node.x + "," + moved.node.y)) continue;
        const tile = moved.node.y * 256 + moved.node.x;
        const speed = moved.node.water ? context.water : context.land;
        const seen = context.watched.size ? [...(moved.node.via ?? []), moved.node].filter((node) => context.watched.has(node.y * 256 + node.x)).length * SIGHT_COST : 0;
        relax(keyOf(context.index, moved.node.x, moved.node.y) + levelOf(map, moved.node), total + moved.cost * speed + (context.triggers.has(tile) ? TRIGGER_COST : 0) + seen + context.wild(moved.node.x, moved.node.y, Boolean(moved.node.water)), walked + moved.cost, time + moved.cost * speed, moved.node, { from: key, kind: "move", facing });
        continue;
      }
      const out = step(node, facing);
      if (out.x >= 0 && out.y >= 0 && out.x < map.width && out.y < map.height) continue;
      for (const connection of map.connections) {
        if (connection.direction !== facing) continue;
        const next = contextFor(connection.map);
        if (!next) continue;
        const x = facing === "up" || facing === "down" ? out.x - connection.offset : facing === "left" ? next.map.width - 1 : 0;
        const y = facing === "left" || facing === "right" ? out.y - connection.offset : facing === "up" ? next.map.height - 1 : 0;
        const cell = cellAt(next.map, x, y);
        if (cell === undefined) continue;
        const water = isSurfable(world, cell);
        if (water ? !node.water : cellCollision(cell)) continue;
        if (next.walker.objects?.some((object) => object.x === x && object.y === y)) continue;
        const z = cellElevation(cell);
        const speed = node.water ? context.water : context.land;
        relax(keyOf(next.index, x, y), total + speed + (next.watched.has(y * 256 + x) ? SIGHT_COST : 0), walked + 1, time + speed, { x, y, z: z === 0 || z === 15 ? 3 : z, ...(water ? { water: true } : {}) }, { from: key, kind: "connection", facing, arrival: { kind: "connection", map: connection.map, x, y, facing } });
      }
    }
  }
  return { contexts, nodes, prev, steps, ms, first };
}

/** Um trecho da viagem dentro de um mapa: o caminho até a porta (ou a divisa, ou o destino) e o que acontece lá. */
export interface JourneyLeg {
  map: string;
  path: Node[];
  goal: Route["goal"];
  steps: number;
}

export interface JourneyPlan {
  steps: number;
  ms: number;
  /** Os mapas do caminho, na ordem (sem repetir). */
  maps: string[];
  legs: JourneyLeg[];
}

function facingBetween(from: { x: number; y: number }, to: { x: number; y: number }, fallback: Facing): Facing {
  if (to.x > from.x) return "right";
  if (to.x < from.x) return "left";
  if (to.y > from.y) return "down";
  if (to.y < from.y) return "up";
  return fallback;
}

function stepsOf(path: Node[]): number {
  let total = 0;
  for (let index = 1; index < path.length; index++) total += Math.abs(path[index]!.x - path[index - 1]!.x) + Math.abs(path[index]!.y - path[index - 1]!.y);
  return total;
}

function planTo(found: Explored, goal: number, facing: Facing): JourneyPlan {
  const chain: number[] = [];
  for (let key: number | undefined = goal; key !== undefined; key = found.prev.get(key)?.from) chain.unshift(key);
  const legs: JourneyLeg[] = [];
  const mapOf = (key: number) => found.contexts[contextOf(key)]!.map.id;
  let path: Node[] = [found.nodes.get(chain[0]!)!];
  let current = mapOf(chain[0]!);
  const close = (arrival: Arrival, edgeFacing?: Facing) => {
    const last = path[path.length - 1]!;
    const before = path[path.length - 2];
    const lastFacing = edgeFacing ?? (before ? facingBetween(before, last, facing) : facing);
    legs.push({ map: current, path, goal: { x: last.x, y: last.y, facing: lastFacing, arrival }, steps: stepsOf(path) });
  };
  for (let index = 1; index < chain.length; index++) {
    const key = chain[index]!;
    const edge = found.prev.get(key)!;
    const node = found.nodes.get(key)!;
    if (edge.kind === "move") {
      if (node.via) path.push(...node.via);
      path.push(node);
      continue;
    }
    if (edge.via) path.push(...edge.via);
    close(edge.arrival!, edge.facing);
    path = [node];
    current = mapOf(key);
  }
  close({ kind: "none" });
  const maps: string[] = [];
  for (const key of chain) {
    const id = mapOf(key);
    if (maps[maps.length - 1] !== id) maps.push(id);
  }
  return { steps: found.steps.get(goal)!, ms: found.ms.get(goal)!, maps, legs };
}

/** O caminho daqui até o lugar (o mais rápido, ou o jeito escolhido em `via`), ou null se não dá para chegar. */
export function planJourney(host: Walker, target: JourneyTarget & { blocked?: string[]; via?: JourneyVia; /** só para explicar o bloqueio: como se as pedras do Strength não estivessem lá */ boulders?: boolean }): JourneyPlan | null {
  const avoid = target.blocked ? new Set(target.blocked) : undefined;
  if (target.via === "desafiar") return challengeJourney(host, target, avoid);
  const found = explore(host, target, avoid, target.via);
  return found.goal === undefined ? null : planTo(found, found.goal, host.state.player.facing);
}

/** Junta um pedaço do caminho no fim do outro (o trecho que termina no meio de um mapa continua no mesmo trecho). */
function appendPlan(plan: JourneyPlan, part: JourneyPlan): void {
  for (const leg of part.legs) {
    const last = plan.legs[plan.legs.length - 1];
    if (last && last.goal.arrival.kind === "none" && last.map === leg.map) {
      if (leg.path.length < 2 && leg.goal.arrival.kind === "none") continue;
      plan.legs[plan.legs.length - 1] = { map: leg.map, path: [...last.path, ...leg.path.slice(1)], goal: leg.goal, steps: last.steps + leg.steps };
    } else plan.legs.push(leg);
  }
  for (const id of part.maps) if (plan.maps[plan.maps.length - 1] !== id) plan.maps.push(id);
  plan.steps += part.steps;
  plan.ms += part.ms;
}

/**
 * Trajeto enfrentando todos os treinadores: o caminho passa pela visão de cada treinador ainda não enfrentado (os
 * mesmos blocos do sightLines, então valem as duplas, quem só olha para um lado e quem já foi vencido, como no jogo)
 * dos mapas por onde o mais rápido já passa, sem entrar em prédios nem em outros mapas. Guloso: vai sempre até a
 * visão mais perto (em tempo de caminhada) e, depois do último, pelo mais rápido até o destino. Quem não dá para
 * alcançar (atrás da água sem Surf, depois de um degrau sem volta) fica de fora. Sem nenhum, é o mais rápido.
 */
function challengeJourney(host: Walker, target: JourneyTarget, avoid?: ReadonlySet<string>): JourneyPlan | null {
  const { world, state } = host;
  const fastest = explore(host, target, avoid, "desafiar");
  if (fastest.goal === undefined) return null;
  const base = planTo(fastest, fastest.goal, state.player.facing);
  // destino que é o mapa inteiro: a viagem acaba ao pisar nele, então os treinadores de lá ficam de fora
  const maps = new Set(base.maps.filter((id) => target.x !== undefined || id !== target.map));
  const temp = Object.fromEntries(Object.entries(state.vars).filter(([name]) => !/^VAR_TEMP_/.test(name)));
  const fresh = () => ({ objects: {}, hidden: [], shown: [] });
  // em cada mapa, os blocos vigiados e as marcas (FLAG_TRAINER_*) de quem vigia cada um
  const sight = new Map<string, Map<number, string[]>>();
  for (const id of maps) {
    const map = world.maps[id]!;
    if (map.type === "MAP_TYPE_INDOOR") continue;
    const mapState: CampaignState = id === state.map ? state : { ...state, map: id, vars: temp, session: fresh() };
    const tiles = new Map<number, string[]>();
    for (const seen of sightLines({ world, state: mapState })) {
      const object = map.objects.find((entry) => entry.id === seen.object);
      const trainer = object && scriptTrainer(world, object.script);
      if (!trainer) continue;
      const tile = seen.y * 256 + seen.x;
      const flags = tiles.get(tile) ?? [];
      if (!flags.includes(trainerFlag(trainer))) flags.push(trainerFlag(trainer));
      tiles.set(tile, flags);
    }
    if (tiles.size) sight.set(id, tiles);
  }
  if (!sight.size) return base;
  const plan: JourneyPlan = { steps: 0, ms: 0, maps: [], legs: [] };
  const fought = new Set<string>();
  let here: Walker = host;
  let facing = state.player.facing;
  for (let guard = 0; guard < 200; guard++) {
    const tiles = new Map<string, Set<number>>();
    for (const [id, watched] of sight) {
      for (const [tile, flags] of watched) if (flags.some((flag) => !fought.has(flag))) (tiles.get(id) ?? tiles.set(id, new Set()).get(id)!).add(tile);
    }
    if (!tiles.size) break;
    const found = explore(here, undefined, avoid, "desafiar", { maps, tiles });
    if (found.goal === undefined) break;
    const part = planTo(found, found.goal, facing);
    appendPlan(plan, part);
    const node = found.nodes.get(found.goal)!;
    const id = found.contexts[contextOf(found.goal)]!.map.id;
    // quem vigia esse bloco vem batalhar ali (os dois juntos, se forem dois)
    for (const flag of sight.get(id)!.get(node.y * 256 + node.x)!) fought.add(flag);
    facing = part.legs[part.legs.length - 1]!.goal.facing;
    const { surfing: _surfing, ...rest } = id === state.map ? state : { ...state, map: id, vars: temp, session: fresh() };
    here = { ...host, state: { ...rest, player: { x: node.x, y: node.y, facing, elevation: node.z }, ...(node.water ? { surfing: true } : {}) } };
  }
  if (!plan.legs.length) return base;
  const last = explore(here, target, avoid, "desafiar");
  if (last.goal === undefined) return base;
  appendPlan(plan, planTo(last, last.goal, facing));
  return plan;
}

/** Todos os lugares do menu Viajar que dá para alcançar daqui, com os passos e o tempo, do mais perto ao mais longe. */
export function journeyOptions(host: Walker): { place: JourneyPlace; steps: number; ms: number }[] {
  const found = explore(host);
  const result: { place: JourneyPlace; steps: number; ms: number }[] = [];
  for (const place of journeyPlaces(host)) {
    if (place.map === host.state.map) continue;
    let goal: number | undefined;
    if (place.x === undefined) goal = found.first.get(place.map);
    else {
      const context = found.contexts.find((entry) => entry.map.id === place.map);
      const key = context ? keyOf(context.index, place.x, place.y!) : undefined;
      goal = key !== undefined && found.ms.has(key) ? key : undefined;
    }
    if (goal === undefined) continue;
    result.push({ place, steps: found.steps.get(goal)!, ms: found.ms.get(goal)! });
  }
  return result.sort((a, b) => a.ms - b.ms);
}

/** O que a viagem encontra no caminho, para mostrar antes de confirmar (como as paradas de um trajeto no Google Maps). */
export interface JourneyPreview {
  /** Treinadores ainda não enfrentados que enxergam algum bloco do caminho (podem parar a viagem). */
  trainers: { map: string; label: string; emoji: string; x: number; y: number }[];
  /** Gatilhos do roteiro no caminho (uma cena da história acontece ali). */
  scenes: { map: string; x: number; y: number }[];
  /** Passos em mato, chão de caverna ou água com Pokémon selvagem. */
  wildSteps: number;
  /** Os mapas do caminho com Pokémon selvagem. */
  wildMaps: string[];
  /** Os Centros Pokémon (cidades e rotas) por onde o caminho passa. */
  centers: string[];
  /** As cavernas do caminho. */
  caves: string[];
}

export function journeyPreview(host: Walker, plan: JourneyPlan): JourneyPreview {
  const { world, state } = host;
  const temp = Object.fromEntries(Object.entries(state.vars).filter(([name]) => !/^VAR_TEMP_/.test(name)));
  const preview: JourneyPreview = { trainers: [], scenes: [], wildSteps: 0, wildMaps: [], centers: [], caves: [] };
  const seenTrainers = new Set<string>();
  for (const leg of plan.legs) {
    const map = world.maps[leg.map];
    if (!map) continue;
    const here = leg.map === state.map;
    const mapState: CampaignState = here ? state : { ...state, map: leg.map, vars: temp, session: { objects: {}, hidden: [], shown: [] } };
    const tiles = new Set(leg.path.slice(1).map((node) => node.y * 256 + node.x));
    for (const seen of sightLines({ world, state: mapState })) {
      if (!tiles.has(seen.y * 256 + seen.x)) continue;
      const object = map.objects.find((entry) => entry.id === seen.object);
      // a dupla (as gêmeas) é uma batalha só: conta uma vez
      const id = leg.map + ":" + ((object && scriptTrainer(world, object.script)) ?? seen.object);
      if (seenTrainers.has(id)) continue;
      seenTrainers.add(id);
      const [label, emoji] = gfxLabel(object?.gfx ?? "", state.region);
      preview.trainers.push({ map: leg.map, label, emoji, x: object?.x ?? seen.x, y: object?.y ?? seen.y });
    }
    for (const coord of map.coords) {
      if (coord.var === "0" || coord.var === RUN_NOW || String(getVar(mapState, coord.var)) !== String(Number(coord.value)) || isQuietTrigger(world, coord.script)) continue;
      if (tiles.has(coord.y * 256 + coord.x)) preview.scenes.push({ map: leg.map, x: coord.x, y: coord.y });
    }
    let wild = 0;
    const tables = wildEncounters(map, state);
    for (const node of leg.path.slice(1)) {
      const cell = liveCell(map, here ? state.session.tiles : undefined, node.x, node.y);
      if (cell === undefined || isForcedMovementTile(world, cell)) continue;
      if (node.water ? tables?.water && cellEncounter(cell) === 2 : tables?.land && cellEncounter(cell) === 1) wild++;
    }
    preview.wildSteps += wild;
    if (wild && !preview.wildMaps.includes(leg.map)) preview.wildMaps.push(leg.map);
    if (map.type === "MAP_TYPE_UNDERGROUND" && !preview.caves.includes(mapLabel(leg.map))) preview.caves.push(mapLabel(leg.map));
    if (world.healLocations.some((location) => location.map === leg.map && /POKEMON_CENTER/.test(location.respawnMap ?? ""))) {
      const label = /^MAP_ROUTE\d+$/.test(leg.map) ? mapLabel(leg.map) + " (Centro Pokémon)" : mapLabel(leg.map);
      if (!preview.centers.includes(label)) preview.centers.push(label);
    }
  }
  return preview;
}

const BLOCKERS: [FieldMove, string][] = [["cut", "Cut"], ["surf", "Surf"], ["strength", "Strength"], ["rock-smash", "Rock Smash"], ["waterfall", "Waterfall"], ["flash", "Flash"]];

/**
 * Por que não dá para chegar: o golpe de campo que falta (testando o caminho como se a equipe já soubesse cada um)
 * ou, se nem assim, um caminho fechado pela história (o Snorlax, um guarda, uma insígnia).
 */
export function journeyBlocker(host: Walker, target: JourneyTarget): string {
  const closed = host.closed?.get(target.map);
  if (closed) return closed;
  const abilities: FieldAbilities = host.abilities ?? { moves: {}, rods: [], items: [] };
  const missing = BLOCKERS.filter(([move]) => !abilities.moves[move]);
  // cada golpe que sozinho já abre o caminho (na frente do Ginásio de Vermilion: Cut na árvore ou Surf pela água)
  const enough = missing.filter(([move]) => planJourney({ ...host, abilities: { ...abilities, moves: { ...abilities.moves, [move]: "?" } } }, target)).map(([, label]) => label);
  if (enough.length) return "Falta " + enough.join(" ou ").replace(/ ou (?=.* ou )/g, ", ") + " na equipe (" + (enough.length > 1 ? "qualquer um abre o caminho, " : "") + "com a insígnia que libera o golpe fora da batalha).";
  const all = { ...abilities, moves: { ...abilities.moves, ...Object.fromEntries(missing.map(([move]) => [move, "?"])) } };
  if (missing.length > 1 && planJourney({ ...host, abilities: all }, target)) return "Faltam golpes de campo na equipe: " + missing.map(([, label]) => label).join(", ") + " (algum deles abre o caminho).";
  const walkOnly = WALK_ONLY.find(([maps]) => maps.test(target.map));
  if (walkOnly) return walkOnly[1];
  // as pedras do Strength (o Ruby Path, o caminho do cume do Mt. Ember): no jogo o jogador empurra; a viagem não empurra pedras
  if (planJourney({ ...host, abilities: all }, { ...target, boulders: true })) return "Para chegar lá é preciso empurrar pedras grandes com Strength, e a viagem não empurra pedras. Vá andando a partir de onde elas estão.";
  return "O caminho até lá ainda está fechado pela história (um obstáculo, um guarda ou uma insígnia que falta), ou o ponto é parede.";
}

/** Dá para começar uma viagem daqui (rota, cidade, caverna ou portaria, sem cena rodando). */
export function canJourney(host: Walker): boolean {
  return !host.state.script && journeyMap(host.world, host.state, host.abilities, host.state.map) && !hasFlag(host.state, "FLAG_SYS_SAFARI_MODE");
}

/** Por que a viagem não começa daqui (o canJourney falso), em palavras de quem joga. */
export function journeyStartBlocker(host: Walker): string {
  const start = "Daqui não dá para começar uma viagem. ";
  if (host.state.script) return start + "Termine a conversa ou a cena do jogo primeiro.";
  if (hasFlag(host.state, "FLAG_SYS_SAFARI_MODE") || CLOSED.test(host.state.map)) return start + "Saia deste lugar pela entrada primeiro (a viagem não entra na Safari Zone, na Trainer Tower, na Navel Rock nem na Birth Island).";
  const map = host.world.maps[host.state.map];
  if (map?.requiresFlash) return start + "Nesta caverna escura a viagem precisa de um Pokémon com Flash na equipe.";
  return start + "Saia para uma rua, rota ou caverna no jogo (de dentro de casas e prédios a viagem não começa).";
}

export function reachedJourney(state: CampaignState, journey: JourneyTarget): boolean {
  return state.map === journey.map && (journey.x === undefined || (state.player.x === journey.x && state.player.y === journey.y));
}

/** O que parou a viagem. */
export type JourneyStop =
  | { kind: "arrived" }
  /** Encontro, treinador que viu, gatilho do mapa, veneno ou o Repel acabando no meio do caminho. */
  | { kind: "event"; arrival: Arrival }
  /** Entrou num mapa e uma cena começou (o ON_FRAME do mapa). */
  | { kind: "scene" }
  /** Não há mais caminho até lá. */
  | { kind: "lost" }
  /** O próximo mapa foi fechado pela moderação (o aviso). */
  | { kind: "closed"; text: string };

export interface JourneyHooks {
  /** O Repel acabou e o jogador pediu para continuar usando: gasta outro igual (os passos dele) ou undefined se acabou. */
  reuseRepel?(item: string): Promise<number | undefined>;
}

const DESTINATION: Route["destination"] = { key: "journey", label: "Viagem", emoji: "🧭", goals: [], targets: [] };

/** O trecho ainda vale: começa onde o jogador está e ninguém parou no caminho. */
function legFits(host: ScriptHost, leg: JourneyLeg): boolean {
  const { state } = host;
  if (leg.map !== state.map || leg.path[0]!.x !== state.player.x || leg.path[0]!.y !== state.player.y) return false;
  const objects = sceneObjects(host.world, state).filter((object) => !clearable(host, object.gfx));
  return !leg.path.some((node, index) => index > 0 && objects.some((object) => object.x === node.x && object.y === node.y));
}

function forcedAt(host: ScriptHost, map: WorldMap, node: Node): boolean {
  const cell = liveCell(map, host.state.session.tiles, node.x, node.y);
  return cell !== undefined && isForcedMovementTile(host.world, cell);
}

/** Anda um trecho até onde o relógio deixa. "pending": o próximo passo ainda não aconteceu; "replan": recalcular daqui. */
async function runLeg(host: ScriptHost, journey: Journey, leg: JourneyLeg, now: number, field: FieldParty | undefined, hooks: JourneyHooks): Promise<JourneyStop | "pending" | "replan" | undefined> {
  const { state } = host;
  const map = currentMap(host);
  const path = leg.path;
  for (let index = 0; index < path.length - 1; ) {
    // no gelo, nas setas e na correnteza o jogador não dá passo: o trecho vai até onde ele para
    let end = index + 1;
    while (end < path.length - 1 && forcedAt(host, map, path[end]!)) end++;
    const chunk = path.slice(index, end + 1);
    const count = stepsOf(chunk);
    const speed = journeyStepMs(map, state, Boolean(chunk[1]!.water));
    const at = journey.clock + count * speed;
    if (at > now) return "pending";
    // o gRngValue anda com o relógio: o passo usa o quadro em que ele termina (a parada sai sempre igual)
    const rng = syncGameRng(state, () => at);
    host.rng = rng;
    const last = end === path.length - 1;
    const stop = chunk[chunk.length - 1]!;
    const goal: Route["goal"] = last ? leg.goal : { x: stop.x, y: stop.y, facing: facingBetween(chunk[chunk.length - 2]!, stop, state.player.facing), arrival: { kind: "none" } };
    // a árvore ou a pedra do caminho: cortada ou quebrada ao chegar nela (volta quando o jogador sai do mapa, como no jogo)
    const objects = sceneObjects(host.world, state);
    for (const node of chunk.slice(1)) {
      const object = objects.find((entry) => entry.x === node.x && entry.y === node.y && clearable(host, entry.gfx));
      if (object && !state.session.hidden.includes(object.id)) state.session.hidden.push(object.id);
    }
    const walked = walk(host, { destination: DESTINATION, goal, path: chunk, steps: count }, rng, field);
    journey.clock += walked.steps * speed;
    journey.steps += walked.steps;
    const there = state.player.x === stop.x && state.player.y === stop.y;
    if (walked.arrival.kind === "repel") {
      const item = journey.repel ?? (state.options?.autoRepel ? state.lastRepel?.item : undefined);
      const again = item ? await hooks.reuseRepel?.(item) : undefined;
      if (!again) return { kind: "event", arrival: walked.arrival };
      state.vars.VAR_REPEL_STEP_COUNT = again;
      if (!there) return "replan";
    } else if (walked.arrival !== goal.arrival || !there) return { kind: "event", arrival: walked.arrival };
    index = end;
  }
  if (leg.goal.arrival.kind === "none") return undefined;
  // atravessar a divisa é mais um passo (até o primeiro bloco do mapa vizinho)
  const crossing = leg.goal.arrival.kind === "connection" ? journeyStepMs(map, state) : 0;
  const at = journey.clock + crossing;
  if (at > now) return "pending";
  state.player.facing = leg.goal.facing;
  journey.clock = at;
  if (crossing) journey.steps++;
  host.rng = syncGameRng(state, () => at);
  const result = await arrive(host, leg.goal.arrival);
  if (result.closed) return { kind: "closed", text: result.closed };
  if (state.script || state.frames.length) return { kind: "scene" };
  // caverna escura: quem sabe Flash ilumina ao entrar
  if (isDark(currentMap(host), state) && host.abilities?.moves.flash) setFlag(state, flashFlag(state));
  return undefined;
}

/**
 * Anda a viagem até o instante now: cada passo como no jogo (encontros, Repel, veneno, treinadores, gatilhos, ovos),
 * com o relógio de 4 s por passo. Para no que pararia o jogador; undefined se ainda está andando.
 */
export async function advanceJourney(host: ScriptHost, journey: Journey, now: number, field: FieldParty | undefined, hooks: JourneyHooks = {}): Promise<JourneyStop | undefined> {
  const saved = host.rng;
  let legs: JourneyLeg[] = [];
  try {
    for (let guard = 0; guard < 1000; guard++) {
      if (reachedJourney(host.state, journey)) return { kind: "arrived" };
      if (!legs[0] || !legFits(host, legs[0])) legs = planJourney(host, journey)?.legs ?? [];
      const leg = legs.shift();
      if (!leg) return closedOnTheWay(host, journey) ?? { kind: "lost" };
      const outcome = await runLeg(host, journey, leg, now, field, hooks);
      if (outcome === "pending") return undefined;
      if (outcome === "replan") legs = [];
      else if (outcome) return outcome;
    }
    return { kind: "lost" };
  } finally {
    if (saved) host.rng = saved;
    else delete host.rng;
  }
}

/** Sem caminho porque a moderação fechou um lugar dele: o aviso do primeiro lugar fechado do caminho de antes. */
function closedOnTheWay(host: ScriptHost, journey: Journey): JourneyStop | undefined {
  const closed = host.closed;
  if (!closed?.size) return undefined;
  if (closed.has(journey.map)) return { kind: "closed", text: closed.get(journey.map)! };
  const open = planJourney({ world: host.world, state: host.state, ...(host.abilities ? { abilities: host.abilities } : {}) }, journey);
  for (const leg of open?.legs ?? []) {
    const arrival = leg.goal.arrival;
    if ((arrival.kind === "warp" || arrival.kind === "connection") && closed.has(arrival.map)) return { kind: "closed", text: closed.get(arrival.map)! };
  }
  return undefined;
}

/** Cópia do jogo para prever a viagem sem mexer em nada (mochila, equipe e dinheiro ficam como estão). */
function sandbox(host: ScriptHost): ScriptHost {
  const { activity: _activity, log: _log, daycare: _daycare, eggs: _eggs, markSeen: _markSeen, massage: _massage, forgetMove: _forget, fieldWhiteOut: _whiteOut, ...rest } = host;
  return {
    ...rest,
    state: structuredClone(host.state),
    addItem: async () => true,
    removeItem: async () => true,
    giveMon: async () => undefined,
    heal: async () => undefined,
    spendMoney: async () => true,
    tradeMon: async () => undefined,
  };
}

/**
 * Quando a viagem vai parar (o encontro, o treinador, a chegada): roda tudo numa cópia, com o mesmo gerador
 * (o quadro de cada passo), então a parada de verdade sai igual se nada mudar até lá.
 */
export async function predictJourney(host: ScriptHost, journey: Journey, field: FieldParty | undefined, repels: Record<string, number>, repelSteps: (item: string) => number | undefined): Promise<{ at: number; stop: JourneyStop }> {
  const copy = structuredClone(journey);
  const stock = { ...repels };
  const stop = await advanceJourney(sandbox(host), copy, Infinity, field && structuredClone(field), {
    async reuseRepel(item) {
      if (!((stock[item] ?? 0) > 0)) return undefined;
      stock[item]!--;
      return repelSteps(item);
    },
  });
  return { at: copy.clock, stop: stop ?? { kind: "lost" } };
}

/** O caminho bloco a bloco com o mapa e quando o jogador chega em cada um (ms desde a saída), para desenhar e animar. */
export function journeyTrail(host: Walker, plan: JourneyPlan): { map: string; x: number; y: number; t: number }[] {
  const points: { map: string; x: number; y: number; t: number }[] = [];
  let time = 0;
  for (const leg of plan.legs) {
    const map = host.world.maps[leg.map]!;
    const state = leg.map === host.state.map ? host.state : { ...host.state, map: leg.map };
    leg.path.forEach((node, index) => {
      const before = leg.path[index - 1];
      if (before) time += (Math.abs(node.x - before.x) + Math.abs(node.y - before.y)) * journeyStepMs(map, state, Boolean(node.water));
      points.push({ map: leg.map, x: node.x, y: node.y, t: time });
    });
    if (leg.goal.arrival.kind === "connection") time += journeyStepMs(map, state);
  }
  return points;
}

/**
 * As arvorezinhas (Cut) e pedras rachadas (Rock Smash) que a viagem tira do caminho: o mapa, o objeto, quando o boneco
 * pisa no bloco dela (ms desde a saída) e, se o caminho sai do mapa depois, quando ela volta (no jogo é uma
 * FLAG_TEMP: ao sair do mapa, ela está lá de novo).
 */
export function journeyClears(host: Walker, plan: JourneyPlan): { map: string; id: string; t: number; until?: number }[] {
  const points = journeyTrail(host, plan);
  const temp = Object.fromEntries(Object.entries(host.state.vars).filter(([name]) => !/^VAR_TEMP_/.test(name)));
  const blockers = new Map<string, Map<number, string>>();
  const blockersOf = (mapId: string) => {
    let found = blockers.get(mapId);
    if (!found) {
      const state: CampaignState = mapId === host.state.map ? host.state : { ...host.state, map: mapId, vars: temp, session: { objects: {}, hidden: [], shown: [] } };
      found = new Map(sceneObjects(host.world, state).filter((object) => clearable(host, object.gfx)).map((object) => [object.y * 256 + object.x, object.id]));
      blockers.set(mapId, found);
    }
    return found;
  };
  const clears: { map: string; id: string; t: number; until?: number }[] = [];
  points.forEach((point, index) => {
    const before = points[index - 1];
    const id = before ? blockersOf(point.map).get(point.y * 256 + point.x) : undefined;
    if (!id || clears.some((entry) => entry.map === point.map && entry.id === id && (entry.until === undefined || entry.until > before!.t))) return;
    const exit = points.findIndex((later, laterIndex) => laterIndex > index && later.map !== point.map);
    clears.push({ map: point.map, id, t: point.t, ...(exit >= 0 ? { until: points[exit]!.t } : {}) });
  });
  return clears;
}

/** Os nomes do caminho para mostrar (as portarias e os andares repetidos ficam de fora). */
export function routeNames(maps: string[], world: World): string[] {
  const names: string[] = [];
  for (const id of maps) {
    if (world.maps[id]?.type === "MAP_TYPE_INDOOR") continue;
    const name = mapLabel(id).replace(/ (B?\d+F|Térreo)$/, "");
    if (names[names.length - 1] !== name) names.push(name);
  }
  return names;
}
