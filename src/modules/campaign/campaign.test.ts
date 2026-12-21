import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, BLACK_FLUTE_FLAG, encounterStep, mapEntry, menuRoutes, reachable, resetMapData, resumeScript, settle, speakerOf, walk, WHITE_FLUTE_FLAG, whiteOut } from "./engine.js";
import { answerScript, objectPosition, objectVisible, rockSmashRoll, snapshot, startScript, type ScriptHost } from "./script.js";
import { nextRematchTier, rematchTrainer, useVsSeeker, vsSeekerStep } from "./vsSeeker.js";
import { fieldActions } from "./field.js";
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
    speakerOf: (gfx) => speakerOf(gfx, "Blue"),
    female: false,
    itemName: (constant) => constant.replace(/^ITEM_/, ""),
    speciesDex: (constant) => ({ SPECIES_BULBASAUR: 1, SPECIES_CHARMANDER: 4, SPECIES_SQUIRTLE: 7, SPECIES_PIDGEY: 16, SPECIES_RATTATA: 19 })[constant],
    speciesName: (dex) => ({ 1: "Bulbasaur", 4: "Charmander", 7: "Squirtle", 16: "Pidgey" })[dex] ?? "?",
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
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => party.map((member, index) => ({ id: index + 1, ...member })),
    async tradeMon() {},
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
  // removeobject + clearflag: quando o jogador anda, o Oak volta atrás da mesa (6,3), virado para baixo (TrySpawnObjectEvents)
  const labOak = host.world.maps.MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB!.objects.find((object) => object.id === "LOCALID_OAKS_LAB_PROF_OAK")!;
  assert.ok(objectVisible(host.state, labOak), "o Oak aparece no laboratório");
  assert.deepEqual(objectPosition(host.state, labOak), { x: 6, y: 3, facing: "down" });
  // o site mostra o Oak andando até o jogador e depois até a porta do laboratório (o caminho fica depois da porta)
  const oak = (host.state.session.moves ?? []).filter((move) => move.map === "MAP_PALLET_TOWN" && move.id === "LOCALID_PALLET_PROF_OAK");
  assert.ok(oak.length >= 2, "o Oak anda em Pallet");
  assert.deepEqual(oak.at(-1)!.path.at(-1), [16, 13], "termina na porta do laboratório");
  assert.ok(oak.every((move) => move.path.slice(1).every(([x, y], index) => Math.abs(x - move.path[index]![0]) + Math.abs(y - move.path[index]![1]) === 1)), "bloco a bloco");
});

test("campanha: PC do quarto abre o PC do jogador e o PC do Prof. Oak avalia a Pokédex e volta ao menu", async () => {
  const { host } = await start();
  await startScript(host, "PalletTown_PlayersHouse_2F_EventScript_PC", mapEntry);
  await settle(host);
  assert.deepEqual(pauseOf(host), { kind: "pc", where: "bedroom" });
  texts(host);
  host.state.flags.push("FLAG_SYS_POKEDEX_GET");
  await startScript(host, "SlideDex_EventScript_OaksPC", mapEntry);
  await settle(host);
  assert.equal(pauseOf(host)?.kind, "yesno");
  assert.match(texts(host), /PC do Prof\. Oak/);
  await answerScript(host, 1, mapEntry);
  await settle(host);
  while (pauseOf(host)?.kind === "yesno") {
    await answerScript(host, 1, mapEntry);
    await settle(host);
  }
  assert.deepEqual(pauseOf(host), { kind: "pc" });
  assert.match(texts(host), /Conexão com o PC do Prof\. Oak encerrada/);
});

test("campanha: escolhe o inicial, o rival pega o mais forte e desafia na saída do laboratório", async () => {
  const { host, party } = await start();
  for (const label of [/Descer a escada/, /Sair para Pallet Town/, /Route 1/]) await go(host, label);
  texts(host);
  await go(host, /Ver: Poké Ball na mesa 1$/);
  assert.equal(host.state.script?.pause?.kind, "yesno");
  // showmonpic PLAYER_STARTER_SPECIES, 10, 3: a foto do Pokémon fica na tela até o hidemonpic
  assert.deepEqual(host.state.frames.at(-1)?.monPic, { species: 1, x: 10, y: 3 });
  assert.equal(snapshot(host, "").monPic?.x, 10);
  await answerScript(host, 1, mapEntry);
  assert.equal(snapshot(host, "").monPic, undefined);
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
  await go(host, /Ver: Poké Ball na mesa 1$/);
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
  // ninguém foi clicado: quem fala é o atendente, que se virou para o jogador na cena
  assert.ok(host.state.frames.some((frame) => frame.speaker?.name === "Atendente" && /Pallet/.test(frame.text)), "o atendente fala");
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
  // a fala do Town Map é do rival (o texto não tem "RIVAL:"), mesmo com o Oak clicado
  assert.ok(host.state.frames.some((frame) => frame.speaker?.name === "Blue" && /Town Map/.test(frame.text)), "o rival fala do Town Map");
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
  assert.deepEqual(pauseOf(host), { kind: "cutscene", scene: "old-man-catch" }, "StartOldManTutorialBattle: a demonstração de captura antes da Teachy TV");
  assert.equal(bag.get("ITEM_TEACHY_TV"), undefined);
  await resumeScript(host);
  assert.match(texts(host), /educativo/);
  assert.equal(bag.get("ITEM_TEACHY_TV"), 1);
  await go(host, /Route 22/);
  assert.equal(host.state.map, "MAP_ROUTE22");
  await go(host, /Liga Pokémon|Route 23/);
  const rival = pauseOf(host);
  assert.match((rival as { trainer?: string } | undefined)?.trainer ?? "", /^TRAINER_RIVAL_ROUTE22_EARLY_/);
});

test("campanha: Route 2, treinadores que veem o jogador na Viridian Forest, Museu, Brock e os Running Shoes em Pewter", async () => {
  const { host, bag } = await start();
  host.state.flags.push("FLAG_SYS_POKEDEX_GET", "FLAG_BEAT_RIVAL_IN_OAKS_LAB");
  host.state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN = 2;
  host.state.vars.VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB = 6;
  await mapEntry.enterMap(host, "MAP_VIRIDIAN_CITY", 20, 10, "up");
  await settle(host);
  for (const label of [/Route 2/, /Portaria sul/, /Viridian Forest/]) await go(host, label);
  assert.equal(host.state.map, "MAP_VIRIDIAN_FOREST");
  texts(host);

  // a caminho da saída, um Caçador de Insetos vê o jogador, vem até ele e desafia
  await go(host, /Portaria norte/);
  const battle = pauseOf(host);
  assert.equal(battle?.kind, "battle");
  const trainer = (battle as { trainer: string }).trainer;
  assert.match(trainer, /^TRAINER_BUG_CATCHER_/);
  assert.match(texts(host), /❗/);
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_" + trainer));
  assert.equal(host.state.script, undefined);
  // derrotado, ele só conversa
  const spotter = host.state.vars.VAR_LAST_TALKED;
  const route = reachable(host).find((entry) => entry.destination.key === "o:" + spotter);
  if (route) {
    await arrive(host, walk(host, route, noEncounters).arrival);
    assert.equal(pauseOf(host), undefined);
  }
  texts(host);
  for (let guard = 0; guard < 6 && host.state.map === "MAP_VIRIDIAN_FOREST"; guard++) {
    await go(host, /Portaria norte/);
    if (pauseOf(host)?.kind === "battle") await resumeScript(host);
  }
  assert.equal(host.state.map, "MAP_ROUTE2_VIRIDIAN_FOREST_NORTH_ENTRANCE");
  await go(host, /Route 2/);
  await go(host, /Pewter City/);
  assert.equal(host.state.map, "MAP_PEWTER_CITY");
  texts(host);

  // sem a insígnia, o garoto leva o jogador até o Ginásio
  await go(host, /Route 3/);
  assert.match(texts(host), /Brock/);
  assert.equal(host.state.map, "MAP_PEWTER_CITY");

  // Museu: entrada paga
  await go(host, /^Entrar: Museu de Ciências de Pewter$/);
  await go(host, /Subir a escada/);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.equal(host.state.vars.VAR_MAP_SCENE_PEWTER_CITY_MUSEUM_1F, 1);
  texts(host);
  await go(host, /Sair para Pewter City/);

  // Ginásio: o Campista vê o jogador no caminho; depois o Brock
  await go(host, /Entrar: Ginásio de Pewter/);
  await go(host, /Brock/);
  assert.match((pauseOf(host) as { trainer?: string } | undefined)?.trainer ?? "", /TRAINER_CAMPER_LIAM/);
  await resumeScript(host);
  texts(host);
  await go(host, /Brock/);
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_LEADER_BROCK", early: false, single: true, after: "PewterCity_Gym_EventScript_DefeatedBrock" });
  await resumeScript(host);
  for (const flag of ["FLAG_DEFEATED_BROCK", "FLAG_BADGE01_GET", "FLAG_GOT_TM39_FROM_BROCK", "FLAG_TRAINER_LEADER_BROCK"]) assert.ok(host.state.flags.includes(flag), flag);
  assert.equal(bag.get("ITEM_TM39"), 1);
  assert.equal(host.state.vars.VAR_MAP_SCENE_PEWTER_CITY, 1);
  texts(host);
  await go(host, /Brock/);
  assert.equal(pauseOf(host), undefined);
  assert.match(texts(host), /Cerulean/);

  // o assistente do Oak entrega os Running Shoes na saída leste
  await go(host, /Sair para Pewter City/);
  await go(host, /Route 3/);
  assert.match(texts(host), /Running Shoes/);
  assert.ok(host.state.flags.includes("FLAG_SYS_B_DASH"));
  assert.equal(host.state.vars.VAR_MAP_SCENE_PEWTER_CITY, 2);
});

test("campanha: desmaiar depois de curar em Pewter volta para o Centro Pokémon de Pewter", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_PEWTER_CITY_POKEMON_CENTER_1F", 7, 8, "up");
  await settle(host);
  await go(host, /Enfermeira/);
  await answerScript(host, 0, mapEntry);
  assert.equal(host.state.respawn, "HEAL_LOCATION_PEWTER_CITY");
  await whiteOut(host);
  assert.equal(host.state.map, "MAP_PEWTER_CITY_POKEMON_CENTER_1F");
});

test("campanha: de Pewter, a Route 3, a Route 4 e os andares do Mt. Moon levam até Cerulean City", async () => {
  const { host } = await start();
  // os dois fósseis fecham a passagem para a saída até o jogador pegar um (e o Miguel o outro)
  host.state.flags.push("FLAG_GOT_FOSSIL_FROM_MT_MOON", "FLAG_HIDE_DOME_FOSSIL", "FLAG_HIDE_HELIX_FOSSIL");
  const world = host.world;
  const route3 = world.maps.MAP_ROUTE3!;
  const startY = [...Array(route3.height).keys()].find((y) => !((route3.cells[y * route3.width]! >> 12) & 3))!;
  // percorre o mundo pelas portas, escadas e divisas, sem scripts (só a geografia)
  const seen = new Set<string>();
  const queue: [string, number, number][] = [["MAP_ROUTE3", 0, startY]];
  const maps = new Set<string>();
  const exits = new Set<string>();
  while (queue.length) {
    const [map, x, y] = queue.shift()!;
    const key = map + ":" + x + ":" + y;
    if (seen.has(key) || !/ROUTE3|ROUTE4|MT_MOON/.test(map)) continue;
    seen.add(key);
    maps.add(map);
    host.state.map = map;
    host.state.player = { x, y, facing: "down", elevation: 0 };
    host.state.player.elevation = ((world.maps[map]!.cells[y * world.maps[map]!.width + x]! >> 14) & 0xf) || 3;
    for (const route of reachable(host)) {
      const arrival = route.goal.arrival;
      exits.add(arrival.kind === "warp" || arrival.kind === "connection" ? arrival.map : "");
      if (arrival.kind === "warp") {
        const warp = world.maps[arrival.map]?.warps[arrival.warp];
        if (warp) queue.push([arrival.map, warp.x, warp.y]);
      } else if (arrival.kind === "connection" && world.maps[arrival.map]) queue.push([arrival.map, arrival.x, arrival.y]);
    }
  }
  for (const map of ["MAP_ROUTE4", "MAP_ROUTE4_POKEMON_CENTER_1F", "MAP_MT_MOON_1F", "MAP_MT_MOON_B1F", "MAP_MT_MOON_B2F"]) assert.ok(maps.has(map), map);
  assert.ok(exits.has("MAP_CERULEAN_CITY"), "a Route 4 leva a Cerulean City");
  assert.ok([...seen].some((key) => key.startsWith("MAP_ROUTE4:") && Number(key.split(":")[1]) > 30), "chega no lado leste da Route 4");
});

test("campanha: Mt. Moon B2F, o Super Nerd Miguel batalha e cada um fica com um fóssil", async () => {
  const { host, bag } = await start();
  await mapEntry.enterMap(host, "MAP_MT_MOON_B2F", 16, 11, "left");
  await settle(host);
  assert.ok(reachable(host).some((route) => /Dome Fossil/.test(route.destination.label)));
  await go(host, /Cientista/);
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_SUPER_NERD_MIGUEL", early: false });
  assert.match(texts(host), /fósseis/);
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_TRAINER_SUPER_NERD_MIGUEL"));
  assert.equal(host.state.vars.VAR_MAP_SCENE_MT_MOON_B2F, 1);
  assert.match(texts(host), /Cada um fica com um fóssil/);
  await go(host, /Dome Fossil/);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.equal(bag.get("ITEM_DOME_FOSSIL"), 1);
  assert.ok(host.state.flags.includes("FLAG_GOT_FOSSIL_FROM_MT_MOON"));
  assert.match(texts(host), /este fóssil é meu/);
  assert.ok(!reachable(host).some((route) => /Fossil/.test(route.destination.label)), "os dois fósseis somem");
  await go(host, /Cientista/);
  assert.match(texts(host), /Cinnabar/);
});

test("campanha: tutor de Mega Punch na Route 4 pausa para escolher o Pokémon e só marca quando ensina", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE4", 48, 4, "up");
  await settle(host);
  const teach = async () => {
    await go(host, /Lutador 1$/);
    await answerScript(host, 1, mapEntry);
    await answerScript(host, 1, mapEntry);
    return pauseOf(host);
  };
  assert.deepEqual(await teach(), { kind: "tutor", move: "mega-punch" });
  host.state.vars.VAR_RESULT = 0;
  await resumeScript(host);
  assert.ok(!host.state.flags.includes("FLAG_TUTOR_MEGA_PUNCH"));
  assert.match(texts(host), /valor do Mega Punch/);
  assert.deepEqual(await teach(), { kind: "tutor", move: "mega-punch" });
  host.state.vars.VAR_RESULT = 1;
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_TUTOR_MEGA_PUNCH"));
  assert.match(texts(host), /camaradas/);
});

/** Anda até o destino batalhando (e vencendo) com quem aparecer pelo caminho. */
async function travel(host: ScriptHost, pattern: RegExp, arrived: () => boolean) {
  for (let guard = 0; guard < 40 && !arrived(); guard++) {
    if (pauseOf(host)?.kind === "battle") await resumeScript(host);
    else await go(host, pattern);
  }
  assert.ok(arrived(), "não chegou em " + pattern);
}

test("campanha: em Cerulean, o rival, a Nugget Bridge, o Bill com o S.S. Ticket e o Rocket da casa assaltada", async () => {
  const { host, bag } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE4", 48, 4, "up");
  await settle(host);
  await go(host, /Cerulean City/);
  assert.equal(host.state.map, "MAP_CERULEAN_CITY");
  // o Slowbro e a garota fecham a saída para a Route 5 e o policial a casa assaltada até o S.S. Ticket
  assert.ok(!reachable(host).some((route) => /Route 5|Casa assaltada/.test(route.destination.label)));
  await go(host, /Route 24/);
  assert.equal(pauseOf(host)?.kind, "battle");
  assert.match(texts(host), /Ainda se arrastando/);
  await resumeScript(host);
  assert.match(texts(host), /presentinho/);
  assert.equal(bag.get("ITEM_FAME_CHECKER"), 1);
  assert.equal(host.state.vars.VAR_MAP_SCENE_CERULEAN_CITY_RIVAL, 1);

  await go(host, /Route 24/);
  await travel(host, /Route 25/, () => host.state.map === "MAP_ROUTE25");
  for (const trainer of ["CALE", "ALI", "TIMMY", "RELI", "ETHAN"]) assert.ok(host.state.flags.some((flag) => flag.endsWith("_" + trainer)), trainer);
  assert.ok(host.state.flags.includes("FLAG_TRAINER_TEAM_ROCKET_GRUNT_6"));
  assert.equal(host.state.vars.VAR_MAP_SCENE_ROUTE24, 1);
  assert.equal(bag.get("ITEM_NUGGET"), 1);
  assert.match(texts(host), /Equipe Rocket/);

  await travel(host, /Entrar: Sea Cottage/, () => host.state.map === "MAP_ROUTE25_SEA_COTTAGE");
  texts(host);
  assert.ok(!reachable(host).some((route) => /Bill/.test(route.destination.label)), "só o Clefairy está em casa");
  await go(host, /Clefairy/);
  await answerScript(host, 1, mapEntry);
  assert.match(texts(host), /Separação de Células/);
  await go(host, /Computador/);
  assert.ok(host.state.flags.includes("FLAG_HELPED_BILL_IN_SEA_COTTAGE"));
  await go(host, /Bill/);
  assert.equal(bag.get("ITEM_SS_TICKET"), 1);
  assert.match(texts(host), /S\.S\. Anne/);
  assert.ok(host.state.flags.includes("FLAG_HIDE_NUGGET_BRIDGE_ROCKET"));
  // de volta à casa, o PC mostra os Pokémon favoritos do Bill
  await go(host, /Sair para Route 25/);
  await go(host, /Entrar: Sea Cottage/);
  texts(host);
  await go(host, /Computador/);
  assert.deepEqual(pauseOf(host), { kind: "choice", options: ["Eevee", "Flareon", "Jolteon", "Vaporeon", "Sair"], x: 0, y: 0 });
  await answerScript(host, 4, mapEntry);
  assert.equal(host.state.script, undefined);

  await mapEntry.enterMap(host, "MAP_CERULEAN_CITY", 23, 7, "down");
  await settle(host);
  assert.ok(reachable(host).some((route) => /Casa assaltada/.test(route.destination.label)), "o policial sai da porta");
  await travel(host, /Entrar: Casa assaltada/, () => host.state.map === "MAP_CERULEAN_CITY_HOUSE2");
  texts(host);
  await go(host, /Sair pelos fundos para Cerulean City/);
  for (let guard = 0; guard < 5 && !host.state.flags.includes("FLAG_GOT_TM28_FROM_ROCKET"); guard++) {
    if (pauseOf(host)?.kind === "battle") await resumeScript(host);
    else await go(host, /Recruta da Equipe Rocket/);
  }
  assert.equal(bag.get("ITEM_TM28"), 1);
  assert.match(texts(host), /TM28/);
});

test("campanha: Misty dá a Cascade Badge e a TM03, e o Centro de Cerulean vira o ponto de volta", async () => {
  const { host, bag } = await start();
  await mapEntry.enterMap(host, "MAP_CERULEAN_CITY_GYM", 8, 18, "up");
  await settle(host);
  await travel(host, /Misty/, () => pauseOf(host)?.kind === "battle" && (pauseOf(host) as { trainer: string }).trainer === "TRAINER_LEADER_MISTY");
  assert.match(texts(host), /tipo Água/);
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_BADGE02_GET"));
  assert.ok(host.state.flags.includes("FLAG_TRAINER_PICNICKER_DIANA") && host.state.flags.includes("FLAG_TRAINER_SWIMMER_MALE_LUIS"));
  assert.equal(host.state.respawn, "HEAL_LOCATION_CERULEAN_CITY");
  assert.equal(bag.get("ITEM_TM03"), 1);
  assert.match(texts(host), /Cascade Badge/);
});

test("campanha: da Route 5 pelo Underground Path até a Route 6 e Vermilion City", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE5", 27, 0, "down");
  await settle(host);
  await travel(host, /Entrar: Underground Path/, () => host.state.map === "MAP_UNDERGROUND_PATH_NORTH_ENTRANCE");
  await go(host, /Sair para Underground Path/);
  assert.equal(host.state.map, "MAP_UNDERGROUND_PATH_NORTH_SOUTH_TUNNEL");
  await go(host, /entrada sul/);
  assert.equal(host.state.map, "MAP_UNDERGROUND_PATH_SOUTH_ENTRANCE");
  await go(host, /Route 6/);
  assert.equal(host.state.map, "MAP_ROUTE6");
  await travel(host, /Vermilion City/, () => host.state.map === "MAP_VERMILION_CITY");
  texts(host);
  const labels = reachable(host).map((route) => route.destination.label);
  assert.ok(labels.includes("Entrar: Centro Pokémon de Vermilion") && labels.includes("Entrar: S.S. Anne"));
  // o ginásio fica atrás da árvore do Cut
  assert.ok(labels.includes("Ver: Arvorezinha") && !labels.some((label) => /Ginásio de Vermilion/.test(label)));
});

test("campanha: a Day-Care da Route 5 guarda o Pokémon, conta os passos e cobra para devolver", async () => {
  const { host, party } = await start();
  party.push({ dex: 4, level: 30 }, { dex: 16, level: 10 });
  let money = 3000;
  const deposited: number[] = [];
  const withdrawn: [number, number][] = [];
  host.money = async () => money;
  host.spendMoney = async (amount) => {
    money -= amount;
    return true;
  };
  host.daycare = {
    async deposit(id) {
      deposited.push(id);
    },
    growth: async (_id, experience) => ({ dex: 16, name: "Pidgey", levels: Math.floor(experience / 100) }),
    async withdraw(id, experience) {
      withdrawn.push([id, experience]);
      return 16;
    },
  };
  await mapEntry.enterMap(host, "MAP_ROUTE5_POKEMON_DAY_CARE", 4, 6, "up");
  await settle(host);
  await go(host, /Falar com/);
  assert.match(texts(host), /Day-Care/);
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "party", purpose: "daycare" });
  host.state.vars.VAR_0x8004 = 1;
  await resumeScript(host);
  assert.match(texts(host), /cuidar do seu Pidgey/);
  assert.deepEqual(deposited, [2]);
  assert.deepEqual(host.state.daycare, { pokemonId: 2, steps: 0 });

  await go(host, /Sair para Route 5/);
  assert.ok(host.state.daycare!.steps > 0, "cada passo conta");
  await mapEntry.enterMap(host, "MAP_ROUTE5_POKEMON_DAY_CARE", 4, 6, "up");
  await settle(host);
  host.state.daycare!.steps = 250;
  await go(host, /Falar com/);
  const owe = texts(host);
  assert.match(owe, /cresceu 2/);
  assert.match(owe, /₽300/);
  await answerScript(host, 1, mapEntry);
  // o passo até o balcão também conta
  assert.deepEqual(withdrawn.map(([id]) => id), [2]);
  assert.ok(withdrawn[0]![1] >= 250);
  assert.equal(money, 2700);
  assert.equal(host.state.daycare, undefined);
  assert.match(texts(host), /de volta/);
});

test("campanha: no Ginásio de Vermilion as lixeiras abrem as travas e o Lt. Surge dá a Thunder Badge e o TM34", async () => {
  const { host, bag } = await start();
  await mapEntry.enterMap(host, "MAP_VERMILION_CITY_GYM", 5, 18, "up");
  await settle(host);
  assert.ok(!reachable(host).some((route) => /Lt\. Surge/.test(route.destination.label)), "as travas elétricas fecham o caminho");
  const can = (variable: string) => new RegExp("^Lixeira " + host.state.vars[variable] + "$");
  await travel(host, can("VAR_TEMP_0"), () => Object.keys(host.state.session.tiles ?? {}).length > 0);
  assert.match(texts(host), /primeira trava/);
  await travel(host, can("VAR_TEMP_1"), () => host.state.flags.includes("FLAG_FOUND_BOTH_VERMILION_GYM_SWITCHES"));
  assert.match(texts(host), /porta automática abriu/);
  await travel(host, /Lt\. Surge/, () => pauseOf(host)?.kind === "battle" && (pauseOf(host) as { trainer: string }).trainer === "TRAINER_LEADER_LT_SURGE");
  texts(host);
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_BADGE03_GET"));
  assert.equal(bag.get("ITEM_TM34"), 1);
  assert.match(texts(host), /Thunder Badge/);
});

test("campanha: o Capitão do S.S. Anne dá o HM01 e o navio zarpa quando o jogador desce", async () => {
  const { host, bag } = await start();
  host.state.flags.push("FLAG_GOT_SS_TICKET");
  await mapEntry.enterMap(host, "MAP_SSANNE_2F_CORRIDOR", 2, 3, "down");
  await settle(host);
  await travel(host, /Cabine do Capitão/, () => host.state.map === "MAP_SSANNE_CAPTAINS_OFFICE");
  assert.ok(host.state.flags.includes("FLAG_TRAINER_RIVAL_SS_ANNE_CHARMANDER") || host.state.flags.some((flag) => /RIVAL_SS_ANNE/.test(flag)));
  texts(host);
  await go(host, /Capitão/);
  assert.equal(bag.get("ITEM_HM01"), 1);
  assert.match(texts(host), /HM01/);
  await go(host, /Sair para o corredor/);
  await go(host, /Descer/);
  await go(host, /Sair do navio/);
  assert.equal(host.state.map, "MAP_VERMILION_CITY");
  assert.match(texts(host), /zarpou/);
});

test("campo: o veneno tira 1 de HP a cada 5 passos e a amizade conta 128 passos (field_control_avatar.c)", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE1", 12, 38, "up");
  await settle(host);
  host.state.frames = [];
  host.state.stepCounters = { poison: 0, happiness: 120 };
  const route = reachable(host).find((entry) => /Viridian City/.test(entry.destination.label));
  assert.ok(route && route.steps >= 10, "a Route 1 até Viridian tem mais de 10 passos");
  const field = { mons: [{ id: 1, name: "Pidgey", level: 5, hp: 2, poisoned: true }, { id: 2, name: "Rattata", level: 5, hp: 20, poisoned: false }], friendshipTicks: 0 };
  const walked = walk(host, route, noEncounters, field);
  assert.equal(walked.steps, 10, "desmaia no décimo passo");
  assert.deepEqual(walked.arrival, { kind: "poison", fainted: ["Pidgey"], blackout: false });
  assert.equal(field.mons[0]!.hp, 0);
  assert.equal(field.mons[1]!.hp, 20, "quem não está envenenado não perde HP");
  assert.equal(field.friendshipTicks, 1, "8 passos depois dos 120 fecham os 128 da amizade");
  assert.deepEqual(host.state.stepCounters, { poison: 0, happiness: 2 });
  await arrive(host, walked.arrival);
  assert.match(texts(host), /^Pidgey desmaiou!$/);
  assert.equal(host.state.map, "MAP_ROUTE1", "o jogador continua onde parou");
});

test("campo: a equipe toda desmaiando com o veneno faz o jogador apagar e perder dinheiro", async () => {
  const fake = await start();
  const { host } = fake;
  let lost = 0;
  host.fieldWhiteOut = async () => (lost = 120);
  await mapEntry.enterMap(host, "MAP_ROUTE1", 12, 38, "up");
  await settle(host);
  host.state.frames = [];
  const route = reachable(host).find((entry) => /Viridian City/.test(entry.destination.label))!;
  const field = { mons: [{ id: 1, name: "Pidgey", level: 5, hp: 1, poisoned: true }, { id: 2, name: "Rattata", level: 5, hp: 1, poisoned: true }], friendshipTicks: 0 };
  const walked = walk(host, route, noEncounters, field);
  assert.equal(walked.steps, 5);
  assert.deepEqual(walked.arrival, { kind: "poison", fainted: ["Pidgey", "Rattata"], blackout: true });
  await arrive(host, walked.arrival);
  assert.equal(lost, 120);
  const all = texts(host);
  assert.match(all, /Pidgey desmaiou!\nRattata desmaiou!\nAsh não tem mais Pokémon em condição de lutar! Ash entrou em pânico e perdeu ₽120…/);
  assert.equal(host.state.map, "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F", "sem Centro Pokémon marcado, volta para casa");
});

test("encontros: Bicycle, Cleanse Tag, Stench/Illuminate e Repel mudam a chance como no wild_encounter.c", () => {
  const world = loadWorld();
  const route = world.maps.MAP_ROUTE1!;
  const grass = route.cells.find((cell) => ((cell >> 9) & 7) === 1)!;
  const fresh = () => ({ ...newGame(), encounter: { steps: 50, buff: 0, prevBehavior: grass & 0x1ff } });
  // dado 300 de 1600: a Route 1 tem taxa 21 (336 de 1600), então passa só sem nada que diminua a chance
  const dice: Rng = { next32: () => 300 } as Rng;
  assert.ok(encounterStep(route, grass, fresh(), dice));
  assert.equal(encounterStep(route, grass, fresh(), dice, { biking: true }), null, "de Bicycle: 80% (268)");
  assert.equal(encounterStep(route, grass, fresh(), dice, { lead: { heldItem: "cleanse-tag" } }), null, "Cleanse Tag: 2/3 (224)");
  assert.equal(encounterStep(route, grass, fresh(), dice, { lead: { ability: "stench" } }), null, "Stench: metade (168)");
  const high: Rng = { next32: () => 500 } as Rng;
  assert.equal(encounterStep(route, grass, fresh(), high), null);
  assert.ok(encounterStep(route, grass, fresh(), high, { lead: { ability: "illuminate" } }), "Illuminate: dobra (672)");

  const repelled = fresh();
  repelled.vars.VAR_REPEL_STEP_COUNT = 100;
  repelled.encounter.buff = 40;
  assert.equal(encounterStep(route, grass, repelled, dice, { repelLevel: 10 }), null, "mais fraco que o primeiro da equipe foge do Repel");
  assert.equal(repelled.encounter.buff, 0, "com Repel o acúmulo zera");
  const wild = encounterStep(route, grass, repelled, dice, { repelLevel: 2 });
  assert.ok(wild && wild.level >= 2, "do mesmo nível ou mais forte passa");
});

test("campo: o Repel gasta um por passo e avisa quando acaba", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE1", 12, 38, "up");
  await settle(host);
  host.state.frames = [];
  host.state.vars.VAR_REPEL_STEP_COUNT = 3;
  const route = reachable(host).find((entry) => /Viridian City/.test(entry.destination.label))!;
  const walked = walk(host, route, noEncounters);
  assert.equal(walked.steps, 3);
  assert.deepEqual(walked.arrival, { kind: "repel" });
  assert.equal(host.state.vars.VAR_REPEL_STEP_COUNT, 0);
  await arrive(host, walked.arrival);
  assert.match(texts(host), /efeito do Repel acabou/);
});

test("VS Seeker: carrega com 100 passos, quem foi vencido levanta a mão e a revanche usa o time da fase certa", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE3", 17, 5, "up");
  await settle(host);
  host.state.frames = [];
  host.state.flags.push("FLAG_GOT_VS_SEEKER", "FLAG_TRAINER_YOUNGSTER_BEN");
  const accept: Rng = { next32: () => 50 } as Rng;
  host.state.vsSeekerSteps = 40;
  assert.deepEqual(useVsSeeker(host, accept), { kind: "not-charged", steps: 60 });
  for (let i = 0; i < 70; i++) vsSeekerStep(host.state, true);
  assert.equal(host.state.vsSeekerSteps, 100, "a bateria para em 100");
  assert.deepEqual(useVsSeeker(host, accept), { kind: "rematch", trainers: ["Youngster Ben"] });
  assert.equal(host.state.vsSeekerSteps, 0, "usar descarrega");
  assert.deepEqual(host.state.session.rematches, { obj9: 1 });
  assert.ok(reachable(host).some((route) => route.destination.label.endsWith("‼️")), "quem quer revanche aparece marcado no menu");

  await arrive(host, { kind: "talk", object: "obj9" });
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "TRAINER_YOUNGSTER_BEN_2", early: false, single: true });
  assert.match(texts(host), /bermuda/);
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_TRAINER_YOUNGSTER_BEN_2"));
  assert.deepEqual(host.state.session.rematches, {}, "depois da revanche ele abaixa a mão");
  assert.equal(host.state.script, undefined);

  // sem o VS Seeker marcar, só a fala de depois da batalha
  host.state.frames = [];
  await arrive(host, { kind: "talk", object: "obj9" });
  assert.equal(pauseOf(host), undefined);
  assert.match(texts(host), /PC do Centro Pokémon/);

  // a próxima fase (BEN_3) só abre depois de Fuchsia: antes disso a revanche repete o time do BEN_2
  assert.equal(nextRematchTier(host.state, "TRAINER_YOUNGSTER_BEN"), 3);
  assert.equal(rematchTrainer(host.state, "TRAINER_YOUNGSTER_BEN"), "TRAINER_YOUNGSTER_BEN_2");
  host.state.flags.push("FLAG_WORLD_MAP_FUCHSIA_CITY");
  assert.equal(rematchTrainer(host.state, "TRAINER_YOUNGSTER_BEN"), "TRAINER_YOUNGSTER_BEN_3");
});

test("VS Seeker: fora das rotas e cidades (e na Viridian Forest) o Oak avisa que não é hora, sem gastar a bateria", async () => {
  const { host } = await start();
  host.abilities = { moves: {}, rods: [], items: ["vs-seeker"] };
  host.state.vsSeekerSteps = 100;
  for (const [map, x, y] of [["MAP_MT_MOON_1F", 14, 35], ["MAP_VIRIDIAN_FOREST", 2, 60], ["MAP_PEWTER_CITY_GYM", 6, 12]] as const) {
    await mapEntry.enterMap(host, map, x, y, "up");
    assert.deepEqual(useVsSeeker(host, { next32: () => 50 } as Rng), { kind: "not-here" }, map);
    assert.ok(!fieldActions(host).some((action) => action.key === "f:vs-seeker"), map);
  }
  assert.equal(host.state.vsSeekerSteps, 100);
  await mapEntry.enterMap(host, "MAP_ROUTE3", 17, 5, "up");
  assert.ok(fieldActions(host).some((action) => action.key === "f:vs-seeker"));
});

test("VS Seeker: as revanches param de valer depois de 100 passos e ninguém aceita com o dado baixo", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE3", 17, 5, "up");
  await settle(host);
  host.state.flags.push("FLAG_GOT_VS_SEEKER", "FLAG_TRAINER_YOUNGSTER_BEN", "FLAG_TRAINER_LASS_JANICE", "FLAG_TRAINER_BUG_CATCHER_COLTON");
  host.state.vsSeekerSteps = 100;
  assert.deepEqual(useVsSeeker(host, { next32: () => 29 } as Rng), { kind: "not-ready" }, "abaixo de 30 ninguém quer (70% de aceitar)");
  host.state.vsSeekerSteps = 100;
  const result = useVsSeeker(host, { next32: () => 99 } as Rng);
  assert.equal(result.kind, "rematch");
  assert.equal(Object.keys(host.state.session.rematches ?? {}).length, 3);
  for (let i = 0; i < 99; i++) assert.equal(vsSeekerStep(host.state, true), false);
  assert.equal(vsSeekerStep(host.state, true), true);
  assert.equal(host.state.session.rematches, undefined);
  await mapEntry.enterMap(host, "MAP_ROUTE3", 17, 30, "up");
  host.state.vsSeekerSteps = 100;
  assert.deepEqual(useVsSeeker(host, { next32: () => 99 } as Rng), { kind: "no-one" }, "longe de todo mundo");
});

test("setas: seguindo em frente até a porta, o tapete de saída ou a divisa do mapa, o jogador para e o jogo pergunta se é para passar", async () => {
  const { host } = await start();
  const arrow = (facing: string) => menuRoutes(host, () => false).find((route) => route.destination.key === "e:" + facing)!;
  // "Sim" na pergunta: o destino do menu da passagem que ficou bem à frente
  const pass = async () => {
    const passage = host.state.session.passage;
    assert.ok(passage, "a seta deixou a pergunta da passagem");
    assert.deepEqual([passage.x, passage.y], [host.state.player.x, host.state.player.y]);
    const route = menuRoutes(host, () => true).find((entry) => entry.destination.key === passage.key)!;
    await arrive(host, walk(host, route, noEncounters).arrival);
  };
  await mapEntry.enterMap(host, "MAP_ROUTE1", 12, 3, "up");
  await settle(host);
  const north = arrow("up");
  assert.equal(north.destination.label, "Andar para o norte → Viridian City");
  const walked = walk(host, north, noEncounters);
  assert.equal(walked.arrival.kind, "ask");
  await arrive(host, walked.arrival);
  assert.equal(host.state.map, "MAP_ROUTE1", "a seta para o norte para na divisa sem passar");
  assert.match(host.state.session.passage!.label, /Viridian City/);
  await pass();
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY", "com o Sim chega em Viridian");
  await mapEntry.enterMap(host, "MAP_VIRIDIAN_CITY", 26, 27, "up");
  await settle(host);
  const door = arrow("up");
  assert.equal(door.goal.arrival.kind, "ask", "bem de frente para a porta, andar para cima pergunta antes de entrar");
  await arrive(host, walk(host, door, noEncounters).arrival);
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY", "parou na frente da porta");
  await pass();
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F");
  await mapEntry.enterMap(host, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", 7, 6, "down");
  await settle(host);
  const out = arrow("down");
  assert.match(out.destination.label, /→ Sair para Viridian City$/);
  await arrive(host, walk(host, out, noEncounters).arrival);
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", "parou antes de sair pelo tapete");
  await pass();
  assert.equal(host.state.map, "MAP_VIRIDIAN_CITY", "com o Sim sai pelo tapete");
  await mapEntry.enterMap(host, "MAP_VIRIDIAN_CITY", 26, 31, "left");
  await settle(host);
  assert.equal(arrow("left").goal.arrival.kind, "none", "andando para o lado, a porta não puxa o jogador");
});

test("menu: nomes repetidos ganham um número na ordem do mapa (portas pelo lugar delas, um em cima do outro de cima para baixo) e no menu só contam os que estão na tela", () => {
  const world = loadWorld();
  const at = (map: string) => {
    const state = newGame();
    const warp = world.maps[map]!.warps[0]!;
    state.map = map;
    state.player = { ...state.player, x: warp.x, y: warp.y };
    return { world, state, rivalName: "Blue" };
  };
  const middle = (points: { x: number }[]) => points.reduce((sum, point) => sum + point.x, 0) / points.length;
  // as duas entradas da área 3 não têm x próprio: antes saíam na ordem dos warps
  const safari = reachable(at("MAP_SAFARI_ZONE_NORTH")).filter((route) => /^Entrar: Safari Zone \(área 3\)/.test(route.destination.label));
  const left = safari.find((route) => / 1$/.test(route.destination.label))!;
  const right = safari.find((route) => / 2$/.test(route.destination.label))!;
  assert.equal(left.destination.index, 1);
  assert.ok(middle(left.destination.targets) < middle(right.destination.targets));
  // no Mt. Moon as duas Garotas estão longe uma da outra na vertical
  const moon = reachable(at("MAP_MT_MOON_1F")).filter((route) => /^Falar com Garota/.test(route.destination.label));
  const top = moon.find((route) => route.destination.label === "Falar com Garota 1")!;
  const bottom = moon.find((route) => route.destination.label === "Falar com Garota 2")!;
  assert.ok(top.destination.targets[0]!.y < bottom.destination.targets[0]!.y);
  // na tela só um dos dois Garotos da Viridian Forest: sem número
  const forest = at("MAP_VIRIDIAN_FOREST");
  const boys = reachable(forest).filter((route) => /^Falar com Garoto/.test(route.destination.label));
  assert.equal(boys.length, 2);
  const cut = (boys[0]!.destination.targets[0]!.x + boys[1]!.destination.targets[0]!.x) / 2;
  const seen = menuRoutes(at("MAP_VIRIDIAN_FOREST"), (x) => x < cut).filter((route) => /^Falar com Garoto/.test(route.destination.label));
  assert.deepEqual(seen.map((route) => route.destination.label), ["Falar com Garoto"]);
});

test("White Flute e Black Flute: +50% e metade na chance de encontro, até trocar de mapa (ApplyFluteEncounterRateMod, ClearTempFieldEventData)", () => {
  const world = loadWorld();
  const route = world.maps.MAP_ROUTE1!;
  const grass = route.cells.find((cell) => ((cell >> 9) & 7) === 1)!;
  const fresh = (flag?: string) => ({ ...newGame(), encounter: { steps: 50, buff: 0, prevBehavior: grass & 0x1ff }, ...(flag ? { flags: [flag] } : {}) });
  // Route 1: taxa 21 (336 de 1600); White Flute 504, Black Flute 168
  const at = (value: number): Rng => ({ next32: () => value }) as Rng;
  assert.equal(encounterStep(route, grass, fresh(), at(400)), null);
  assert.ok(encounterStep(route, grass, fresh(WHITE_FLUTE_FLAG), at(400)), "White Flute: 504");
  assert.ok(encounterStep(route, grass, fresh(), at(300)));
  assert.equal(encounterStep(route, grass, fresh(BLACK_FLUTE_FLAG), at(300)), null, "Black Flute: 168");
  const state = fresh(WHITE_FLUTE_FLAG);
  resetMapData(state, "MAP_VIRIDIAN_CITY", world.maps.MAP_VIRIDIAN_CITY);
  assert.ok(!state.flags.includes(WHITE_FLUTE_FLAG));
});

test("Rock Smash: a Cleanse Tag e as flautas mudam a chance e o Repel afasta os mais fracos (RockSmashWildEncounter, WILD_CHECK_REPEL)", () => {
  const world = loadWorld();
  const map = world.maps.MAP_ROCK_TUNNEL_B1F!;
  // taxa 50: 800 de 1600; com a Cleanse Tag 533; o dado 600, o espaço 0 (Geodude 5-20) e o nível 5 + 10
  const dice = (...values: number[]) => () => values.shift() ?? 0;
  const party = (overrides: { heldItem?: string | null; level?: number } = {}) => [{ level: overrides.level ?? 10, heldItem: overrides.heldItem ?? null }];
  assert.deepEqual(rockSmashRoll(map, newGame(), party(), dice(600, 0, 10)), { species: "SPECIES_GEODUDE", level: 15 });
  assert.equal(rockSmashRoll(map, newGame(), party({ heldItem: "cleanse-tag" }), dice(600, 0, 10)), null, "Cleanse Tag: 2/3");
  assert.equal(rockSmashRoll(map, { ...newGame(), flags: ["FLAG_SYS_BLACK_FLUTE_ACTIVE"] }, party(), dice(600, 0, 10)), null, "Black Flute: metade");
  const repelled = newGame();
  repelled.vars.VAR_REPEL_STEP_COUNT = 50;
  assert.equal(rockSmashRoll(map, repelled, party({ level: 30 }), dice(600, 0, 10)), null, "nível 15 contra o primeiro da equipe no 30");
  assert.deepEqual(rockSmashRoll(map, repelled, party({ level: 15 }), dice(600, 0, 10)), { species: "SPECIES_GEODUDE", level: 15 });
});

test("cooldown dos encontros: a White Flute encurta a espera de passos e a Black Flute dobra (HandleWildEncounterCooldown)", () => {
  const world = loadWorld();
  const route = world.maps.MAP_ROUTE1!;
  const grass = route.cells.find((cell) => ((cell >> 9) & 7) === 1)!;
  // Route 1: taxa 21, espera de 6 passos; White Flute 3, Black Flute 12. O dado alto não dá encontro: só conta o passo da espera
  const stepsAfter = (steps: number, flags: string[] = []) => {
    const state = { ...newGame(), flags };
    state.encounter = { steps, buff: 0, prevBehavior: grass & 0x1ff };
    encounterStep(route, grass, state, noEncounters);
    return state.encounter.steps;
  };
  assert.equal(stepsAfter(3), 4, "sem flauta o 4º passo ainda está na espera");
  assert.equal(stepsAfter(3, ["FLAG_SYS_WHITE_FLUTE_ACTIVE"]), 3, "com a White Flute a espera de 3 passos já passou");
  assert.equal(stepsAfter(6), 6, "sem flauta a espera de 6 passos já passou");
  assert.equal(stepsAfter(6, ["FLAG_SYS_BLACK_FLUTE_ACTIVE"]), 7, "com a Black Flute a espera é de 12 passos");
});

test("whiteout: FieldCB_RushInjuredPokemonToCenter e EventScript_AfterWhiteOutHeal/MomHeal (field_screen_effect.c:387, white_out.inc)", async () => {
  const said = (host: ScriptHost) => host.state.frames.map((frame) => frame.text).join("\n");
  const center = (await start()).host;
  center.state.respawn = "HEAL_LOCATION_PEWTER_CITY";
  center.state.frames = [];
  await whiteOut(center);
  assert.match(said(center), /correu para um Centro Pokémon, protegendo os Pokémon exaustos e desmaiados/);
  assert.match(said(center), /Primeiro, você deve restaurar a saúde dos seus Pokémon/);
  assert.match(said(center), /comprar algumas Potions/, "antes da insígnia do Brock (EventScript_AfterWhiteOutHealMsgPreBrock)");
  const later = (await start()).host;
  later.state.respawn = "HEAL_LOCATION_PEWTER_CITY";
  later.state.flags.push("FLAG_DEFEATED_BROCK");
  later.state.frames = [];
  await whiteOut(later);
  assert.doesNotMatch(said(later), /Potions/);
  assert.match(said(later), /Esperamos que você se saia bem!/);
  const home = (await start()).host;
  home.state.frames = [];
  await whiteOut(home);
  assert.equal(home.state.map, "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F");
  assert.match(said(home), /correu de volta para casa/);
  assert.match(said(home), /a energia dos Pokémon é medida em HP/);
});

test("VS Seeker: o passo em que a carga acaba roda o EventScript_VsSeekerChargingDone e para o resto (TryStartStepCountScript, field_control_avatar.c:660)", async () => {
  const { host } = await start();
  await mapEntry.enterMap(host, "MAP_ROUTE1", 12, 38, "up");
  await settle(host);
  host.state.stepCounters = { poison: 3, happiness: 0 };
  host.state.session.vsCharge = 99;
  host.state.vars.VAR_REPEL_STEP_COUNT = 10;
  host.state.daycare = { pokemonId: 9, steps: 0 } as NonNullable<typeof host.state.daycare>;
  const route = reachable(host).find((entry) => /Viridian City/.test(entry.destination.label))!;
  const field = { mons: [{ id: 1, name: "Pidgey", level: 5, hp: 20, poisoned: true }], friendshipTicks: 0, hasVsSeeker: true };
  walk(host, { ...route, path: route.path.slice(0, 2), steps: 1 }, noEncounters, field);
  assert.equal(host.state.session.vsCharge, undefined, "a carga acabou");
  assert.equal(host.state.stepCounters.poison, 3, "o veneno não conta esse passo");
  assert.equal(host.state.vars.VAR_REPEL_STEP_COUNT, 10, "nem o Repel");
  assert.equal(host.state.daycare.steps, 0, "nem a Day-Care da Route 5 (ShouldEggHatch)");
  assert.equal(host.state.stepCounters.happiness, 1, "a amizade conta antes (UpdateHappinessStepCounter)");
});
