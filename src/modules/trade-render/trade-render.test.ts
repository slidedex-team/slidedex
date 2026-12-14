import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { RgbaImage } from "../battle-render/image.js";
import { composeTradeScreen, renderTradeScreen, TRADE_TEXT, type TradeMon } from "./index.js";

const mon = (extra: Partial<TradeMon> = {}): TradeMon => ({ species: 6, name: "Charizard", level: 36, gender: "male", moves: ["Flamethrower", "Slash"], ...extra });

function sameRegion(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) {
    const start = (py * a.width + x) * 4;
    if (Buffer.compare(Buffer.from(a.data.subarray(start, start + width * 4)), Buffer.from(b.data.subarray(start, start + width * 4))) !== 0) return false;
  }
  return true;
}

test("tela de troca: 240x160 ampliada 3x, como a tela de equipe", async () => {
  const png = await renderTradeScreen({ sides: [{ name: "Red", party: [mon(), mon({ level: 5 })] }, { name: "Blue", party: [mon({ gender: "female" })] }], message: TRADE_TEXT.chooseMon });
  const meta = await sharp(png).metadata();
  assert.deepEqual([meta.width, meta.height], [720, 480]);
});

test("tela de troca: escolher um Pokémon troca só a caixa daquele lado pela dos golpes (DrawSelectedMonScreen)", async () => {
  const party = [mon(), mon({ name: "Pidgey", species: 16, level: 9 })];
  const before = await composeTradeScreen({ sides: [{ name: "Red", party }, { name: "Blue", party }], message: TRADE_TEXT.chooseMon });
  const after = await composeTradeScreen({ sides: [{ name: "Red", party }, { name: "Blue", party, selected: 1 }], message: TRADE_TEXT.chooseMon });
  assert.ok(sameRegion(before, after, 0, 0, 120, 136), "o lado de quem ainda escolhe fica igual");
  assert.ok(!sameRegion(before, after, 120, 0, 120, 136), "o lado de quem escolheu mostra o Pokémon com os golpes");
});
