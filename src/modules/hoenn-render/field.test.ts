import assert from "node:assert/strict";
import { test } from "node:test";
import { createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { composeFieldDialogue, composeOptionScreen, composeStartMenu, drawEmeraldMoneyBox, drawEmeraldMultichoice, startMenuActions } from "./field.js";

const base = () => {
  const image = createImage(240, 160);
  fillRect(image, 0, 0, 240, 160, [10, 120, 60]);
  return image;
};
const pixel = (image: RgbaImage, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
const FIELD = [10, 120, 60];
const WHITE = [248, 248, 248];

test("menu START: só o que o jogador já tem (BuildNormalStartMenu)", () => {
  assert.deepEqual(startMenuActions([]), ["bag", "player", "option"]);
  assert.deepEqual(startMenuActions(["FLAG_SYS_POKEDEX_GET", "FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKENAV_GET"]), ["pokedex", "pokemon", "bag", "pokenav", "player", "option"]);
  assert.deepEqual(startMenuActions([], "safari"), ["retire", "pokedex", "pokemon", "bag", "player", "option"]);
});

test("menu START: a janela cresce com as opções e o campo continua em volta", async () => {
  const image = await composeStartMenu({ base: base(), actions: startMenuActions([]), cursor: 0, playerName: "MAY" });
  assert.deepEqual(pixel(image, 160, 80), FIELD);
  assert.deepEqual(pixel(image, 200, 10), WHITE);
  assert.deepEqual(pixel(image, 200, 100), FIELD);
});

test("as 20 molduras mudam a borda e nunca o miolo", async () => {
  const seen = new Set<string>();
  for (let frame = 1; frame <= 20; frame++) {
    const image = base();
    await drawEmeraldMultichoice(image, { x: 5, y: 5, options: ["SIM", "NÃO"], cursor: 0 }, frame);
    assert.deepEqual(pixel(image, 48 + 31, 48), WHITE);
    seen.add(Buffer.from(image.data).toString("base64"));
  }
  assert.equal(seen.size, 20);
});

test("OPTION: a linha escolhida fica clara e as outras escurecem", async () => {
  const image = await composeOptionScreen({ battleScene: "on", battleStyle: "shift", frame: 1, cursor: 1 });
  assert.deepEqual(pixel(image, 222, 60), [255, 255, 255]);
  assert.notDeepEqual(pixel(image, 222, 44), [255, 255, 255]);
});

test("fala e dinheiro do Emerald desenham por cima do campo", async () => {
  const image = await composeFieldDialogue({ base: base(), text: "Olá!" });
  assert.deepEqual(pixel(image, 200, 140), WHITE);
  assert.deepEqual(pixel(image, 120, 100), FIELD);
  const money = base();
  await drawEmeraldMoneyBox(money, 3000);
  assert.deepEqual(pixel(money, 86, 10), WHITE);
});
