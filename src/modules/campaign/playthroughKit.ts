import assert from "node:assert/strict";
import { rotateTiles } from "./emerald/rotatingTiles.js";
import { turnGate } from "./emerald/walk.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, behaviorName, finishCredits, finishHallOfFame, mapEntry, menuRoutes, reachable, resumeScript, search, settle, speakerOf, walk, type Route } from "./engine.js";
import { fieldMoveBadges } from "./field.js";
import { doorExit } from "./hoennTiles.js";
import { journeyMap, planJourney } from "./journey.js";
import { answerScript, currentMap, isCutTree, isSmashRock, loadTiles, sceneObjects, type PartyMember, type ScriptHost } from "./script.js";
import { newGame, newHoennGame, type Facing, type FieldAbilities, type FieldMove } from "./state.js";
import { cellAt, cellBehavior, cellElevation, liveCell, type World } from "./world.js";

/** Quem joga a campanha inteira no motor, sem Discord, nos testes (playthrough.test.ts e hoennPlaythrough.test.ts). */

/** Sem encontros selvagens: o dado sempre cai no valor mais alto. */
export const noEncounters: Rng = { next32: () => 0xffffffff - 1 } as Rng;

export const HM_MOVES: Record<string, FieldMove> = {
  ITEM_HM01: "cut",
  ITEM_HM02: "fly",
  ITEM_HM03: "surf",
  ITEM_HM04: "strength",
  ITEM_HM05: "flash",
  ITEM_HM06: "rock-smash",
  ITEM_HM07: "waterfall",
  ITEM_HM08: "dive",
};

export interface Player extends ScriptHost {
  bag: Map<string, number>;
  members: PartyMember[];
  caught: number;
  trail: string[];
  /** Portas da Card Key já abertas (mapa + script). */
  opened: Set<string>;
  readonly abilities: FieldAbilities;
}

let dexes: Map<string, number> | undefined;
/** SPECIES_* para o número da Pokédex (data/generated/gen3/species.json), como o speciesDex do serviço. */
export function speciesDexes(): Map<string, number> {
  dexes ??= new Map((JSON.parse(readFileSync(join(process.cwd(), "data/generated/gen3/species.json"), "utf8")) as { dex: number; name: string }[]).map((species) => ["SPECIES_" + species.name.toUpperCase().replace(/-/g, "_"), species.dex]));
  return dexes;
}

/** SLIDEDEX_SAVE=pasta guarda o jogador ao fim de cada fase; SLIDEDEX_FROM=n recomeça da fase n com o que foi guardado. */
export function saveCheckpoint(p: Player, phase: number): void {
  const dir = process.env.SLIDEDEX_SAVE;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, phase + ".json"), JSON.stringify({ state: p.state, bag: [...p.bag], members: p.members, caught: p.caught, opened: [...p.opened] }));
}

export function loadCheckpoint(p: Player, phase: number): void {
  const saved = JSON.parse(readFileSync(join(process.env.SLIDEDEX_SAVE!, phase + ".json"), "utf8"));
  p.state = saved.state;
  for (const [item, count] of saved.bag) p.bag.set(item, count);
  p.members.push(...saved.members);
  p.caught = saved.caught;
  for (const door of saved.opened) p.opened.add(door);
}

/** Quem joga Hoenn: o Brendan, com a May de rival. */
export function hoennPlayer(world: World): Player {
  const self = player(world);
  self.state = newHoennGame();
  self.playerName = "Brendan";
  self.rivalName = "May";
  self.speakerOf = (gfx) => speakerOf(gfx, "May", "hoenn");
  self.speciesDex = (constant) => speciesDexes().get(constant);
  self.localTime = () => ({ days: 0, hours: 12, minutes: 0 });
  return self;
}

export function player(world: World): Player {
  const bag = new Map<string, number>();
  const members: PartyMember[] = [];
  const self: Player = {
    world,
    state: newGame(),
    playerName: "Red",
    rivalName: "Blue",
    speakerOf: (gfx) => speakerOf(gfx, "Blue"),
    female: false,
    bag,
    members,
    caught: 0,
    trail: [],
    opened: new Set(),
    itemName: (constant) => constant.replace(/^ITEM_/, ""),
    speciesDex: (constant) => ({ SPECIES_BULBASAUR: 1, SPECIES_CHARMANDER: 4, SPECIES_SQUIRTLE: 7, SPECIES_SNORLAX: 143, SPECIES_MAROWAK: 105 })[constant],
    speciesName: (dex) => "#" + dex,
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
    async bagItems() {
      return Object.fromEntries(bag);
    },
    money: async () => 50000,
    spendMoney: async () => true,
    party: async () => members.map((member) => ({ ...member, moves: member.moves && [...member.moves] })),
    async tradeMon() {},
    async giveMon(dex, level) {
      if (members.length >= 6) return undefined;
      members.push({ id: members.length + 1, dex, level, moves: ["tackle"], friendship: 70 });
      return members.length;
    },
    async heal() {},
    async pokedex() {
      return { seen: self.caught, caught: self.caught, nationalSeen: self.caught, nationalCaught: self.caught };
    },
    get abilities(): FieldAbilities {
      const moves: FieldAbilities["moves"] = {};
      for (const member of members) {
        for (const move of member.moves ?? []) {
          const badge = fieldMoveBadges(self.state)[move as FieldMove];
          if (badge !== undefined && (badge === null || self.state.flags.includes(badge))) moves[move as FieldMove] ??= "#" + member.dex;
        }
      }
      const rods = (["old-rod", "good-rod", "super-rod"] as const).filter((rod) => bag.has("ITEM_" + rod.toUpperCase().replace("-", "_")));
      return { moves, rods: [...rods], items: [] };
    },
  };
  return self;
}

/** Ensina os HMs que estão na mochila ao Pokémon de apoio (o 2º da equipe), como o jogador faria. */
export function teachHMs(p: Player): void {
  const helper = p.members[1];
  if (!helper) return;
  for (const [item, move] of Object.entries(HM_MOVES)) {
    if (p.bag.has(item) && !helper.moves!.includes(move)) helper.moves = [...helper.moves!.filter((known) => known !== "tackle"), move];
  }
}

/** Resolve as pausas do script como um jogador que vence as batalhas e responde Sim. */
export interface Answers {
  /** Na lista de opções, a que bate com isso (senão a primeira). */
  choice?: RegExp;
  yes?: boolean;
}

export async function resolve(p: Player, answers: Answers = {}): Promise<void> {
  for (let guard = 0; guard < 200; guard++) {
    const pause = p.state.script?.pause;
    if (!p.state.script) return;
    if (!pause) {
      await resumeScript(p);
      continue;
    }
    switch (pause.kind) {
      case "yesno":
        await answerScript(p, (answers.yes ?? true) === !pause.multichoice ? 1 : 0, mapEntry);
        await settle(p);
        break;
      case "choice": {
        const index = answers.choice ? pause.options.findIndex((option) => answers.choice!.test(option)) : Math.max(0, pause.options.indexOf("PokéNav"));
        assert.ok(index >= 0, "opção " + answers.choice + " não está em " + pause.options.join(", "));
        await answerScript(p, index, mapEntry);
        await settle(p);
        break;
      }
      case "battle":
      case "wild":
        p.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
        await resumeScript(p);
        break;
      case "party":
        p.state.vars.VAR_0x8004 = 0;
        await resumeScript(p);
        break;
      case "starter":
        await answerScript(p, 2, mapEntry);
        await settle(p);
        break;
      case "hall-of-fame":
        await finishHallOfFame(p);
        break;
      case "credits":
        await finishCredits(p);
        break;
      default:
        await resumeScript(p);
    }
  }
  assert.fail("o script não terminou em " + p.state.map + ": " + JSON.stringify(p.state.script));
}

export const usable = (route: Route) => !route.destination.soon;

/** Anda até um destino do mapa atual cuja chave bate e chega lá (resolvendo o que acontecer no caminho). */
export async function goKey(p: Player, match: (key: string) => boolean, what: string, answers: Answers = {}): Promise<void> {
  // um treinador que vê o jogador (ou um gatilho) para o caminho no meio: depois da batalha, segue até lá
  for (let attempt = 0; attempt < 12; attempt++) {
    const map = p.state.map;
    let route = reachable(p).filter(usable).find((entry) => match(entry.destination.key));
    // atrás de uma árvore do Cut ou de uma pedra do Rock Smash: abre o caminho primeiro
    if (!route && (await clearObstacles(p))) route = reachable(p).filter(usable).find((entry) => match(entry.destination.key));
    assert.ok(route, what + " não está ao alcance em " + p.state.map + " (" + p.state.player.x + "," + p.state.player.y + "): " + reachable(p).map((entry) => entry.destination.key).join(" "));
    const walked = walk(p, route, noEncounters);
    const reached = JSON.stringify(walked.arrival) === JSON.stringify(route.goal.arrival);
    await arrive(p, walked.arrival);
    await settle(p);
    await resolve(p, reached ? answers : {});
    teachHMs(p);
    if (reached || p.state.map !== map) return;
  }
  assert.fail(what + ": o caminho nunca chegou lá em " + p.state.map);
}

/** Distância em mapas até o alvo (warps e conexões, sem olhar bloqueios). */
export function mapDistances(world: World, target: string): Map<string, number> {
  const incoming = new Map<string, Set<string>>();
  // MAP_DYNAMIC (elevadores): a porta leva de volta a qualquer andar que tem porta para o elevador
  const into = new Map<string, string[]>();
  for (const map of Object.values(world.maps)) for (const warp of map.warps) into.set(warp.dest, [...(into.get(warp.dest) ?? []), map.id]);
  for (const map of Object.values(world.maps)) {
    const out = new Set([
      ...map.warps.filter((warp) => !warp.landing).flatMap((warp) => (warp.dest === "MAP_DYNAMIC" ? (into.get(map.id) ?? []) : [warp.dest])),
      ...map.connections.map((connection) => connection.map),
    ]);
    for (const dest of out) {
      if (!incoming.has(dest)) incoming.set(dest, new Set());
      incoming.get(dest)!.add(map.id);
    }
  }
  const dist = new Map([[target, 0]]);
  const queue = [target];
  while (queue.length) {
    const at = queue.shift()!;
    for (const from of incoming.get(at) ?? []) {
      if (dist.has(from)) continue;
      dist.set(from, dist.get(at)! + 1);
      queue.push(from);
    }
  }
  return dist;
}

export function exitMap(key: string): string | undefined {
  const match = /^(?:w|c):(MAP_[A-Z0-9_]+)/.exec(key);
  return match?.[1];
}

/** Árvores do Cut e pedras do Rock Smash ao alcance: fala com elas (o script pergunta se quer usar o golpe). */
export async function clearObstacles(p: Player): Promise<boolean> {
  let cleared = false;
  for (let round = 0; round < 6; round++) {
    const obstacle = reachable(p)
      .filter(usable)
      .find((route) => {
        if (/^t:[A-Z]/.test(route.destination.key)) return true;
        const id = /^o:(.+)$/.exec(route.destination.key)?.[1];
        const object = id && currentMap(p).objects.find((entry) => entry.id === id);
        return object && ((isCutTree(object.gfx) && p.abilities.moves.cut) || (isSmashRock(object.gfx) && p.abilities.moves["rock-smash"]));
      });
    // as portas da Silph Co. com a Card Key (cada uma abre uma vez)
    const door = obstacle
      ? undefined
      : p.bag.has("ITEM_CARD_KEY")
        ? reachable(p)
            .filter(usable)
            .find((route) => {
              const index = /^b:(\d+)$/.exec(route.destination.key)?.[1];
              const script = index !== undefined ? currentMap(p).bgs[Number(index)]?.script : undefined;
              return script && /^SilphCo_\d+F_EventScript_Door\d*$/.test(script) && !p.opened.has(p.state.map + script);
            })
        : undefined;
    const target = obstacle ?? door;
    if (process.env.SLIDEDEX_TRAIL) console.log("  obstáculo em " + p.state.map + ": " + (target?.destination.key ?? "nenhum"));
    if (!target) return cleared;
    if (door) p.opened.add(p.state.map + currentMap(p).bgs[Number(door.destination.key.slice(2))]!.script);
    await goKey(p, (key) => key === target.destination.key, target.destination.label);
    cleared = true;
  }
  return cleared;
}

/** Anda um trecho (o caminho até a porta ou a divisa) e chega lá, resolvendo o que acontecer. */
export async function step(p: Player, route: Route, why: string): Promise<void> {
  const here = p.state.map;
  const walked = walk(p, route, noEncounters);
  p.trail.push(here + " (" + why + ") -> " + route.destination.key + " [" + JSON.stringify(walked.arrival) + "]");
  if (process.env.SLIDEDEX_TRAIL) console.log("  " + p.trail.at(-1));
  await arrive(p, walked.arrival);
  await settle(p);
  await resolve(p);
  teachHMs(p);
}

export const SWITCH = "FLAG_POKEMON_MANSION_SWITCH_STATE";
let silphDoors: string[] | undefined;
export function silphDoorFlags(world: World): string[] {
  silphDoors ??= [...new Set(JSON.stringify(world.scripts.scripts).match(/FLAG_SILPH_\d+F_DOOR(?:_\d+)?\b/g) ?? [])];
  return silphDoors;
}

/**
 * Plano por portas: a partir do bloco onde o jogador está, o que dá para alcançar em cada mapa (o search do motor, com
 * os blocos do ON_LOAD dos outros mapas) e para onde leva cada porta e divisa. Devolve a primeira saída do caminho até o alvo.
 */
export function warpPlan(p: Player, target: string | ((map: string, keys: string[]) => boolean), limit = 700): string | undefined {
  const done = typeof target === "string" ? (map: string) => map === target : target;
  // com a Card Key, as portas da Silph Co. dos outros andares contam como abertas (o jogador abre ao chegar nelas)
  const doors = p.bag.has("ITEM_CARD_KEY") ? silphDoorFlags(p.world) : [];
  const { world } = p;
  // a chave secreta da Pokémon Mansion faz parte do lugar: apertar uma estátua troca as paredes de todos os andares
  const switched = p.state.flags.includes(SWITCH);
  const start = { map: p.state.map, x: p.state.player.x, y: p.state.player.y, on: switched };
  type Spot = typeof start;
  const keyOf = (node: Spot) => node.map + ":" + node.x + "," + node.y + (node.on ? "+" : "");
  const first = new Map<string, string>([[keyOf(start), ""]]);
  const queue = [start];
  const temps = (name: string) => /^(VAR|FLAG)_TEMP_/.test(name);
  while (queue.length && first.size < limit) {
    const node = queue.shift()!;
    const map = world.maps[node.map]!;
    const cell = cellAt(map, node.x, node.y);
    const elevation = cell === undefined ? 3 : cellElevation(cell);
    const here = node.map === p.state.map && node.on === switched;
    const flags = [...p.state.flags.filter((flag) => !temps(flag) && flag !== SWITCH), ...doors, ...(node.on ? [SWITCH] : [])];
    const state = here
      ? { ...p.state, player: { ...p.state.player, x: node.x, y: node.y, ...(node === start ? {} : { elevation: elevation === 0 || elevation === 15 ? 3 : elevation }) } }
      : {
          ...p.state,
          map: node.map,
          player: { x: node.x, y: node.y, facing: "down" as const, elevation: elevation === 0 || elevation === 15 ? 3 : elevation },
          flags,
          vars: Object.fromEntries(Object.entries(p.state.vars).filter(([name]) => !temps(name))),
          session: { objects: {}, hidden: [], shown: [] },
        };
    if (!here) {
      const tiles = loadTiles(world, state, map);
      if (tiles) state.session = { ...state.session, tiles };
      delete (state as { surfing?: boolean }).surfing;
    }
    const view = { world, state, rivalName: p.rivalName, abilities: p.abilities };
    const routes = reachable(view).filter(usable);
    if (node !== start && done(node.map, routes.map((route) => route.destination.key))) return first.get(keyOf(node));
    for (const route of routes) {
      if (route.destination.soon) continue;
      const arrival = route.goal.arrival;
      let next: Spot | undefined;
      if (arrival.kind === "bg" && /^PokemonMansion_\w+_EventScript_Statue$/.test(map.bgs[arrival.index]?.script ?? "")) {
        const end = route.path.at(-1) ?? node;
        next = { map: node.map, x: end.x, y: end.y, on: !node.on };
      } else if (arrival.kind === "warp" && arrival.map !== "MAP_DYNAMIC") {
        const dest = world.maps[arrival.map];
        const warp = dest?.warps[Number(arrival.warp)];
        if (!dest || !warp) continue;
        const landed = cellAt(dest, warp.x, warp.y);
        const exit = landed === undefined ? undefined : doorExit(behaviorName(world, landed));
        next = { map: arrival.map, x: warp.x, y: warp.y + (exit === "down" ? 1 : exit === "up" ? -1 : 0), on: node.on };
      } else if (arrival.kind === "connection") next = { map: arrival.map, x: arrival.x, y: arrival.y, on: node.on };
      if (!next) continue;
      const key = keyOf(next);
      if (first.has(key)) continue;
      const via = node === start ? route.destination.key : first.get(keyOf(node))!;
      first.set(key, via);
      queue.push(next);
    }
  }
  return undefined;
}

/** O mapa por onde a viagem (planJourney) chega perto do alvo: ele mesmo, ou o de fora mais perto dele. */
export function approachOf(p: Player, target: string): string | undefined {
  const dist = mapDistances(p.world, target);
  return [...dist.entries()].filter(([id]) => journeyMap(p.world, p.state, p.abilities, id)).sort((x, y) => x[1] - y[1])[0]?.[0];
}

/** Viaja até o mapa só andando: o planJourney do motor até perto e, nos prédios e cavernas, a saída mais perto do alvo. */
export async function travel(p: Player, target: string, tries = 150): Promise<void> {
  const dist = mapDistances(p.world, target);
  const near = approachOf(p, target);
  const seen = new Map<string, number>();
  const clearedAt = new Set<string>();
  const visits = new Map<string, number>();
  let stuck = 0;
  let wander = 0;
  for (let hop = 0; hop < tries && p.state.map !== target; hop++) {
    const here = p.state.map;
    const spot = here + ":" + p.state.player.x + "," + p.state.player.y;
    seen.set(here, (seen.get(here) ?? 0) + 1);
    visits.set(spot, (visits.get(spot) ?? 0) + 1);
    assert.ok(visits.get(spot)! <= 8, "andando em círculos em " + spot + " indo para " + target + "; caminho:\n" + p.trail.slice(-12).join("\n"));
    // fora: a viagem do motor até o mapa de fora mais perto (e, nele, até a porta que leva ao alvo)
    if (near && stuck < 3 && (here === near ? near !== target : !(dist.get(here)! <= dist.get(near)!))) {
      const door = near === target ? undefined : p.world.maps[near]!.warps.find((warp) => !warp.landing && (dist.get(warp.dest) ?? Infinity) < dist.get(near)!);
      const plan = planJourney(p, door ? { map: near, x: door.x, y: door.y } : { map: near });
      const leg = plan?.legs[0];
      if (process.env.SLIDEDEX_TRAIL) console.log("  plano " + here + " -> " + near + (door ? " " + door.x + "," + door.y : "") + ": " + (plan ? plan.maps.join(",") : "nenhum") + " stuck=" + stuck);
      if (leg && (leg.goal.arrival.kind !== "none" || leg.path.length > 1)) {
        await step(p, { destination: { key: "j:" + JSON.stringify(leg.goal.arrival), label: "viagem", emoji: "", goals: [leg.goal], targets: [] }, goal: leg.goal, path: leg.path, steps: leg.steps }, "viagem para " + near);
        stuck = p.state.map + ":" + p.state.player.x + "," + p.state.player.y === spot ? stuck + 1 : 0;
        if (stuck >= 2) await clearObstacles(p);
        continue;
      }
    }
    let planned = warpPlan(p, target);
    if (!planned && !clearedAt.has("portas " + spot)) {
      clearedAt.add("portas " + spot);
      if (await clearObstacles(p)) planned = warpPlan(p, target);
    }
    if (process.env.SLIDEDEX_TRAIL) console.log("  portas " + here + " -> " + target + ": " + (planned ?? "nenhuma"));
    if (planned && stuck < 3) {
      const route = reachable(p).find((entry) => entry.destination.key === planned);
      if (route) {
        await step(p, route, "portas para " + target);
        stuck = p.state.map + ":" + p.state.player.x + "," + p.state.player.y === spot ? stuck + 1 : 0;
        continue;
      }
    }
    const exits = () =>
      reachable(p)
        .filter(usable)
        .map((route) => ({ route, map: route.destination.key.startsWith("w:MAP_DYNAMIC#") ? p.state.dynamicWarp?.map : exitMap(route.destination.key) }))
        .filter((entry): entry is { route: Route; map: string } => Boolean(entry.map && dist.has(entry.map) && entry.map !== here))
        .sort((x, y) => dist.get(x.map)! + (seen.get(x.map) ?? 0) * 3 - (dist.get(y.map)! + (seen.get(y.map) ?? 0) * 3) || x.route.steps - y.route.steps);
    let options = exits();
    const closer = options.some((entry) => dist.get(entry.map)! < (dist.get(here) ?? Infinity));
    if (!closer && !clearedAt.has(spot)) {
      clearedAt.add(spot);
      if (await clearObstacles(p)) options = exits();
    }
    wander++;
    assert.ok(wander <= Number(process.env.SLIDEDEX_WANDER ?? 30), "sem plano para " + target + " depois de " + wander + " saídas a esmo; caminho:\n" + p.trail.slice(-12).join("\n"));
    assert.ok(options.length, "preso em " + here + " (" + p.state.player.x + "," + p.state.player.y + ") indo para " + target + ": " + reachable(p).map((entry) => entry.destination.key).join(" "));
    await step(p, options[0]!.route, "saída para " + target);
  }
  assert.equal(p.state.map, target, "não chegou em " + target + "; caminho:\n" + p.trail.slice(-40).join("\n"));
}

/** Anda até um bloco de um mapa pela viagem do motor (planJourney com x e y). */
export async function travelTo(p: Player, map: string, x: number, y: number, until?: () => boolean): Promise<void> {
  if (p.state.map !== map) await travel(p, map);
  for (let hop = 0; hop < 60 && !(p.state.map === map && p.state.player.x === x && p.state.player.y === y); hop++) {
    if (until?.()) return;
    const plan = planJourney(p, { map, x, y });
    const leg = plan?.legs[0];
    assert.ok(leg, "sem caminho até " + map + " " + x + "," + y + " a partir de " + p.state.map + " " + p.state.player.x + "," + p.state.player.y);
    await step(p, { destination: { key: "j:" + JSON.stringify(leg.goal.arrival), label: "viagem", emoji: "", goals: [leg.goal], targets: [] }, goal: leg.goal, path: leg.path, steps: leg.steps }, "viagem para " + map + " " + x + "," + y);
  }
  assert.deepEqual([p.state.map, p.state.player.x, p.state.player.y], [map, x, y]);
}

/** Passa pelos mapas na ordem (o caminho da história, não o mais curto no papel). */
export async function route(p: Player, maps: string[]): Promise<void> {
  for (const map of maps) await travel(p, map);
}

/** Fala com uma pessoa (ou objeto) do mapa atual pelo id do objeto. */
export const talk = (p: Player, object: string, answers: Answers = {}) => goKey(p, (key) => key === "o:" + object, object, answers);

/** Chega onde a coisa (chave do menu) está ao alcance no mapa, passando por portas de outros mapas se for preciso. */
export async function reach(p: Player, map: string, key: string): Promise<void> {
  for (let hop = 0; hop < 40; hop++) {
    if (p.state.map === map && reachable(p).some((entry) => entry.destination.key === key)) return;
    let first = warpPlan(p, (at, keys) => at === map && keys.includes(key));
    if (!first && (await clearObstacles(p))) first = warpPlan(p, (at, keys) => at === map && keys.includes(key));
    assert.ok(first, key + " não dá para alcançar em " + map + " a partir de " + p.state.map + " " + p.state.player.x + "," + p.state.player.y);
    await step(p, reachable(p).find((entry) => entry.destination.key === first)!, "portas até " + key);
  }
}

/** Os personagens da história que o pokeruby deixou sem nome. */
const RS_SCRIPTS: Record<string, string> = {
  RusturfTunnel_EventScript_Grunt: "RusturfTunnel_EventScript_15C9EA",
  MtChimney_EventScript_Maxie: "MtChimney_EventScript_1B2CCB",
  Route119_WeatherInstitute_2F_EventScript_Shelly: "Route119_WeatherInstitute_2F_EventScript_163D2A",
  AquaHideout_B2F_EventScript_Matt: "MagmaHideout_B2F_EventScript_15D8E1",
};

/** O script pelo nome; os do Ruby e do Sapphire têm RS_ na frente. */
const sameScript = (found: string | null | undefined, script: string) => found === script || found === "RS_" + (RS_SCRIPTS[script] ?? script);

/** Fala com quem tem esse script no mapa atual (se não está ao alcance, vai pelas portas até onde está). */
export async function talkTo(p: Player, script: string, answers: Answers = {}): Promise<void> {
  const object = currentMap(p).objects.find((entry) => sameScript(entry.script, script));
  assert.ok(object, script + " não está em " + p.state.map);
  const near = () => reachable(p).some((entry) => entry.destination.key === "o:" + object.id);
  if (!near()) await clearObstacles(p);
  if (!near()) await reach(p, p.state.map, "o:" + object.id);
  await talk(p, object.id, answers);
}

export const has = (p: Player, flag: string) => p.state.flags.includes(flag);

/** Olha uma coisa do mapa (placa, lata, estátua) pelo script dela. */
export async function check(p: Player, script: string, answers: Answers = {}): Promise<void> {
  const index = currentMap(p).bgs.findIndex((bg) => sameScript(bg.script, script));
  assert.ok(index >= 0, script + " não está em " + p.state.map);
  await goKey(p, (key) => key === "b:" + index, script, answers);
}

/** O porto (da Seagallop) da ilha onde o jogador está. */
export function harborOf(p: Player): string {
  const island = /^MAP_(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN)_ISLAND/.exec(p.state.map)?.[1];
  assert.ok(island, "fora das Sevii: " + p.state.map);
  return "MAP_" + island + "_ISLAND_HARBOR";
}

/** Vai ao porto e pega a Seagallop (o marinheiro pergunta o destino num multichoice). */
export async function sail(p: Player, harbor: string, destination: RegExp): Promise<void> {
  await travel(p, harbor);
  const sailor = currentMap(p).objects.find((entry) => /_Harbor_EventScript_Sailor$|^VermilionCity_EventScript_FerrySailor$/.test(entry.script));
  assert.ok(sailor, "marinheiro em " + harbor);
  const from = p.state.map;
  await goKey(p, (key) => key === "o:" + sailor.id, "marinheiro", { choice: destination });
  await settle(p);
  assert.notEqual(p.state.map, from, "a Seagallop saiu de " + from);
}

/**
 * Strength: procura (em largura, pelo menu do motor) a sequência de empurrões até uma pedra parar num botão ainda solto
 * ou cair num buraco (ou, com `wanted`, até aparecer no menu o que se quer alcançar), e empurra. Devolve se achou.
 */
export async function pushBoulders(p: Player, wanted?: (key: string) => boolean, limit = 4000): Promise<boolean> {
  const map = currentMap(p);
  const boulders = () => sceneObjects(p.world, p.state).filter((object) => object.gfx === "OBJ_EVENT_GFX_PUSHABLE_BOULDER");
  if (!has(p, "FLAG_SYS_USE_STRENGTH")) {
    const ids = new Set(boulders().map((object) => "o:" + object.id));
    const first = reachable(p).find((route) => ids.has(route.destination.key));
    if (!first) return false;
    await goKey(p, (key) => key === first.destination.key, "pedra (Strength)");
    if (!has(p, "FLAG_SYS_USE_STRENGTH")) return false;
  }
  const { MB_STRENGTH_BUTTON: button, MB_FALL_WARP: hole } = p.world.behaviors;
  const goal = (x: number, y: number) => {
    const behavior = cellBehavior(liveCell(map, p.state.session.tiles, x, y) ?? 0);
    if (behavior === hole) return true;
    const coord = map.coords.find((entry) => entry.x === x && entry.y === y);
    return behavior === button && coord !== undefined && Number(p.state.vars[coord.var] ?? 0) !== 100;
  };
  const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
  type Spot = { x: number; y: number; stones: Record<string, { x: number; y: number }>; via: string[] };
  const stones = Object.fromEntries(boulders().map((object) => [object.id, { x: object.x, y: object.y }]));
  const keyOf = (spot: Spot) => spot.x + "," + spot.y + "|" + Object.entries(spot.stones).map(([id, at]) => id + "@" + at.x + "," + at.y).sort().join(";");
  let plan: string[] | undefined;
  let tried = 0;
  // primeiro uma pedra de cada vez (as outras ficam onde estão), que mantém a busca pequena; senão, todas juntas
  for (const moving of [...Object.keys(stones), "*"]) {
    const queue: Spot[] = [{ x: p.state.player.x, y: p.state.player.y, stones, via: [] }];
    const seen = new Set([keyOf(queue[0]!)]);
    const areas = new Set<string>();
    while (queue.length && seen.size < limit && !plan) {
      const spot = queue.shift()!;
      const objects = { ...p.state.session.objects };
      for (const [id, at] of Object.entries(spot.stones)) objects[id] = { ...(objects[id] ?? { facing: "down" as const }), x: at.x, y: at.y };
      const state = { ...p.state, player: { ...p.state.player, x: spot.x, y: spot.y }, session: { ...p.state.session, objects } };
      const view = { world: p.world, state, rivalName: p.rivalName, abilities: p.abilities };
      const routes = reachable(view);
      // parado em outro bloco do mesmo pedaço, com as pedras iguais, dá na mesma
      const area = routes.map((route) => route.destination.key).sort().join(" ") + keyOf(spot).slice(keyOf(spot).indexOf("|"));
      if (areas.has(area)) continue;
      areas.add(area);
      if (wanted && routes.some((route) => wanted(route.destination.key))) {
        plan = spot.via;
        break;
      }
      for (const route of routes) {
        const push = /^push:(.+):(up|down|left|right)$/.exec(route.destination.key);
        if (!push) continue;
        const [, id, facing] = push as unknown as [string, string, keyof typeof DELTA];
        if (moving !== "*" && id !== moving) continue;
        const from = spot.stones[id]!;
        const to = { x: from.x + DELTA[facing][0], y: from.y + DELTA[facing][1] };
        const via = [...spot.via, route.destination.key];
        if (!wanted && goal(to.x, to.y)) {
          plan = via;
          break;
        }
        const next = { x: from.x, y: from.y, stones: { ...spot.stones, [id]: to }, via };
        const key = keyOf(next);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push(next);
      }
    }
    tried += seen.size;
    if (plan) break;
  }
  if (process.env.SLIDEDEX_TRAIL) console.log("  pedras em " + p.state.map + ": " + (plan ? plan.length + " empurrões" : "nada") + " (" + tried + " posições)");
  if (!plan) return false;
  for (const key of plan) await goKey(p, (entry) => entry === key, "empurrar " + key);
  return true;
}

/** Vai até o destino pisando nos interruptores do chão (o menos usado primeiro) quando ele não está ao alcance. */
export async function pressTo(p: Player, key: string, limit = 60): Promise<void> {
  const used = new Map<string, number>();
  for (let turn = 0; turn < limit; turn++) {
    const open = reachable(p).filter(usable);
    const next = open.find((entry) => entry.destination.key === key) ?? open.filter((entry) => entry.destination.key.startsWith("t:") || entry.destination.key.startsWith("w:" + p.state.map + "#")).sort((a, b) => (used.get(a.destination.key) ?? 0) - (used.get(b.destination.key) ?? 0) || a.steps - b.steps)[0];
    assert.ok(next, "nenhum interruptor ao alcance em " + p.state.map + " " + p.state.player.x + "," + p.state.player.y);
    const walked = walk(p, next, noEncounters);
    await arrive(p, walked.arrival);
    await settle(p);
    await resolve(p);
    if (JSON.stringify(walked.arrival) !== JSON.stringify(next.goal.arrival)) continue;
    if (next.destination.key === key) return;
    used.set(next.destination.key, (used.get(next.destination.key) ?? 0) + 1);
  }
  assert.fail(key + " não abriu em " + p.state.map);
}

/** Vai até o destino empurrando os portões giratórios (Fortree e a Trick House): busca pelos estados deles como o jogador faria. */
export async function openGates(p: Player, key: string, limit = 4000): Promise<void> {
  let plan: string[] = [];
  for (let round = 0; round < 80; round++) {
    const seen = new Set<string>();
    const first = structuredClone({ player: p.state.player, session: p.state.session });
    const queue: { player: typeof first.player; session: typeof first.session; vias?: string[] }[] = [first];
    let via = plan.shift();
    while (queue.length && seen.size < limit && !via) {
      const node = queue.shift()!;
      const view = { ...p, state: { ...p.state, player: { ...node.player }, session: structuredClone(node.session) } } as Player;
      const routes = reachable({ world: p.world, state: view.state, rivalName: p.rivalName, abilities: p.abilities } as Player).filter(usable);
      if (routes.some((entry) => entry.destination.key === key)) {
        plan = [...(node.vias ?? []), key];
        via = plan.shift();
        break;
      }
      for (const entry of routes.filter((candidate) => candidate.destination.key.startsWith("gate:"))) {
        const state = { ...p.state, player: { ...p.state.player, x: entry.goal.x, y: entry.goal.y, facing: entry.goal.facing }, session: structuredClone(node.session) };
        if (!turnGate({ ...p, state } as Player, currentMap(p))) continue;
        const id = state.player.x + "," + state.player.y + JSON.stringify(state.session.gates);
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push({ player: state.player, session: state.session, vias: [...(node.vias ?? []), entry.destination.key] });
      }
    }
    assert.ok(via, key + ": os portões não abrem em " + p.state.map + " (" + seen.size + " estados)");
    const route = reachable(p).filter(usable).find((entry) => entry.destination.key === via);
    if (!route) {
      plan = [];
      continue;
    }
    const walked = walk(p, route, noEncounters);
    await arrive(p, walked.arrival);
    await settle(p);
    await resolve(p);
    // um treinador parou o caminho: planeja de novo de onde ficou
    if (JSON.stringify(walked.arrival) !== JSON.stringify(route.goal.arrival)) plan = [];
    else if (via === key) return;
  }
  assert.fail(key + ": muitos portões em " + p.state.map);
}

/** Vai até o destino pisando nos interruptores das setas giratórias e usando os teleportes (Mossdeep e a Trick House): busca pelos estados como o jogador faria. */
export async function spinTo(p: Player, key: string, limit = 20000): Promise<void> {
  const map = currentMap(p);
  type Spot = { player: Player["state"]["player"]; objects: Player["state"]["session"]["objects"]; via: string[] };
  const idOf = (objects: Spot["objects"]) => map.objects.map(({ id }) => (objects[id] ? objects[id].x + "," + objects[id].y : "")).join(";");
  for (let round = 0; round < 40; round++) {
    const areas = new Set<string>();
    const reached = new Set<string>();
    const queue: Spot[] = [{ player: p.state.player, objects: p.state.session.objects, via: [] }];
    const seen = new Set<string>();
    let plan: string[] | undefined;
    while (queue.length && seen.size < limit && !plan) {
      const spot = queue.shift()!;
      const at = (): Player["state"] => ({ ...p.state, player: { ...spot.player }, session: { ...p.state.session, objects: spot.objects } });
      const view = { world: p.world, state: at(), rivalName: p.rivalName, abilities: p.abilities };
      const routes = reachable(view).filter(usable);
      // dois lugares do mesmo pedaço alcançam as mesmas coisas: basta procurar a partir de um deles
      const area = routes.map((route) => route.destination.key).sort().join(" ") + idOf(spot.objects);
      if (areas.has(area)) continue;
      areas.add(area);
      for (const route of routes) reached.add(route.destination.key);
      for (const { destination, goal } of routes) {
        const via = [...spot.via, destination.key];
        if (destination.key === key) {
          plan = via;
          break;
        }
        const state = at();
        if (goal.arrival.kind === "script" && destination.key.startsWith("t:")) {
          const [x, y] = destination.key.slice(2).split(",").map(Number) as [number, number];
          state.player = { ...state.player, x, y };
          const color = p.world.scripts.scripts[goal.arrival.label]?.find(([command]) => command === "moverotatingtileobjects")?.[1];
          if (color === undefined) continue;
          rotateTiles(state, map, Number(color));
        } else if (goal.arrival.kind === "warp" && goal.arrival.map === map.id) {
          const warp = map.warps[goal.arrival.warp]!;
          state.player = { ...state.player, x: warp.x, y: warp.y };
        } else continue;
        const id = state.player.x + "," + state.player.y + idOf(state.session.objects);
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push({ player: state.player, objects: state.session.objects, via });
      }
    }
    if (process.env.SLIDEDEX_TRAIL) console.log("  setas em " + p.state.map + ": " + (plan?.join(" ") ?? "nada, só " + [...reached].join(" ")) + " (" + seen.size + " estados, " + areas.size + " pedaços)");
    assert.ok(plan, key + ": as setas não abrem caminho em " + p.state.map);
    for (const next of plan) {
      const route = reachable(p).filter(usable).find((entry) => entry.destination.key === next);
      if (!route) break;
      const walked = walk(p, route, noEncounters);
      await arrive(p, walked.arrival);
      await settle(p);
      await resolve(p);
      // um treinador parou o caminho: planeja de novo de onde ficou
      if (JSON.stringify(walked.arrival) !== JSON.stringify(route.goal.arrival)) break;
      if (next === key) return;
    }
  }
  assert.fail(key + ": muitas voltas em " + p.state.map);
}

/** Entra pela porta para o mapa vizinho (o nome do mapa, ou a chave de uma porta certa); se ela não está ao alcance, quebra as pedras e empurra as do Strength até estar. */
export async function through(p: Player, next: string): Promise<void> {
  const door = (key: string) => (next.startsWith("w:") ? key === next : key.startsWith("w:" + next + "#"));
  const open = () => reachable(p).some((route) => usable(route) && door(route.destination.key));
  for (let round = 0; round < 6 && !open(); round++) {
    if (await clearObstacles(p)) continue;
    if ((await pushBoulders(p, door)) || (!sceneObjects(p.world, p.state).some((object) => isSmashRock(object.gfx)) && (await pushBoulders(p, door, 200000)))) break;
    // atrás das pedras do Strength pode haver uma do Rock Smash: abre caminho até ela, quebra e procura de novo
    const rocks = new Set(sceneObjects(p.world, p.state).filter((object) => isSmashRock(object.gfx)).map((object) => "o:" + object.id));
    assert.ok((await pushBoulders(p, (key) => rocks.has(key))) || (await pushBoulders(p, (key) => rocks.has(key), 200000)), "sem passagem de " + p.state.map + " para " + next);
  }
  await goKey(p, door, next);
}

/** Um passo pelas setas da tela, como o jogador do Discord. */
export async function arrow(p: Player, facing: Facing): Promise<void> {
  const route = menuRoutes(p, () => true).find((entry) => entry.destination.key === "e:" + facing);
  assert.ok(route, "a seta " + facing + " não anda em " + p.state.map + " " + p.state.player.x + "," + p.state.player.y);
  const walked = walk(p, route, noEncounters);
  await arrive(p, walked.arrival);
  await settle(p);
  await resolve(p);
}

/** O gelo do Ginásio de Sootopolis: pisa em cada bloco uma vez só, até a escada de cada parte abrir, e vai até o destino. */
export async function crossIce(p: Player, key: string): Promise<void> {
  const map = currentMap(p);
  const ice = (x: number, y: number) => behaviorName(p.world, liveCell(map, p.state.session.tiles, x, y) ?? 0) === "MB_THIN_ICE";
  const moves: [Facing, number, number][] = [["up", 0, -1], ["left", -1, 0], ["right", 1, 0], ["down", 0, 1]];
  while (Array.from({ length: map.height }, (_, y) => Array.from({ length: map.width }, (_, x) => ice(x, y)).some(Boolean)).some(Boolean)) {
    const { x: column } = map.warps[0]!;
    if (p.state.player.x !== column) await goKey(p, (entry) => entry === "e:left" || entry === "e:right", "o meio do ginásio");
    while (!ice(p.state.player.x, p.state.player.y - 1)) await arrow(p, "up");
    const start = { x: p.state.player.x, y: p.state.player.y - 1 };
    const area = new Set<string>([start.x + "," + start.y]);
    const queue = [start];
    for (let at = queue.pop(); at; at = queue.pop()) for (const [, dx, dy] of moves) if (ice(at.x + dx, at.y + dy) && !area.has(at.x + dx + "," + (at.y + dy))) queue.push({ x: at.x + dx, y: at.y + dy }), area.add(at.x + dx + "," + (at.y + dy));
    const top = Math.min(...[...area].map((spot) => Number(spot.split(",")[1])));
    const seen = new Set<string>([start.x + "," + start.y]);
    const path: Facing[] = ["up"];
    const visit = (x: number, y: number): boolean => {
      if (seen.size === area.size) return x === start.x && y === top;
      if (x === start.x && y === top) return false;
      const next = moves
        .map(([facing, dx, dy]) => ({ facing, x: x + dx, y: y + dy }))
        .filter((spot) => area.has(spot.x + "," + spot.y) && !seen.has(spot.x + "," + spot.y))
        .map((spot) => ({ ...spot, ways: moves.filter(([, dx, dy]) => area.has(spot.x + dx + "," + (spot.y + dy)) && !seen.has(spot.x + dx + "," + (spot.y + dy))).length }))
        .sort((a, b) => a.ways - b.ways);
      for (const spot of next) {
        seen.add(spot.x + "," + spot.y);
        path.push(spot.facing);
        if (visit(spot.x, spot.y)) return true;
        path.pop();
        seen.delete(spot.x + "," + spot.y);
      }
      return false;
    };
    assert.ok(visit(start.x, start.y), "o gelo não tem caminho a partir de " + start.x + "," + start.y);
    for (const facing of path) await arrow(p, facing);
    assert.equal(p.state.map, map.id, "caiu pelo gelo");
    await arrow(p, "up");
  }
  await goKey(p, (entry) => entry === key, key);
}
