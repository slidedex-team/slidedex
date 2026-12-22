import assert from "node:assert/strict";
import { test } from "node:test";
import * as crush from "./berryCrush.js";
import * as jump from "./pokemonJump.js";
import * as dodrio from "./dodrio.js";
import { applyResults, choose, createRoom, crushSceneOf, dodrioSceneOf, joinOptions, press, roomCard, sceneOf, startIfReady, tickRoom, type MinigameRoom } from "./MinigameService.js";
import { renderBerryCrush } from "../minigame-render/berryCrush.js";
import { EAT_FALL_DIST, renderDodrio } from "../minigame-render/dodrio.js";
import { existsSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import { renderPokemonJump } from "../minigame-render/pokemonJump.js";
import type { Container } from "../../core/container.js";
import type { CampaignState } from "../campaign/state.js";
import { newGame } from "../campaign/state.js";
import { until } from "../../testing/until.js";

const fixed = (value: number) => () => value;

test("Berry Crush: o alvo é a soma da dificuldade das Berries e apertar junto dá o bônus do sSyncPressBonus", () => {
  const game = crush.newCrushGame([{ userId: "a", name: "A", berry: "oran-berry" }, { userId: "b", name: "B", berry: "razz-berry" }], 0);
  assert.equal(game.target, 50 + 80);
  assert.equal(game.powderSum, 30 + 70);
  crush.pressCrush(game, 0, 10);
  crush.pressCrush(game, 1, 100);
  crush.tickCrush(game, 300);
  assert.equal(game.total, 2 + 1, "2 apertos juntos + 1 de bônus");
  assert.deepEqual(game.players.map((player) => player.synced), [1, 1]);
  crush.pressCrush(game, 0, 400);
  crush.tickCrush(game, 600);
  assert.equal(game.total, 4, "sozinho não tem bônus");
});

test("Berry Crush: acaba ao chegar no alvo; pó = soma do pó x jogadores x maciez, velocidade em Q24.8", () => {
  const game = crush.newCrushGame([{ userId: "a", name: "A", berry: "cheri-berry" }, { userId: "b", name: "B", berry: "cheri-berry" }], 0);
  let now = 0;
  while (game.endedAt === undefined && now < 60_000) {
    crush.pressCrush(game, 0, now);
    crush.pressCrush(game, 1, now + 20);
    crush.pressCrush(game, 0, now + 120);
    crush.pressCrush(game, 1, now + 140);
    now += crush.SYNC_MS;
    crush.tickCrush(game, now);
  }
  assert.ok(game.endedAt !== undefined && !game.timeUp);
  assert.ok(game.total >= game.target);
  assert.equal(crush.crushDepth(game), crush.MAX_DEPTH);
  const results = crush.crushResults(game);
  assert.ok(results.silkiness >= 50 && results.silkiness <= 100, String(results.silkiness));
  const fraction = Math.floor((results.silkiness * 256) / 100);
  assert.equal(results.powder, Math.floor((40 * 2 * 256 * fraction) / 256) >> 8);
  assert.ok(results.powder > 0);
  assert.equal(crush.pressingSpeedText(0x0c80), "12.50");
  assert.equal(crush.pressingSpeedText(0x0340), "3.25");
});

test("Berry Crush: passou do MAX_TIME, o tempo acaba e não sai pó", () => {
  const game = crush.newCrushGame([{ userId: "a", name: "A", berry: "starf-berry" }, { userId: "b", name: "B", berry: "starf-berry" }], 0);
  crush.pressCrush(game, 0, 10);
  crush.tickCrush(game, crush.MAX_TIME_MS);
  assert.equal(game.timeUp, true);
  assert.equal(crush.crushResults(game).powder, 0);
});

test("Berry Crush: a tela do GBA mostra o esmagador descendo, os impactos de quem apertou, o pó e o cronômetro", async () => {
  const game = crush.newCrushGame([{ userId: "a", name: "Ash", berry: "oran-berry" }, { userId: "b", name: "Misty", berry: "oran-berry" }, { userId: "c", name: "Brock", berry: "oran-berry" }], 0);
  const room = { id: "r", kind: "berry-crush", guildId: "g", channelId: "c", players: [], status: "playing", createdAt: 0, crush: game, dirty: false, urgent: false, lastEdit: 0 } as unknown as MinigameRoom;
  const start = crushSceneOf(room, 100)!;
  assert.deepEqual([start.depth, start.pressed, start.sparkle, start.elapsedMs], [0, [], undefined, 100]);
  crush.pressCrush(game, 0, 10);
  crush.pressCrush(game, 2, 20);
  crush.tickCrush(game, crush.SYNC_MS);
  const hit = crushSceneOf(room, crush.SYNC_MS + 100)!;
  assert.deepEqual(hit.pressed, [0, 2]);
  assert.equal(hit.synced, true, "dois juntos: o impacto grande");
  assert.equal(hit.sparkle, 0);
  assert.equal(hit.depth, crush.crushDepth(game));
  assert.deepEqual(crushSceneOf(room, crush.SYNC_MS + 5000)!.pressed, [], "o impacto some depois de um tempo");
  room.status = "over";
  game.endedAt = 30_000;
  const over = crushSceneOf(room, 99_999)!;
  assert.deepEqual([over.depth, over.pressed, over.elapsedMs], [crush.MAX_DEPTH, [], 30_000]);
  assert.equal(crushSceneOf({ ...room, crush: undefined } as MinigameRoom), undefined);
  if (existsSync(path.join(paths.assets, "berry-crush", "bg.png"))) {
    const png = await renderBerryCrush(hit);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
  }
});

test("Pokémon Jump: pular dentro da janela vale 10 + bônus de quem pula junto; cedo ou tarde tropeça", () => {
  const players = [{ userId: "a", name: "A", species: 25, jumpType: "normal" as const }, { userId: "b", name: "B", species: 4, jumpType: "fast" as const }];
  const game = jump.newJumpGame(players, 0, fixed(0));
  assert.equal(game.phase, "swing");
  jump.tickJump(game, game.opensAt, fixed(0));
  assert.equal(game.phase, "window");
  jump.pressJump(game, 0, game.opensAt + 100);
  jump.pressJump(game, 1, game.opensAt + 200);
  jump.tickJump(game, game.opensAt + 250, fixed(0));
  assert.equal(game.score, 10 + 50, "2 juntos: sScoreBonuses[2] = 50");
  assert.equal(game.jumpsInRow, 1);
  assert.equal(game.phase, "swing");

  jump.tickJump(game, game.opensAt, fixed(0));
  jump.pressJump(game, 0, game.opensAt + 10);
  jump.pressJump(game, 1, game.opensAt + 1000);
  jump.tickJump(game, game.opensAt + 1001, fixed(0));
  assert.equal(game.score, 60 + 10, "longe um do outro: sem bônus");

  const early = jump.newJumpGame(players, 0, fixed(0));
  jump.pressJump(early, 0, early.opensAt - 1);
  assert.equal(early.phase, "over");
  assert.equal(early.players[0]!.hit, true);

  const late = jump.newJumpGame(players, 0, fixed(0));
  jump.tickJump(late, late.opensAt, fixed(0));
  jump.pressJump(late, 0, late.opensAt + 10);
  jump.tickJump(late, late.opensAt + jump.windowMs(late, late.players[1]!) + 1, fixed(0));
  assert.equal(late.phase, "over");
  assert.equal(late.players[1]!.hit, true, "o rápido tem a janela menor");
  assert.ok(jump.windowMs(late, { ...late.players[0]!, jumpType: "slow" }) > jump.windowMs(late, late.players[0]!));
});

test("Pokémon Jump: a tela do GBA segue o jogo (cipó no alto, embaixo na hora do pulo, quem pulou no ar, o tropeço e a faixa de bônus)", async () => {
  const game = jump.newJumpGame([{ userId: "a", name: "Ash", species: 25, jumpType: "normal" }, { userId: "b", name: "Misty", species: 39, jumpType: "slow" }], 0, fixed(0));
  const room = { id: "r", kind: "pokemon-jump", guildId: "g", channelId: "c", players: [], status: "playing", createdAt: 0, jump: game, dirty: false, urgent: false, lastEdit: 0 } as unknown as MinigameRoom;
  assert.equal(sceneOf(room, 0)!.vine, 0, "subindo: VINE_HIGHEST");
  assert.equal(sceneOf(room, 0)!.names, false, "no meio do jogo os nomes somem");
  jump.tickJump(game, game.opensAt, fixed(0));
  jump.pressJump(game, 0, game.opensAt + 10);
  const window = sceneOf(room, game.opensAt + 20)!;
  assert.equal(window.vine, 5, "a janela do pulo: VINE_LOWEST");
  assert.deepEqual(window.players.map((player) => player.jumping), [true, false]);
  jump.pressJump(game, 1, game.opensAt + 30);
  jump.tickJump(game, game.opensAt + 40, fixed(0));
  const bonus = sceneOf(room, game.opensAt + 50)!;
  assert.equal(bonus.bonus, 2, "os dois pularam juntos: a faixa de +50");
  assert.ok(bonus.players.every((player) => player.star));
  jump.pressJump(game, 0, game.opensAt - 100);
  room.status = "over";
  const over = sceneOf(room)!;
  assert.deepEqual(over.players.map((player) => player.hit), [true, false]);
  assert.equal(over.names, true);
  assert.equal(sceneOf({ ...room, jump: undefined } as MinigameRoom), undefined);
  const container = { emojis: { pokemon: () => "", item: () => "" } } as unknown as Container;
  const withImage = JSON.stringify(roomCard(container, room, Date.now(), { url: "attachment://pokemon-jump.png", file: {} as never }).components);
  assert.match(withImage, /attachment:\/\/pokemon-jump\.png/);
  if (existsSync(path.join(paths.assets, "pokemon-jump", "scenery.png"))) {
    const png = await renderPokemonJump(over);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
  }
});

test("Pokémon Jump: o prêmio sai com 5000 pontos e a quantidade sobe com a pontuação", () => {
  assert.equal(jump.jumpPrize(4990, fixed(0)), undefined);
  assert.deepEqual(jump.jumpPrize(5000, fixed(0)), { item: "leppa-berry", quantity: 1 });
  assert.deepEqual(jump.jumpPrize(12500, fixed(0.99)), { item: "iapapa-berry", quantity: 3 });
  assert.equal(jump.jumpPrize(30000, fixed(0))!.quantity, 5);
  assert.ok(jump.POKEMON_JUMP_SPECIES.pikachu && jump.POKEMON_JUMP_SPECIES["nidoran-f"] && !jump.POKEMON_JUMP_SPECIES.dodrio);
  assert.equal(Object.keys(jump.POKEMON_JUMP_SPECIES).length, 100);
});

test("Dodrio Berry Picking: a cabeça virada para a coluna come a Berry; ninguém virado, ela cai e pinta um quadrado", () => {
  const game = dodrio.newDodrioGame([{ userId: "a", name: "A" }, { userId: "b", name: "B" }, { userId: "c", name: "C" }], fixed(0));
  assert.deepEqual(Object.keys(game.columns).map(Number), [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(dodrio.headColumns(game, 1), [6, 7, 2]);
  assert.equal(dodrio.aimedColumn(game, 0), 5);
  let guard = 0;
  while (!game.events.length && guard++ < 50) dodrio.tickDodrio(game, fixed(0));
  const eaten = game.events.filter((event) => event.player !== undefined);
  const missed = game.events.filter((event) => event.player === undefined);
  assert.deepEqual(eaten.map((event) => event.column).sort(), [3, 5, 7], "as cabeças do meio: 5 (A), 7 (B) e 3 (C)");
  assert.equal(missed.length, 3);
  assert.equal(game.gray, 3);
  assert.equal(game.players[0]!.picked[dodrio.BERRY_BLUE], 1);
  assert.equal(game.players[0]!.missed, 2, "as colunas 4 e 6 ele também alcançava");
  assert.equal(dodrio.dodrioScore(game.players[0]!), 0, "10 - 2 x 50 não fica negativo");
  while (!game.over && guard++ < 500) dodrio.tickDodrio(game, fixed(0));
  assert.equal(game.over, true);
  assert.equal(game.gray, dodrio.STATUS_SQUARES);
});

test("Dodrio Berry Picking: a tela do GBA mostra as Berries caindo, as comidas e amassadas do passo, os Dodrios e a barra", async () => {
  const game = dodrio.newDodrioGame([{ userId: "a", name: "A" }, { userId: "b", name: "B" }, { userId: "c", name: "C" }], fixed(0));
  const room = { id: "r", kind: "dodrio", guildId: "g", channelId: "c", players: [{ userId: "a", shiny: true }, { userId: "b" }, { userId: "c" }], status: "playing", createdAt: 0, dodrio: game, dirty: false, urgent: false, lastEdit: 0 } as unknown as MinigameRoom;
  dodrio.setHead(game, 1, 0);
  dodrio.tickDodrio(game, fixed(0));
  const falling = dodrioSceneOf(room)!;
  assert.ok(falling.berries.length > 0 && falling.berries.every((berry) => berry.fall === 1 && !berry.result), "as Berries nascem no alto");
  assert.deepEqual(falling.players.map((player) => [player.head, Boolean(player.shiny)]), [[1, true], [0, false], [1, false]]);
  let guard = 0;
  while (!game.events.length && guard++ < 50) dodrio.tickDodrio(game, fixed(0));
  const step = dodrioSceneOf(room)!;
  assert.deepEqual(step.berries.filter((berry) => berry.result === "eaten").map((berry) => berry.column).sort(), game.events.filter((event) => event.player !== undefined).map((event) => event.column).sort());
  assert.ok(step.berries.filter((berry) => berry.result).every((berry) => berry.fall === EAT_FALL_DIST));
  assert.equal(step.gray, game.gray);
  while (!game.over && guard++ < 500) dodrio.tickDodrio(game, fixed(0));
  room.status = "over";
  assert.ok(dodrioSceneOf(room)!.players.every((player) => player.down), "no fim os Dodrios abaixam");
  assert.equal(dodrioSceneOf({ ...room, dodrio: undefined } as MinigameRoom), undefined);
  if (existsSync(path.join(paths.assets, "dodrio", "scenery.png"))) {
    const png = await renderDodrio(step);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
  }
});

test("Dodrio Berry Picking: depois de 5 Berries a dificuldade sobe e vêm as verdes; o prêmio vai para o maior placar com 3000+", () => {
  const game = dodrio.newDodrioGame([{ userId: "a", name: "A" }, { userId: "b", name: "B" }, { userId: "c", name: "C" }, { userId: "d", name: "D" }], fixed(0));
  game.players[0]!.eaten = 4;
  game.players[0]!.picked = [4, 0, 0];
  const column = dodrio.aimedColumn(game, 0);
  game.columns[column] = { berry: dodrio.BERRY_BLUE, level: dodrio.LEVELS - 1, wait: 1 };
  dodrio.tickDodrio(game, fixed(0));
  assert.equal(game.players[0]!.difficulty, 1);
  game.players[0]!.picked = [100, 50, 20];
  assert.equal(dodrio.dodrioScore(game.players[0]!), 1000 + 1500 + 1000);
  const prize = dodrio.dodrioPrize(game, fixed(0));
  assert.deepEqual(prize, { item: "pomeg-berry", winners: [0] });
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

test("sala do Berry Crush: cada um escolhe a Berry, ela sai da mochila no começo e todos ganham o pó e o recorde", async () => {
  const bags = { a: { "oran-berry": 2 }, b: { "pecha-berry": 1 } };
  const states = { a: newGame(), b: newGame() };
  const container = fakeContainer(bags, states);
  assert.ok("error" in (await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "a", name: "A" }] })));
  const created = await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "a", name: "A" }, { userId: "b", name: "B" }] }, 0);
  assert.ok("room" in created);
  const room = created.room;
  assert.deepEqual((await joinOptions(container, room, "a")).map((option) => option.value), ["oran-berry"]);
  assert.equal(await choose(container, room, "a", "lum-berry"), "Você não tem essa Berry.");
  assert.equal(await choose(container, room, "a", "oran-berry"), undefined);
  await startIfReady(container, room, 0);
  assert.equal(room.status, "lobby", "falta o B");
  assert.equal(await choose(container, room, "b", "pecha-berry"), undefined);
  await startIfReady(container, room, 0);
  assert.equal(room.status, "countdown");
  assert.deepEqual([bags.a["oran-berry"], bags.b["pecha-berry"]], [1, 0], "as Berries foram esmagadas");
  tickRoom(room, 3000);
  assert.equal(room.status, "playing");
  let now = 3000;
  let done = false;
  while (!done && now < 60_000) {
    press(room, "a", "crush", [], now);
    press(room, "b", "crush", [], now + 30);
    now += 250;
    done = tickRoom(room, now);
  }
  assert.equal(room.status, "over");
  await applyResults(container, room);
  const powder = Number(states.a.vars.SLIDEDEX_BERRY_POWDER);
  assert.ok(powder > 0);
  assert.equal(Number(states.b.vars.SLIDEDEX_BERRY_POWDER), powder, "o mesmo pó para todos");
  assert.ok((states.a.minigames?.berryCrush?.[0] ?? 0) > 0, "recorde com 2 jogadores");
  assert.ok(room.results?.some((line) => line.includes("Berry Powder")));
});

test("reinício do bot: a sala volta do banco para a espera e a Berry usada volta para a mochila", async () => {
  const { openDatabase } = await import("../../db/client.js");
  const { RoomRepository } = await import("../../db/repositories/RoomRepository.js");
  const { restoreRooms, getRoom } = await import("./MinigameService.js");
  const store = new RoomRepository(await openDatabase("file::memory:"));
  const bags = { r1: { "oran-berry": 1 }, r2: { "pecha-berry": 1 } };
  const container = { ...fakeContainer(bags, { r1: newGame(), r2: newGame() }), rooms: store } as Container;
  const created = await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "r1", name: "R1" }, { userId: "r2", name: "R2" }] });
  assert.ok("room" in created);
  const room = created.room;
  room.messageId = "m1";
  await choose(container, room, "r1", "oran-berry");
  await choose(container, room, "r2", "pecha-berry");
  await startIfReady(container, room);
  assert.equal(room.status, "countdown");
  assert.deepEqual([bags.r1["oran-berry"], bags.r2["pecha-berry"]], [0, 0]);
  await until(async () => (await store.get<{ status: string }>("minigame", room.id, 0))?.status === "countdown");
  // o processo morreu: a memória some, o banco fica
  const { forgetRoom } = await import("./MinigameService.js");
  forgetRoom(room);
  assert.equal(getRoom(room.id), undefined);
  const restored = await restoreRooms(container);
  assert.deepEqual(restored.map((back) => back.id), [room.id]);
  const back = getRoom(room.id)!;
  assert.equal(back.status, "lobby");
  assert.equal(back.messageId, "m1");
  assert.ok(back.players.every((player) => !player.ready && !player.berry));
  assert.match(back.notice ?? "", /reiniciou/);
  assert.deepEqual([bags.r1["oran-berry"], bags.r2["pecha-berry"]], [1, 1], "as Berries voltaram");
});

test("Dodrio Berry Picking: duas cabeças na mesma Berry, ela vai para uma das duas no sorteio (Random() & 1), não sempre para o dono da coluna", () => {
  const eaterWith = (value: number) => {
    const game = dodrio.newDodrioGame([{ userId: "a", name: "A" }, { userId: "b", name: "B" }, { userId: "c", name: "C" }], fixed(0));
    for (const column of Object.values(game.columns)) column.wait = 99;
    // coluna 6: a cabeça da direita do jogador 0 e a da esquerda do jogador 1 (o dono, em sPlayerIdAtColumn)
    game.columns[6] = { berry: dodrio.BERRY_BLUE, level: dodrio.LEVELS - 1, wait: 1 };
    dodrio.setHead(game, 0, 2);
    dodrio.setHead(game, 1, 0);
    dodrio.tickDodrio(game, fixed(value));
    return game.events.find((event) => event.column === 6)?.player;
  };
  assert.deepEqual([eaterWith(0.1), eaterWith(0.9)].sort(), [0, 1]);
});

test("Dodrio Berry Picking: o limite da dificuldade é u8 (TryIncrementDifficulty), então depois de 250 Berries ele dá a volta", () => {
  const game = dodrio.newDodrioGame([{ userId: "a", name: "A" }, { userId: "b", name: "B" }, { userId: "c", name: "C" }], fixed(0));
  for (const column of Object.values(game.columns)) column.wait = 99;
  game.columns[5] = { berry: dodrio.BERRY_BLUE, level: dodrio.LEVELS - 1, wait: 1 };
  const player = game.players[0]!;
  player.difficulty = 19;
  player.eaten = 249;
  dodrio.tickDodrio(game, fixed(0));
  assert.equal(player.eaten, 250);
  // 70 + 2 * 100 = 270, que no u8 vira 14
  assert.equal(player.difficulty, 20);
});

test("Dodrio Berry Picking: as Berries seguidas são do grupo e só contam com 5 jogadores (UpdateBerriesPickedInRow, dodrio_berry_picking.c:2544)", () => {
  const players = ["a", "b", "c", "d", "e"].map((userId) => ({ userId, name: userId.toUpperCase() }));
  const game = dodrio.newDodrioGame(players, fixed(0));
  const drop = (column: number) => {
    for (const entry of Object.values(game.columns)) entry.wait = 99;
    game.columns[column] = { berry: dodrio.BERRY_BLUE, level: dodrio.LEVELS - 1, wait: 1 };
    dodrio.tickDodrio(game, fixed(0));
  };
  drop(5);
  drop(7);
  assert.deepEqual(game.events.map((event) => event.player), [1], "a coluna 7 é a cabeça do meio do B");
  assert.equal(dodrio.berriesPickedInRow(game), 2, "a do A e a do B contam na mesma sequência");
  drop(0);
  assert.deepEqual(game.events.map((event) => event.player), [undefined], "a coluna 0 ninguém pegou");
  drop(5);
  assert.equal(dodrio.berriesPickedInRow(game), 2, "a que caiu zerou a sequência e o recorde ficou");
  const three = dodrio.newDodrioGame(players.slice(0, 3), fixed(0));
  for (const entry of Object.values(three.columns)) entry.wait = 99;
  three.columns[5] = { berry: dodrio.BERRY_BLUE, level: dodrio.LEVELS - 1, wait: 1 };
  dodrio.tickDodrio(three, fixed(0));
  assert.equal(three.players[0]!.picked[dodrio.BERRY_BLUE], 1);
  assert.equal(dodrio.berriesPickedInRow(three), 0, "com menos de 5 não conta");
});

test("Dodrio Berry Picking: a cada 7 níveis de dificuldade de quem fica na coluna as Berries caem mais rápido (sBerryFallDelays, dodrio_berry_picking.c:2105)", () => {
  const spawn = (difficulty: number, berry?: dodrio.BerryKind) => {
    const game = dodrio.newDodrioGame([{ userId: "a", name: "A" }, { userId: "b", name: "B" }, { userId: "c", name: "C" }], fixed(0));
    for (const entry of Object.values(game.columns)) entry.wait = 99;
    game.players[0]!.difficulty = difficulty;
    game.columns[5] = berry === undefined ? { level: 0, wait: 1 } : { berry, level: 0, wait: 1 };
    dodrio.tickDodrio(game, fixed(0));
    return game.columns[5]!;
  };
  assert.deepEqual([spawn(0).berry, spawn(0).wait], [dodrio.BERRY_BLUE, 3], "40 quadros: 3 passos");
  assert.deepEqual([spawn(7).berry, spawn(7).wait], [dodrio.BERRY_BLUE, 2], "dificuldade 7: 32 quadros, 2 passos");
  assert.equal(spawn(0, dodrio.BERRY_GREEN).wait, 2, "verde, 24 quadros");
  assert.equal(spawn(8, dodrio.BERRY_GREEN).wait, 1, "verde com dificuldade 8: 19 quadros");
  assert.equal(spawn(14, dodrio.BERRY_BLUE).wait, 2, "do 14 em diante fica na última linha (22 quadros)");
});

test("Berry Crush: cada partida que começa soma 1 no BERRY CRUSH do cartão de cada um (ResetGame, berry_crush.c:2428)", async () => {
  const bags = { p1: { "oran-berry": 1 }, p2: { "pecha-berry": 2 } };
  const states = { p1: newGame(), p2: newGame() };
  const container = fakeContainer(bags, states);
  const created = await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "p1", name: "A" }, { userId: "p2", name: "B" }] }, 0);
  assert.ok("room" in created);
  const room = created.room;
  await choose(container, room, "p1", "oran-berry");
  await startIfReady(container, room, 0);
  assert.equal(states.p1.vars.SLIDEDEX_STAT_BERRY_CRUSH, undefined, "ainda falta o outro");
  await choose(container, room, "p2", "pecha-berry");
  await startIfReady(container, room, 0);
  assert.equal(room.status, "countdown");
  assert.equal(states.p1.vars.SLIDEDEX_STAT_BERRY_CRUSH, 1);
  assert.equal(states.p2.vars.SLIDEDEX_STAT_BERRY_CRUSH, 1);
});
