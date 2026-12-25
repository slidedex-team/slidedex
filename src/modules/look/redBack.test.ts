import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { trainerBackSheet } from "../battle-render/assets.js";
import { DEFAULT_LOOK, DEFAULT_RED_LOOK, encodeLook, encodeRedLook, PIECES, RED_COLORS, RED_PIECES, redColorOf, withPiece, withRedPiece, type ColorPart, type PiecePart, type RedLook } from "./catalog.js";
import { composeLook, dressedPhoto } from "./render.js";
import { redModel } from "./red.js";
import { RED_BACK_SHEET, redBackCell, redBackModels, redBackStrip } from "./redBack.js";

const GAME = "assets/battle/firered-leafgreen/trainers/red-back.png";
const PARTS = ["roupa", "cabelo", "chapeu"] as const;
const PLAIN: RedLook = { ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const alone = (part: PiecePart, id: string) => withRedPiece(PLAIN, part, id);
const withColor = (look: RedLook, part: ColorPart, id: string): RedLook => ({ ...look, cores: { ...look.cores, [part]: id } });

function gameStrip() {
  const buffer = readFileSync(paths.resolve(GAME));
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
}
const gameCell = (frame: number) => {
  const { data } = gameStrip();
  return Int32Array.from({ length: 4096 }, (_, at) => {
    const i = (frame * 4096 + at) * 4;
    return data[i + 3] ? (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]! : -1;
  });
};
const different = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a, (color, at) => (color === b[at] ? -1 : at)).filter((at) => at >= 0);

test("Red de costas: com o visual do jogo é o desenho do jogo, também quando passa pelo motor, e cada peça sozinha é a da folha", () => {
  const strip = redBackStrip(DEFAULT_RED_LOOK);
  assert.deepEqual([strip.width, strip.height], [64, 320]);
  assert.deepEqual(different(strip.data, gameStrip().data), []);
  redBackModels().forEach((model, frame) => {
    assert.deepEqual(different(model.composeLook(DEFAULT_RED_LOOK), gameCell(frame)), [], "quadro " + frame);
    for (const part of PARTS)
      for (const piece of RED_PIECES[part].slice(1)) {
        assert.ok(RED_BACK_SHEET.rows.some((row) => row?.part === part && row.id === piece.id), part + " " + piece.id);
        const cell = redBackCell(frame, part, piece.id);
        assert.deepEqual(different(model.composeLook(alone(part, piece.id)), cell), [], part + " " + piece.id + " no quadro " + frame);
        if (piece.id !== "banho") assert.ok(different(cell, redBackCell(frame)).length > 60, part + " " + piece.id + " aparece no quadro " + frame);
      }
  });
});

test("Red de costas: nenhuma combinação de roupa, cabelo e chapéu deixa pixel solto nem furo", () => {
  redBackModels().forEach((model, frame) => {
    for (const roupa of RED_PIECES.roupa)
      for (const cabelo of RED_PIECES.cabelo)
        for (const chapeu of RED_PIECES.chapeu) {
          const cell = model.composeLook(withRedPiece(withRedPiece(alone("roupa", roupa.id), "cabelo", cabelo.id), "chapeu", chapeu.id));
          for (let at = 0; at < cell.length; at++) {
            const x = at % 64;
            const y = at >> 6;
            if (x === 0 || x === 63 || y === 0 || y === 63) continue;
            const around = [at - 65, at - 64, at - 63, at - 1, at + 1, at + 63, at + 64, at + 65].map((next) => cell[next]! >= 0);
            const where = [roupa.id, cabelo.id, chapeu.id].join("+") + " quadro " + frame + " (" + x + ", " + y + ")";
            if (cell[at]! >= 0) assert.ok(around.some(Boolean), "pixel solto: " + where);
            else assert.ok(![1, 3, 4, 6].every((side) => around[side]), "furo: " + where);
          }
        }
  });
});

test("Red de costas: a cor escolhida é a mesma da foto de frente, e só a parte dela muda", () => {
  for (const [part, piecePart] of [["camisa", "roupa"], ["cabelo", "cabelo"]] as const)
    for (const piece of RED_PIECES[piecePart].slice(1)) {
      if (!piece.cores?.[part]) continue;
      for (const color of RED_COLORS[part]) {
        if (color.id === piece.cores[part]) continue;
        const look = withColor(alone(piecePart, piece.id), part, color.id);
        const front = redModel().composeLook(look);
        const back = redBackModels().map((model) => model.composeLook(look));
        const name = piece.id + " " + color.id;
        assert.ok(front.includes(color.cor), "frente: " + name);
        assert.ok(back.some((cell) => cell.includes(color.cor)), "costas: " + name);
      }
    }
  // a mão erguida (quadros 2 e 3) fica na altura da cabeça, e a manga branca do Mágico passa da linha do colete
  const hand = (frame: number, x: number) => (frame === 2 ? x < 13 : frame === 3 ? x > 45 : frame === 4 && x > 40);
  for (const roupa of ["rocket", "magico", "banho"])
    for (const part of ["cabelo", "camisa"] as const) {
      if (part === "camisa" && roupa !== "magico") continue;
      const look = withRedPiece(alone("roupa", roupa), "cabelo", "red");
      redBackModels().forEach((model, frame) => assert.deepEqual(different(model.composeLook(withColor(look, part, "amarelo")), model.composeLook(look)).filter((at) => hand(frame, at % 64)), [], roupa + ", " + part + ", quadro " + frame));
    }
  // com o visual do jogo e outra cor, o resto é o desenho do jogo
  const fixed = { camisa: [0xcd624a, 0xff735a], calca: [0x73a4c5] } as const;
  for (const part of ["camisa", "calca"] as const)
    redBackModels().forEach((model, frame) => {
      const game = gameCell(frame);
      const cap = redBackCell(frame, "chapeu", "red");
      const plain = redBackCell(frame);
      const built = model.composeLook(withColor(DEFAULT_RED_LOOK, part, "red-jovem"));
      for (const at of different(built, game)) assert.ok((fixed[part] as readonly number[]).includes(game[at]!) && cap[at] === plain[at], part + " quadro " + frame + " em " + (at % 64) + ", " + (at >> 6));
    });
  // a pele e os olhos
  const dark = redBackModels()[0]!.composeLook(withColor(PLAIN, "pele", "negra"));
  assert.ok(dark.includes(redColorOf("pele", "negra")!.cor));
  assert.ok(different(redBackModels()[0]!.composeLook(withColor(PLAIN, "olhos", "verdes")), redBackCell(0)).length === 2, "a íris");
});

test("de costas e de frente: o cabelo não passa por cima do chapéu", () => {
  const above = (cell: ArrayLike<number>, bald: ArrayLike<number>, bare: ArrayLike<number>) => {
    // acima da linha mais alta em que o chapéu acaba, nada muda com o cabelo
    let brim = 64;
    for (let x = 0; x < 64; x++) {
      let last = -1;
      for (let y = 0; y < 64; y++) if (bald[y * 64 + x] !== bare[y * 64 + x]) last = y;
      if (last >= 0) brim = Math.min(brim, last);
    }
    return different(cell, bald).filter((at) => at >> 6 <= brim);
  };
  const sides = new Set(["lutador", "moca", "misty"]);
  for (const hat of RED_PIECES.chapeu.slice(1))
    for (const hair of RED_PIECES.cabelo.slice(1)) {
      const worn = withRedPiece(alone("chapeu", hat.id), "cabelo", hair.id);
      redBackModels().forEach((model, frame) => {
        // boné e cabelo do Red: o ajuste do desenho do jogo; as pontas da faixa do Lutador saem inteiras de trás do boné
        if ((hat.id !== "red" || hair.id !== "red") && !(hair.id === "lutador" && (hat.id === "red" || hat.id === "aventureiro"))) assert.deepEqual(above(model.composeLook(worn), model.composeLook(alone("chapeu", hat.id)), model.base()), [], hat.id + " " + hair.id + " quadro " + frame);
      });
      if (!sides.has(hair.id)) assert.deepEqual(above(redModel().composeLook(worn), redModel().composeLook(alone("chapeu", hat.id)), redModel().base()), [], "Red de frente: " + hat.id + " " + hair.id);
    }
  const bare = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
  for (const hat of PIECES.chapeu.slice(1))
    for (const hair of PIECES.cabelo.slice(1)) {
      if (sides.has(hair.id) || (hat.id === "leaf" && hair.id === "leaf")) continue;
      const bald = withPiece(bare, "chapeu", hat.id);
      assert.deepEqual(above(composeLook(withPiece(bald, "cabelo", hair.id)), composeLook(bald), composeLook(bare)), [], "Leaf: " + hat.id + " " + hair.id);
    }
});

test("Red de costas: o arquivo com @código, nas duas regiões; a Leaf continua a do jogo", () => {
  const set = { trainerBacks: { red: { file: GAME, frameWidth: 64, frameHeight: 64, frames: 5 }, leaf: { file: GAME.replace("red", "leaf"), frameWidth: 64, frameHeight: 64, frames: 5 } } };
  const code = encodeRedLook(withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket"));
  assert.equal(trainerBackSheet(set, "red")!.file, GAME);
  assert.equal(trainerBackSheet(set, "red@" + code)!.file, GAME + "@" + code);
  assert.equal(trainerBackSheet(set, "red@xyz")!.file, GAME);
  assert.equal(trainerBackSheet(set, "leaf@" + encodeLook(withPiece(DEFAULT_LOOK, "roupa", "misty")))!.file, set.trainerBacks.leaf.file);
  for (const file of [GAME, GAME.replace("firered-leafgreen", "emerald")]) {
    const strip = dressedPhoto(file + "@" + code)!;
    assert.deepEqual([strip.width, strip.height], [64, 320]);
    assert.ok(different(strip.data, gameStrip().data).length > 1000);
  }
  // o sapato não aparece de costas
  assert.deepEqual(redBackStrip(withRedPiece(DEFAULT_RED_LOOK, "sapato", "descalco")).data, gameStrip().data);
});
