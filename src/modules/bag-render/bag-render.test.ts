import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { BattleAssets } from "../battle-render/assets.js";
import { encodeText } from "../battle-render/font.js";
import type { RgbaImage } from "../battle-render/image.js";
import { BagAssets } from "./assets.js";
import { BAG_LAYOUT, BERRY_POUCH_LAYOUT, TM_CASE_LAYOUT, bagListView, discPosition } from "./layout.js";
import { composeBagScreen, renderBagScreen, type BagScreen } from "./screen.js";

const assetsPromise = BattleAssets.load().then((battle) => BagAssets.load(undefined, battle));

const potion = { name: "potion", displayName: "Potion", quantity: 5 };
const bicycle = { name: "bicycle", displayName: "Bicycle", quantity: 1 };

function pixel(image: RgbaImage, x: number, y: number): number[] {
  const o = (y * image.width + x) * 4;
  return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!];
}

function countColor(image: RgbaImage, color: readonly number[], x: number, y: number, width: number, height: number): number {
  let count = 0;
  for (let py = y; py < y + height; py++) for (let px = x; px < x + width; px++) if (pixel(image, px, py).every((value, i) => value === color[i])) count++;
  return count;
}

function sameRegion(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) for (let px = x; px < x + width; px++) if (pixel(a, px, py).join() !== pixel(b, px, py).join()) return false;
  return true;
}

test("bagListView inclui a linha CANCEL e mantém o cursor visível", () => {
  assert.deepEqual(bagListView(3, 0, 0, 6, true), { rows: 4, shown: 4, cursor: 0, scroll: 0 });
  assert.deepEqual(bagListView(10, 10, 0, 6, true), { rows: 11, shown: 6, cursor: 10, scroll: 5 });
  assert.deepEqual(bagListView(10, 2, 9, 6, true), { rows: 11, shown: 6, cursor: 2, scroll: 2 });
  assert.deepEqual(bagListView(10, 99, -4, 8, true), { rows: 11, shown: 8, cursor: 10, scroll: 3 });
});

test("bagListView sem CANCEL (padrão): o cursor do fim cai no último item e a lista vazia não rola", () => {
  assert.deepEqual(bagListView(3, 0, 0, 6), { rows: 3, shown: 3, cursor: 0, scroll: 0 });
  assert.deepEqual(bagListView(10, 10, 0, 6), { rows: 10, shown: 6, cursor: 9, scroll: 4 });
  assert.deepEqual(bagListView(10, 99, -4, 8), { rows: 10, shown: 8, cursor: 9, scroll: 2 });
  assert.deepEqual(bagListView(0, 0, 0, 6), { rows: 0, shown: 0, cursor: 0, scroll: 0 });
  assert.deepEqual(bagListView(0, 3, 5, 6), { rows: 0, shown: 0, cursor: 0, scroll: 0 });
});

test("{NO} e {CLEAR n} do Emerald viram o glifo 0x108 e um avanço relativo", async () => {
  const { charmap } = await (await assetsPromise).battle.fontSet("emerald");
  const tokens = encodeText("{NO}01{CLEAR 7}DIG", charmap);
  assert.deepEqual(tokens[0], { type: "glyph", id: 0x108 });
  assert.deepEqual(tokens[3], { type: "clear", width: 7 });
});

test("Mochila FRLG: 240x160, cursor na lista e setas de rolagem só quando há mais linhas", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const { list } = BAG_LAYOUT["firered-leafgreen"];
  const palette = set.windowPalette.male;
  const base: BagScreen = { versionGroup: "firered-leafgreen", gender: "male", pocket: "items", items: [potion], cursor: 0, scroll: 0 };
  const image = await composeBagScreen(base, { assets });
  assert.equal(image.width, 240);
  assert.equal(image.height, 160);
  const background = await assets.battle.image(set.background.male);
  // "▶" em cursor_X 1 com as cores {2, 3} do template da lista
  assert.ok(countColor(image, palette[2]!, list.x + list.cursorX, list.y + list.upTextY, 8, 14) > 0);
  // 2 linhas (POTION + CANCEL) cabem: sem setas em (160, 8) e (160, 104)
  assert.ok(sameRegion(image, background, 152, 0, 16, 16));
  const many = Array.from({ length: 8 }, (_, i) => ({ ...potion, quantity: i + 1 }));
  const scrolled = await composeBagScreen({ ...base, items: many, cursor: 4, scroll: 2, cancel: true }, { assets });
  assert.ok(!sameRegion(scrolled, background, 152, 0, 16, 16));
  assert.ok(!sameRegion(scrolled, background, 152, 96, 16, 16));
});

test("Mochila FRLG: sem quantidade no bolso de itens-chave, TM Case em azul e cursor cinza ao vender", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const { list, quantity } = BAG_LAYOUT["firered-leafgreen"];
  const palette = set.windowPalette.female;
  const quantityX = list.x + ("x" in quantity ? quantity.x : 0);
  const items = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "items", items: [potion], cursor: 0, scroll: 0 }, { assets });
  assert.ok(countColor(items, palette[2]!, quantityX, list.y + list.upTextY, 30, 13) > 0);
  const key = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "key-items", items: [{ ...bicycle }, { name: "tm-case", displayName: "TM Case", quantity: 1 }], cursor: 1, scroll: 0 }, { assets });
  assert.equal(countColor(key, palette[2]!, quantityX, list.y + list.upTextY, 30, 13), 0);
  assert.ok(countColor(key, palette[8]!, list.x + list.itemX, list.y + list.upTextY + list.rowHeight, 60, 14) > 0);
  const selling = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "items", items: [potion], cursor: 0, scroll: 0, money: 1234 }, { assets });
  assert.ok(countColor(selling, palette[3]!, list.x + list.cursorX, list.y + list.upTextY, 8, 14) > 0);
  assert.deepEqual(pixel(selling, 8 + 60, 8 + 4), [...set.moneyBox.palette[1]!]);
});

test("Mochila Emerald: a descrição quebra antes da borda da lista", async () => {
  const assets = await assetsPromise;
  const screen: BagScreen = { versionGroup: "emerald", gender: "female", pocket: "key-items", items: [{ name: "mach-bike", displayName: "Mach Bike", quantity: 1 }], cursor: 0, scroll: 0 };
  const empty = await composeBagScreen(screen, { assets });
  const filled = await composeBagScreen({ ...screen, description: "Uma bicicleta rápida." }, { assets });
  for (let y = 104; y < 152; y++) for (let x = 106; x < 112; x++) assert.deepEqual(pixel(filled, x, y), pixel(empty, x, y));
});

test("Mochila Emerald: indicador do bolso, bolsos inexistentes e PNG ampliado 3x", async () => {
  const assets = await assetsPromise;
  const set = assets.set("emerald");
  const indicator = await assets.battle.image(set.pocketIndicator!.male.current);
  const berries = await composeBagScreen({ versionGroup: "emerald", gender: "male", pocket: "berries", items: [{ name: "oran-berry", displayName: "Oran Berry", quantity: 12 }], cursor: 0, scroll: 0 }, { assets });
  // DrawPocketIndicatorSquare(BERRIES_POCKET = 3): tile (3 + 5, 3)
  assert.deepEqual(pixel(berries, 64 + 3, 24 + 3), pixel(indicator, 3, 3));
  await assert.rejects(composeBagScreen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "pc" as BagScreen["pocket"], items: [], cursor: 0, scroll: 0 }, { assets }), /não existe/);
  const png = await renderBagScreen({ versionGroup: "emerald", gender: "female", pocket: "items", items: [potion], cursor: 1, scroll: 0 }, { assets });
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 720);
  assert.equal(meta.height, 480);
});

const cut = { name: "hm01", displayName: "HM01", quantity: 1, moveName: "Cut", move: { type: "normal", power: 50, accuracy: 95, pp: 30 } };
const flamethrower = { name: "tm35", displayName: "TM35", quantity: 2, moveName: "Flamethrower", move: { type: "fire", power: 95, accuracy: 100, pp: 15 } };
const surfTm = { name: "tm03", displayName: "TM03", quantity: 1, moveName: "Water Pulse", move: { type: "water", power: 60, accuracy: 100, pp: 20 } };

test("discPosition segue SetDiscSpritePosition (HMs primeiro, 58 discos)", () => {
  assert.deepEqual(discPosition({ hm: 1 }), { x: 41, y: 46 });
  assert.deepEqual(discPosition({ tm: 1 }), { x: 40, y: 47 });
  assert.deepEqual(discPosition({ tm: 50 }), { x: 28, y: 53 });
});

test("TM Case FRLG: 240x160, ícone HM, quantidade só nos TMs e disco colorido pelo tipo", async () => {
  const assets = await assetsPromise;
  const tmCase = assets.set("firered-leafgreen").cases!.tmCase;
  const { list, quantity, hmIcon } = TM_CASE_LAYOUT;
  const base: BagScreen = { versionGroup: "firered-leafgreen", gender: "male", pocket: "tm-hm", items: [cut, flamethrower], cursor: 1, scroll: 0 };
  const fire = await composeBagScreen(base, { assets });
  assert.equal(fire.width, 240);
  assert.equal(fire.height, 160);
  const icon = await assets.battle.image(tmCase.hmIcon);
  const hmPixel = pixel(icon, 2, 2);
  assert.deepEqual(pixel(fire, list.x + hmIcon.x + 2, list.y + list.upTextY + 2), hmPixel);
  // "×qtd" em 126 só na linha do TM
  const qx = list.x + quantity.x;
  assert.equal(countColor(fire, tmCase.listPalette[2]!, qx, list.y + list.upTextY, 26, 13), 0);
  assert.ok(countColor(fire, tmCase.listPalette[2]!, qx, list.y + list.upTextY + list.rowHeight, 26, 13) > 0);
  // disco acima do estojo: muda com o tipo do golpe e some no FECHAR
  const water = await composeBagScreen({ ...base, items: [cut, surfTm] }, { assets });
  const close = await composeBagScreen({ ...base, cursor: 2, cancel: true }, { assets });
  const empty = await composeBagScreen({ ...base, items: [], cursor: 0, cancel: true }, { assets });
  const disc = discPosition({ tm: 35 });
  assert.ok(!sameRegion(fire, water, disc.x - 16, disc.y - 16, 32, 12));
  assert.ok(!sameRegion(fire, close, disc.x - 16, disc.y - 16, 32, 12));
  assert.ok(sameRegion(close, empty, 0, 0, 80, 100));
  // PrintMoveInfo: ícone do tipo em (56, 104) e "---" quando nada está selecionado
  const typeIcon = await assets.battle.image(tmCase.typeIcons.fire!);
  assert.deepEqual(pixel(fire, 56 + 16, 104 + 6), pixel(typeIcon, 16, 6));
  assert.ok(!sameRegion(fire, close, 56, 104, 32, 12));
});

test("TM Case FRLG: até 5 linhas com setas de rolagem em (160, 8) e (160, 88)", async () => {
  const assets = await assetsPromise;
  const background = await assets.battle.image(assets.set("firered-leafgreen").cases!.tmCase.background.female);
  const many = Array.from({ length: 6 }, (_, i) => ({ ...flamethrower, name: `tm${String(i + 10).padStart(2, "0")}` }));
  const top = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "tm-hm", items: many, cursor: 0, scroll: 0 }, { assets });
  // só as metades fora da janela da lista (y < 8 e y >= 88)
  assert.ok(sameRegion(top, background, 152, 0, 16, 8));
  assert.ok(!sameRegion(top, background, 152, 88, 16, 8));
  const bottom = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "tm-hm", items: many, cursor: 6, scroll: 0 }, { assets });
  assert.ok(!sameRegion(bottom, background, 152, 0, 16, 8));
  assert.ok(sameRegion(bottom, background, 152, 88, 16, 8));
  assert.equal(TM_CASE_LAYOUT.maxShowed, 5);
});

test("Berry Pouch FRLG: sprite da bolsa, ícone da berry/retorno e estado vazio", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const pouch = set.cases!.berryPouch;
  const { list, pouch: sprite, itemIcon } = BERRY_POUCH_LAYOUT;
  const oran = { name: "oran-berry", displayName: "Oran Berry", quantity: 12 };
  const full = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "berries", items: [oran], cursor: 0, scroll: 0 }, { assets });
  const empty = await composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "berries", items: [], cursor: 0, scroll: 0, cancel: true }, { assets });
  const background = await assets.battle.image(pouch.background.female);
  assert.equal(empty.width, 240);
  assert.ok(!sameRegion(empty, background, sprite.x - 32, sprite.y - 32, 64, 64));
  const returnIcon = await assets.battle.image(set.returnIcon);
  const berryIcon = await assets.battle.image(set.icons["oran-berry"]!);
  const corner = { x: itemIcon.x - 16, y: itemIcon.y - 16 };
  const opaque = (image: RgbaImage) => {
    for (let y = 4; y < 28; y++) for (let x = 4; x < 28; x++) if (image.data[(y * image.width + x) * 4 + 3]) return { x, y };
    throw new Error("ícone vazio");
  };
  const r = opaque(returnIcon);
  assert.deepEqual(pixel(empty, corner.x + r.x, corner.y + r.y), pixel(returnIcon, r.x, r.y));
  const b = opaque(berryIcon);
  assert.deepEqual(pixel(full, corner.x + b.x, corner.y + b.y), pixel(berryIcon, b.x, b.y));
  // quantidade em 110 com as cores {2, 3} da paleta 15
  assert.ok(countColor(full, pouch.windowPalette[2]!, list.x + 110, list.y + list.upTextY, 30, 13) > 0);
  assert.equal(countColor(empty, pouch.windowPalette[2]!, list.x + 110, list.y + list.upTextY, 30, 13), 0);
  assert.equal(BERRY_POUCH_LAYOUT.maxShowed, 7);
});

test("Padrão sem CANCELAR/FECHAR: cursor do fim no último item; lista vazia sem cursor, descrição nem ícone de voltar", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const same = (a: RgbaImage, b: RgbaImage) => sameRegion(a, b, 0, 0, a.width, a.height);
  const screens: BagScreen[] = [
    { versionGroup: "firered-leafgreen", gender: "male", pocket: "items", items: [potion, { ...potion, name: "antidote", displayName: "Antidote" }], cursor: 2, scroll: 0 },
    { versionGroup: "emerald", gender: "female", pocket: "items", items: [potion, { ...potion, name: "antidote", displayName: "Antidote" }], cursor: 2, scroll: 0 },
    { versionGroup: "firered-leafgreen", gender: "male", pocket: "tm-hm", items: [cut, flamethrower], cursor: 2, scroll: 0 },
    { versionGroup: "firered-leafgreen", gender: "male", pocket: "berries", items: [{ name: "oran-berry", displayName: "Oran Berry", quantity: 1 }, { name: "pecha-berry", displayName: "Pecha Berry", quantity: 2 }], cursor: 2, scroll: 0 },
  ];
  for (const screen of screens) {
    const end = await composeBagScreen(screen, { assets });
    const last = await composeBagScreen({ ...screen, cursor: 1 }, { assets });
    const cancel = await composeBagScreen({ ...screen, cancel: true }, { assets });
    assert.ok(same(end, last), `${screen.versionGroup} ${screen.pocket}: o cursor além da lista fica no último item`);
    assert.ok(!same(end, cancel), `${screen.versionGroup} ${screen.pocket}: com cancel: true a linha CANCELAR volta`);
  }
  // Mochila FRLG vazia: a janela da lista e a descrição ficam só com o fundo (sem CANCELAR nem FECHAR MOCHILA)
  const { list, description } = BAG_LAYOUT["firered-leafgreen"];
  const background = await assets.battle.image(set.background.male);
  const empty = await composeBagScreen({ ...screens[0]!, items: [], cursor: 0 }, { assets });
  assert.ok(sameRegion(empty, background, list.x, list.y, list.width, list.height));
  assert.ok(sameRegion(empty, background, description.x, description.y, description.width, description.height));
  // Berry Pouch vazia: lista só com o fundo e sem o ícone de voltar
  const pouch = set.cases!.berryPouch;
  const pouchBackground = await assets.battle.image(pouch.background.male);
  const emptyPouch = await composeBagScreen({ ...screens[3]!, items: [], cursor: 0 }, { assets });
  const { list: pouchList, itemIcon } = BERRY_POUCH_LAYOUT;
  assert.ok(sameRegion(emptyPouch, pouchBackground, pouchList.x, pouchList.y, pouchList.width, pouchList.height));
  assert.ok(sameRegion(emptyPouch, pouchBackground, itemIcon.x - 16, itemIcon.y - 16, 32, 160 - (itemIcon.y - 16)));
});
