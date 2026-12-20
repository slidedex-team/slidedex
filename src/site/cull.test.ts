import assert from "node:assert/strict";
import { test } from "node:test";
import { inBox, screenBox } from "./client/map/cull.js";

test("screenBox: a tela em pixels do mapa, com a folga dividida pelo zoom", () => {
  const box = screenBox({ tx: -400, ty: -200, zoom: 4, vw: 800, vh: 600 }, 40);
  assert.deepEqual(box, { x0: 90, y0: 40, x1: 310, y1: 210 });
});

test("inBox: só o que encosta na área entra", () => {
  const box = { x0: 100, y0: 100, x1: 200, y1: 200 };
  assert.equal(inBox({ x: 90, y: 90, w: 16, h: 16 }, box), true);
  assert.equal(inBox({ x: 84, y: 150, w: 16, h: 16 }, box), false);
  assert.equal(inBox({ x: 200, y: 150, w: 16, h: 16 }, box), false);
  assert.equal(inBox({ x: 150, y: 199, w: 16, h: 16 }, box), true);
});
