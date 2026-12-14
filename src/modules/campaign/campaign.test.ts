import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, encounterStep, mapEntry, reachable, resumeScript, settle, walk } from "./engine.js";
import { answerScript, type ScriptHost } from "./script.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";

test("encontros da Route 1 seguem o wild_encounter.c: mato, cooldown e a tabela de chances", () => {
  const world = loadWorld();
  const route = world.maps.MAP_ROUTE1!;
  const grass = route.cells.find((cell) => ((cell >> 9) & 7) === 1)!;
  const path = route.cells.find((cell) => ((cell >> 9) & 7) === 0 && !((cell >> 12) & 3))!;
  const state = newGame();
  const lucky: Rng = { next32: () => 0 } as Rng;
  assert.equal(encounterStep(route, path, state, lucky), null, "fora do mato não tem encontro");
  assert.deepEqual(encounterStep(route, grass, state, lucky), { species: "SPECIES_PIDGEY", level: 3 });
  assert.deepEqual(state.encounter, { steps: 0, buff: 0, prevBehavior: grass & 0x1ff });
  // dado alto: sem encontro, mas conta o passo do cooldown (Route 1: taxa 21 -> 6 passos)
  assert.equal(encounterStep(route, grass, state, noEncounters), null);
  assert.equal(state.encounter.steps, 1);
});

/** Sem encontros: o dado sempre cai no valor mais alto. */
const noEncounters: Rng = { next32: () => 0xffffffff - 1 } as Rng;

function fakeHost() {
  const bag = new Map<string, number>();
  const party: { dex: number; level: number }[] = [];
  let healed = 0;
  const host: ScriptHost = {
    world: loadWorld(),
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant.replace(/^ITEM_/, ""),
    speciesDex: (constant) => ({ SPECIES_BULBASAUR: 1, SPECIES_CHARMANDER: 4, SPECIES_SQUIRTLE: 7, SPECIES_PIDGEY: 16, SPECIES_RATTATA: 19 })[constant],
    speciesName: (dex) => ({ 1: "Bulbasaur", 4: "Charmander", 7: "Squirtle" })[dex] ?? "?",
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
    async giveMon(dex, level) {
      party.push({ dex, level });
      return party.length;
    },
    async heal() {
      healed++;
    },
    async pokedex() {
      return { seen: party.length, caught: party.length };
    },
  };
  return { host, bag, party, healed: () => healed };
}

/** Escolhe no menu o destino cujo rótulo bate e anda até lá (sem encontros). */
async function go(host: ScriptHost, pattern: RegExp) {
  const routes = reachable(host);
  const route = routes.find((entry) => pattern.test(entry.destination.label));
  assert.ok(route, "destino " + pattern + " não está no menu: " + routes.map((entry) => entry.destination.label).join(", "));
  const walked = walk(host, route, noEncounters);
  return arrive(host, walked.arrival);
}

const pauseOf = (host: ScriptHost) => host.state.script?.pause;

function texts(host: ScriptHost): string {
  const all = host.state.frames.map((frame) => frame.text).join("\n");
  host.state.frames = [];
  return all;
}

async function start() {
  const fake = fakeHost();
  await mapEntry.enterMap(fake.host, fake.host.state.map, 6, 6, "up");
  await settle(fake.host);
  return fake;
}

test("campanha: acorda no quarto, desce, fala com a Mamãe e o Oak para o jogador na saída de Pallet", async () => {
  const { host } = await start();
  assert.equal(host.state.map, "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F");
  assert.equal(host.state.respawn, "HEAL_LOCATION_PALLET_TOWN");
  await go(host, /Descer a escada/);
  assert.equal(host.state.map, "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F");
  await go(host, /Mamãe/);
  assert.match(texts(host), /Oak/);
  await go(host, /Sair para Pallet Town/);
  assert.equal(host.state.map, "MAP_PALLET_TOWN");
  await go(host, /Route 1/);
  // o Oak aparece, leva o jogador ao laboratório e a cena da escolha começa sozinha
  assert.equal(host.state.map, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB");
  const scene = texts(host);
  assert.match(scene, /Oak/);
  assert.match(scene, /Blue/);
  assert.equal(host.state.vars.VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB, 2);
});

test("campanha: escolhe o inicial, o rival pega o mais forte e desafia na saída do laboratório", async () => {
  const { host, party } = await start();
  for (const label of [/Descer a escada/, /Sair para Pallet Town/, /Route 1/]) await go(host, label);
  texts(host);
  await go(host, /Ver: Poké Ball na mesa \(da esquerda\)/);
  assert.equal(host.state.script?.pause?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  // apelido? não
  assert.equal(host.state.script?.pause?.kind, "yesno");
  await answerScript(host, 0, mapEntry);
  await settle(host);
  assert.equal(party.length, 1);
  assert.equal(host.state.vars.VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB, 3);
  texts(host);
  await go(host, /Sair para Pallet Town/);
  const pause = host.state.script?.pause;
  assert.equal(pause?.kind, "battle");
  assert.match((pause as { trainer?: string } | undefined)?.trainer ?? "", /^TRAINER_RIVAL_OAKS_LAB_/);
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_BEAT_RIVAL_IN_OAKS_LAB"));
  assert.equal(host.state.vars.VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB, 4);
});

test("campanha: Route 1, a encomenda no Mart de Viridian e a Pokédex no laboratório", async () => {
  const { host, bag, healed } = await start();
  for (const label of [/Descer a escada/, /Sair para Pallet Town/, /Route 1/]) await go(host, label);
  await go(host, /Ver: Poké Ball na mesa \(da esquerda\)/);
  await answerScript(host, 1, mapEntry);
  await answerScript(host, 0, mapEntry);
  await settle(host);
  await go(host, /Sair para Pallet Town/);
  await resumeScript(host);
  texts(host);
  await go(host, /Sair para Pallet Town/);
  await go(host, /Route 1/);
  // a moça da placa para o jogador uma vez para mostrar as dicas (como no jogo)
  assert.match(texts(host), /Dicas de Treinador/);
  await go(host, /Route 1/);
  assert.equal(host.state.map, "MAP_ROUTE1");
  await go(host, /Atendente/);
  assert.equal(bag.get("ITEM_POTION"), 1);
  texts(host);
  await go(host, /Viridian City/);
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY");
  await go(host, /Poké Mart/);
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY_MART");
  assert.equal(bag.get("ITEM_OAKS_PARCEL"), 1);
  assert.match(texts(host), /Pallet/);
  // o caminho para o norte continua fechado pelo velhinho
  await go(host, /Sair para Viridian City/);
  await go(host, /Route 1/);
  await go(host, /Pallet Town/);
  await go(host, /Laboratório/);
  await go(host, /Prof\. Oak/);
  assert.equal(bag.get("ITEM_OAKS_PARCEL"), 0);
  assert.equal(bag.get("ITEM_POKE_BALL"), 5);
  assert.ok(host.state.flags.includes("FLAG_SYS_POKEDEX_GET"));
  assert.equal(host.state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN, 1);
  texts(host);

  // Viridian: enfermeira, Mart aberto, velhinho acordado e o rival na Route 22
  await go(host, /Sair para Pallet Town/);
  await go(host, /Route 1/);
  await go(host, /Viridian City/);
  await go(host, /Centro Pokémon/);
  assert.equal(host.state.respawn, "HEAL_LOCATION_VIRIDIAN_CITY");
  await go(host, /Enfermeira/);
  assert.deepEqual(host.state.script?.pause, { kind: "yesno", multichoice: true });
  const before = healed();
  await answerScript(host, 0, mapEntry);
  assert.equal(healed(), before + 1);
  assert.equal(host.state.script, undefined);
  texts(host);
  await go(host, /Sair para Viridian City/);
  await go(host, /Poké Mart/);
  await go(host, /Atendente/);
  assert.deepEqual(pauseOf(host), { kind: "mart", items: ["ITEM_POKE_BALL", "ITEM_POTION", "ITEM_ANTIDOTE", "ITEM_PARALYZE_HEAL"] });
  await resumeScript(host);
  texts(host);
  await go(host, /Sair para Viridian City/);
  await go(host, /Velhinho/);
  assert.match(texts(host), /Weedle/);
  assert.equal(bag.get("ITEM_TEACHY_TV"), 1);
  await go(host, /Route 22/);
  assert.equal(host.state.map, "MAP_ROUTE22");
  await go(host, /Liga Pokémon|Route 23/);
  const rival = pauseOf(host);
  assert.match((rival as { trainer?: string } | undefined)?.trainer ?? "", /^TRAINER_RIVAL_ROUTE22_EARLY_/);
});
