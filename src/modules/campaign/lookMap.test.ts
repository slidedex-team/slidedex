import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { DEFAULT_LOOK, encodeLook, type Look } from "./look.js";
import { sprite } from "./render.js";
import { loadWorld } from "./world.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const skip = !hasAssets && "sem assets";
type Facing = "down" | "up" | "left" | "right";

/** O boneco do mapa com o visual (who: RED ou GREEN; kind: NORMAL, BIKE ou SURF). */
async function walker(who: "RED" | "GREEN", kind: string, look: Partial<Look>, facing: Facing, step: 0 | 1 | 2 = 0) {
  const world = loadWorld();
  return (await sprite(world, "OBJ_EVENT_GFX_" + who + "_" + kind + "@" + encodeLook({ ...DEFAULT_LOOK, ...look }), facing, step))!;
}

/** A cor (rrggbb) de um pixel, ou "" se transparente. */
function pixel(image: { width: number; data: Uint8Array }, x: number, y: number): string {
  const i = (y * image.width + x) * 4;
  return image.data[i + 3] ? [0, 1, 2].map((c) => image.data[i + c]!.toString(16).padStart(2, "0")).join("") : "";
}

/** As cores (rrggbb) de uma caixa, "" para transparente. */
function colors(image: { width: number; data: Uint8Array }, x0: number, y0: number, x1: number, y1: number): Set<string> {
  const found = new Set<string>();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) found.add(pixel(image, x, y));
  return found;
}

test("Mapa: com o próprio cabelo e o próprio chapéu, o boneco é o desenho do jogo", { skip }, async () => {
  const world = loadWorld();
  const frames: [Facing, 0 | 1 | 2][] = [["down", 0], ["up", 0], ["left", 0], ["left", 1], ["right", 2]];
  for (const [who, looks] of [["RED", [{ cap: 2 }, { head: 1 }, { head: 1, cap: 2 }]], ["GREEN", [{ cap: 3 }, { head: 2, cap: 3 }]]] as const)
    for (const kind of ["NORMAL", "BIKE", "SURF"])
      for (const look of looks)
        for (const [facing, step] of frames) {
          const plain = (await sprite(world, "OBJ_EVENT_GFX_" + who + "_" + kind, facing, step))!;
          const dressed = await walker(who, kind, look, facing, step);
          assert.deepEqual(Buffer.from(dressed.data), Buffer.from(plain.data), who + " " + kind + " " + JSON.stringify(look) + " " + facing + step);
        }
});

test("Mapa: o Red com a roupa da Leaf, de lado, não fica com o contorno do cabelo comprido dela", { skip }, async () => {
  const side = await walker("RED", "NORMAL", { body: 2 }, "left");
  for (const x of [10, 11, 12]) assert.equal(pixel(side, x, 26), "", "palito atrás da cintura em " + x);
  assert.equal(pixel(side, 9, 24), "", "bloco nas costas");
});

test("Mapa: a Leaf de cabelo curto de Bicycle e surfando tem a mochila (como a pé), não um calombo da blusa", { skip }, async () => {
  const bike = await walker("GREEN", "BIKE", { head: 4, cap: 1 }, "left");
  const surf = await walker("GREEN", "SURF", { head: 4, cap: 1 }, "left");
  for (const [name, image, box] of [["BIKE", bike, [13, 20, 21, 25]], ["SURF", surf, [8, 18, 15, 26]]] as const) {
    const found = colors(image, box[0], box[1], box[2], box[3]);
    assert.ok(!found.has("4141d5"), name + ": sem a blusa no lugar da mochila");
    assert.ok(found.has("ffde5a") && found.has("bd9c39"), name + ": a mochila amarela");
  }
});

test("Mapa: de costas, a roupa de quem tem cabelo comprido é roupa (sem xadrez nem retângulo de outra cor)", { skip }, async () => {
  const beauty = colors(await walker("RED", "NORMAL", { body: 10 }, "up"), 2, 23, 13, 25);
  assert.ok(!beauty.has("836200") && !beauty.has("4a3131"), "a Beauty sem o cabelo dela nas costas");
  assert.ok(beauty.has("ee7341") && beauty.has("ac4139"), "a Beauty com o laranja do vestido e a sombra dele");
  const channeler = colors(await walker("RED", "NORMAL", { body: 21 }, "up"), 3, 24, 12, 25);
  assert.deepEqual([...channeler].sort(), ["8b8b94", "c5c5d5"], "a Channeler com a túnica dela, escura nas beiradas");
});

test("Mapa: o cabelo alto não deixa risco em cima do chapéu nem tufo do lado", { skip }, async () => {
  const tall = await walker("RED", "NORMAL", { head: 12, cap: 2 }, "down");
  assert.deepEqual([...colors(tall, 0, 0, 15, 11)], [""], "nada acima da copa");
  const oak = await walker("RED", "NORMAL", { head: 29, cap: 2 }, "down");
  assert.deepEqual([...colors(oak, 0, 12, 1, 15)], [""], "sem tufo do Prof. Oak do lado do boné");
});

test("Mapa: de lado, o coque e o rabo de cavalo não passam do boné", { skip }, async () => {
  const bun = colors(await walker("RED", "NORMAL", { head: 22, cap: 2 }, "left"), 0, 0, 15, 15);
  assert.ok(!bun.has("7b7341") && !bun.has("393918"), "sem o coque da Crush Girl acima do boné");
});

test("Mapa: a Leaf de lado com um chapéu menor tem cabelo atrás da cabeça, não um bloco preto", { skip }, async () => {
  const leaf = await walker("GREEN", "NORMAL", { cap: 6 }, "left");
  assert.equal(pixel(leaf, 14, 18), "7b4141");
});

test("Mapa: o Red sem boné tem o cabelo castanho dele (o das costas), sem o azul da aba", { skip }, async () => {
  for (const facing of ["down", "up", "left"] as const) {
    const head = colors(await walker("RED", "NORMAL", { cap: 1 }, facing), 0, 0, 15, 19);
    assert.ok(!head.has("39397b"), facing + ": sem azul-marinho no cabelo");
    assert.ok(head.has("7b4141") && head.has("ac7b41"), facing + ": castanho com o brilho");
  }
});

test("Mapa: o cabelo do Youngster sem boné tem brilho e não ganha a aba do boné", { skip }, async () => {
  const front = await walker("RED", "NORMAL", { head: 5, cap: 1 }, "down");
  assert.ok(colors(front, 2, 12, 13, 17).has("8b5a4a"), "o brilho do cabelo");
  const side = await walker("RED", "NORMAL", { head: 5, cap: 1 }, "left");
  assert.equal(pixel(side, 0, 18), "", "sem a ponta da aba na frente");
  assert.equal(pixel(side, 14, 17), "", "sem a ponta preta atrás");
});

test("Mapa: o cabelo do Super Nerd de costas fecha na nuca sem faixa preta grossa", { skip }, async () => {
  const back = await walker("RED", "NORMAL", { head: 17, cap: 1 }, "up");
  for (let x = 4; x <= 11; x++) assert.notEqual(pixel(back, x, 21), "000000", "nuca em " + x);
});

test("Mapa: a blusa da Leaf de cabelo curto nas costas tem a sombra nas beiradas", { skip }, async () => {
  for (const kind of ["NORMAL", "SURF"]) {
    const back = colors(await walker("GREEN", kind, { head: 4, cap: 1 }, "up"), 2, 24, 13, 25);
    assert.ok(back.has("4141d5") && back.has("39397b"), kind);
  }
});

test("Mapa: o chapéu não traz o cabelo do dono dele", { skip }, async () => {
  assert.ok(!colors(await walker("RED", "NORMAL", { cap: 15 }, "left"), 0, 0, 15, 23).has("7b7341"), "o Chef sem o cabelo oliva");
  const gentleman = await walker("RED", "NORMAL", { cap: 10 }, "down");
  for (const x of [2, 13]) assert.notEqual(pixel(gentleman, x, 17), "c5c5d5", "o Gentleman sem a costeleta grisalha");
  assert.ok(!colors(await walker("RED", "NORMAL", { cap: 9 }, "up"), 0, 0, 15, 21).has("39394a"), "o Sailor sem o cabelo azul-marinho nas costas");
});

test("Mapa: o cabelo comprido da Leaf com a roupa de outro acaba arredondado, igual parada e andando", { skip }, async () => {
  const still = await walker("GREEN", "NORMAL", { body: 7 }, "left", 0);
  const walking = await walker("GREEN", "NORMAL", { body: 7 }, "left", 1);
  assert.equal(pixel(still, 14, 23), "", "parada");
  assert.equal(pixel(walking, 14, 24), "", "andando");
  assert.equal(pixel(walking, 15, 24), "", "sem a aba que pula no passo");
});
