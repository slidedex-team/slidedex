import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { routeLabels } from "../campaign/service.js";
import { hoennScrollMenu } from "../campaign/emerald/menus.js";
import { createImage, type RgbaImage } from "../battle-render/image.js";
import { describe } from "./describe.js";
import { drawEmeraldMultichoice } from "./field.js";
import { emeraldKit, HOENN, textWidth } from "./kit.js";

const skip = existsSync(HOENN + "ui") ? false : "rode npm run scrape:hoenn-screens";
const short = (_: string, line: string) => line.length <= 12;

test("a descrição do item: inteira quando cabe, senão só as frases que cabem", () => {
  assert.deepEqual(describe("Cura um Pokémon.", ["a"], short, 2), { font: "a", text: "Cura um\nPokémon." });
  assert.deepEqual(describe("Cura um Pokémon. Tem gosto muito ruim.", ["a"], short, 2), { font: "a", text: "Cura um\nPokémon." });
  assert.deepEqual(describe("Cura um Pokémon. Rápido.", ["a", "b"], (font, line) => line.length <= (font === "a" ? 12 : 20), 2), { font: "b", text: "Cura um Pokémon.\nRápido." });
  assert.deepEqual(describe("Impede que selvagens fracos apareçam.", ["a"], short, 2), { font: "a", text: "Impede que\nselvagens…" });
});

test("nenhuma descrição de item é cortada no meio de uma palavra na loja do Emerald", { skip }, async () => {
  const kit = await emeraldKit();
  const items = Object.values(JSON.parse(readFileSync("data/translations/pt-BR/items.json", "utf8")) as Record<string, { pt: string }>);
  for (const { pt } of items) {
    const { font, text } = describe<"normal" | "narrow">(pt, ["normal", "narrow"], (name, line) => textWidth(kit, name, line) <= 109, 3);
    const lines = text.split("\n");
    assert.ok(lines.length <= 3 && lines.every((line) => textWidth(kit, font, line) <= 109), pt);
    const words = pt.replace(/\s+/g, " ").trim().split(" ");
    const last = text.split(/\s/).at(-1)!.replace(/[.,;:!?…]+$/, "");
    assert.equal(words[text.split(/\s/).length - 1]!.replace(/[.,;:!?…]+$/, ""), last, pt);
  }
});

test("a lista com setas do Emerald mostra 6 opções por vez e cabe na tela", { skip }, async () => {
  const shot = async (id: number, cursor: number): Promise<RgbaImage> => {
    const image = createImage(240, 160);
    await drawEmeraldMultichoice(image, { ...hoennScrollMenu(id), cursor });
    return image;
  };
  const painted = (image: RgbaImage, y: number) => Array.from({ length: 240 }, (_, x) => image.data[(y * 240 + x) * 4 + 3]!).some(Boolean);
  for (let id = 1; id <= 12; id++) {
    const image = await shot(id, 0);
    assert.ok(painted(image, 60) && !painted(image, 120), "lista " + id);
  }
  const [first, last] = [await shot(3, 0), await shot(3, 10)];
  assert.ok(Buffer.compare(first.data, last.data) !== 0);
});

test("o Dive vale para a água toda: não vira uma etiqueta em cada bloco", () => {
  const targets = [{ x: 1, y: 1 }, { x: 2, y: 5 }];
  const route = { destination: { key: "dive", label: "Voltar à superfície", emoji: "🌊", goals: [], targets }, path: [], steps: 0 };
  assert.deepEqual(routeLabels([route as never]), []);
});
