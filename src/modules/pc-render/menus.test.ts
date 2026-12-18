import assert from "node:assert/strict";
import { test } from "node:test";
import { createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { composeItemPcScreen, composePcFieldScreen, drawMultichoice, itemPcListTop } from "./menus.js";

const pixel = (image: RgbaImage, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));
const items = ["potion", "antidote", "repel", "awakening", "burn-heal", "ice-heal", "escape-rope"].map((name, index) => ({ name, displayName: name, quantity: index + 1, description: "Descrição." }));

test("PC de itens: a lista mostra 6 linhas e rola como o ListMenu", () => {
  assert.equal(itemPcListTop(0, 8), 0);
  assert.equal(itemPcListTop(4, 8), 0);
  assert.equal(itemPcListTop(5, 8), 1);
  assert.equal(itemPcListTop(7, 8), 2);
  assert.equal(itemPcListTop(2, 3), 0);
});

test("PC no campo: a janela de opções e a caixa de mensagem ficam por cima do mapa", async () => {
  const base = createImage(240, 160);
  fillRect(base, 0, 0, 240, 160, [10, 20, 30]);
  const screen = await composePcFieldScreen({ base, message: "Acessar qual PC?", menu: { left: 1, top: 1, minWidth: 13, options: ["PC DE ALGUÉM", "PC DE ASH", "DESLIGAR"], cursor: 0 } });
  assert.equal(screen.width, 240);
  assert.equal(screen.height, 160);
  assert.deepEqual(pixel(screen, 100, 40), [255, 255, 255], "miolo branco da janela de opções");
  assert.deepEqual(pixel(screen, 200, 150), [255, 255, 255], "miolo branco da caixa de mensagem");
  assert.deepEqual(pixel(screen, 200, 90), [10, 20, 30], "o mapa aparece entre as janelas");
});

test("PC de itens: com o item escolhido abre a janela RETIRAR/DAR/CANCELAR sem sair da tela", async () => {
  const plain = await composeItemPcScreen({ items, cursor: 0 });
  const picked = await composeItemPcScreen({ items, cursor: 1, submenu: { options: ["RETIRAR", "DAR", "CANCELAR"], cursor: 0 }, message: "ANTIDOTE\nselecionado." });
  assert.equal(plain.width, 240);
  assert.deepEqual(pixel(picked, 200, 130), [255, 255, 255]);
  assert.notDeepEqual(pixel(plain, 200, 130), [255, 255, 255]);
});

test("PC de itens sem o CANCELAR (padrão): cursor do fim no último item, lista vazia sem \"Voltar ao PC.\" e a janela RETIRAR/DAR embaixo", async () => {
  const same = (a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number) => {
    for (let py = y; py < y + height; py++) for (let px = x; px < x + width; px++) if (pixel(a, px, py).join() !== pixel(b, px, py).join()) return false;
    return true;
  };
  const [end, last, cancel] = await Promise.all([composeItemPcScreen({ items, cursor: items.length }), composeItemPcScreen({ items, cursor: items.length - 1 }), composeItemPcScreen({ items, cursor: items.length, cancel: true })]);
  assert.ok(same(end, last, 0, 0, 240, 160), "cursor além da lista = último item");
  assert.ok(!same(end, cancel, 56, 8, 152, 96), "com cancel: true a linha CANCELAR volta");
  const [empty, emptyCancel, blank] = await Promise.all([
    composeItemPcScreen({ items: [], cursor: 0 }),
    composeItemPcScreen({ items: [], cursor: 0, cancel: true }),
    composeItemPcScreen({ items: [{ ...items[0]!, description: "" }], cursor: 0 }),
  ]);
  assert.ok(same(empty, blank, 40, 112, 200, 48), "descrição vazia");
  assert.ok(!same(empty, emptyCancel, 56, 8, 152, 96), "lista vazia sem a linha CANCELAR");
  // RETIRAR/DAR (2 opções): a janela fica encostada embaixo (miolo até a linha 19 de tiles), alinhada com a mensagem
  const picked = await composeItemPcScreen({ items, cursor: 1, submenu: { options: ["RETIRAR", "DAR"], cursor: 0 }, message: "ANTIDOTE\nselecionado." });
  assert.deepEqual(pixel(picked, 224, 150), [255, 255, 255]);
});

test("multichoice: a janela encosta em 28 tiles e as linhas têm 14 pixels (DrawMultichoiceMenu)", async () => {
  const screen = createImage(240, 160);
  fillRect(screen, 0, 0, 240, 160, [10, 20, 30]);
  await drawMultichoice(screen, { x: 27, y: 0, options: ["Fresh Water (₽200)", "Sair"], cursor: 1 });
  assert.deepEqual(pixel(screen, 100, 20), [10, 20, 30], "a janela foi para a esquerda até caber (left + width <= 28)");
  assert.deepEqual(pixel(screen, 225, 12), [255, 255, 255], "miolo branco na direita da tela");
  assert.deepEqual(pixel(screen, 225, 8 + 4 * 8 + 12), [10, 20, 30], "2 opções: 4 tiles de altura (28 pixels)");
});
