import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { paths } from "../../shared/paths.js";
import { composeSlotFrames, renderSlotScreen, SLOT_BAR, slotFrames } from "./index.js";

const hasAssets = existsSync(path.join(paths.assets, "slot-machine", "cabinet.png"));

test("slot machine: apostando é um PNG 240x160 ampliado 3x; girando e no prêmio é GIF", { skip: !hasAssets }, async () => {
  const base = { reels: [19, 19, 19], stopped: 0, bet: 1, coins: 120, payout: 0 };
  const still = await renderSlotScreen({ ...base, phase: "bet" });
  assert.equal(still.animated, false);
  const meta = await sharp(still.data).metadata();
  assert.deepEqual([meta.width, meta.height], [720, 480]);
  assert.equal(slotFrames({ ...base, phase: "spin" }), 63);
  assert.equal((await renderSlotScreen({ ...base, phase: "spin" })).animated, true);
  assert.equal((await renderSlotScreen({ ...base, phase: "win", payout: 300, wins: [false, false, true, false, false] })).animated, true);
});

test("slot machine: o LeafGreen tem o gabinete e a tabela dele", { skip: !existsSync(path.join(paths.assets, "slot-machine", "leafgreen")) }, async () => {
  for (const help of [false, true]) {
    const screen = { phase: "bet" as const, reels: [19, 5, 10], stopped: 0, bet: 1, coins: 120, payout: 0, help };
    const [fireRed] = await composeSlotFrames(screen);
    const [leafGreen] = await composeSlotFrames({ ...screen, leafGreen: true });
    assert.notDeepEqual(leafGreen!.data, fireRed!.data);
  }
});

test("slot machine: os rolos parados não mudam entre os quadros e os que giram mudam", { skip: !hasAssets }, async () => {
  const frames = await composeSlotFrames({ phase: "spin", reels: [0, 0, 0], stopped: 1, bet: 3, coins: 7, payout: 0 });
  const column = (frame: number, x0: number) => {
    const { data, width } = frames[frame]!;
    let sum = 0;
    for (let y = 52; y < 124; y++) for (let x = x0; x < x0 + 24; x++) sum = (sum * 31 + data[(y * width + x) * 4]!) >>> 0;
    return sum;
  };
  assert.equal(column(0, 68), column(5, 68), "1º rolo parado");
  assert.notEqual(column(0, 108), column(5, 108), "2º rolo girando");
});

test("slot machine: a barra de cima fica só na cor dela, sem os comandos do GBA (◀▶ COMBOS, ▼ APOSTAR, A PARAR, B SAIR)", { skip: !hasAssets }, async () => {
  for (const screen of [{ phase: "bet" as const }, { phase: "bet" as const, help: true }, { phase: "lose" as const }]) {
    const [frame] = await composeSlotFrames({ reels: [0, 5, 10], stopped: 0, bet: 3, coins: 120, payout: 0, ...screen });
    const off: string[] = [];
    for (let y = 0; y < SLOT_BAR.height; y++)
      for (let x = 0; x < 240; x++) {
        const i = (y * 240 + x) * 4;
        const pixel = [frame!.data[i], frame!.data[i + 1], frame!.data[i + 2]];
        if (pixel.some((value, c) => value !== SLOT_BAR.color[c])) off.push(x + "," + y);
      }
    assert.deepEqual(off.slice(0, 5), [], JSON.stringify(screen));
  }
});
