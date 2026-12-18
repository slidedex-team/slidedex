import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { image as loadImage } from "../campaign/render.js";
import { CHAT_COLORS, CHAT_HEADER, chatScreenName, composeUnionChat, composeWirelessStatus, wirelessNumber } from "./index.js";

const ready = existsSync(paths.resolve("assets/union-room/chat-bg.png"));
const has = (image: { width: number; data: Uint8Array }, x0: number, y0: number, x1: number, y1: number, color: readonly number[]) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const at = (y * image.width + x) * 4;
    if (image.data[at] === color[0] && image.data[at + 1] === color[1] && image.data[at + 2] === color[2]) return true;
  }
  return false;
};

test("bate-papo: o nome cabe em PLAYER_NAME_LENGTH e os números da tela sem fio têm 2 dígitos", () => {
  assert.equal(chatScreenName("Brockzinho"), "Brockzi");
  assert.equal(chatScreenName("{x}"), "x");
  assert.equal(wirelessNumber(7), " 7");
  assert.equal(wirelessNumber(120), "99");
});

test("bate-papo: cada linha na cor de quem mandou (PrintTextOnWin0Colorized) e só as 9 últimas (a janela rola)", { skip: !ready && "rode npm run assets" }, async () => {
  const lines = Array.from({ length: 12 }, (_, index) => ({ text: "P" + index + "{CLEAR_TO 42}:Oi!", color: index % 5 }));
  const image = await composeUnionChat({ lines });
  assert.equal(image.width, 240);
  assert.equal(image.height, 160);
  // a 1ª linha visível é a 4ª mandada (cor 3, vermelho) e a última, a 12ª (cor 1, verde), na linha 8
  assert.ok(has(image, 64, 8, 232, 8 + 15, CHAT_COLORS[3]!.fg));
  assert.ok(has(image, 64, 8 + 8 * 15, 232, 8 + 9 * 15, CHAT_COLORS[1]!.fg));
  assert.ok(!has(image, 64, 8, 232, 8 + 15, CHAT_COLORS[2]!.fg));
});

test("bate-papo sem as dicas do GBA: a faixa de cima só no azul dela (sem A OK, B VOLTAR, SELECT, START) e sem o botão R", { skip: !ready && "rode npm run assets" }, async () => {
  const image = await composeUnionChat({ lines: [{ text: "RED{CLEAR_TO 42}:Oi!", color: 0 }] });
  for (let y = 0; y < CHAT_HEADER.height; y++) for (let x = 0; x < 240; x++) assert.deepEqual([...image.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 3)], CHAT_HEADER.color, "dica em " + x + "," + y);
  // o sprite do botão R (CreatePageSwitchUISprites em 8,152): nenhum pixel dele no canto de baixo
  const r = await loadImage("assets/union-room/chat-r-button.png");
  const opaque = [...Array(r.width * r.height).keys()].filter((i) => r.data[i * 4 + 3]);
  const same = opaque.filter((i) => {
    const at = ((144 + Math.floor(i / r.width)) * 240 + (i % r.width)) * 4;
    return image.data[at] === r.data[i * 4] && image.data[at + 1] === r.data[i * 4 + 1] && image.data[at + 2] === r.data[i * 4 + 2];
  });
  assert.ok(same.length < opaque.length / 4, same.length + " de " + opaque.length + " pixels do botão R");
});

test("tela sem fio: o total em vermelho e o título em verde (WCSS_AddTextPrinterParameterized)", { skip: !ready && "rode npm run assets" }, async () => {
  const image = await composeWirelessStatus({ trade: 1, battle: 2, union: 3, total: 6 });
  assert.ok(has(image, 24, 4, 216, 20, [148, 246, 148]));
  assert.ok(has(image, 24, 132, 216, 148, [230, 8, 8]));
  assert.ok(!has(image, 24, 42, 216, 58, [230, 8, 8]));
});
