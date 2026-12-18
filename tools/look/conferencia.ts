import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { blit, createImage, encodePng, fillRect, type RgbaImage } from "../../src/modules/battle-render/image.js";
import { DEFAULT_LOOK, encodeLook, PIECE_PARTS, PIECES, withPiece, type LeafLook } from "../../src/modules/look/catalog.js";
import { cellImage, composeLook, pieceCell, sheetCell, type Cell } from "../../src/modules/look/render.js";

/**
 * Folhas de conferência do visual da Leaf (npx tsx tools/look/conferencia.ts [pasta]):
 * - folha-x-render.png: cada sprite da folha (recorte) ao lado do que o código monta, e a diferença (vermelho onde muda);
 * - combinacoes.png: combinações novas (peças misturadas e cores trocadas), uma por quadro, na ordem de COMBOS.
 */
const out = process.argv[2] ?? "storage/look";
mkdirSync(out, { recursive: true });

const BARE: LeafLook = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const BACK: [number, number, number] = [0xe7, 0xff, 0xdf];

function diff(a: Cell, b: Cell): { image: RgbaImage; count: number } {
  const image = createImage(64, 64);
  let count = 0;
  for (let at = 0; at < 64 * 64; at++) {
    const same = a[at] === b[at];
    if (!same) count++;
    image.data.set(same ? (a[at]! >= 0 ? [200, 200, 200, 255] : [0, 0, 0, 0]) : [255, 0, 0, 255], at * 4);
  }
  return { image, count };
}

const sprites: { name: string; crop: Cell; look: LeafLook }[] = [];
for (const row of [0, 1, 2, 3]) sprites.push({ name: "og (linha " + row + ")", crop: sheetCell(row, 0), look: DEFAULT_LOOK });
for (const part of PIECE_PARTS) for (const piece of PIECES[part]) sprites.push({ name: part + " " + piece.id, crop: pieceCell(part, piece.id), look: withPiece(BARE, part, piece.id) });

const cols = 4;
const sheet = createImage(cols * 3 * 64 + cols * 8, Math.ceil(sprites.length / cols) * 68);
fillRect(sheet, 0, 0, sheet.width, sheet.height, BACK);
const report: string[] = [];
let identical = 0;
sprites.forEach((sprite, index) => {
  const x = (index % cols) * (3 * 64 + 8);
  const y = Math.floor(index / cols) * 68;
  const rendered = composeLook(sprite.look);
  const { image, count } = diff(sprite.crop, rendered);
  if (!count) identical++;
  blit(sheet, cellImage(sprite.crop), x, y);
  blit(sheet, cellImage(rendered), x + 64, y);
  blit(sheet, image, x + 128, y);
  report.push(sprite.name.padEnd(24) + encodeLook(sprite.look) + "  " + count + " pixels diferentes");
});
report.push("", identical + " de " + sprites.length + " sprites idênticos");
writeFileSync(path.join(out, "folha-x-render.png"), await encodePng(sheet, 3));
writeFileSync(path.join(out, "folha-x-render.txt"), report.join("\n") + "\n");

const look = (pieces: Partial<Record<(typeof PIECE_PARTS)[number], string>>, colors: Partial<LeafLook["cores"]> = {}): LeafLook => {
  let result = BARE;
  for (const [part, id] of Object.entries(pieces)) result = withPiece(result, part as (typeof PIECE_PARTS)[number], id);
  return { ...result, cores: { ...result.cores, ...colors } };
};
const COMBOS: [string, LeafLook][] = [
  ["Leaf padrão", DEFAULT_LOOK],
  ["Leaf, pele negra", { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, pele: "negra" } }],
  ["Leaf, blusa verde (bolsa acompanha)", { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, camisa: "aventureiro" } }],
  ["Leaf, blusa roxa e saia preta", { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, camisa: "roxo", calca: "preto" } }],
  ["Leaf, cabelo loiro e olhos verdes", { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, cabelo: "curtinho", olhos: "verdes" } }],
  ["roupa Misty + cabelo Erika + chapéu Red", look({ roupa: "misty", cabelo: "erika", chapeu: "red", sapato: "tenis" })],
  ["o mesmo, pele morena e cabelo rosa", look({ roupa: "misty", cabelo: "erika", chapeu: "red", sapato: "tenis" }, { pele: "morena", cabelo: "rosa" })],
  ["roupa Casual vermelha (desenho acompanha)", look({ roupa: "casual", cabelo: "leaf", sapato: "leaf" }, { camisa: "descolado" })],
  ["roupa Aventureiro rosa (gravata acompanha)", look({ roupa: "aventureiro", cabelo: "aventureiro", chapeu: "aventureiro", sapato: "tenis" }, { camisa: "rosa" })],
  ["Agatha + cabelo Leaf (cabelo atrás da roupa)", look({ roupa: "agatha", cabelo: "leaf", sapato: "sapato" })],
  ["Erika + cabelo Lorelei, pele retinta", look({ roupa: "erika", cabelo: "lorelei", sapato: "leaf" }, { pele: "retinta" })],
  ["Sabrina + cabelo Misty + chapéu Maníaco", look({ roupa: "sabrina", cabelo: "misty", chapeu: "maniaco", sapato: "sapato" })],
  ["Elegante + cabelo Elegante + chapéu Elegante", look({ roupa: "elegante", cabelo: "elegante", chapeu: "elegante", sapato: "sapato" }, { calca: "preto" })],
  ["Banho + cabelo Psíquico, pele parda", look({ roupa: "banho", cabelo: "psiquico" }, { pele: "parda", camisa: "turquesa", calca: "amarelo" })],
  ["Empregada + cabelo Moça + chapéu Jovem", look({ roupa: "empregada", cabelo: "moca", chapeu: "jovem", sapato: "leaf" }, { sapato: "preto" })],
  ["Descolado + cabelo Descolado, pele marrom", look({ roupa: "descolado", cabelo: "descolado", sapato: "tenis" }, { pele: "marrom", sapato: "vermelho" })],
  ["Lorelei + cabelo Agatha + chapéu Leaf", look({ roupa: "lorelei", cabelo: "agatha", chapeu: "leaf", sapato: "leaf" })],
  ["Artista + cabelo Artista + chapéu Red, olhos castanhos", look({ roupa: "artista", cabelo: "artista", chapeu: "red", sapato: "tenis" }, { olhos: "castanhos", camisa: "amarelo" })],
  ["Esportivo + cabelo Curtinho, pele bronzeada", look({ roupa: "esportivo", cabelo: "curtinho", sapato: "tenis" }, { pele: "bronzeada", camisa: "aventureiro" })],
  ["Vestido + cabelo Jovem + chapéu Leaf, vestido rosa", look({ roupa: "vestido", cabelo: "jovem", chapeu: "leaf", sapato: "leaf" }, { camisa: "rosa", sapato: "rosa" })],
];
const valid = COMBOS;
const per = 5;
const combos = createImage(per * 72, Math.ceil(valid.length / per) * 72);
fillRect(combos, 0, 0, combos.width, combos.height, BACK);
valid.forEach(([, entry], index) => blit(combos, cellImage(composeLook(entry)), (index % per) * 72 + 4, Math.floor(index / per) * 72 + 4));
writeFileSync(path.join(out, "combinacoes.png"), await encodePng(combos, 4));
writeFileSync(path.join(out, "combinacoes.txt"), valid.map(([name, entry], index) => index + 1 + ". " + name + " (" + encodeLook(entry) + ")").join("\n") + "\n");
console.log(report.at(-1));
