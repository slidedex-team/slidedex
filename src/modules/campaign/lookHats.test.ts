import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { DEFAULT_LOOK, encodeLook, type Look } from "./look.js";
import { image } from "./render.js";

const hasAssets = existsSync(path.join(paths.assets, "battle"));

type Picture = { width: number; height: number; data: Uint8Array };
const photo = (who: "red" | "leaf", look: Partial<Look>): Promise<Picture> =>
  image("assets/battle/firered-leafgreen/trainers/front/" + who + ".png@" + encodeLook({ ...DEFAULT_LOOK, ...look }));
const colorAt = (picture: Picture, x: number, y: number) => {
  const i = (y * picture.width + x) * 4;
  return picture.data[i + 3] ? (picture.data[i]! << 16) | (picture.data[i + 1]! << 8) | picture.data[i + 2]! : -1;
};
const colors = (picture: Picture, from: number, to: number) => {
  const found = new Map<number, number>();
  for (let y = from; y < to; y++)
    for (let x = 0; x < picture.width; x++) {
      const color = colorAt(picture, x, y);
      if (color >= 0) found.set(color, (found.get(color) ?? 0) + 1);
    }
  return found;
};

test("Foto de frente: o boné do Camper e da Picnicker na cor escolhida, com o contorno escurecendo junto", { skip: !hasAssets && "sem assets" }, async () => {
  // Vermelho: ff6a4a / c53939 / 6a2929; Rosa: ff9cc5 / de5a94 / 7b2952
  for (const [who, cap, hat, middle] of [["red", 6, 1, 0xc53939], ["leaf", 7, 9, 0xde5a94], ["red", 7, 1, 0xc53939], ["leaf", 6, 9, 0xde5a94]] as const) {
    const top = colors(await photo(who, { cap, hat }), 0, 20);
    assert.ok(top.has(middle), who + " " + cap + ": a metade de sombra no tom médio da cor (não no mais escuro)");
    assert.ok(!top.has(0x205220), who + " " + cap + ": sem o contorno verde do Camper em volta da cor nova");
  }
});

test("Foto de frente: o boné do Red na Leaf e o chapéu da Leaf no Red pegam a cor nos mesmos tons do original", { skip: !hasAssets && "sem assets" }, async () => {
  // Verde: 8be66a / 39a441 / 1d5a29
  const blue = [0x7bbdde, 0x528bb4, 0x316a8b];
  // na própria Leaf (pela máscara) a aba azul pega a cor e o cinza fica no tom médio; no Red, igual
  const red = colors(await photo("red", { cap: 3, hat: 4 }), 0, 18);
  for (const color of blue) assert.ok(!red.has(color), "a aba azul do chapéu da Leaf também pega a cor no Red: " + color.toString(16));
  assert.ok(red.has(0x39a441), "o cinza do chapéu fica no tom médio, como na Leaf");
  assert.ok(colors(await photo("leaf", { cap: 2, hat: 4 }), 0, 19).has(0x39a441), "o lado de sombra do boné do Red na Leaf no tom médio, como no Red");
});

test("Foto de frente: o rabo de cavalo da Cooltrainer ♀ continua preso na cabeça com chapéu de aba, e na Leaf é um volume só", { skip: !hasAssets && "sem assets" }, async () => {
  // a raiz do rabo, em cima da aba que passa do lado da cabeça (antes ela era apagada e o rabo ficava solto no ar)
  for (const [cap, root] of [[4, [40, 13]], [8, [39, 12]], [12, [37, 13]]] as const) {
    const picture = await photo("red", { head: 12, cap });
    assert.ok([0x6a52bd, 0x413962, 0xa48bee].includes(colorAt(picture, root[0], root[1])), "chapéu " + cap + ": a raiz do rabo em " + root.join(","));
  }
  const leaf = await photo("leaf", { head: 12, cap: 1 });
  for (const [x, y] of [[36, 21], [38, 22], [40, 23]] as const) assert.equal(colorAt(leaf, x, y), -1, "sem a mecha comprida da Leaf embaixo do rabo em " + x + "," + y);
});

test("Foto de frente: o gorro do Chef tem a largura da cabeça (sem cabelo dos lados, como um fone)", { skip: !hasAssets && "sem assets" }, async () => {
  for (const [who, head] of [["red", 0], ["red", 16], ["red", 3], ["red", 30], ["leaf", 16], ["leaf", 29]] as const) {
    const picture = await photo(who, { cap: 15, head });
    for (let y = 13; y <= 17; y++) {
      const xs = [...Array(picture.width).keys()].filter((x) => x >= 20 && x <= 44 && colorAt(picture, x, y) >= 0);
      assert.equal(colorAt(picture, Math.min(...xs), y), 0x6a6a7b, who + " " + head + ": a beira esquerda na linha " + y + " é o gorro");
      assert.equal(colorAt(picture, Math.max(...xs), y), 0x6a6a7b, who + " " + head + ": a beira direita na linha " + y + " é o gorro");
    }
  }
});

test("Foto de frente: o boné do Fisherman sem furo, e o cabelo comprido sobe rente ao chapéu", { skip: !hasAssets && "sem assets" }, async () => {
  assert.equal(colorAt(await photo("red", { cap: 11 }), 35, 11), 0xffb49c, "o brilho do lado laranja no Red");
  assert.equal(colorAt(await photo("leaf", { cap: 11 }), 34, 12), 0xffb49c, "o brilho do lado laranja na Leaf");
  const beauty = await photo("red", { head: 10, cap: 12 });
  assert.ok(colorAt(beauty, 23, 16) >= 0 && colorAt(beauty, 22, 17) >= 0, "o cabelo da Beauty sobe do lado do chapéu (não é cortado reto)");
});

test("Foto de frente: a mecha da Leaf não vira um chifre atrás de um chapéu menor que o dela", { skip: !hasAssets && "sem assets" }, async () => {
  for (const cap of [2, 6, 13, 16, 17]) {
    const picture = await photo("leaf", { cap });
    // acima da linha 16 nada, e na 16 no máximo o contorno que fecha o alto da mecha
    const horn = [39, 40, 41].flatMap((x) => [
      ...(colorAt(picture, x, 15) >= 0 ? [x + ",15"] : []),
      ...([0x7b5a52, 0xcd9473, 0x5a3929].includes(colorAt(picture, x, 16)) ? [x + ",16"] : []),
    ]);
    assert.deepEqual(horn, [], "chapéu " + cap + ": o alto da mecha não sobe do lado do chapéu");
  }
});
