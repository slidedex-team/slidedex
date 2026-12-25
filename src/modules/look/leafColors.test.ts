import assert from "node:assert/strict";
import test from "node:test";
import { COLORS, DEFAULT_LOOK, PIECES, withPiece, type ColorPart, type LeafLook, type PiecePart } from "./catalog.js";
import { composeMap, MAP_FRAMES, MAP_ROWS, mapCell } from "./overworld.js";
import { composeLook, leafBase, pieceCell } from "./render.js";

/**
 * A regra das cores da Leaf, para toda peça com toda cor da paleta, na foto e em todos os quadros do mapa:
 * a cor escolhida aparece exatamente e é a mais comum da parte; as outras são ela mais escura ou mais clara (nenhuma
 * foge da matiz, e numa cor cinza nenhuma é colorida); a pele, os enfeites e o contorno não mudam; e nada da peça fica
 * com a cor velha. Com a cor da própria peça vale o desenho (look.test.ts e overworld.test.ts), então ela fica de fora.
 */

const BARE: LeafLook = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const PARTS: [PiecePart, ColorPart][] = [["cabelo", "cabelo"], ["roupa", "camisa"], ["roupa", "calca"], ["sapato", "sapato"]];

/** OKLab, à parte do color.ts para o teste não confiar na conta que ele confere. */
function lab(rgb: number): { l: number; a: number; b: number; c: number; h: number } {
  const channel = (shift: number) => {
    const v = ((rgb >> shift) & 0xff) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [channel(16), channel(8), channel(0)] as [number, number, number];
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const u = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z;
  const v = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
  return { l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z, a: u, b: v, c: Math.hypot(u, v), h: (Math.atan2(v, u) * 180) / Math.PI };
}
const labs = new Map<number, ReturnType<typeof lab>>();
const labOf = (rgb: number) => {
  let value = labs.get(rgb);
  if (!value) labs.set(rgb, (value = lab(rgb)));
  return value;
};
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const hex = (color: number) => "#" + color.toString(16).padStart(6, "0");

/** Os enfeites de cada peça na foto: as cores do desenho que nunca mudam. */
const PHOTO_ORNAMENTS: Record<string, number[]> = {
  "cabelo leaf": [0x182952], // a gola
  "cabelo moca": [0x404870, 0x4068a0, 0x40a8d0], // a presilha azul
  "cabelo jovem": [0x405880, 0x98b8f0], // a presilha azul
  "cabelo misty": [0x6070f0, 0x485098], // o prendedor
  "cabelo erika": [0xf07870, 0xb05858, 0xc86860, 0x684848], // a faixa vermelha
  "cabelo lorelei": [0x9870c8], // o prendedor
  "roupa leaf": [0xffc55a, 0xcd9473, 0x7b5a52], // a bolsa amarela
  "roupa aventureiro": [0xe06888, 0xb84038, 0x684848, 0x707090, 0xf8f8f8, 0xc8c8d0], // o lenço vermelho e as barras brancas
  "roupa vestido": [0xf8f8f8, 0xd5d5de], // as alças e a renda
  "roupa casual": [0xc05040, 0xf87058, 0xc08868], // o coração
  "roupa elegante": [0x887838, 0xc0b060, 0xe0d890], // a corrente
  "roupa esportivo": [0x404860, 0x587898, 0xc8b8b8, 0xf0e0e0, 0xd5d5de], // as luvas e as faixas
  "roupa empregada": [0xd0d8e0, 0xf8f8f8, 0x8090a8, 0x786050, 0xb89068], // a camisa branca e a Poké Ball do avental
  "roupa descolado": [0xd8d8e0, 0xf8f8f8, 0xa0b0b8, 0xc88870], // o zíper e a barra cinza
  "roupa erika": [0x505050, 0x708098, 0xb8c0c8, 0xffffff], // as flores das mangas e o fio de cabelo na gola
  "roupa sabrina": [0xf8f8f8, 0x101010], // as luvas e o contorno (o cinza-claro das luvas é conferido à parte)
  "roupa lorelei": [0xffffff, 0x9090a0], // o zíper
  "roupa agatha": [0xf8f8f8, 0xc8c8d8, 0x98a098, 0xffffff, 0x585040, 0x887858, 0x705850, 0xe0e0b8, 0xb8c088], // o avental e o broche
  "sapato leaf": [0x528bb4, 0x316a8b, 0x7bbdde], // a meia
};

/** Os enfeites no mapa. */
const MAP_ORNAMENTS: Record<string, number[]> = {
  "cabelo moca": [0x4068a0, 0x40a8d0], // o laço azul
  "cabelo erika": [0xac4139, 0xee7341], // a faixa
  "cabelo agatha": [0x8b4152], // a gola do vestido dela
  "roupa leaf": [0xbd9c3a, 0xffde5a], // a bolsa
  "roupa vestido": [0xd0d8e8], // as alças
  "roupa empregada": [0xd0d8e8, 0x393918], // a camisa branca
  "roupa sabrina": [0xffde4a], // as luvas (amarelas na folha; aparecem brancas, como na foto)
  "roupa lorelei": [0x943929, 0x521000, 0x393918], // o contorno dos braços
  "roupa agatha": [0xc5c5d5, 0xffffff], // o avental
};

const PHOTO_SKIN = new Set([0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52, 0xe8b090, 0xc08868, 0xc09078, 0xc88870]);
/** A pele do mapa e o contorno do rosto e dos braços. */
const MAP_SKIN = new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594, 0x7b4141, 0x7b4242]);

/** As cores de pele que são da peça: o cabelo castanho da Leaf, o contorno do alto da cabeça e as mangas da jaqueta do Descolado. */
const OWN_SKIN: Record<string, number[]> = { "cabelo leaf": [0x7b5a52, 0xcd9473, 0x7b4242], "cabelo jovem": [0x7b5a52], "cabelo descolado": [0x7b5a52], "roupa descolado": [0x7b4141] };

/** Onde a mesma cor é da peça num lugar e enfeite em outro: true é fixo, false muda, undefined segue a regra. */
const SPECIAL: Record<string, (color: number, at: number) => boolean | undefined> = {
  // a sombra do cabelo no rosto
  "foto cabelo leaf": (_, at) => (at === 18 * 64 + 30 ? true : undefined),
  // o cinza-claro das luvas, que embaixo é o brilho da calça
  "foto roupa sabrina": (color, at) => (color === 0xc8c8c8 ? at < 41 * 64 : undefined),
  // as pontas do queixo, da mesma cor que as mangas da jaqueta
  "mapa roupa descolado": (color, at) => (color === 0x7b4141 ? at < 24 * 32 : undefined),
};

/** A roupa de baixo da base: na foto, o que não é pele no tronco; no mapa, o branco e os roxos dela abaixo do rosto. */
const covers = (place: Place, color: number, at: number) =>
  place === "foto" ? color > 0 && !PHOTO_SKIN.has(color) && at % 64 >= 26 && at % 64 <= 42 && at >= 25 * 64 && at < 43 * 64 : at >= 20 * 32 && [0x413962, 0xa48bee, 0x6a52bd, 0xffffff].includes(color);

/** No mapa, os pontos soltos do corpo do boneco de onde veio o cabelo: não são cabelo e nem aparecem. */
const isStray = (place: Place, part: PiecePart, shown: Shown, at: number) => place === "mapa" && part === "cabelo" && shown.own[at] === shown.base[at];

/** As partes em que a cor escolhida não é a mais comum, e por quê (nas outras ela é a mais comum, ou empata). */
const NOT_MOST_COMMON: Record<string, string> = {
  "foto cabelo elegante cabelo": "a mais usada é a sombra do cabelo comprido; o que se vê é o dourado do alto",
  "foto cabelo psiquico cabelo": "a mais usada é o contorno roxo-escuro; o que se vê é a mecha média",
  "foto cabelo misty cabelo": "a mais usada é a sombra entre as mechas; o que se vê é o laranja claro",
  "foto cabelo erika cabelo": "todo o preto grosso do desenho é um tom bem escuro da cor, e tem mais pixels que as mechas",
  "foto roupa artista calca": "uma perna está na luz e a outra na sombra; a cor escolhida é a do meio",
  "mapa roupa moca calca": "a saia tem dois tons quase do mesmo tamanho",
  "mapa roupa aventureiro camisa": "a mais usada nos passos é o contorno verde-escuro",
  "mapa roupa aventureiro calca": "a mais usada é o contorno verde-escuro",
  "mapa roupa casual camisa": "nos passos e na Bicycle a sombra cinza das mangas é maior que o branco",
  "mapa roupa esportivo camisa": "a mais usada é o contorno vermelho",
  "mapa roupa banho camisa": "a mais usada é o contorno vermelho-escuro",
  "mapa roupa banho calca": "o brilho e o contorno empatam em volta da cor do meio",
  "mapa roupa empregada camisa": "a mais usada é o contorno verde-escuro do avental",
  "mapa roupa descolado camisa": "a mais usada de frente é a sombra das mangas",
  "mapa roupa sabrina camisa": "a mais usada é o contorno marrom",
  "mapa roupa sabrina calca": "a calça e a barriga têm três tons quase do mesmo tamanho",
};
/** Com menos pixels que isto (a blusa atrás da Bicycle), contar a cor mais comum não diz nada. */
const FEW = 10;

interface Shown {
  name: string;
  row: MapFrameName;
  /** O desenho da peça e o da base no mesmo quadro. */
  drawn: Int32Array;
  base: Int32Array;
  own: Int32Array;
  cells: Map<string, Int32Array>;
}
type MapFrameName = string;
type Place = "foto" | "mapa";

const cache = new Map<string, Shown[]>();
/** A peça sozinha com cada cor da parte (menos a dela), na foto ou nos 30 quadros do mapa. */
function shownOf(part: PiecePart, id: string, colorPart: ColorPart, place: Place): Shown[] {
  const key = [place, part, id, colorPart].join(" ");
  let shown = cache.get(key);
  if (!shown) {
    const look = withPiece(BARE, part, id);
    const row = 2 + MAP_ROWS.findIndex((entry) => entry.part === part && entry.id === id);
    shown = (place === "foto" ? [-1] : [...MAP_FRAMES.keys()]).map((frame) => {
      const compose = (value: LeafLook) => (frame < 0 ? composeLook(value) : composeMap(value, frame));
      const frameName = frame < 0 ? "foto" : MAP_FRAMES[frame]!.name;
      return {
        name: key + " " + frameName,
        row: frameName,
        drawn: frame < 0 ? pieceCell(part, id) : mapCell(row, frame),
        base: frame < 0 ? leafBase() : mapCell(1, frame),
        own: compose(look),
        cells: new Map(COLORS[colorPart].filter((color) => color.id !== look.cores[colorPart]).map((color) => [color.id, compose({ ...look, cores: { ...look.cores, [colorPart]: color.id } })])),
      };
    });
    cache.set(key, shown);
  }
  return shown;
}

const areas = new Map<Shown, number[]>();
/** Os pixels da parte: os que mudam com alguma cor. */
function areaOf(shown: Shown): number[] {
  let area = areas.get(shown);
  if (!area) areas.set(shown, (area = [...shown.own.keys()].filter((at) => [...shown.cells.values()].some((cell) => cell[at] !== shown.own[at]))));
  return area;
}

function* everyPart(places: Place[] = ["foto", "mapa"]): Generator<{ place: Place; part: PiecePart; id: string; colorPart: ColorPart; shown: Shown; key: string }> {
  for (const place of places)
    for (const [part, colorPart] of PARTS)
      for (const piece of PIECES[part].slice(1))
        if (piece.cores?.[colorPart]) for (const shown of shownOf(part, piece.id, colorPart, place)) yield { place, part, id: piece.id, colorPart, shown, key: [place, part, piece.id, colorPart].join(" ") };
}
const chosenOf = (colorPart: ColorPart, id: string) => COLORS[colorPart].find((color) => color.id === id)!;

/** Os quadros em que a parte não aparece: a saia e os pés na Bicycle, os pés de costas no surf, e as roupas sem manga de frente na Bicycle. */
const hiddenIn = (colorPart: ColorPart, frame: string) => (colorPart === "calca" || colorPart === "sapato" ? /^bike|^surf1$/ : /^bike[034]$/).test(frame);

test("cores da Leaf: em toda peça, a cor escolhida aparece exatamente e é a mais comum da parte", () => {
  const used = new Set<string>();
  let checked = 0;
  for (const { colorPart, shown, key } of everyPart()) {
    const area = areaOf(shown);
    if (!area.length) {
      assert.ok(hiddenIn(colorPart, shown.row), shown.name + ": nenhuma cor muda a peça");
      continue;
    }
    for (const [id, cell] of shown.cells) {
      const color = chosenOf(colorPart, id);
      const count = new Map<number, number>();
      for (const at of area) if (cell[at]! > 0) count.set(cell[at]!, (count.get(cell[at]!) ?? 0) + 1);
      const times = count.get(color.cor) ?? 0;
      assert.ok(times > 0, shown.name + ": " + color.nome + " " + hex(color.cor) + " não aparece");
      checked++;
      if (area.length < FEW || times >= Math.max(...count.values()) * 0.9) continue;
      assert.ok(NOT_MOST_COMMON[key], shown.name + ": " + color.nome + " só em " + times + " pixels, e outra cor em " + Math.max(...count.values()));
      used.add(key);
    }
  }
  assert.ok(checked > 15000, String(checked));
  assert.deepEqual(Object.keys(NOT_MOST_COMMON).filter((key) => !used.has(key)), [], "exceções que não são mais precisas");
});

test("cores da Leaf: nenhum pixel da parte foge da matiz da cor escolhida, e numa cor cinza nenhum é colorido", () => {
  for (const { colorPart, shown } of everyPart())
    for (const [id, cell] of shown.cells) {
      const target = chosenOf(colorPart, id);
      const want = labOf(target.cor);
      for (const color of new Set(areaOf(shown).map((at) => cell[at]!))) {
        const got = labOf(color);
        // perto do preto o arredondamento de 8 bits muda a matiz
        if (color < 0 || got.l < 0.2) continue;
        const wrong = want.c < 0.03 ? got.c > want.c + 0.02 : got.c > 0.02 && hueGap(got.h, want.h) > 24;
        assert.ok(!wrong, shown.name + ": " + hex(color) + " com " + target.nome + " " + hex(target.cor));
      }
    }
});

test("cores da Leaf: a pele, os enfeites e o contorno não mudam, e nada da peça fica com a cor velha", () => {
  for (const place of ["foto", "mapa"] as const)
    for (const part of ["cabelo", "roupa", "sapato"] as const)
      for (const piece of PIECES[part].slice(1)) {
        const mine = PARTS.filter(([of, colorPart]) => of === part && piece.cores?.[colorPart]).map(([, colorPart]) => shownOf(part, piece.id, colorPart, place));
        const ornaments = new Set((place === "foto" ? PHOTO_ORNAMENTS : MAP_ORNAMENTS)[part + " " + piece.id] ?? []);
        const found = new Set<number>();
        const skin = place === "foto" ? PHOTO_SKIN : MAP_SKIN;
        mine[0]!.forEach((first, index) => {
          const changed = new Set(mine.flatMap((shown) => areaOf(shown[index]!)));
          for (let at = 0; at < first.drawn.length; at++) {
            const color = first.drawn[at]!;
            const where = first.name + " em " + at + " (" + hex(color) + ")";
            if (color < 0 || (color === first.base[at] && ornaments.has(color))) {
              if (color >= 0) found.add(color);
              assert.ok(!changed.has(at), where + ": mudou de cor");
              continue;
            }
            if (color === first.base[at]) {
              // a peça tem ali a mesma cor da roupa de baixo que ela cobre (o branco da blusa da Moça)
              if (part === "roupa" && covers(place, color, at)) assert.ok(changed.has(at), where + ": ficou com a cor da roupa de baixo");
              continue;
            }
            const special = SPECIAL[place + " " + part + " " + piece.id]?.(color, at);
            const fixed = special ?? (ornaments.has(color) || (skin.has(color) && !OWN_SKIN[part + " " + piece.id]?.includes(color)));
            if (fixed) {
              found.add(color);
              assert.ok(!changed.has(at), where + ": mudou de cor");
            } else if (color !== 0 && !isStray(place, part, first, at)) assert.ok(changed.has(at), where + ": ficou com a cor velha");
          }
        });
        for (const color of ornaments) assert.ok(found.has(color), [place, part, piece.id].join(" ") + ": o enfeite " + hex(color) + " existe no desenho");
      }
});

test("cores da Leaf: o cabelo preto, branco, loiro e rosa continua com mechas, sem brilho estourado", () => {
  for (const { shown, colorPart } of everyPart(["foto"])) {
    if (colorPart !== "cabelo") continue;
    const area = areaOf(shown).filter((at) => shown.own[at] !== 0);
    const white = (cell: Int32Array) => area.filter((at) => labOf(cell[at]!).l > 0.985).length;
    for (const id of ["preto", "branco", "curtinho", "rosa"]) {
      const cell = shown.cells.get(id);
      if (!cell) continue;
      const want = labOf(chosenOf("cabelo", id).cor).l;
      const seen = area.filter((at) => Math.abs(labOf(cell[at]!).l - want) >= 0.03).length;
      assert.ok(seen >= area.length * 0.15, shown.name + " " + id + ": só " + seen + " de " + area.length + " pixels têm outro tom");
      assert.ok(white(cell) <= area.filter((at) => labOf(shown.own[at]!).l > 0.95).length, shown.name + " " + id + ": brilho estourado em " + white(cell) + " pixels");
    }
  }
});

test("cores da Leaf: no cabelo Erika, o contorno vira um tom bem escuro da cor e as mechas pretas uma sombra dela, com qualquer cor e pele, e o rosto e a faixa ficam", () => {
  /** O contorno do cabelo que na folha coincide com o preto da base: na foto, a ponta de cima da franja e o lado direito; no mapa, os lados da cabeça. */
  const outline: Record<string, number[]> = { foto: [16 * 64 + 26, 17 * 64 + 26, 17 * 64 + 38], andar0: [19 * 32 + 10, 20 * 32 + 10, 21 * 32 + 10, 19 * 32 + 21], andar1: [19 * 32 + 10, 20 * 32 + 21] };
  /** O preto que é do corpo: o contorno do rosto na foto, os olhos no mapa. */
  const body: Record<string, number[]> = { foto: [18 * 64 + 28, 18 * 64 + 32, 22 * 64 + 27, 24 * 64 + 31], andar0: [21 * 32 + 14, 21 * 32 + 17] };
  for (const place of ["foto", "mapa"] as const)
    for (const shown of shownOf("cabelo", "erika", "cabelo", place)) {
      const black = [...shown.drawn.keys()].filter((at) => shown.drawn[at] === 0 && shown.base[at] !== 0 && !isStray(place, "cabelo", shown, at)).concat(outline[shown.row] ?? []);
      const strands = areaOf(shown).filter((at) => shown.drawn[at]! > 0);
      assert.ok(black.length >= 10, shown.name);
      for (const [id, cell] of shown.cells) {
        const want = labOf(chosenOf("cabelo", id).cor);
        const darkest = Math.min(...strands.map((at) => labOf(cell[at]!).l));
        for (const at of black) {
          const got = labOf(cell[at]!);
          const where = shown.name + " " + id + " em " + (at % Math.sqrt(cell.length)) + "," + Math.floor(at / Math.sqrt(cell.length)) + ": " + hex(cell[at]!);
          assert.ok(cell[at]! > 0, where + " continua preto");
          const size = Math.sqrt(cell.length);
          const inside = [at - 1, at + 1, at - size, at + size].every((next) => shown.drawn[next]! >= 0);
          if (inside && got.l >= 0.36) {
            // a mecha de dentro num cabelo claro: a sombra da cor, nem preta nem do tom do cabelo
            assert.ok(want.l > 0.5, where + ": num cabelo escuro a mecha é quase preta");
            assert.ok(got.l > want.l * 0.45 && got.l < want.l * 0.8, where + " não é a sombra da cor");
          } else {
            assert.ok(got.l < darkest - 0.03, where + " não é mais escuro que as sombras");
            assert.ok(got.l < 0.36, where + " não é bem escuro");
          }
          if (want.c >= 0.03 && got.l > 0.2) assert.ok(hueGap(got.h, want.h) <= 24, where + " fora da matiz");
        }
        for (const at of body[shown.row] ?? []) assert.equal(cell[at], 0, shown.name + " " + id + ": o contorno do rosto mudou em " + at);
      }
    }
  const look = withPiece(BARE, "cabelo", "erika");
  const dress = (pele: string, cabelo: string) => composeLook({ ...look, cores: { ...look.cores, pele, cabelo } });
  for (const { id } of COLORS.cabelo) {
    const [light, dark] = [dress("clara", id), dress(COLORS.pele.at(-1)!.id, id)];
    for (const at of [...light.keys()]) if (pieceCell("cabelo", "erika")[at] === 0) assert.equal(light[at], dark[at], id + ": o preto do cabelo mudou com a pele");
  }
});

test("cores da Leaf: a foto e o boneco do mapa com a mesma cor parecem a mesma pessoa", () => {
  const mean = (cell: Int32Array, area: number[]) => {
    const seen = area.map((at) => cell[at]!).filter((color) => color > 0).map(labOf);
    return (["l", "a", "b"] as const).map((axis) => seen.reduce((sum, value) => sum + value[axis], 0) / seen.length) as [number, number, number];
  };
  const worst: [number, string][] = [];
  for (const [part, colorPart] of PARTS)
    for (const piece of PIECES[part].slice(1)) {
      if (!piece.cores?.[colorPart] || (part === "sapato" && piece.id === "sapato")) continue;
      const [photo] = shownOf(part, piece.id, colorPart, "foto");
      for (const map of shownOf(part, piece.id, colorPart, "mapa").slice(0, 3))
        for (const color of COLORS[colorPart]) {
          const a = mean(photo!.cells.get(color.id) ?? photo!.own, areaOf(photo!));
          const b = mean(map.cells.get(color.id) ?? map.own, areaOf(map));
          worst.push([Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), map.name + " " + color.nome]);
        }
    }
  worst.sort((a, b) => b[0] - a[0]);
  if (process.env.SHOW) console.log(worst.slice(0, 40).map((x) => x[0].toFixed(3) + " " + x[1]).join("\n"));
  assert.ok(worst[0]![0] <= 0.27, worst[0]!.join(" "));
});
