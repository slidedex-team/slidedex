import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { arrive, mapEntry, reachable, resumeScript, spottedBy, walk } from "./engine.js";
import type { ScriptHost } from "./script.js";
import { newGame } from "./state.js";
import { cellAt, cellCollision, loadWorld, type World, type WorldObject } from "./world.js";

const never: Rng = { next32: () => 0xffffffff - 1 } as Rng;

/** Route 1 com as gêmeas Eli & Anne (Route 8) lado a lado olhando para o oeste, com os scripts do trainers.inc. */
function twinsWorld() {
  const base = loadWorld();
  const route = base.maps.MAP_ROUTE1!;
  let spot = { x: 0, y: 0 };
  for (let y = 10; y < route.height - 3 && !spot.x; y++) {
    for (let x = 2; x < route.width - 3; x++) {
      const free = [0, 1, 2, 3].every((dx) => [0, 1].every((dy) => {
        const cell = cellAt(route, x + dx, y + dy)!;
        return !cellCollision(cell) && ((cell >> 14) & 0xf) === 3 && ((cell >> 9) & 7) === 0;
      }));
      if (free) {
        spot = { x: x + 3, y };
        break;
      }
    }
  }
  const twin = (id: string, y: number, script: string): WorldObject => ({ id, gfx: "OBJ_EVENT_GFX_TWIN", x: spot.x, y, elevation: 3, movement: "MOVEMENT_TYPE_FACE_LEFT", script, flag: null, trainerType: "TRAINER_TYPE_NORMAL", sight: "3" });
  const scripts = {
    ...base.scripts.scripts,
    Test_EventScript_Eli: [
      ["trainerbattle_double", "TRAINER_TWINS_ELI_ANNE", "Test_Text_EliIntro", "Test_Text_EliDefeat", "Test_Text_EliNotEnoughMons"],
      ["msgbox", "Test_Text_EliPostBattle", "MSGBOX_AUTOCLOSE"],
      ["end"],
    ],
    Test_EventScript_Anne: [
      ["trainerbattle_double", "TRAINER_TWINS_ELI_ANNE", "Test_Text_AnneIntro", "Test_Text_AnneDefeat", "Test_Text_AnneNotEnoughMons"],
      ["msgbox", "Test_Text_AnnePostBattle", "MSGBOX_AUTOCLOSE"],
      ["end"],
    ],
  };
  const texts = {
    ...base.texts,
    Test_Text_EliIntro: "Eli: Nós lutamos juntas!",
    Test_Text_EliNotEnoughMons: "Eli: Você só tem um Pokémon? Volte com dois!",
    Test_Text_EliPostBattle: "Eli: Perdemos juntas.",
    Test_Text_AnneIntro: "Anne: Nós lutamos juntas!",
    Test_Text_AnneNotEnoughMons: "Anne: Precisa de dois Pokémon!",
    Test_Text_AnnePostBattle: "Anne: Que pena.",
  };
  const world: World = {
    ...base,
    texts,
    scripts: { ...base.scripts, scripts },
    maps: { ...base.maps, MAP_ROUTE1: { ...route, objects: [...route.objects, twin("eli", spot.y, "Test_EventScript_Eli"), twin("anne", spot.y + 1, "Test_EventScript_Anne")] } },
  };
  return { world, spot };
}

function host(world: World, party: { fainted: boolean }[]): ScriptHost {
  return {
    world,
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => party.map((member, index) => ({ id: index + 1, dex: 25, level: 10, ...member })),
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

const pauseOf = (host: ScriptHost) => host.state.script?.pause;

const frames = (host: ScriptHost) => {
  const all = host.state.frames.map((frame) => frame.text).join("\n");
  host.state.frames = [];
  return all;
};

test("dupla: as gêmeas só veem quem tem dois Pokémon de pé (trainer_see.c CheckTrainer)", () => {
  const { world, spot } = twinsWorld();
  const player = host(world, [{ fainted: false }]);
  player.state.map = "MAP_ROUTE1";
  player.state.player = { x: spot.x - 3, y: spot.y, facing: "right", elevation: 3 };
  player.state.session = { objects: {}, hidden: [], shown: [] };
  assert.equal(spottedBy(player, 1), undefined, "com um Pokémon só elas não vêm");
  assert.equal(spottedBy(player, 2), "eli");
});

test("dupla: com um Pokémon só a gêmea explica e não batalha; com dois a dupla começa e vale pelas duas", async () => {
  const { world, spot } = twinsWorld();
  const party = [{ fainted: false }, { fainted: true }];
  const player = host(world, party);
  await mapEntry.enterMap(player, "MAP_ROUTE1", spot.x - 1, spot.y, "right");
  frames(player);
  const talk = () => {
    const route = reachable(player).find((entry) => entry.destination.key === "o:eli")!;
    assert.ok(route, "a Eli aparece no menu");
    return arrive(player, walk(player, route, never).arrival);
  };
  await talk();
  assert.match(frames(player), /Volte com dois/);
  assert.equal(player.state.script, undefined, "o script termina sem batalha");
  assert.ok(!player.state.flags.includes("FLAG_TRAINER_TWINS_ELI_ANNE"));

  party[1]!.fainted = false;
  await talk();
  assert.match(frames(player), /lutamos juntas/);
  assert.deepEqual(pauseOf(player), { kind: "battle", trainer: "TRAINER_TWINS_ELI_ANNE", early: false, single: true });
  await resumeScript(player);
  assert.ok(player.state.flags.includes("FLAG_TRAINER_TWINS_ELI_ANNE"));
  // a outra gêmea divide o mesmo treinador: já derrotada, só conversa
  const anne = reachable(player).find((entry) => entry.destination.key === "o:anne")!;
  await arrive(player, walk(player, anne, never).arrival);
  assert.equal(pauseOf(player), undefined);
  assert.match(frames(player), /Que pena/);
});

test("dupla: os dados de treinador marcam as gêmeas como batalha dupla (o npcBattle abre no formato double)", () => {
  const raw = JSON.parse(readFileSync(new URL("../../../data/generated/gen3/trainers.json", import.meta.url), "utf8"));
  const list = JSON.stringify(raw);
  const eli = /"id":"TRAINER_TWINS_ELI_ANNE"[^{}]*?"doubleBattle":(true|false)/.exec(list);
  assert.equal(eli?.[1], "true");
});

test("treinador: quem te viu fica te encarando até você sair do mapa (trainer_see.c e SetUpTrainerMovement)", async () => {
  const { world, spot } = twinsWorld();
  const route = world.maps.MAP_ROUTE1!;
  const looking: World = { ...world, maps: { ...world.maps, MAP_ROUTE1: { ...route, objects: route.objects.map((object) => (object.id === "eli" ? { ...object, movement: "MOVEMENT_TYPE_LOOK_AROUND" } : object)) } } };
  const player = host(looking, [{ fainted: false }, { fainted: false }]);
  await mapEntry.enterMap(player, "MAP_ROUTE1", spot.x - 3, spot.y, "right");
  frames(player);
  assert.equal(spottedBy(player, 2), "eli");
  await arrive(player, { kind: "trainer", object: "eli" });
  assert.deepEqual(player.state.session.facing, ["eli"], "viu: para de olhar em volta");
  assert.equal(player.state.session.objects.eli?.facing, "left");
  await resumeScript(player);
  assert.ok(player.state.flags.includes("FLAG_TRAINER_TWINS_ELI_ANNE"));
  assert.deepEqual(player.state.session.facing, ["eli"], "depois da batalha continua te encarando");
  // falar com quem já foi enfrentado: vira para você (faceplayer), mas sem o SetUpTrainerMovement
  const anne = reachable(player).find((entry) => entry.destination.key === "o:anne")!;
  await arrive(player, walk(player, anne, never).arrival);
  assert.deepEqual(player.state.session.facing, ["eli"]);
  assert.equal(player.state.session.objects.anne?.facing, facingTo(player.state.session.objects.anne ?? { x: spot.x, y: spot.y + 1 }, player.state.player));
  await mapEntry.enterMap(player, "MAP_ROUTE1", spot.x - 3, spot.y + 3, "right");
  assert.equal(player.state.session.facing, undefined, "saiu do mapa: volta ao movimento do mapa");
});

test("treinador: falar com ele vira para você e, se a batalha começa, ele fica te encarando", async () => {
  const { world, spot } = twinsWorld();
  const party = [{ fainted: false }, { fainted: true }];
  const player = host(world, party);
  await mapEntry.enterMap(player, "MAP_ROUTE1", spot.x, spot.y - 1, "down");
  frames(player);
  const talk = () => arrive(player, walk(player, reachable(player).find((entry) => entry.destination.key === "o:eli")!, never).arrival);
  await talk();
  assert.equal(player.state.session.objects.eli?.facing, "up", "faceplayer");
  assert.equal(player.state.session.facing, undefined, "sem dois Pokémon a batalha nem começa");
  party[1]!.fainted = false;
  await talk();
  assert.deepEqual(player.state.session.facing, ["eli"]);
});

const facingTo = (from: { x: number; y: number }, to: { x: number; y: number }) => (to.x !== from.x && Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? (to.x > from.x ? "right" : "left") : to.y > from.y ? "down" : "up");
