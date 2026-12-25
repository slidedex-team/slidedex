import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { COLOR_PARTS, DEFAULT_LOOK, DEFAULT_RED_LOOK, decodeLook, decodeRedLook, encodeLook, encodeRedLook, isLookCode, lookCode, lookSuffix, parseRedLook, PIECE_PARTS, RED_COLORS, RED_PIECES, redLookOf, withRedPiece, type RedLook } from "./catalog.js";
import { dressedMapSheet, MAP_FRAMES, mapRows } from "./overworld.js";
import { cellImage, cropCell, dressedPhoto, leafPhoto } from "./render.js";
import { toLch } from "./color.js";
import { distinctColors } from "./palette.js";
import { dressedRed, fillHoles, RED_MAP_FILE, RED_SHEET, redMapModel, redMapStrip, redModel, redPhoto } from "./red.js";

const PHOTO = "assets/battle/firered-leafgreen/trainers/front/red.png";
const CARD = "assets/trainer-card/firered-leafgreen/trainer-male.png";
const SHEETS = ["normal", "bike", "surf"].map((kind) => "assets/overworld/objects/red_" + kind + ".png");

function png(file: string) {
  const buffer = readFileSync(paths.resolve(file));
  const image = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: image.width, height: image.height, data: new Uint8Array(UPNG.toRGBA8(image)[0]!) };
}
const changed = (a: Uint8Array, b: Uint8Array) => {
  let count = 0;
  for (let at = 0; at < a.length; at += 4) if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2] || a[at + 3] !== b[at + 3]) count++;
  return count;
};
const withColor = (look: RedLook, part: (typeof COLOR_PARTS)[number], id: string): RedLook => ({ ...look, cores: { ...look.cores, [part]: id } });
/** Só uma peça, com as cores em que ela foi desenhada (as outras partes na primeira opção: sem roupa, careca, sem chapéu, descalço). */
const alone = (part: (typeof PIECE_PARTS)[number], id: string): RedLook => withRedPiece({ ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" }, part, id);

test("visual do Red: código curto com r, o que vale, o que não vale e o formato de antes", () => {
  assert.equal(encodeRedLook(DEFAULT_RED_LOOK), "r1161000000");
  for (const part of PIECE_PARTS)
    for (const piece of RED_PIECES[part]) {
      const look = withRedPiece(DEFAULT_RED_LOOK, part, piece.id);
      assert.deepEqual(decodeRedLook(encodeRedLook(look)), look, part + " " + piece.id);
      assert.deepEqual(parseRedLook(JSON.parse(JSON.stringify(look))), look);
      for (const [colorPart, id] of Object.entries(piece.cores ?? {})) assert.ok(RED_COLORS[colorPart as keyof typeof RED_COLORS].some((color) => color.id === id), part + " " + piece.id + " sem a cor " + id);
    }
  for (const part of COLOR_PARTS) {
    assert.ok(RED_COLORS[part].length <= 36, "cabe num caractere");
    assert.equal(new Set(RED_COLORS[part].map((color) => color.id)).size, RED_COLORS[part].length, part + ": ids repetidos");
    for (const color of RED_COLORS[part]) assert.deepEqual(decodeRedLook(encodeRedLook(withColor(DEFAULT_RED_LOOK, part, color.id))), withColor(DEFAULT_RED_LOOK, part, color.id));
  }
  for (const code of ["r0000000", "r11610000000", "x1161000000", "rzzzzzzzzzz", "R1161000000", 1234, undefined]) assert.equal(decodeRedLook(code), undefined, String(code));
  // o visual da Leaf e o texto velho não valem para o Red, e o código do Red não veste a Leaf
  assert.equal(parseRedLook(DEFAULT_LOOK), undefined);
  assert.equal(parseRedLook("red"), undefined);
  assert.equal(parseRedLook({ ...DEFAULT_RED_LOOK, roupa: "misty" }), undefined);
  assert.equal(decodeLook(encodeRedLook(DEFAULT_RED_LOOK)), undefined);
  assert.deepEqual(redLookOf({ v: 2 }), DEFAULT_RED_LOOK);
  // o formato de antes (só as cores): a jaqueta vira a camisa e o boné fica o do jogo
  assert.deepEqual(parseRedLook({ v: 3, cores: { pele: "negra", olhos: "verdes", cabelo: "leaf", bone: "preto", jaqueta: "aventureiro", calca: "preto", sapato: "tenis" } }), { ...DEFAULT_RED_LOOK, cores: { pele: "negra", olhos: "verdes", cabelo: "red", camisa: "aventureiro", calca: "preto", sapato: "tenis" } });
  assert.deepEqual(parseRedLook({ v: 3, cores: { jaqueta: "nada", calca: "red" } }), DEFAULT_RED_LOOK);
  const look = withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket");
  assert.equal(isLookCode(encodeRedLook(look), false), true);
  assert.equal(isLookCode(encodeRedLook(look), true), false);
  assert.equal(isLookCode(encodeLook(DEFAULT_LOOK), false), false);
  // o código só aparece fora do visual do jogo
  assert.equal(lookCode(false, DEFAULT_RED_LOOK), undefined);
  assert.equal(lookCode(false, look), encodeRedLook(look));
  assert.equal(lookCode(true, look), undefined);
  assert.equal(lookCode(false, DEFAULT_LOOK), undefined);
  assert.equal(lookSuffix(false, look), "@" + encodeRedLook(look));
});

test("foto do Red: com o visual do jogo é a foto do jogo; cada peça da folha sozinha sai idêntica à folha (com os furos de 1 pixel tapados)", () => {
  assert.equal(changed(redPhoto(DEFAULT_RED_LOOK).data, png(PHOTO).data), 0);
  assert.equal(changed(png(CARD).data, png(PHOTO).data), 0, "o cartão de treinador é a mesma foto");
  const model = redModel();
  for (const [part, columns] of [["roupa", RED_SHEET.roupas], ["cabelo", RED_SHEET.cabelos]] as const)
    RED_PIECES[part].forEach((piece, index) => {
      const sheet = fillHoles(cropCell(RED_SHEET.file, columns[index]!, RED_SHEET.rows[part], RED_SHEET.area));
      const built = model.composeLook(alone(part, piece.id));
      let diff = 0;
      for (let at = 0; at < sheet.length; at++) if (sheet[at] !== built[at]) diff++;
      assert.equal(diff, 0, part + " " + piece.id);
    });
});

test("foto do Red: chapéus da Leaf, sapato, cores e camadas", () => {
  const model = redModel();
  const base = model.composeLook(alone("roupa", "nada"));
  for (const hat of RED_PIECES.chapeu.slice(1)) {
    const built = model.composeLook(alone("chapeu", hat.id));
    let top = 0;
    let below = 0;
    for (let at = 0; at < built.length; at++) if (built[at] !== base[at]) (at < 64 * 24 ? top++ : below++);
    assert.ok(top > 20 && below === 0, hat.id + ": o chapéu fica na cabeça");
  }
  const shoes = model.composeLook(alone("sapato", "red"));
  let feet = 0;
  for (let at = 0; at < shoes.length; at++) if (shoes[at] !== base[at]) assert.ok(at >= 54 * 64, "o sapato fica nos pés"), feet++;
  assert.ok(feet > 20);
  // a cor escolhida muda a peça e o resto não
  const rocket = withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket");
  const pink = cellImage(model.composeLook(withColor(withColor(rocket, "camisa", "rosa"), "calca", "rosa")));
  const plain = cellImage(model.composeLook(rocket));
  assert.ok(changed(pink.data, plain.data) > 150);
  const head = (image: { data: Uint8Array }) => image.data.slice(0, 64 * 4 * 16);
  assert.equal(changed(head(pink), head(plain)), 0, "a cabeça não muda com a cor da roupa");
  // só as cores, com as peças do Red: a foto sai da folha, com as cores escolhidas
  const colors = redPhoto(withColor(DEFAULT_RED_LOOK, "camisa", "preto"));
  assert.ok(changed(colors.data, png(PHOTO).data) > 0);
});

test("Red: com as cores do jogo, o boneco do mapa sai idêntico; com outras cores ele muda", () => {
  for (const file of SHEETS) {
    assert.equal(changed(redMapStrip(file, DEFAULT_RED_LOOK)!.data, png(file).data), 0, file);
    for (const part of ["pele", "cabelo", "camisa", "calca"] as const) assert.ok(changed(redMapStrip(file, withColor(DEFAULT_RED_LOOK, part, RED_COLORS[part][3]!.id))!.data, png(file).data) > 0, part + " muda " + file);
  }
});

test("Red no mapa: a folha tem uma linha por peça e cada peça muda o boneco andando, de bike e surfando", () => {
  const sheet = png(RED_MAP_FILE);
  assert.equal(sheet.width, MAP_FRAMES.length * 32);
  assert.equal(sheet.height, (2 + mapRows(RED_PIECES).length) * 32);
  const bare = { ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
  for (const file of SHEETS) {
    const plain = redMapStrip(file, bare)!;
    for (const part of PIECE_PARTS)
      for (const piece of RED_PIECES[part].slice(1)) {
        const dressed = redMapStrip(file, withRedPiece(bare, part, piece.id))!;
        assert.equal(dressed.width, plain.width);
        if (part === "sapato" && file.endsWith("bike.png")) assert.equal(changed(dressed.data, plain.data), 0, "na bike os pés ficam nos pedais, sem o sapato");
        else assert.ok(changed(dressed.data, plain.data) > 0, part + " " + piece.id + " muda " + file);
      }
  }
});

test("Red: a cor escolhida para a camisa ou a calça não deixa nenhum pixel mais saturado que ela, na foto e no mapa", () => {
  const map = redMapModel();
  const photo = redModel();
  for (const piece of RED_PIECES.roupa.slice(1)) {
    const look = withRedPiece(DEFAULT_RED_LOOK, "roupa", piece.id);
    const before = [photo.composeLook(look), map.composeMap(look, 0), map.composeMap(look, 1)];
    for (const part of ["camisa", "calca"] as const)
      for (const color of RED_COLORS[part]) {
        // o croma vai até 1,1 vez o da escolhida (a folga é o arredondamento para 8 bits)
        const limit = toLch(color.cor)[1] * 1.1 + 0.006;
        const dressed = withColor(look, part, color.id);
        [photo.composeLook(dressed), map.composeMap(dressed, 0), map.composeMap(dressed, 1)].forEach((cell, index) => {
          for (let at = 0; at < cell.length; at++)
            if (cell[at] !== before[index]![at] && cell[at]! > 0) {
              assert.ok(toLch(cell[at]!)[1] <= limit, piece.id + " " + part + " " + color.id + ": " + cell[at]!.toString(16));
            }
        });
      }
  }
});

test("Red: na tela, nomes de cor sem repetir e uma bolinha só de cada grupo quase igual, sempre com a atual e a da peça", () => {
  for (const part of COLOR_PARTS) {
    const names = RED_COLORS[part].map((color) => color.nome);
    assert.equal(new Set(names).size, names.length, part + ": nomes repetidos");
  }
  const items = (part: (typeof COLOR_PARTS)[number]) => RED_COLORS[part].map((color) => ({ id: color.id, cor: "#" + color.cor.toString(16).padStart(6, "0") }));
  const shown = (part: (typeof COLOR_PARTS)[number], ...keep: string[]) => distinctColors(items(part), keep).map((color) => color.id);
  const group = ["red", "descolado", "red-descolado"];
  assert.deepEqual(shown("camisa", "red").filter((id) => group.includes(id)), ["red"]);
  assert.deepEqual(shown("camisa", "red-descolado").filter((id) => group.includes(id)), ["red-descolado"]);
  assert.deepEqual(shown("camisa", "descolado", "red").filter((id) => group.includes(id)), ["red", "descolado"]);
  assert.ok(shown("cabelo", "red").length < RED_COLORS.cabelo.length);
  // a bolinha escondida tem uma quase igual à mostra, e a ordem é a da lista
  for (const part of COLOR_PARTS) {
    const list = shown(part, DEFAULT_RED_LOOK.cores[part]);
    assert.deepEqual(list, RED_COLORS[part].map((color) => color.id).filter((id) => list.includes(id)));
    for (const color of RED_COLORS[part]) assert.ok(shown(part, color.id).includes(color.id));
  }
});

test("Red: com a canela de fora o sapato tem a meia e o cano; com calça comprida é o da foto do jogo", () => {
  const at = (look: RedLook, x: number, y: number) => {
    const { data } = redPhoto(look);
    const i = (y * 64 + x) * 4;
    return data[i + 3] ? (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]! : -1;
  };
  const wear = (roupa: string) => withRedPiece(DEFAULT_RED_LOOK, "roupa", roupa);
  for (const roupa of ["nada", "banho", "jovem"]) {
    const look = wear(roupa);
    assert.equal(at(look, 24, 55), 0xffffff, roupa + ": a meia");
    assert.equal(at(look, 42, 57), -1, roupa + ": nada do pé descalço sobra fora do sapato");
    assert.equal(at({ ...look, sapato: "descalco" }, 24, 55), 0xffe6b4, roupa + ": descalço continua o pé da base");
    assert.notEqual(at({ ...look, cores: { ...look.cores, sapato: "verde" } }, 24, 57), at(look, 24, 57), roupa + ": a cor do sapato muda");
  }
  assert.equal(at(wear("casual"), 22, 58), 0xc54141);
  assert.notEqual(at(wear("casual"), 24, 55), 0xffffff);
});

test("a pele escura não fica com o brilho branco da perna", () => {
  for (const [photo, base] of [[redPhoto, DEFAULT_RED_LOOK], [leafPhoto, DEFAULT_LOOK]] as const) {
    const { data } = (photo as (look: unknown) => { data: Uint8Array })({ ...base, roupa: "nada", sapato: "descalco", cores: { ...base.cores, pele: "retinta" } });
    let white = 0;
    for (let y = 44; y < 56; y++) for (let x = 0; x < 64; x++) if (data[(y * 64 + x) * 4 + 3] && data[(y * 64 + x) * 4] === 255 && data[(y * 64 + x) * 4 + 1] === 255) white++;
    assert.equal(white, 0);
  }
});

test("Red: o arquivo com @código (o que os renderizadores pedem)", () => {
  const look = withRedPiece(DEFAULT_RED_LOOK, "roupa", "giovanni");
  const code = encodeRedLook(look);
  assert.equal(changed(dressedPhoto(PHOTO + "@" + code)!.data, redPhoto(look).data), 0);
  assert.equal(changed(dressedPhoto(CARD + "@" + code)!.data, redPhoto(look).data), 0);
  assert.equal(changed(dressedMapSheet(SHEETS[1] + "@" + code)!.data, redMapStrip(SHEETS[1]!, look)!.data), 0);
  assert.equal(dressedRed(PHOTO + "@rzzzzzzzzzz"), undefined);
  // o código do Red não veste a Leaf, e o da Leaf não muda o Red
  assert.equal(dressedPhoto("assets/battle/firered-leafgreen/trainers/front/leaf.png@" + code), undefined);
  assert.equal(dressedMapSheet("assets/overworld/objects/green_normal.png@" + code), undefined);
  assert.equal(dressedPhoto(PHOTO + "@" + encodeLook(DEFAULT_LOOK)), undefined);
});
