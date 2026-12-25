import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_RED_LOOK, RED_COLORS, RED_PIECES, withRedPiece, type ColorPart, type PiecePart, type RedLook } from "./catalog.js";
import { MAP_FRAMES } from "./overworld.js";
import { redMapModel, redModel } from "./red.js";

/**
 * As cores do Red, peça por peça e cor por cor, na foto e em todos os quadros do mapa. As cores fixas (os enfeites) estão
 * escritas aqui de novo, à mão, para o teste não acreditar nas regras de red.ts.
 */

const lch = (rgb: number) => {
  const [r, g, b] = [16, 8, 0].map((shift) => ((rgb >> shift) & 0xff) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, y), h: (Math.atan2(y, a) * 180) / Math.PI };
};
const hex = (color: number) => (color < 0 ? "vazio" : color.toString(16).padStart(6, "0"));
const sameInk = (a: number, b: number) => a >= 0 && b >= 0 && [16, 8, 0].every((shift) => Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff)) <= 2);

const PARTS: [PiecePart, ColorPart[]][] = [["cabelo", ["cabelo"]], ["roupa", ["camisa", "calca"]], ["sapato", ["sapato"]]];
const BARE: RedLook = { ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };

/** A pele (com o contorno dela) na foto e no mapa. */
const PHOTO_SKIN = [0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52, 0xc59473, 0xc58b6a, 0xdeac94, 0xac836a];
const MAP_SKIN = [0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594, 0x7b4141, 0x7b4242];

/** O que cada peça tem que não muda de cor: o motivo e as cores na foto e no mapa. */
const FIXED: Record<string, { por: string; foto: number[]; mapa: number[] }> = {
  "cabelo/lutador": { por: "a faixa vermelha e o avesso das pontas dela", foto: [0xc54141, 0xff625a, 0x6a5a52], mapa: [0xc53939, 0xa62626, 0x701f1f, 0x51535a] },
  "cabelo/maluco": { por: "a faixa roxa", foto: [0x9c7bcd, 0x6a5aa4, 0x4a4a62], mapa: [0x9c7bcd, 0x6a5aa4, 0x4a4a62] },
  "roupa/red": { por: "a mochila, a camiseta branca e o azul-marinho da jaqueta", foto: [0xbd9c5a, 0xffc55a, 0xd5d5de, 0xffffff, 0x182952, 0x316a8b], mapa: [0xbd9c39, 0xffde5a, 0xb4b4d5, 0xeeeeff, 0x39397b] },
  "roupa/jovem": { por: "o letreiro e a barra brancos", foto: [0xffffff, 0xd5d5de], mapa: [0xb4b4d5, 0xeeeeff] },
  "roupa/descolado": { por: "as listras brancas", foto: [0xdedee6, 0xa4b4bd], mapa: [0xb4b4d5, 0xeeeeff] },
  "roupa/lutador": { por: "a faixa preta e a bola presa nela", foto: [0x313952, 0xc54141, 0xff625a, 0xf6e6e6, 0x5a4131], mapa: [] },
  "roupa/magico": { por: "a camisa branca, a gravata, a gola e a capa", foto: [0xbdc5cd, 0xffffff, 0x7b7b94, 0x4a4a62, 0x6a5aa4, 0x9c7bcd, 0x6a4a4a, 0x674848, 0x6b4b4b, 0x281c1c, 0xcd6a41], mapa: [0x9c7bcd, 0x7b62b4, 0xbdc5cd] },
  "roupa/cientista": { por: "a blusa rosa e a camisa branca", foto: [0xac7bac, 0xe6acde, 0xd5ded5], mapa: [0xac7bac, 0xe6acde] },
  "roupa/rocket": { por: "o R, o cinto e as luvas", foto: [0xa44a41, 0xd5625a, 0xf66a62, 0xb4b4c5, 0xcdcdde], mapa: [0xf66a62, 0xd5625a, 0xb4b4c5, 0xcdcdde] },
  "roupa/banho": { por: "o brilho da pele", foto: [0xffffff], mapa: [] },
  "roupa/brock": { por: "a parte laranja do colete", foto: [0xe6a452, 0xac6a18], mapa: [0xe6a452, 0xac6a18] },
  "roupa/giovanni": { por: "a gola e o lenço", foto: [0xa45273, 0x94a4ac, 0xd5d5de], mapa: [0xa45273, 0xd5d5de] },
  "roupa/rival": { por: "o bolso claro e as munhequeiras", foto: [0xc5cdb4, 0x838b94, 0x735283], mapa: [0xc5cdb4] },
  "sapato/red": { por: "o detalhe vermelho e a ponta branca", foto: [0xc54141, 0xd5d5de], mapa: [0xc53939] },
};
/** As cores fixas que a mesma peça também tem numa parte que muda (a capa e a calça do Mágico são do mesmo roxo). */
const SHARED: Record<string, number[]> = {
  "roupa/red": [0x182952, 0x316a8b, 0x39397b],
  "roupa/lutador": [0xf6e6e6, 0x5a4131],
  "roupa/magico": [0x7b7b94, 0x4a4a62, 0x6a5aa4, 0x9c7bcd],
  "roupa/cientista": [0xd5ded5],
  "roupa/rival": [0x735283],
};
/** Cabelos com cor de pele no desenho (o marrom do cabelo é o do contorno da pele). */
const SKIN_HAIR = ["cabelo/red", "cabelo/raspado"];
/** Onde a cor escolhida não é a mais comum da parte no mapa. */
const NOT_MOST: Record<string, string> = { "cabelo/maluco": "o contorno e a nuca (a sombra) têm mais pixels que o topo do cabelo, que é o que se vê" };

type Render = (look: RedLook) => ArrayLike<number>[];
const photo: Render = (look) => [redModel().composeLook(look)];
const map: Render = (look) => MAP_FRAMES.map((_, frame) => redMapModel().composeMap(look, frame));
const withColor = (look: RedLook, part: ColorPart, id: string): RedLook => ({ ...look, cores: { ...look.cores, [part]: id } });

function check(where: "foto" | "mapa", render: Render, skin: number[]) {
  const bare = render(BARE);
  for (const [piecePart, colorParts] of PARTS)
    for (const piece of RED_PIECES[piecePart].slice(1)) {
      const key = piecePart + "/" + piece.id;
      const fixed = FIXED[key]?.[where] ?? [];
      const always = fixed.filter((color) => !SHARED[key]?.includes(color));
      const look = withRedPiece(BARE, piecePart, piece.id);
      const own = render(look);
      const painted = own.map((cell) => new Uint8Array(cell.length));
      for (const part of colorParts) {
        const anchor = redModel().pieceAnchors(piecePart, piece.id)[part];
        if (anchor === undefined) continue;
        const results = RED_COLORS[part].map((color) => ({ color, cells: render(withColor(look, part, color.id)) }));
        // os pixels da parte: os que mudam com alguma cor
        const pixels: [number, number][] = [];
        own.forEach((cell, frame) => {
          for (let at = 0; at < cell.length; at++) if (results.some(({ cells }) => cells[frame]![at] !== results[0]!.cells[frame]![at])) pixels.push([frame, at]);
        });
        assert.ok(pixels.length > 0, where + " " + key + " " + part + ": nenhum pixel muda");
        for (const [frame, at] of pixels) painted[frame]![at] = 1;
        for (const [frame, at] of pixels) {
          const drawn = own[frame]![at]!;
          // um pixel igual ao da base, mas cercado pela peça (o contorno do braço debaixo da manga), é da peça
          const side = Math.sqrt(own[frame]!.length);
          if (drawn === bare[frame]![at] && [at - 1, at + 1, at - side, at + side].filter((next) => painted[frame]![next]).length >= 3) continue;
          const name = where + " " + key + " " + part + " em " + frame + "/" + at + " (" + hex(drawn) + ")";
          assert.ok(!always.includes(drawn), name + ": enfeite mudando de cor");
          if (!SKIN_HAIR.includes(key)) assert.ok(!skin.includes(drawn), name + ": pele mudando de cor");
        }
        for (const { color, cells } of results) {
          if (color.cor === anchor) continue;
          const name = where + " " + key + " " + part + " " + color.nome + " (" + hex(color.cor) + ")";
          const chosen = lch(color.cor);
          const count = new Map<number, number>();
          for (const [frame, at] of pixels) {
            const shown = cells[frame]![at]!;
            count.set(shown, (count.get(shown) ?? 0) + 1);
            if (shown === 0) continue;
            const { l, c, h } = lch(shown);
            assert.ok(c <= chosen.c * 1.1 + 0.012, name + ": " + hex(shown) + " mais colorido que ela");
            if (chosen.c < 0.045 || l < 0.25 || l > 0.97) continue;
            assert.ok(c >= 0.012, name + ": " + hex(shown) + " sem cor");
            if (c > 0.03) assert.ok(Math.abs(((h - chosen.h + 540) % 360) - 180) <= 15, name + ": " + hex(shown) + " fora da matiz");
          }
          const exact = count.get(color.cor) ?? 0;
          assert.ok(exact > 0, name + ": a cor escolhida não aparece");
          if (where === "foto" || !NOT_MOST[key]) assert.ok(exact === Math.max(...count.values()), name + ": aparece " + exact + " vezes e outra cor aparece " + Math.max(...count.values()));
        }
      }
      // o que a peça pinta e não muda com cor nenhuma é contorno, pele ou enfeite dela
      own.forEach((cell, frame) => {
        for (let at = 0; at < cell.length; at++) {
          const color = cell[at]!;
          if (color <= 0 || painted[frame]![at] || color === bare[frame]![at] || skin.includes(color) || fixed.includes(color)) continue;
          // na Bicycle, o quadro e as rodas dela
          if (MAP_FRAMES[frame]!.kind === "bike" && where === "mapa" && color === redMapModel().cell(0, frame)[at]) continue;
          assert.fail(where + " " + key + " em " + frame + "/" + at + ": " + hex(color) + " ficou com a cor velha");
        }
      });
    }
}

test("cores do Red na foto: a escolhida é a mais comum de cada peça, sombras e brilhos na matiz dela, enfeites e pele no lugar", () => check("foto", photo, PHOTO_SKIN));

test("cores do Red: as mechas claras do cabelo Red são o brilho do cabelo, não pele; a testa continua pele", () => {
  const shine = [[26, 10], [27, 11], [29, 11], [28, 12], [30, 12], [31, 12], [30, 13], [31, 13], [32, 13], [32, 14], [33, 14]].map(([x, y]) => y! * 64 + x!);
  const forehead = [[29, 15], [29, 16], [30, 16], [31, 16]].map(([x, y]) => y! * 64 + x!);
  const sheet = redModel().pieceCell("cabelo", "red");
  for (const at of [...shine, ...forehead]) assert.equal(sheet[at], 0xe6bd9c);
  const bare = withRedPiece(BARE, "cabelo", "red");
  const own = redModel().composeLook(bare);
  for (const at of shine) assert.equal(own[at], 0xe6bd9c, "com a cor própria, igual à folha");
  for (const { id, cor } of RED_COLORS.cabelo) {
    const main = lch(cor).l;
    const cells = RED_COLORS.pele.map((pele) => redModel().composeLook(withColor(withColor(bare, "cabelo", id), "pele", pele.id)));
    for (const at of shine) {
      const seen = new Set(cells.map((cell) => cell[at]!));
      assert.equal(seen.size, 1, id + ": o brilho mudou com a pele");
      if (id === bare.cores.cabelo) continue;
      const [color] = [...seen] as [number];
      const { l } = lch(color);
      assert.ok(main > 0.88 ? l < main : l > main + 0.02, id + ": " + hex(color) + " não é o brilho de " + hex(cor));
      assert.ok(l < 0.98, id + ": " + hex(color) + " estourou para branco");
    }
    for (const at of forehead) assert.equal(new Set(cells.map((cell) => cell[at]!)).size, new Set(RED_COLORS.pele.map((pele) => pele.cor)).size, id + ": a testa segue a pele");
  }
});

test("cores do Red no mapa: o mesmo em todos os quadros (andando, correndo, de Bicycle e surfando)", () => check("mapa", map, MAP_SKIN));

test("cores do Red: a Bicycle não muda de cor com a roupa, e o pé no pedal tem a cor do sapato", () => {
  const { cell, composeMap } = redMapModel();
  MAP_FRAMES.forEach(({ kind, name }, frame) => {
    if (kind !== "bike") return;
    const game = cell(0, frame);
    const base = cell(1, frame);
    for (const piece of RED_PIECES.roupa)
      for (const color of ["rosa", "verde", "branco", "red-lutador"]) {
        const cores = { camisa: RED_COLORS.camisa.some(({ id }) => id === color) ? color : "roxo", calca: color };
        const dressed = composeMap({ ...withRedPiece(DEFAULT_RED_LOOK, "roupa", piece.id), cores: { ...DEFAULT_RED_LOOK.cores, ...cores } }, frame);
        // abaixo do guidão, o que é igual no Red do jogo e na base é a Bicycle
        for (let at = 25 * 32; at < game.length; at++) if (game[at]! > 0 && sameInk(game[at]!, base[at]!)) assert.ok(sameInk(dressed[at]!, game[at]!), name + " " + piece.id + " " + color + ": " + hex(game[at]!) + " virou " + hex(dressed[at]!));
      }
  });
  const side = MAP_FRAMES.findIndex(({ name }) => name === "bike2");
  const green = RED_COLORS.sapato.find(({ id }) => id === "verde")!;
  assert.ok(composeMap(withColor(withRedPiece(DEFAULT_RED_LOOK, "roupa", "jovem"), "sapato", "verde"), side).includes(green.cor));
  assert.ok(!composeMap(withColor({ ...withRedPiece(DEFAULT_RED_LOOK, "roupa", "jovem"), sapato: "descalco" }, "sapato", "verde"), side).includes(green.cor));
});

test("cores do Red: a cabeça e o peito têm os mesmos enfeites na foto e no mapa", () => {
  const frame = 0;
  const shows = (piece: PiecePart, id: string, ...colors: number[]) => {
    const look = withRedPiece(BARE, piece, id);
    for (const color of colors) {
      assert.ok(redModel().composeLook(look).includes(color), id + " na foto: " + hex(color));
      assert.ok(redMapModel().composeMap(look, frame).includes(color), id + " no mapa: " + hex(color));
    }
  };
  shows("cabelo", "maluco", 0x9c7bcd, 0x6a5aa4);
  shows("roupa", "rocket", 0xf66a62, 0xd5625a);
  shows("roupa", "cientista", 0xe6acde, 0xac7bac);
  shows("roupa", "brock", 0xe6a452, 0xac6a18);
  shows("roupa", "giovanni", 0xa45273, 0xd5d5de);
  shows("roupa", "magico", 0x6a5aa4, 0xbdc5cd);
  shows("roupa", "rival", 0xc5cdb4);
});

test("Red no mapa: só a roupa do Red tem mochila, e as outras têm o contorno do corpo de costas e de lado", () => {
  const { cell, composeMap } = redMapModel();
  const bag = [0xffde5a, 0xbd9c39];
  const width = (drawn: ArrayLike<number>, from: number, to: number) => {
    const xs = Array.from(drawn).flatMap((color, at) => (color >= 0 && Math.floor(at / 32) >= from && Math.floor(at / 32) <= to ? [at % 32] : []));
    return [Math.min(...xs), Math.max(...xs)] as const;
  };
  MAP_FRAMES.forEach(({ name, kind, facing }, frame) => {
    const game = composeMap(withRedPiece(BARE, "roupa", "red"), frame);
    if (facing !== "down") assert.ok(bag.some((color) => game.includes(color)), name + ": o Red leva a mochila");
    for (const piece of RED_PIECES.roupa.slice(2)) {
      const dressed = composeMap(withRedPiece(BARE, "roupa", piece.id), frame);
      for (const color of bag) assert.ok(!dressed.includes(color), piece.id + " em " + name + ": tem mochila");
      // de lado, parado, na Bicycle e no surf, as costas não passam da cabeça (a mochila do Red passa ou encosta nela)
      if (facing === "left" && (kind !== "andar" || name === "andar2") && kind !== "correr") {
        const neck = kind === "bike" ? 22 : 24;
        assert.ok(width(dressed, neck, neck + 2)[1] <= Math.max(width(cell(1, frame), neck, neck + 2)[1], 19), piece.id + " em " + name + ": sobra pano nas costas");
      }
    }
  });
});
