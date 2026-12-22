import assert from "node:assert/strict";
import { test } from "node:test";
import { createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { sceneObjects } from "../campaign/script.js";
import { newGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { composeMailboxScreen, composeMailScreen, MAIL_ITEMS } from "../mail-render/index.js";
import { composePcScreen, PC_WALLPAPERS, type PcScreen } from "../pc-render/index.js";
import { composeItemPcScreen, composePcFieldScreen } from "../pc-render/menus.js";
import { composeShopScreen } from "../shop-render/index.js";
import { listTop } from "./kit.js";
import { FRIENDS_ICONS, FRIENDS_PATTERNS, FRIENDS_WALLPAPER } from "./wallpaper.js";

const FIELD = [10, 120, 60];
const WHITE = [248, 248, 248];
const base = () => {
  const image = createImage(240, 160);
  fillRect(image, 0, 0, 240, 160, [10, 120, 60]);
  return image;
};
const pixel = (image: RgbaImage, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
const bytes = (image: RgbaImage) => Buffer.from(image.data).toString("base64");
const versionGroup = "emerald" as const;

test("a lista do Emerald rola com o cursor na linha do meio", () => {
  assert.deepEqual([0, 4, 5, 8, 9].map((cursor) => listTop(cursor, 10, 8)), [0, 0, 1, 2, 2]);
  assert.equal(listTop(2, 3, 8), 0);
});

test("Poké Mart do Emerald: o mapa de um lado, a lista do outro e a descrição na janela branca", async () => {
  const world = loadWorld();
  const state = newGame();
  state.map = "MAP_PEWTER_CITY_MART";
  const items = ["poke-ball", "potion"].map((name) => ({ name, displayName: name, price: 200, description: "Uma descrição." }));
  const screen = { world, scene: { map: state.map, player: { x: 4, y: 3, facing: "left" as const }, objects: sceneObjects(world, state) }, female: true, money: 3075, items, cursor: 0 };
  const image = await composeShopScreen({ ...screen, versionGroup });
  assert.deepEqual([image.width, image.height], [240, 160]);
  assert.deepEqual(pixel(image, 90, 150), [255, 255, 255]);
  assert.notEqual(bytes(image), bytes(await composeShopScreen({ ...screen, versionGroup, cursor: 1 })));
  assert.notEqual(bytes(image), bytes(await composeShopScreen(screen)));
});

test("PC do Emerald: os 16 papéis de parede e os da Walda, com as cores da frase", async () => {
  const screen = (box: Partial<PcScreen["box"]>): PcScreen => ({ versionGroup, box: { name: "CAIXA 1", wallpaper: 0, mons: [], ...box }, party: [], showParty: false, cursor: { area: "close" } });
  const seen = new Set<string>();
  for (let wallpaper = 0; wallpaper < PC_WALLPAPERS.length; wallpaper++) seen.add(bytes(await composePcScreen(screen({ wallpaper }))));
  for (let pattern = 0; pattern < FRIENDS_PATTERNS; pattern++) seen.add(bytes(await composePcScreen(screen({ wallpaper: FRIENDS_WALLPAPER, friends: { pattern, icon: pattern % FRIENDS_ICONS, colors: [[200, 40, 40], [40, 40, 200]] } }))));
  assert.equal(seen.size, PC_WALLPAPERS.length + FRIENDS_PATTERNS);
});

test("PC de itens do Emerald: as janelas ficam por cima do campo", async () => {
  const items = ["potion", "antidote"].map((name) => ({ name, displayName: name, quantity: 3, description: "Descrição." }));
  const image = await composeItemPcScreen({ versionGroup, base: base(), items, cursor: 0 });
  assert.deepEqual(pixel(image, 80, 50), FIELD);
  assert.deepEqual(pixel(image, 150, 140), WHITE);
  assert.notEqual(bytes(image), bytes(await composeItemPcScreen({ versionGroup, base: base(), items, cursor: 0, toss: true })));
  const field = await composePcFieldScreen({ versionGroup, base: base(), message: "Acessar qual PC?", menu: { left: 1, top: 1, options: ["PC DE ALGUÉM", "DESLIGAR"], cursor: 0 } });
  assert.deepEqual(pixel(field, 200, 60), FIELD);
  assert.deepEqual(pixel(field, 200, 140), WHITE);
});

test("cartas do Emerald: os 12 papéis, nas cores de quem lê", async () => {
  const seen = new Set<string>();
  for (const item of MAIL_ITEMS) for (const gender of ["male", "female"] as const) seen.add(bytes(await composeMailScreen({ versionGroup, item, gender })));
  assert.equal(seen.size, 24);
  const message = { words: ["OLÁ", "AMIGO", "", "", "", "", "", "", ""], author: "MAY" };
  assert.notEqual(bytes(await composeMailScreen({ versionGroup, item: "wood-mail", gender: "male", message })), bytes(await composeMailScreen({ versionGroup, item: "wood-mail", gender: "male" })));
  const box = await composeMailboxScreen({ versionGroup, base: base(), authors: ["MAY", "WALLY"], cursor: 1 });
  assert.deepEqual(pixel(box, 120, 80), FIELD);
  assert.deepEqual(pixel(box, 200, 130), WHITE);
});
