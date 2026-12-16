import assert from "node:assert/strict";
import { test } from "node:test";
import { statusBadge } from "../trainers/presentParty.js";
import { EmojiRegistry, type EmojiManifest } from "./EmojiRegistry.js";

const manifest: EmojiManifest = {
  generatedAt: "",
  pokemon: { 25: "<:p_25:111>" },
  items: { "poke-ball": "<:i_poke_ball:222>", tm01: "<:i_tm_fighting:333>" },
  types: { fire: "<:t_fire:444>" },
  contest: {},
  status: { psn: "<:s_psn:555>", fnt: "<:s_fnt:666>" },
  ui: { badge_1: "<:badge_1:777>" },
  missing: { pokemon: [], items: [] },
};

test("os app emojis do bot trocam os ids do manifesto pelo nome; o que o app não tem cai no emoji comum", () => {
  const emojis = new EmojiRegistry(manifest);
  const count = emojis.useApplicationEmojis([
    { id: "9001", name: "p_25" },
    { id: "9002", name: "i_poke_ball" },
    { id: "9003", name: "i_tm_fighting" },
    { id: "9004", name: "s_psn" },
    { id: "9005", name: "badge_1", animated: true },
    { id: "9006", name: "sobrando" },
  ]);
  assert.equal(count, 5);
  assert.equal(emojis.pokemon(25), "<:p_25:9001>");
  assert.equal(emojis.item("poke-ball"), "<:i_poke_ball:9002>");
  assert.equal(emojis.item("tm01"), "<:i_tm_fighting:9003>");
  assert.equal(emojis.ui("badge_1"), "<a:badge_1:9005>");
  assert.equal(emojis.type("fire", "🔥"), "🔥");
  assert.equal(emojis.status("fnt", "`DES`"), "`DES`");
  // trocado no meio (apagado e criado de novo com outro id): volta na próxima leitura
  emojis.useApplicationEmojis([{ id: "9002", name: "i_poke_ball" }]);
  assert.equal(emojis.pokemon(25, "?"), "?");
  emojis.useApplicationEmojis([{ id: "9100", name: "p_25" }]);
  assert.equal(emojis.pokemon(25), "<:p_25:9100>");
});

test("etiqueta de status: o emoji do jogo em português ou o texto dela", () => {
  const emojis = new EmojiRegistry(manifest);
  assert.equal(statusBadge(emojis, 10, "toxic"), " <:s_psn:555>");
  assert.equal(statusBadge(emojis, 0, "burn"), " <:s_fnt:666>");
  assert.equal(statusBadge(emojis, 10, null), "");
  const empty = new EmojiRegistry();
  assert.equal(statusBadge(empty, 10, "burn"), " `QUE`");
  assert.equal(statusBadge(empty, 0, null), " `DES`");
});
