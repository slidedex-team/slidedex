import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../../core/container.js";
import { seededRng } from "../../../domain/pokemon/rng.js";
import type { Pokeblock } from "../../../domain/battle/types.js";
import { applyResults, blenderScenesOf, choose, createRoom, joinMenu, joinOptions, leave, press, refundBerries, roomMessage, startIfReady, tickRoom, type MinigameRoom } from "../../minigames/MinigameService.js";
import { blenderPlaces, makePokeblock, newBlenderGame, opponentBerries, pressBlender, tickBlender } from "../../minigames/berryBlender.js";
import { mapEntry } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { answerScript, runSilently, startScript } from "../script.js";
import { newHoennGame, type CampaignState } from "../state.js";
import { loadWorld, type World } from "../world.js";

let hoenn: World | undefined;

function trainer(map = "MAP_LILYCOVE_CITY_CONTEST_LOBBY"): Player {
  const p = player((hoenn ??= loadWorld("hoenn")));
  Object.assign(p, {
    state: { ...newHoennGame(), map },
    localTime: () => ({ days: 1, hours: 10, minutes: 0 }),
    bagItems: async () => Object.fromEntries([...p.bag].map(([item, count]) => [item.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-"), count])),
  });
  p.state.flags.push("FLAG_SYS_CLOCK_SET");
  return p;
}

const paused = (p: Player) => p.state.script?.pause;
const block = (over: Partial<Pokeblock> = {}): Pokeblock => ({ color: "red", spicy: 10, dry: 0, sweet: 0, bitter: 0, sour: 0, feel: 20, ...over });

async function start(p: Player, label: string): Promise<void> {
  p.state.frames = [];
  await startScript(p, label, mapEntry);
}

/** Responde "sim" a tudo até o script parar em outra coisa. */
async function agree(p: Player, label: string): Promise<void> {
  await start(p, label);
  for (let i = 0; i < 10 && paused(p)?.kind === "yesno"; i++) await answerScript(p, 1, mapEntry);
}

test("Berry Blender: as três mesas do saguão e o Blend Master, nos scripts do Contest Hall", async () => {
  const p = trainer();
  p.bag.set("ITEM_POKEBLOCK_CASE", 1);
  p.bag.set("ITEM_ORAN_BERRY", 2);
  await runSilently(p, "LilycoveCity_ContestLobby_OnTransition", mapEntry);
  for (const [label, npcs] of [["1", ["mister"]], ["2", ["dude", "lassie"]], ["3", ["miss", "laddie", "lassie"]]] as const) {
    p.state.script = undefined;
    await agree(p, "BerryBlender_EventScript_BerryBlender" + label);
    assert.deepEqual(paused(p), { kind: "blender", npcs: [...npcs] });
  }
  p.state.script = undefined;
  p.state.flags = p.state.flags.filter((flag) => flag !== "FLAG_HIDE_LILYCOVE_CONTEST_HALL_BLEND_MASTER");
  await agree(p, "BerryBlender_EventScript_BerryBlender1");
  assert.deepEqual(paused(p), { kind: "blender", npcs: ["master"] });
});

test("Berry Blender: sem estojo, com ele cheio ou sem Berries, a mesa não começa", async () => {
  const p = trainer();
  p.bag.set("ITEM_ORAN_BERRY", 1);
  await agree(p, "BerryBlender_EventScript_BerryBlender2");
  assert.equal(p.state.script, undefined, "sem o Pokéblock Case");
  p.bag.set("ITEM_POKEBLOCK_CASE", 1);
  p.state.pokeblocks = Array.from({ length: 40 }, () => block());
  await agree(p, "BerryBlender_EventScript_BerryBlender2");
  assert.equal(p.state.script, undefined, "estojo cheio");
  p.state.pokeblocks.pop();
  await agree(p, "BerryBlender_EventScript_BerryBlender2");
  assert.equal(paused(p)?.kind, "blender");
  p.state.script = undefined;
  p.bag.delete("ITEM_ORAN_BERRY");
  await start(p, "BerryBlender_EventScript_Blender1ExpertM");
  assert.equal(p.bag.get("ITEM_PECHA_BERRY"), 1, "o velhinho dá uma Pecha por dia");
  assert.ok(p.state.flags.includes("FLAG_DAILY_CONTEST_LOBBY_RECEIVED_BERRY"));
});

test("Berry Blender: a mesa de link chama os outros treinadores, e cancelar fecha a conexão", async () => {
  const p = trainer();
  p.bag.set("ITEM_POKEBLOCK_CASE", 1);
  p.bag.set("ITEM_ORAN_BERRY", 1);
  await agree(p, "BerryBlender_EventScript_BerryBlenderLink");
  assert.deepEqual(paused(p), { kind: "minigame", game: "berry-blender" });
  await answerScript(p, 5, mapEntry);
  assert.equal(p.state.script, undefined);
  assert.ok(p.state.frames.at(-1)?.text?.includes("cancelada"));
});

test("Berry Blender: o quadro do saguão mostra os recordes com 2, 3 e 4 jogadores", async () => {
  const p = trainer();
  p.state.minigames = { berryBlender: [12045, 0, 9805] };
  await start(p, "LilycoveCity_ContestLobby_EventScript_BerryBlenderSpeedRecords");
  const said = p.state.frames.map((frame) => frame.text).join(" ");
  assert.match(said, /2 JOGADORES: 120\.45 RPM/);
  assert.match(said, /4 JOGADORES: 98\.05 RPM/);
});

test("Berry Blender: as Berries dos NPCs e o Pokéblock seguem as contas do jogo", () => {
  assert.deepEqual(opponentBerries("cheri-berry", ["miss", "laddie", "lassie"]), ["aspear-berry", "rawst-berry", "pecha-berry"]);
  assert.deepEqual(opponentBerries("leppa-berry", ["dude", "lassie"]), ["cheri-berry", "pecha-berry"]);
  assert.deepEqual(opponentBerries("cheri-berry", ["master"]), ["spelon-berry"]);
  assert.deepEqual(opponentBerries("spelon-berry", ["master"]), ["tamato-berry"]);
  const rng = seededRng(1);
  // Cheri (10 ardido) e Aspear (10 azedo): o ardido fica com 10, o amargo com -10, e cada negativo tira 1 dos outros
  assert.deepEqual(makePokeblock(["cheri-berry", "aspear-berry"], 0, rng), { color: "red", spicy: 9, dry: 0, sweet: 0, bitter: 0, sour: 0, feel: 23 } satisfies Pokeblock);
  const same = makePokeblock(["oran-berry", "oran-berry"], 10_000, rng);
  assert.equal(same.color, "black");
  assert.equal([same.spicy, same.dry, same.sweet, same.bitter, same.sour].filter((flavor) => flavor === 2).length, 3);
});

test("Berry Blender: quem acerta acelera o copo; apertar fora da hora é Miss", () => {
  const rng = seededRng(7);
  const game = newBlenderGame([{ userId: "a", name: "A", berry: "oran-berry" }, { npc: "mister", name: "MISTER", berry: "cheri-berry" }], 0);
  let now = 0;
  pressBlender(game, 0, now);
  let turns = 0;
  while (game.phase !== "over" && turns < 500) {
    now += 100;
    const { phase } = game;
    tickBlender(game, now, rng);
    if (phase === "spin" && (game.phase as string) === "now") {
      turns++;
      pressBlender(game, 0, now + 500);
    }
  }
  assert.equal(game.phase, "over");
  assert.equal(game.players[0]!.miss, 1, "o aperto antes da hora");
  assert.ok(game.players[0]!.best > 10);
  assert.deepEqual(blenderPlaces(game)[0], 0);
  assert.ok(game.maxRpm > 8000, String(game.maxRpm));
  assert.ok(turns < 60, turns + " voltas");
});

function fakeContainer(bags: Record<string, Record<string, number>>, states: Record<string, CampaignState>): Container {
  return {
    config: { discord: { prefix: "." } },
    trainers: { find: async (userId: string) => (bags[userId] ? { userId } : undefined) },
    bag: {
      get: async (userId: string) => ({ ...(bags[userId] ?? {}) }),
      take: async (userId: string, item: string, quantity: number) => {
        const bag = bags[userId] ?? {};
        if ((bag[item] ?? 0) < quantity) return false;
        bag[item] = bag[item]! - quantity;
        return true;
      },
      add: async (userId: string, item: string, quantity: number) => {
        const bag = (bags[userId] ??= {});
        bag[item] = (bag[item] ?? 0) + quantity;
      },
    },
    campaigns: {
      get: async (userId: string) => (states[userId] ? { userId, state: states[userId] } : undefined),
      save: async (userId: string, state: CampaignState) => {
        states[userId] = state;
      },
    },
    game: { party: async () => [] },
    gameData: { item: (name: string) => ({ name, displayName: name }), species: () => undefined },
    emojis: { item: () => "", pokemon: () => "" },
  } as unknown as Container;
}

const A = "blend-a.hoenn";
const B = "blend-b.hoenn";

function play(room: MinigameRoom, users: string[], from: number): number {
  let now = from;
  while (now < from + 600_000) {
    now += 100;
    const before = room.blender?.phase;
    if (tickRoom(room, now)) return now;
    if (before !== "now" && room.blender?.phase === "now") for (const user of users) press(room, user, "blend", [], now + 300);
  }
  throw new Error("a mistura não acabou");
}

test("Berry Blender: a sala com os NPCs gasta a Berry, guarda o Pokéblock e pergunta se quer outra", async () => {
  const bags = { [A]: { "oran-berry": 1, "pokeblock-case": 1 } };
  const states = { [A]: newHoennGame() as CampaignState };
  const container = fakeContainer(bags, states);
  const created = await createRoom(container, { kind: "berry-blender", guildId: "g", channelId: "c", players: [{ userId: A, name: "A", berry: "oran-berry" }], npcs: ["dude", "lassie"] }, 0);
  assert.ok("room" in created);
  const { room } = created;
  await startIfReady(container, room, 0);
  assert.equal(room.status, "countdown");
  assert.equal(bags[A]!["oran-berry"], 0);
  assert.equal(blenderScenesOf(room, 100)[0]!.countdown, 3);
  const end = play(room, [A], 3000);
  await applyResults(container, room);
  assert.equal(states[A]!.pokeblocks?.length, 1);
  assert.equal(states[A]!.vars.SLIDEDEX_STAT_POKEBLOCKS, 1);
  assert.ok(states[A]!.minigames!.berryBlender![1] > 0, "o recorde com 3 jogadores");
  assert.equal(room.status, "lobby");
  assert.equal(blenderScenesOf(room, end).length, 2, "o ranking e o resultado");
  assert.equal((await roomMessage(container, room, end)).files?.length, 2);
  assert.match(String(await joinMenu(container, room, A)), /não tem Berries/);
  leave(room, A);
  assert.equal(room.status, "closed");
  await refundBerries(container, room);
  assert.equal(bags[A]!["oran-berry"], 0, "a Berry usada não volta");
});

test("Berry Blender: entre treinadores, só quem está em Hoenn, e sem ninguém apertar a sala fecha e devolve as Berries", async () => {
  const bags = { [A]: { "oran-berry": 2, "pokeblock-case": 1 }, [B]: { "pecha-berry": 1, "pokeblock-case": 1 }, k: { "oran-berry": 1 } };
  const states = { [A]: newHoennGame() as CampaignState, [B]: newHoennGame() as CampaignState };
  const container = fakeContainer(bags, states);
  const guild = { kind: "berry-blender", guildId: "g", channelId: "c" } as const;
  assert.ok("error" in (await createRoom(container, { ...guild, players: [{ userId: A, name: "A" }, { userId: "k", name: "K" }] })));
  const created = await createRoom(container, { ...guild, players: [{ userId: A, name: "A" }, { userId: B, name: "B" }] }, 0);
  assert.ok("room" in created);
  const { room } = created;
  assert.deepEqual((await joinOptions(container, room, A)).map((option) => option.value), ["oran-berry"]);
  assert.equal(await choose(container, room, A, "oran-berry"), undefined);
  assert.equal(await choose(container, room, B, "pecha-berry"), undefined);
  await startIfReady(container, room, 0);
  let now = 3000;
  while ((room.status as string) !== "closed" && now < 600_000) tickRoom(room, (now += 100));
  assert.equal(room.status, "closed");
  await refundBerries(container, room);
  assert.deepEqual([bags[A]!["oran-berry"], bags[B]!["pecha-berry"]], [2, 1]);

  const again = await createRoom(container, { ...guild, players: [{ userId: A, name: "A" }, { userId: B, name: "B" }] }, 0);
  assert.ok("room" in again);
  await choose(container, again.room, A, "oran-berry");
  await choose(container, again.room, B, "pecha-berry");
  await startIfReady(container, again.room, 0);
  play(again.room, [A, B], 3000);
  await applyResults(container, again.room);
  assert.equal(states[B]!.pokeblocks?.length, 1);
  assert.equal(states[B]!.vars.SLIDEDEX_STAT_POKEBLOCKS_WITH_FRIENDS, 1);
  leave(again.room, B);
});
