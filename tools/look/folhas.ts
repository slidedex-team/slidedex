/**
 * As folhas do guarda-roupa para editar à mão, no estilo das do amigo (data/look/*-folha.png): cada peça sozinha no
 * boneco de roupa de baixo, careca e descalço, na resolução original (1 pixel é 1 pixel), separada por categoria.
 *
 * - <boneco>-detalhado.png: a foto de frente, um quadro de 64×64 por peça.
 * - <boneco>-mapa.png: o boneco do mapa, uma linha por peça e os 30 quadros de 32×32 (andar, correr, Bicycle e surf).
 *
 * As roupas aparecem inteiras e também só com a parte de cima e só com a de baixo (a camisa e a calça têm cor separada).
 *
 * Uso: npx tsx tools/look/folhas.ts <pasta>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadDefaultBattleAssets } from "../../src/modules/battle-render/scene.js";
import { drawText, encodeText, measureText } from "../../src/modules/battle-render/font.js";
import { createImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../../src/modules/battle-render/image.js";
import { DEFAULT_LOOK, DEFAULT_RED_LOOK, PIECES, RED_PIECES, withPiece, withRedPiece, type DressLook, type LeafLook, type LookPiece, type PiecePart, type RedLook } from "../../src/modules/look/catalog.js";
import { composeMap, MAP_FRAMES, mapCell, mapLayer, sheetFrame } from "../../src/modules/look/overworld.js";
import { RED_MAP_FILE, redMapModel, redModel, redPhoto } from "../../src/modules/look/red.js";
import { leafPhoto, pieceLayer, sheetCell } from "../../src/modules/look/render.js";

const [out] = process.argv.slice(2);
if (!out) throw new Error("Uso: npx tsx tools/look/folhas.ts <pasta>");
mkdirSync(out, { recursive: true });

type Pixels = ArrayLike<number>;
type Group = "camisa" | "calca";
interface Doll {
  id: string;
  pieces: Record<PiecePart, LookPiece[]>;
  base: DressLook;
  wear(look: DressLook, part: PiecePart, id: string): DressLook;
  photo(look: DressLook): Pixels;
  map(look: DressLook, frame: number): Pixels;
  gamePhoto(): Pixels;
  gameMap(frame: number): Pixels;
  photoDots(id: string): { at: number; group: unknown }[];
  mapDots(id: string, frame: number): { at: number; group: unknown }[];
  extra?: { nome: string; photo: () => Pixels };
}

const flat = ({ data }: RgbaImage): Int32Array => Int32Array.from({ length: data.length / 4 }, (_, at) => (data[at * 4 + 3] ? (data[at * 4]! << 16) | (data[at * 4 + 1]! << 8) | data[at * 4 + 2]! : -1));
const naked = <T extends DressLook>(look: T): T => ({ ...look, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" });
const both = (layer: { under: { at: number; group: unknown }[]; over: { at: number; group: unknown }[] } | undefined) => (layer ? [...layer.under, ...layer.over] : []);

const DOLLS: Doll[] = [
  {
    id: "leaf",
    pieces: PIECES,
    base: naked(DEFAULT_LOOK),
    wear: (look, part, id) => withPiece(look as LeafLook, part, id),
    photo: (look) => flat(leafPhoto(look as LeafLook)),
    map: (look, frame) => composeMap(look as LeafLook, frame),
    gamePhoto: () => sheetCell(0, 0),
    gameMap: (frame) => mapCell(0, frame),
    photoDots: (id) => both(pieceLayer("roupa", id)),
    mapDots: (id, frame) => both(mapLayer("roupa", id, frame)),
  },
  {
    id: "red",
    pieces: RED_PIECES,
    base: naked(DEFAULT_RED_LOOK),
    wear: (look, part, id) => withRedPiece(look as RedLook, part, id),
    photo: (look) => flat(redPhoto(look as RedLook)),
    map: (look, frame) => redMapModel().composeMap(look as RedLook, frame),
    gamePhoto: () => flat(redPhoto(DEFAULT_RED_LOOK)),
    gameMap: (frame) => sheetFrame(RED_MAP_FILE, 0, frame),
    photoDots: (id) => both(redModel().pieceLayer("roupa", id)),
    mapDots: (id, frame) => both(redMapModel().mapLayer("roupa", id, frame)),
    extra: { nome: "Com calça", photo: () => redModel().composeLook({ ...naked(DEFAULT_RED_LOOK), sapato: "red" }) },
  },
];

/** Só a parte de cima ou só a de baixo de uma roupa: o que não tem parte (o contorno, o cinto) fica com a mais perto. */
function half(dressed: Pixels, base: Pixels, dots: { at: number; group: unknown }[], want: Group, size: number): Int32Array {
  const groups = new Map<number, Group>();
  for (const { at, group } of dots) if ((group === "camisa" || group === "calca") && dressed[at] !== base[at]) groups.set(at, group);
  const changed = Array.from({ length: base.length }, (_, at) => at).filter((at) => dressed[at] !== base[at]);
  const known = [...groups];
  const cell = Int32Array.from(base);
  for (const at of changed) {
    let group = groups.get(at);
    if (!group) {
      const far = ([other]: [number, Group]) => Math.hypot((other % size) - (at % size), Math.floor(other / size) - Math.floor(at / size));
      group = known.reduce<[number, Group] | undefined>((best, entry) => (!best || far(entry) < far(best) ? entry : best), undefined)?.[1] ?? "camisa";
    }
    if (group === want) cell[at] = dressed[at]!;
  }
  return cell;
}

const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
const BACKGROUND: Rgb = [0xe7, 0xff, 0xdf];
const INK = { fg: [0x40, 0x40, 0x48] as Rgb, shadow: [0xb8, 0xd0, 0xb0] as Rgb, bg: null };
const GRAY: Rgb = [0x90, 0xa0, 0x88];

function write(target: RgbaImage, value: string, x: number, y: number, font = "small", center = 0) {
  const tokens = encodeText(value, fonts.charmap);
  drawText(target, tokens, { fonts: fonts.faces, font, x: center ? x + Math.max(0, Math.floor((center - measureText(tokens, fonts.faces, font)) / 2)) : x, y, colors: INK });
}
function paste(target: RgbaImage, cell: Pixels, size: number, x0: number, y0: number) {
  for (let at = 0; at < cell.length; at++) {
    const color = cell[at]!;
    if (color >= 0) target.data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], ((y0 + Math.floor(at / size)) * target.width + x0 + (at % size)) * 4);
  }
}

interface Entry {
  nome: string;
  photo?: () => Pixels;
  map?: (frame: number) => Pixels;
}

for (const doll of DOLLS) {
  const wearing = (part: PiecePart, piece: LookPiece): Entry => {
    const look = doll.wear(doll.base, part, piece.id);
    return { nome: piece.nome, photo: () => doll.photo(look), map: (frame) => doll.map(look, frame) };
  };
  const rest = (part: PiecePart) => doll.pieces[part].slice(1);
  const halves = (want: Group): Entry[] =>
    rest("roupa")
      .filter((piece) => doll.photoDots(piece.id).some((dot) => dot.group === want) && (want === "calca" || doll.photoDots(piece.id).some((dot) => dot.group === "calca")))
      .map((piece) => {
        const look = doll.wear(doll.base, "roupa", piece.id);
        return {
          nome: piece.nome,
          photo: () => half(doll.photo(look), doll.photo(doll.base), doll.photoDots(piece.id), want, 64),
          map: (frame) => half(doll.map(look, frame), doll.map(doll.base, frame), doll.mapDots(piece.id, frame), want, 32),
        };
      });
  const sections: { nome: string; entries: Entry[] }[] = [
    { nome: "ROUPAS INTEIRAS", entries: rest("roupa").map((piece) => wearing("roupa", piece)) },
    { nome: "SÓ A PARTE DE CIMA", entries: halves("camisa") },
    { nome: "SÓ A CALÇA, A SAIA OU O SHORT", entries: halves("calca") },
    { nome: "CABELOS", entries: rest("cabelo").map((piece) => wearing("cabelo", piece)) },
    { nome: "CHAPÉUS", entries: rest("chapeu").map((piece) => wearing("chapeu", piece)) },
    { nome: "SAPATOS", entries: [...rest("sapato").map((piece) => wearing("sapato", piece)), ...(doll.extra ? [doll.extra] : [])] },
  ];
  const base: Entry = { nome: "Base", photo: () => doll.photo(doll.base), map: (frame) => doll.map(doll.base, frame) };

  // a foto: o desenho do jogo, a linha, a base e uma peça em cada quadro de 64×64
  const LEFT = 8;
  const FIRST = LEFT + 64 + 16;
  const ROW = 14 + 64 + 14 + 8;
  const photo = createImage(FIRST + 64 * (1 + Math.max(...sections.map(({ entries }) => entries.length))) + 8, 8 + ROW * sections.length);
  fillRect(photo, 0, 0, photo.width, photo.height, BACKGROUND);
  sections.forEach(({ nome, entries }, row) => {
    const top = 8 + ROW * row;
    write(photo, nome, LEFT, top, "normal");
    const y = top + 14;
    paste(photo, doll.gamePhoto(), 64, LEFT, y);
    write(photo, "OG", LEFT, y + 65, "small", 64);
    fillRect(photo, LEFT + 64 + 7, y + 4, 1, 60, GRAY);
    [base, ...entries].forEach((entry, column) => {
      paste(photo, entry.photo!(), 64, FIRST + 64 * column, y);
      write(photo, entry.nome, FIRST + 64 * column, y + 65, "small", 64);
    });
  });
  writeFileSync(path.join(out, doll.id + "-detalhado.png"), await encodePng(photo));

  // o mapa: uma linha por peça, com o desenho do jogo e a base no começo de cada categoria
  const NAME = 88;
  const HEAD = 34;
  const rows = sections.map(({ nome, entries }) => ({ nome, entries: [{ nome: "OG", map: doll.gameMap } as Entry, base, ...entries.filter((entry) => entry.map)] }));
  const map = createImage(NAME + 32 * MAP_FRAMES.length + 8, rows.reduce((sum, { entries }) => sum + HEAD + 32 * entries.length + 8, 0));
  fillRect(map, 0, 0, map.width, map.height, BACKGROUND);
  const KINDS = { andar: "ANDAR", correr: "CORRER", bike: "BICYCLE", surf: "SURF" };
  let y = 0;
  for (const { nome, entries } of rows) {
    write(map, nome, LEFT, y + 6, "normal");
    MAP_FRAMES.forEach((frame, column) => {
      if (frame.index === 0) write(map, KINDS[frame.kind], NAME + 32 * column + 4, y + 20);
      if (frame.index === 0) fillRect(map, NAME + 32 * column - 1, y + 20, 1, HEAD - 20 + 32 * entries.length, GRAY);
    });
    y += HEAD;
    for (const entry of entries) {
      write(map, entry.nome, LEFT, y + 12);
      MAP_FRAMES.forEach((_, column) => paste(map, entry.map!(column), 32, NAME + 32 * column, y));
      y += 32;
    }
    y += 8;
  }
  writeFileSync(path.join(out, doll.id + "-mapa.png"), await encodePng(map));
  console.log(doll.id, sections.map(({ nome, entries }) => nome + " " + entries.length).join(", "), photo.width + "x" + photo.height, map.width + "x" + map.height);
}
process.exit(0);
