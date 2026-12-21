import assert from "node:assert/strict";
import { test } from "node:test";
import { frames } from "./client/map/actors.js";
import { EMOTE_COLORS, EMOTE_FRAMES, EMOTE_POP, emoteAt, emoteTop } from "./client/map/emote.js";

test("balão do VS Seeker: centro 16 px acima do centro do boneco (SpriteCB_TrainerIcons)", () => {
  // boneco de 32 px no bloco y=160: ocupa 144..175; o balão (16x16) fica em 136..151, cobrindo 8 px da cabeça
  assert.equal(emoteTop(160, 32), 136);
  assert.equal(emoteTop(160, 32) + 16 - (160 + 16 - 32), 8);
  // boneco de 16 px (16x16): centro em 168, balão centrado em 152
  assert.equal(emoteTop(160, 16) + 8, 160 + 16 - 8 - 16);
});

test("balão do VS Seeker: abre em 3 quadros (4, 4 e o resto) e pula como o sprite do jogo", () => {
  const at = (tick: number) => emoteAt(frames(tick) + 0.01);
  assert.deepEqual(at(0), { frame: 0, lift: -5 });
  assert.deepEqual(at(3), { frame: 0, lift: -14 });
  assert.deepEqual(at(4), { frame: 1, lift: -15 });
  assert.deepEqual(at(8), { frame: 2, lift: -9 });
  assert.deepEqual(at(10), { frame: 2, lift: 0 });
  assert.deepEqual(emoteAt(EMOTE_POP), { frame: 2, lift: 0 });
  // já estava lá quando o mapa abriu: o "!!" parado
  assert.deepEqual(emoteAt(Infinity), { frame: 2, lift: 0 });
});

test("balão do VS Seeker: os quadros de emoticons.png, 16x16, só com as cores da paleta do jogador", () => {
  assert.equal(EMOTE_FRAMES.length, 3);
  for (const rows of EMOTE_FRAMES) {
    assert.equal(rows.length, 16);
    for (const row of rows) {
      assert.equal(row.length, 16);
      for (const cell of row) assert.ok(cell === "0" || EMOTE_COLORS[cell], cell);
    }
  }
  // o "!!" aberto: as duas exclamações (índice 6) nas colunas 5-6 e 9-10, com o ponto na linha 11
  assert.equal(EMOTE_FRAMES[2]![5], "0979966996699790");
  assert.equal(EMOTE_FRAMES[2]![10], "0979999999999790");
  assert.equal(EMOTE_FRAMES[2]![11], "0979966996699790");
});
