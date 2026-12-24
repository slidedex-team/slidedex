/**
 * Gera data/look/red-mapa.png: o boneco do mapa do Red com cada peça, em todos os quadros (o mesmo formato da folha
 * da Leaf, data/look/leaf-mapa.png: uma coluna de 32×32 por quadro de MAP_FRAMES e uma linha por peça, depois do Red
 * do jogo e da base). É um primeiro rascunho para o amigo do dono melhorar à mão: rodar de novo sobrescreve a folha.
 *
 * - A base é a da Leaf (a cabeça careca do Old Man) com o corpo de menino: a parte de cima do maiô vira pele e a de
 *   baixo vira cueca.
 * - A roupa do Red é o corpo do Red do jogo (do pescoço até antes dos pés); as outras roupas são essa mesma roupa nas
 *   cores de cada peça (a jaqueta na cor da camisa, a calça na cor da calça). O Banho é a cueca em azul.
 * - Os cabelos vêm da cabeça de um boneco do jogo com cabelo parecido, na cor do cabelo da peça; os chapéus são os da
 *   folha da Leaf (a cabeça da base é a mesma); o sapato do Red vem dos pés do Red do jogo.
 *
 * As roupas (menos a do Red e o Banho) são desenhadas depois por roupas-mapa.ts, que precisa rodar em seguida.
 *
 * Uso: npx tsx tools/look/red-mapa.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import UPNG from "upng-js";
import { createImage, encodePng } from "../../src/modules/battle-render/image.js";
import { paths } from "../../src/shared/paths.js";
import { RED_COLORS, RED_PIECES, type PiecePart } from "../../src/modules/look/catalog.js";
import { fromHsl, hslOf, lightness, relate } from "../../src/modules/look/color.js";
import { MAP_FRAMES, MAP_ROWS, mapCell, type MapCell } from "../../src/modules/look/overworld.js";

const SIZE = 32;
const PIXELS = SIZE * SIZE;
const OUT = "data/look/red-mapa.png";

function load(file: string) {
  const buffer = readFileSync(paths.resolve(file));
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
}
const images = new Map<string, ReturnType<typeof load>>();
const image = (file: string) => {
  let found = images.get(file);
  if (!found) images.set(file, (found = load(file)));
  return found;
};
/** O quadro n (de largura width) de um arquivo do jogo, num quadro de 32×32 (os de 16 px no meio, a partir de x = 8). */
function gameFrame(file: string, index: number, width: 16 | 32): MapCell {
  const { width: total, data } = image(file);
  const cell = new Int32Array(PIXELS).fill(-1);
  const dx = width === 16 ? 8 : 0;
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * total + index * width + x) * 4;
      if (data[i + 3]) cell[y * SIZE + x + dx] = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
    }
  return cell;
}
const npcFile = (name: string) => "assets/overworld/objects/" + name + ".png";

const SURF_ORDER = ["surf0", "surf1", "surf2", "correr0", "correr3", "correr4", "correr1", "correr5", "correr6", "correr2", "correr7", "correr8", "andar3", "andar4"];
/** O Red do jogo em cada quadro (a corrida de verdade; nas peças, a corrida usa os passos da caminhada, como na Leaf). */
function redGame(frame: number, running = true): MapCell {
  const { kind, index } = MAP_FRAMES[frame]!;
  if (kind === "andar" || (kind === "correr" && !running)) return gameFrame(npcFile("red_normal"), index, 16);
  if (kind === "bike") return gameFrame(npcFile("red_bike"), index, 32);
  if (kind === "surf") return gameFrame(npcFile("red_surf"), index, 16);
  return gameFrame(npcFile("red_surf"), SURF_ORDER.indexOf("correr" + index), 16);
}

const LEAF_BASE = 1;
const leafRow = (part: PiecePart, id: string) => 2 + MAP_ROWS.findIndex((row) => row.part === part && row.id === id);

const SWIMSUIT_TOP: Record<number, number> = { 0x413962: 0xde9473, 0xa48bee: 0xf6bd94, 0xffffff: 0xffd5b4, 0xb5b5d6: 0xf6bd94 };
/** A cueca: a cor mais escura dela marca a cintura em cada quadro (como a calcinha na base da Leaf). */
export const BRIEFS: Record<number, number> = { 0x6a52bd: 0xc8c8dc, 0xffffff: 0xf6f6ff, 0x413962: 0x6a6a7b };

const rowsOf = (cell: MapCell) => {
  let top = SIZE;
  let bottom = -1;
  cell.forEach((color, at) => {
    if (color < 0) return;
    top = Math.min(top, Math.floor(at / SIZE));
    bottom = Math.max(bottom, Math.floor(at / SIZE));
  });
  return { top, bottom };
};
/** O pescoço (a primeira linha do corpo, a da alça do maiô da Leaf) e a cintura (a primeira linha da calcinha). */
function lines(frame: number) {
  const leaf = mapCell(LEAF_BASE, frame);
  let neck = SIZE;
  let waist = SIZE;
  leaf.forEach((color, at) => {
    const y = Math.floor(at / SIZE);
    if (color === 0x413962 && y >= 18) neck = Math.min(neck, y);
    if (color === 0x6a52bd) waist = Math.min(waist, y);
  });
  const { top, bottom } = rowsOf(leaf);
  return { neck, waist, top, feet: bottom - 1 };
}

function base(frame: number): MapCell {
  const cell = Int32Array.from(mapCell(LEAF_BASE, frame));
  const { neck, waist } = lines(frame);
  for (let at = 0; at < PIXELS; at++) {
    const y = Math.floor(at / SIZE);
    const color = cell[at]!;
    if (y >= neck && y < Math.min(waist, neck + 3) && SWIMSUIT_TOP[color] !== undefined) cell[at] = SWIMSUIT_TOP[color]!;
    else if (y >= waist && BRIEFS[color] !== undefined) cell[at] = BRIEFS[color]!;
  }
  return cell;
}

const walks = (frame: number) => MAP_FRAMES[frame]!.kind === "andar" || MAP_FRAMES[frame]!.kind === "correr";
const hasFeet = (frame: number) => MAP_FRAMES[frame]!.kind !== "bike";

/** A roupa do Red: o corpo do Red do jogo do pescoço até antes dos pés (os pés ficam os da base: o sapato é outra peça). */
function redClothes(frame: number): MapCell {
  const cell = base(frame);
  const red = redGame(frame, false);
  const { neck, feet } = lines(frame);
  const end = hasFeet(frame) ? feet : SIZE;
  for (let at = neck * SIZE; at < end * SIZE; at++) cell[at] = red[at]!;
  return cell;
}

const JACKET = new Set([0xc53939, 0xff6a4a, 0x6a2929]);
const BAG = new Set([0xbd9c39, 0xffde5a]);
const JEANS = 0x73a4c5;
const NAVY = 0x39397b;
const photoColor = (part: "camisa" | "calca" | "cabelo", id: string) => RED_COLORS[part].find((color) => color.id === id)!.cor;

/** A cor acompanhando a nova, na matiz dela e sem ficar mais saturada (o brilho do vermelho não vira verde-limão num jaleco branco). */
function follow(color: number, from: number, to: number): number {
  const [, s, l] = hslOf(relate(color, from, to));
  const [h, ts] = hslOf(to);
  return fromHsl([h, Math.min(s, ts + 0.15), l]);
}

/** As outras roupas: a do Red nas cores da peça (a jaqueta e a mochila na cor da camisa, a calça na da calça). */
function recolored(frame: number, id: string): MapCell {
  const piece = RED_PIECES.roupa.find((entry) => entry.id === id)!;
  const shirt = photoColor("camisa", piece.cores?.camisa ?? "red");
  const pants = photoColor("calca", piece.cores?.calca ?? "red");
  const cell = redClothes(frame);
  const { neck, waist } = lines(frame);
  const plain = base(frame);
  for (let at = 0; at < PIXELS; at++) {
    const color = cell[at]!;
    const y = Math.floor(at / SIZE);
    if (y < neck || color === plain[at]) continue;
    if (JACKET.has(color)) cell[at] = follow(color, 0xc53939, shirt);
    else if (BAG.has(color)) cell[at] = follow(color, 0xbd9c39, follow(0x6a2929, 0xc53939, shirt));
    else if (color === JEANS) cell[at] = follow(color, JEANS, pants);
    else if (color === NAVY) cell[at] = y >= waist ? follow(color, JEANS, pants) : follow(color, 0xc53939, shirt);
  }
  return cell;
}

function swimTrunks(frame: number): MapCell {
  const cell = base(frame);
  const blue = photoColor("calca", "red-banho");
  const { waist } = lines(frame);
  for (let at = waist * SIZE; at < PIXELS; at++) if (cell[at] === 0xf6f6ff || cell[at] === 0xc8c8dc) cell[at] = relate(cell[at]!, 0xc8c8dc, blue);
  return cell;
}

/** Os cabelos: a cabeça de um boneco do jogo (o mesmo molde de cabeça), na cor do cabelo da peça. */
const HAIRS: Record<string, { npc: string; cor: string; faixa?: number }> = {
  red: { npc: "blue", cor: "red" },
  lutador: { npc: "black_belt", cor: "red-lutador", faixa: 0xc53939 },
  descolado: { npc: "cooltrainer_m", cor: "red-descolado" },
  maluco: { npc: "rocker", cor: "red-maluco" },
  jacinto: { npc: "bill", cor: "red-jacinto" },
};
const NPC_SKIN = new Set([0xde9473, 0xffc594, 0xf6bd94, 0xffd5b4, 0xe6bd9c, 0xffe6b4, 0xcd9473, 0xff9c7b, 0xee9c7b, 0x7b4141]);
const FACING_FRAME = { down: 0, up: 1, left: 2 } as const;

function npcHead(name: string, frame: number): { cell: MapCell; neck: number } {
  const { kind, index, facing } = MAP_FRAMES[frame]!;
  const step = kind === "andar" || kind === "correr" ? index : FACING_FRAME[facing];
  const npc = gameFrame(npcFile(name), step, 16);
  const dy = lines(frame).top - lines(MAP_FRAMES.findIndex((entry) => entry.kind === "andar" && entry.index === step)).top;
  const cell = new Int32Array(PIXELS).fill(-1);
  for (let at = 0; at < PIXELS; at++) {
    const y = Math.floor(at / SIZE) + dy;
    if (npc[at]! >= 0 && y >= 0 && y < SIZE) cell[y * SIZE + (at % SIZE)] = npc[at]!;
  }
  return { cell, neck: lines(frame).neck };
}

const mainOf = (colors: number[]) => {
  const count = new Map<number, number>();
  for (const color of colors) if (lightness(color) > 0.12 && lightness(color) < 0.9) count.set(color, (count.get(color) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0x808080;
};

function hair(frame: number, id: string): MapCell {
  const cell = base(frame);
  if (id === "raspado") {
    const { top } = lines(frame);
    const facing = MAP_FRAMES[frame]!.facing;
    const rows = facing === "up" ? 8 : 4;
    for (let at = top * SIZE; at < (top + rows) * SIZE; at++) if (NPC_SKIN.has(cell[at]!)) cell[at] = relate(cell[at]!, 0xffd5b4, 0x9c7b6a);
    return cell;
  }
  const spec = HAIRS[id]!;
  const { cell: head, neck } = npcHead(spec.npc, frame);
  const front = npcHead(spec.npc, 0).cell;
  const hairColors: number[] = [];
  front.forEach((color, at) => {
    if (color > 0 && Math.floor(at / SIZE) < lines(0).neck && !NPC_SKIN.has(color) && hslOf(color)[1] < 0.95) hairColors.push(color);
  });
  const isBand = (color: number) => spec.faixa !== undefined && lightness(color) > 0.5 && hslOf(color)[1] < 0.3;
  const npcMain = mainOf(hairColors.filter((color) => !isBand(color)));
  const target = photoColor("cabelo", spec.cor);
  const hairAt = new Set<number>();
  for (let at = 0; at < neck * SIZE; at++) {
    const color = head[at]!;
    if (color <= 0 || NPC_SKIN.has(color)) continue;
    // a gola branca do boneco de onde veio o cabelo (no ombro, ao lado do rosto) não é cabelo
    if (Math.floor(at / SIZE) >= neck - 4 && lightness(color) > 0.5 && hslOf(color)[1] < 0.3) continue;
    // nem a roupa dele perto do pescoço (uma cor longe da cor do cabelo)
    const hueGap = Math.abs(((hslOf(color)[0] - hslOf(npcMain)[0] + 540) % 360) - 180);
    if (Math.floor(at / SIZE) >= neck - 3 && lightness(color) > 0.2 && hueGap > 40 && !isBand(color)) continue;
    hairAt.add(at);
    cell[at] = isBand(color) && Math.floor(at / SIZE) < neck - 4 ? follow(color, 0xffffff, spec.faixa!) : follow(color, npcMain, target);
  }
  for (let at = 0; at < neck * SIZE; at++) {
    if (head[at] !== 0) continue;
    const x = at % SIZE;
    if ([x > 0 ? at - 1 : -1, x < SIZE - 1 ? at + 1 : -1, at - SIZE, at + SIZE].some((next) => hairAt.has(next))) cell[at] = 0;
  }
  return cell;
}

/** Os chapéus da Leaf: a cabeça da base do Red é a mesma da Leaf, então o chapéu entra no mesmo lugar. */
function hat(frame: number, id: string): MapCell {
  const cell = base(frame);
  const leafBase = mapCell(LEAF_BASE, frame);
  const leafHat = mapCell(leafRow("chapeu", id), frame);
  for (let at = 0; at < PIXELS; at++) if (leafHat[at] !== leafBase[at]) cell[at] = leafHat[at]!;
  return cell;
}

/** O sapato do Red: os pés do Red do jogo (na Bicycle os pés ficam nos pedais, como na base). */
function shoes(frame: number): MapCell {
  const cell = base(frame);
  if (!hasFeet(frame)) return cell;
  const red = redGame(frame, false);
  const { feet } = lines(frame);
  for (let at = feet * SIZE; at < PIXELS; at++) cell[at] = red[at]!;
  return cell;
}

function pieceFrame(part: PiecePart, id: string, frame: number): MapCell {
  if (part === "roupa") return id === "red" ? redClothes(frame) : id === "banho" ? swimTrunks(frame) : recolored(frame, id);
  if (part === "cabelo") return hair(frame, id);
  if (part === "chapeu") return hat(frame, id);
  return shoes(frame);
}

export const RED_MAP_ROWS = (["roupa", "cabelo", "chapeu", "sapato"] as const).flatMap((part) => RED_PIECES[part].slice(1).map((piece) => ({ part, id: piece.id })));

const rows: ((frame: number) => MapCell)[] = [(frame) => redGame(frame), base, ...RED_MAP_ROWS.map((row) => (frame: number) => pieceFrame(row.part, row.id, frame))];
const width = MAP_FRAMES.length * SIZE;
const height = rows.length * SIZE;
const sheet = createImage(width, height);
const out = sheet.data;
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set([0xe7, 0xff, 0xdf, 0xff], (y * width + x) * 4);
rows.forEach((build, row) =>
  MAP_FRAMES.forEach((_, frame) => {
    const cell = build(frame);
    cell.forEach((color, at) => {
      if (color < 0) return;
      const i = ((row * SIZE + Math.floor(at / SIZE)) * width + frame * SIZE + (at % SIZE)) * 4;
      out.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 0xff], i);
    });
  }),
);
writeFileSync(paths.resolve(OUT), await encodePng(sheet));
console.log(OUT, width + "x" + height, rows.length + " linhas");
