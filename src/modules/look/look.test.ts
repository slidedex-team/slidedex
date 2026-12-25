import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { COLOR_PARTS, COLORS, decodeLook, DEFAULT_LOOK, encodeLook, lookCode, lookOf, lookSuffix, parseLook, PIECE_PARTS, PIECES, withPiece, type LeafLook } from "./catalog.js";
import { darkTone, lightness, relate, strandTone } from "./color.js";
import { ADJUSTS, composeLook, isLeafFront, leafPhoto, LIGHT_HAIR, pieceAnchors, pieceBodies, pieceCell, pieceLayer, SHEET, sheetCell, SHOES_OVER, type Cell } from "./render.js";

const BARE: LeafLook = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const ROWS = { roupa: 0, cabelo: 1, chapeu: 2, sapato: 3 } as const;

const differences = (a: Cell, b: Cell) => a.reduce((count, color, at) => count + (color === b[at] ? 0 : 1), 0);

/**
 * O que a folha manda, com os ajustes declarados (ADJUSTS): os pixels da peça (o que muda da base) andam
 * ou esticam, e o resto é a base. Feito aqui à parte do render.ts, para o teste conferir a montagem.
 */
function sheetWithAdjust(part: (typeof PIECE_PARTS)[number], id: string): Cell {
  const crop = pieceCell(part, id);
  const base = sheetCell(0, 1);
  const adjust = ADJUSTS[part]?.[id];
  if (!adjust) return crop;
  const out = Int32Array.from(base);
  for (let at = 0; at < 64 * 64; at++) {
    if (crop[at] === base[at]) continue;
    const x = at % 64;
    const y = Math.floor(at / 64);
    const targets = adjust.stretch ? (x < adjust.stretch.x ? [x] : x === adjust.stretch.x ? [x, x + 1, x + 2].slice(0, adjust.stretch.by + 1) : [x + adjust.stretch.by]) : [x + (adjust.dx ?? 0)];
    for (const tx of targets) if (tx >= 0 && tx < 64 && y + (adjust.dy ?? 0) >= 0 && y + (adjust.dy ?? 0) < 64) out[(y + (adjust.dy ?? 0)) * 64 + tx] = adjust.tinta?.find((tint) => tint.de === crop[at] && y >= tint.y[0] && y <= tint.y[1])?.para ?? crop[at]!;
  }
  return out;
}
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
      assert.equal(differences(composeLook(look), sheetWithAdjust(part, piece.id)), 0, part + " " + piece.id + " (" + encodeLook(look) + ")");
      checked++;
    }
  // o og de cada uma das 4 linhas e as 43 peças (17 roupas, 15 cabelos, 7 chapéus, 4 sapatos): os 47 sprites da folha
  assert.equal(checked, 4 + PIECE_PARTS.reduce((sum, part) => sum + PIECES[part].length, 0));
  assert.equal(checked, 47);
});

test("foto da Leaf: os ajustes pedidos depois da folha (chapéus, sapato da Sabrina, cor do sapato e cabelo claro)", () => {
  // os três chapéus que mudaram de lugar, e só eles
  assert.deepEqual(ADJUSTS, { chapeu: { aventureiro: { dy: -1 }, maniaco: { dx: 1 }, jovem: { stretch: { x: 33, by: 2 }, tinta: [{ y: [14, 16], de: 0xd0d0d8, para: 0xf0c878 }, { y: [8, 8], de: 0x000000, para: 0xb09058 }] } } });
  const at = (cell: Cell, x: number, y: number) => cell[y * 64 + x];
  const adventurer = composeLook(withPiece(BARE, "chapeu", "aventureiro"));
  const drawn = pieceCell("chapeu", "aventureiro");
  for (let at = 64; at < 64 * 64; at++) if (drawn[at] !== sheetCell(0, 1)[at]) assert.equal(adventurer[at - 64], drawn[at], "aventureiro 1 px acima em " + at);
  const maniac = composeLook(withPiece(BARE, "chapeu", "maniaco"));
  const cap = pieceCell("chapeu", "maniaco");
  for (let at = 0; at < 64 * 64 - 1; at++) if (cap[at] !== sheetCell(0, 1)[at] && at % 64 < 63) assert.equal(maniac[at + 1], cap[at], "maníaco 1 px à direita em " + at);
  // o Jovem: a ponta da aba fica 2 px mais longe
  const young = pieceCell("chapeu", "jovem");
  const stretched = composeLook(withPiece(BARE, "chapeu", "jovem"));
  const right = (cell: Cell, base = sheetCell(0, 1)) => Math.max(...[...cell.keys()].filter((index) => cell[index] !== base[index]).map((index) => index % 64));
  assert.equal(right(stretched), right(young) + 2);
  assert.equal(at(stretched, 34, 15), at(young, 33, 15));
  // e a aba é da cor do boné: nenhum cinza nele, nem o ponto preto no contorno do alto
  assert.equal(at(young, 38, 15), 0xd0d0d8);
  assert.equal(at(stretched, 40, 15), 0xf0c878);
  assert.equal(at(stretched, 29, 8), 0xb09058);
  assert.ok(![...stretched].some((color, index) => color === 0xd0d0d8 && index < 17 * 64), "a aba não tem cinza");
  // a Sabrina: o sapato por cima da saia
  assert.ok(SHOES_OVER.has("sabrina") && SHOES_OVER.size === 1);
  const sabrina = composeLook(withPiece(withPiece(BARE, "roupa", "sabrina"), "sapato", "sapato"));
  const shoe = pieceCell("sapato", "sapato");
  const dress = pieceCell("roupa", "sabrina");
  let covered = 0;
  for (let index = 0; index < 64 * 64; index++)
    if (shoe[index] !== sheetCell(0, 1)[index] && shoe[index]! >= 0 && dress[index] !== sheetCell(0, 1)[index]) {
      covered++;
      assert.equal(sabrina[index], shoe[index], "sapato por cima da Sabrina em " + index);
    }
  assert.ok(covered > 0, "a saia da Sabrina cobre o sapato");
  const lorelei = composeLook(withPiece(withPiece(BARE, "roupa", "lorelei"), "sapato", "sapato"));
  const robe = pieceCell("roupa", "lorelei");
  for (let index = 0; index < 64 * 64; index++) if (robe[index] !== sheetCell(0, 1)[index] && robe[index]! >= 0) assert.equal(lorelei[index], robe[index], "nas outras roupas a roupa fica por cima em " + index);
  // a cor do sapato pinta o sapato (vermelho na Leaf e no Tênis, preto no Sapato), não a meia
  for (const id of ["leaf", "tenis"]) assert.equal(pieceAnchors("sapato", id).sapato, 0xc54141, id);
  assert.equal(pieceAnchors("sapato", "sapato").sapato, 0x383840);
  const leafShoes = withPiece(BARE, "sapato", "leaf");
  const black = composeLook({ ...leafShoes, cores: { ...leafShoes.cores, sapato: "preto" } });
  const plain = composeLook(leafShoes);
  const drawnLeaf = pieceCell("sapato", "leaf");
  const sock = plain.findIndex((color, index) => color === 0x528bb4 && drawnLeaf[index] !== sheetCell(0, 1)[index]);
  const body = plain.findIndex((color, index) => color === 0xd5d5de && drawnLeaf[index] !== sheetCell(0, 1)[index]);
  const red = plain.findIndex((color, index) => color === 0xc54141 && drawnLeaf[index] !== sheetCell(0, 1)[index]);
  assert.ok(sock >= 0 && red >= 0 && body >= 0);
  assert.equal(black[sock], 0x528bb4, "a meia fica azul");
  assert.equal(black[body], 0x383840, "o corpo branco do sapato fica da cor escolhida");
  assert.equal(black[red], relate(0xc54141, 0xd5d5de, 0x383840), "a faixa vermelha é a cor escolhida mais escura");
  const shoes = withPiece(BARE, "sapato", "sapato");
  const painted = composeLook({ ...shoes, cores: { ...shoes.cores, sapato: "azul" } });
  const drawnShoes = composeLook(shoes);
  const inside = [...painted.keys()].filter((index) => painted[index] === 0x528bb4 && shoe[index] !== sheetCell(0, 1)[index]);
  assert.ok(inside.length >= 10, "o miolo do sapato pinta");
  for (const index of inside) assert.equal(drawnShoes[index], 0, "o miolo era preto no desenho");
  assert.ok([...painted.keys()].some((index) => painted[index] === 0 && shoe[index] === 0), "o contorno continua preto");
  // cabelo claro: o contorno preto do cabelo vira um tom escuro da cor e a mecha de dentro uma sombra dela; cabelo escuro ou o da própria peça, fica preto
  const hair = withPiece(BARE, "cabelo", "aventureiro");
  const own = composeLook(hair);
  const blond = composeLook({ ...hair, cores: { ...hair.cores, cabelo: "curtinho" } });
  const dark = composeLook({ ...hair, cores: { ...hair.cores, cabelo: "preto" } });
  assert.ok(lightness(0xf8e080) >= LIGHT_HAIR);
  const lines = [...own.keys()].filter((index) => own[index] === 0 && blond[index] !== 0);
  const strands = new Set(pieceLayer("cabelo", "aventureiro")!.over.filter((dot) => dot.strand).map((dot) => dot.at));
  assert.ok(lines.some((index) => strands.has(index)) && lines.some((index) => !strands.has(index)));
  for (const index of lines) {
    assert.equal(blond[index], (strands.has(index) ? strandTone : darkTone)(0xf8e080));
    assert.equal(dark[index], 0);
    assert.equal(pieceCell("cabelo", "aventureiro")[index], 0, "era preto no desenho");
  }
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
        // no cabelo, a cor da lista é a que se vê (o Pêssego da Misty, a Ameixa do Psíquico), não a sombra
        if (color === "cabelo") assert.equal(pieceBodies(part, piece.id)[color], anchor, piece.id);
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
  // a bolsa amarela da Leaf fica amarela com qualquer blusa, e a blusa fica exatamente da cor escolhida
  const bag = composeLook(DEFAULT_LOOK).findIndex((color) => color === 0xffc55a);
  const blouseAt = composeLook(DEFAULT_LOOK).findIndex((color, at) => color === 0x7bbdde && pieceCell("roupa", "leaf")[at] === color && sheetCell(0, 1)[at] !== color);
  const green = { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, camisa: "aventureiro" } };
  assert.ok(bag >= 0);
  assert.equal(composeLook(green)[bag], 0xffc55a);
  assert.equal(composeLook(green)[blouseAt], 0x68a040);
  // a saia muda com a calça, a blusa não
  const skirt = composeLook(DEFAULT_LOOK).findIndex((color, at) => color === 0xff625a && sheetCell(0, 1)[at] !== 0xff625a);
  const blouse = blouseAt;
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
