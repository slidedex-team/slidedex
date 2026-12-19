import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { DEFAULT_LOOK, DEFAULT_RED_LOOK, decodeLook, decodeRedLook, encodeLook, encodeRedLook, isLookCode, lookCode, lookSuffix, parseRedLook, RED_COLORS, RED_PARTS, redLookOf, type RedLook, type RedPart } from "./catalog.js";
import { dressedMapSheet } from "./overworld.js";
import { dressedPhoto } from "./render.js";
import { dressedRed, redMapStrip, redPhoto } from "./red.js";

const PHOTO = "assets/battle/firered-leafgreen/trainers/front/red.png";
const CARD = "assets/trainer-card/firered-leafgreen/trainer-male.png";
const SHEETS = ["normal", "bike", "surf"].map((kind) => "assets/overworld/objects/red_" + kind + ".png");

function png(file: string) {
  const buffer = readFileSync(paths.resolve(file));
  const image = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: image.width, height: image.height, data: new Uint8Array(UPNG.toRGBA8(image)[0]!) };
}
const withColor = (part: RedPart, id: string): RedLook => ({ v: 3, cores: { ...DEFAULT_RED_LOOK.cores, [part]: id } });
const changed = (a: Uint8Array, b: Uint8Array) => {
  let count = 0;
  for (let at = 0; at < a.length; at += 4) if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2] || a[at + 3] !== b[at + 3]) count++;
  return count;
};

test("cores do Red: código curto com r, o que vale e o que não vale", () => {
  assert.equal(encodeRedLook(DEFAULT_RED_LOOK), "r0000000");
  for (const part of RED_PARTS)
    for (const color of RED_COLORS[part]) {
      const look = withColor(part, color.id);
      assert.deepEqual(decodeRedLook(encodeRedLook(look)), look);
      assert.deepEqual(parseRedLook(JSON.parse(JSON.stringify(look))), look);
    }
  for (const code of ["r000000", "r00000000", "x0000000", "rzzzzzzz", "R0000000", 1234, undefined]) assert.equal(decodeRedLook(code), undefined, String(code));
  // o visual da Leaf e o visual velho (texto) não valem para o Red, e o código do Red não veste a Leaf
  assert.equal(parseRedLook(DEFAULT_LOOK), undefined);
  assert.equal(parseRedLook("red"), undefined);
  assert.equal(parseRedLook({ v: 3, cores: { ...DEFAULT_RED_LOOK.cores, bone: "nada" } }), undefined);
  assert.equal(decodeLook("r0000000"), undefined);
  assert.deepEqual(redLookOf({ v: 2 }), DEFAULT_RED_LOOK);
  assert.equal(isLookCode("r0000000", false), true);
  assert.equal(isLookCode("r0000000", true), false);
  assert.equal(isLookCode(encodeLook(DEFAULT_LOOK), false), false);
  // o código só aparece fora das cores do jogo
  const look = withColor("jaqueta", "preto");
  assert.equal(lookCode(false, DEFAULT_RED_LOOK), undefined);
  assert.equal(lookCode(false, look), encodeRedLook(look));
  assert.equal(lookCode(true, look), undefined);
  assert.equal(lookCode(false, DEFAULT_LOOK), undefined);
  assert.equal(lookSuffix(false, look), "@" + encodeRedLook(look));
});

test("cores do Red: com as cores do jogo, a foto e o boneco do mapa saem idênticos", () => {
  for (const file of [PHOTO, ...SHEETS]) {
    const picture = file === PHOTO ? redPhoto(DEFAULT_RED_LOOK) : redMapStrip(file, DEFAULT_RED_LOOK)!;
    const game = png(file);
    assert.deepEqual([picture.width, picture.height], [game.width, game.height], file);
    assert.equal(changed(picture.data, game.data), 0, file);
  }
  // o cartão de treinador é a mesma foto
  assert.equal(changed(png(CARD).data, png(PHOTO).data), 0);
});

test("cores do Red: cada parte pinta os pixels dela, e só eles", () => {
  const game = png(PHOTO);
  const touched = new Map<RedPart, Set<number>>();
  for (const part of RED_PARTS) {
    const other = RED_COLORS[part].find((color) => color.id !== RED_COLORS[part][0]!.id)!;
    const picture = redPhoto(withColor(part, other.id));
    const pixels = new Set<number>();
    for (let at = 0; at < game.data.length; at += 4) {
      assert.equal(picture.data[at + 3], game.data[at + 3], "a transparência não muda");
      if (picture.data[at] !== game.data[at] || picture.data[at + 1] !== game.data[at + 1] || picture.data[at + 2] !== game.data[at + 2]) pixels.add(at / 4);
    }
    assert.ok(pixels.size > 0, part + " muda a foto");
    touched.set(part, pixels);
    for (const file of SHEETS) {
      const strip = redMapStrip(file, withColor(part, other.id))!;
      // no boneco do mapa os olhos são o contorno e o sapato tem o azul-escuro da calça: ficam como no jogo
      if (part !== "olhos" && part !== "sapato") assert.ok(changed(strip.data, png(file).data) > 0, part + " muda " + file);
    }
  }
  // nenhum pixel pertence a duas partes
  const seen = new Set<number>();
  for (const pixels of touched.values())
    for (const pixel of pixels) {
      assert.ok(!seen.has(pixel), "pixel " + pixel + " em duas partes");
      seen.add(pixel);
    }
});

test("cores do Red: o arquivo com @código (o que os renderizadores pedem)", () => {
  const look = withColor("bone", "preto");
  const code = encodeRedLook(look);
  assert.equal(changed(dressedPhoto(PHOTO + "@" + code)!.data, redPhoto(look).data), 0);
  assert.equal(changed(dressedPhoto(CARD + "@" + code)!.data, redPhoto(look).data), 0);
  assert.equal(changed(dressedMapSheet(SHEETS[1] + "@" + code)!.data, redMapStrip(SHEETS[1]!, look)!.data), 0);
  assert.equal(dressedRed(PHOTO + "@rzzzzzzz"), undefined);
  // o código do Red não veste a Leaf, e o da Leaf não pinta o Red
  assert.equal(dressedPhoto("assets/battle/firered-leafgreen/trainers/front/leaf.png@" + code), undefined);
  assert.equal(dressedMapSheet("assets/overworld/objects/green_normal.png@" + code), undefined);
  assert.equal(dressedPhoto(PHOTO + "@" + encodeLook(DEFAULT_LOOK)), undefined);
});
