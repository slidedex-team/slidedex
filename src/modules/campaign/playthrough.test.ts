import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, destinations, finishCredits, finishHallOfFame, mapEntry, reachable, resumeScript, routeTo, runMapLoadScripts, search, settle, speakerOf, walk, type Route } from "./engine.js";
import { fieldActions, FIELD_MOVE_BADGES, useFieldAction } from "./field.js";
import { journeyMap, planJourney } from "./journey.js";
import { answerScript, currentMap, loadTiles, sceneObjects, scriptTrainer, trainerFlag, type PartyMember, type ScriptHost } from "./script.js";
import { newGame, type FieldAbilities, type FieldMove } from "./state.js";
import { cellAt, cellBehavior, cellCollision, cellElevation, isSurfable, liveCell, loadWorld, type World } from "./world.js";

/*
 * A jogada inteira no motor da campanha, sem Discord: do quarto em Pallet ao Hall of Fame e, nas Sevii, até a Sapphire.
 * Cada fase anda pelo menu do motor (reachable/walk/arrive) e confere o evento obrigatório; o teste falha onde um mapa
 * prender o jogador. É lento (minutos), então só roda com SLIDEDEX_SLOW=1:
 *   SLIDEDEX_SLOW=1 node --import tsx --test src/modules/campaign/playthrough.test.ts
 * SLIDEDEX_TRAIL=1 mostra cada passo; SLIDEDEX_SAVE=<pasta> guarda o jogador ao fim de cada fase e SLIDEDEX_FROM=<n>
 * recomeça da fase n com o que foi guardado.
 * Depois dela vem a cobertura, com o jogador do fim: mapa a mapa, cada item ball, item escondido, treinador (os de dupla
 * também) e NPC de presente é alcançado e o script dele roda num jogador à parte; as portas levam a mapas que existem
 * e de todo ponto dá para voltar. O que fica fora de propósito está em COVER_EXCLUDED_MAPS e COVER_GIFTS.
 */

/** Sem encontros selvagens: o dado sempre cai no valor mais alto. */
const noEncounters: Rng = { next32: () => 0xffffffff - 1 } as Rng;

const HM_MOVES: Record<string, FieldMove> = {
  ITEM_HM01: "cut",
  ITEM_HM02: "fly",
  ITEM_HM03: "surf",
  ITEM_HM04: "strength",
  ITEM_HM05: "flash",
  ITEM_HM06: "rock-smash",
  ITEM_HM07: "waterfall",
};

interface Player extends ScriptHost {
  bag: Map<string, number>;
  members: PartyMember[];
  caught: number;
  trail: string[];
  /** Portas da Card Key já abertas (mapa + script). */
  opened: Set<string>;
  readonly abilities: FieldAbilities;
}

function player(world: World): Player {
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
          const badge = FIELD_MOVE_BADGES[move as FieldMove];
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
function teachHMs(p: Player): void {
  const helper = p.members[1];
  if (!helper) return;
  for (const [item, move] of Object.entries(HM_MOVES)) {
    if (p.bag.has(item) && !helper.moves!.includes(move)) helper.moves = [...helper.moves!.filter((known) => known !== "tackle"), move];
  }
}

/** Resolve as pausas do script como um jogador que vence as batalhas e responde Sim. */
interface Answers {
  /** Na lista de opções, a que bate com isso (senão a primeira). */
  choice?: RegExp;
  yes?: boolean;
}

async function resolve(p: Player, answers: Answers = {}): Promise<void> {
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
        const index = answers.choice ? pause.options.findIndex((option) => answers.choice!.test(option)) : 0;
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

const usable = (route: Route) => !route.destination.soon;

/** Anda até um destino do mapa atual cuja chave bate e chega lá (resolvendo o que acontecer no caminho). */
async function goKey(p: Player, match: (key: string) => boolean, what: string, answers: Answers = {}): Promise<void> {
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
function mapDistances(world: World, target: string): Map<string, number> {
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

function exitMap(key: string): string | undefined {
  const match = /^(?:w|c):(MAP_[A-Z0-9_]+)/.exec(key);
  return match?.[1];
}

/** Árvores do Cut e pedras do Rock Smash ao alcance: fala com elas (o script pergunta se quer usar o golpe). */
async function clearObstacles(p: Player): Promise<boolean> {
  let cleared = false;
  for (let round = 0; round < 6; round++) {
    const obstacle = reachable(p)
      .filter(usable)
      .find((route) => {
        const id = /^o:(.+)$/.exec(route.destination.key)?.[1];
        const object = id && currentMap(p).objects.find((entry) => entry.id === id);
        return object && ((object.gfx === "OBJ_EVENT_GFX_CUT_TREE" && p.abilities.moves.cut) || (object.gfx === "OBJ_EVENT_GFX_ROCK_SMASH_ROCK" && p.abilities.moves["rock-smash"]));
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
async function step(p: Player, route: Route, why: string): Promise<void> {
  const here = p.state.map;
  const walked = walk(p, route, noEncounters);
  p.trail.push(here + " (" + why + ") -> " + route.destination.key + " [" + JSON.stringify(walked.arrival) + "]");
  if (process.env.SLIDEDEX_TRAIL) console.log("  " + p.trail.at(-1));
  await arrive(p, walked.arrival);
  await settle(p);
  await resolve(p);
  teachHMs(p);
}

const SWITCH = "FLAG_POKEMON_MANSION_SWITCH_STATE";
let silphDoors: string[] | undefined;
function silphDoorFlags(world: World): string[] {
  silphDoors ??= [...new Set(JSON.stringify(world.scripts.scripts).match(/FLAG_SILPH_\d+F_DOOR(?:_\d+)?\b/g) ?? [])];
  return silphDoors;
}

/**
 * Plano por portas: a partir do bloco onde o jogador está, o que dá para alcançar em cada mapa (o search do motor, com
 * os blocos do ON_LOAD dos outros mapas) e para onde leva cada porta e divisa. Devolve a primeira saída do caminho até o alvo.
 */
function warpPlan(p: Player, target: string | ((map: string, keys: string[]) => boolean), limit = 700): string | undefined {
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
        next = { map: arrival.map, x: warp.x, y: landed !== undefined && cellBehavior(landed) === world.behaviors.MB_WARP_DOOR ? warp.y + 1 : warp.y, on: node.on };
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
function approachOf(p: Player, target: string): string | undefined {
  const dist = mapDistances(p.world, target);
  return [...dist.entries()].filter(([id]) => journeyMap(p.world, p.state, p.abilities, id)).sort((x, y) => x[1] - y[1])[0]?.[0];
}

/** Viaja até o mapa só andando: o planJourney do motor até perto e, nos prédios e cavernas, a saída mais perto do alvo. */
async function travel(p: Player, target: string, tries = 150): Promise<void> {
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
    assert.ok(wander <= 30, "sem plano para " + target + " depois de " + wander + " saídas a esmo; caminho:\n" + p.trail.slice(-12).join("\n"));
    assert.ok(options.length, "preso em " + here + " (" + p.state.player.x + "," + p.state.player.y + ") indo para " + target + ": " + reachable(p).map((entry) => entry.destination.key).join(" "));
    await step(p, options[0]!.route, "saída para " + target);
  }
  assert.equal(p.state.map, target, "não chegou em " + target + "; caminho:\n" + p.trail.slice(-40).join("\n"));
}

/** Anda até um bloco de um mapa pela viagem do motor (planJourney com x e y). */
async function travelTo(p: Player, map: string, x: number, y: number, until?: () => boolean): Promise<void> {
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
async function route(p: Player, maps: string[]): Promise<void> {
  for (const map of maps) await travel(p, map);
}

/** Fala com uma pessoa (ou objeto) do mapa atual pelo id do objeto. */
const talk = (p: Player, object: string) => goKey(p, (key) => key === "o:" + object, object);

/** Chega onde a coisa (chave do menu) está ao alcance no mapa, passando por portas de outros mapas se for preciso. */
async function reach(p: Player, map: string, key: string): Promise<void> {
  for (let hop = 0; hop < 40; hop++) {
    if (p.state.map === map && reachable(p).some((entry) => entry.destination.key === key)) return;
    let first = warpPlan(p, (at, keys) => at === map && keys.includes(key));
    if (!first && (await clearObstacles(p))) first = warpPlan(p, (at, keys) => at === map && keys.includes(key));
    assert.ok(first, key + " não dá para alcançar em " + map + " a partir de " + p.state.map + " " + p.state.player.x + "," + p.state.player.y);
    await step(p, reachable(p).find((entry) => entry.destination.key === first)!, "portas até " + key);
  }
}

/** Fala com quem tem esse script no mapa atual (se não está ao alcance, vai pelas portas até onde está). */
async function talkTo(p: Player, script: string): Promise<void> {
  const object = currentMap(p).objects.find((entry) => entry.script === script);
  assert.ok(object, script + " não está em " + p.state.map);
  const near = () => reachable(p).some((entry) => entry.destination.key === "o:" + object.id);
  if (!near()) await clearObstacles(p);
  if (!near()) await reach(p, p.state.map, "o:" + object.id);
  await talk(p, object.id);
}

const has = (p: Player, flag: string) => p.state.flags.includes(flag);

/** Olha uma coisa do mapa (placa, lata, estátua) pelo script dela. */
async function check(p: Player, script: string, answers: Answers = {}): Promise<void> {
  const index = currentMap(p).bgs.findIndex((bg) => bg.script === script);
  assert.ok(index >= 0, script + " não está em " + p.state.map);
  await goKey(p, (key) => key === "b:" + index, script, answers);
}

/** O porto (da Seagallop) da ilha onde o jogador está. */
function harborOf(p: Player): string {
  const island = /^MAP_(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN)_ISLAND/.exec(p.state.map)?.[1];
  assert.ok(island, "fora das Sevii: " + p.state.map);
  return "MAP_" + island + "_ISLAND_HARBOR";
}

/** Vai ao porto e pega a Seagallop (o marinheiro pergunta o destino num multichoice). */
async function sail(p: Player, harbor: string, destination: RegExp): Promise<void> {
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
async function pushBoulders(p: Player, wanted?: (key: string) => boolean, limit = 4000): Promise<boolean> {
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
    while (queue.length && seen.size < limit && !plan) {
      const spot = queue.shift()!;
      const objects = { ...p.state.session.objects };
      for (const [id, at] of Object.entries(spot.stones)) objects[id] = { ...(objects[id] ?? { facing: "down" as const }), x: at.x, y: at.y };
      const state = { ...p.state, player: { ...p.state.player, x: spot.x, y: spot.y }, session: { ...p.state.session, objects } };
      const view = { world: p.world, state, rivalName: p.rivalName, abilities: p.abilities };
      const routes = reachable(view);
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

type Phase = [name: string, run: (p: Player) => Promise<void>];

const PHASES: Phase[] = [
  ["quarto até o laboratório", async (p) => {
    await travel(p, "MAP_PALLET_TOWN");
    await goKey(p, (key) => key === "c:MAP_ROUTE1", "Route 1");
    assert.equal(p.state.map, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB");
  }],
  ["inicial e a primeira batalha", async (p) => {
    await talk(p, "LOCALID_BULBASAUR_BALL");
    assert.equal(p.members[0]?.dex, 1);
    p.members[0]!.level = 70;
    // o Pokémon de apoio, que aprende os HMs
    await p.giveMon(19, 60);
    await travel(p, "MAP_PALLET_TOWN");
    assert.ok(has(p, "FLAG_BEAT_RIVAL_IN_OAKS_LAB") || Number(p.state.vars.VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB) >= 4, "a batalha do laboratório");
  }],
  ["Oak's Parcel e a Pokédex", async (p) => {
    await travel(p, "MAP_VIRIDIAN_CITY_MART");
    assert.ok(p.bag.has("ITEM_OAKS_PARCEL"), "Oak's Parcel");
    await travel(p, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB");
    await talk(p, "LOCALID_OAKS_LAB_PROF_OAK");
    assert.ok(has(p, "FLAG_SYS_POKEDEX_GET"), "Pokédex");
    p.caught = 12;
  }],
  ["Viridian Forest até a Boulder Badge", async (p) => {
    await travel(p, "MAP_PEWTER_CITY_GYM");
    await talkTo(p, "PewterCity_Gym_EventScript_Brock");
    assert.ok(has(p, "FLAG_BADGE01_GET"));
  }],
  ["Mt. Moon até a Cascade Badge", async (p) => {
    await travelTo(p, "MAP_MT_MOON_B2F", 14, 13);
    // o Miguel guarda os fósseis, que fecham a passagem para a saída de Mt. Moon até o jogador escolher um
    if (!has(p, "FLAG_TRAINER_SUPER_NERD_MIGUEL")) await talk(p, "LOCALID_MIGUEL");
    await talk(p, "LOCALID_DOME_FOSSIL");
    assert.ok(p.bag.has("ITEM_DOME_FOSSIL"), "Dome Fossil");
    await route(p, ["MAP_CERULEAN_CITY", "MAP_CERULEAN_CITY_GYM"]);
    await talkTo(p, "CeruleanCity_Gym_EventScript_Misty");
    assert.ok(has(p, "FLAG_BADGE02_GET"));
  }],
  ["Bill e o S.S. Ticket", async (p) => {
    await travel(p, "MAP_ROUTE25_SEA_COTTAGE");
    await talk(p, "LOCALID_BILL_CLEFAIRY");
    await goKey(p, (key) => key === "b:0", "computador do Bill");
    await talk(p, "LOCALID_BILL_HUMAN");
    assert.ok(p.bag.has("ITEM_SS_TICKET"), "S.S. Ticket");
  }],
  ["S.S. Anne e o HM01", async (p) => {
    await travel(p, "MAP_SSANNE_CAPTAINS_OFFICE");
    await talk(p, "LOCALID_SS_ANNE_CAPTAIN");
    assert.ok(p.bag.has("ITEM_HM01"), "HM01 do capitão");
    await travel(p, "MAP_VERMILION_CITY");
  }],
  ["Thunder Badge", async (p) => {
    await travel(p, "MAP_VERMILION_CITY_GYM");
    // as duas latas com interruptor (SetVermilionTrashCans): a primeira em VAR_TEMP_0 e a vizinha em VAR_TEMP_1
    assert.ok(Number(p.state.vars.VAR_TEMP_0) >= 1, "SetVermilionTrashCans sorteou a primeira lata");
    await check(p, "VermilionCity_Gym_EventScript_TrashCan" + p.state.vars.VAR_TEMP_0);
    await check(p, "VermilionCity_Gym_EventScript_TrashCan" + p.state.vars.VAR_TEMP_1);
    assert.ok(has(p, "FLAG_FOUND_BOTH_VERMILION_GYM_SWITCHES"), "as travas abriram");
    await talkTo(p, "VermilionCity_Gym_EventScript_LtSurge");
    assert.ok(has(p, "FLAG_BADGE03_GET"));
  }],
  ["Bike Voucher e a Bicycle", async (p) => {
    await travel(p, "MAP_VERMILION_CITY_POKEMON_FAN_CLUB");
    await talkTo(p, "VermilionCity_PokemonFanClub_EventScript_Chairman");
    assert.ok(p.bag.has("ITEM_BIKE_VOUCHER"), "Bike Voucher do presidente do fã-clube");
    await travel(p, "MAP_CERULEAN_CITY_BIKE_SHOP");
    await talkTo(p, "CeruleanCity_BikeShop_EventScript_Clerk");
    assert.ok(p.bag.has("ITEM_BICYCLE"), "Bicycle");
  }],
  ["HM05 com o ajudante do Oak na Route 2", async (p) => {
    await travel(p, "MAP_ROUTE2_EAST_BUILDING");
    await talkTo(p, "Route2_EastBuilding_EventScript_Aide");
    assert.ok(p.bag.has("ITEM_HM05"), "HM05");
  }],
  ["Rock Tunnel até Lavender", async (p) => {
    await route(p, ["MAP_CERULEAN_CITY", "MAP_ROUTE9", "MAP_ROUTE10", "MAP_LAVENDER_TOWN"]);
  }],
  ["Celadon: Rainbow Badge e o Tea", async (p) => {
    await travel(p, "MAP_CELADON_CITY");
    await travel(p, "MAP_CELADON_CITY_GYM");
    await talkTo(p, "CeladonCity_Gym_EventScript_Erika");
    assert.ok(has(p, "FLAG_BADGE04_GET"));
    await travel(p, "MAP_CELADON_CITY_CONDOMINIUMS_1F");
    await talkTo(p, "CeladonCity_Condominiums_1F_EventScript_TeaWoman");
    assert.ok(p.bag.has("ITEM_TEA"), "Tea");
  }],
  ["Rocket Hideout: Lift Key, Giovanni e a Silph Scope", async (p) => {
    await travel(p, "MAP_CELADON_CITY_GAME_CORNER");
    await talk(p, "LOCALID_GAME_CORNER_GRUNT");
    await check(p, "CeladonCity_GameCorner_EventScript_Poster");
    await travel(p, "MAP_ROCKET_HIDEOUT_B4F");
    await talkTo(p, "RocketHideout_B4F_EventScript_Grunt1");
    await talk(p, "LOCALID_LIFT_KEY");
    assert.ok(p.bag.has("ITEM_LIFT_KEY"), "Lift Key");
    await travel(p, "MAP_ROCKET_HIDEOUT_ELEVATOR");
    await check(p, "RocketHideout_Elevator_EventScript_FloorSelect", { choice: /B4F/ });
    await travel(p, "MAP_ROCKET_HIDEOUT_B4F");
    // os dois da porta: vencidos, a barreira some
    for (const grunt of ["RocketHideout_B4F_EventScript_Grunt2", "RocketHideout_B4F_EventScript_Grunt3"]) {
      const object = currentMap(p).objects.find((entry) => entry.script === grunt)!;
      if (!has(p, "FLAG_TRAINER_TEAM_ROCKET_GRUNT_" + (grunt.endsWith("2") ? 16 : 17))) await talk(p, object.id);
    }
    await talk(p, "LOCALID_HIDEOUT_GIOVANNI");
    await talk(p, "LOCALID_SILPH_SCOPE");
    assert.ok(p.bag.has("ITEM_SILPH_SCOPE"), "Silph Scope");
    await travel(p, "MAP_ROCKET_HIDEOUT_ELEVATOR");
    await check(p, "RocketHideout_Elevator_EventScript_FloorSelect", { choice: /B1F/ });
    await travel(p, "MAP_CELADON_CITY");
  }],
  ["Pokémon Tower, Mr. Fuji e a Poké Flute", async (p) => {
    await travel(p, "MAP_POKEMON_TOWER_7F");
    for (const grunt of ["LOCALID_POKEMON_TOWER_GRUNT1", "LOCALID_POKEMON_TOWER_GRUNT2", "LOCALID_POKEMON_TOWER_GRUNT3"]) {
      if (p.state.map === "MAP_POKEMON_TOWER_7F" && reachable(p).some((entry) => entry.destination.key === "o:" + grunt)) await talk(p, grunt);
    }
    await talkTo(p, "PokemonTower_7F_EventScript_MrFuji");
    assert.equal(p.state.map, "MAP_LAVENDER_TOWN_VOLUNTEER_POKEMON_HOUSE", "o Mr. Fuji leva o jogador para a casa dele");
    await talkTo(p, "LavenderTown_VolunteerPokemonHouse_EventScript_MrFuji");
    assert.ok(p.bag.has("ITEM_POKE_FLUTE"), "Poké Flute");
  }],
  ["Snorlax da Route 12", async (p) => {
    await travelTo(p, "MAP_ROUTE12", 14, 68);
    await talkTo(p, "Route12_EventScript_Snorlax");
    assert.ok(has(p, "FLAG_HIDE_ROUTE_12_SNORLAX"), "o Snorlax acordou");
  }],
  ["HM02 na casa da Route 16", async (p) => {
    await travel(p, "MAP_ROUTE16");
    if (process.env.SLIDEDEX_TRAIL) console.log("R16", JSON.stringify(p.state.player), JSON.stringify(p.abilities), reachable(p).map((entry) => entry.destination.key).join(" "));
    await travel(p, "MAP_ROUTE16_HOUSE");
    await talkTo(p, "Route16_House_EventScript_Woman");
    assert.ok(p.bag.has("ITEM_HM02"), "HM02");
  }],
  ["Fuchsia: Soul Badge", async (p) => {
    await travel(p, "MAP_FUCHSIA_CITY_GYM");
    await talkTo(p, "FuchsiaCity_Gym_EventScript_Koga");
    assert.ok(has(p, "FLAG_BADGE05_GET"));
  }],
  ["Safari Zone: Gold Teeth e HM03", async (p) => {
    // o alto do lado oeste (os Gold Teeth e a Secret House) só pela entrada da esquerda, vinda do norte
    await travel(p, "MAP_SAFARI_ZONE_NORTH");
    await goKey(p, (key) => /^w:MAP_SAFARI_ZONE_WEST#[012]$/.test(key), "entrada de cima do oeste");
    await talkTo(p, "SafariZone_West_EventScript_ItemGoldTeeth");
    assert.ok(p.bag.has("ITEM_GOLD_TEETH"), "Gold Teeth");
    await travel(p, "MAP_SAFARI_ZONE_SECRET_HOUSE");
    await talkTo(p, "SafariZone_SecretHouse_EventScript_Attendant");
    assert.ok(p.bag.has("ITEM_HM03"), "HM03");
    if (process.env.SLIDEDEX_TRAIL) console.log("  passos do Safari: " + p.state.vars.SLIDEDEX_SAFARI_STEPS);
  }],
  ["Warden e o HM04", async (p) => {
    await travel(p, "MAP_FUCHSIA_CITY_WARDENS_HOUSE");
    await talkTo(p, "FuchsiaCity_WardensHouse_EventScript_Warden");
    assert.ok(p.bag.has("ITEM_HM04"), "HM04");
    assert.ok(!p.bag.get("ITEM_GOLD_TEETH"), "o Warden fica com os Gold Teeth");
  }],
  ["Saffron: o Tea abre a portaria", async (p) => {
    await travel(p, "MAP_SAFFRON_CITY");
    assert.ok(!p.bag.get("ITEM_TEA"), "o guarda ficou com o Tea");
  }],
  ["Silph Co.: Card Key, rival, Giovanni", async (p) => {
    await travel(p, "MAP_SILPH_CO_5F");
    await talkTo(p, "SilphCo_5F_EventScript_ItemCardKey");
    assert.ok(p.bag.has("ITEM_CARD_KEY"), "Card Key");
    await travel(p, "MAP_SILPH_CO_7F");
    // as escadas do 10F dão num corredor fechado do 11F; a sala do presidente é pelo teleporte do 7F (5,8)
    const grunt = p.world.maps.MAP_SILPH_CO_11F!.objects.find((entry) => entry.script === "SilphCo_11F_EventScript_Grunt2")!;
    await reach(p, "MAP_SILPH_CO_11F", "o:" + grunt.id);
    await talk(p, grunt.id);
    await clearObstacles(p);
    assert.ok(has(p, "FLAG_SILPH_11F_DOOR"), "porta do 11F aberta com a Card Key");
    await travelTo(p, "MAP_SILPH_CO_11F", 5, 14);
    assert.ok(has(p, "FLAG_HIDE_SILPH_ROCKETS") || has(p, "FLAG_DEFEATED_SILPH_GIOVANNI") || p.state.vars.VAR_MAP_SCENE_SILPH_CO_11F, "Giovanni na Silph");
    await talkTo(p, "SilphCo_11F_EventScript_President");
    assert.ok(p.bag.has("ITEM_MASTER_BALL"), "Master Ball do presidente");
  }],
  ["Saffron: Marsh Badge", async (p) => {
    await travel(p, "MAP_SAFFRON_CITY_GYM");
    await talkTo(p, "SaffronCity_Gym_EventScript_Sabrina");
    assert.ok(has(p, "FLAG_BADGE06_GET"));
  }],
  ["Pokémon Mansion: Secret Key", async (p) => {
    await travel(p, "MAP_POKEMON_MANSION_B1F");
    await talkTo(p, "PokemonMansion_B1F_EventScript_ItemSecretKey");
    assert.ok(p.bag.has("ITEM_SECRET_KEY"), "Secret Key");
  }],
  ["Cinnabar: Volcano Badge", async (p) => {
    await travel(p, "MAP_CINNABAR_ISLAND_GYM");
    // as portas do quiz: a resposta certa abre; a errada chama o treinador da porta (e depois dá para responder de novo)
    for (let quiz = 1; quiz <= 6; quiz++) {
      for (let attempt = 0; attempt < 3 && !has(p, "FLAG_CINNABAR_GYM_QUIZ_" + quiz); attempt++) await check(p, "CinnabarIsland_Gym_EventScript_Quiz" + quiz + "Left");
      assert.ok(has(p, "FLAG_CINNABAR_GYM_QUIZ_" + quiz), "porta " + quiz + " do quiz aberta");
    }
    await talkTo(p, "CinnabarIsland_Gym_EventScript_Blaine");
    assert.ok(has(p, "FLAG_BADGE07_GET"));
  }],
  ["Bill leva à One Island: Celio e o Tri-Pass", async (p) => {
    // saindo do ginásio, o Bill espera em Cinnabar e leva o jogador de barco (CinnabarIsland_EventScript_BillScene)
    await goKey(p, (key) => key.startsWith("w:MAP_CINNABAR_ISLAND#"), "saída do ginásio");
    await settle(p);
    assert.equal(p.state.map, "MAP_ONE_ISLAND_POKEMON_CENTER_1F");
    assert.ok(p.bag.has("ITEM_TRI_PASS"), "Tri-Pass do Celio");
  }],
  ["Two Island: o pai da Lostelle pede ajuda", async (p) => {
    await sail(p, "MAP_ONE_ISLAND_HARBOR", /Two/);
    await travel(p, "MAP_TWO_ISLAND_JOYFUL_GAME_CORNER");
    await settle(p);
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_THREE_ISLAND), 2, "os motoqueiros chegaram na Three Island");
  }],
  ["Three Island: os motoqueiros", async (p) => {
    await sail(p, "MAP_TWO_ISLAND_HARBOR", /Three/);
    // os motoqueiros fecham a rua: a conversa do chefe (y 27) e a briga (y 26) são gatilhos no chão
    await travelTo(p, "MAP_THREE_ISLAND", 9, 28);
    await travelTo(p, "MAP_THREE_ISLAND", 9, 27);
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_THREE_ISLAND), 3, "o chefe dos motoqueiros apareceu");
    await travelTo(p, "MAP_THREE_ISLAND", 9, 26);
    assert.ok(Number(p.state.vars.VAR_MAP_SCENE_THREE_ISLAND) >= 4, "os motoqueiros foram embora");
  }],
  ["Berry Forest: a Lostelle e o Meteorite", async (p) => {
    await travel(p, "MAP_THREE_ISLAND_BERRY_FOREST");
    await talkTo(p, "ThreeIsland_BerryForest_EventScript_Lostelle");
    await settle(p);
    assert.equal(p.state.map, "MAP_TWO_ISLAND_JOYFUL_GAME_CORNER", "a Lostelle leva o jogador de volta");
    await talkTo(p, "TwoIsland_JoyfulGameCorner_EventScript_LostellesDaddy");
    assert.ok(!p.bag.get("ITEM_METEORITE"), "o pai fica com o Meteorite");
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F), 2);
  }],
  ["One Island: o Bill volta para Cinnabar", async (p) => {
    await sail(p, harborOf(p), /One/);
    await travel(p, "MAP_ONE_ISLAND_POKEMON_CENTER_1F");
    await settle(p);
    if (p.state.map !== "MAP_CINNABAR_ISLAND") await talkTo(p, "OneIsland_PokemonCenter_1F_EventScript_Bill");
    await settle(p);
    assert.equal(p.state.map, "MAP_CINNABAR_ISLAND");
    assert.ok(Number(p.state.vars.VAR_MAP_SCENE_CINNABAR_ISLAND) >= 4, "a Seagallop já vai para Vermilion");
  }],
  ["Viridian: Earth Badge", async (p) => {
    await travel(p, "MAP_VIRIDIAN_CITY_GYM");
    await talkTo(p, "ViridianCity_Gym_EventScript_Giovanni");
    assert.ok(has(p, "FLAG_BADGE08_GET"));
  }],
  ["Route 22: o rival antes da Liga", async (p) => {
    await travelTo(p, "MAP_ROUTE22", 34, 5);
    await travelTo(p, "MAP_ROUTE22", 33, 5);
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_ROUTE22), 4, "a batalha do rival na Route 22");
  }],
  ["Route 23 e Victory Road", async (p) => {
    // os botões da Victory Road: 1F, 2F (a pedra de perto) e, no 3F, a pedra que cai pelo buraco até o outro botão do 2F
    await travel(p, "MAP_VICTORY_ROAD_1F");
    assert.ok(await pushBoulders(p), "pedra no botão do 1F");
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_VICTORY_ROAD_1F), 100);
    await travel(p, "MAP_VICTORY_ROAD_2F");
    assert.ok(await pushBoulders(p), "pedra no botão do 2F");
    await travel(p, "MAP_VICTORY_ROAD_3F");
    assert.ok(await pushBoulders(p), "pedra no botão do 3F");
    assert.ok(await pushBoulders(p), "pedra pelo buraco do 3F");
    assert.ok(!has(p, "FLAG_HIDE_VICTORY_ROAD_2F_BOULDER"), "a pedra caiu no 2F");
    await travel(p, "MAP_VICTORY_ROAD_2F");
    assert.ok(await pushBoulders(p), "a pedra que caiu no outro botão do 2F");
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_VICTORY_ROAD_2F_BOULDER2), 100);
    await travel(p, "MAP_INDIGO_PLATEAU_EXTERIOR");
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_ROUTE23), 8, "os oito guardas das insígnias");
  }],
  ["Elite Four e Hall of Fame", async (p) => {
    for (const [room, script] of [
      ["MAP_POKEMON_LEAGUE_LORELEIS_ROOM", "PokemonLeague_LoreleisRoom_EventScript_Lorelei"],
      ["MAP_POKEMON_LEAGUE_BRUNOS_ROOM", "PokemonLeague_BrunosRoom_EventScript_Bruno"],
      ["MAP_POKEMON_LEAGUE_AGATHAS_ROOM", "PokemonLeague_AgathasRoom_EventScript_Agatha"],
      ["MAP_POKEMON_LEAGUE_LANCES_ROOM", "PokemonLeague_LancesRoom_EventScript_Lance"],
    ] as const) {
      await travel(p, room);
      await talkTo(p, script);
    }
    // na sala do campeão, o rival desafia ao entrar; depois o Oak leva ao Hall of Fame e vêm os créditos
    await goKey(p, (key) => key === "w:MAP_POKEMON_LEAGUE_CHAMPIONS_ROOM#0", "porta do campeão");
    await settle(p);
    assert.ok(has(p, "FLAG_SYS_GAME_CLEAR"), "Hall of Fame");
  }],
  ["National Dex do Oak", async (p) => {
    // a avaliação do Oak na saída de casa (hall_of_fame.inc:11) já passou com poucos capturados; com 60, ele dá no laboratório
    p.caught = Math.max(p.caught, 60);
    await travel(p, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB");
    await talkTo(p, "PalletTown_ProfessorOaksLab_EventScript_ProfOak");
    await settle(p);
    assert.ok(has(p, "FLAG_SYS_NATIONAL_DEX"), "National Dex");
  }],
  ["Celio pede o Ruby", async (p) => {
    await sail(p, "MAP_VERMILION_CITY", /One/);
    await travel(p, "MAP_ONE_ISLAND_POKEMON_CENTER_1F");
    await talkTo(p, "OneIsland_PokemonCenter_1F_EventScript_Celio");
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F), 4);
  }],
  ["HM06 na Ember Spa", async (p) => {
    await travel(p, "MAP_ONE_ISLAND_KINDLE_ROAD_EMBER_SPA");
    await talkTo(p, "OneIsland_KindleRoad_EmberSpa_EventScript_RockSmashMan");
    assert.ok(p.bag.has("ITEM_HM06"), "HM06");
    teachHMs(p);
  }],
  ["Mt. Ember: os Rockets e o Ruby", async (p) => {
    await travel(p, "MAP_MT_EMBER_EXTERIOR");
    for (const script of ["MtEmber_Exterior_EventScript_Grunt1", "MtEmber_Exterior_EventScript_Grunt2"]) await talkTo(p, script);
    assert.ok(has(p, "FLAG_HIDE_MT_EMBER_EXTERIOR_ROCKETS"), "os Rockets saem da entrada");
    // o Ruby Path: pedras do Rock Smash e do Strength fecham a descida no B2F e no B3F
    await travel(p, "MAP_MT_EMBER_RUBY_PATH_B2F");
    await clearObstacles(p);
    assert.ok(await pushBoulders(p, (key) => key === "w:MAP_MT_EMBER_RUBY_PATH_B3F#0"), "descida do B2F");
    await goKey(p, (key) => key === "w:MAP_MT_EMBER_RUBY_PATH_B3F#0", "descida do B2F");
    await clearObstacles(p);
    assert.ok(await pushBoulders(p, (key) => key === "w:MAP_MT_EMBER_RUBY_PATH_B4F#1"), "descida do B3F");
    await travel(p, "MAP_MT_EMBER_RUBY_PATH_B5F");
    await talkTo(p, "MtEmber_RubyPath_B5F_EventScript_Ruby");
    assert.ok(p.bag.has("ITEM_RUBY"), "Ruby");
    // de volta: as pedras do B3F voltam para o lugar ao sair do mapa; do lado de baixo também dá para abrir a subida
    await travel(p, "MAP_MT_EMBER_RUBY_PATH_B3F");
    await clearObstacles(p);
    assert.ok(await pushBoulders(p, (key) => key === "w:MAP_MT_EMBER_RUBY_PATH_B1F_STAIRS#0" || key === "w:MAP_MT_EMBER_RUBY_PATH_B2F#1"), "subida do B3F");
  }],
  ["Celio: o Rainbow Pass", async (p) => {
    await travel(p, "MAP_ONE_ISLAND_POKEMON_CENTER_1F");
    await talkTo(p, "OneIsland_PokemonCenter_1F_EventScript_Celio");
    assert.ok(p.bag.has("ITEM_RAINBOW_PASS"), "Rainbow Pass");
    assert.ok(!p.bag.get("ITEM_RUBY") && !p.bag.get("ITEM_TRI_PASS"), "o Celio fica com o Ruby e o Tri-Pass");
  }],
  ["Four Island: HM07 e a Lorelei na Icefall Cave", async (p) => {
    await sail(p, harborOf(p), /Four/);
    // o HM07 fica num canto do 1F que só se alcança pelo gelo do B1F. O gelo fino racha ao pisar e vira buraco na volta:
    // (8,3) leva ao alto do B1F, a escada (12,3) ao lado direito do 1F, e (16,9) ao gelo do B1F que desliza até a escada do HM07
    const fall = async (x: number, y: number, back: number) => {
      await travelTo(p, "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F", x, y);
      await travelTo(p, "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F", back, y);
      await travelTo(p, "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F", x, y, () => p.state.map !== "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F");
      assert.deepEqual([p.state.map, p.state.player.x, p.state.player.y], ["MAP_FOUR_ISLAND_ICEFALL_CAVE_B1F", x, y], "caiu pelo gelo rachado");
    };
    await fall(8, 3, 7);
    await fall(16, 9, 17);
    const hm07 = p.world.maps.MAP_FOUR_ISLAND_ICEFALL_CAVE_1F!.objects.find((entry) => entry.script === "FourIsland_IcefallCave_1F_EventScript_ItemHM07")!;
    await reach(p, "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F", "o:" + hm07.id);
    await talk(p, hm07.id);
    assert.ok(p.bag.has("ITEM_HM07"), "HM07");
    teachHMs(p);
    await travelTo(p, "MAP_FOUR_ISLAND_ICEFALL_CAVE_BACK", 12, 18);
    assert.equal(Number(p.state.vars.VAR_MAP_SCENE_ICEFALL_CAVE_BACK), 1, "a Lorelei e os Rockets");
    assert.ok(has(p, "FLAG_HIDE_RUIN_VALLEY_SCIENTIST"), "o cientista sai da frente do Dotted Hole");
  }],
  ["Six Island: o Dotted Hole e a Sapphire", async (p) => {
    await travel(p, "MAP_FOUR_ISLAND");
    await sail(p, "MAP_FOUR_ISLAND_HARBOR", /Six|Mais/);
    await travel(p, "MAP_SIX_ISLAND_RUIN_VALLEY");
    // CutMoveRuinValleyCheck (field_specials.c:2296): o Cut na frente da porta com braile
    await check(p, "SixIsland_RuinValley_EventScript_DottedHoleDoor", { yes: false });
    const cut = await useFieldAction(p, "f:cut", noEncounters);
    assert.equal(cut.notice, undefined, "Cut na porta do Dotted Hole");
    await settle(p);
    assert.ok(has(p, "FLAG_USED_CUT_ON_RUIN_VALLEY_BRAILLE"), "a porta do Dotted Hole abriu");
    await travel(p, "MAP_SIX_ISLAND_DOTTED_HOLE_SAPPHIRE_ROOM");
    await talkTo(p, "SixIsland_DottedHole_SapphireRoom_EventScript_Sapphire");
    assert.ok(has(p, "FLAG_LEARNED_YES_NAH_CHANSEY"), "o Gideon leva a Sapphire e fala a senha");
  }],
  ["Five Island: Rocket Warehouse e a Sapphire", async (p) => {
    await travel(p, "MAP_SIX_ISLAND");
    await sail(p, "MAP_SIX_ISLAND_HARBOR", /Five|Mais/);
    await travel(p, "MAP_FIVE_ISLAND_MEADOW");
    await check(p, "FiveIsland_Meadow_EventScript_WarehouseDoor");
    assert.ok(has(p, "FLAG_UNLOCKED_ROCKET_WAREHOUSE"), "a senha abre o depósito");
    await travel(p, "MAP_FIVE_ISLAND_ROCKET_WAREHOUSE");
    await talkTo(p, "FiveIsland_RocketWarehouse_EventScript_Gideon");
    assert.ok(has(p, "FLAG_RECOVERED_SAPPHIRE") && p.bag.has("ITEM_SAPPHIRE"), "Sapphire");
  }],
  ["One Island: a Sapphire para o Celio", async (p) => {
    await travel(p, "MAP_FIVE_ISLAND");
    await sail(p, "MAP_FIVE_ISLAND_HARBOR", /One|Mais/);
    await travel(p, "MAP_ONE_ISLAND_POKEMON_CENTER_1F");
    await talkTo(p, "OneIsland_PokemonCenter_1F_EventScript_Celio");
    assert.ok(!p.bag.get("ITEM_SAPPHIRE"), "o Celio fica com a Sapphire");
    assert.ok(has(p, "FLAG_SYS_CAN_LINK_WITH_RS"), "a rede com Hoenn");
  }],
  ["Depois da história: o Giovanni sai do ginásio e o Snorlax da Route 16", async (p) => {
    await sail(p, harborOf(p), /Vermilion/);
    // falando de novo depois do TM26, o Giovanni some (ViridianCity_Gym/scripts.inc:11) e libera o Macho Brace escondido
    await travel(p, "MAP_VIRIDIAN_CITY_GYM");
    await talkTo(p, "ViridianCity_Gym_EventScript_Giovanni");
    assert.ok(has(p, "FLAG_HIDE_VIRIDIAN_GIOVANNI"), "o Giovanni saiu");
    // o Leftovers fica embaixo do Snorlax (Route16/map.json)
    await travel(p, "MAP_ROUTE16");
    await talkTo(p, "Route16_EventScript_Snorlax");
    assert.ok(has(p, "FLAG_HIDE_ROUTE_16_SNORLAX"), "o Snorlax acordou");
  }],
];

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cobertura: com o jogador no fim da história, o que cada mapa tem ao alcance                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Os portos da Seagallop (seagallop.c): onde o jogador desembarca. Navel Rock e Birth Island ficam de fora (tickets de evento). */
const FERRY_LANDINGS = [
  { map: "MAP_VERMILION_CITY", x: 23, y: 32 },
  { map: "MAP_ONE_ISLAND_HARBOR", x: 8, y: 5 },
  { map: "MAP_TWO_ISLAND_HARBOR", x: 8, y: 5 },
  { map: "MAP_THREE_ISLAND_HARBOR", x: 8, y: 5 },
  { map: "MAP_FOUR_ISLAND_HARBOR", x: 8, y: 5 },
  { map: "MAP_FIVE_ISLAND_HARBOR", x: 8, y: 5 },
  { map: "MAP_SIX_ISLAND_HARBOR", x: 8, y: 5 },
  { map: "MAP_SEVEN_ISLAND_HARBOR", x: 8, y: 5 },
];

interface CoverSpot {
  map: string;
  x: number;
  y: number;
  /** A chave secreta da Pokémon Mansion ligada. */
  on: boolean;
}

interface CoverageMap {
  /** Tudo o que apareceu no menu (reachable) em algum ponto do mapa. */
  keys: Map<string, Set<string>>;
  /** Os blocos onde o jogador consegue ficar, por mapa. */
  tiles: Map<string, Set<string>>;
  /** O que só aparece tirando as pedras do Strength do caminho (falta conferir empurrando de verdade). */
  pushed: Map<string, Set<string>>;
  pushedTiles: Map<string, Set<string>>;
  spots: Map<string, CoverSpot>;
  /** Para onde cada ponto leva (portas, divisas, barco, elevador, estátua, buraco e o próprio mapa). */
  edges: Map<string, Set<string>>;
  start: string;
  /** Um ponto de onde se chega a cada coisa do menu ("mapa chave"), sem e com as pedras do Strength fora. */
  where: Map<string, CoverSpot>;
  pushedWhere: Map<string, CoverSpot>;
  /** Os blocos que se alcança andando de cada ponto. */
  regions: Map<string, Set<string>>;
}

const coverKey = (spot: CoverSpot) => spot.map + ":" + spot.x + "," + spot.y + (spot.on ? "+" : "");

/** Na Liga, as portas entre as salas abrem depois de vencer quem está nela (PokemonLeague_*Room_OnLoad). */
const LEAGUE_FLAGS = ["FLAG_DEFEATED_LORELEI", "FLAG_DEFEATED_BRUNO", "FLAG_DEFEATED_AGATHA", "FLAG_DEFEATED_LANCE"];

/** Chegadas que um script do mapa leva adiante sozinho (ON_FRAME), antes de o jogador poder andar. */
function scriptedArrival(p: Player, spot: CoverSpot): CoverSpot {
  const at = spot.map + ":" + spot.x + "," + spot.y;
  // PokemonLeague_EventScript_EnterRoom (pokemon_league.inc:10): cinco passos para cima e a entrada fecha atrás
  if (/^MAP_POKEMON_LEAGUE_(LORELEIS|BRUNOS|AGATHAS)_ROOM:6,12$/.test(at)) return { ...spot, y: 7 };
  // PokemonLeague_LancesRoom_Movement_WalkThroughCorridor (PokemonLeague_LancesRoom/scripts.inc:62)
  if (at === "MAP_POKEMON_LEAGUE_LANCES_ROOM:23,13") return { ...spot, x: 9, y: 18 };
  // PokemonLeague_ChampionsRoom_Movement_PlayerEnter (PokemonLeague_ChampionsRoom/scripts.inc:147)
  if (at === "MAP_POKEMON_LEAGUE_CHAMPIONS_ROOM:6,19") return { ...spot, y: 9 };
  // SeafoamIslands_B3F_EventScript_EnterByFalling (SeafoamIslands_B3F/scripts.inc:27): sem as duas pedras no B3F, a
  // correnteza leva quem cai do B2F até o B4F
  if (/^MAP_SEAFOAM_ISLANDS_B3F:2[34],9$/.test(at) && !p.state.flags.includes("FLAG_STOPPED_SEAFOAM_B3F_CURRENT")) return { map: "MAP_SEAFOAM_ISLANDS_B4F", x: 27, y: 21, on: spot.on };
  return spot;
}

/** O estado do jogo com o jogador num ponto: o do fim da história, com as árvores e pedras quebradas, as portas da Silph
 * destrancadas, os botões da Victory Road apertados, as portas da Liga abertas, as item balls à vista e os itens
 * escondidos revelados. Com `boulders`, as pedras do Strength saem do mapa. */
async function coverState(p: Player, spot: CoverSpot, extraFlags: string[], hiddenFlags: Set<string>, boulders = false): Promise<ScriptHost["state"]> {
  const { world } = p;
  const map = world.maps[spot.map]!;
  const cell = cellAt(map, spot.x, spot.y);
  const elevation = cell === undefined ? 3 : cellElevation(cell);
  const temps = (name: string) => /^(VAR|FLAG)_TEMP_/.test(name);
  const field = map.objects.filter((object) => (object.gfx === "OBJ_EVENT_GFX_CUT_TREE" && p.abilities.moves.cut) || (object.gfx === "OBJ_EVENT_GFX_ROCK_SMASH_ROCK" && p.abilities.moves["rock-smash"])).map((object) => object.flag).filter((flag): flag is string => Boolean(flag));
  const flags = [...p.state.flags.filter((flag) => !temps(flag) && flag !== SWITCH && !hiddenFlags.has(flag)), ...extraFlags, ...field, ...(spot.on ? [SWITCH] : [])];
  const vars = Object.fromEntries(Object.entries(p.state.vars).filter(([name]) => !temps(name)));
  for (const name of ["VAR_MAP_SCENE_VICTORY_ROAD_1F", "VAR_MAP_SCENE_VICTORY_ROAD_2F_BOULDER1", "VAR_MAP_SCENE_VICTORY_ROAD_2F_BOULDER2", "VAR_MAP_SCENE_VICTORY_ROAD_3F"]) vars[name] = 100;
  const revealed = map.bgs.flatMap((bg, index) => (bg.type === "hidden_item" ? [index] : []));
  const hidden = boulders ? map.objects.filter((object) => object.gfx === "OBJ_EVENT_GFX_PUSHABLE_BOULDER").map((object) => object.id) : [];
  const state: ScriptHost["state"] = {
    ...p.state,
    objectPerm: structuredClone(p.state.objectPerm),
    questLog: structuredClone(p.state.questLog),
    frames: [],
    map: spot.map,
    player: { x: spot.x, y: spot.y, facing: "down", elevation: elevation === 0 || elevation === 15 ? 3 : elevation },
    flags,
    vars,
    session: { objects: {}, hidden, shown: [], revealed },
  };
  // os scripts de entrada do mapa, como ao chegar (o túnel da Three Island cavado depois da National Dex, as correntezas
  // paradas das Seafoam Islands)
  await runMapLoadScripts({ ...p, state }, map);
  delete (state as { surfing?: boolean }).surfing;
  if (cell !== undefined && isSurfable(world, cell)) state.surfing = true;
  return state;
}

/** O que o jogador alcança andando a partir do ponto: os blocos e o que aparece no menu. */
async function coverLook(p: Player, spot: CoverSpot, extraFlags: string[], hiddenFlags: Set<string>, boulders = false) {
  const state = await coverState(p, spot, extraFlags, hiddenFlags, boulders);
  const view = { world: p.world, state, rivalName: p.rivalName, abilities: p.abilities } as Parameters<typeof reachable>[0];
  const found = search(view);
  const region = new Set([...found.nodes.values()].map((node) => node.x + "," + node.y));
  const routes = destinations(view)
    .map((destination) => routeTo(view, destination, found))
    .filter((route): route is Route => route !== null && !route.destination.soon);
  return { found, region, routes };
}

/** Os flags que a cobertura liga (portas da Silph e da Liga) e os que desliga (as item balls, para aparecerem todas). */
function coverFlags(world: World): { extraFlags: string[]; hiddenFlags: Set<string> } {
  return {
    extraFlags: [...silphDoorFlags(world), ...LEAGUE_FLAGS],
    hiddenFlags: new Set(Object.values(world.maps).flatMap((map) => map!.objects.filter((object) => object.gfx === "OBJ_EVENT_GFX_ITEM_BALL" && object.flag).map((object) => object.flag!))),
  };
}

/**
 * Uma item ball no caminho fecha a passagem até alguém pegá-la (a Moon Stone do Rocket Hideout B2F abre o labirinto
 * do TM12): pega cada uma que está ao alcance e olha de novo, até não mudar mais.
 */
async function coverPicking(p: Player, cover: CoverageMap, mapId: string): Promise<{ keys: Set<string>; tiles: Set<string> }> {
  const { extraFlags, hiddenFlags } = coverFlags(p.world);
  const balls = p.world.maps[mapId]!.objects.filter((object) => object.gfx === "OBJ_EVENT_GFX_ITEM_BALL" && object.flag);
  const spots = [...cover.spots.values()].filter((spot) => spot.map === mapId);
  const picked = new Set<string>();
  for (;;) {
    const keys = new Set<string>();
    const tiles = new Set<string>();
    for (const spot of spots) {
      const look = await coverLook(p, spot, [...extraFlags, ...picked], hiddenFlags);
      for (const tile of look.region) tiles.add(tile);
      for (const route of look.routes) keys.add(route.destination.key);
    }
    const more = balls.filter((ball) => !picked.has(ball.flag!) && (keys.has("o:" + ball.id) || besideTile(tiles, ball.x, ball.y)));
    if (!more.length) return { keys, tiles };
    for (const ball of more) picked.add(ball.flag!);
  }
}

/** Um jogador à parte, no estado da cobertura num ponto, que vai até a coisa do menu e resolve o que o script pedir. */
async function coverRun(p: Player, spot: CoverSpot, key: string, prepare: (q: Player) => void, boulders = false, away?: string): Promise<{ q: Player; error?: string }> {
  const { extraFlags, hiddenFlags } = coverFlags(p.world);
  const q = player(p.world);
  q.state = structuredClone(await coverState(p, spot, extraFlags, hiddenFlags));
  for (const [item, count] of p.bag) q.bag.set(item, count);
  // com vaga na equipe para o Pokémon de presente, que precisa do número de verdade da espécie
  q.members.push(...structuredClone(p.members.slice(0, 5)));
  q.caught = p.caught;
  q.speciesDex = (constant) => speciesDexes().get(constant);
  q.eggs = {
    compatibility: async () => 0,
    giveDaycareEgg: async () => {},
    async giveEgg(dex) {
      if (q.members.length >= 6) return false;
      q.members.push({ id: q.members.length + 1, dex, level: 5, moves: [], friendship: 120, egg: true });
      return true;
    },
    hatch: async () => undefined,
  };
  prepare(q);
  try {
    if (boulders) assert.ok(await pushBoulders(q, (found) => found === key), "as pedras do Strength não abrem caminho até " + key);
    await goKey(q, (found) => found === key, key);
    if (away) {
      // o que fica pronto depois de dar uma volta (o fóssil revivido ao passar pela entrada do laboratório)
      const back = q.state.map;
      const door = p.world.maps[away]!.warps.find((warp) => warp.dest === back)!;
      await mapEntry.enterMap(q, away, door.x, door.y + 1, "down");
      await settle(q);
      await goKey(q, (found) => found === "w:" + back + "#" + door.destWarp, "a volta para " + back);
      await goKey(q, (found) => found === key, key);
    }
    return { q };
  } catch (error) {
    return { q, error: (error as Error).message.split("\n")[0]!.slice(0, 300) };
  }
}

/** Os scripts que um script alcança (goto, call e os condicionais). */
function scriptTree(world: World, label: string): string[][] {
  const seen = new Set<string>();
  const ops: string[][] = [];
  const visit = (name: string) => {
    if (seen.has(name) || !world.scripts.scripts[name]) return;
    seen.add(name);
    for (const op of world.scripts.scripts[name]!) {
      ops.push(op as string[]);
      for (const arg of op.slice(1)) if (typeof arg === "string" && world.scripts.scripts[arg]) visit(arg);
    }
  };
  visit(label);
  return ops;
}

/** Os flags de "já ganhou": ligados pelo próprio script do presente e testados nele. */
function giftFlags(world: World, label: string): string[] {
  const ops = scriptTree(world, label);
  const tested = new Set(ops.filter(([op]) => /^(goto|call)_if_(un)?set$/.test(op!)).map((op) => op[1]!));
  return [...new Set(ops.filter(([op, flag]) => op === "setflag" && tested.has(flag!)).map((op) => op[1]!))];
}

const GIFT_OPS = new Set(["giveitem", "giveitem_msg", "givemon", "giveegg"]);

let dexes: Map<string, number> | undefined;
/** SPECIES_* para o número da Pokédex (data/generated/gen3/species.json), como o speciesDex do serviço. */
function speciesDexes(): Map<string, number> {
  dexes ??= new Map((JSON.parse(readFileSync(join(process.cwd(), "data/generated/gen3/species.json"), "utf8")) as { dex: number; name: string }[]).map((species) => ["SPECIES_" + species.name.toUpperCase().replace(/-/g, "_"), species.dex]));
  return dexes;
}

/**
 * NPCs de presente que pedem algo antes, ou que não são presente para conferir aqui.
 * - skip: o motivo de não rodar (loja, evento de fora, escolha do começo do jogo);
 * - prepare: o que o jogador faria antes; again: o presente sai na volta ao mapa.
 */
const COVER_GIFTS: Record<string, { skip?: string; story?: string; prepare?: (q: Player) => void; away?: string }> = {
  // os presentes do começo da história: só saem uma vez, e a jogada já ganhou (o flag ou o item comprova)
  PalletTown_ProfessorOaksLab_EventScript_BulbasaurBall: { story: "FLAG_SYS_POKEMON_GET" },
  PalletTown_ProfessorOaksLab_EventScript_SquirtleBall: { story: "FLAG_SYS_POKEMON_GET" },
  PalletTown_ProfessorOaksLab_EventScript_CharmanderBall: { story: "FLAG_SYS_POKEMON_GET" },
  PalletTown_ProfessorOaksLab_EventScript_ProfOak: { story: "FLAG_SYS_POKEDEX_GET" },
  PalletTown_RivalsHouse_EventScript_Daisy: { story: "ITEM_TOWN_MAP" },
  ViridianCity_EventScript_TutorialOldMan: { story: "ITEM_TEACHY_TV" },
  CeruleanCity_House4_EventScript_WonderNewsBerryMan: { skip: "Wonder News (Mystery Gift, evento de fora)" },
  CeruleanCity_House5_EventScript_BerryPowderMan: { skip: "troca pelo Berry Powder do Berry Crush (minijogo de link)" },
  CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkMons: { skip: "loja de fichas" },
  CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkTMs: { skip: "loja de fichas" },
  CeladonCity_GameCorner_PrizeRoom_EventScript_PrizeClerkItems: { skip: "loja de fichas" },
  SixIsland_WaterPath_House1_EventScript_Beauty: { skip: "o prêmio sai só com um Heracross maior que o recorde (CompareHeracrossSize)" },
  FiveIsland_MemorialPillar_EventScript_MemorialMan: { skip: "o TM42 sai do pilar com a Lemonade, não da conversa" },
  // GetLeadMonFriendship: 6 é a amizade no máximo
  FiveIsland_WaterLabyrinth_EventScript_EggGentleman: { prepare: (q) => (q.members[0]!.friendship = 255) },
  FiveIsland_ResortGorgeous_House_EventScript_Selphy: { prepare: (q) => (q.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON = q.members[0]!.dex) },
  // CinnabarIsland_PokemonLab_Entrance/scripts.inc:10: o fóssil fica pronto quando o jogador passa pela entrada
  CinnabarIsland_PokemonLab_ExperimentRoom_EventScript_FossilScientist: { prepare: (q) => q.bag.set("ITEM_HELIX_FOSSIL", 1), away: "MAP_CINNABAR_ISLAND_POKEMON_LAB_ENTRANCE" },
  Route24_EventScript_Rocket: { prepare: (q) => (q.state.vars.VAR_MAP_SCENE_ROUTE24 = 0) },
};

/** Busca em largura por todos os mapas a partir de onde o jogador está, como o warpPlan, mas sem alvo. */
async function coverWorld(p: Player): Promise<CoverageMap> {
  const { world } = p;
  const { extraFlags, hiddenFlags } = coverFlags(world);
  const start: CoverSpot = { map: p.state.map, x: p.state.player.x, y: p.state.player.y, on: p.state.flags.includes(SWITCH) };
  const result: CoverageMap = { keys: new Map(), tiles: new Map(), pushed: new Map(), pushedTiles: new Map(), spots: new Map([[coverKey(start), start]]), edges: new Map(), start: coverKey(start), where: new Map(), pushedWhere: new Map(), regions: new Map() };
  const into = new Map<string, { map: string; x: number; y: number }[]>();
  for (const map of Object.values(world.maps)) {
    for (const warp of map!.warps) {
      const list = into.get(warp.dest) ?? [];
      list.push({ map: map!.id, x: warp.x, y: warp.y });
      into.set(warp.dest, list);
    }
  }
  const landing = (mapId: string, x: number, y: number) => {
    const cell = cellAt(world.maps[mapId]!, x, y);
    return { x, y: cell !== undefined && cellBehavior(cell) === world.behaviors.MB_WARP_DOOR ? y + 1 : y };
  };
  const { regions } = result;
  const add = (bag: Map<string, Set<string>>, map: string, values: Iterable<string>) => {
    const set = bag.get(map) ?? new Set<string>();
    for (const value of values) set.add(value);
    bag.set(map, set);
  };
  const queue = [start];
  while (queue.length) {
    const spot = queue.shift()!;
    const here = coverKey(spot);
    const map = world.maps[spot.map]!;
    const out = result.edges.get(here) ?? new Set<string>();
    result.edges.set(here, out);
    // depois do campeão, o Oak leva ao Hall of Fame (PokemonLeague_ChampionsRoom/scripts.inc:93) e, passados os créditos,
    // o jogo volta para a frente da Liga (hall_of_fame.c:704)
    const after = spot.map === "MAP_POKEMON_LEAGUE_CHAMPIONS_ROOM" ? { map: "MAP_POKEMON_LEAGUE_HALL_OF_FAME", x: 5, y: 12 } : spot.map === "MAP_POKEMON_LEAGUE_HALL_OF_FAME" ? { map: "MAP_INDIGO_PLATEAU_EXTERIOR", x: 11, y: 6 } : undefined;
    const go = (arrived: CoverSpot) => {
      const next = scriptedArrival(p, arrived);
      const key = coverKey(next);
      out.add(key);
      if (result.spots.has(key)) return;
      result.spots.set(key, next);
      queue.push(next);
    };
    if (after) go({ ...after, on: spot.on });
    const strength = Boolean(p.abilities.moves.strength) && map.objects.some((object) => object.gfx === "OBJ_EVENT_GFX_PUSHABLE_BOULDER");
    for (const boulders of strength ? [false, true] : [false]) {
      const { found, region, routes } = await coverLook(p, spot, extraFlags, hiddenFlags, boulders);
      const where = boulders ? result.pushedWhere : result.where;
      for (const route of routes) if (!where.has(spot.map + " " + route.destination.key)) where.set(spot.map + " " + route.destination.key, spot);
      if (!boulders) {
        regions.set(here, region);
        add(result.tiles, spot.map, region);
        add(result.keys, spot.map, routes.map((route) => route.destination.key));
      } else {
        add(result.pushedTiles, spot.map, region);
        add(result.pushed, spot.map, routes.map((route) => route.destination.key));
      }
      // IcefallCaveIcePerStepCallback: o gelo fino racha e, na volta, vira buraco para o andar de baixo
      if (spot.map === "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F") {
        for (const tile of region) {
          const [x, y] = tile.split(",").map(Number) as [number, number];
          if (cellBehavior(cellAt(map, x, y) ?? 0) === world.behaviors.MB_THIN_ICE) go({ map: "MAP_FOUR_ISLAND_ICEFALL_CAVE_B1F", x, y, on: spot.on });
        }
      }
      for (const route of routes) {
        const arrival = route.goal.arrival;
        if (arrival.kind === "bg" && /^PokemonMansion_\w+_EventScript_Statue$/.test(map.bgs[arrival.index]?.script ?? "")) {
          const end = route.path.at(-1) ?? spot;
          go({ map: spot.map, x: end.x, y: end.y, on: !spot.on });
        } else if (arrival.kind === "warp" && arrival.map === "MAP_DYNAMIC") {
          // elevador e saídas que voltam para onde se veio: qualquer mapa com porta para este
          for (const from of into.get(spot.map) ?? []) {
            // os andares da Trainer Tower têm porta para o elevador num bloco de parede: o elevador só desce ao saguão
            const cell = cellAt(world.maps[from.map]!, from.x, from.y);
            if (cell !== undefined && cellCollision(cell) && cellBehavior(cell) !== world.behaviors.MB_WARP_DOOR) continue;
            go({ map: from.map, ...landing(from.map, from.x, from.y), on: spot.on });
          }
        } else if (arrival.kind === "warp") {
          const dest = world.maps[arrival.map];
          const warp = dest?.warps[Number(arrival.warp)];
          if (dest && warp) go({ map: arrival.map, ...landing(arrival.map, warp.x, warp.y), on: spot.on });
        } else if (arrival.kind === "connection") {
          // cada trecho da divisa ao alcance (a pé ou surfando) leva a um lugar do vizinho: o rio de Cerulean até a caverna
          // só se alcança surfando a partir da Route 24
          let last: { x: number; y: number; water: boolean } | undefined;
          for (const goal of route.destination.goals) {
            if (!found.dist.has(goal.x + "," + goal.y) || goal.arrival.kind !== "connection") continue;
            const cell = cellAt(world.maps[goal.arrival.map]!, goal.arrival.x, goal.arrival.y);
            const water = cell !== undefined && isSurfable(world, cell);
            const run = last && last.water === water && Math.abs(last.x - goal.arrival.x) + Math.abs(last.y - goal.arrival.y) === 1;
            last = { x: goal.arrival.x, y: goal.arrival.y, water };
            if (!run) go({ map: goal.arrival.map, x: goal.arrival.x, y: goal.arrival.y, on: spot.on });
          }
        }
        else if (arrival.kind === "talk") {
          const object = map.objects.find((entry) => entry.id === arrival.object);
          if (object && /_Harbor_EventScript_Sailor$|^VermilionCity_EventScript_FerrySailor$/.test(object.script)) for (const port of FERRY_LANDINGS) if (port.map !== spot.map) go({ ...port, on: spot.on });
        }
      }
    }
  }
  // dentro do mapa: de um ponto se chega a outro quando o bloco dele está na área que dá para andar
  const byMap = new Map<string, CoverSpot[]>();
  for (const spot of result.spots.values()) byMap.set(spot.map + (spot.on ? "+" : ""), [...(byMap.get(spot.map + (spot.on ? "+" : "")) ?? []), spot]);
  for (const list of byMap.values()) {
    for (const from of list) {
      const region = regions.get(coverKey(from));
      if (!region) continue;
      for (const to of list) if (to !== from && region.has(to.x + "," + to.y)) result.edges.get(coverKey(from))!.add(coverKey(to));
    }
  }
  return result;
}

/** Os pontos de onde não dá para voltar ao começo da busca andando (o mapa prende o jogador). */
function coverTraps(cover: CoverageMap): string[] {
  const back = new Map<string, string[]>();
  for (const [from, list] of cover.edges) for (const to of list) back.set(to, [...(back.get(to) ?? []), from]);
  const home = new Set([cover.start]);
  const queue = [cover.start];
  while (queue.length) for (const prev of back.get(queue.shift()!) ?? []) if (!home.has(prev)) (home.add(prev), queue.push(prev));
  return [...cover.spots.keys()].filter((key) => !home.has(key));
}

/** Dá para ficar do lado (ou em cima, se `under`) do bloco. */
function besideTile(tiles: Set<string> | undefined, x: number, y: number, under = false): boolean {
  if (!tiles) return false;
  if (under) return tiles.has(x + "," + y);
  return [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => tiles.has(x + dx! + "," + (y + dy!)));
}

let finalPlayer: Player | undefined;

/** SLIDEDEX_SAVE=pasta guarda o jogador ao fim de cada fase; SLIDEDEX_FROM=n recomeça da fase n com o que foi guardado. */
function saveCheckpoint(p: Player, phase: number): void {
  const dir = process.env.SLIDEDEX_SAVE;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, phase + ".json"), JSON.stringify({ state: p.state, bag: [...p.bag], members: p.members, caught: p.caught, opened: [...p.opened] }));
}

function loadCheckpoint(p: Player, phase: number): void {
  const saved = JSON.parse(readFileSync(join(process.env.SLIDEDEX_SAVE!, phase + ".json"), "utf8"));
  p.state = saved.state;
  for (const [item, count] of saved.bag) p.bag.set(item, count);
  p.members.push(...saved.members);
  p.caught = saved.caught;
  for (const door of saved.opened) p.opened.add(door);
}

test("jogada completa: de Pallet ao Hall of Fame e às Sevii", { skip: !process.env.SLIDEDEX_SLOW && "lento: rode com SLIDEDEX_SLOW=1", timeout: 1_800_000 }, async () => {
  const p = player(loadWorld());
  const from = Number(process.env.SLIDEDEX_FROM ?? 0);
  if (from > 0) loadCheckpoint(p, from - 1);
  else {
    await mapEntry.enterMap(p, p.state.map, 6, 6, "up");
    await settle(p);
  }
  for (const [index, [name, run]] of PHASES.entries()) {
    if (index < from) continue;
    const started = Date.now();
    await run(p);
    saveCheckpoint(p, index);
    console.log("ok " + index + " " + name + " (" + (Date.now() - started) + " ms) em " + p.state.map);
  }
  finalPlayer = p;
});

/**
 * O que a cobertura não alcança de propósito: não é trava.
 * - Navel Rock e Birth Island: só com o MysticTicket e o AuroraTicket, de eventos (seagallop.c fica sem esses portos).
 * - Salas do Cable Club (Colosseum, Trade Center, Union Room): entra-se pelo atendente do 2º andar do Centro Pokémon,
 *   por script; cableClub.test.ts e cableLink.test.ts cobrem.
 * - Prototype Sevii Isle 6 a 9: mapas de rascunho sem nenhuma entrada no jogo.
 * - Seven Island House Room2: a sala do treinador do e-Reader (SevenIsland_House_Room1/scripts.inc:105).
 */
const COVER_EXCLUDED_MAPS = /^MAP_(NAVEL_ROCK_\w+|BIRTH_ISLAND_\w+|BATTLE_COLOSSEUM_[24]P|TRADE_CENTER|UNION_ROOM|PROTOTYPE_SEVII_ISLE_\d+|SEVEN_ISLAND_HOUSE_ROOM2)$/;

test("cobertura: mapa a mapa, com o jogador no fim da história", { skip: !process.env.SLIDEDEX_SLOW && "lento: rode com SLIDEDEX_SLOW=1", timeout: 1_800_000 }, async () => {
  assert.ok(finalPlayer, "a jogada completa precisa passar antes");
  const p = finalPlayer;
  const { world } = p;
  const before = structuredClone(p.state);
  let started = Date.now();
  const cover = await coverWorld(p);
  console.log("cobertura: " + cover.spots.size + " pontos em " + cover.keys.size + " mapas (" + (Date.now() - started) + " ms)");
  assert.deepEqual(Object.keys(p.state).filter((name) => JSON.stringify(p.state[name as keyof typeof p.state]) !== JSON.stringify(before[name as keyof typeof before])).map((name) => name + ": " + JSON.stringify(p.state[name as keyof typeof p.state]).slice(0, 200)), [], "a cobertura não mexe no jogador");

  // portas e divisas: todo destino existe (a busca já passa por todas as que estão ao alcance)
  const broken: string[] = [];
  for (const map of Object.values(world.maps)) {
    for (const warp of map!.warps) if (warp.dest !== "MAP_DYNAMIC" && !world.maps[warp.dest]?.warps[warp.destWarp]) broken.push(map!.id + " (" + warp.x + "," + warp.y + ") -> " + warp.dest + "#" + warp.destWarp);
    for (const connection of map!.connections) if (!world.maps[connection.map] && !world.scenery[connection.map]) broken.push(map!.id + " -> " + connection.map);
  }
  assert.deepEqual(broken, [], "portas e divisas para mapas que não existem");
  assert.deepEqual(Object.keys(world.maps).filter((id) => !cover.keys.has(id) && !COVER_EXCLUDED_MAPS.test(id)), [], "mapas fora do alcance");
  assert.deepEqual(coverTraps(cover), [], "pontos de onde não dá para voltar");

  // o que cada mapa tem: alcançar e rodar o script (pegar, lutar, ganhar o presente)
  started = Date.now();
  const lost: string[] = [];
  const failed: string[] = [];
  const vanished: string[] = [];
  const byStory: string[] = [];
  const skipped: string[] = [];
  let ran = 0;
  let pushed = 0;
  for (const map of Object.values(world.maps)) {
    const id = map!.id;
    if (!cover.keys.has(id)) continue;
    let keys = cover.keys.get(id)!;
    let tiles = cover.tiles.get(id);
    const missing = (key: string, x: number, y: number, under = false) => !keys.has(key) && !besideTile(tiles, x, y, under);
    const balls = map!.objects.filter((object) => object.gfx === "OBJ_EVENT_GFX_ITEM_BALL" && object.flag);
    if ([...balls.map((object) => missing("o:" + object.id, object.x, object.y)), ...map!.bgs.map((bg, index) => bg.type === "hidden_item" && missing("h:" + index, bg.x, bg.y, bg.underfoot))].some(Boolean)) ({ keys, tiles } = await coverPicking(p, cover, id));
    const spots = [...cover.spots.values()].filter((spot) => spot.map === id);
    const run = async (key: string, what: string, x: number, y: number, under: boolean, prepare: (q: Player) => void, done: (q: Player) => boolean, away?: string, received: string[] = []) => {
      let spot = cover.where.get(id + " " + key);
      let boulders = false;
      let others = false;
      if (!spot && missing(key, x, y, under)) {
        spot = cover.pushedWhere.get(id + " " + key);
        boulders = true;
        if (!spot) return lost.push(id + " " + what);
      }
      // ao lado, mas fora do menu (uma item ball que outra fecha): de um ponto que chega lá, com as outras já pegas
      if (!spot) (spot = spots.find((candidate) => besideTile(cover.regions.get(coverKey(candidate)), x, y, under)) ?? spots[0]!), (others = true);
      const result = await coverRun(p, spot, key, (q) => {
        prepare(q);
        if (others) q.state.flags.push(...balls.filter((ball) => "o:" + ball.id !== key && !q.state.flags.includes(ball.flag!)).map((ball) => ball.flag!));
      }, boulders, away);
      ran++;
      if (boulders) pushed++;
      if (!result.error && done(result.q)) return;
      // o que a jogada já ganhou (o flag de "já ganhou" ligado) fica conferido por ela
      if (received.some((flag) => has(p, flag) || p.bag.has(flag))) return byStory.push(id + " " + what);
      failed.push(id + " " + what + (boulders ? " (com as pedras)" : "") + ": " + (result.error ?? "o script não fez efeito"));
    };
    const visible = new Set(sceneObjects(world, await coverState(p, spots[0]!, coverFlags(world).extraFlags, coverFlags(world).hiddenFlags)).map((object) => object.id));
    for (const object of map!.objects) {
      const where = " " + object.id + " (" + object.x + "," + object.y + ") " + object.script;
      if (object.gfx === "OBJ_EVENT_GFX_ITEM_BALL" && object.flag) {
        const story = COVER_GIFTS[object.script]?.story;
        await run("o:" + object.id, "item" + where, object.x, object.y, false, () => {}, (q) => has(q, object.flag!), undefined, story ? [story] : []);
        continue;
      }
      const trainer = scriptTrainer(world, object.script);
      const gift = !trainer && scriptTree(world, object.script).some(([op]) => GIFT_OPS.has(op!));
      if (!trainer && !gift) continue;
      if (trainer) {
        // quem some com a história (os Rockets da Silph) luta com o flag de sumir desligado, como antes do evento
        const flag = trainerFlag(trainer);
        const hide = !visible.has(object.id) && object.flag;
        if (hide) vanished.push(id + where);
        await run("o:" + object.id, "treinador" + where, object.x, object.y, false, (q) => (q.state.flags = q.state.flags.filter((entry) => entry !== flag && entry !== hide)), (q) => has(q, flag));
        continue;
      }
      const setup = COVER_GIFTS[object.script];
      if (setup?.skip) {
        skipped.push(id + where + ": " + setup.skip);
        continue;
      }
      const received = [...giftFlags(world, object.script), ...(setup?.story ? [setup.story] : [])];
      const flags = new Set([...received, ...(object.flag ? [object.flag] : [])]);
      const total = (q: Player) => [...q.bag.values()].reduce((sum, count) => sum + count, 0) + q.members.length * 1000;
      let start = 0;
      await run("o:" + object.id, "presente" + where, object.x, object.y, false, (q) => {
        q.state.flags = q.state.flags.filter((entry) => !flags.has(entry));
        setup?.prepare?.(q);
        start = [...q.bag.values()].reduce((sum, count) => sum + count, 0) + q.members.length * 1000;
      }, (q) => total(q) > start, setup?.away, received);
    }
    for (const [index, bg] of map!.bgs.entries()) {
      if (bg.type !== "hidden_item") continue;
      // as fichas escondidas do Game Corner vão para o Coin Case
      await run("h:" + index, "escondido b" + index + " (" + bg.x + "," + bg.y + ") " + bg.item, bg.x, bg.y, Boolean(bg.underfoot), (q) => {
        q.state.flags = q.state.flags.filter((entry) => entry !== bg.flag);
        if (bg.item === "ITEM_NONE" && !has(q, "FLAG_GOT_COIN_CASE")) q.state.flags.push("FLAG_GOT_COIN_CASE");
      }, (q) => Boolean(bg.flag) && has(q, bg.flag!));
    }
  }
  console.log("scripts: " + ran + " rodados (" + pushed + " empurrando pedras) em " + (Date.now() - started) + " ms");
  if (vanished.length) console.log("treinadores que somem com a história, enfrentados com o flag de sumir desligado (" + vanished.length + "): " + vanished.join("; "));
  if (byStory.length) console.log("presentes que só saem uma vez, já ganhos na jogada (" + byStory.length + "): " + byStory.join("; "));
  if (skipped.length) console.log("presentes fora desta conferência (" + skipped.length + "): " + skipped.join("; "));
  assert.deepEqual(lost, [], "fora do alcance");
  assert.deepEqual(failed, [], "o script não fez o que devia");
});
