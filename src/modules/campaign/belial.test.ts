import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { BELIAL_CAVE, BELIAL_TRAINER, belialData, MAROGHOST_DEX } from "../../domain/belial.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { paths } from "../../shared/paths.js";
import { battleAction, continueIntro } from "../battle/BattleService.js";
import { findTrainers, npcBattleView, restoreNpc, startNpcBattle, trainerCatalog, trainerTitle } from "../battle/npcBattle.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { belialPassage } from "./belial.js";
import { withEdition } from "./edition.js";
import { arrive, mapEntry, menuRoutes, reachable, resumeScript, search, walk } from "./engine.js";
import { journeyPlaces, placeByKey } from "./journey.js";
import { loadTiles, type ScriptHost } from "./script.js";
import { newGame, type CampaignState } from "./state.js";
import { cellAt, cellCollision, liveCell, loadWorld } from "./world.js";

const never: Rng = { next32: () => 0xffffffff - 1 } as Rng;
const world = loadWorld();
const data = await GameData.load();
const LAVENDER = "MAP_LAVENDER_TOWN";
const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.parse("2026-12-23T15:00:00Z");

function host(options: { mons?: number; now?: { at: number } } = {}): ScriptHost {
  const state = newGame();
  return {
    world,
    state,
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    clock: () => options.now?.at ?? NOON,
    itemName: (constant) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => assert.fail("o Belial não tira dinheiro"),
    party: async () => Array.from({ length: options.mons ?? 2 }, (_, id) => ({ id, dex: 25, level: 30, fainted: false })),
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

const { passage, warp } = belialData().lavender;
const open = (player: ScriptHost) => !cellCollision(liveCell(world.maps[LAVENDER]!, player.state.session.tiles, passage.x, passage.y)!);
const texts = (player: ScriptHost) => player.state.frames.map((frame) => frame.text).join("\n");
const enterLavender = (player: ScriptHost) => mapEntry.enterMap(player, LAVENDER, 21, 13, "right");

async function go(player: ScriptHost, key: string): Promise<void> {
  const route = reachable(player).find((entry) => entry.destination.key === key);
  assert.ok(route, key + " fora do alcance: " + reachable(player).map((entry) => entry.destination.key).join(" "));
  await arrive(player, walk(player, route, never).arrival);
}

/** Da caverna até a frente do Belial, que vê o jogador e puxa a batalha. */
async function meet(player: ScriptHost): Promise<void> {
  await mapEntry.enterMap(player, BELIAL_CAVE, 3, 117, "up");
  await go(player, "o:LOCALID_SLIDEDEX_BELIAL");
}

test("Lavender: só a parede de pedra é diferente, e com a pedra na frente ninguém passa", async () => {
  const town = world.maps[LAVENDER]!;
  assert.deepEqual([town.width, town.height, town.warps.length], [35, 20, 7]);
  const player = host();
  player.state.vars.SLIDEDEX_BELIAL_DAY = "2026-12-23";
  await enterLavender(player);
  assert.equal(open(player), false);
  const found = search(player);
  assert.ok([...found.nodes.values()].every((node) => node.x < passage.x), "ninguém passa da pedra");
  assert.equal(belialPassage(player.state, NOON), 2);
  assert.equal(loadTiles(world, newGame(), town)?.[passage.x + "," + passage.y]?.collision, 0, "vista de longe (rotas vizinhas), a parede aberta");
});

test("Lavender desde a primeira visita: a parede deixa entrar, e o caminho da hack leva à porta escondida", async () => {
  const player = host();
  await enterLavender(player);
  assert.equal(open(player), true);
  const steps = search(player).dist.get([...search(player).nodes].find(([, node]) => node.x === warp.x && node.y === warp.y)![0]);
  assert.equal(steps, 92, "o labirinto da ROM");
  assert.ok(!menuRoutes(player, () => true).some((route) => route.destination.key.includes(BELIAL_CAVE)), "a porta não entra no menu de longe");
  const right = menuRoutes(player, () => true).find((route) => route.destination.key === "e:right")!;
  assert.deepEqual([right.goal.x, right.goal.y, right.steps], [23, 13, 2], "a seta só segue em linha reta");
  player.state.player = { x: 33, y: 10, facing: "up", elevation: 3 };
  assert.ok(menuRoutes(player, () => true).some((route) => route.destination.key.includes(BELIAL_CAVE)), "de perto ela aparece");
  await go(player, "w:" + BELIAL_CAVE + "#0");
  assert.deepEqual([player.state.map, player.state.player.x, player.state.player.y], [BELIAL_CAVE, 3, 117]);
});

test("no LeafGreen a porta escondida também leva à caverna, e ela continua fora das listas", async () => {
  const leaf = withEdition(world, "leafgreen");
  const player = { ...host(), world: leaf };
  await enterLavender(player);
  player.state.player = { x: 33, y: 10, facing: "up", elevation: 3 };
  await go(player, "w:" + BELIAL_CAVE + "#0");
  assert.equal(player.state.map, BELIAL_CAVE);
  await go(player, "b:0");
  assert.match(texts(player), /Lucifer/);
  assert.ok(!Object.keys(leaf.maps).includes(BELIAL_CAVE));
});

test("a caverna: sem volta, com a placa em latim e em português, e só a passagem leva até ela", async () => {
  const player = host();
  await mapEntry.enterMap(player, BELIAL_CAVE, 3, 117, "up");
  assert.ok(!reachable(player).some((route) => route.destination.key.includes(LAVENDER)), "não dá para sair por onde entrou");
  await go(player, "b:0");
  assert.match(texts(player), /Quomodo cecidisti de caelo, Lucifer[\s\S]*Como caíste do céu, Lúcifer/);
  assert.ok(!Object.keys(world.maps).includes(BELIAL_CAVE), "o site e a viagem não listam a caverna");
  assert.ok(!journeyPlaces(player).some((place) => place.map === BELIAL_CAVE));
  assert.equal(placeByKey(player, "p:" + BELIAL_CAVE.replace(/^MAP_/, "") + ":3:50"), undefined);
  assert.equal(placeByKey(player, "p:LAVENDER_TOWN:33:8"), undefined, "nem o ponto marcado atravessa a parede");
});

test("vencer: ele fala a frase final, a saída dá na Route 10 e a pedra fecha o caminho até o dia seguinte", async () => {
  const now = { at: NOON };
  const player = host({ now });
  await meet(player);
  const pause = player.state.script?.pause;
  assert.ok(pause?.kind === "battle" && pause.trainer === BELIAL_TRAINER && pause.early, "a batalha não leva dinheiro nem ao Centro");
  assert.match(texts(player), /Da mihi anima tua/);
  assert.equal(player.state.frames.at(-1)?.speaker?.name, "Belial");
  player.state.frames = [];
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await resumeScript(player);
  assert.ok(!player.state.script);
  assert.equal(player.state.map, BELIAL_CAVE);
  await go(player, "o:LOCALID_SLIDEDEX_BELIAL");
  assert.match(texts(player), /Animam tuam mea est[\s\S]*no inferno/);
  player.state.frames = [];
  await go(player, "w:MAP_ROUTE10#1");
  assert.equal(player.state.map, "MAP_ROUTE10");
  await enterLavender(player);
  assert.equal(open(player), false);
  assert.ok(player.state.session.tiles?.[passage.x + "," + passage.y], "a pedra aparece");
  now.at += DAY;
  await enterLavender(player);
  assert.equal(open(player), true);
  await meet(player);
  assert.ok(player.state.script, "no outro dia ele luta de novo");
});

for (const outcome of [2, 3, 9]) {
  test("perder (" + outcome + "): a cena, o Centro de Lavender, e o save continua como estava", async () => {
    const player = host();
    await meet(player);
    player.state.frames = [];
    const before = structuredClone(player.state) as CampaignState;
    player.state.vars.SLIDEDEX_BATTLE_OUTCOME = outcome;
    await resumeScript(player);
    assert.deepEqual(player.state.script?.pause, { kind: "cutscene", scene: "belial" });
    await resumeScript(player);
    assert.equal(player.state.script, undefined);
    assert.equal(player.state.map, "MAP_LAVENDER_TOWN_POKEMON_CENTER_1F");
    assert.ok(cellAt(world.maps[player.state.map]!, player.state.player.x, player.state.player.y) !== undefined && search(player).nodes.size > 10, "acorda num lugar livre");
    assert.match(texts(player), /Ash acordou no Centro Pokémon de Lavender/);
    // o que muda: onde o jogador está (e o último Centro, que é este) e o dia da tentativa
    const kept = ({ flags, pcItems, objectPerm, badges, hallOfFame }: CampaignState & { badges?: unknown }) => ({ flags: flags.filter((flag) => !flag.startsWith("FLAG_TEMP_")).sort(), pcItems, objectPerm: Object.keys(objectPerm), badges, hallOfFame });
    assert.deepEqual(kept(player.state), kept(before));
    assert.equal(belialPassage(player.state, NOON), 2);
    assert.equal(belialPassage(player.state, NOON + DAY), 1);
    await go(player, "w:" + LAVENDER + "#1");
    assert.equal(player.state.map, LAVENDER, "nada fica travado");
    assert.equal(open(player), false);
  });
}

test("com um Pokémon só ele não chama, e dá para sair pelo fim da caverna", async () => {
  const player = host({ mons: 1 });
  await meet(player);
  assert.equal(player.state.script, undefined);
  assert.match(texts(player), /pelo menos 2 Pokémon/);
  assert.equal(player.state.vars.SLIDEDEX_BELIAL_DAY, undefined, "não conta como a batalha do dia");
  player.state.frames = [];
  await go(player, "w:MAP_ROUTE10#1");
  assert.equal(player.state.map, "MAP_ROUTE10");
});

test("a equipe é a da ROM, e nem o Belial nem o Maroghost aparecem em busca ou lista", async () => {
  const cat = await trainerCatalog();
  const belial = cat.trainer("firered-leafgreen", BELIAL_TRAINER)!;
  assert.equal(await trainerTitle("firered-leafgreen", belial), "Colecionador Belial");
  assert.deepEqual(belial.party.map((mon) => [mon.speciesName, mon.level, mon.heldItem, ...mon.moves!]), [
    ["houndoom", 100, "leftovers", "guillotine", "flamethrower", "flame-wheel", "night-shade"],
    ["entei", 100, "leftovers", "earthquake", "guillotine", "psycho-boost", "fissure"],
    ["maroghost", 100, "leftovers", "shadow-ball", "psychic", "dream-eater", "hypnosis"],
    ["gengar", 100, "leftovers", "hypnosis", "night-shade", "nightmare", "curse"],
    ["charizard", 100, "leftovers", "flamethrower", "flame-wheel", "fly", "guillotine"],
    ["mewtwo", 100, "leftovers", "transform", "psychic", "surf", "guillotine"],
  ]);
  const maroghost = data.species(MAROGHOST_DEX)!;
  assert.deepEqual([maroghost.displayName, maroghost.types, ...Object.values(maroghost.baseStats)], ["Maroghost", ["ghost", "dark"], 255, 255, 255, 255, 255, 255]);
  assert.equal(data.species("maroghost"), undefined);
  assert.equal(data.species(String(MAROGHOST_DEX)), undefined);
  assert.ok(!data.allSpecies.some((species) => species.dex === MAROGHOST_DEX));
  const sprites = await SpriteRepository.load();
  assert.equal(sprites.getPokemon("maroghost"), undefined);
  assert.equal(sprites.size, 386);
  assert.ok(!cat.version("firered-leafgreen").trainers.some((trainer) => trainer.id === BELIAL_TRAINER));
  // a Julia da Route 8, que a hack trocou, continua a do jogo
  assert.equal(cat.trainer("firered-leafgreen", "TRAINER_LASS_JULIA")!.party[0]!.speciesName, "clefairy");
  assert.ok(!(await findTrainers("firered-leafgreen", "belial")).length);
});

async function battleContainer(levels: number[], money: number) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const seen: number[] = [];
  const ends: { victory: boolean; blackout: boolean; outcome?: number }[] = [];
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, pokedex: { markSeen: async (_: string, mons: (number | { species: number })[]) => void seen.push(...mons.map((mon) => (typeof mon === "number" ? mon : mon.species))), get: async () => ({ seen: new Set(), caught: new Set() }), markCaught: async () => {} }, campaigns: { get: async () => ({ state: { ...newGame(), battle: { kind: "trainer", early: true } } }), badges: async () => Array.from({ length: 8 }, () => true), noteBattle: async (_: string, end: (typeof ends)[number]) => void ends.push(end) } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  for (const [index, level] of levels.entries()) {
    const mon = createPokemon(data, { species: [9, 6, 3, 150, 249, 384][index]!, level, versionGroup: "firered-leafgreen", otId: (2 << 16) | 1, shiny: false }, seededRng(7 + index));
    await game.addPokemon("u1", mon, null);
  }
  await trainers.earn("u1", money - ((await trainers.find("u1"))?.money ?? 0));
  return { container, seen, ends };
}

test("a batalha de verdade: perder não tira dinheiro, itens nem Pokémon, e a equipe volta curada", { skip: !existsSync(paths.resolve("assets/battle")) }, async () => {
  const { container, seen, ends } = await battleContainer([5, 6], 54321);
  const belial = (await trainerCatalog()).trainer("firered-leafgreen", BELIAL_TRAINER)!;
  const snapshotOf = async () => (await container.pokemon.party("u1")).map(({ id, data: mon }) => ({ id, species: mon.species, level: mon.level, exp: mon.experience, item: mon.heldItem, moves: mon.moves.map((slot) => slot.move) }));
  const before = await snapshotOf();
  const bag = await container.bag.get("u1");
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: belial, early: true, seed: 0x666, field: { background: "cave", environment: "cave" } });
  assert.ok("row" in started, JSON.stringify(started));
  assert.match(started.row.log.join("\n"), /Da mihi anima tua… Eu… quero… a sua… alma…/);
  assert.ok(await continueIntro(container, "u1"));
  for (let turn = 0; turn < 60 && (await container.battles.get("u1")); turn++) {
    const row = (await container.battles.get("u1"))!;
    const { view } = npcBattleView(restoreNpc(container, row.state), row.state);
    if (view.awaiting === "action") await battleAction(container, "u1", { kind: "target", index: 0, target: view.foe.hp > 0 ? "foe" : "foe2" });
    else await battleAction(container, "u1", { kind: "send", partyIndex: view.party.find((mon) => !mon.active && mon.hp > 0)?.partyIndex ?? 0 });
  }
  assert.equal(await container.battles.get("u1"), undefined, "a batalha acabou");
  assert.deepEqual([ends.length, ends[0]?.victory, ends[0]?.blackout, ends[0]?.outcome], [1, false, false, 2]);
  assert.equal((await container.trainers.find("u1"))!.money, 54321);
  assert.deepEqual(await container.bag.get("u1"), bag);
  assert.deepEqual(await snapshotOf(), before);
  for (const { data: mon } of await container.pokemon.party("u1")) assert.ok(mon.hp === undefined || mon.hp === null || mon.hp > 0, "curado");
  assert.ok(!seen.includes(MAROGHOST_DEX), "o Maroghost não entra na Pokédex");
});
