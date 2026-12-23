import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { paths } from "../../../shared/paths.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { arrive, mapEntry, menuRoutes, reachable, resumeScript, settle, sightLines, spottedBy, walk } from "../engine.js";
import { hasFlag, setFlag, startScript, type FieldParty, type ScriptHost } from "../script.js";
import "../service.js";
import type { Session } from "../service.js";
import { TRAINER_TOWER_MAX_TIME } from "../trainerTower.js";
import { cellCollision } from "../world.js";
import { choose, host, mon, pauseOf, texts, world } from "./frontierKit.js";
import { frontierData, frontierSpeech } from "./frontierData.js";
import { hillRecords, hillRecordsScreen } from "./hillRecordsScreen.js";
import { hillData, hillPrize, hillState, inHillChallenge } from "./trainerHill.js";

const ENTRANCE = "MAP_TRAINER_HILL_ENTRANCE";
const ROOF = "MAP_TRAINER_HILL_ROOF";
const ELEVATOR = "MAP_TRAINER_HILL_ELEVATOR";
const floorOf = (floor: number) => "MAP_TRAINER_HILL_" + (floor + 1) + "F";
const MODES = ["Dupla normal", "Dupla variada", "Dupla única", "Dupla expert"];
const MINUTE = 60_000;
const OWNER = "TrainerHill_Roof_EventScript_Owner";
const quiet: Rng = { next32: () => 0xfffffffe };
const field = { mons: [1, 2].map((id) => ({ id, name: "#" + id, level: 50, hp: 10, maxHp: 10 })), friendly: () => undefined } as unknown as FieldParty;

type Player = ScriptHost & { heals: number; now: number; bag: string[] };

async function visit(party?: Parameters<typeof host>[0]): Promise<Player> {
  const player = Object.assign(host(party), { now: 1_000_000, bag: [] as string[] });
  player.clock = () => player.now;
  player.addItem = async (item) => player.bag.push(item) > 0;
  setFlag(player.state, "FLAG_SYS_GAME_CLEAR");
  await mapEntry.enterMap(player, ENTRANCE, 9, 14, "up");
  await settle(player);
  return player;
}

/** Anda até o destino do menu e resolve o que acontece no caminho. */
async function go(player: ScriptHost, key: string): Promise<void> {
  const routes = reachable(player);
  const route = routes.find((entry) => entry.destination.key.startsWith(key));
  assert.ok(route, "sem " + key + " em " + player.state.map + ": " + routes.map((entry) => entry.destination.key).join(", "));
  player.state.frames = [];
  await arrive(player, walk(player, route, quiet, field).arrival);
  await settle(player);
}

async function start(mode = 0, party?: Parameters<typeof host>[0]): Promise<Player> {
  const player = await visit(party);
  await go(player, "w:" + floorOf(0));
  await choose(player, "Sim");
  await choose(player, "Sim");
  await choose(player, MODES[mode]!);
  assert.equal(pauseOf(player), undefined);
  return player;
}

const hillOf = (player: ScriptHost) => {
  const pause = pauseOf(player);
  assert.ok(pause?.kind === "battle" && pause.hill, "esperava a batalha: " + JSON.stringify(pause) + " em " + player.state.map);
  return pause.hill;
};

async function finish(player: ScriptHost, outcome: number): Promise<void> {
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = outcome;
  await resumeScript(player);
  await settle(player);
}

/** Sobe até o terraço, vencendo quem aparecer. */
async function climb(player: ScriptHost): Promise<string[]> {
  const beaten: string[] = [];
  for (let turn = 0; turn < 40 && player.state.map !== ROOF; turn++) {
    if (pauseOf(player)?.kind === "battle") {
      beaten.push(...hillOf(player).foes.map((foe) => foe.name));
      await finish(player, 1);
      continue;
    }
    const floor = Number(/(\d)F$/.exec(player.state.map)?.[1] ?? 0);
    await go(player, "w:" + (floor === 4 ? ROOF : floorOf(floor)));
  }
  assert.equal(player.state.map, ROOF, "preso em " + player.state.map);
  return beaten;
}

async function talk(player: ScriptHost, script: string, object = "obj1"): Promise<string> {
  player.state.frames = [];
  player.state.vars.VAR_LAST_TALKED = object;
  await startScript(player, script, mapEntry, { id: object } as never);
  await settle(player);
  return texts(player);
}

test("Trainer Hill: os 16 andares têm os dois treinadores no chão livre, e um bloco em que os dois veem o jogador", () => {
  const { modes } = hillData();
  const { classes } = frontierData();
  assert.deepEqual(modes.map((floors) => floors.length), [4, 4, 4, 4]);
  modes.forEach((floors, mode) =>
    floors.forEach((_, floor) => {
      const player = host();
      hillState(player.state).mode = mode;
      player.state.vars.VAR_TRAINER_HILL_IS_ACTIVE = 1;
      player.state.map = floorOf(floor);
      const map = player.world.maps[floorOf(floor)]!;
      assert.equal(map.cells.length, 16 * 21);
      assert.equal(map.objects.length, 2);
      for (const { x, y } of map.objects) assert.equal(cellCollision(map.cells[y * 16 + x]!), 0, mode + "-" + floor);
      const seen = [...sightLines(player)].map(({ object, x, y }) => ({ object, at: x + "," + y }));
      const first = new Set(seen.filter(({ object }) => object === "obj1").map(({ at }) => at));
      assert.ok(seen.some(({ object, at }) => object === "obj2" && first.has(at)), "dupla em " + mode + "-" + floor);
      for (const image of [map.below, map.above]) assert.ok(existsSync(paths.resolve(image)), image);
    }),
  );
  for (const trainer of modes.flat().flatMap((floor) => floor.trainers)) {
    assert.ok(classes[trainer.facilityClass]?.gfx && classes[trainer.facilityClass]?.pic, trainer.facilityClass);
    assert.equal(trainer.mons.length, 6);
    for (const line of trainer.speech) assert.ok(line === "" || frontierSpeech(line) !== line, "sem tradução: " + line);
  }
  assert.equal(world.maps[floorOf(0)]!.objects.length, 0, "o mapa dos outros não muda");
});

test("Trainer Hill: fechado até entrar no Hall da Fama", async () => {
  const player = await visit();
  player.state.flags = player.state.flags.filter((flag) => flag !== "FLAG_SYS_GAME_CLEAR");
  await go(player, "w:" + floorOf(0));
  assert.match(texts(player), /preparando|volte mais tarde/i);
  assert.deepEqual([player.state.map, player.state.player.y, pauseOf(player)], [ENTRANCE, 7, undefined]);
  assert.ok(hasFlag(player.state, "FLAG_LANDMARK_TRAINER_HILL"));
});

for (const [mode, name] of MODES.entries()) {
  test("Trainer Hill: " + name + ", da recepção ao dono, o prêmio, o recorde e o elevador", async () => {
    const player = await start(mode);
    const hill = hillState(player.state);
    assert.ok(hill.saved && inHillChallenge(player.state));
    assert.equal(player.heals, 1);
    player.now += 5 * MINUTE;
    const beaten = await climb(player);
    assert.ok(beaten.length > 0 && beaten.every((foe) => hillData().modes[mode]!.some((floor) => floor.trainers.some((trainer) => trainer.name === foe))));
    player.now += 2 * MINUTE;
    const said = await talk(player, OWNER);
    assert.match(said, /Tempo da subida: [67] min/);
    assert.deepEqual(player.bag, [["ITEM_TM11", "ITEM_ELIXIR", "ITEM_TM19", "ITEM_TM31"][mode]]);
    assert.equal(hill.times[mode], hill.timer);
    assert.ok(hill.times.every((time, index) => index === mode || time === TRAINER_TOWER_MAX_TIME));
    assert.equal(inHillChallenge(player.state), false);

    // o relógio parou, e o dono só se despede
    const { timer } = hill;
    player.now += MINUTE;
    await talk(player, OWNER);
    assert.deepEqual([hill.timer, player.bag.length], [timer, 1]);

    await go(player, "w:" + ELEVATOR);
    assert.equal(player.state.map, ELEVATOR);
    await choose(player, "Não");
    assert.deepEqual([player.state.map, player.state.player.x], [ROOF, 15]);
    await go(player, "w:" + ELEVATOR);
    await choose(player, "Sim");
    assert.equal(player.state.map, ENTRANCE);
    assert.deepEqual([player.state.player.x, player.state.player.y], [17, 11]);
    assert.equal(player.state.session.tiles?.["17,10"]?.metatile, "METATILE_TrainerHill_CounterDoor");
    await go(player, "w:MAP_ROUTE111");
    assert.equal(Number(player.state.vars.VAR_TRAINER_HILL_IS_ACTIVE), 0);
  });
}

test("Trainer Hill: os dois treinadores que veem o jogador lutam juntos, três Pokémon cada, no nível mais alto da equipe", async () => {
  const player = await start(1, [mon(254, 63), mon(257, 48)]);
  await go(player, "w:" + floorOf(0));
  const { trainers } = hillData().modes[1]![0]!;
  const [first, second] = trainers;
  Object.assign(player.state.player, { x: 7, y: 13 });
  await settle(player);
  const battle = hillOf(player);
  assert.equal(battle.level, 63);
  assert.deepEqual(battle.foes.map((foe) => [foe.name, foe.party.map((owned) => owned.species)]), [
    [first!.name, first!.mons.slice(0, 3).map((owned) => owned.species)],
    [second!.name, second!.mons.slice(3).map((owned) => owned.species)],
  ]);
  assert.deepEqual(battle.playerWon, trainers.map((trainer) => frontierSpeech(trainer.speech[2])));
  assert.ok(trainers.every((trainer) => texts(player).includes(frontierSpeech(trainer.speech[0]))));
  await finish(player, 1);
  assert.equal(hillState(player.state).beaten, 0b11);
  assert.equal(spottedBy(player), undefined);
  assert.equal(pauseOf(player), undefined);
  assert.ok((await talk(player, "TrainerHill_EventScript_TrainerBattle", "obj2")).includes(frontierSpeech(second!.speech[3])));
  assert.equal(pauseOf(player), undefined);
});

test("Trainer Hill: o tapete giratório devolve o jogador um bloco para trás, e ninguém atravessa (ForcedMovement_MatSpin)", async () => {
  const player = await start(1);
  await mapEntry.enterMap(player, floorOf(0), 5, 13, "left");
  player.state.player = { x: 5, y: 13, facing: "left", elevation: 3 };
  const routes = menuRoutes(player, () => true);
  const left = routes.find((route) => route.destination.key === "e:left")!;
  assert.deepEqual([left.goal.x, left.goal.y, left.steps], [4, 13, 1]);
  assert.deepEqual(walk(player, left, quiet).arrival, { kind: "none" });
  assert.deepEqual(player.state.player, { x: 5, y: 13, facing: "right", elevation: 3 });
  assert.ok(!reachable(player).some((route) => route.path.slice(0, -1).some((node) => node.x === 4 && node.y === 13)), "o tapete não é passagem");
});

test("Trainer Hill: com um Pokémon só de pé, vem um treinador de cada vez", async () => {
  const player = await start(1, [mon(254, 50)]);
  await go(player, "w:" + floorOf(0));
  Object.assign(player.state.player, { x: 7, y: 13 });
  await settle(player);
  assert.equal(hillOf(player).foes.length, 1);
  await finish(player, 1);
  assert.equal(hillOf(player).foes.length, 1);
});

for (const [outcome, name] of [[2, "perder"], [3, "empatar"], [9, "desistir"]] as const) {
  test("Trainer Hill: " + name + " leva de volta à recepção, com a equipe curada, e dá para tentar de novo", async () => {
    const player = await start(1);
    await go(player, "w:" + floorOf(0));
    Object.assign(player.state.player, { x: 7, y: 13 });
    await settle(player);
    player.state.frames = [];
    await finish(player, outcome);
    assert.deepEqual([player.state.map, player.state.player.x, player.state.player.y], [ENTRANCE, 9, 7]);
    assert.match(texts(player), /Que pena/);
    assert.deepEqual([player.heals, Number(player.state.vars.VAR_TRAINER_HILL_IS_ACTIVE), hillState(player.state).hasLost], [2, 0, false]);
    // já salvou: vai direto à pergunta
    await go(player, "w:" + floorOf(0));
    assert.equal(pauseOf(player)?.kind, "choice");
    await choose(player, "Sim");
    await choose(player, MODES[2]!);
    assert.deepEqual([hillState(player.state).beaten, hillState(player.state).mode], [0, 2]);
    await go(player, "w:" + floorOf(0));
    assert.equal(player.state.map, floorOf(0));
  });
}

test("Trainer Hill: quem desmaia de veneno num andar volta à recepção sem perder dinheiro", async () => {
  const player = await start();
  await go(player, "w:" + floorOf(0));
  player.fieldWhiteOut = async () => assert.fail("não pode apagar como no mapa");
  await arrive(player, { kind: "poison", fainted: ["Sceptile"], blackout: true } as never);
  await settle(player);
  assert.equal(player.state.map, ENTRANCE);
  assert.match(texts(player), /Que pena/);
});

test("Trainer Hill: o cronômetro na parede conta o tempo, também durante as batalhas, e para em 59:59,99", async () => {
  const player = await start();
  await go(player, "w:" + floorOf(0));
  // vencidos os dois, nada interrompe o caminho até o relógio
  for (const slot of ["obj1", "obj2"]) {
    await talk(player, "TrainerHill_EventScript_TrainerBattle", slot);
    player.now += MINUTE;
    await finish(player, 1);
  }
  player.now += MINUTE + 5_000;
  await go(player, "m:EventScript_TrainerHillTimer");
  // 3 min 5 s de relógio a 59,73 quadros por segundo, contados como 60
  assert.match(texts(player), /3 min 4,16 s/);
  player.now += 90 * MINUTE;
  await go(player, "m:EventScript_TrainerHillTimer");
  assert.match(texts(player), /59 min 59,99 s/);
});

test("Trainer Hill: com a mochila cheia o dono guarda o prêmio, e um tempo pior não troca o recorde", async () => {
  const player = await start();
  const hill = hillState(player.state);
  hill.bestTime = hill.times[0] = 60;
  await climb(player);
  player.addItem = async () => false;
  player.now += 12.5 * MINUTE;
  await talk(player, OWNER);
  assert.deepEqual([hill.receivedPrize, hill.checkedFinalTime, hill.times[0]], [false, true, 60]);
  player.addItem = async (item) => player.bag.push(item) > 0;
  await talk(player, OWNER);
  assert.deepEqual([hill.receivedPrize, player.bag], [true, ["ITEM_ETHER"]]);
});

test("Trainer Hill: o prêmio muda com os minutos da subida (GetPrizeItemId)", () => {
  const at = (minutes: number) => hillPrize(0, minutes * 3600);
  assert.deepEqual([0, 11.99, 12, 13, 14, 15.99, 16, 17.99, 18, 59].map(at), ["tm11", "tm11", "ether", "max-potion", "revive", "revive", "fluffy-tail", "fluffy-tail", "great-ball", "great-ball"]);
});

test("Trainer Hill: o quadro de tempos mostra os quatro modos e fecha", async () => {
  const player = await visit();
  hillState(player.state).times[2] = 3600 * 4 + 60 * 7 + 30;
  await go(player, "b:0");
  assert.deepEqual(pauseOf(player), { kind: "hill-records" });
  const records = hillRecords(player);
  assert.equal(records.title, "QUADRO DE TEMPOS");
  assert.deepEqual(records.rows.map(({ time }) => time), ["TEMPO DA SUBIDA 59 min 59,99 s", "TEMPO DA SUBIDA 59 min 59,99 s", "TEMPO DA SUBIDA 4 min 7,50 s", "TEMPO DA SUBIDA 59 min 59,99 s"]);
  const session = { host: player, state: player.state, userId: "u1", container: {} } as unknown as Session;
  const view = await hillRecordsScreen.view(session, { kind: "hill-records" });
  assert.ok(view.image!.png.length > 1000);
  await hillRecordsScreen.act(session, { kind: "hill-records" }, ["close"], []);
  assert.equal(pauseOf(player), undefined);
});
