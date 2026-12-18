import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { RgbaImage } from "../battle-render/image.js";
import { composePcScreen, pcCursorPoint, pcDefaultWallpaper, renderPcScreen, type PcMon, type PcScreen } from "./index.js";

const mon = (name: string, level: number): PcMon => ({ name, speciesName: name, level, gender: "male" });
const box = (cursor: PcScreen["cursor"], showParty = false): PcScreen => ({
  box: { name: "CAIXA 1", wallpaper: 0, mons: [mon("Pidgey", 3), null, mon("Rattata", 4), ...Array(27).fill(null)] },
  party: [mon("Charmander", 7)],
  showParty,
  cursor,
});

function sameRegion(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) {
    const start = (py * a.width + x) * 4;
    if (Buffer.compare(Buffer.from(a.data.subarray(start, start + width * 4)), Buffer.from(b.data.subarray(start, start + width * 4))) !== 0) return false;
  }
  return true;
}

test("PC: a mão segue GetCursorCoordsByPos e os papéis de parede padrão giram de 4 em 4", () => {
  assert.deepEqual(pcCursorPoint({ area: "box", index: 0 }), { x: 100, y: 32 });
  assert.deepEqual(pcCursorPoint({ area: "box", index: 7 }), { x: 124, y: 56 });
  assert.deepEqual(pcCursorPoint({ area: "party", index: 0 }), { x: 104, y: 52 });
  assert.deepEqual(pcCursorPoint({ area: "party", index: 3 }), { x: 152, y: 52 });
  assert.deepEqual([0, 1, 4, 13].map(pcDefaultWallpaper), [0, 1, 0, 1]);
});

test("PC: 240x160 ampliado 3x", async () => {
  const meta = await sharp(await renderPcScreen(box({ area: "box", index: 0 }))).metadata();
  assert.deepEqual([meta.width, meta.height], [720, 480]);
});

test("PC: com o cursor num Pokémon os dados aparecem à esquerda; num espaço vazio a janela fica limpa", async () => {
  const [filled, empty] = await Promise.all([composePcScreen(box({ area: "box", index: 0 })), composePcScreen(box({ area: "box", index: 1 }))]);
  assert.ok(!sameRegion(filled, empty, 0, 88, 72, 56), "nome e nível só com um Pokémon");
});

test("PC: o painel da equipe aberto não tem o botão CANCEL (só o fundo listrado do painel)", async () => {
  const open = await composePcScreen(box({ area: "party", index: 0 }, true));
  // listras horizontais: cada linha onde ficava o botão (x 136-167, y 138-149) tem a mesma cor do painel mais à esquerda
  for (let y = 138; y < 150; y++) {
    const stripe = open.data.subarray((y * open.width + 100) * 4, (y * open.width + 100) * 4 + 3).join();
    for (let x = 136; x < 168; x++) assert.equal(open.data.subarray((y * open.width + x) * 4, (y * open.width + x) * 4 + 3).join(), stripe, `${x},${y}`);
  }
});

test("PC: o painel da equipe cobre o começo da caixa", async () => {
  const [closed, open] = await Promise.all([composePcScreen(box({ area: "box", index: 2 })), composePcScreen(box({ area: "party", index: 0 }, true))]);
  assert.ok(!sameRegion(closed, open, 80, 40, 96, 100));
});
