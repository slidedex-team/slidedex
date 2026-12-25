import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { COLOR_PARTS, colorOf, COLORS, DEFAULT_LOOK, DEFAULT_RED_LOOK, encodeLook, PIECE_PARTS, PIECES, RED_PIECES, withPiece, withRedPiece, type LeafLook, type RedLook } from "./catalog.js";
import { darkTone, strandTone, lightness } from "./color.js";
import { composeMap, dressedMapSheet, frontCell, leafMapStrip, MAP_FRAMES, MAP_GRAPHICS, MAP_ROWS, MAP_SHEET, mapCell, mapLayer, type MapCell } from "./overworld.js";
import { redMapModel } from "./red.js";

const BARE: LeafLook = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const ROWS = { roupa: 0, cabelo: 1, chapeu: 2, sapato: 3 } as const;
const differences = (a: MapCell, b: MapCell) => a.reduce((count, color, at) => count + (color === b[at] ? 0 : 1), 0);
const frameOf = (name: string) => MAP_FRAMES.findIndex((frame) => frame.name === name);
const withColor = (look: LeafLook, part: keyof LeafLook["cores"], id: string): LeafLook => ({ ...look, cores: { ...look.cores, [part]: id } });

function png(file: string) {
  const buffer = readFileSync(paths.resolve(file));
  const image = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: image.width, height: image.height, data: new Uint8Array(UPNG.toRGBA8(image)[0]!) };
}

/** O boneco só com o desenho das camadas da peça, sem trocar cor nenhuma. */
function drawnMap(part: (typeof PIECE_PARTS)[number], id: string, frame: number): MapCell {
  const canvas = mapCell(1, frame).slice();
  const layer = mapLayer(part, id, frame);
  for (const dot of [...(layer?.under ?? []), ...(layer?.over ?? [])]) canvas[dot.at] = dot.color;
  return canvas;
}

/**
 * As peças que o amigo desenhou no mapa com outra cor que a da folha da foto: com as cores próprias, o boneco sai com a
 * cor da foto (senão o site mostraria um ruivo e o boneco sairia loiro).
 */
const REPAINTED = [
  "roupa moca calca", "roupa aventureiro camisa", "roupa aventureiro calca", "roupa elegante calca", "roupa empregada calca", "roupa artista calca", "roupa descolado camisa", "roupa descolado calca",
  "roupa misty camisa", "roupa misty calca", "roupa erika camisa", "roupa erika calca", "roupa sabrina camisa", "roupa sabrina calca", "roupa lorelei camisa", "roupa lorelei calca", "roupa agatha camisa",
  "cabelo elegante cabelo", "cabelo misty cabelo", "cabelo erika cabelo", "cabelo sabrina cabelo", "cabelo lorelei cabelo", "cabelo agatha cabelo",
  "sapato tenis sapato", "sapato sapato sapato",
  // a palha e a fita do chapéu Elegante, que é o do Bug Catcher (cor de pele e verde no mapa), e o boné do Youngster (a borda dele também no Maníaco)
  "chapeu elegante null", "chapeu jovem null", "chapeu maniaco null",
  // as luvas, amarelas no boneco da Sabrina
  "roupa sabrina null",
];
/** O que a folha do amigo tem do cabelo do Bug Catcher abaixo da aba do chapéu Elegante, que não é desenhado. */
const BUG_CATCHER_HAIR = 12;

test("mapa da Leaf: cada boneco da folha do amigo sai idêntico, pixel por pixel", () => {
  let checked = 0;
  const repainted: string[] = [];
  for (const row of [0, 1, 2, 3]) {
    assert.equal(differences(composeMap(DEFAULT_LOOK, 0), frontCell(row, 0)), 0, "a Leaf do jogo (og da linha " + row + ")");
    checked++;
  }
  for (const part of PIECE_PARTS)
    for (const [index, piece] of PIECES[part].entries()) {
      const look = withPiece(BARE, part, piece.id);
      const front = frontCell(ROWS[part], index + 1);
      assert.equal(differences(drawnMap(part, piece.id, frameOf("andar0")), front), piece.id === "elegante" && part === "chapeu" ? BUG_CATCHER_HAIR : 0, part + " " + piece.id + " (" + encodeLook(look) + ")");
      const changed = new Set((mapLayer(part, piece.id, frameOf("andar0"))?.over ?? []).filter((dot) => dot.repaint !== undefined).map((dot) => part + " " + piece.id + " " + dot.group));
      for (const name of changed) repainted.push(name);
      if (!changed.size) assert.equal(differences(composeMap(look, frameOf("andar0")), front), 0, part + " " + piece.id + " com as cores dela");
      checked++;
    }
  assert.equal(checked, 47);
  assert.deepEqual(repainted.sort(), [...REPAINTED].sort(), "as peças que mudam para a cor da foto");
  // depois da última peça de cada linha, só fundo
  for (const part of PIECE_PARTS) assert.ok(frontCell(ROWS[part], PIECES[part].length + 1).every((color) => color < 0), part);
});

test("mapa da Leaf: a folha completa tem todos os quadros, e o padrão é a Leaf do jogo em todos eles", () => {
  const sheet = png(MAP_SHEET.file);
  assert.equal(MAP_FRAMES.length, 30);
  assert.equal(MAP_ROWS.length, PIECE_PARTS.reduce((sum, part) => sum + PIECES[part].length - 1, 0));
  assert.equal(sheet.width, MAP_FRAMES.length * MAP_SHEET.cell);
  assert.equal(sheet.height, (2 + MAP_ROWS.length) * MAP_SHEET.cell);
  // a coluna andar0 é a folha do amigo
  assert.equal(differences(mapCell(0, frameOf("andar0")), frontCell(0, 0)), 0);
  assert.equal(differences(mapCell(1, frameOf("andar0")), frontCell(0, 1)), 0);
  // toda peça aparece em todos os quadros, menos onde o corpo some: os pés na Bicycle e no surf de costas
  const hidden: string[] = [];
  for (const row of MAP_ROWS)
    for (const [frame, info] of MAP_FRAMES.entries()) {
      const layer = mapLayer(row.part, row.id, frame)!;
      if (layer.under.length + layer.over.length === 0) hidden.push(row.part + " " + row.id + " " + info.name);
    }
  const bike = (...frames: number[]) => frames.map((frame) => "bike" + frame);
  assert.deepEqual(hidden, [
    ...bike(0, 1, 3, 4, 5, 6).map((frame) => "sapato leaf " + frame),
    ...["tenis", "sapato"].flatMap((id) => [...bike(0, 1, 2, 3, 4, 5, 6, 7, 8), "surf1"].map((frame) => "sapato " + id + " " + frame)),
  ]);
  // com o visual padrão, as tiras são as do jogo: mesmo tamanho e a mesma cor de 15 bits em todo pixel, menos os
  // 6 pixels que o amigo mexeu na Leaf parada de frente
  const q = (value: number) => Math.round((value * 31) / 255);
  const sizes: Record<string, [number, number]> = {};
  for (const file of Object.keys(MAP_GRAPHICS)) {
    const game = png(file);
    const strip = leafMapStrip(file, DEFAULT_LOOK)!;
    sizes[file.split("/").pop()!] = [strip.width, strip.height];
    assert.equal(strip.width, game.width, file);
    assert.equal(strip.height, game.height, file);
    const width = file.includes("bike") ? 32 : 16;
    const changed = new Map<number, number>();
    for (let at = 0; at < game.width * game.height; at++) {
      const shown = game.data[at * 4 + 3]! > 0;
      const ours = strip.data[at * 4 + 3]! > 0;
      const same = shown === ours && (!shown || [0, 1, 2].every((c) => q(game.data[at * 4 + c]!) === q(strip.data[at * 4 + c]!)));
      if (!same) {
        const frame = Math.floor((at % game.width) / width);
        changed.set(frame, (changed.get(frame) ?? 0) + 1);
      }
    }
    assert.deepEqual([...changed], file.endsWith("green_normal.png") ? [[0, 6]] : [], file);
  }
  assert.deepEqual(sizes, { "green_normal.png": [144, 32], "green_bike.png": [288, 32], "green_surf.png": [224, 32] });
});

test("mapa da Leaf: cores escolhidas, cabelo claro e as camadas", () => {
  // a cor da própria peça não muda nada; outra cor muda o boneco em todo quadro onde a parte aparece
  const unchanged = (part: keyof LeafLook["cores"]) => {
    const other = COLORS[part].find((color) => color.id !== "leaf")!;
    return MAP_FRAMES.filter((_, frame) => differences(composeMap(DEFAULT_LOOK, frame), composeMap(withColor(DEFAULT_LOOK, part, other.id), frame)) === 0).map((frame) => frame.name);
  };
  for (const frame of MAP_FRAMES.keys()) for (const part of COLOR_PARTS) assert.equal(differences(composeMap(DEFAULT_LOOK, frame), composeMap(withColor(DEFAULT_LOOK, part, "leaf"), frame)), 0);
  const bikes = MAP_FRAMES.filter((frame) => frame.kind === "bike").map((frame) => frame.name);
  assert.deepEqual(unchanged("pele"), []);
  assert.deepEqual(unchanged("cabelo"), []);
  // de costas na Bicycle e correndo, e num passo de lado na Bicycle, o cabelo e a bolsa (que fica amarela) cobrem a
  // blusa; a saia e os pés ficam atrás da Bicycle
  assert.deepEqual(unchanged("camisa"), ["correr1", "bike1", "bike5", "bike6", "bike7"]);
  assert.deepEqual(unchanged("calca"), bikes);
  assert.deepEqual(unchanged("sapato"), [...bikes, "surf1"]);
  // os olhos no mapa são pretos: a cor deles não muda o boneco
  assert.equal(unchanged("olhos").length, MAP_FRAMES.length);
  // a cor escolhida vira a principal da peça (a camisa vermelha da roupa aventureiro de frente)
  const red = COLORS.camisa.find((color) => lightness(color.cor) > 0.3 && (color.cor >> 16) > 0xb0 && ((color.cor >> 8) & 0xff) < 0x70)!;
  const dressed = withPiece(BARE, "roupa", "aventureiro");
  const recolored = composeMap(withColor(dressed, "camisa", red.id), 0);
  assert.ok(recolored.includes(red.cor), "a cor " + red.nome + " aparece");

  // cabelo claro: as linhas pretas em volta do cabelo viram um tom escuro da cor (as de dentro, uma sombra dela); com cabelo escuro, ficam pretas
  const hair = withPiece(BARE, "cabelo", "aventureiro");
  const light = COLORS.cabelo.find((color) => lightness(color.cor) >= 0.5)!;
  const dark = COLORS.cabelo.find((color) => lightness(color.cor) < 0.3 && color.id !== "leaf")!;
  for (const name of ["andar0", "andar1", "andar2", "bike2"]) {
    const frame = frameOf(name);
    const lines = mapLayer("cabelo", "aventureiro", frame)!.over.filter((dot) => dot.line);
    assert.ok(lines.length > 0, name + ": há contorno de cabelo");
    const withLight = composeMap(withColor(hair, "cabelo", light.id), frame);
    const withDark = composeMap(withColor(hair, "cabelo", dark.id), frame);
    for (const dot of lines) {
      assert.equal(withLight[dot.at], (dot.strand ? strandTone : darkTone)(light.cor), name + " claro em " + dot.at);
      assert.equal(withDark[dot.at], 0, name + " escuro em " + dot.at);
    }
  }

  // o sapato da Sabrina fica por cima do vestido; o vestido da Lorelei, por cima do sapato
  for (const [dress, shoesOver] of [["sabrina", true], ["lorelei", false]] as const) {
    const look = withPiece(withPiece(BARE, "roupa", dress), "sapato", "sapato");
    const frame = frameOf("andar0");
    const cell = composeMap(look, frame);
    const alone = composeMap(withPiece(BARE, "roupa", dress), frame);
    const shod = composeMap(withPiece(BARE, "sapato", "sapato"), frame);
    const shoes = new Map(mapLayer("sapato", "sapato", frame)!.over.map((dot) => [dot.at, dot.color]));
    const clothes = mapLayer("roupa", dress, frame)!.over.filter((dot) => shoes.has(dot.at) && shoes.get(dot.at) !== dot.color);
    assert.ok(clothes.length > 0, dress + ": a roupa e o sapato se cruzam");
    for (const dot of clothes) assert.equal(cell[dot.at], (shoesOver ? shod : alone)[dot.at], dress + " em " + dot.at);
  }

  // o chapéu fica por cima do cabelo em todos os quadros
  for (const [frame, info] of MAP_FRAMES.entries()) {
    const look = withPiece(withPiece(BARE, "cabelo", "erika"), "chapeu", "red");
    const cell = composeMap(look, frame);
    for (const dot of mapLayer("chapeu", "red", frame)!.over) assert.equal(cell[dot.at], dot.color, info.name + " em " + dot.at);
  }
});

test("mapa: o chapéu cobre a cabeça inteira, e nenhum cabelo passa por cima dele nem pelos lados da copa", () => {
  const redBare: RedLook = { ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
  const models = [
    { pieces: PIECES, render: (hair: string, hat: string, frame: number) => composeMap(withPiece(withPiece(BARE, "cabelo", hair), "chapeu", hat), frame), layer: mapLayer },
    { pieces: RED_PIECES, render: (hair: string, hat: string, frame: number) => redMapModel().composeMap(withRedPiece(withRedPiece(redBare, "cabelo", hair), "chapeu", hat), frame), layer: redMapModel().mapLayer },
  ];
  for (const { pieces, render, layer } of models)
    for (const hat of pieces.chapeu.slice(1))
      for (const [frame, info] of MAP_FRAMES.entries()) {
        // o chapéu da Leaf só tem o acerto do jogo com o cabelo dela; a corrida não é desenhada em lugar nenhum
        if (info.kind === "correr") continue;
        const dots = layer("chapeu", hat.id, frame)!.over;
        const top = Math.min(...dots.map((dot) => Math.floor(dot.at / 32)));
        const bald = render("careca", hat.id, frame);
        for (const hair of pieces.cabelo.slice(1)) {
          if (hair.id === "leaf" && hat.id === "leaf") continue;
          const cell = render(hair.id, hat.id, frame);
          const name = hat.id + " com o cabelo " + hair.id + " em " + info.name;
          for (const dot of dots) assert.equal(cell[dot.at], bald[dot.at], name + ": o cabelo cobre o chapéu em " + dot.at);
          // as 4 linhas de cima são a copa: ali o boneco é o mesmo com qualquer cabelo
          for (let at = 0; at < (top + 4) * 32; at++) assert.equal(cell[at], bald[at], name + ": sobra cabelo em " + at);
        }
      }
  // o Elegante é de palha em todos os lados: a copa e a aba não deixam ver a cabeça
  for (const frame of MAP_FRAMES.keys()) {
    const cells = COLORS.pele.map((pele) => composeMap(withColor(withPiece(BARE, "chapeu", "elegante"), "pele", pele.id), frame));
    const top = Math.floor(cells[0]!.findIndex((color) => color >= 0) / 32);
    for (let at = 0; at < (top + 8) * 32; at++) assert.equal(new Set(cells.map((cell) => cell[at])).size, 1, "a pele aparece no chapéu Elegante em " + frame + "/" + at);
  }
});

test("mapa: debaixo do chapéu, o cabelo curto aparece inteiro na nuca e atrás da orelha, na cor escolhida e sem pontos soltos", () => {
  const redBare: RedLook = { ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
  const pink = COLORS.cabelo.find((color) => color.id === "rosa")!.cor;
  const models = [
    { hairs: ["aventureiro", "jovem", "descolado", "curtinho", "artista"], pieces: PIECES, render: (hair: string, hat: string, frame: number) => composeMap(withColor(withPiece(withPiece(BARE, "cabelo", hair), "chapeu", hat), "cabelo", "rosa"), frame) },
    { hairs: ["lutador", "descolado", "maluco", "jacinto"], pieces: RED_PIECES, render: (hair: string, hat: string, frame: number) => redMapModel().composeMap({ ...withRedPiece(withRedPiece(redBare, "cabelo", hair), "chapeu", hat), cores: { ...redBare.cores, cabelo: "rosa" } }, frame) },
  ];
  for (const { hairs, pieces, render } of models)
    for (const hair of hairs)
      for (const hat of pieces.chapeu.slice(1))
        for (const [frame, { name, facing }] of MAP_FRAMES.entries()) {
          const cell = render(hair, hat.id, frame);
          const shown = [...cell.keys()].filter((at) => cell[at] === pink);
          const bald = render("careca", hat.id, frame);
          const where = hair + " com o chapéu " + hat.id + " em " + name;
          const hairy = [...cell.keys()].filter((at) => cell[at] !== bald[at]).length;
          assert.ok((facing === "down" || shown.length > 0) && hairy >= (facing === "up" ? 16 : facing === "left" ? 6 : 1), where + ": " + shown.length + " pixels da cor, " + hairy + " de cabelo");
          if (facing !== "down") for (const at of shown) assert.ok([at - 1, at + 1, at - 32, at + 32].some((next) => cell[next] !== bald[next]), where + ": ponto solto em " + at);
        }
});

test("mapa: sem sobras de outra roupa ou de outro boneco em nenhum quadro", () => {
  const red = redMapModel();
  const redBare: RedLook = { ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
  for (const [frame, { name, kind, facing }] of MAP_FRAMES.entries()) {
    // de lado, o chapéu da Leaf não tem o contorno preto do cabelo dela
    if (facing === "left") for (const layer of [mapLayer, red.mapLayer]) assert.ok(layer("chapeu", "leaf", frame)!.over.every((dot) => dot.color !== 0), "ponto preto no chapéu da Leaf em " + name);
    // a luva da Sabrina e o laço da Moça
    assert.ok(composeMap(withPiece(BARE, "roupa", "sabrina"), frame).includes(0xf8f8f8), "a luva da Sabrina em " + name);
    if (facing !== "down") assert.ok(composeMap(withPiece(BARE, "cabelo", "moca"), frame).includes(0x40a8d0), "o laço da Moça em " + name);
    // o sapato do Red não traz a barra do jeans nem o fundo da mochila
    const shod = red.composeMap(withRedPiece(redBare, "sapato", "red"), frame);
    const barefoot = red.composeMap(redBare, frame);
    assert.ok(!shod.includes(0x73a4c5), "jeans no sapato em " + name);
    if (name === "surf2") for (let at = 0; at < shod.length; at++) if (shod[at] === 0 && barefoot[at] !== 0) assert.ok([at - 1, at + 1].some((next) => shod[next]! > 0), "risco solto em " + name + "/" + at);
    // o guidão é o do jogo com qualquer roupa
    if (kind === "bike" && facing === "down")
      for (const piece of RED_PIECES.roupa) for (let x = 14; x <= 17; x++) assert.ok([0xb5b5d6, 0xb4b4d5].includes(red.composeMap(withRedPiece(redBare, "roupa", piece.id), frame)[24 * 32 + x]!), "o guidão com a roupa " + piece.id + " em " + name);
  }
  // debaixo do boné, a nuca do Red tem mais da cor do cabelo que da sombra
  for (const hat of RED_PIECES.chapeu.slice(1)) {
    const cell = red.composeMap(withRedPiece(withRedPiece(redBare, "cabelo", "red"), "chapeu", hat.id), frameOf("andar1"));
    const count = (color: number) => cell.filter((value) => value === color).length;
    assert.ok(count(0x6a4a4a) > count(0x3a2e2e), "a nuca com o chapéu " + hat.id);
  }
});

test("mapa da Leaf: a tira com o código no nome do arquivo", () => {
  const look = withColor(withPiece(withPiece(DEFAULT_LOOK, "roupa", "misty"), "cabelo", "erika"), "cabelo", COLORS.cabelo[3]!.id);
  const code = encodeLook(look);
  for (const file of Object.keys(MAP_GRAPHICS)) {
    const strip = dressedMapSheet(file + "@" + code)!;
    assert.ok(strip, file);
    assert.deepEqual(strip, leafMapStrip(file, look));
    assert.notDeepEqual(strip.data, leafMapStrip(file, DEFAULT_LOOK)!.data);
  }
  assert.equal(dressedMapSheet("assets/overworld/objects/green_normal.png@???"), undefined);
  assert.equal(dressedMapSheet("assets/overworld/objects/red_normal.png@" + code), undefined);
  assert.equal(dressedMapSheet("assets/overworld/objects/green_normal.png"), undefined);
  assert.ok(colorOf("cabelo", look.cores.cabelo));
});

test("mapa do Red: no passo, a mão levantada aparece inteira do lado da cabeça em todas as roupas", () => {
  const skin = new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594, 0x7b4141]);
  for (const { id } of RED_PIECES.roupa.slice(1)) {
    if (id === "red" || id === "banho") continue;
    for (const name of ["andar3", "andar4"]) {
      const frame = frameOf(name);
      const bare = redMapModel().composeMap({ ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada" }, frame);
      const cell = redMapModel().composeMap({ ...DEFAULT_RED_LOOK, roupa: id, cabelo: "careca", chapeu: "nada" }, frame);
      // acima do ombro (a linha 23), fora da cabeça
      const hand = [...cell.keys()].filter((at) => at >= 20 * 32 && at < 23 * 32 && bare[at]! < 0 && (skin.has(cell[at]!) || id === "rocket" || id === "giovanni"));
      assert.ok(hand.some((at) => cell[at]! > 0), id + " " + name + ": a mão começa acima do ombro");
      assert.ok(hand.every((at) => at % 32 < 10 || at % 32 > 21), id + " " + name + ": só do lado da cabeça");
    }
  }
});

test("mapa do Red: o cabelo Raspado desce até a testa e a costeleta, e não é só uma tampa no alto da cabeça", () => {
  for (const [frame, { facing, name }] of MAP_FRAMES.entries()) {
    const bald = redMapModel().composeMap({ ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada" }, frame);
    const shaved = redMapModel().composeMap({ ...DEFAULT_RED_LOOK, roupa: "nada", cabelo: "raspado", chapeu: "nada" }, frame);
    const top = Math.floor(bald.findIndex((color) => color >= 0) / 32);
    const eyes = [...bald.keys()].filter((at) => bald[at] === 0 && at % 32 > 12 && at % 32 < 19 && at >= (top + 7) * 32 && at < (top + 10) * 32);
    const rows = [...shaved.keys()].filter((at) => shaved[at] !== bald[at]).map((at) => Math.floor(at / 32) - top);
    assert.equal(Math.min(...rows), 0, name);
    assert.equal(Math.max(...rows), facing === "down" ? 7 : facing === "up" ? 9 : 8, name);
    for (const at of eyes) assert.equal(shaved[at], facing === "up" ? shaved[at] : 0, name + ": o olho fica");
  }
});
