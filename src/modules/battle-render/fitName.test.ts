import assert from "node:assert/strict";
import { test } from "node:test";
import { composeHofFrames } from "../hall-of-fame-render/index.js";
import { composePcFieldScreen } from "../pc-render/menus.js";
import { createImage, type RgbaImage } from "./image.js";
import { fitName } from "./scene.js";

const LONG = "maria.eduarda.dos.santos.oliveir";
const region = (image: RgbaImage, x: number, y: number, width: number, height: number) =>
  Array.from({ length: height }, (_, row) => Buffer.from(image.data.subarray(((y + row) * image.width + x) * 4, ((y + row) * image.width + x + width) * 4)).toString("hex")).join("|");

test("fitName: o nome que cabe fica igual; o comprido termina em …", () => {
  const width = (text: string) => text.length * 6;
  assert.equal(fitName("ash", 60, width), "ash");
  assert.equal(fitName(LONG, 60, width), "maria.edu…");
});

test("Hall da Fama: o nome de 32 letras não passa por cima do rótulo NOME nem sai da janela", async () => {
  const last = async (name: string) => (await composeHofFrames({ team: [], player: { name, female: true, trainerId: 1, playMinutes: 0 } })).at(-1)!.image;
  const [short, long] = [await last("ash"), await last(LONG)];
  assert.equal(region(long, 0, 0, 46, 160), region(short, 0, 0, 46, 160));
});

test("menu do PC: o nome de 32 letras não empurra a janela para fora da tela", async () => {
  const screen = await composePcFieldScreen({ base: createImage(240, 160), menu: { left: 1, top: 1, minWidth: 13, options: ["PC DE " + LONG.toUpperCase(), "DESLIGAR"], cursor: 0 } });
  const edge = (row: number) => region(screen, 232, row, 8, 1);
  assert.equal(edge(16), edge(24), "a moldura da direita aparece inteira");
  assert.notEqual(edge(16), region(screen, 224, 16, 8, 1));
});
