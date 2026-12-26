import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { EditionId } from "../../../domain/games.js";
import { seededRng } from "../../../domain/pokemon/rng.js";
import { paths } from "../../../shared/paths.js";
import { slotsPacks } from "../../hoenn-render/slots.js";
import { loadScenePacks } from "../../hoenn-scenes/machine.js";
import { newSlots, playRound, Slots, SlotsMatch, SlotsSymbol, type SlotsState } from "../../hoenn-scenes/slots.js";
import { mapEntry } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { startScript } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { emeraldAct } from "./screens.js";
import { betCoins, pressStop, slotMachineId, spinReels, type SlotsPause } from "./slots.js";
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
async function sit(p: Player, seat = 0): Promise<SlotsPause> {
  p.state.frames = [];
  await startScript(p, "MauvilleCity_GameCorner_EventScript_SlotMachine" + seat, mapEntry);
  const pause = p.state.script?.pause;
  assert.equal(pause?.kind, "mauville-slots", p.state.frames.map((frame) => frame.text).join(" "));
  return pause as SlotsPause;
}
const PAYS: Record<SlotsMatch, number> = { [SlotsMatch.Cherry]: 2, [SlotsMatch.SideCherry]: 4, [SlotsMatch.Replay]: 0, [SlotsMatch.Lotad]: 6, [SlotsMatch.Azurill]: 12, [SlotsMatch.Power]: 3, [SlotsMatch.MixedSeven]: 90, [SlotsMatch.RedSeven]: 300, [SlotsMatch.BlueSeven]: 300, [SlotsMatch.None]: 0 };

test("slots de Mauville: sem Coin Case não joga, e a máquina vem de GetSlotMachineId", async () => {
  const none = gambler(50);
  none.bag.delete("ITEM_COIN_CASE");
  await startScript(none, "MauvilleCity_GameCorner_EventScript_SlotMachine3", mapEntry);
  assert.equal(none.state.script?.pause, undefined);
  const p = gambler(50);
  p.state.trends = [{ words: ["A", "B"], trendiness: 40, max: 60, gaining: true, rand: 20 }];
  // (40 + 20 + semente) % 12: a semente 12 dá a menos generosa, a 11 a mais generosa
  assert.deepEqual([0, 1, 7, 9, 11].map((seat) => slotMachineId(p, seat)), [0, 1, 5, 4, 3]);
  assert.equal((await sit(p, 7)).slots.machine, 5);
  tvOf(p.state).news = [{ kind: 2, state: "active", days: 0 }];
  assert.deepEqual([0, 1, 7, 9, 11].map((seat) => slotMachineId(p, seat)), [3, 3, 5, 5, 4]);
});

test("slots de Mauville: a aposta sai na hora, 3 fichas giram e as linhas pagam a tabela do jogo", { skip }, async () => {
  const p = gambler(600, 5);
  const pause = await sit(p, 7);
  const packs = await loadScenePacks();
  let replays = 0;
  let paid = 0;
  for (let game = 0; game < 60; game++) {
    const bet = (game % 3) + 1;
    const before = Number(p.state.vars.SLIDEDEX_COINS);
    assert.ok(betCoins(p, pause, bet));
    assert.equal(p.state.vars.SLIDEDEX_COINS, before - bet);
    await spinReels(p, pause);
    let coins = before - bet;
    while (pause.round) {
      const reel = pause.round.stops.length % 3;
      const result = await pressStop(p, pause);
      assert.equal(result !== undefined, reel === 2);
      if (!result) continue;
      assert.equal(result.payout, result.lines.reduce((sum, { match }) => sum + PAYS[match], 0));
      assert.ok(result.lines.every(({ line }) => line < [0, 1, 3, 5][bet]!));
      assert.equal(result.replay, result.lines.some(({ match }) => match === SlotsMatch.Replay));
      coins += result.payout;
      assert.equal(p.state.vars.SLIDEDEX_COINS, coins);
      if (result.replay) replays++;
      if (result.payout) paid++;
      if (game % 10 === 0) assert.deepEqual(playRound(packs, pause.last!.round).result, result, "a rodada refeita dá igual");
    }
    assert.equal(pause.slots.coins, coins);
  }
  assert.ok(paid > 0 && replays > 0, paid + " prêmios, " + replays + " Replays");
  assert.equal(p.state.vars.VAR_DAILY_SLOTS, 60 + replays);
});

test("slots de Mauville: no Reel Time o rolo para onde a mira manda", { skip }, async () => {
  const packs = await loadScenePacks();
  const start: SlotsState = { ...newSlots(0, 100, false), spinsLeft: 3, spinsUsed: 1, bolts: 4 };
  for (const [symbol, match] of [[SlotsSymbol.RedSeven, SlotsMatch.RedSeven], [SlotsSymbol.BlueSeven, SlotsMatch.BlueSeven]] as const) {
    for (let seed = 0; seed < 12; seed++) {
      const game = new Slots(packs, start);
      game.spin(1, seed);
      assert.ok(game.reelTime);
      game.stop(game.untilSymbol(symbol));
      game.stop(game.untilSymbol(symbol));
      const result = game.stop(game.untilSymbol(symbol))!;
      assert.deepEqual(result.lines, [{ line: 0, match }]);
      assert.equal(result.payout, 300);
      // o Big Bonus acaba com o Reel Time; o azul deixa a máquina com sorte
      assert.deepEqual([result.state.spinsLeft, result.state.lucky, result.state.coins], [0, symbol === SlotsSymbol.BlueSeven, 399]);
    }
  }
});

test("slots de Mauville: o sorteio do Reel Time dá rodadas e gasta os raios, ou não dá e eles ficam", { skip }, async () => {
  const packs = await loadScenePacks();
  const start: SlotsState = { ...newSlots(5, 100, false), bolts: 16 };
  let won = 0;
  let lost = 0;
  for (const seed of [93, 266, 386, 488]) {
    const game = new Slots(packs, start);
    game.spin(3, seed);
    assert.ok(game.lottery);
    const { spinsLeft, bolts } = game.state;
    if (spinsLeft) won++;
    else lost++;
    assert.equal(bolts, spinsLeft ? 0 : 16);
  }
  assert.ok(won && lost, won + " / " + lost);
});

test("slots de Mauville: as fichas param em 9999, e sem fichas o jogo acaba", { skip }, async () => {
  const packs = await loadScenePacks();
  const rich = new Slots(packs, { ...newSlots(0, 9999, false), spinsLeft: 1 });
  rich.spin(1, 1);
  for (let reel = 0; reel < 3; reel++) rich.stop(rich.untilSymbol(SlotsSymbol.RedSeven));
  assert.equal(rich.state.coins, 9999);
  assert.equal(new Slots(packs, newSlots(0, 0, false)).over, true);
});

test("slots de Mauville: os cliques, a ajuda e sair com a aposta de volta e o aviso à TV", { skip }, async () => {
  const p = gambler(5, 9);
  const pause = await sit(p);
  const act = (...args: (string | number)[]) => emeraldAct(session(p), args.map(String), []);
  assert.deepEqual(tvOf(p.state).gamer, { game: "slots", coins: 5 });
  await act("help");
  assert.equal(pause.help, true);
  await act("bet", 1, 0);
  await act("bet", 1, 0);
  assert.deepEqual([pause.bet, pause.help, p.state.vars.SLIDEDEX_COINS], [1, undefined, 4], "o clique repetido não aposta de novo");
  await act("bet", 2, 1, "max");
  assert.equal(pause.round?.stops.length, 0);
  await act("quit");
  assert.ok(pause.round, "com os rolos girando não dá para sair");
  await act("stop", 0);
  await act("stop", 0);
  assert.equal(pause.round?.stops.length, 1, "o clique repetido não para outro rolo");
  while (pause.round) await act("stop", pause.round.stops.length);
  const coins = Number(p.state.vars.SLIDEDEX_COINS);
  p.state.vars.SLIDEDEX_COINS = 1;
  pause.slots.coins = 1;
  await act("bet", 1, 0);
  await act("quit");
  assert.equal(p.state.vars.SLIDEDEX_COINS, 1);
  assert.equal(p.state.script, undefined);
  assert.equal(tvOf(p.state).gamer, undefined);
  assert.ok(coins >= 2);
});

test("slots de Mauville: a máquina é vermelha em Ruby, azul em Sapphire e a de sempre no Emerald", { skip }, async () => {
  const cabinet = async (edition: EditionId) => {
    const { data, symbols } = (await slotsPacks(edition)).graphics;
    const { offset } = symbols.gSlotMachineMenu_Pal!;
    const color = new DataView(data.buffer, data.byteOffset).getUint16(offset + 4 * 2, true);
    return [color & 31, (color >> 5) & 31, color >> 10];
  };
  assert.deepEqual([await cabinet("ruby"), await cabinet("sapphire"), await cabinet("emerald")], [[27, 5, 0], [14, 21, 31], [16, 26, 21]]);
  assert.equal(await slotsPacks("emerald"), await loadScenePacks());
});
