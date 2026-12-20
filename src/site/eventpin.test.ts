import assert from "node:assert/strict";
import { test } from "node:test";
import { spread, composePin, opaqueBox, PIN_SIZE, pinHeight, type Pixels } from "./client/map/pinpixels.js";

/** Um ícone de 32x32 com o Pokémon no canto de baixo, como os da Gen 3. */
function icon(): Pixels {
  const data = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 14; y < 32; y++)
    for (let x = 2; x < 22; x++) {
      const at = (y * 32 + x) * 4;
      data.set([200, 40, 120, 255], at);
    }
  return { data, width: 32, height: 32 };
}

const rgbAt = (pixels: Pixels, x: number, y: number) => [...pixels.data.slice((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4)];

test("balão do evento: o Pokémon fica no meio do círculo, mesmo com o ícone no pé do quadro", () => {
  const pin = composePin("aparicao", icon(), 63);
  assert.equal(pin.width, PIN_SIZE);
  assert.equal(pin.height, pinHeight(63));
  const only = { ...pin, data: pin.data.map((value, index) => (index % 4 === 3 && !(pin.data[index - 3] === 200 && pin.data[index - 2] === 40) ? 0 : value)) };
  const box = opaqueBox(only)!;
  assert.deepEqual(box, { x0: 12, y0: 13, x1: 31, y1: 30 });
  assert.equal((box.x0 + box.x1 + 1) / 2, PIN_SIZE / 2);
  assert.equal((box.y0 + box.y1 + 1) / 2, PIN_SIZE / 2);
  assert.deepEqual(rgbAt(pin, 0, 0), [0, 0, 0, 0], "fora do círculo é transparente");
  assert.deepEqual(rgbAt(pin, PIN_SIZE / 2, 0), [48, 48, 48, 255], "o contorno escuro");
});

test("balão do evento: a barra de HP enche na proporção e muda de cor como no FireRed", () => {
  const bar = (hp: number) => {
    const pin = composePin("aparicao", null, hp);
    const y = PIN_SIZE + 2 + 2;
    return Array.from({ length: 34 }, (_, index) => rgbAt(pin, 5 + index, y).slice(0, 3).join());
  };
  const full = bar(100);
  assert.equal(new Set(full).size, 1);
  assert.equal(full[0], "88,208,128");
  const half = bar(50);
  assert.equal(half.filter((color) => color === "200,168,8").length, 17);
  assert.equal(bar(10)[0], "168,64,72");
  assert.ok(bar(0).every((color) => color === "72,72,72"));
  assert.equal(composePin("evento").height, PIN_SIZE, "sem HP, só o círculo");
});

test("balões no mesmo lugar: lado a lado, até 3 por linha, centralizados", () => {
  assert.deepEqual(spread(0, 1), [0, 0]);
  assert.deepEqual([spread(0, 2), spread(1, 2)], [[-0.5, 0], [0.5, 0]]);
  assert.deepEqual([0, 1, 2].map((index) => spread(index, 3)), [[-1, 0], [0, 0], [1, 0]]);
  // 4: três em cima e um embaixo, no meio
  assert.deepEqual([0, 1, 2, 3].map((index) => spread(index, 4)), [[-1, -0.5], [0, -0.5], [1, -0.5], [0, 0.5]]);
  const five = [0, 1, 2, 3, 4].map((index) => spread(index, 5).join(","));
  assert.equal(new Set(five).size, 5, "nenhum fica em cima do outro");
});
