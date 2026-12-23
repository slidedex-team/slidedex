import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { seededRng } from "../../../domain/pokemon/rng.js";
import { paths } from "../../../shared/paths.js";
import { loadScenePacks } from "../../hoenn-scenes/machine.js";
import { playBoard, SPECIAL_RATE, type RouletteBoard } from "../../hoenn-scenes/roulette.js";
import { mapEntry } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { startScript } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { minBetOf, multiplierOf, openBets, placeBet, type RoulettePause } from "./roulette.js";
import { emeraldAct } from "./screens.js";
import { tvOf } from "./tv.js";

const generated = existsSync(paths.resolve("src/modules/battle-anim/generated/emerald-scenes.ts")) && existsSync(paths.resolve("assets/hoenn/scenes/graphics.bin"));
const skip = generated ? false : "rode npx tsx tools/scraper/cli.ts hoenn-screens scenes";
const world = loadWorld("hoenn");

function gambler(coins: number, seed = 1): Player {
  const p = player(world);
  Object.assign(p, { state: { ...newHoennGame(), map: "MAP_MAUVILLE_CITY_GAME_CORNER" }, rng: seededRng(seed), localTime: () => ({ days: 1, hours: 12, minutes: 0 }) });
  p.bag.set("ITEM_COIN_CASE", 1);
  p.state.vars.SLIDEDEX_COINS = coins;
  return p;
}
const session = (p: Player) => ({ host: p, state: p.state, userId: "u1", container: {} }) as unknown as Session;
const said = (p: Player) => p.state.frames.map((frame) => frame.text).join(" ");
async function sit(p: Player, table: 1 | 2): Promise<RoulettePause> {
  p.state.frames = [];
  await startScript(p, "Roulette_EventScript_Table" + table, mapEntry);
  const pause = p.state.script?.pause;
  assert.equal(pause?.kind, "roulette", said(p));
  return pause as RoulettePause;
}

test("Roulette: sem Coin Case ou sem fichas para a mesa, não senta", async () => {
  const none = gambler(50);
  none.bag.delete("ITEM_COIN_CASE");
  await startScript(none, "Roulette_EventScript_Table1", mapEntry);
  assert.equal(none.state.script?.pause, undefined);
  assert.match(said(none), /Coin Case/i);
  const poor = gambler(2);
  await startScript(poor, "Roulette_EventScript_Table2", mapEntry);
  assert.equal(poor.state.script, undefined);
  assert.equal(poor.state.vars.VAR_0x8004, 1);
  assert.match(said(poor), /fichas suficientes/);
});

test("Roulette: as apostas mínimas das duas mesas, e as do dia de bônus", async () => {
  assert.equal(minBetOf((await sit(gambler(50), 1)).board.table), 1);
  assert.equal(minBetOf((await sit(gambler(50), 2)).board.table), 3);
  const bonus = (table: 1 | 2) => {
    const p = gambler(50);
    tvOf(p.state).news = [{ kind: 2, state: "active", days: 0 }];
    return sit(p, table);
  };
  assert.deepEqual([(await bonus(1)).board.table, (await bonus(2)).board.table], [SPECIAL_RATE, SPECIAL_RATE + 1]);
  assert.deepEqual([minBetOf(SPECIAL_RATE), minBetOf(SPECIAL_RATE + 1)], [1, 6]);
});

test("Roulette: o prêmio cresce com o que já saiu, como em GetMultiplier", { skip }, async () => {
  assert.deepEqual([multiplierOf([], 6), multiplierOf([], 1), multiplierOf([], 5)], [12, 4, 3]);
  assert.deepEqual([multiplierOf([6, 11], 1), multiplierOf([6, 11, 16], 1), multiplierOf([6, 7, 8], 5), multiplierOf([6, 7, 8, 9], 5), multiplierOf([6], 6)], [12, 0, 12, 0, 0]);
  const packs = await loadScenePacks();
  for (const table of [0, 1, SPECIAL_RATE, SPECIAL_RATE + 1]) {
    const board: RouletteBoard = { table, coins: 300, hours: 5, spins: [] };
    for (let ball = 0; ball < 6; ball++) {
      const { game } = playBoard(packs, board);
      if (ball) game.keepPlaying();
      assert.equal(game.minBet, minBetOf(table));
      for (let bet = 1; bet < 20; bet++) assert.equal(game.multiplier(bet), multiplierOf(game.hits, bet), "mesa " + table + ", aposta " + bet + ", " + game.hits);
      const bets = openBets(game.hits);
      board.spins.push({ bet: bets[(ball * 5 + table) % bets.length]!, seed: table * 10 + ball });
    }
  }
});

test("Roulette: aposta, paga, limpa o tabuleiro na sexta bola e a jogada refeita dá o mesmo resultado", { skip }, async () => {
  const packs = await loadScenePacks();
  const p = gambler(200, 7);
  const pause = await sit(p, 2);
  let won = 0;
  for (let ball = 1; ball <= 12; ball++) {
    const before = Number(p.state.vars.SLIDEDEX_COINS);
    const bet = openBets(pause.hits).filter((option) => option % 5 === 0)[0]!;
    const pays = multiplierOf(pause.hits, bet) * 3;
    const wins = pause.board.wins ?? 0;
    const result = await placeBet(p, pause, bet);
    const hit = Math.floor(result.square / 5) === bet / 5;
    assert.equal(result.won, hit);
    if (hit) won++;
    else assert.equal(result.wins, 0);
    assert.equal(p.state.vars.SLIDEDEX_COINS, before - 3 + (hit ? pays : 0));
    assert.equal(result.cleared, ball % 6 === 0);
    assert.equal(pause.hits.length, ball % 6);
    assert.equal(new Set(pause.hits).size, pause.hits.length, "a bola nunca para numa casa ocupada");
    assert.ok(wins >= 0);
    assert.deepEqual(playBoard(packs, pause.last!.board).result, result);
  }
  assert.ok(won > 0, "nenhuma vitória nas 12 bolas");
  assert.equal(p.state.vars.VAR_DAILY_ROULETTE, 12);
  assert.ok(Number(p.state.vars.SLIDEDEX_STAT_CONSECUTIVE_ROULETTE_WINS) > 0);
});

test("Roulette: as fichas param em 9999 e, sem a aposta mínima, o jogo acaba", { skip }, async () => {
  const packs = await loadScenePacks();
  let full = 0;
  let broke = 0;
  for (let seed = 0; seed < 40 && !(full && broke); seed++) {
    const rich = playBoard(packs, { table: 1, coins: 9999, hours: 12, spins: [{ bet: 5, seed }] }).result!;
    if (rich.won) full = rich.coins;
    const poor = playBoard(packs, { table: 1, coins: 4, hours: 12, spins: [{ bet: 6, seed }] }).result!;
    assert.equal(poor.over, !poor.won);
    if (poor.over) broke = poor.coins;
  }
  assert.equal(full, 9999);
  assert.equal(broke, 1);
});

test("Roulette: o clique velho não aposta de novo, e sair segue o script e avisa a TV", { skip }, async () => {
  const p = gambler(60, 3);
  const pause = await sit(p, 1);
  assert.deepEqual(tvOf(p.state).gamer, { game: "roulette", coins: 60 });
  await emeraldAct(session(p), ["bet", "0"], ["6"]);
  assert.equal(pause.last?.board.spins.length, 1);
  const coins = p.state.vars.SLIDEDEX_COINS;
  await emeraldAct(session(p), ["bet", "0"], ["7"]);
  assert.equal(p.state.vars.SLIDEDEX_COINS, coins);
  p.state.vars.SLIDEDEX_COINS = 0;
  await emeraldAct(session(p), ["quit"], []);
  assert.equal(p.state.script, undefined);
  assert.equal(p.state.vars.VAR_0x8004, 1);
  assert.equal(tvOf(p.state).gamer, undefined);
  assert.ok(tvOf(p.state).shows.some((show) => show?.kind === "FIND_THAT_GAMER"), "perdeu 60 fichas");
});
