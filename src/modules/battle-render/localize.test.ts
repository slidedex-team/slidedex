import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { image as campaignImage } from "../campaign/render.js";
import { composePcScreen } from "../pc-render/index.js";
import { BattleAssets } from "./assets.js";
import { cropImage, decodeRgba, type RgbaImage } from "./image.js";
import { localizeImage, STATUS_PT } from "./localize.js";

const raw = async (file: string) => decodeRgba(new Uint8Array(await readFile(paths.resolve(file))));
const rgb = (image: RgbaImage, x: number, y: number) => {
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!];
};
const alphas = (image: RgbaImage) => image.data.filter((_, index) => index % 4 === 3);
/** A linha y como texto: "#" onde a cor bate com a do ponto (x0, y0) de referência, "." no resto. */
const row = (image: RgbaImage, x: number, y: number, width: number, ink: number[]) =>
  Array.from({ length: width }, (_, dx) => (rgb(image, x + dx, y).join() === ink.join() ? "#" : ".")).join("");

test("selos de status do FRLG e do Emerald: redesenhados em português sem mudar o formato", async () => {
  assert.deepEqual(STATUS_PT, { psn: "ENV", par: "PAR", slp: "DOR", frz: "CON", brn: "QUE", fnt: "DES" });
  for (const game of ["firered-leafgreen", "emerald"])
    for (const status of ["psn", "slp", "frz", "brn"]) {
      const file = `assets/battle/${game}/ui/status-${status}-player.png`;
      const original = await raw(file);
      const localized = localizeImage(file, await raw(file));
      assert.notDeepEqual(localized.data, original.data, file + " mudou");
      assert.deepEqual(alphas(localized), alphas(original), file + " mantém o recorte");
      // a imagem é opaca depois da borda direita do selo (x 20 a 23): essas colunas não podem ganhar a cor do selo
      for (let y = 0; y < original.height; y++) assert.deepEqual(cropImage(localized, 20, y, 4, 1).data, cropImage(original, 20, y, 4, 1).data, file + ": fora do selo, linha " + y);
    }
});

test("etiqueta da barra de vida: HP vira PS no FRLG, no Emerald e nos quadros da equipe", async () => {
  const frlg = localizeImage("assets/battle/firered-leafgreen/ui/hp-label.png", await raw("assets/battle/firered-leafgreen/ui/hp-label.png"));
  const light = rgb(frlg, 3, 2);
  assert.equal(row(frlg, 3, 2, 11, light), "#####.#####");
  assert.equal(row(frlg, 3, 3, 11, light), "##.##.##...");
  const emerald = localizeImage("assets/battle/emerald/ui/hp-label.png", await raw("assets/battle/emerald/ui/hp-label.png"));
  assert.equal(row(emerald, 3, 2, 11, rgb(emerald, 3, 2)), "#####..####");
  assert.equal(row(emerald, 3, 5, 11, rgb(emerald, 3, 5)), "###...####.");
  const slot = localizeImage("assets/party/firered-leafgreen/slot-main-default.png", await raw("assets/party/firered-leafgreen/slot-main-default.png"));
  assert.equal(row(slot, 11, 34, 11, rgb(slot, 11, 34)), "#####.#####");
});

test("fonte: o glifo Lv vira Nv nas duas versões", async () => {
  const assets = await BattleAssets.load();
  for (const game of ["firered-leafgreen", "emerald"] as const) {
    const fonts = await assets.fontSet(game);
    const face = fonts.faces.normal!;
    assert.ok(face.widths[0x34]! > 10, game + ": Nv é mais largo que Lv");
  }
});

test("PC, caça-níqueis, troca e créditos: rótulos desenhados em inglês saem em português", async () => {
  const mon = { name: "PIDGEY", speciesName: "Pidgey", level: 3, gender: "male" as const };
  const pc = await composePcScreen({ box: { name: "CAIXA 1", wallpaper: 0, mons: [mon] }, party: [mon], showParty: false, cursor: { area: "box", index: 0 } });
  const close = await raw("assets/pc/close.png");
  assert.notDeepEqual(cropImage(pc, 168, 0, 72, 16).data, cropImage(close, 0, 0, 72, 16).data, "CLOSE BOX virou FECHAR");

  const cabinet = await campaignImage("assets/slot-machine/cabinet.png");
  const original = await raw("assets/slot-machine/cabinet.png");
  assert.notDeepEqual(cropImage(cabinet, 81, 17, 30, 5).data, cropImage(original, 81, 17, 30, 5).data, "CREDIT virou FICHAS");

  const box = localizeImage("assets/trade/mon-box.png", await raw("assets/trade/mon-box.png"));
  assert.equal(row(box, 31, 5, 4, rgb(box, 32, 5)), "##.#", "o L do Lv. virou N");

  const end = localizeImage("assets/credits/the-end.png", await raw("assets/credits/the-end.png"));
  assert.deepEqual(rgb(end, 42, 66), [0, 0, 0], "o T de THE END sumiu");
  assert.deepEqual(rgb(end, 86, 66), [255, 255, 255], "o F de FIM começa no meio");
});
