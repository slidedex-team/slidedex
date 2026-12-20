import assert from "node:assert/strict";
import { test } from "node:test";
import { emojiHtml, emojiSrc } from "./client/emoji.js";
import { createSite } from "./server.js";

test("site: os emojis em pixel do bot (a imagem do app emoji, do tamanho da letra)", async () => {
  assert.equal(emojiSrc("⚔️"), "/img/emoji/e_2694.png");
  assert.equal(emojiSrc("🗺️"), "/img/emoji/i_town_map.png", "os do jogo usam o desenho do jogo");
  assert.equal(
    emojiHtml('Um ✨ <a class="mon" href="/pokedex/pikachu">Pikachu</a> © 2004'),
    'Um <img class="px-emo" src="/img/emoji/e_2728.png" alt="✨" draggable="false"> <a class="mon" href="/pokedex/pikachu">Pikachu</a> © 2004',
  );
  const site = await createSite({ env: {} });
  const get = (pathname: string) => site.handle({ method: "GET", pathname, search: new URLSearchParams(), cookies: {} });
  assert.equal((await get("/img/emoji/nao_existe.png")).status, 404);
  assert.equal((await get("/img/emoji/..%2Fsegredo.png")).status, 404);
});
