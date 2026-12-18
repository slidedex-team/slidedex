import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { blit, createImage, encodePng, fillRect, flipHorizontal, type RgbaImage } from "../../src/modules/battle-render/image.js";
import { DEFAULT_LOOK, encodeLook, PIECE_PARTS, PIECES, withPiece, type LeafLook, type PiecePart } from "../../src/modules/look/catalog.js";
import { composeMap, frontCell, MAP_FRAMES, type MapCell } from "../../src/modules/look/overworld.js";
import { ADJUSTS, cellImage, composeLook, pieceCell, sheetCell, type Cell } from "../../src/modules/look/render.js";

/**
 * Folhas de conferência do visual da Leaf (npx tsx tools/look/conferencia.ts [pasta]):
 * - folha-x-render.png: cada sprite da folha da foto (recorte) ao lado do que o código monta, e a diferença (vermelho
 *   onde muda; nos chapéus com ajuste declarado em ADJUSTS a diferença é o ajuste);
 * - combinacoes.png: combinações novas (peças misturadas e cores trocadas), uma por quadro, na ordem de COMBOS;
 * - mapa-x-folha.png: cada boneco da folha do mapa do amigo (de frente) ao lado do que o código monta, e a diferença;
 * - mapa-roupa.png, mapa-cabelo.png, mapa-chapeu.png, mapa-sapato.png: cada peça vestida na Leaf padrão, nas quatro
 *   direções (de frente, de costas, esquerda e direita), com os três quadros da caminhada, a Bicycle e o surf;
 * - mapa-combinacoes.png: as combinações de COMBOS no mapa, do mesmo jeito.
 */
const out = process.argv[2] ?? "storage/look";
mkdirSync(out, { recursive: true });

const BARE: LeafLook = { ...DEFAULT_LOOK, roupa: "nada", cabelo: "careca", chapeu: "nada", sapato: "descalco" };
const BACK: [number, number, number] = [0xe7, 0xff, 0xdf];
const GAP: [number, number, number] = [0xc8, 0xe0, 0xc0];

function diff(a: Cell | MapCell, b: Cell | MapCell, size: number): { image: RgbaImage; count: number } {
  const image = createImage(size, size);
  let count = 0;
  for (let at = 0; at < size * size; at++) {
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
  const { image, count } = diff(sprite.crop, rendered, 64);
  const [part, id] = sprite.name.split(" ") as [PiecePart, string];
  const adjusted = ADJUSTS[part]?.[id];
  if (!count) identical++;
  blit(sheet, cellImage(sprite.crop), x, y);
  blit(sheet, cellImage(rendered), x + 64, y);
  blit(sheet, image, x + 128, y);
  report.push(sprite.name.padEnd(24) + encodeLook(sprite.look) + "  " + count + " pixels diferentes" + (adjusted ? " (ajuste declarado: " + JSON.stringify(adjusted) + ")" : ""));
});
report.push("", identical + " de " + sprites.length + " sprites idênticos à folha sem ajuste; os outros são os ajustes declarados (o teste confere a folha com eles)");
writeFileSync(path.join(out, "folha-x-render.png"), await encodePng(sheet, 3));
writeFileSync(path.join(out, "folha-x-render.txt"), report.join("\n") + "\n");

const look = (pieces: Partial<Record<PiecePart, string>>, colors: Partial<LeafLook["cores"]> = {}): LeafLook => {
  let result = BARE;
  for (const [part, id] of Object.entries(pieces)) result = withPiece(result, part as PiecePart, id);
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
  ["Descolado + cabelo Descolado, pele marrom", look({ roupa: "descolado", cabelo: "descolado", sapato: "tenis" }, { pele: "marrom", sapato: "leaf" })],
  ["Lorelei + cabelo Agatha + chapéu Leaf", look({ roupa: "lorelei", cabelo: "agatha", chapeu: "leaf", sapato: "leaf" })],
  ["Artista + cabelo Artista + chapéu Red, olhos castanhos", look({ roupa: "artista", cabelo: "artista", chapeu: "red", sapato: "tenis" }, { olhos: "castanhos", camisa: "amarelo" })],
  ["Esportivo + cabelo Curtinho, pele bronzeada", look({ roupa: "esportivo", cabelo: "curtinho", sapato: "tenis" }, { pele: "bronzeada", camisa: "aventureiro" })],
  ["Vestido + cabelo Jovem + chapéu Leaf, vestido rosa", look({ roupa: "vestido", cabelo: "jovem", chapeu: "leaf", sapato: "leaf" }, { camisa: "rosa", sapato: "rosa" })],
  ["Leaf, cabelo branco (contorno escuro no cabelo claro)", { ...DEFAULT_LOOK, cores: { ...DEFAULT_LOOK.cores, cabelo: "branco" } }],
  ["Sabrina + sapato azul (sapato por cima do vestido)", look({ roupa: "sabrina", cabelo: "sabrina", sapato: "sapato" }, { sapato: "azul" })],
];
const per = 5;
const combos = createImage(per * 72, Math.ceil(COMBOS.length / per) * 72);
fillRect(combos, 0, 0, combos.width, combos.height, BACK);
COMBOS.forEach(([, entry], index) => blit(combos, cellImage(composeLook(entry)), (index % per) * 72 + 4, Math.floor(index / per) * 72 + 4));
writeFileSync(path.join(out, "combinacoes.png"), await encodePng(combos, 4));
writeFileSync(path.join(out, "combinacoes.txt"), COMBOS.map(([name, entry], index) => index + 1 + ". " + name + " (" + encodeLook(entry) + ")").join("\n") + "\n");

// ---------- o boneco do mapa ----------
function mapImage(cell: MapCell): RgbaImage {
  const image = createImage(32, 32);
  cell.forEach((color, at) => {
    if (color >= 0) image.data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], at * 4);
  });
  return image;
}

const mapSprites: { name: string; crop: MapCell; look: LeafLook }[] = [];
const FRONT_ROWS: Record<PiecePart, number> = { roupa: 0, cabelo: 1, chapeu: 2, sapato: 3 };
for (const row of [0, 1, 2, 3]) mapSprites.push({ name: "og (linha " + row + ")", crop: frontCell(row, 0), look: DEFAULT_LOOK });
for (const part of PIECE_PARTS) PIECES[part].forEach((piece, index) => mapSprites.push({ name: part + " " + piece.id, crop: frontCell(FRONT_ROWS[part], index + 1), look: withPiece(BARE, part, piece.id) }));
const mapSheet = createImage(6 * (3 * 32 + 8), Math.ceil(mapSprites.length / 6) * 36);
fillRect(mapSheet, 0, 0, mapSheet.width, mapSheet.height, BACK);
const mapReport: string[] = [];
let mapIdentical = 0;
mapSprites.forEach((sprite, index) => {
  const x = (index % 6) * (3 * 32 + 8);
  const y = Math.floor(index / 6) * 36;
  const rendered = composeMap(sprite.look, 0);
  const { image, count } = diff(sprite.crop, rendered, 32);
  if (!count) mapIdentical++;
  blit(mapSheet, mapImage(sprite.crop), x, y);
  blit(mapSheet, mapImage(rendered), x + 32, y);
  blit(mapSheet, image, x + 64, y);
  mapReport.push(sprite.name.padEnd(24) + encodeLook(sprite.look) + "  " + count + " pixels diferentes");
});
mapReport.push("", mapIdentical + " de " + mapSprites.length + " bonecos idênticos");
writeFileSync(path.join(out, "mapa-x-folha.png"), await encodePng(mapSheet, 4));
writeFileSync(path.join(out, "mapa-x-folha.txt"), mapReport.join("\n") + "\n");

/** As colunas: de frente, de costas, esquerda e direita (a esquerda espelhada), cada uma com parado, os dois passos, Bicycle e surf. */
const frame = (name: string) => MAP_FRAMES.findIndex((entry) => entry.name === name);
const DIRECTIONS: { label: string; frames: string[]; flip?: boolean }[] = [
  { label: "frente", frames: ["andar0", "andar3", "andar4", "bike0", "surf0"] },
  { label: "costas", frames: ["andar1", "andar5", "andar6", "bike1", "surf1"] },
  { label: "esquerda", frames: ["andar2", "andar7", "andar8", "bike2", "surf2"] },
  { label: "direita", frames: ["andar2", "andar7", "andar8", "bike2", "surf2"], flip: true },
];
async function directions(looks: [string, LeafLook][], file: string): Promise<void> {
  const columns = DIRECTIONS.reduce((sum, direction) => sum + direction.frames.length, 0);
  const image = createImage(columns * 34 + DIRECTIONS.length * 6, looks.length * 34);
  fillRect(image, 0, 0, image.width, image.height, BACK);
  looks.forEach(([, entry], row) => {
    let x = 0;
    for (const direction of DIRECTIONS) {
      for (const name of direction.frames) {
        const picture = mapImage(composeMap(entry, frame(name)));
        blit(image, direction.flip ? flipHorizontal(picture) : picture, x + 1, row * 34 + 1);
        x += 34;
      }
      fillRect(image, x, 0, 6, image.height, GAP);
      x += 6;
    }
  });
  writeFileSync(path.join(out, file + ".png"), await encodePng(image, 4));
  writeFileSync(
    path.join(out, file + ".txt"),
    "Colunas: " + DIRECTIONS.map((direction) => direction.label + " (" + direction.frames.join(", ") + ")").join(" | ") + "\n\n" + looks.map(([name, entry], index) => index + 1 + ". " + name + " (" + encodeLook(entry) + ")").join("\n") + "\n",
  );
}
for (const part of PIECE_PARTS) await directions(PIECES[part].map((piece) => [part + " " + piece.id + " (" + piece.nome + ")", withPiece(DEFAULT_LOOK, part, piece.id)]), "mapa-" + part);
await directions(COMBOS, "mapa-combinacoes");

console.log(report.at(-1));
console.log(mapReport.at(-1));
