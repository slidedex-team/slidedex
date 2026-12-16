import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanNickname } from "./nickname.js";

test("apelido: só o que o teclado de nomes do jogo tem, sem a formatação do Discord", () => {
  assert.equal(cleanNickname("**chu"), "chu");
  assert.equal(cleanNickname("__Pika__"), "Pika");
  assert.equal(cleanNickname("`Zé` ~~Ã~~"), "Zé Ã");
  assert.equal(cleanNickname("# > [x](y)"), "xy");
  assert.equal(cleanNickname("Mr. Mime!?"), "Mr. Mime!?");
  assert.equal(cleanNickname("NIDO♀ 'ó'"), "NIDO♀ 'ó'");
  assert.equal(cleanNickname("***"), "");
  assert.equal(cleanNickname("ABCDEFGHIJKL"), "ABCDEFGHIJ");
});
