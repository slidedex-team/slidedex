import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeTradeScreen, renderTradeScreen, TRADE_BOTTOM, TRADE_TEXT, type TradeMon } from "./index.js";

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

test("tela de troca: sem o botão CANCEL do GBA, o canto de baixo mostra só as listras do fundo", async () => {
  const party = [mon(), mon({ name: "Pidgey", species: 16, level: 9 })];
  const base = await (await loadDefaultBattleAssets()).image("assets/trade/base.png");
  assert.ok(!("cancel" in TRADE_TEXT), "nenhum texto de CANCELAR para desenhar");
  for (const selected of [undefined, 0]) {
    const screen = await composeTradeScreen({ sides: [{ name: "Red", party, selected }, { name: "Blue", party, selected }], message: selected === undefined ? TRADE_TEXT.chooseMon : TRADE_TEXT.confirm });
    // onde ficava o botão laranja (x 195-236, y 144-159): igual ao base.png
    const top = TRADE_BOTTOM.y + TRADE_BOTTOM.height;
    assert.ok(sameRegion(screen, base, 184, top, 240 - 184, 160 - top), "canto do CANCEL igual ao fundo");
  }
});
