import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { COLOR_PARTS, COLORS, decodeLook, DEFAULT_LOOK, encodeLook, lookCode, lookOf, lookSuffix, parseLook, PIECE_PARTS, PIECES, withPiece, type LeafLook } from "./catalog.js";
import { relate } from "./color.js";
import { composeLook, isLeafFront, leafPhoto, pieceAnchors, pieceCell, SHEET, sheetCell, type Cell } from "./render.js";

const BARE: LeafLook = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const ROWS = { roupa: 0, cabelo: 1, chapeu: 2, sapato: 3 } as const;

const differences = (a: Cell, b: Cell) => a.reduce((count, color, at) => count + (color === b[at] ? 0 : 1), 0);
const sameAt = (look: LeafLook, x: number, y: number) => composeLook(look)[y * 64 + x];

function gamePicture(file: string): Cell {
  const buffer = readFileSync(paths.resolve(file));
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  const data = new Uint8Array(UPNG.toRGBA8(png)[0]!);
  assert.equal(png.width, 64);
  assert.equal(png.height, 64);
  const cell = new Int32Array(64 * 64).fill(-1);
  for (let at = 0; at < 64 * 64; at++) if (data[at * 4 + 3]) cell[at] = (data[at * 4]! << 16) | (data[at * 4 + 1]! << 8) | data[at * 4 + 2]!;
  return cell;
}

test("folha da Leaf: a grade (quadros de 64×64 a cada 45 px) e o og igual à foto do jogo", () => {
  const og = sheetCell(0, 0);
  for (const row of [1, 2, 3]) assert.equal(differences(sheetCell(row, 0), og), 0, "o og da linha " + row);
  const base = sheetCell(0, 1);
  for (const row of [1, 2, 3]) assert.equal(differences(sheetCell(row, 1), base), 0, "a primeira opção da linha " + row + " é a mesma base");
  // a foto de frente do jogo (batalha e cartão de treinador) é o og da folha, pixel por pixel, no mesmo quadro
  assert.equal(differences(gamePicture("assets/battle/firered-leafgreen/trainers/front/leaf.png"), og), 0);
  assert.equal(differences(gamePicture("assets/trainer-card/firered-leafgreen/trainer-female.png"), og), 0);
  assert.equal(SHEET.size, 64);
  // cada linha tem as peças da lista, e depois da última só fundo
  for (const part of PIECE_PARTS) {
    assert.ok(sheetCell(ROWS[part], PIECES[part].length).some((color) => color >= 0), part + ": a última peça está na folha");
    assert.ok(sheetCell(ROWS[part], PIECES[part].length + 1).every((color) => color < 0), part + ": nada depois da última peça");
  }
});

test("folha da Leaf: todo sprite da folha sai idêntico, pixel por pixel", () => {
  let checked = 0;
  for (const row of [0, 1, 2, 3]) {
    assert.equal(differences(composeLook(DEFAULT_LOOK), sheetCell(row, 0)), 0, "a Leaf do jogo (og da linha " + row + ") com o visual padrão");
    checked++;
  }
  for (const part of PIECE_PARTS)
    for (const piece of PIECES[part]) {
      const look = withPiece(BARE, part, piece.id);
      assert.equal(differences(composeLook(look), pieceCell(part, piece.id)), 0, part + " " + piece.id + " (" + encodeLook(look) + ")");
      checked++;
    }
  // o og de cada uma das 4 linhas e as 43 peças (17 roupas, 15 cabelos, 7 chapéus, 4 sapatos): os 47 sprites da folha
  assert.equal(checked, 4 + PIECE_PARTS.reduce((sum, part) => sum + PIECES[part].length, 0));
  assert.equal(checked, 47);
});

test("folha da Leaf: a cor de cada peça na lista é a cor principal dela na folha", () => {
  for (const part of PIECE_PARTS)
    for (const piece of PIECES[part]) {
      const anchors = pieceAnchors(part, piece.id);
      for (const color of COLOR_PARTS) {
        if (color === "pele") continue;
        const own = piece.cores?.[color];
        const anchor = anchors[color];
        assert.equal(anchor === undefined, own === undefined, part + " " + piece.id + " tem " + color + "?");
        if (own) assert.equal(COLORS[color].find((entry) => entry.id === own)?.cor, anchor, part + " " + piece.id + " " + color);
      }
    }
  for (const part of COLOR_PARTS) {
    assert.ok(COLORS[part].length <= 36, "cabe num caractere do código");
    assert.equal(new Set(COLORS[part].map((entry) => entry.id)).size, COLORS[part].length);
    assert.equal(new Set(COLORS[part].map((entry) => entry.cor)).size, COLORS[part].length, part + ": cores repetidas");
  }
});

test("visual da Leaf: guardado, código curto e o que não vale cai no padrão", () => {
  const look = withPiece(withPiece(DEFAULT_LOOK, "roupa", "misty"), "cabelo", "erika");
  assert.deepEqual(parseLook(JSON.parse(JSON.stringify(look))), look);
  assert.deepEqual(decodeLook(encodeLook(look)), look);
  assert.equal(encodeLook(look).length, 10);
  assert.equal(lookCode(true, DEFAULT_LOOK), undefined, "o padrão não precisa de código");
  assert.equal(lookCode(false, look), undefined, "o Red não tem visual por enquanto");
  assert.equal(lookSuffix(true, look), "@" + encodeLook(look));
  for (const bad of ["600000536", { v: 1 }, { ...look, roupa: "biquini" }, { ...look, cores: { ...look.cores, pele: "azul" } }, { ...look, v: 3 }, null, 42])
    assert.deepEqual(lookOf(bad), DEFAULT_LOOK, JSON.stringify(bad));
  assert.equal(decodeLook("zzzzzzzzzz"), undefined);
  assert.equal(decodeLook("0000"), undefined);
  assert.ok(isLeafFront("assets/battle/firered-leafgreen/trainers/front/leaf.png"));
  assert.ok(isLeafFront("assets/trainer-card/firered-leafgreen/trainer-female.png"));
  assert.ok(!isLeafFront("assets/battle/firered-leafgreen/trainers/front/red.png"));
  assert.ok(!isLeafFront("assets/battle/firered-leafgreen/trainers/leaf-back.png"));
});

test("visual da Leaf: cores, sombra do cabelo, camadas e cores que acompanham", () => {
  // a pele escura também escurece a sombra que o cabelo deixa no rosto (Misty: entre o cabelo e o olho)
  const misty = withPiece(BARE, "cabelo", "misty");
  const dark = { ...misty, cores: { ...misty.cores, pele: "negra" } };
  const shadow = composeLook(misty).findIndex((color, at) => color === 0xcd9473 && pieceCell("cabelo", "misty")[at] === 0xcd9473 && sheetCell(0, 1)[at] === 0xffe6b4);
  assert.ok(shadow >= 0, "a sombra do cabelo no rosto");
  assert.equal(composeLook(dark)[shadow], relate(0xcd9473, 0xffe6b4, 0x7a4a2a));
  // trocar a cor do cabelo não mexe na sombra (ela é da pele)
  assert.equal(composeLook({ ...misty, cores: { ...misty.cores, cabelo: "azul" } })[shadow], 0xcd9473);
  // a bolsa amarela da Leaf acompanha a blusa, na mesma relação de cor
  const bag = composeLook(DEFAULT_LOOK).findIndex((color) => color === 0xffc55a);
  const green = { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, camisa: "aventureiro" } };
  assert.equal(composeLook(green)[bag], relate(0xffc55a, 0x7bbdde, 0x68a040));
  assert.notEqual(composeLook(green)[bag], 0xffc55a);
  // a saia muda com a calça, a blusa não
  const skirt = composeLook(DEFAULT_LOOK).findIndex((color, at) => color === 0xff625a && sheetCell(0, 1)[at] !== 0xff625a);
  const blouse = composeLook(DEFAULT_LOOK).findIndex((color) => color === 0x7bbdde);
  const pants = { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, calca: "preto" } };
  assert.notEqual(composeLook(pants)[skirt], 0xff625a);
  assert.equal(composeLook(pants)[blouse], 0x7bbdde);
  // o chapéu fica por cima do cabelo e o cabelo comprido atrás da roupa
  const hatted = withPiece(withPiece(BARE, "cabelo", "agatha"), "chapeu", "red");
  const hat = pieceCell("chapeu", "red");
  const base = sheetCell(0, 1);
  const composed = composeLook(hatted);
  const skin = new Set([0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52]);
  for (let at = 0; at < 64 * 64; at++) if (hat[at] !== base[at] && !skin.has(hat[at]!)) assert.equal(composed[at], hat[at], "chapéu em " + at);
  const dressed = withPiece(withPiece(BARE, "cabelo", "leaf"), "roupa", "agatha");
  const robe = pieceCell("roupa", "agatha");
  const worn = composeLook(dressed);
  for (let at = 0; at < 64 * 64; at++) if (robe[at] !== base[at] && robe[at]! >= 0 && robe[at] !== 0xe6bd9c && robe[at] !== 0xcd9473) assert.equal(worn[at], robe[at], "roupa por cima do cabelo em " + at);
  // a foto sai em 64×64, igual à do jogo no padrão
  const photo = leafPhoto(DEFAULT_LOOK);
  assert.equal(photo.width, 64);
  assert.equal(photo.height, 64);
  assert.equal(sameAt(DEFAULT_LOOK, 0, 0), -1);
});
